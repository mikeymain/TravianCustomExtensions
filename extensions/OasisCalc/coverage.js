/**
 * coverage.js — Viewport block coverage tracking
 * Tracks which map viewport blocks have been passively observed,
 * enabling gap-fill scanning to only target uncovered areas.
 */

// Map<"bx|by", timestamp> — block center → last-seen Unix ms
let _covGrid = new Map();

// Snap a tile coordinate to its containing viewport block center
function _blockKey(tileX, tileY) {
  const bx = Math.round(tileX / _BASE_SX) * _BASE_SX;
  const by = Math.round(tileY / _BASE_SY) * _BASE_SY;
  return `${bx}|${by}`;
}

// Mark a tile's containing block as covered (called for every observed tile)
function _markCovered(tileX, tileY) {
  _covGrid.set(_blockKey(tileX, tileY), Date.now());
}

// Return all viewport block centers within the given circle that are NOT yet covered
function _getUncovered(cx, cy, radius) {
  const uncovered = [];
  for (let x = cx - radius; x <= cx + radius; x += _BASE_SX) {
    for (let y = cy - radius; y <= cy + radius; y += _BASE_SY) {
      let dx = Math.abs(x - cx);
      let dy = Math.abs(y - cy);
      if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
      if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
      if (Math.sqrt(dx * dx + dy * dy) > radius + Math.max(_BASE_SX, _BASE_SY))
        continue;
      const wx = wrapCoord(x);
      const wy = wrapCoord(y);
      const key = `${Math.round(wx / _BASE_SX) * _BASE_SX}|${Math.round(wy / _BASE_SY) * _BASE_SY}`;
      if (!_covGrid.has(key)) {
        uncovered.push({ x: wx, y: wy });
      }
    }
  }
  return uncovered;
}

// Return coverage percentage (0–100) for the given circle
function _getCoveragePct(cx, cy, radius) {
  let total = 0;
  let seen = 0;
  for (let x = cx - radius; x <= cx + radius; x += _BASE_SX) {
    for (let y = cy - radius; y <= cy + radius; y += _BASE_SY) {
      let dx = Math.abs(x - cx);
      let dy = Math.abs(y - cy);
      if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
      if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
      if (Math.sqrt(dx * dx + dy * dy) > radius + Math.max(_BASE_SX, _BASE_SY))
        continue;
      total++;
      const wx = wrapCoord(x);
      const wy = wrapCoord(y);
      const key = `${Math.round(wx / _BASE_SX) * _BASE_SX}|${Math.round(wy / _BASE_SY) * _BASE_SY}`;
      if (_covGrid.has(key)) seen++;
    }
  }
  return total === 0 ? 100 : Math.round((seen / total) * 100);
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
