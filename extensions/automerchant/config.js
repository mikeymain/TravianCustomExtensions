/**
 * Travian NPC Resource Helper - Configuration & Data
 *
 * Supports two server types:
 *   "classic"    — 3-tribe servers (Romans, Teutons, Gauls) with original costs
 *   "rebalanced" — 6-tribe servers (Community Week / Legends) with adjusted costs
 *                  for Romans/Gauls + Egyptians, Huns, Spartans
 *
 * NPC.TROOP_DATA is set at load time based on auto-detection.
 */

/* exported NPC */
/* eslint-disable no-redeclare */
var NPC = NPC || {};

NPC.CONFIG = {
	DEBUG: false,
	STEALTH: true,

	// Human-like delays between input value changes (milliseconds)
	INPUT_DELAYS: {
		RATIO: { MIN: 50, MAX: 350 }, // NPC ratio distribution (fast, same dialog)
		MARKET: { MIN: 500, MAX: 900 }, // Market send form (slower, external transfer)
		HERO: { MIN: 500, MAX: 950 }, // Hero inventory fill (fixed 500ms between inputs)
	},
};

NPC.STORAGE_KEYS = {
	NEEDED_AMOUNTS: "_t4na",
	PENDING_TROOP: "_t4pt",
};

NPC.RESOURCE_NAMES = ["Lumber", "Clay", "Iron", "Crop"];
NPC.RESOURCE_ICONS = [
	'<i class="r1"></i>',
	'<i class="r2"></i>',
	'<i class="r3"></i>',
	'<i class="r4"></i>',
];
NPC.RESOURCE_INPUT_NAMES = ["lumber", "clay", "iron", "crop"];

// ---- Shared troops (identical costs on both server types) ----

const _TEUTONS = {
	id: 2,
	name: "Teutons",
	troops: [
		{ name: "Clubswinger", unit: "u11", cost: [95, 75, 40, 40] },
		{ name: "Spearman", unit: "u12", cost: [145, 70, 85, 40] },
		{ name: "Axeman", unit: "u13", cost: [130, 120, 170, 70] },
		{ name: "Scout", unit: "u14", cost: [160, 100, 50, 50] },
		{ name: "Paladin", unit: "u15", cost: [370, 270, 290, 75] },
		{ name: "Teutonic Knight", unit: "u16", cost: [450, 515, 480, 80] },
		{ name: "Ram", unit: "u17", cost: [1000, 300, 350, 70] },
		{ name: "Catapult", unit: "u18", cost: [900, 1200, 600, 60] },
		{ name: "Chief", unit: "u19", cost: [35500, 26600, 25000, 27200] },
		{ name: "Settler", unit: "u20", cost: [5800, 4400, 4600, 5200] },
	],
};

const _EGYPTIANS = {
	id: 6,
	name: "Egyptians",
	troops: [
		{ name: "Slave Militia", unit: "u51", cost: [45, 60, 30, 15] },
		{ name: "Ash Warden", unit: "u52", cost: [115, 100, 145, 60] },
		{ name: "Khopesh Warrior", unit: "u53", cost: [170, 180, 220, 80] },
		{ name: "Sopdu Explorer", unit: "u54", cost: [170, 150, 20, 40] },
		{ name: "Anhur Guard", unit: "u55", cost: [360, 330, 280, 120] },
		{ name: "Resheph Chariot", unit: "u56", cost: [450, 560, 610, 180] },
		{ name: "Ram", unit: "u57", cost: [995, 575, 340, 80] },
		{ name: "Stone Catapult", unit: "u58", cost: [980, 1510, 660, 100] },
		{ name: "Nomarch", unit: "u59", cost: [34000, 50000, 34000, 42000] },
		{ name: "Settler", unit: "u60", cost: [4560, 5890, 4370, 4180] },
	],
};

const _HUNS = {
	id: 7,
	name: "Huns",
	troops: [
		{ name: "Mercenary", unit: "u61", cost: [130, 80, 40, 40] },
		{ name: "Bowman", unit: "u62", cost: [140, 110, 60, 60] },
		{ name: "Spotter", unit: "u63", cost: [170, 150, 20, 40] },
		{ name: "Steppe Rider", unit: "u64", cost: [290, 370, 190, 45] },
		{ name: "Marksman", unit: "u65", cost: [320, 350, 330, 50] },
		{ name: "Marauder", unit: "u66", cost: [450, 560, 610, 140] },
		{ name: "Ram", unit: "u67", cost: [1060, 330, 360, 70] },
		{ name: "Mangonel", unit: "u68", cost: [950, 1280, 620, 60] },
		{ name: "Logades", unit: "u69", cost: [37200, 27600, 25200, 27600] },
		{ name: "Settler", unit: "u70", cost: [6100, 4600, 4800, 5400] },
	],
};

const _SPARTANS = {
	id: 8,
	name: "Spartans",
	troops: [
		{ name: "Hoplite", unit: "u71", cost: [110, 185, 110, 35] },
		{ name: "Sentinel", unit: "u72", cost: [185, 150, 35, 75] },
		{ name: "Shieldsman", unit: "u73", cost: [145, 95, 245, 45] },
		{ name: "Twinsteel Therion", unit: "u74", cost: [130, 200, 400, 65] },
		{ name: "Elpida Rider", unit: "u75", cost: [555, 445, 330, 110] },
		{ name: "Corinthian Crusher", unit: "u76", cost: [660, 495, 995, 165] },
		{ name: "Ram", unit: "u77", cost: [525, 260, 790, 130] },
		{ name: "Ballista", unit: "u78", cost: [550, 1240, 825, 135] },
		{ name: "Ephor", unit: "u79", cost: [33450, 30665, 36240, 13935] },
		{ name: "Settler", unit: "u80", cost: [5115, 5580, 6045, 3255] },
	],
};

// ---- Classic 3-tribe server data (original costs) ----

NPC._TROOP_DATA_CLASSIC = {
	romans: {
		id: 1,
		name: "Romans",
		troops: [
			{ name: "Legionnaire", unit: "u1", cost: [120, 100, 150, 30] },
			{ name: "Praetorian", unit: "u2", cost: [100, 130, 160, 70] },
			{ name: "Imperian", unit: "u3", cost: [150, 160, 210, 80] },
			{ name: "Equites Legati", unit: "u4", cost: [140, 160, 20, 40] },
			{ name: "Equites Imperatoris", unit: "u5", cost: [550, 440, 320, 100] },
			{ name: "Equites Caesaris", unit: "u6", cost: [550, 640, 800, 180] },
			{ name: "Battering Ram", unit: "u7", cost: [900, 360, 500, 70] },
			{ name: "Fire Catapult", unit: "u8", cost: [950, 1350, 600, 90] },
			{ name: "Senator", unit: "u9", cost: [30750, 27200, 45000, 37500] },
			{ name: "Settler", unit: "u10", cost: [4600, 4200, 5800, 4400] },
		],
	},
	teutons: _TEUTONS,
	gauls: {
		id: 3,
		name: "Gauls",
		troops: [
			{ name: "Phalanx", unit: "u21", cost: [100, 130, 55, 30] },
			{ name: "Swordsman", unit: "u22", cost: [140, 150, 185, 60] },
			{ name: "Pathfinder", unit: "u23", cost: [170, 150, 20, 40] },
			{ name: "Theutates Thunder", unit: "u24", cost: [350, 450, 230, 60] },
			{ name: "Druidrider", unit: "u25", cost: [360, 330, 280, 120] },
			{ name: "Haeduan", unit: "u26", cost: [500, 620, 675, 170] },
			{ name: "Battering Ram", unit: "u27", cost: [950, 555, 330, 75] },
			{ name: "Trebuchet", unit: "u28", cost: [960, 1450, 630, 90] },
			{ name: "Chieftain", unit: "u29", cost: [30750, 45400, 31000, 37500] },
			{ name: "Settler", unit: "u30", cost: [4400, 5600, 4200, 3900] },
		],
	},
};

// ---- Rebalanced 6-tribe server data (Community Week / Legends) ----

NPC._TROOP_DATA_REBALANCED = {
	romans: {
		id: 1,
		name: "Romans",
		troops: [
			{ name: "Legionnaire", unit: "u1", cost: [100, 80, 130, 30] },
			{ name: "Praetorian", unit: "u2", cost: [100, 120, 150, 60] },
			{ name: "Imperian", unit: "u3", cost: [150, 160, 210, 80] },
			{ name: "Equites Legati", unit: "u4", cost: [140, 160, 20, 40] },
			{ name: "Equites Imperatoris", unit: "u5", cost: [480, 380, 280, 80] },
			{ name: "Equites Caesaris", unit: "u6", cost: [550, 640, 800, 180] },
			{ name: "Battering Ram", unit: "u7", cost: [900, 360, 500, 70] },
			{ name: "Fire Catapult", unit: "u8", cost: [950, 1350, 600, 90] },
			{ name: "Senator", unit: "u9", cost: [30750, 27200, 45000, 37500] },
			{ name: "Settler", unit: "u10", cost: [4600, 4200, 5800, 4400] },
		],
	},
	teutons: _TEUTONS,
	gauls: {
		id: 3,
		name: "Gauls",
		troops: [
			{ name: "Phalanx", unit: "u21", cost: [100, 130, 55, 30] },
			{ name: "Swordsman", unit: "u22", cost: [140, 150, 185, 60] },
			{ name: "Pathfinder", unit: "u23", cost: [170, 150, 20, 40] },
			{ name: "Theutates Thunder", unit: "u24", cost: [320, 415, 210, 55] },
			{ name: "Druidrider", unit: "u25", cost: [360, 330, 280, 120] },
			{ name: "Haeduan", unit: "u26", cost: [485, 600, 650, 165] },
			{ name: "Battering Ram", unit: "u27", cost: [950, 555, 330, 75] },
			{ name: "Trebuchet", unit: "u28", cost: [960, 1450, 630, 90] },
			{ name: "Chieftain", unit: "u29", cost: [30750, 45400, 31000, 37500] },
			{ name: "Settler", unit: "u30", cost: [4400, 5600, 4200, 3900] },
		],
	},
	egyptians: _EGYPTIANS,
	huns: _HUNS,
	spartans: _SPARTANS,
};

// ---- Server type detection & active data ----

/**
 * Detect whether this server has 6 tribes (rebalanced) or 3 tribes (classic).
 * Checks for Egyptian/Hun/Spartan unit classes or tribe registration options.
 */
NPC.detectServerType = function () {
	// Check for any Egyptian/Hun/Spartan unit on the page
	const newTribeUnits = document.querySelector(
		'[class*=" u5"], [class*=" u6"], [class*=" u7"], [class*=" u8"]',
	);
	if (newTribeUnits) return "rebalanced";

	// Check tribe registration options (during account creation)
	const tribeOptions = document.querySelectorAll(
		'[class*="tribeSmall6"], [class*="tribeSmall7"], [class*="tribeSmall8"]',
	);
	if (tribeOptions.length > 0) return "rebalanced";

	// Check inline scripts for tribe IDs > 5
	const scripts = document.querySelectorAll("script:not([src])");
	for (const s of scripts) {
		if (/["']?tribe["']?\s*[:=]\s*[678]/.test(s.textContent))
			return "rebalanced";
	}

	// Default: classic
	return "classic";
};

/** Current server type: "classic" or "rebalanced" */
NPC.serverType = "classic";

/** Active troop data (set by applyServerType) */
NPC.TROOP_DATA = NPC._TROOP_DATA_CLASSIC;

/**
 * Switch the active troop data to match the given server type.
 * @param {"classic"|"rebalanced"} type
 */
NPC.applyServerType = function (type) {
	NPC.serverType = type;
	NPC.TROOP_DATA =
		type === "rebalanced"
			? NPC._TROOP_DATA_REBALANCED
			: NPC._TROOP_DATA_CLASSIC;
};
