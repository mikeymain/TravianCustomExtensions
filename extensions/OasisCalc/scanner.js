/**
 * scanner.js — Gap-fill scan engine
 *
 * Passive phase: Travian.api wrapper in bridge.js captures tiles as the user
 * browses the map — zero extra requests.
 *
 * Gap-fill phase: moves the game map to uncovered viewport blocks via _moveMap(),
 * waits for the game to fetch and return tile data through the passive intercept,
 * then processes those tiles. No direct API calls are made by the extension.
 */

const HALF_MAP = Math.floor(MAP_SIZE / 2); // 200

// Wrap coordinate to -200..200 (toroidal map)
function wrapCoord(v) {
  while (v > HALF_MAP) v -= MAP_SIZE;
  while (v < -HALF_MAP) v += MAP_SIZE;
  return v;
}

function calculateTotalExpectedTiles(cx, cy, radius) {
  let count = 0;
  for (let x = -radius; x <= radius; x++) {
    for (let y = -radius; y <= radius; y++) {
      if (Math.sqrt(x * x + y * y) <= radius) count++;
    }
  }
  return count;
}

// Resolve when the next tile batch arrives via the passive intercept, or reject on timeout
function _waitForTiles(timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      _onTilesReceived = null;
      reject(new Error("timeout"));
    }, timeoutMs);

    _onTilesReceived = (tiles) => {
      clearTimeout(timer);
      _onTilesReceived = null;
      resolve(tiles);
    };
  });
}

// Move map to (x, y) and wait for the game's tile response
async function _fillBlock(x, y, cX, cY, radius) {
  _moveMap(x, y, false);

  try {
    const tiles = await _waitForTiles(8000);
    if (tiles && tiles.length > 0) {
      stats.tilesChecked += tiles.length;
      analyzeTiles(tiles, cX, cY, radius);
      updateStatusText();
      return true;
    }
  } catch (_) {
    // Timeout — retry once with force flag to clear any loading lock
    _moveMap(x, y, true);
    try {
      const tiles = await _waitForTiles(6000);
      if (tiles && tiles.length > 0) {
        stats.tilesChecked += tiles.length;
        analyzeTiles(tiles, cX, cY, radius);
        updateStatusText();
        return true;
      }
    } catch (_) {}
  }

  stats.skippedBlocks++;
  failedBlocks.push({ x, y });
  updateStatusText();
  return false;
}

// Sort blocks outward from center in a spiral-like order with per-ring shuffle
function _sortSpiral(blocks, cx, cy) {
  // Bucket by approximate ring distance
  const rings = new Map();
  for (const b of blocks) {
    let dx = Math.abs(b.x - cx);
    let dy = Math.abs(b.y - cy);
    if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
    if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
    const ring = Math.round(Math.sqrt(dx * dx + dy * dy) / _BASE_SX);
    if (!rings.has(ring)) rings.set(ring, []);
    rings.get(ring).push(b);
  }

  // Shuffle within each ring, then concatenate rings innermost-first
  const sorted = [];
  for (const ring of [...rings.keys()].sort((a, b) => a - b)) {
    const arr = rings.get(ring);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    sorted.push(...arr);
  }
  return sorted;
}

async function _runQuery() {
  saveSettings();

  const centerVal = document
    .getElementById("_vpcoords")
    .value.split("|")
    .map(Number);
  const cX = centerVal[0] || 0;
  const cY = centerVal[1] || 0;
  const radius = parseInt(document.getElementById("_vpradius").value) || 20;

  if ("wakeLock" in navigator) {
    try {
      screenLock = await navigator.wakeLock.request("screen");
    } catch (_) {}
  }

  _active = true;
  failedBlocks = [];
  skippedOases = [];

  document.getElementById("_vpstart-btn").style.display = "none";
  document.getElementById("_vpstop-btn").style.display = "block";

  // Check coverage before clearing results — if already fully covered, re-render passively collected data
  const uncovered = _getUncovered(cX, cY, radius);
  log(
    `Gap-fill: ${uncovered.length} uncovered blocks (coverage ${_getCoveragePct(cX, cY, radius)}%)`,
  );

  if (uncovered.length === 0) {
    log("Full coverage — re-rendering from existing data.");
    renderResults();
    _endQuery();
    return;
  }

  // Only clear results when we actually need to re-scan
  resultsMap.clear();
  scannedKeys.clear();

  stats = {
    tilesChecked: 0,
    skippedBlocks: 0,
    ghostBlocks: 0,
    totalExpected: calculateTotalExpectedTiles(cX, cY, radius),
    validScanned: 0,
  };

  document.getElementById("_vpresults-container").innerHTML = "";
  updateStatusText();

  // Ticker worker keeps the service worker alive during long scans
  const workerBlob = new Blob(
    [`setInterval(() => postMessage('tick'), 1000);`],
    { type: "application/javascript" },
  );
  const workerUrl = URL.createObjectURL(workerBlob);
  tickerWorker = new Worker(workerUrl);
  tickerWorker._blobUrl = workerUrl;
  tickerWorker.onmessage = () => {};

  const targets = _sortSpiral(uncovered, cX, cY);

  let _reqCount = 0;
  const _breakEvery = 8 + Math.floor(Math.random() * 8); // 8–15 blocks

  for (const t of targets) {
    if (!_active) break;

    await _fillBlock(t.x, t.y, cX, cY, radius);
    renderResults();
    _reqCount++;

    // Periodic longer pause to mimic natural browsing breaks
    if (_reqCount % _breakEvery === 0) {
      await sleep(45000 + Math.random() * 90000); // 45–135s
    } else {
      // Poisson-distributed inter-move delay (avg ~1.8s, min 600ms)
      const _pd = Math.max(
        600,
        Math.round(-1800 * Math.log(1 - Math.random())),
      );
      await sleep(_pd);
    }
  }

  _endQuery();
}

function _endQuery() {
  _active = false;
  _onTilesReceived = null;

  if (screenLock) {
    screenLock.release();
    screenLock = null;
  }
  if (tickerWorker) {
    if (tickerWorker._blobUrl) URL.revokeObjectURL(tickerWorker._blobUrl);
    tickerWorker.terminate();
    tickerWorker = null;
  }

  document.getElementById("_vpstart-btn").style.display = "block";
  document.getElementById("_vpstop-btn").style.display = "none";

  const msg =
    stats.skippedBlocks > 0
      ? `Scan done. Found ${resultsMap.size}. Skipped ${stats.skippedBlocks}.`
      : `Done. Found ${resultsMap.size} results.`;
  document.getElementById("_vpstatus").innerText = msg;

  saveScanData();
  _saveCoverage();
}

function updateStatusText() {
  const skipped =
    stats.skippedBlocks > 0 ? ` | Skipped ${stats.skippedBlocks}` : "";
  let pct = 0;
  if (stats.totalExpected > 0) {
    pct = Math.round((stats.validScanned / stats.totalExpected) * 100);
  }
  document.getElementById("_vpstatus").innerText =
    `Progress: ${stats.validScanned} / ${stats.totalExpected} (${pct}%) | Found: ${resultsMap.size}${skipped}`;
}

// Re-exported for extractTileArray (used by bridge.js _EVT_TD listener)
function extractTileArray(obj) {
  if (!obj) return [];
  if (Array.isArray(obj) && obj.length > 0 && obj[0].position) return obj;
  if (typeof obj === "object") {
    if (obj.tiles) return extractTileArray(obj.tiles);
    if (obj.data) return extractTileArray(obj.data);
    if (obj.response) return extractTileArray(obj.response);
  }
  return [];
}
