/**
 * bridge.js — Isolated world side of the two-world bridge.
 *
 * Publishes randomized event channel names to window so that
 * page-bridge.js (running in MAIN world) can read them and wrap Travian.api.
 * Tile data and map movement flow via CustomEvents on document.
 */

// Fixed channel names derived from hostname — same in both worlds, no cross-world handshake needed.
// Obfuscated but deterministic so page-bridge.js (MAIN world) computes the same values.
const _hn = location.hostname.replace(/\./g, "").slice(0, 6);
const _EVT_IN = "_ei" + _hn; // move command → page
const _EVT_OUT = "_eo" + _hn; // move ack ← page
const _EVT_TD = "_et" + _hn; // tile data ← page

// Callback invoked during gap-fill when a tile batch arrives
let _onTilesReceived = null;

function _extractVersion() {
  // page-bridge.js runs in MAIN world — Travian.api is accessible there.
  // In isolated world we can still try to read version from inline scripts.
  for (const s of document.querySelectorAll("script:not([src])")) {
    const m = s.textContent.match(/["']X-Version["']\s*:\s*["']([^"']+)["']/);
    if (m) return m[1];
    const m2 = s.textContent.match(/xVersion["']\s*[:=]\s*["']([^"']+)["']/);
    if (m2) return m2[1];
  }
  const meta = document.querySelector('meta[name="api-version"]');
  if (meta) return meta.content;
  return "";
}

// Called from main.js after setTimeout — sets apiVersion, starts PerformanceObserver fallback
function injectBridge() {
  const ver = _extractVersion();
  if (ver) apiVersion = ver;

  if (!apiVersion) {
    try {
      const _po = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name && entry.name.includes("api/v1/map")) {
            mapEndpoint = entry.name.split("?")[0];
            _po.disconnect();
            break;
          }
        }
      });
      _po.observe({ type: "resource", buffered: true });
    } catch (_) {}
  }
}

// Receive map-move acknowledgements from page-bridge.js
document.addEventListener(_EVT_OUT, (e) => {
  if (e.detail) {
    const s = e.detail.s;
    mapState = s === "K" ? "OK" : s === "B" ? "BUSY" : "ERROR";
  }
});

// Receive tile data forwarded from Travian.api wrapper in page-bridge.js
document.addEventListener(_EVT_TD, (e) => {
  if (!e.detail) return;
  try {
    const data = JSON.parse(e.detail);
    const tiles = extractTileArray(data);
    if (!tiles || tiles.length === 0) return;

    if (typeof _onTilesReceived === "function") {
      // Gap-fill mode: resolve the pending _fillBlock() promise
      _onTilesReceived(tiles);
    } else {
      // Passive browsing: silently process tiles in background
      analyzeTiles(tiles, null, null, null);
      updateCoverageDisplay();
    }
  } catch (_) {}
});

// Send a map-move command to page-bridge.js
function _moveMap(x, y, force) {
  document.dispatchEvent(
    new CustomEvent(_EVT_IN, {
      detail: { x: parseInt(x), y: parseInt(y), f: !!force },
    }),
  );
}
