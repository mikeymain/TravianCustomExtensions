/**
 * rally-fill.js — On the rally point's send-troops page opened by a map panel
 * Send link, fill the unit amount fields with the counts the link stored
 * (stashRallyPayload in utils.js). Never submits: the user checks and sends.
 *
 * Travian redirects the Send URL (/build.php?gid=16&tt=2&targetMapId=…) to
 * /building?id=16 and may drop the query, so the page is recognised by its
 * troop fields, and the payload is looked up by target when the URL still has
 * one, else as the most recent Send.
 */
(() => {
  const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef
  const prefix = "_tp" + location.hostname.replace(/\./g, "").slice(0, 4) + "_"; // rallyKey() in utils.js
  const urlTarget = new URLSearchParams(location.search).get("targetMapId");
  const keys = /^\d+$/.test(urlTarget || "") ? [prefix + urlTarget, prefix + "last"] : [prefix + "last"];
  const MAX_AGE_MS = 2 * 60 * 1000;
  const HERO_SLOT = 11;
  const WAIT_FOR_FIELDS_MS = 10000;
  // Unit fields are named troop[t1]..troop[t11] (t11 = hero).
  const SLOT_RE = /troop.*\bt(\d{1,2})\]?$/i;

  function troopFields() {
    const fields = new Map();
    for (const input of document.querySelectorAll("input[name]")) {
      const m = input.name.match(SLOT_RE);
      if (m) fields.set(Number(m[1]), input);
    }
    return fields;
  }

  // Sets the value through the native setter and fires input/change, so the
  // page's own script (plain or React-controlled form) registers the amount.
  function setAmount(input, count) {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
    if (setter) setter.call(input, String(count));
    else input.value = String(count);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // Slot → count still to fill. Counts of zero or less are dropped.
  function pendingCounts(payload) {
    const counts = { ...(payload.troops || {}) };
    if (payload.hero) counts[HERO_SLOT] = 1;
    const pending = new Map();
    for (const [slot, raw] of Object.entries(counts)) {
      const count = parseInt(raw, 10);
      if (count > 0) pending.set(Number(slot), count);
    }
    return pending;
  }

  // Fills every pending slot whose field is present and enabled, and returns
  // the slots still waiting.
  function fillReady(pending) {
    const fields = troopFields();
    const left = new Map();
    for (const [slot, count] of pending) {
      const input = fields.get(slot);
      if (input && !input.disabled) setAmount(input, count);
      else left.set(slot, count);
    }
    return left;
  }

  // The hero field can render or enable after the unit fields, so slots not
  // ready on the first pass are filled when they appear, until the timeout.
  function fill(payload) {
    let pending = fillReady(pendingCounts(payload));
    if (!pending.size) return;
    const obs = new MutationObserver(() => {
      pending = fillReady(pending);
      if (pending.size) return;
      obs.disconnect();
      clearTimeout(timer);
    });
    obs.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    const timer = setTimeout(() => obs.disconnect(), WAIT_FOR_FIELDS_MS);
  }

  // Resolves with the troop fields once the form has rendered, or null.
  function waitForFields() {
    return new Promise((resolve) => {
      const found = troopFields();
      if (found.size) return resolve(found);
      const obs = new MutationObserver(() => {
        const fields = troopFields();
        if (!fields.size) return;
        obs.disconnect();
        clearTimeout(timer);
        resolve(fields);
      });
      obs.observe(document.documentElement, { childList: true, subtree: true });
      const timer = setTimeout(() => {
        obs.disconnect();
        resolve(null);
      }, WAIT_FOR_FIELDS_MS);
    });
  }

  async function readPayload() {
    let stored;
    try {
      stored = await browser.storage.local.get(keys);
    } catch {
      return null;
    }
    const payload = keys.map((k) => stored[k]).find(Boolean);
    if (!payload || Date.now() - (Number(payload.ts) || 0) > MAX_AGE_MS) return null;
    // A "last" payload for another target must not fill this one.
    if (urlTarget && payload.targetMapId && String(payload.targetMapId) !== urlTarget) return null;
    return payload;
  }

  async function run() {
    if (!(await waitForFields())) return;
    const payload = await readPayload();
    if (!payload) return;
    browser.storage.local
      .remove([...keys, payload.targetMapId ? prefix + payload.targetMapId : null].filter(Boolean))
      .catch(() => {});
    fill(payload);
  }

  run();
})();
