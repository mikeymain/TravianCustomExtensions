/**
 * bridge.js — Isolated world side of the two-world bridge.
 *
 * Listens for tile data forwarded from the Travian.api wrapper running
 * in MAIN world (page-bridge.js) and feeds it into analyzeTiles().
 */

// Per-session channel name — same derivation as page-bridge.js (MAIN world).
const _EVT_TD =
  "_t" +
  (() => {
    const h = location.hostname.replace(/\./g, "").slice(0, 4);
    const c = document.cookie.length & 0xff;
    const t = Math.floor(Date.now() / 3600000) & 0xffff;
    const n = (c * 31 + t) & 0xfffff;
    return h + n.toString(36);
  })();

// Receive tile data forwarded from Travian.api wrapper in page-bridge.js
document.addEventListener(_EVT_TD, (e) => {
  if (!e.detail) return;
  try {
    const data = JSON.parse(e.detail);
    const tiles = extractTileArray(data);
    if (!tiles || tiles.length === 0) return;
    analyzeTiles(tiles);
    updateCoverageDisplay();
  } catch (_) {}
});
