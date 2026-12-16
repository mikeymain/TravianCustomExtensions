/**
 * report-types.js — Remembers the result type of spy reports shown in the
 * report list, so the farm list can tell detected and failed spies apart.
 *
 * The farm list's Last raid column only has an icon for spies that stayed
 * undetected; detected (iReport16) and failed (iReport17) spies get none.
 * Reads the report list the player opens: no requests, no clicks.
 */
(() => {
  const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef
  const KEY = "rt_" + location.hostname;
  // iReport15 undetected, iReport16 detected, iReport17 failed.
  const SPY_TYPES = new Set([15, 16, 17]);
  const MAX_REPORTS = 2000;
  let saved = null;
  let timer = 0;

  function readList() {
    const found = {};
    for (const icon of document.querySelectorAll("img.iReport")) {
      const type = Number(icon.className.match(/\biReport(\d+)\b/)?.[1]);
      if (!SPY_TYPES.has(type)) continue;
      const href = icon.closest("tr")?.querySelector("a[href*='id=']")?.getAttribute("href");
      const id = href?.match(/[?&]id=(\d+)/)?.[1];
      if (id) found[id] = type;
    }
    return found;
  }

  function trim(types) {
    const ids = Object.keys(types);
    if (ids.length <= MAX_REPORTS) return types;
    const keep = ids.sort((a, b) => Number(b) - Number(a)).slice(0, MAX_REPORTS);
    return Object.fromEntries(keep.map((id) => [id, types[id]]));
  }

  function save() {
    if (!saved) return;
    const found = readList();
    const changed = Object.keys(found).filter((id) => saved[id] !== found[id]);
    if (!changed.length) return;
    saved = trim({ ...saved, ...found });
    browser.storage.local.set({ [KEY]: saved });
  }

  browser.storage.local.get([KEY]).then((data) => {
    const stored = data?.[KEY];
    saved = stored && typeof stored === "object" ? stored : {};
    save();
  });
  const root = document.getElementById("content") || document.body;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(save, 300);
  }).observe(root, { childList: true, subtree: true });
})();
