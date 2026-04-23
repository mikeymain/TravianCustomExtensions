/**
 * page-bridge.js — Runs in MAIN world (page context).
 * 1. Intercepts Travian.api map/position responses to capture new tile data
 * 2. Scans existing tooltip data from loaded map blocks for croppers
 * 3. Forwards cropper data to isolated content scripts via CustomEvent
 */
(function () {
  function _mkChannel() {
    const h = location.hostname.replace(/\./g, "").slice(0, 4);
    const c = document.cookie.length & 0xff;
    const t = Math.floor(Date.now() / 3600000) & 0xffff;
    const n = (c * 31 + t) & 0xfffff;
    return "cf" + h + n.toString(36);
  }
  const _ch = _mkChannel();

  // Field type patterns in tooltip titles
  const F1_PATTERN = "{k.f1}"; // 3-3-3-9 (9-cropper)
  const F6_PATTERN = "{k.f6}"; // 1-1-1-15 (15-cropper)
  const OCCUPIED_PREFIX = "{k.dt}";
  const ABANDONED_PREFIX = "{k.vt}";

  // Oasis crop bonus pattern: {a:r4} or {a.r4} followed by a percentage
  const CROP_BONUS_RE = /\{a[:.]r4\}[^%]*?(\d+)%/;

  function _dispatch(type, data) {
    try {
      document.dispatchEvent(
        new CustomEvent(_ch, {
          detail: JSON.stringify({ type: type, data: data }),
        }),
      );
    } catch (_) {}
  }

  /**
   * Scan all loaded tooltip data from map blocks.
   * Returns {croppers: [...], oases: [...]}
   */
  function scanTooltips() {
    var croppers = [];
    var oases = [];
    var occupied = [];
    try {
      var blocks = Travian.Game.Map._map.blocks;
      for (var i = 0; i < blocks.length; i++) {
        var tt = blocks[i].dataStore.data.tooltip;
        if (!tt || !tt.all) continue;
        var entries = tt.all;
        var keys = Object.keys(entries);

        // Build a flat tiles array for seen-tile tracking (same shape as map/position tiles)
        var blockTiles = [];
        for (var j = 0; j < keys.length; j++) {
          var entry = entries[keys[j]];
          blockTiles.push({
            position: entry.position,
            title: entry.data.title,
            text: entry.data.text || "",
          });
        }
        _recordSeenTiles(blockTiles);

        for (var j = 0; j < keys.length; j++) {
          var entry = entries[keys[j]];
          var title = entry.data.title;
          var text = entry.data.text || "";

          // Check for cropper
          var type = null;
          if (title.indexOf(F1_PATTERN) !== -1) type = "9c";
          else if (title.indexOf(F6_PATTERN) !== -1) type = "15c";
          if (type) {
            var isOccupied = title.indexOf(OCCUPIED_PREFIX) !== -1;
            var player = null;
            if (isOccupied) {
              var m = text.match(/\{k\.spieler\}\s*([^<\n]+?)(?:<br|$|\{)/);
              if (m) player = m[1].trim();
            }
            croppers.push({
              x: entry.position.x,
              y: entry.position.y,
              type: type,
              occupied: isOccupied,
              player: player,
            });
            continue;
          }

          // Queue occupied or abandoned villages for nav-scan
          if (
            title.indexOf(OCCUPIED_PREFIX) !== -1 ||
            title.indexOf(ABANDONED_PREFIX) !== -1
          ) {
            var player2 = null;
            var m2 = text.match(/\{k\.spieler\}\s*([^<\n]+?)(?:<br|$|\{)/);
            if (m2) player2 = m2[1].trim();
            occupied.push({
              x: entry.position.x,
              y: entry.position.y,
              player: player2,
            });
            continue;
          }

          // Check for crop-bonus oasis
          var bm = text.match(CROP_BONUS_RE);
          if (bm) {
            oases.push({
              x: entry.position.x,
              y: entry.position.y,
              bonus: parseInt(bm[1], 10),
            });
          }
        }
      }
    } catch (_) {}

    // Queue any occupied villages found in cached blocks for nav-scan
    if (occupied.length > 0) _navEnqueue(occupied);
    // Priority: fetch oasis data around detected croppers
    if (croppers.length > 0) _queueOasisFetch(croppers);

    return { croppers: croppers, oases: oases };
  }

  /**
   * Extract croppers and oases from a map/position API response tile array.
   */
  function extractFromTiles(tiles) {
    var croppers = [];
    var oases = [];
    if (!tiles || !tiles.length) return { croppers: croppers, oases: oases };
    for (var i = 0; i < tiles.length; i++) {
      var tile = tiles[i];
      var title = tile.title || "";
      var text = tile.text || "";
      var type = null;
      if (title.indexOf(F1_PATTERN) !== -1) type = "9c";
      else if (title.indexOf(F6_PATTERN) !== -1) type = "15c";

      if (type) {
        var occupied = title.indexOf(OCCUPIED_PREFIX) !== -1;
        var player = null;
        if (occupied && text) {
          var m = text.match(/\{k\.spieler\}\s*([^<\n]+?)(?:<br|$|\{)/);
          if (m) player = m[1].trim();
        }
        croppers.push({
          x: tile.position ? tile.position.x : tile.x,
          y: tile.position ? tile.position.y : tile.y,
          type: type,
          occupied: occupied,
          player: player,
        });
      } else {
        var bm = text.match(CROP_BONUS_RE);
        if (bm) {
          oases.push({
            x: tile.position ? tile.position.x : tile.x,
            y: tile.position ? tile.position.y : tile.y,
            bonus: parseInt(bm[1], 10),
          });
        }
      }
    }
    return { croppers: croppers, oases: oases };
  }

  // --- Passive Navigation Scan: auto-check occupied tiles as user pans ---
  var _checkedTiles = {};
  var _navQueue = [];
  var _navRunning = false;
  var _navEnabled = true;

  // Track recent viewport centers to filter tile-details to plausible areas
  var _recentViewports = []; // [{x, y, ts}] — last N viewport centers
  var MAX_VIEWPORTS = 20;
  // Per-session budget for tile-details
  var _tileDetailsBudget = 25 + Math.floor(Math.random() * 16); // 25-40 per session
  var _tileDetailsUsed = 0;

  function _trackViewport(cx, cy) {
    _recentViewports.push({ x: cx, y: cy, ts: Date.now() });
    if (_recentViewports.length > MAX_VIEWPORTS) _recentViewports.shift();
  }

  // Check if a tile is within plausible distance of any recent viewport
  function _isNearViewport(tx, ty) {
    for (var i = _recentViewports.length - 1; i >= 0; i--) {
      var v = _recentViewports[i];
      var dx = Math.abs(tx - v.x);
      var dy = Math.abs(ty - v.y);
      if (dx > 200) dx = 401 - dx;
      if (dy > 200) dy = 401 - dy;
      // ~20 tile radius = roughly what's visible at zoom 1
      if (dx <= 20 && dy <= 20) return true;
    }
    return false;
  }

  // --- Seen-tile tracking: all tiles seen during navigation ---
  var _seenTiles = {}; // "x|y" → 1 for every tile coord in map/position responses
  var _seenBlocks = {}; // "bx|by" → 1, quantized to 10-tile grid (max 1,600 entries)

  function _recordSeenTiles(tiles) {
    if (!tiles || !tiles.length) return;
    var changed = false;
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      var x = t.position ? t.position.x : t.x;
      var y = t.position ? t.position.y : t.y;
      if (x === undefined || y === undefined) continue;
      var key = x + "|" + y;
      if (!_seenTiles[key]) {
        _seenTiles[key] = 1;
        var bx = Math.round(x / 10) * 10;
        var by = Math.round(y / 10) * 10;
        _seenBlocks[bx + "|" + by] = 1;
        changed = true;
      }
    }
    if (changed) _navDispatchProgress();
  }

  function _navDispatchProgress() {
    var checked = Object.keys(_checkedTiles).length;
    var blockKeys = Object.keys(_seenBlocks);
    var blocks = [];
    for (var i = 0; i < blockKeys.length; i++) {
      var parts = blockKeys[i].split("|");
      blocks.push([parseInt(parts[0], 10), parseInt(parts[1], 10)]);
    }
    // Use block count * ~100 as tile estimate (each 10x10 block ≈ 100 tiles).
    var tileEstimate = blockKeys.length * 100;
    var actualTiles = Object.keys(_seenTiles).length;
    _dispatch("navProgress", {
      checked: checked,
      queued: _navQueue.length,
      scanning: _navRunning,
      seenCount: Math.max(tileEstimate, actualTiles),
      seenBlocks: blocks,
    });
  }

  function _navEnqueue(tiles) {
    if (!_navEnabled) return;
    var added = 0;
    for (var i = 0; i < tiles.length; i++) {
      var t = tiles[i];
      var key = t.x + "|" + t.y;
      if (_checkedTiles[key]) continue;
      _checkedTiles[key] = 1;
      _navQueue.push(t);
      added++;
    }
    if (added > 0) {
      _navDispatchProgress();
      if (!_navRunning) _navProcess();
    }
  }

  // --- Priority oasis fetch: load map/position around croppers to find nearby oases ---
  var _oasisFetchQueue = [];
  var _oasisFetched = {};

  function _queueOasisFetch(croppers) {
    if (!croppers || !croppers.length) return;
    var added = 0;
    for (var i = 0; i < croppers.length; i++) {
      var c = croppers[i];
      var key = c.x + "|" + c.y;
      if (_oasisFetched[key]) continue;
      _oasisFetched[key] = 1;
      _oasisFetchQueue.push({ x: c.x, y: c.y });
      added++;
    }
    if (added > 0 && !_navRunning) _navProcess();
  }

  // Pick a zoom level that looks natural — mostly 1 (max data), occasionally 2 or 3
  function _randZoom() {
    var r = Math.random();
    if (r < 0.75) return 1;
    if (r < 0.92) return 2;
    return 3;
  }

  function _fetchMapPosition(cx, cy, callback) {
    _trackViewport(cx, cy);
    try {
      Travian.api("map/position", {
        data: { x: cx, y: cy, zoomLevel: _randZoom() },
        success: function (data) {
          try {
            if (data && data.tiles) {
              _recordSeenTiles(data.tiles);
              var found = extractFromTiles(data.tiles);
              if (found.croppers.length > 0 || found.oases.length > 0) {
                _dispatch("tiles", found);
              }
              var occ = extractOccupiedFromTiles(data.tiles);
              if (occ.length > 0) _navEnqueue(occ);
            }
          } catch (_) {}
          if (callback) callback();
        },
        error: function () {
          if (callback) callback();
        },
      });
    } catch (_) {
      if (callback) callback();
    }
  }

  // Log-normal delay: mimics human reaction time distribution
  function _humanDelay(medianMs) {
    var u1 = Math.random();
    var u2 = Math.random();
    var z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    var sigma = 0.5;
    var result = medianMs * Math.exp(sigma * z);
    return Math.round(Math.max(medianMs * 0.4, Math.min(result, medianMs * 5)));
  }

  function _navProcess() {
    // Priority: fetch map/position around croppers first
    if (_oasisFetchQueue.length > 0) {
      _navRunning = true;
      var crop = _oasisFetchQueue.shift();
      setTimeout(function () {
        _fetchMapPosition(crop.x, crop.y, function () {
          _navDispatchProgress();
          setTimeout(_navProcess, _humanDelay(2500));
        });
      }, _humanDelay(1500));
      return;
    }

    if (_navQueue.length === 0) {
      _navRunning = false;
      _navDispatchProgress();
      return;
    }

    // Budget check: stop nav-scan tile-details if session budget exhausted
    if (_tileDetailsUsed >= _tileDetailsBudget) {
      _navRunning = false;
      _navDispatchProgress();
      return;
    }

    // Skip tiles not near any recent viewport (would reveal out-of-viewport knowledge)
    var tile = null;
    while (_navQueue.length > 0) {
      var candidate = _navQueue.shift();
      if (_isNearViewport(candidate.x, candidate.y)) {
        tile = candidate;
        break;
      }
    }
    if (!tile) {
      _navRunning = false;
      _navDispatchProgress();
      return;
    }

    _navRunning = true;
    _tileDetailsUsed++;

    setTimeout(function () {
      _fetchTileDetails(tile, function () {
        _navDispatchProgress();
        setTimeout(_navProcess, _humanDelay(2500));
      });
    }, _humanDelay(1500));
  }

  function _fetchTileDetails(tile, callback) {
    try {
      Travian.api("map/tile-details", {
        data: { x: tile.x, y: tile.y },
        success: function (data) {
          var html = data && data.html ? data.html : "";
          if (html) {
            var match = html.match(/village-(\d+)/);
            if (match) {
              var vType = parseInt(match[1], 10);
              if (vType === 1 || vType === 6) {
                var cropper = {
                  x: tile.x,
                  y: tile.y,
                  type: vType === 1 ? "9c" : "15c",
                  occupied: true,
                  player: tile.player,
                };
                _dispatch("tiles", {
                  croppers: [cropper],
                  oases: [],
                });
                _queueOasisFetch([cropper]);
              }
            }
          }
          if (callback) callback();
        },
        error: function () {
          if (callback) callback();
        },
      });
    } catch (_) {
      if (callback) callback();
    }
  }

  /**
   * Extract occupied tile coords from a map/position API response.
   */
  function extractOccupiedFromTiles(tiles) {
    var occupied = [];
    if (!tiles || !tiles.length) return occupied;
    for (var i = 0; i < tiles.length; i++) {
      var tile = tiles[i];
      var title = tile.title || "";
      if (title.indexOf(F1_PATTERN) !== -1 || title.indexOf(F6_PATTERN) !== -1)
        continue;
      if (
        title.indexOf(OCCUPIED_PREFIX) !== -1 ||
        title.indexOf(ABANDONED_PREFIX) !== -1
      ) {
        var text = tile.text || "";
        var player = null;
        var m = text.match(/\{k\.spieler\}\s*([^<\n]+?)(?:<br|$|\{)/);
        if (m) player = m[1].trim();
        occupied.push({
          x: tile.position ? tile.position.x : tile.x,
          y: tile.position ? tile.position.y : tile.y,
          player: player,
        });
      }
    }
    return occupied;
  }

  // --- API Interception via XHR tap (no Proxy on Travian.api) ---
  var _xhrTapped = false;
  var _urlSym = Symbol();

  function _tryTapXhr() {
    if (_xhrTapped) return true;
    var _origSend = XMLHttpRequest.prototype.send;
    var _origOpen = XMLHttpRequest.prototype.open;

    XMLHttpRequest.prototype.open = function () {
      this[_urlSym] = arguments[1] || "";
      return _origOpen.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function () {
      var self = this;
      var sendBody = arguments[0];
      if (
        typeof self[_urlSym] === "string" &&
        self[_urlSym].indexOf("map/position") !== -1
      ) {
        try {
          var req = JSON.parse(sendBody);
          if (req && req.data) _trackViewport(req.data.x, req.data.y);
        } catch (_) {}
        var _origHandler = self.onload;
        self.onload = function () {
          if (_origHandler) _origHandler.apply(self, arguments);
          try {
            var data = JSON.parse(self.responseText);
            if (data && data.tiles) {
              _recordSeenTiles(data.tiles);
              var found = extractFromTiles(data.tiles);
              if (found.croppers.length > 0 || found.oases.length > 0) {
                _dispatch("tiles", found);
              }
              var occ = extractOccupiedFromTiles(data.tiles);
              if (occ.length > 0) _navEnqueue(occ);
              if (found.croppers.length > 0) _queueOasisFetch(found.croppers);
            }
          } catch (_) {}
        };
      }
      return _origSend.apply(this, arguments);
    };

    _xhrTapped = true;
    return true;
  }

  // Listen for scan request from isolated world
  document.addEventListener(_ch + "_scan", function () {
    var result = scanTooltips();
    _dispatch("scan", result);
  });

  // Clear seen tiles (triggered by Clear button)
  document.addEventListener(_ch + "_seenBlocksClear", function () {
    _seenTiles = {};
    _seenBlocks = {};
    _checkedTiles = {};
    _navQueue.length = 0;
    _oasisFetchQueue.length = 0;
    _oasisFetched = {};
    _navRunning = false;
    _navDispatchProgress();
  });

  // Restore seen blocks from storage (seeded by isolated world on init)
  document.addEventListener(_ch + "_seenBlocksInit", function (e) {
    try {
      var blocks = JSON.parse(e.detail);
      if (!blocks || !blocks.length) return;
      for (var i = 0; i < blocks.length; i++) {
        var bx = blocks[i][0];
        var by = blocks[i][1];
        _seenBlocks[bx + "|" + by] = 1;
        _seenTiles[bx + "|" + by] = 1;
      }
      _navDispatchProgress();
    } catch (_) {}
  });

  // Tap XHR to passively read map/position responses (no Travian.api mutation)
  _tryTapXhr();
})();
