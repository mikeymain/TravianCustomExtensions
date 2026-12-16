/**
 * utils.js — Pure utilities: escapeHTML, detectTribe, debug, log, sleep
 */

// Utility: XSS Prevention
const escapeHTML = (str) => {
  return String(str).replace(
    /[&<>'"]/g,
    (tag) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[
        tag
      ],
  );
};

// Parse a JSON object embedded in a script without executing any page code.
function readEmbeddedObject(text, start) {
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) {
      try { return JSON.parse(text.slice(start, i + 1)); } catch (_) { return null; }
    }
  }
  return null;
}

function detectTribe() {
  // Read the village's own field, irrespective of property order or object size.
  for (const script of document.querySelectorAll("script:not([src])")) {
    const text = script.textContent;
    for (const match of text.matchAll(/"village"\s*:\s*\{/g)) {
      const village = readEmbeddedObject(text, match.index + match[0].lastIndexOf("{"));
      const tribe = Number(village?.tribeId);
      if ([1, 2, 3, 6, 7, 8].includes(tribe)) return tribe;
    }
  }
  return null;
}

/**
 * Fetch /statistics/general and read tribe icon classes to determine server type.
 * The table contains <i class="tribe{N}_medium"> for each active tribe.
 * Tribe numbers 6/7 → 5-tribe; 8 → 6-tribe; only 1/2/3 → 3-tribe.
 * Returns "3-tribe", "5-tribe", "6-tribe", or null on failure.
 */
let _cachedServerType = undefined;
async function detectServerTypeFromStats() {
  if (_cachedServerType !== undefined) return _cachedServerType;
  try {
    const res = await fetch("/statistics/general", { credentials: "include" });
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, "text/html");

    let maxTribe = 0;

    // Scan all elements with tribe class references (icons, table rows, badges)
    doc.querySelectorAll("[class*='tribe']").forEach((el) => {
      const m = el.className.match(/tribe(\d+)/);
      if (m) maxTribe = Math.max(maxTribe, parseInt(m[1]));
    });

    // Scan inline scripts for tribeId values
    if (maxTribe <= 3) {
      doc.querySelectorAll("script:not([src])").forEach((script) => {
        for (const m of script.textContent.matchAll(
          /["']?tribeId["']?\s*[:=]\s*(\d)/g,
        )) {
          maxTribe = Math.max(maxTribe, parseInt(m[1]));
        }
      });
    }

    let result = null;
    if (maxTribe >= 8) result = "6-tribe";
    else if (maxTribe > 3) result = "5-tribe";
    else if (maxTribe > 0) result = "3-tribe";
    _cachedServerType = result;
    return result;
  } catch (_) {
    return null;
  }
}

/**
 * Detect server type from current page DOM (fast, synchronous fallback).
 * Returns "3-tribe", "5-tribe", "6-tribe", or null.
 */
function detectServerTypeFromDOM() {
  // Player's own tribe from inline scripts
  const playerTribe = detectTribe();
  if (playerTribe && playerTribe > 3) {
    return playerTribe >= 8 ? "6-tribe" : "5-tribe";
  }

  // Inline scripts with tribeId fields
  let maxTribe = 0;
  for (const script of document.querySelectorAll("script:not([src])")) {
    for (const m of script.textContent.matchAll(
      /["']?tribeId["']?\s*[:=]\s*(\d)/g,
    )) {
      maxTribe = Math.max(maxTribe, parseInt(m[1]));
    }
  }
  if (maxTribe >= 8) return "6-tribe";
  if (maxTribe > 3) return "5-tribe";

  // DOM tribe classes (profiles, tooltips)
  if (document.querySelector('[class*="tribe8"]')) return "6-tribe";
  if (document.querySelector('[class*="tribe6"],[class*="tribe7"]'))
    return "5-tribe";

  return null;
}

/**
 * Apply the correct troop data based on detected server type.
 * Uses DOM detection immediately, then refines from statistics page async.
 */
function applyServerTroopData() {
  // Immediate DOM-based detection (synchronous)
  const domType = detectServerTypeFromDOM();
  detectedServerType = domType;
  TROOP_DATA =
    domType === "3-tribe" ? TROOP_DATA_ORIGINAL : TROOP_DATA_REBALANCED;
  updateServerTypeBadge();

  // Async refinement from /statistics/general tribe distribution table. The
  // fetch waits a jittered moment so it does not fire the instant the map loads;
  // the panel itself is drawn without waiting.
  sleep(800).then(detectServerTypeFromStats).then((statsType) => {
    if (!statsType || statsType === detectedServerType) return;
    detectedServerType = statsType;
    TROOP_DATA =
      statsType === "3-tribe" ? TROOP_DATA_ORIGINAL : TROOP_DATA_REBALANCED;
    updateServerTypeBadge();
    renderResults();
  });

  return domType;
}

// Parse "_vpcoords" value into numeric {cx, cy} (defaults to 0|0).
function getCoords() {
  const raw = document.getElementById("_vpcoords")?.value || "";
  const [cx, cy] = raw.split("|").map((n) => parseInt(n) || 0);
  return { cx: cx || 0, cy: cy || 0 };
}

// Shortest toroidal delta on the wrapped map
function torusDelta(a, b) {
  let d = Math.abs(a - b);
  if (d > MAP_SIZE / 2) d = MAP_SIZE - d;
  return d;
}

// Find the village matching current _vpcoords, or null.
function getActiveVillage() {
  const { cx, cy } = getCoords();
  return getVillages().find((v) => v.x === cx && v.y === cy) || null;
}

// Storage key for the troop counts a Send link hands to the rally point. Keyed
// by target so a second Send in another tab does not overwrite the first; the
// rally page (rally-fill.js) builds the same key and removes it once read.
function rallyKey(targetMapId) {
  return "_tp" + location.hostname.replace(/\./g, "").slice(0, 4) + "_" + targetMapId;
}

// Saves { troops: { slot: count }, hero, ts } for the rally page the link opens.
// Extension storage, because a page's sessionStorage is not shared with the new tab.
function stashRallyPayload(href, payload) {
  const targetMapId = new URL(href, location.origin).searchParams.get("targetMapId");
  if (!targetMapId) return;
  // Travian redirects the Send URL (/build.php?gid=16…) to /building?id=16 and
  // may drop targetMapId, so the latest payload is also kept under "last".
  browser.storage.local
    .set({ [rallyKey(targetMapId)]: payload, [rallyKey("last")]: { ...payload, targetMapId } })
    .catch(() => {});
}

// Storage key for the hero HP loss the panel expected when a Send link was
// clicked. report-hp.js builds the same key and shows the value on the report.
function heroExpectKey() {
  return "_hx" + location.hostname.replace(/\./g, "").slice(0, 4);
}
const HERO_EXPECT_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const HERO_EXPECT_PER_TARGET = 5;

// Saves the expected hero HP loss range [lo, hi] (percent) for target "x|y".
function stashHeroExpectation(xy, lo, hi) {
  if (!/^-?\d+\|-?\d+$/.test(xy || "") || !Number.isFinite(lo) || !Number.isFinite(hi)) return;
  const key = heroExpectKey();
  const now = Date.now();
  browser.storage.local
    .get(key)
    .then((stored) => {
      const all = stored[key] && typeof stored[key] === "object" ? stored[key] : {};
      const next = {};
      for (const [k, list] of Object.entries(all)) {
        const kept = (Array.isArray(list) ? list : []).filter((e) => now - (Number(e?.ts) || 0) < HERO_EXPECT_MAX_AGE_MS);
        if (kept.length) next[k] = kept;
      }
      next[xy] = [...(next[xy] || []), { ts: now, lo: Math.min(lo, hi), hi: Math.max(lo, hi) }].slice(-HERO_EXPECT_PER_TARGET);
      return browser.storage.local.set({ [key]: next });
    })
    .catch(() => {});
}

// Reads data-xy / data-hp ("lo|hi") from a Send link and stores them.
function stashHeroExpectationFromLink(a) {
  if (!a.dataset.hp) return;
  const [lo, hi] = a.dataset.hp.split("|").map(Number);
  stashHeroExpectation(a.dataset.xy, lo, hi);
}

// CSS class for a hero HP-loss percentage
function hpClass(hp) {
  if (hp > 50) return "_vphp-high";
  if (hp > 25) return "_vphp-mid";
  if (hp > 10) return "_vphp-low";
  return "_vphp-ok";
}

function log(msg) {
  const el = document.getElementById("_vpdebug-log");
  if (el) el.value = `> ${escapeHTML(msg)}\n` + el.value;
}

function sleep(ms) {
  const jittered = Math.round(ms * (0.7 + Math.random() * 0.8));
  return new Promise((r) => setTimeout(r, jittered));
}
