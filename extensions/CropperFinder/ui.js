/**
 * ui.js — Floating panel with results table, filters, and sorting.
 */
const CropUI = (function () {
  const browser = globalThis.browser ?? chrome;

  let _panel = null;
  let _tbody = null;
  let _countEl = null;
  let _filterType = "all";
  let _freeOnly = false;
  let _sortBy = "bonus";
  let _greyZone = "all";
  let _minBonus = 0;
  let _lastSeenBlocks = [];
  let _bulkChecking = false;
  // "x|y" keys for rechecks in flight — persists across render() so the
  // busy spinner can be re-applied to still-pending rows after each rebuild.
  const _pendingRechecks = new Set();

  function _saveSettings() {
    CropStorage.saveSettings({
      filter: _filterType,
      sortBy: _sortBy,
      freeOnly: _freeOnly,
      greyZone: _greyZone,
      minBonus: _minBonus,
    });
  }

  function _openInBackground(x, y) {
    var base = location.origin + location.pathname;
    var url = base + "?x=" + x + "&y=" + y + "&zoom=2";
    browser.runtime.sendMessage({ type: "openTab", url: url });
  }

  function create() {
    if (document.getElementById("_cfpanel")) return;

    const panel = document.createElement("div");
    panel.id = "_cfpanel";
    panel.className = "_cfpanel";
    panel.innerHTML = `
      <div class="_cfheader">
        <span class="_cftitle">Cropper Finder</span>
        <span class="_cfcount" id="_cfcount">0 found</span>
        <button class="_cfbtn _cfclose" id="_cfclose" title="Close">&times;</button>
      </div>
      <div class="_cfcontrols">
        <div class="_cffilters">
          <button class="_cfbtn _cffilt active" data-filter="all">All</button>
          <button class="_cfbtn _cffilt _cf15" data-filter="15c">15c</button>
          <button class="_cfbtn _cffilt _cf9" data-filter="9c">9c</button>
          <label class="_cflabel">
            <input type="checkbox" id="_cffree" /> Free only
          </label>
        </div>
        <div class="_cfsort">
          <select id="_cfminbonus" class="_cfselect" title="Minimum Bonus">
            <option value="0">Min 0%</option>
            <option value="25">Min 25%</option>
            <option value="50">Min 50%</option>
            <option value="75">Min 75%</option>
            <option value="100">Min 100%</option>
            <option value="125">Min 125%</option>
            <option value="150">Min 150%</option>
          </select>
          <select id="_cfgreyzone" class="_cfselect" title="Grey Zone Filter">
            <option value="all">Any Zone</option>
            <option value="exclude">No Grey</option>
            <option value="only">Grey Only</option>
          </select>
          <span class="_cfsortlabel">Sort:</span>
          <select id="_cfsortsel" class="_cfselect">
            <option value="bonus">Bonus</option>
            <option value="dist">Distance</option>
            <option value="type">Type</option>
            <option value="coords">Coords</option>
          </select>
        </div>
      </div>
      <div class="_cfcoverage" id="_cfcoverage">
        <div class="_cfcov-top">
          <div class="_cfcov-label">
            <span class="_cfcov-icon">&#9678;</span>
            <span id="_cfcovtext">Nav scan: 0 tiles checked</span>
          </div>
          <span class="_cfcov-queue" id="_cfcovqueue"></span>
        </div>
        <div class="_cfcov-seen" id="_cfcovseen" style="display:none">
          <span id="_cfcovseentext">0 tiles seen</span>
          <button class="_cfbtn _cfcov-goto" id="_cfcovgoto">Go to unseen</button>
        </div>
        <canvas id="_cfminimap" width="200" height="200" style="display:none"></canvas>
      </div>
      <div class="_cftable-wrap">
        <table class="_cftable">
          <thead>
            <tr>
              <th>Type</th>
              <th>Bonus</th>
              <th>Coords</th>
              <th>Dist</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody id="_cftbody"></tbody>
        </table>
      </div>
      <div class="_cffooter">
        <button class="_cfbtn _cfrescan" id="_cfrescan">Re-scan</button>
        <button class="_cfbtn _cfcheckfree" id="_cfcheckfree">Check Free</button>
        <button class="_cfbtn _cfclear" id="_cfclear">Clear data</button>
      </div>
    `;

    document.body.appendChild(panel);
    _panel = panel;
    _tbody = document.getElementById("_cftbody");
    _countEl = document.getElementById("_cfcount");

    // Event delegation
    panel.addEventListener("click", function (e) {
      if (e.target.closest("#_cfclose")) {
        toggle(false);
        return;
      }

      const filtBtn = e.target.closest("._cffilt");
      if (filtBtn) {
        _filterType = filtBtn.dataset.filter;
        panel.querySelectorAll("._cffilt").forEach(function (b) {
          b.classList.toggle("active", b === filtBtn);
        });
        _saveSettings();
        render();
        return;
      }

      if (e.target.closest("#_cfcovgoto")) {
        _goToUnseen();
        return;
      }

      if (e.target.closest("#_cfrescan")) {
        document.dispatchEvent(new CustomEvent("_cf_request_rescan"));
        return;
      }

      if (e.target.closest("#_cfcheckfree")) {
        if (_bulkChecking) _stopBulkCheck();
        else _startBulkCheck();
        return;
      }

      if (e.target.closest("#_cfclear")) {
        CropScanner.clear();
        CropStorage.clear();
        CropStorage.saveSeenBlocks([]);
        CropBridge.clearSeenBlocks();
        _lastSeenBlocks = [];
        var canvas = document.getElementById("_cfminimap");
        if (canvas) {
          canvas.style.display = "none";
          canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
        }
        var seenDiv = document.getElementById("_cfcovseen");
        var seenText = document.getElementById("_cfcovseentext");
        if (seenDiv) seenDiv.style.display = "none";
        if (seenText) seenText.textContent = "0 tiles seen";
        render();
        return;
      }

      const recheckBtn = e.target.closest("._cfrecheck");
      if (recheckBtn) {
        e.stopPropagation();
        const rcRow = recheckBtn.closest("._cfrow");
        if (rcRow) {
          CropBridge.requestTileCheck(
            parseInt(rcRow.dataset.x, 10),
            parseInt(rcRow.dataset.y, 10),
          );
          _pendingRechecks.add(rcRow.dataset.x + "|" + rcRow.dataset.y);
          recheckBtn.classList.add("_cfrecheck-busy");
        }
        return;
      }

      const row = e.target.closest("._cfrow");
      if (row) {
        const x = parseInt(row.dataset.x, 10);
        const y = parseInt(row.dataset.y, 10);
        _openInBackground(x, y);
      }
    });

    document.getElementById("_cffree").addEventListener("change", function (e) {
      _freeOnly = e.target.checked;
      _saveSettings();
      render();
    });

    document
      .getElementById("_cfgreyzone")
      .addEventListener("change", function (e) {
        _greyZone = e.target.value;
        _saveSettings();
        render();
      });

    document
      .getElementById("_cfsortsel")
      .addEventListener("change", function (e) {
        _sortBy = e.target.value;
        _saveSettings();
        render();
      });

    document
      .getElementById("_cfminbonus")
      .addEventListener("change", function (e) {
        _minBonus = parseInt(e.target.value, 10);
        _saveSettings();
        render();
      });

    document
      .getElementById("_cfminimap")
      .addEventListener("click", function (e) {
        var canvas = this;
        var rect = canvas.getBoundingClientRect();
        var scaleX = canvas.width / rect.width;
        var scaleY = canvas.height / rect.height;
        var cx = (e.clientX - rect.left) * scaleX;
        var cy = (e.clientY - rect.top) * scaleY;
        var CANVAS_SIZE = 200;
        var clickX = (cx / CANVAS_SIZE) * 400 - 200;
        var clickY = 200 - (cy / CANVAS_SIZE) * 400;
        var croppers = CropScanner.getCroppers({
          filter: _filterType,
          freeOnly: _freeOnly,
          greyZone: _greyZone,
          minBonus: _minBonus,
        });
        if (!croppers.length) return;
        var best = croppers[0];
        var bestDist =
          Math.pow(best.x - clickX, 2) + Math.pow(best.y - clickY, 2);
        for (var j = 1; j < croppers.length; j++) {
          var d =
            Math.pow(croppers[j].x - clickX, 2) +
            Math.pow(croppers[j].y - clickY, 2);
          if (d < bestDist) {
            bestDist = d;
            best = croppers[j];
          }
        }
        location.href =
          location.origin +
          location.pathname +
          "?x=" +
          best.x +
          "&y=" +
          best.y +
          "&zoom=2";
      });

    document.addEventListener("_cf_tile_checked", function (e) {
      var coord;
      try {
        coord = JSON.parse(e.detail);
      } catch (_) {
        return;
      }
      _pendingRechecks.delete(coord.x + "|" + coord.y);
      if (_bulkChecking && _pendingRechecks.size === 0) {
        _bulkChecking = false;
      }
      _updateBulkBtn();
      render();
    });

    _createToggleButton();
  }

  function _createToggleButton() {
    const mapContainer = document.getElementById("mapContainer");
    if (!mapContainer) return;

    const btn = document.createElement("div");
    btn.className = "_cftoggle";
    btn.title = "Cropper Finder";
    btn.textContent = "CF";
    btn.addEventListener("click", function () {
      toggle();
    });
    mapContainer.appendChild(btn);
  }

  /**
   * Apply saved settings to UI controls.
   */
  function applySettings(settings) {
    if (!settings) return;
    if (settings.filter) _filterType = settings.filter;
    if (settings.sortBy) _sortBy = settings.sortBy;
    if (settings.freeOnly !== undefined) _freeOnly = settings.freeOnly;
    if (settings.greyZone) _greyZone = settings.greyZone;
    if (settings.minBonus !== undefined) _minBonus = settings.minBonus;

    // Update UI controls to match
    if (_panel) {
      _panel.querySelectorAll("._cffilt").forEach(function (b) {
        b.classList.toggle("active", b.dataset.filter === _filterType);
      });
      var sel = document.getElementById("_cfsortsel");
      if (sel) sel.value = _sortBy;
      var cb = document.getElementById("_cffree");
      if (cb) cb.checked = _freeOnly;
      var gz = document.getElementById("_cfgreyzone");
      if (gz) gz.value = _greyZone;
      var mb = document.getElementById("_cfminbonus");
      if (mb) mb.value = _minBonus;
    }
  }

  function _updateBulkBtn() {
    var btn = document.getElementById("_cfcheckfree");
    if (!btn) return;
    if (_bulkChecking) {
      btn.textContent = "Stop (" + _pendingRechecks.size + ")";
      btn.classList.add("_cfcheck-active");
    } else {
      btn.textContent = "Check Free";
      btn.classList.remove("_cfcheck-active");
    }
  }

  function _startBulkCheck() {
    // Recheck free croppers within the current filter view
    var targets = CropScanner.getCroppers({
      filter: _filterType,
      freeOnly: true,
      greyZone: _greyZone,
      minBonus: _minBonus,
    });
    if (!targets.length) return;
    for (var i = 0; i < targets.length; i++) {
      _pendingRechecks.add(targets[i].x + "|" + targets[i].y);
      CropBridge.requestTileCheck(targets[i].x, targets[i].y);
    }
    _bulkChecking = true;
    _updateBulkBtn();
    render();
  }

  function _stopBulkCheck() {
    CropBridge.cancelTileChecks();
    _bulkChecking = false;
    _pendingRechecks.clear();
    _updateBulkBtn();
    render();
  }

  function toggle(show) {
    if (!_panel) return;
    const visible = _panel.classList.contains("_cfvisible");
    const shouldShow = show !== undefined ? show : !visible;
    _panel.classList.toggle("_cfvisible", shouldShow);
    if (shouldShow) render();
  }

  function _bonusClass(bonus) {
    if (bonus >= 100) return "_cfbonus-high";
    if (bonus >= 50) return "_cfbonus-mid";
    if (bonus > 0) return "_cfbonus-low";
    return "_cfbonus-none";
  }

  function render() {
    if (!_tbody) return;

    CropScanner.recalcDistances();
    CropScanner.recalcBonuses();
    const croppers = CropScanner.getCroppers({
      filter: _filterType,
      freeOnly: _freeOnly,
      sortBy: _sortBy,
      greyZone: _greyZone,
      minBonus: _minBonus,
    });

    const counts = CropScanner.getCountByType();
    if (_countEl) {
      var shown = croppers.length;
      var total = CropScanner.getTotalCount();
      _countEl.textContent =
        (shown < total ? shown + " / " : "") +
        total +
        " found (" +
        counts["15c"] +
        " \u00d7 15c, " +
        counts["9c"] +
        " \u00d7 9c)";
    }

    const maxRows = 200;
    const rows = [];
    const len = Math.min(croppers.length, maxRows);
    for (let i = 0; i < len; i++) {
      const c = croppers[i];
      const typeClass = c.type === "15c" ? "_cf15" : "_cf9";
      const distStr = c.dist !== null ? c.dist.toFixed(1) : "\u2014";
      const bonusStr = c.bonus > 0 ? c.bonus + "%" : "\u2014";
      const bClass = _bonusClass(c.bonus);
      const status = c.occupied
        ? '<span class="_cfoccupied">' + (c.player || "Occupied") + "</span>"
        : '<span class="_cffreetext">Free</span>';

      rows.push(
        '<tr class="_cfrow ' +
          typeClass +
          '" data-x="' +
          c.x +
          '" data-y="' +
          c.y +
          '">' +
          '<td class="_cftype">' +
          c.type.toUpperCase() +
          "</td>" +
          '<td class="_cfbonus ' +
          bClass +
          '">' +
          bonusStr +
          "</td>" +
          "<td>(" +
          c.x +
          "|" +
          c.y +
          ")</td>" +
          "<td>" +
          distStr +
          "</td>" +
          '<td class="_cfstatuscell">' +
          status +
          '<button class="_cfbtn _cfrecheck" title="Re-check status">↻</button>' +
          "</td>" +
          "</tr>",
      );
    }

    _tbody.innerHTML = rows.join("");

    if (croppers.length > maxRows) {
      _tbody.innerHTML +=
        '<tr><td colspan="5" class="_cfmore">... and ' +
        (croppers.length - maxRows) +
        " more</td></tr>";
    }

    // Re-apply the busy spinner to rows whose recheck is still in flight —
    // innerHTML rebuild above wipes the class off pending rows otherwise.
    if (_pendingRechecks.size > 0) {
      _pendingRechecks.forEach(function (key) {
        var parts = key.split("|");
        var row = _tbody.querySelector(
          '._cfrow[data-x="' + parts[0] + '"][data-y="' + parts[1] + '"]',
        );
        if (row) {
          var btn = row.querySelector("._cfrecheck");
          if (btn) btn.classList.add("_cfrecheck-busy");
        }
      });
    }

    if (_lastSeenBlocks.length > 0) {
      _updateMinimap(_lastSeenBlocks);
    }
  }

  function updateNavProgress(data) {
    var text = document.getElementById("_cfcovtext");
    var queue = document.getElementById("_cfcovqueue");
    var icon = document.querySelector("._cfcov-icon");
    if (!text) return;

    text.textContent = "Nav scan: " + data.checked + " tiles checked";
    if (data.queued > 0) {
      queue.textContent = data.queued + " in queue";
      queue.style.display = "";
    } else {
      queue.textContent = "";
      queue.style.display = "none";
    }
    if (icon) {
      icon.classList.toggle("_cfcov-active", data.scanning);
    }

    if (data.seenCount !== undefined) {
      var seenDiv = document.getElementById("_cfcovseen");
      var seenText = document.getElementById("_cfcovseentext");
      if (seenDiv) seenDiv.style.display = "flex";
      if (seenText)
        seenText.textContent = data.seenCount.toLocaleString() + " tiles seen";
    }
    if (data.seenBlocks) {
      _lastSeenBlocks = data.seenBlocks;
      _updateMinimap(data.seenBlocks);
    }
  }

  function _updateMinimap(seenBlocks) {
    var canvas = document.getElementById("_cfminimap");
    if (!canvas) return;
    canvas.style.display = "block";
    var ctx = canvas.getContext("2d");
    var GRID = 41; // 401 tiles / 10 = 41 cells (−200 to +200)
    var CANVAS_SIZE = 200;
    var CELL = CANVAS_SIZE / GRID; // ~4.88px per cell → 200×200 canvas
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    ctx.fillStyle = "rgba(255,255,255,0.04)";
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    ctx.fillStyle = "rgba(74, 222, 128, 0.55)";
    for (var i = 0; i < seenBlocks.length; i++) {
      var px = Math.floor((seenBlocks[i][0] + 200) / 10);
      var py = Math.floor((200 - seenBlocks[i][1]) / 10);
      if (px >= 0 && px < GRID && py >= 0 && py < GRID)
        ctx.fillRect(px * CELL, py * CELL, CELL + 0.5, CELL + 0.5);
    }
    _drawCropDots(ctx, GRID, CELL);
  }

  function _bonusColor(bonus) {
    if (bonus >= 100) return "#4ade80";
    if (bonus >= 50) return "#a3e635";
    if (bonus > 0) return "#facc15";
    return "#555";
  }

  function _drawCropDots(ctx, GRID, CELL) {
    var canvas = document.getElementById("_cfminimap");
    if (!canvas) return;
    if (!ctx) {
      ctx = canvas.getContext("2d");
      GRID = 41;
      CELL = 200 / GRID;
    }
    var croppers = CropScanner.getCroppers({ minBonus: _minBonus });
    for (var i = 0; i < croppers.length; i++) {
      var c = croppers[i];
      var px = Math.floor((c.x + 200) / 10);
      var py = Math.floor((200 - c.y) / 10);
      if (px >= 0 && px < GRID && py >= 0 && py < GRID) {
        ctx.fillStyle = _bonusColor(c.bonus);
        ctx.fillRect(px * CELL, py * CELL, 3, 3);
      }
    }
  }

  function _goToUnseen() {
    var GRID = 41;
    var seen = [];
    for (var i = 0; i < GRID; i++) seen.push(new Uint8Array(GRID));
    for (var i = 0; i < _lastSeenBlocks.length; i++) {
      var px = Math.floor((_lastSeenBlocks[i][0] + 200) / 10);
      var py = Math.floor((200 - _lastSeenBlocks[i][1]) / 10);
      if (px >= 0 && px < GRID && py >= 0 && py < GRID) seen[py][px] = 1;
    }
    var bestScore = -1,
      bestPx = 20,
      bestPy = 20;
    for (var y = 0; y < GRID; y++) {
      for (var x = 0; x < GRID; x++) {
        if (seen[y][x]) continue;
        var score = 0;
        for (var dy = -1; dy <= 1; dy++)
          for (var dx = -1; dx <= 1; dx++) {
            var nx = x + dx,
              ny = y + dy;
            if (nx >= 0 && nx < GRID && ny >= 0 && ny < GRID && !seen[ny][nx])
              score++;
          }
        if (score > bestScore) {
          bestScore = score;
          bestPx = x;
          bestPy = y;
        }
      }
    }
    var tileX = bestPx * 10 - 200 + 5;
    var tileY = 200 - bestPy * 10 - 5;
    location.href =
      location.origin +
      location.pathname +
      "?x=" +
      tileX +
      "&y=" +
      tileY +
      "&zoom=2";
  }

  return {
    create: create,
    toggle: toggle,
    render: render,
    applySettings: applySettings,
    updateNavProgress: updateNavProgress,
  };
})();
