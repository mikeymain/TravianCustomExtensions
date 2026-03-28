/**
 * page-bridge.js — Runs in MAIN world (page context).
 * Wraps Travian.api to intercept map/position responses and forwards tile
 * data to the isolated content scripts via CustomEvent on document.
 */
(function () {
  function _mkSuffix() {
    const h = location.hostname.replace(/\./g, "").slice(0, 4);
    const c = document.cookie.length & 0xff;
    const t = Math.floor(Date.now() / 3600000) & 0xffff;
    const n = (c * 31 + t) & 0xfffff;
    return h + n.toString(36);
  }
  const _td = "_t" + _mkSuffix();

  let _wrapped = false;

  function _tryWrap() {
    if (!window.Travian || !window.Travian.api) return false;
    if (_wrapped) return true;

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
    _wrapped = true;
    return true;
  }

  if (!_tryWrap()) {
    let _n = 0;
    const _iv = setInterval(function () {
      if (_tryWrap() || ++_n >= 60) clearInterval(_iv);
    }, 150);
  }
})();
