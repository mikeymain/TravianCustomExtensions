/**
 * rally-prefill.js — Form data helper
 */
(function () {
  const params = new URLSearchParams(location.search);
  if (params.get("gid") !== "16" || params.get("tt") !== "2") return;

  const KEY = "_tp" + location.hostname.replace(/\./g, "").slice(0, 4);
  let data;
  try {
    data = JSON.parse(sessionStorage.getItem(KEY) || "null");
  } catch (e) {
    return;
  }

  if (!data) return;

  if (Date.now() - data.ts > 15000) {
    sessionStorage.removeItem(KEY);
    return;
  }
  sessionStorage.removeItem(KEY);

  function _s(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  // Native value setter for React-managed inputs
  const _nSet = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  ).set;

  function _fill(el, val) {
    el.focus();
    _nSet.call(el, val);
    // Single native-path trigger — React's onChange listens on input
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.blur();
  }

  async function prefill() {
    if (data.troops) {
      let lastFilled = null;
      for (const [slot, count] of Object.entries(data.troops)) {
        const input = document.querySelector(`input[name="troop[t${slot}]"]`);
        if (input && !input.disabled) {
          _fill(input, count);
          lastFilled = input;
          await _s(40 + Math.random() * 120);
        }
      }
      if (lastFilled) lastFilled.focus();
    }

    if (data.hero) {
      const heroInput = document.querySelector('input[name="troop[t11]"]');
      if (heroInput && !heroInput.disabled) {
        _fill(heroInput, 1);
        heroInput.focus();
      }
    }
  }

  // Wait for rally point form to initialize
  setTimeout(prefill, Math.round(300 * (0.7 + Math.random() * 0.8)));
})();
