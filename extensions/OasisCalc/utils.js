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
 * Detect whether this is a 3-tribe or 5/6-tribe (rebalanced) server.
 * Returns "3-tribe", "5-tribe", "6-tribe", or null if undetermined.
 *
 * Detection methods (in priority order):
 * 1. Player's own tribeId > 3 → definitely multi-tribe
 * 2. Inline scripts contain tribe references > 3 (game config, player data)
 * 3. DOM elements with tribe-specific CSS classes (tribe6, tribe7, tribe8)
 */
function detectServerType() {
	// Method 1: Player's own tribe is an extended tribe
	const playerTribe = detectTribe();
	if (playerTribe && playerTribe > 3) {
		return playerTribe >= 8 ? "6-tribe" : "5-tribe";
	}

	// Method 2: Scan inline scripts for tribeId references > 3
	// The game embeds player/config data with tribeId fields in JSON
	let hasTribe8 = false;
	let hasExtended = false;
	for (const script of document.querySelectorAll("script:not([src])")) {
		const text = script.textContent;
		// Match tribeId values in JSON config (e.g. "tribeId":6 or tribeId: 7)
		const tribeMatches = text.matchAll(/["']?tribeId["']?\s*[:=]\s*(\d)/g);
		for (const m of tribeMatches) {
			const tid = parseInt(m[1]);
			if (tid >= 8) hasTribe8 = true;
			if (tid > 3) hasExtended = true;
		}
	}
	if (hasTribe8) return "6-tribe";
	if (hasExtended) return "5-tribe";

	// Method 3: Check DOM for tribe-specific CSS classes
	// Statistics pages, player profiles, and map tooltips use classes like "tribe6"
	if (document.querySelector('[class*="tribe8"], .tribe8')) return "6-tribe";
	if (document.querySelector('[class*="tribe6"], [class*="tribe7"], .tribe6, .tribe7'))
		return "5-tribe";

	return null;
}

/**
 * Apply the correct troop data based on detected server type.
 * Call once on extension init.
 */
function applyServerTroopData() {
	const serverType = detectServerType();
	detectedServerType = serverType;

	if (serverType === "3-tribe") {
		TROOP_DATA = TROOP_DATA_ORIGINAL;
	} else {
		// 5-tribe, 6-tribe, or null (default to rebalanced as most common)
		TROOP_DATA = TROOP_DATA_REBALANCED;
	}

	debug("DETECT", `Server type: ${serverType || "unknown (defaulting to rebalanced)"}`);
	return serverType;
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
