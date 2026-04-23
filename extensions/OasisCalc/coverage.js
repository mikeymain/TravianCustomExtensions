/**
 * coverage.js — Viewport block coverage tracking
 * Tracks which map viewport blocks have been passively observed.
 */

// Map<"bx|by", timestamp> — block center → last-seen Unix ms
let _covGrid = new Map();

// Snap a tile coordinate to its containing viewport block center
function _blockKey(tileX, tileY) {
  const bx = Math.round(tileX / _BASE_SX) * _BASE_SX;
  const by = Math.round(tileY / _BASE_SY) * _BASE_SY;
  return `${bx}|${by}`;
}

// Debounced persistence — saves coverage 2s after last tile batch
let _covSaveTimer = 0;
function _debounceSaveCoverage() {
  clearTimeout(_covSaveTimer);
  _covSaveTimer = setTimeout(_saveCoverage, 2000);
}

// Mark a tile's containing block as covered (called for every observed tile)
function _markCovered(tileX, tileY) {
  _covGrid.set(_blockKey(tileX, tileY), Date.now());
  _debounceSaveCoverage();
}

function _saveCoverage() {
  const obj = {};
  obj[COVERAGE_KEY] = Array.from(_covGrid.entries());
  browser.storage.local.set(obj);
}

function _loadCoverage() {
  browser.storage.local.get(COVERAGE_KEY).then((data) => {
    if (data && data[COVERAGE_KEY]) {
      _covGrid = new Map(data[COVERAGE_KEY]);
      debug("COV", `Loaded ${_covGrid.size} covered blocks.`);
    }
  });
}

function _clearCoverage() {
  _covGrid.clear();
  _saveCoverage();
}
