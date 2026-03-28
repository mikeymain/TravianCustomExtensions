/**
 * page-bridge.js — Runs in MAIN world (page context).
 * Wraps Travian.api to intercept map/position responses and forwards tile
 * data to the isolated content scripts via CustomEvent on document.
 *
 * Channel names are derived from hostname — identical to what bridge.js computes
 * in the isolated world, so no cross-world handshake is needed.
 */
(function () {
  const _hn = location.hostname.replace(/\./g, "").slice(0, 6);
  const _ei = "_ei" + _hn; // isolated → page: move command
  const _eo = "_eo" + _hn; // page → isolated: move ack
  const _td = "_et" + _hn; // page → isolated: tile data

  function _tryWrap() {
    if (!window.Travian || !window.Travian.api) return false;
    if (Travian.api._ocWrapped) return true;

    const _orig = Travian.api;
    Travian.api = function (endpoint, opts) {
      const args = Array.prototype.slice.call(arguments);
      if (
        typeof endpoint === "string" &&
        endpoint.indexOf("map/position") !== -1 &&
        opts &&
        typeof opts === "object"
      ) {
        const _origSuccess = opts.success || function () {};
        opts.success = function (data) {
          try {
            document.dispatchEvent(
              new CustomEvent(_td, { detail: JSON.stringify(data) }),
            );
          } catch (_) {}
          return _origSuccess.apply(this, arguments);
        };
      }
      return _orig.apply(this, args);
    };
    Travian.api._ocWrapped = true;
    return true;
  }

  // Handle map movement commands from isolated world
  document.addEventListener(_ei, function (e) {
    try {
      const d = e.detail;
      const m =
        window.Travian &&
        window.Travian.Game &&
        window.Travian.Game.Map &&
        window.Travian.Game.Map._map;
      if (!m) return;
      if (d.f) {
        m.loading = false;
        if (m.updater) m.updater.loading = false;
      }
      if (m.loading && !d.f) {
        document.dispatchEvent(new CustomEvent(_eo, { detail: { s: "B" } }));
        return;
      }
      if (typeof m.moveTo === "function") m.moveTo(d.x, d.y);
      else if (typeof m.setPosition === "function") m.setPosition(d.x, d.y);
      document.dispatchEvent(new CustomEvent(_eo, { detail: { s: "K" } }));
    } catch (_) {
      document.dispatchEvent(new CustomEvent(_eo, { detail: { s: "E" } }));
    }
  });

  // Retry until Travian.api exists (may not be defined at document_idle yet)
  if (!_tryWrap()) {
    let _n = 0;
    const _iv = setInterval(function () {
      if (_tryWrap() || ++_n >= 60) clearInterval(_iv);
    }, 150);
  }
})();
