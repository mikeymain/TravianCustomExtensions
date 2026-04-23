/**
 * bridge.js — Isolated world bridge.
 * Receives cropper/oasis data and nav progress from page-bridge.js.
 */
const CropBridge = (function () {
  function _mkChannel() {
    const h = location.hostname.replace(/\./g, "").slice(0, 4);
    const c = document.cookie.length & 0xff;
    const t = Math.floor(Date.now() / 3600000) & 0xffff;
    const n = (c * 31 + t) & 0xfffff;
    return "cf" + h + n.toString(36);
  }

  const _ch = _mkChannel();
  let _onData = null;
  let _onNavProgress = null;

  function init(dataCallback, navProgressCallback) {
    _onData = dataCallback;
    _onNavProgress = navProgressCallback;

    document.addEventListener(_ch, function (e) {
      try {
        const msg = JSON.parse(e.detail);
        if (msg.type === "scan" || msg.type === "tiles") {
          if (_onData) _onData(msg.data);
        } else if (msg.type === "navProgress") {
          if (_onNavProgress) _onNavProgress(msg.data);
        }
      } catch (_) {}
    });
  }

  function requestScan() {
    document.dispatchEvent(new CustomEvent(_ch + "_scan"));
  }

  /**
   * Push previously stored seen blocks into MAIN world so _seenTiles/_seenBlocks
   * are pre-populated from storage on page load.
   * @param {Array} blocks - [[bx, by], ...]
   */
  function seedSeenBlocks(blocks) {
    document.dispatchEvent(
      new CustomEvent(_ch + "_seenBlocksInit", {
        detail: JSON.stringify(blocks),
      }),
    );
  }

  function clearSeenBlocks() {
    document.dispatchEvent(new CustomEvent(_ch + "_seenBlocksClear"));
  }

  return {
    init: init,
    requestScan: requestScan,
    seedSeenBlocks: seedSeenBlocks,
    clearSeenBlocks: clearSeenBlocks,
  };
})();
