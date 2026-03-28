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

function detectTribe() {
  // Safely target the "village" JSON object in the page scripts.
  // This prevents the script from accidentally grabbing the "player" tribeId.
  for (const script of document.querySelectorAll("script:not([src])")) {
    const text = script.textContent;

    // Find where the village object starts
    const villageObjIndex = text.indexOf('"village"');
    if (villageObjIndex !== -1) {
      // Extract a small slice of text right after "village" is declared
      // (100 chars is usually plenty to catch the village's tribeId)
      const slice = text.substring(villageObjIndex, villageObjIndex + 100);
      const tribeMatch = slice.match(/["']?tribeId["']?\s*[:=]\s*([1-8])/);

      if (tribeMatch) {
        return Number(tribeMatch[1]);
      }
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
async function detectServerTypeFromStats() {
  try {
    await sleep(1200 + Math.random() * 1800);
    const res = await fetch("/statistics/general", {
      credentials: "include",
      referrer: location.origin + "/statistics",
      headers: {
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": navigator.language || "en-US,en;q=0.9",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "same-origin",
      },
    });
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, "text/html");

    let maxTribe = 0;
    doc.querySelectorAll("i[class]").forEach((el) => {
      const m = el.className.match(/\btribe(\d+)_medium\b/);
      if (m) maxTribe = Math.max(maxTribe, parseInt(m[1]));
    });

    if (maxTribe >= 8) return "6-tribe";
    if (maxTribe > 3) return "5-tribe";
    if (maxTribe > 0) return "3-tribe";
    return null;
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
  debug(
    "DETECT",
    `Server type (DOM): ${domType || "unknown — defaulting to rebalanced"}`,
  );
  updateServerTypeBadge();

  // Async refinement from /statistics/general tribe distribution table
  detectServerTypeFromStats().then((statsType) => {
    if (!statsType || statsType === detectedServerType) return;
    detectedServerType = statsType;
    TROOP_DATA =
      statsType === "3-tribe" ? TROOP_DATA_ORIGINAL : TROOP_DATA_REBALANCED;
    debug("DETECT", `Server type (stats): ${statsType}`);
    updateServerTypeBadge();
    renderResults();
  });

  return domType;
}

function debug() {}

function log(msg) {
  const el = document.getElementById("_vpdebug-log");
  if (el) el.value = `> ${escapeHTML(msg)}\n` + el.value;
}

function sleep(ms) {
  const jittered = Math.round(ms * (0.7 + Math.random() * 0.8));
  return new Promise((r) => setTimeout(r, jittered));
}
