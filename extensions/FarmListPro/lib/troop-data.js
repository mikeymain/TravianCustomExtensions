// Unit data per server-type. Sources:
//   5-tribe (T4 / T4.FS, Romans/Teutons/Gauls/Egyptians/Huns):
//       github.com/kirilloid/travian — base/units.ts + t4.fs/units.ts
//   6-tribe (Community Week rebalance — Romans/Teutons/Gauls):
//       https://support.travian.com/en/support/solutions/articles/
//           7000096303 / 7000096305 / 7000096306
//   6-tribe Egyptians, Huns, Spartans: not yet published by Travian;
//       fall back to 5-tribe values for now (marked with TODO-6tribe).
//
// Field map:
//   speed        = fields per hour (1x server)
//   carry        = loot capacity
//   a            = attack
//   di           = defense vs infantry
//   dc           = defense vs cavalry
//   crop         = upkeep (1 = normal infantry, 2-6 for mounted/siege)
//   cost         = { wood, clay, iron, crop }
//   scout: true  = pure scouting unit (no carry, no attack)

// Base (5-tribe) — applies to 3-tribe and 5-tribe servers unchanged.
const UNITS_5T = {
	// ───────────────────────────── ROMANS ─────────────────────────────
	legionnaire:  { tribe: 'roman', speed:  6, carry:  50, a: 40,  di: 35,  dc: 50,  crop: 1, cost: { wood:  120, clay:  100, iron:  150, crop:   30 } },
	praetorian:   { tribe: 'roman', speed:  5, carry:  20, a: 30,  di: 65,  dc: 35,  crop: 1, cost: { wood:  100, clay:  130, iron:  160, crop:   70 } },
	imperian:     { tribe: 'roman', speed:  7, carry:  50, a: 70,  di: 40,  dc: 25,  crop: 1, cost: { wood:  150, clay:  160, iron:  210, crop:   80 } },
	eqLegatus:    { tribe: 'roman', speed: 16, carry:   0, a:  0,  di: 20,  dc: 10,  crop: 2, cost: { wood:  140, clay:  160, iron:   20, crop:   40 }, scout: true },
	eqImperatoris:{ tribe: 'roman', speed: 14, carry: 100, a: 120, di: 65,  dc: 50,  crop: 3, cost: { wood:  550, clay:  440, iron:  320, crop:  100 } },
	eqCaesaris:   { tribe: 'roman', speed: 10, carry:  70, a: 180, di: 80,  dc: 105, crop: 4, cost: { wood:  550, clay:  640, iron:  800, crop:  180 } },
	ram:          { tribe: 'roman', speed:  4, carry:   0, a: 60,  di: 30,  dc: 75,  crop: 3, cost: { wood:  900, clay:  360, iron:  500, crop:   70 } },
	catapult:     { tribe: 'roman', speed:  3, carry:   0, a: 75,  di: 60,  dc: 10,  crop: 6, cost: { wood:  950, clay: 1350, iron:  600, crop:   90 } },

	// ─────────────────────────── TEUTONS ───────────────────────────
	clubswinger:  { tribe: 'teuton', speed: 7, carry: 60, a:  40, di:  20, dc:   5, crop: 1, cost: { wood:   95, clay:   75, iron:   40, crop:   40 } },
	spearman:     { tribe: 'teuton', speed: 7, carry: 40, a:  10, di:  35, dc:  60, crop: 1, cost: { wood:  145, clay:   70, iron:   85, crop:   40 } },
	axeman:       { tribe: 'teuton', speed: 6, carry: 50, a:  60, di:  30, dc:  30, crop: 1, cost: { wood:  130, clay:  120, iron:  170, crop:   70 } },
	scout:        { tribe: 'teuton', speed: 9, carry:  0, a:   0, di:  10, dc:   5, crop: 1, cost: { wood:  160, clay:  100, iron:   50, crop:   50 }, scout: true },
	paladin:      { tribe: 'teuton', speed:10, carry:110, a:  55, di: 100, dc:  40, crop: 2, cost: { wood:  370, clay:  270, iron:  290, crop:   75 } },
	tKnight:      { tribe: 'teuton', speed: 9, carry: 80, a: 150, di:  50, dc:  75, crop: 3, cost: { wood:  450, clay:  515, iron:  480, crop:   80 } },
	ramTeuton:    { tribe: 'teuton', speed: 4, carry:  0, a:  65, di:  30, dc:  80, crop: 3, cost: { wood: 1000, clay:  300, iron:  350, crop:   70 } },
	catapultTeuton:{tribe: 'teuton', speed: 3, carry:  0, a:  50, di:  60, dc:  10, crop: 6, cost: { wood:  900, clay: 1200, iron:  600, crop:   60 } },

	// ────────────────────────────── GAULS ──────────────────────────────
	phalanx:      { tribe: 'gaul', speed: 7, carry: 35, a:  15, di:  40, dc:  50, crop: 1, cost: { wood:  100, clay:  130, iron:   55, crop:   30 } },
	swordsman:    { tribe: 'gaul', speed: 6, carry: 45, a:  65, di:  35, dc:  20, crop: 1, cost: { wood:  140, clay:  150, iron:  185, crop:   60 } },
	pathfinder:   { tribe: 'gaul', speed:17, carry:  0, a:   0, di:  20, dc:  10, crop: 2, cost: { wood:  170, clay:  150, iron:   20, crop:   40 }, scout: true },
	thunder:	  { tribe: 'gaul', speed:19, carry: 75, a:  90, di:  25, dc:  40, crop: 2, cost: { wood:  350, clay:  450, iron:  230, crop:   60 } },
	druidrider:   { tribe: 'gaul', speed:16, carry: 35, a:  45, di: 115, dc:  55, crop: 2, cost: { wood:  360, clay:  330, iron:  280, crop:  120 } },
	haeduan:      { tribe: 'gaul', speed:13, carry: 65, a: 140, di:  50, dc: 165, crop: 3, cost: { wood:  500, clay:  620, iron:  675, crop:  170 } },
	ramGaul:      { tribe: 'gaul', speed: 4, carry:  0, a:  50, di:  30, dc: 105, crop: 3, cost: { wood:  950, clay:  555, iron:  330, crop:   75 } },
	trebuchet:    { tribe: 'gaul', speed: 3, carry:  0, a:  70, di:  45, dc:  10, crop: 6, cost: { wood:  960, clay: 1450, iron:  630, crop:   90 } },

	// ───────────────────────────── EGYPTIANS ─────────────────────────────
	slaveMilitia: { tribe: 'egyptian', speed: 7, carry: 15, a:  10, di:  30, dc:  20, crop: 1, cost: { wood:   45, clay:   60, iron:   30, crop:   15 } },
	ashWarden:    { tribe: 'egyptian', speed: 6, carry: 45, a:  30, di:  55, dc:  40, crop: 1, cost: { wood:  115, clay:  100, iron:  145, crop:   60 } },
	khopeshWarrior:{tribe: 'egyptian', speed: 7, carry: 50, a:  65, di:  50, dc:  20, crop: 1, cost: { wood:  170, clay:  180, iron:  220, crop:   80 } },
	sopduExplorer:{ tribe: 'egyptian', speed:16, carry:  0, a:   0, di:  20, dc:  10, crop: 2, cost: { wood:  170, clay:  150, iron:   20, crop:   40 }, scout: true },
	anhurGuard:   { tribe: 'egyptian', speed:15, carry: 50, a:  50, di: 110, dc:  50, crop: 2, cost: { wood:  360, clay:  330, iron:  280, crop:  120 } },
	reshephChariot:{tribe: 'egyptian', speed:10, carry: 70, a: 110, di: 120, dc: 150, crop: 3, cost: { wood:  450, clay:  560, iron:  610, crop:  180 } },
	ramEgyptian:  { tribe: 'egyptian', speed: 4, carry:  0, a:  55, di:  30, dc:  95, crop: 3, cost: { wood:  995, clay:  575, iron:  340, crop:   80 } },
	stonethrower: { tribe: 'egyptian', speed: 3, carry:  0, a:  65, di:  55, dc:  10, crop: 6, cost: { wood:  980, clay: 1510, iron:  660, crop:  100 } },

	// ──────────────────────────────── HUNS ────────────────────────────────
	mercenary:    { tribe: 'hun', speed: 6, carry: 50, a:  35, di:  40, dc:  30, crop: 1, cost: { wood:  130, clay:   80, iron:   40, crop:   40 } },
	bowman:       { tribe: 'hun', speed: 6, carry: 30, a:  50, di:  30, dc:  10, crop: 1, cost: { wood:  140, clay:  110, iron:   60, crop:   60 } },
	spotter:      { tribe: 'hun', speed:19, carry:  0, a:   0, di:  20, dc:  10, crop: 2, cost: { wood:  170, clay:  150, iron:   20, crop:   40 }, scout: true },
	steppeRider:  { tribe: 'hun', speed:16, carry:115, a: 120, di:  30, dc:  15, crop: 2, cost: { wood:  290, clay:  370, iron:  190, crop:   45 } },
	marksman:     { tribe: 'hun', speed:16, carry:105, a: 115, di:  80, dc:  70, crop: 2, cost: { wood:  320, clay:  350, iron:  330, crop:   50 } },
	marauder:     { tribe: 'hun', speed:14, carry: 80, a: 180, di:  60, dc:  40, crop: 3, cost: { wood:  450, clay:  560, iron:  610, crop:  140 } },
	logades:      { tribe: 'hun', speed: 4, carry:  0, a:  65, di:  30, dc:  90, crop: 3, cost: { wood: 1060, clay:  330, iron:  360, crop:   70 } },
	ballista:     { tribe: 'hun', speed: 3, carry:  0, a:  45, di:  55, dc:  10, crop: 6, cost: { wood:  950, clay: 1280, iron:  620, crop:   60 } },
};

// 6-tribe (Community Week rebalance). Only the units Travian published
// rebalanced values for are included here; unpublished tribes inherit
// from 5-tribe via the resolver below (see UNITS_6T_OVERLAY).
const UNITS_6T_OVERLAY = {
	// ───────────────────────── ROMANS (rebalanced) ─────────────────────────
	legionnaire:  { tribe: 'roman', speed:  7, carry:  50, a:  50, di: 40,  dc: 55,  crop: 1, cost: { wood:  100, clay:   80, iron:  130, crop:   30 } },
	praetorian:   { tribe: 'roman', speed:  6, carry:  20, a:  30, di: 65,  dc: 35,  crop: 1, cost: { wood:  100, clay:  120, iron:  150, crop:   60 } },
	imperian:     { tribe: 'roman', speed:  7, carry:  50, a:  75, di: 40,  dc: 25,  crop: 1, cost: { wood:  150, clay:  160, iron:  210, crop:   80 } },
	eqLegatus:    { tribe: 'roman', speed: 16, carry:   0, a:   0, di: 20,  dc: 10,  crop: 2, cost: { wood:  140, clay:  160, iron:   20, crop:   40 }, scout: true },
	eqImperatoris:{ tribe: 'roman', speed: 15, carry: 100, a: 130, di: 65,  dc: 50,  crop: 3, cost: { wood:  480, clay:  380, iron:  280, crop:   80 } },
	eqCaesaris:   { tribe: 'roman', speed: 10, carry:  70, a: 195, di: 80,  dc: 105, crop: 4, cost: { wood:  550, clay:  640, iron:  800, crop:  180 } },
	ram:          { tribe: 'roman', speed:  4, carry:   0, a:  60, di: 30,  dc: 75,  crop: 3, cost: { wood:  900, clay:  360, iron:  500, crop:   70 } },
	catapult:     { tribe: 'roman', speed:  3, carry:   0, a:  75, di: 60,  dc: 10,  crop: 6, cost: { wood:  950, clay: 1350, iron:  600, crop:   90 } },

	// ──────────────────────── TEUTONS (rebalanced) ────────────────────────
	clubswinger:  { tribe: 'teuton', speed: 7, carry: 60, a:  40, di:  20, dc:   5, crop: 1, cost: { wood:   95, clay:   75, iron:   40, crop:   40 } },
	spearman:     { tribe: 'teuton', speed: 7, carry: 40, a:  10, di:  35, dc:  60, crop: 1, cost: { wood:  145, clay:   70, iron:   85, crop:   40 } },
	axeman:       { tribe: 'teuton', speed: 7, carry: 50, a:  65, di:  30, dc:  30, crop: 1, cost: { wood:  130, clay:  120, iron:  170, crop:   70 } },
	scout:        { tribe: 'teuton', speed: 9, carry:  0, a:   0, di:  10, dc:   5, crop: 1, cost: { wood:  160, clay:  100, iron:   50, crop:   50 }, scout: true },
	paladin:      { tribe: 'teuton', speed:14, carry:110, a:  90, di: 100, dc:  40, crop: 2, cost: { wood:  370, clay:  270, iron:  290, crop:   75 } },
	tKnight:      { tribe: 'teuton', speed:12, carry: 80, a: 150, di:  50, dc:  75, crop: 3, cost: { wood:  450, clay:  515, iron:  480, crop:   80 } },
	ramTeuton:    { tribe: 'teuton', speed: 4, carry:  0, a:  65, di:  30, dc:  80, crop: 3, cost: { wood: 1000, clay:  300, iron:  350, crop:   70 } },
	catapultTeuton:{tribe: 'teuton', speed: 3, carry:  0, a:  50, di:  60, dc:  10, crop: 6, cost: { wood:  900, clay: 1200, iron:  600, crop:   60 } },

	// ───────────────────────── GAULS (rebalanced) ─────────────────────────
	phalanx:      { tribe: 'gaul', speed: 7, carry: 35, a:  15, di:  40, dc:  50, crop: 1, cost: { wood:  100, clay:  130, iron:   55, crop:   30 } },
	swordsman:    { tribe: 'gaul', speed: 7, carry: 45, a:  70, di:  35, dc:  20, crop: 1, cost: { wood:  140, clay:  150, iron:  185, crop:   60 } },
	pathfinder:   { tribe: 'gaul', speed:17, carry:  0, a:   0, di:  20, dc:  10, crop: 2, cost: { wood:  170, clay:  150, iron:   20, crop:   40 }, scout: true },
	thunder:      { tribe: 'gaul', speed:19, carry: 75, a: 110, di:  25, dc:  40, crop: 2, cost: { wood:  320, clay:  415, iron:  210, crop:   55 } },
	druidrider:   { tribe: 'gaul', speed:16, carry: 35, a:  45, di: 115, dc:  55, crop: 2, cost: { wood:  360, clay:  330, iron:  280, crop:  120 } },
	haeduan:      { tribe: 'gaul', speed:13, carry: 65, a: 150, di:  65, dc: 165, crop: 3, cost: { wood:  485, clay:  600, iron:  650, crop:  165 } },
	ramGaul:      { tribe: 'gaul', speed: 4, carry:  0, a:  50, di:  30, dc: 105, crop: 3, cost: { wood:  950, clay:  555, iron:  330, crop:   75 } },
	trebuchet:    { tribe: 'gaul', speed: 3, carry:  0, a:  70, di:  45, dc:  10, crop: 6, cost: { wood:  960, clay: 1450, iron:  630, crop:   90 } },

	// TODO-6tribe: Egyptian, Hun, Spartan rebalanced values pending
	// publication. Egyptian/Hun fall back to 5-tribe above; Spartan is
	// only available on 6-tribe and uses placeholders below.
};

// Spartans — 6-tribe only. Stats from Kirilloid (T4.5).
const UNITS_SPARTAN = {
	hoplite:      { tribe: 'spartan', speed: 6, carry: 60,  a:  50, di:  35, dc:  30, crop: 1, cost: { wood:  110, clay:  185, iron:  110, crop:   35 } },
	sentinel:     { tribe: 'spartan', speed: 9, carry:  0,  a:   0, di:  40, dc:  22, crop: 1, cost: { wood:  185, clay:  150, iron:   35, crop:   75 }, scout: true },
	shieldsman:   { tribe: 'spartan', speed: 8, carry: 40,  a:  40, di:  85, dc:  45, crop: 1, cost: { wood:  145, clay:   95, iron:  245, crop:   45 } },
	twinsteel:    { tribe: 'spartan', speed: 6, carry: 50,  a:  90, di:  55, dc:  40, crop: 1, cost: { wood:  130, clay:  200, iron:  400, crop:   65 } },
	elpidaRider:  { tribe: 'spartan', speed:16, carry:110,  a:  55, di: 120, dc:  90, crop: 2, cost: { wood:  555, clay:  445, iron:  330, crop:  110 } },
	corinthian:   { tribe: 'spartan', speed: 9, carry: 80,  a: 195, di:  80, dc:  75, crop: 3, cost: { wood:  660, clay:  495, iron:  995, crop:  165 } },
	ramSpartan:   { tribe: 'spartan', speed: 4, carry:  0,  a:  65, di:  30, dc:  80, crop: 3, cost: { wood:  525, clay:  260, iron:  790, crop:  130 } },
	cataSpartan:  { tribe: 'spartan', speed: 3, carry:  0,  a:  50, di:  60, dc:  10, crop: 6, cost: { wood:  550, clay: 1240, iron:  825, crop:  135 } },
};

// Resolve the UNITS table for a given server type. Missing entries on
// 6-tribe fall through to 5-tribe (so Egyptians/Huns keep their
// Kirilloid values until Travian publishes rebalanced ones).
export function unitsForServer(serverType) {
	if (serverType === '6-tribe') {
		return { ...UNITS_5T, ...UNITS_6T_OVERLAY, ...UNITS_SPARTAN };
	}
	return UNITS_5T;
}

// Default export — resolved once at module load. At runtime, consumers
// should prefer `unitsForServer(state.settings.serverType)` to pick up
// the correct set. UNITS stays for backward compat and initial imports.
export const UNITS = UNITS_5T;

// Wall defense bonus per level: baseMultiplier^level
export const WALL_MULTIPLIERS = {
	roman:    { type: 'City Wall',  base: 1.030 },
	teuton:   { type: 'Earth Wall', base: 1.020 },
	gaul:     { type: 'Palisade',   base: 1.025 },
	egyptian: { type: 'Stone Wall', base: 1.025 },
	hun:      { type: 'Makeshift',  base: 1.020 },
	spartan:  { type: 'Defensive',  base: 1.025 },
	natar:    { type: 'City Wall',  base: 1.030 },
};

export function wallMultiplier(tribe, level) {
	const def = WALL_MULTIPLIERS[tribe] || WALL_MULTIPLIERS.roman;
	return Math.pow(def.base, level || 0);
}

export function unitCostSum(unitType, serverType) {
	const table = unitsForServer(serverType);
	const c = table[unitType]?.cost;
	if (!c) return 0;
	return c.wood + c.clay + c.iron + c.crop;
}

// Map uid (1-80) → internal unit name. Bands match UNIT_NAME_BY_UID.
// Nature/oasis/Natar uids (31-50) and settlers/chiefs (9,10,19,20,…) are
// omitted: they can't be sent as raiders, so their cost is irrelevant here.
const INTERNAL_NAME_BY_UID = {
	1: 'legionnaire', 2: 'praetorian', 3: 'imperian',
	4: 'eqLegatus', 5: 'eqImperatoris', 6: 'eqCaesaris',
	7: 'ram', 8: 'catapult',
	11: 'clubswinger', 12: 'spearman', 13: 'axeman', 14: 'scout',
	15: 'paladin', 16: 'tKnight',
	17: 'ramTeuton', 18: 'catapultTeuton',
	21: 'phalanx', 22: 'swordsman', 23: 'pathfinder',
	24: 'thunder', 25: 'druidrider', 26: 'haeduan',
	27: 'ramGaul', 28: 'trebuchet',
	51: 'slaveMilitia', 52: 'ashWarden', 53: 'khopeshWarrior',
	54: 'sopduExplorer', 55: 'anhurGuard', 56: 'reshephChariot',
	57: 'ramEgyptian', 58: 'stonethrower',
	61: 'mercenary', 62: 'bowman', 63: 'spotter',
	64: 'steppeRider', 65: 'marksman', 66: 'marauder',
	67: 'logades', 68: 'ballista',
	71: 'hoplite', 72: 'sentinel', 73: 'shieldsman',
	74: 'twinsteel', 75: 'elpidaRider', 76: 'corinthian',
	77: 'ramSpartan', 78: 'cataSpartan',
};

// uid → wood+clay+iron+crop. Returns 0 for hero (variable cost) and any
// uid we don't have data for (nature/Natars/settlers).
export function unitCostSumByUid(uid, serverType) {
	if (uid === 'hero' || uid === 'uhero') return 0;
	const n = typeof uid === 'string' ? parseInt(uid, 10) : uid;
	const internal = INTERNAL_NAME_BY_UID[n];
	if (!internal) return 0;
	return unitCostSum(internal, serverType);
}

// Sum w+c+i+crop cost across a {uid: count} map. Hero contributions are
// skipped (hero cost is account-specific and not represented in UNITS).
export function estimateResourcesLostFromUnits(troopsByUid, serverType) {
	let total = 0;
	for (const [uid, count] of Object.entries(troopsByUid || {})) {
		if (!count) continue;
		total += count * unitCostSumByUid(uid, serverType);
	}
	return total;
}

export function unitSpeed(unitType, serverType) {
	return unitsForServer(serverType)[unitType]?.speed || 0;
}

// Internal-key → human display name. Falls back to the key itself.
// Used by unit-icons / unit-dropdown so tribe-disambiguated keys
// (ramTeuton, catapultGaul, …) render as just "Ram" / "Catapult".
export const UNIT_DISPLAY_NAMES = {
	// Romans
	legionnaire: 'Legionnaire', praetorian: 'Praetorian', imperian: 'Imperian',
	eqLegatus: 'Equites Legati', eqImperatoris: 'Equites Imperatoris', eqCaesaris: 'Equites Caesaris',
	ram: 'Ram', catapult: 'Catapult',
	// Teutons
	clubswinger: 'Clubswinger', spearman: 'Spearman', axeman: 'Axeman', scout: 'Scout',
	paladin: 'Paladin', tKnight: 'Teutonic Knight',
	ramTeuton: 'Ram', catapultTeuton: 'Catapult',
	// Gauls
	phalanx: 'Phalanx', swordsman: 'Swordsman', pathfinder: 'Pathfinder',
	thunder: 'Theutates Thunder', druidrider: 'Druidrider', haeduan: 'Haeduan',
	ramGaul: 'Ram', trebuchet: 'Trebuchet',
	// Egyptians
	slaveMilitia: 'Slave Militia', ashWarden: 'Ash Warden', khopeshWarrior: 'Khopesh Warrior',
	sopduExplorer: 'Sopdu Explorer', anhurGuard: 'Anhur Guard', reshephChariot: 'Resheph Chariot',
	ramEgyptian: 'Ram', stonethrower: 'Stone Catapult',
	// Huns
	mercenary: 'Mercenary', bowman: 'Bowman', spotter: 'Spotter',
	steppeRider: 'Steppe Rider', marksman: 'Marksman', marauder: 'Marauder',
	logades: 'Logades', ballista: 'Ballista',
	// Spartans
	hoplite: 'Hoplite', sentinel: 'Sentinel', shieldsman: 'Shieldsman',
	twinsteel: 'Twinsteel Therion', elpidaRider: 'Elpida Rider', corinthian: 'Corinthian Crusher',
	ramSpartan: 'Ram', cataSpartan: 'Ballista',
};

export function unitDisplayName(unitType) {
	return UNIT_DISPLAY_NAMES[unitType] || unitType;
}

// Map Travian's global unit-image IDs (the `u{N}` class on `<img class="unit uN">`)
// to a human display name. Bands: 1-10 Romans, 11-20 Teutons, 21-30 Gauls,
// 31-40 nature/oasis animals, 41-50 Natars, 51-60 Egyptians, 61-70 Huns,
// 71-80 Spartans. Used by the reports view to render the troops-sent column.
export const UNIT_NAME_BY_UID = {
	1: 'Legionnaire', 2: 'Praetorian', 3: 'Imperian',
	4: 'Equites Legati', 5: 'Equites Imperatoris', 6: 'Equites Caesaris',
	7: 'Ram', 8: 'Catapult', 9: 'Senator', 10: 'Settler',
	11: 'Clubswinger', 12: 'Spearman', 13: 'Axeman', 14: 'Scout',
	15: 'Paladin', 16: 'Teutonic Knight',
	17: 'Ram', 18: 'Catapult', 19: 'Chief', 20: 'Settler',
	21: 'Phalanx', 22: 'Swordsman', 23: 'Pathfinder',
	24: 'Theutates Thunder', 25: 'Druidrider', 26: 'Haeduan',
	27: 'Ram', 28: 'Trebuchet', 29: 'Chieftain', 30: 'Settler',
	31: 'Rat', 32: 'Spider', 33: 'Serpent', 34: 'Bat',
	35: 'Wild Boar', 36: 'Wolf', 37: 'Bear', 38: 'Crocodile',
	39: 'Tiger', 40: 'Elephant',
	41: 'Pikeman', 42: 'Thorned Warrior', 43: 'Guardsman',
	44: 'Birds of Prey', 45: 'Axerider', 46: 'Natarian Knight',
	47: 'Warelephant', 48: 'Ballista', 49: 'Natarian Emperor', 50: 'Settler',
	51: 'Slave Militia', 52: 'Ash Warden', 53: 'Khopesh Warrior',
	54: 'Sopdu Explorer', 55: 'Anhur Guard', 56: 'Resheph Chariot',
	57: 'Ram', 58: 'Stone Catapult', 59: 'Nomarch', 60: 'Settler',
	61: 'Mercenary', 62: 'Bowman', 63: 'Spotter',
	64: 'Steppe Rider', 65: 'Marksman', 66: 'Marauder',
	67: 'Ram', 68: 'Catapult', 69: 'Logades', 70: 'Settler',
	71: 'Hoplite', 72: 'Sentinel', 73: 'Shieldsman',
	74: 'Twinsteel Therion', 75: 'Elpida Rider', 76: 'Corinthian Crusher',
	77: 'Ram', 78: 'Ballista', 79: 'Ephor', 80: 'Settler',
};

export function unitNameByUid(uid) {
	if (uid === 'hero' || uid === 'uhero') return 'Hero';
	const n = typeof uid === 'string' ? parseInt(uid, 10) : uid;
	return UNIT_NAME_BY_UID[n] || `u${uid}`;
}

// Map internal unit name → Travian's tN index within the tribe (1-10).
// Server-type independent — Travian's troop[tN] field indices don't change
// between 5-tribe and 6-tribe.
export const UNIT_T_INDEX = {
	// Teutons
	clubswinger: 1, spearman: 2, axeman: 3, scout: 4, paladin: 5, tKnight: 6,
	ramTeuton: 7, catapultTeuton: 8,
	// Romans
	legionnaire: 1, praetorian: 2, imperian: 3, eqLegatus: 4, eqImperatoris: 5, eqCaesaris: 6,
	ram: 7, catapult: 8,
	// Gauls
	phalanx: 1, swordsman: 2, pathfinder: 3, thunder: 4, druidrider: 5, haeduan: 6,
	ramGaul: 7, trebuchet: 8,
	// Egyptians
	slaveMilitia: 1, ashWarden: 2, khopeshWarrior: 3, sopduExplorer: 4, anhurGuard: 5, reshephChariot: 6,
	ramEgyptian: 7, stonethrower: 8,
	// Huns
	mercenary: 1, bowman: 2, spotter: 3, steppeRider: 4, marksman: 5, marauder: 6,
	logades: 7, ballista: 8,
	// Spartans
	hoplite: 1, sentinel: 2, shieldsman: 3, twinsteel: 4, elpidaRider: 5, corinthian: 6,
	ramSpartan: 7, cataSpartan: 8,
};
