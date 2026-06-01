/**
 * ui.js — Panel creation, village dropdown, unit grid, and event handlers
 */

function getVillages() {
  const villages = [];
  try {
    const listItems = document.querySelectorAll(
      "#sidebarBoxVillagelist .listEntry, .villageList .listEntry",
    );
    listItems.forEach((item) => {
      const nameEl = item.querySelector(".name") || item;
      let nameText = nameEl.innerText.trim();
      let coordText = item.innerText;

      const coordsGrid = item.querySelector(".coordinatesGrid");
      if (coordsGrid) {
        const x = coordsGrid.querySelector(".coordinateX")?.innerText;
        const y = coordsGrid.querySelector(".coordinateY")?.innerText;
        if (x && y) coordText = `(${x}|${y})`;
      }

      // Extract village DID from link href (e.g. ?newdid=12345 or /village/12345)
      let did = null;
      const link = item.querySelector("a[href]");
      if (link) {
        const hrefMatch = link.href.match(/newdid=(\d+)|\/village\/(\d+)/);
        if (hrefMatch) did = hrefMatch[1] || hrefMatch[2];
      }
      if (!did) {
        const didAttr =
          item.dataset?.did || item.closest("[data-did]")?.dataset?.did;
        if (didAttr) did = didAttr;
      }

      const isActive =
        item.classList.contains("active") ||
        item.querySelector(".active") !== null ||
        item.closest(".active") !== null;

      // Strip Unicode bidi control chars (LTR/RTL marks on Arabic servers)
      coordText = coordText.replace(
        /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
        "",
      );

      const match = coordText.match(
        /\(?\s*([−-]?\d+)\s*[|/]\s*([−-]?\d+)\s*\)?/,
      );
      if (match) {
        let x = parseInt(match[1].replace("−", "-"));
        let y = parseInt(match[2].replace("−", "-"));
        if (!isNaN(x) && !isNaN(y)) {
          villages.push({
            name: nameText,
            x: x,
            y: y,
            did: did,
            active: isActive,
          });
        }
      }
    });
  } catch (e) {
    debug("UI", "Error fetching villages: " + e.message);
  }
  return villages;
}

function updateCoverageDisplay() {
  const fill = document.getElementById("_vpcov-fill");
  const label = document.getElementById("_vpcov-label");
  const meter = document.getElementById("_vpcov-meter");
  if (!fill || !label) return;
  const rawCoords = document.getElementById("_vpcoords")?.value || "";
  if (!rawCoords.includes("|")) {
    fill.style.width = "0%";
    label.textContent = "Set coords first";
    return;
  }
  const { cx, cy } = getCoords();
  const radius = parseInt(document.getElementById("_vpradius")?.value) || 20;
  const mode = document.getElementById("_vpmode")?.value || "GRID";

  if (mode === "DB") {
    const scanned = countSessionOasesInRadius(cx, cy, radius);
    const known = countKnownOasesInRadius(cx, cy, radius);
    const updPct = known === 0 ? 0 : Math.round((scanned / known) * 100);
    fill.style.width = updPct + "%";
    if (known === 0) {
      label.textContent = "No known oases";
      if (meter) meter.title = "Run discovery mode first";
    } else {
      label.textContent = `${scanned}/${known} (${updPct}%) oases`;
      if (meter)
        meter.title =
          updPct >= 100
            ? "All known oases updated"
            : "Pan the map to update more oases";
    }
  } else {
    const tilesScanned = countScannedTilesInRadius(cx, cy, radius);
    const tilesTotal = countTotalTilesInRadius(radius);
    const tilePct =
      tilesTotal === 0 ? 0 : Math.round((tilesScanned / tilesTotal) * 100);
    fill.style.width = tilePct + "%";
    if (tilesScanned === 0) {
      label.textContent = "Pan map to scan";
      if (meter) meter.title = "Pan the map to scan oases";
    } else {
      label.textContent = `${tilesScanned}/${tilesTotal} (${tilePct}%) tiles`;
      if (meter)
        meter.title =
          tilePct >= 100
            ? "Fully scanned within radius"
            : "Pan the map to discover more oases";
    }
  }
}

function updateVillageDropdown() {
  const vSelect = document.getElementById("_vpvillage-select");
  if (!vSelect) return;

  const villages = getVillages();
  const activeVillage = villages.find((v) => v.active);
  let html = '<option value="">-- Select Village --</option>';

  if (villages.length === 0) {
    html += '<option value="" disabled>⚠️ No villages found</option>';
  } else {
    villages.forEach((v) => {
      html += `<option value="${escapeHTML(v.x)}|${escapeHTML(v.y)}" data-did="${escapeHTML(v.did || "")}">🏠 ${escapeHTML(v.name)} (${escapeHTML(v.x)}|${escapeHTML(v.y)})</option>`;
    });
  }
  vSelect.innerHTML = html;

  // Auto-select the currently active village
  if (activeVillage) {
    const val = `${activeVillage.x}|${activeVillage.y}`;
    vSelect.value = val;
    const coordsInput = document.getElementById("_vpcoords");
    if (coordsInput) coordsInput.value = val;
  }
}

function prefillTroopsFromStorage(villageName) {
  if (!villageName) return;

  const tribeId = detectTribe();
  if (!tribeId || !TROOP_DATA[tribeId]) return;

  browser.storage.local.get([TROOPS_KEY, SMITHY_KEY]).then((data) => {
    const villTroops = (data[TROOPS_KEY] || {})[villageName];
    if (villTroops) {
      TROOP_DATA[tribeId].units.forEach((unit) => {
        const uX = parseInt(unit.id.substring(1));
        const storageKey = `${Math.ceil(uX / 10)}-${((uX - 1) % 10) + 1}`;
        const count = villTroops[storageKey] || 0;
        const input = document.getElementById(`_vptroop-${unit.id}`);
        if (!input) return;
        input.value = count;
        input
          .closest("._vpunit-cell")
          ?.classList.toggle("has-units", count > 0);
      });
    }

    const villSmithy = (data[SMITHY_KEY] || {})[villageName];
    TROOP_DATA[tribeId].units.forEach((unit) => {
      const smithyEl = document.getElementById(`_vpsmithy-${unit.id}`);
      if (smithyEl) smithyEl.value = (villSmithy && villSmithy[unit.id]) || 0;
    });

    saveSettings();
    renderResults();
  });
}

function updateServerTypeBadge() {
  const badge = document.getElementById("_vpserver-badge");
  if (!badge) return;
  if (detectedServerType) {
    badge.textContent = detectedServerType;
    badge.style.display = "";
    badge.title =
      detectedServerType === "3-tribe"
        ? "Original troop stats (3-tribe server)"
        : "Rebalanced troop stats (" + detectedServerType + " server)";
  } else {
    badge.textContent = "rebalanced*";
    badge.style.display = "";
    badge.title =
      "Server type not yet confirmed — defaulting to rebalanced stats";
  }
}

function buildUnitGrid() {
  const tribeId = detectTribe();
  const warn = document.getElementById("_vptroop-warn");
  const badge = document.getElementById("_vptribe-badge");
  const grid = document.getElementById("_vpunit-grid");

  const fetchBtn = document.getElementById("_vpfetch-troops");
  const clearBtn = document.getElementById("_vpclear-troops");

  if (!tribeId || !TROOP_DATA[tribeId]) {
    warn.style.display = "";
    badge.style.display = "none";
    if (fetchBtn) fetchBtn.style.display = "none";
    if (clearBtn) clearBtn.style.display = "none";
    grid.innerHTML = "";
    return;
  }

  warn.style.display = "none";
  const tribe = TROOP_DATA[tribeId];
  badge.textContent = tribe.name;
  badge.style.display = "";
  updateServerTypeBadge();
  if (fetchBtn) {
    fetchBtn.style.display = "";
    fetchBtn.onclick = fetchAndStoreTroops;
  }
  if (clearBtn) {
    clearBtn.style.display = "";
    clearBtn.onclick = () => {
      grid.querySelectorAll("._vpunit-input").forEach((input) => {
        input.value = 0;
        input.closest("._vpunit-cell")?.classList.remove("has-units");
      });
      saveSettings();
      renderResults();
    };
  }

  const previewRow = document.getElementById("_vppreview-unit-row");
  const maxTroopsRow = document.getElementById("_vpmax-troops-row");
  const previewSelect = document.getElementById("_vppreview-unit");
  if (previewRow && previewSelect) {
    previewRow.style.display = "";
    if (maxTroopsRow) maxTroopsRow.style.display = "";
    let opts = '<option value="fastest">Fastest unit</option>';
    tribe.units.forEach((u) => {
      opts += `<option value="${escapeHTML(u.id)}">${escapeHTML(u.name)}</option>`;
    });
    previewSelect.innerHTML = opts;
    previewSelect.addEventListener("change", () => {
      saveSettings();
      renderResults();
    });
  }

  grid.innerHTML = tribe.units
    .map(
      (u) => `
        <div class="_vpunit-cell" data-unit-id="${escapeHTML(u.id)}">
            <div class="_vpunit-header">
                <img class="unit ${escapeHTML(u.id)} _vpunit-icon" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">
                <span class="_vpunit-name">${escapeHTML(u.name)}</span>
            </div>
            <div class="_vpstepper">
                <button type="button" class="_vpstep-btn _vpstep-down" data-target="_vptroop-${escapeHTML(u.id)}" data-dir="-1">−</button>
                <input type="number"
                    id="_vptroop-${escapeHTML(u.id)}"
                    class="_vpunit-input"
                    value="0"
                    min="0"
                    data-unit-id="${escapeHTML(u.id)}"
                >
                <button type="button" class="_vpstep-btn _vpstep-up" data-target="_vptroop-${escapeHTML(u.id)}" data-dir="1">+</button>
            </div>
            <div class="_vpsmithy-row">
                <div class="_vpstepper">
                    <button type="button" class="_vpstep-btn _vpstep-down" data-target="_vpsmithy-${escapeHTML(u.id)}" data-dir="-1">−</button>
                    <input type="number"
                        id="_vpsmithy-${escapeHTML(u.id)}"
                        class="_vpsmithy-input"
                        value="0"
                        min="0"
                        max="20"
                        title="Smithy upgrade level (0-20)"
                    >
                    <button type="button" class="_vpstep-btn _vpstep-up" data-target="_vpsmithy-${escapeHTML(u.id)}" data-dir="1">+</button>
                </div>
            </div>
        </div>
    `,
    )
    .join("");

  grid.addEventListener("input", (e) => {
    const unitInput = e.target.closest("._vpunit-input");
    const smithyInput = e.target.closest("._vpsmithy-input");
    if (!unitInput && !smithyInput) return;

    if (unitInput) {
      const cell = unitInput.closest("._vpunit-cell");
      const count = parseInt(unitInput.value) || 0;
      cell.classList.toggle("has-units", count > 0);
    }

    saveSettings();
    renderResults();
  });
}

function createUI() {
  if (document.getElementById("_vppanel")) return;

  const div = document.createElement("div");
  div.id = "_vppanel";
  div.innerHTML = `
        <div class="_vpheader">
            <span class="_vpheader-title">Map Tools</span>
            <button id="_vpcollapse" class="_vpcollapse-btn" title="Collapse">−</button>
        </div>

        <div id="_vpbody">
            <div class="_vpsection">
                <div class="_vpsection-label">VILLAGE &amp; SCAN</div>
                <select id="_vpvillage-select" class="_vpselect">
                    <option value="">Loading...</option>
                </select>
                <div class="_vprow">
                    <label>Mode</label>
                    <select id="_vpmode" class="_vpselect-sm">
                        <option value="GRID"> Discovery</option>
                        <option value="DB"> Update</option>
                    </select>
                </div>
                <div class="_vprow">
                    <label>Sort By</label>
                    <select id="_vpsort-order" class="_vpselect-sm">
                        <option value="combined"> 🏆 Score</option>
                        <option value="reshp"> 💎 Res/HP</option>
                        <option value="rpm"> ⚡ RPM</option>
                        <option value="res"> 📦 Resources</option>
                        <option value="dist"> 📏 Distance</option>
                    </select>
                </div>
                <div class="_vprow"><label>Risk</label><div class="_vprisk-slider"><input type="range" id="_vprisk" min="1" max="5" value="3" step="1" class="_vpslider"><span id="_vprisk-label" class="_vprisk-label">Balanced</span></div></div>
                <div class="_vprow"><label>Radius</label><div class="_vpstepper"><button type="button" class="_vpstep-btn _vpstep-down" data-target="_vpradius" data-dir="-1">−</button><input type="number" id="_vpradius" value="30" min="1" class="_vpinput _vpinput-stepped"><button type="button" class="_vpstep-btn _vpstep-up" data-target="_vpradius" data-dir="1">+</button></div></div>
                <div class="_vprow"><label>Center</label><input type="text" id="_vpcoords" placeholder="0|0" class="_vpinput"></div>
            </div>

            <div class="_vptabs">
                <button class="_vptab active" data-tab="hero">Hero</button>
                <button class="_vptab" data-tab="troops">Troops</button>
            </div>

            <div class="_vptab-content" id="_vptab-hero">
                <div class="_vpsection">
                    <div class="_vpsection-header">
                        <span class="_vpsection-label">HERO STATS</span>
                        <button id="_vpsync-hero" class="_vpbtn-mini">Fetch</button>
                    </div>
                    <input type="hidden" id="_vphero-off" value="2500">
                    <input type="hidden" id="_vpdmg-red" value="0">
                    <input type="hidden" id="_vpspeed" value="7">
                    <div class="_vprow"><label>Health %</label><div class="_vpstepper"><button type="button" class="_vpstep-btn _vpstep-down" data-target="_vpmax-hp" data-dir="-1">−</button><input type="number" id="_vpmax-hp" value="100" min="1" max="100" class="_vpinput _vpinput-warn _vpinput-stepped"><button type="button" class="_vpstep-btn _vpstep-up" data-target="_vpmax-hp" data-dir="1">+</button></div></div>
                    <div class="_vprow"><label>TS Level</label><div class="_vpstepper"><button type="button" class="_vpstep-btn _vpstep-down" data-target="_vpts-lvl" data-dir="-1">−</button><input type="number" id="_vpts-lvl" value="0" min="0" max="20" class="_vpinput _vpinput-stepped"><button type="button" class="_vpstep-btn _vpstep-up" data-target="_vpts-lvl" data-dir="1">+</button></div></div>
                    <div class="_vprow"><label>Map Tier</label><div class="_vpstepper"><button type="button" class="_vpstep-btn _vpstep-down" data-target="_vphero-map" data-dir="-1">−</button><input type="number" id="_vphero-map" value="0" min="0" max="3" class="_vpinput _vpinput-stepped" title="Map tier: 0=none, 1=30%, 2=40%, 3=50% return speed bonus"><button type="button" class="_vpstep-btn _vpstep-up" data-target="_vphero-map" data-dir="1">+</button></div></div>
                </div>
            </div>

            <div class="_vptab-content" id="_vptab-troops" style="display:none">
                <div id="_vptroop-warn" class="_vpwarn-banner" style="display:none">
                    Tribe not detected. Visit your profile page first.
                </div>
                <div class="_vptribe-row">
                    <div id="_vptribe-badge" class="_vptribe-badge" style="display:none"></div>
                    <div id="_vpserver-badge" class="_vpserver-badge" style="display:none"></div>
                    <button id="_vpfetch-troops" class="_vpbtn-mini" style="display:none">Fetch Troops</button>
                    <button id="_vpclear-troops" class="_vpbtn-mini _vpbtn-mini-dim" style="display:none">None</button>
                </div>
                <div class="_vprow">
                    <label>Include Hero</label>
                    <input type="checkbox" id="_vptroop-hero">
                </div>
                <div class="_vprow" id="_vppreview-unit-row" style="display:none">
                    <label>Preview</label>
                    <select id="_vppreview-unit" class="_vpselect-sm">
                        <option value="fastest">Fastest unit</option>
                    </select>
                </div>
                <div class="_vprow" id="_vpmax-troops-row" style="display:none">
                    <label>Max troops</label>
                    <div class="_vpstepper"><button type="button" class="_vpstep-btn _vpstep-down" data-target="_vpmax-troops" data-dir="-50">−</button><input type="number" id="_vpmax-troops" value="0" min="0" step="50" class="_vpinput _vpinput-stepped" title="Cap troops sent in preview (0 = no cap)"><button type="button" class="_vpstep-btn _vpstep-up" data-target="_vpmax-troops" data-dir="50">+</button></div>
                </div>
                <div id="_vpunit-grid" class="_vpunit-grid"></div>
            </div>

            <div class="_vpactions">
                <div class="_vpcov-meter" id="_vpcov-meter" title="Pan the map to scan oases">
                    <div class="_vpcov-fill" id="_vpcov-fill"></div>
                    <span class="_vpcov-label" id="_vpcov-label">Pan map to scan</span>
                </div>
                <div class="_vpaction-row">
                    <button id="_vpclear-db" class="_vpbtn _vpbtn-sm">Clear</button>
                    <button id="_vperrors-btn" class="_vpbtn _vpbtn-sm _vpbtn-warn">Errors</button>
                    <button id="_vpview-db" class="_vpbtn _vpbtn-sm _vpbtn-blue">View DB</button>
                    <span id="_vpdb-count" class="_vpdb-count">0</span>
                </div>
            </div>
            <div id="_vpresults-container" class="_vpresults"></div>

            <div class="_vpdebug-toggle">
                <button id="_vpdebug-btn" class="_vpbtn-link">dbg</button>
            </div>
            <div id="_vpdebug-area" class="_vpdebug-area" style="display:none">
                <textarea id="_vpdebug-log" class="_vpdebug-log" readonly></textarea>
            </div>
        </div>

        <div id="_vpdb-modal" class="_vpmodal">
            <div class="_vpmodal-header">
                <span id="_vpmodal-title" class="_vpmodal-title">DATABASE</span>
                <button class="_vpmodal-close" id="_vpdb-close">✕</button>
            </div>
            <div id="_vpdb-list" class="_vpmodal-list"></div>
        </div>
    `;
  document.body.appendChild(div);

  const coordsInput = document.getElementById("_vpcoords");

  // Auto-select current village and set coords
  updateVillageDropdown();
  buildUnitGrid();

  document.getElementById("_vpcollapse").addEventListener("click", () => {
    const body = document.getElementById("_vpbody");
    const btn = document.getElementById("_vpcollapse");
    const collapsed = body.style.display === "none";
    body.style.display = collapsed ? "" : "none";
    btn.textContent = collapsed ? "−" : "+";
  });

  // Stepper buttons for panel inputs (Radius, Health, TS Level, Map Tier)
  div.addEventListener("click", (e) => {
    const btn = e.target.closest("._vpstep-btn");
    if (!btn) return;
    const input = document.getElementById(btn.dataset.target);
    if (!input) return;
    const dir = parseInt(btn.dataset.dir);
    const min = parseInt(input.min) || 0;
    const max = input.max !== "" ? parseInt(input.max) : Infinity;
    const cur = parseInt(input.value) || 0;
    input.value = Math.max(min, Math.min(max, cur + dir));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

  div.querySelector("._vptabs").addEventListener("click", (e) => {
    const btn = e.target.closest("._vptab");
    if (!btn) return;
    div
      .querySelectorAll("._vptab")
      .forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.tab;
    document.getElementById("_vptab-hero").style.display =
      tab === "hero" ? "" : "none";
    document.getElementById("_vptab-troops").style.display =
      tab === "troops" ? "" : "none";
    saveSettings();
    renderResults();
  });

  const vSelect = document.getElementById("_vpvillage-select");
  vSelect.addEventListener("change", () => {
    if (vSelect.value && vSelect.value.includes("|")) {
      coordsInput.value = escapeHTML(vSelect.value);
      saveSettings();
      renderResults();
      updateCoverageDisplay();
    }
  });

  coordsInput.addEventListener("input", () => {
    vSelect.value = "";
  });

  const settingIds = [
    "_vpradius",
    "_vpmax-hp",
    "_vpmax-troops",
    "_vpts-lvl",
    "_vpcoords",
    "_vpmode",
    "_vpsort-order",
    "_vphero-map",
    "_vprisk",
  ];

  // Risk slider label update
  const riskSlider = document.getElementById("_vprisk");
  const riskLabel = document.getElementById("_vprisk-label");
  if (riskSlider && riskLabel) {
    const updateRiskLabel = () => {
      riskLabel.textContent = getRiskThresholds(
        parseInt(riskSlider.value),
      ).label;
    };
    riskSlider.addEventListener("input", updateRiskLabel);
    updateRiskLabel();
    // Travian's map handlers swallow mousemove/up on document, killing the
    // drag mid-stroke. setPointerCapture re-routes all pointer events for the
    // active drag straight to the slider, bypassing the document listeners.
    riskSlider.addEventListener("pointerdown", (e) => {
      try {
        riskSlider.setPointerCapture(e.pointerId);
      } catch (_) {}
    });
    [
      "mousedown",
      "mousemove",
      "mouseup",
      "pointerdown",
      "pointermove",
      "pointerup",
      "touchstart",
      "touchmove",
      "touchend",
      "click",
    ].forEach((evt) => {
      riskSlider.addEventListener(evt, (e) => e.stopPropagation());
    });
  }
  settingIds.forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("input", () => {
        saveSettings();
        renderResults();
        if (id === "_vpradius" || id === "_vpcoords") updateCoverageDisplay();
      });
      el.addEventListener("change", () => {
        saveSettings();
        renderResults();
        if (id === "_vpradius" || id === "_vpcoords") updateCoverageDisplay();
      });
    }
  });

  document.getElementById("_vptroop-hero").addEventListener("change", () => {
    saveSettings();
    renderResults();
  });

  document.getElementById("_vpdebug-btn").addEventListener("click", () => {
    const area = document.getElementById("_vpdebug-area");
    area.style.display = area.style.display === "none" ? "" : "none";
  });

  document.getElementById("_vpclear-db").onclick = clearDatabase;
  document.getElementById("_vperrors-btn").onclick = showErrors;
  document.getElementById("_vpview-db").onclick = viewDatabase;
  document.getElementById("_vpdb-close").onclick = closeDatabaseView;

  document.getElementById("_vpsync-hero").onclick = () => syncHeroStats(true);

  loadSettings();
  loadDatabase();
  loadScanData();
  updateCoverageDisplay();
  syncHeroStats();
}
