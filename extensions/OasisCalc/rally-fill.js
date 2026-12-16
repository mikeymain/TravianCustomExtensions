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
  const REFILL_POLL_MS = 250;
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

  // Sets every wanted slot whose field is present, enabled and not already at
  // the count. Slots the user has typed into are left alone.
  function applyCounts(wanted, userSlots) {
    const fields = troopFields();
    for (const [slot, count] of wanted) {
      if (userSlots.has(slot)) continue;
      const input = fields.get(slot);
      if (input && !input.disabled && input.value !== String(count)) setAmount(input, count);
    }
  }

  // The hero field can render or enable after the unit fields, and the page's
  // form can redraw and clear an amount after it was set. Until the timeout,
  // missing or cleared amounts are set again. Value resets fire no mutation,
  // so a short poll runs beside the observer.
  function fill(payload) {
    const wanted = pendingCounts(payload);
    if (!wanted.size) return;
    const userSlots = new Set();
    const onUserEdit = (e) => {
      if (!e.isTrusted) return;
      const m = typeof e.target?.name === "string" && e.target.name.match(SLOT_RE);
      if (m) userSlots.add(Number(m[1]));
    };
    const apply = () => applyCounts(wanted, userSlots);
    document.addEventListener("input", onUserEdit, true);
    document.addEventListener("keydown", onUserEdit, true);
    apply();
    const obs = new MutationObserver(apply);
    obs.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    const poll = setInterval(apply, REFILL_POLL_MS);
    setTimeout(() => {
      obs.disconnect();
      clearInterval(poll);
      document.removeEventListener("input", onUserEdit, true);
      document.removeEventListener("keydown", onUserEdit, true);
    }, WAIT_FOR_FIELDS_MS);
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

  // Runs at document_start: the payload read takes milliseconds, so amounts
  // are set as soon as the form renders. Pages without a pending Send never
  // start the field observer.
  async function run() {
    const payload = await readPayload();
    if (!payload) return;
    if (!(await waitForFields())) return;
    browser.storage.local
      .remove([...keys, payload.targetMapId ? prefix + payload.targetMapId : null].filter(Boolean))
      .catch(() => {});
    fill(payload);
  }

  run();
})();
