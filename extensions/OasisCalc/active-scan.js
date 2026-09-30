/**
 * active-scan.js — Efficient region scan for OasisCalc.
 *
 * Replaces "pan the map 56 times" with a handful of zoomLevel:3 requests.
 * One call at zoomLevel 3 returns a 31x31 tile block (961 tiles) and still
 * carries the full `text` payload, so animal data is identical to zoom 1 —
 * verified by spot-checking 37|60, 25|51, 20|60, 25|47 and 31|53 against a
 * zoom-1 run: exact match.
 *
 * Radius 30 (61x61 tiles) = 4 calls instead of 56.
 *
 * Calls go through Travian.api, so OasisCalc's existing MAIN-world proxy in
 * page-bridge.js intercepts and persists them exactly as it does real pans —
 * no separate storage path.
 */

const ZOOM3_SPAN = 31; // tiles per side returned at zoomLevel 3

// Block centres tiling a (2R+1)^2 area with minimal overshoot.
function planBlocks(cx, cy, radius) {
  const span = 2 * radius + 1;
  const n = Math.ceil(span / ZOOM3_SPAN);
  const step = ZOOM3_SPAN;
  const start = cy - radius + Math.floor(ZOOM3_SPAN / 2);
  const startX = cx - radius + Math.floor(ZOOM3_SPAN / 2);
  const pts = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) pts.push([startX + i * step, start + j * step]);
  return pts;
}

function fetchBlock(x, y, timeoutMs = 9000) {
  return new Promise(resolve => {
    let settled = false;
    const done = () => { if (!settled) { settled = true; resolve(); } };
    Travian.api("map/position", {
      data: { data: { x, y, zoomLevel: 3, ignorePositions: [] } },
      success: done,
      error: done,
    });
    setTimeout(done, timeoutMs);
  });
}

/**
 * Scan a region. Blocks are fetched serially with a pause between them so the
 * scan stays well inside normal interactive request rates.
 * onProgress({done,total}) is optional.
 */
async function activeScan(cx, cy, radius, { pauseMs = 700, onProgress } = {}) {
  const pts = planBlocks(cx, cy, radius);
  for (let i = 0; i < pts.length; i++) {
    await fetchBlock(pts[i][0], pts[i][1]);
    if (onProgress) onProgress({ done: i + 1, total: pts.length });
    if (i < pts.length - 1) await new Promise(r => setTimeout(r, pauseMs));
  }
  return pts.length;
}
