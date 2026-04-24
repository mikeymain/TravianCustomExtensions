// Unit data sourced from Kirilloid (github.com/kirilloid/travian).
//  base/units.ts      → Romans, Teutons, Gauls (applies to all T4 servers)
//  t4.fs/units.ts     → Egyptians, Huns (adds to 5-tribe+ servers)
//  6-tribe (Spartan)  → NOT yet in Kirilloid's repo. Spartan entries below are
//                       best-effort placeholders; rebalanced values for the
//                       other tribes on 6-tribe servers are ALSO not known and
//                       currently fall back to 5-tribe values.
//
// Field map (same keys as Kirilloid):
//   a  = attack
//   di = defense vs infantry
//   dc = defense vs cavalry
//   v  = speed (fields/hour, 1x server speed)
//   c  = [wood, clay, iron, crop]
//   u  = crop upkeep
//   p  = carry capacity (payload)
//   rt = research time (seconds)
//   t  = training time (seconds, Main Building lvl 1 / 1x speed)
//   k  = kind: 'u' unit | 's' scout | 'r' ram | 'c' catapult | 'a' admin | 't' trader

export const UNITS = {
	// ───────────────────────────── ROMANS (tribeId 1) ─────────────────────────────
	legionnaire:  { tribe: 'roman', speed:  6, carry:  50, a: 40,  di: 35,  dc: 50,  crop: 1, cost: { wood:  120, clay:  100, iron:  150, crop:   30 } },
	praetorian:   { tribe: 'roman', speed:  5, carry:  20, a: 30,  di: 65,  dc: 35,  crop: 1, cost: { wood:  100, clay:  130, iron:  160, crop:   70 } },
	imperian:     { tribe: 'roman', speed:  7, carry:  50, a: 70,  di: 40,  dc: 25,  crop: 1, cost: { wood:  150, clay:  160, iron:  210, crop:   80 } },
	eqLegatus:    { tribe: 'roman', speed: 16, carry:   0, a:  0,  di: 20,  dc: 10,  crop: 2, cost: { wood:  140, clay:  160, iron:   20, crop:   40 }, scout: true },
	eqImperatoris:{ tribe: 'roman', speed: 14, carry: 100, a: 120, di: 65,  dc: 50,  crop: 3, cost: { wood:  550, clay:  440, iron:  320, crop:  100 } },
	eqCaesaris:   { tribe: 'roman', speed: 10, carry:  70, a: 180, di: 80,  dc: 105, crop: 4, cost: { wood:  550, clay:  640, iron:  800, crop:  180 } },
	ram:          { tribe: 'roman', speed:  4, carry:   0, a: 60,  di: 30,  dc: 75,  crop: 3, cost: { wood:  900, clay:  360, iron:  500, crop:   70 } },
	catapult:     { tribe: 'roman', speed:  3, carry:   0, a: 75,  di: 60,  dc: 10,  crop: 6, cost: { wood:  950, clay: 1350, iron:  600, crop:   90 } },

	// ─────────────────────────── TEUTONS (tribeId 2) ───────────────────────────
	clubswinger:  { tribe: 'teuton', speed: 7, carry: 60, a:  40, di:  20, dc:   5, crop: 1, cost: { wood:   95, clay:   75, iron:   40, crop:   40 } },
	spearman:     { tribe: 'teuton', speed: 7, carry: 40, a:  10, di:  35, dc:  60, crop: 1, cost: { wood:  145, clay:   70, iron:   85, crop:   40 } },
	axeman:       { tribe: 'teuton', speed: 6, carry: 50, a:  60, di:  30, dc:  30, crop: 1, cost: { wood:  130, clay:  120, iron:  170, crop:   70 } },
	scout:        { tribe: 'teuton', speed: 9, carry:  0, a:   0, di:  10, dc:   5, crop: 1, cost: { wood:  160, clay:  100, iron:   50, crop:   50 }, scout: true },
	paladin:      { tribe: 'teuton', speed:10, carry:110, a:  55, di: 100, dc:  40, crop: 2, cost: { wood:  370, clay:  270, iron:  290, crop:   75 } },
	tKnight:      { tribe: 'teuton', speed: 9, carry: 80, a: 150, di:  50, dc:  75, crop: 3, cost: { wood:  450, clay:  515, iron:  480, crop:   80 } },
	ramTeuton:    { tribe: 'teuton', speed: 4, carry:  0, a:  65, di:  30, dc:  80, crop: 3, cost: { wood: 1000, clay:  300, iron:  350, crop:   70 } },
	catapultTeuton:{tribe: 'teuton', speed: 3, carry:  0, a:  50, di:  60, dc:  10, crop: 6, cost: { wood:  900, clay: 1200, iron:  600, crop:   60 } },

	// ────────────────────────────── GAULS (tribeId 3) ──────────────────────────────
	phalanx:      { tribe: 'gaul', speed: 7, carry: 35, a:  15, di:  40, dc:  50, crop: 1, cost: { wood:  100, clay:  130, iron:   55, crop:   30 } },
	swordsman:    { tribe: 'gaul', speed: 6, carry: 45, a:  65, di:  35, dc:  20, crop: 1, cost: { wood:  140, clay:  150, iron:  185, crop:   60 } },
	pathfinder:   { tribe: 'gaul', speed:17, carry:  0, a:   0, di:  20, dc:  10, crop: 2, cost: { wood:  170, clay:  150, iron:   20, crop:   40 }, scout: true },
	tTheutates:   { tribe: 'gaul', speed:19, carry: 75, a:  90, di:  25, dc:  40, crop: 2, cost: { wood:  350, clay:  450, iron:  230, crop:   60 } },
	druidrider:   { tribe: 'gaul', speed:16, carry: 35, a:  45, di: 115, dc:  55, crop: 2, cost: { wood:  360, clay:  330, iron:  280, crop:  120 } },
	haeduan:      { tribe: 'gaul', speed:13, carry: 65, a: 140, di:  50, dc: 165, crop: 3, cost: { wood:  500, clay:  620, iron:  675, crop:  170 } },
	ramGaul:      { tribe: 'gaul', speed: 4, carry:  0, a:  50, di:  30, dc: 105, crop: 3, cost: { wood:  950, clay:  555, iron:  330, crop:   75 } },
	trebuchet:    { tribe: 'gaul', speed: 3, carry:  0, a:  70, di:  45, dc:  10, crop: 6, cost: { wood:  960, clay: 1450, iron:  630, crop:   90 } },

	// ───────────────────────────── EGYPTIANS (tribeId 6) ─────────────────────────────
	slaveMilitia: { tribe: 'egyptian', speed: 7, carry: 15, a:  10, di:  30, dc:  20, crop: 1, cost: { wood:   45, clay:   60, iron:   30, crop:   15 } },
	ashWarden:    { tribe: 'egyptian', speed: 6, carry: 45, a:  30, di:  55, dc:  40, crop: 1, cost: { wood:  115, clay:  100, iron:  145, crop:   60 } },
	khopeshWarrior:{tribe: 'egyptian', speed: 7, carry: 50, a:  65, di:  50, dc:  20, crop: 1, cost: { wood:  170, clay:  180, iron:  220, crop:   80 } },
	sopduExplorer:{ tribe: 'egyptian', speed:16, carry:  0, a:   0, di:  20, dc:  10, crop: 2, cost: { wood:  170, clay:  150, iron:   20, crop:   40 }, scout: true },
	anhurGuard:   { tribe: 'egyptian', speed:15, carry: 50, a:  50, di: 110, dc:  50, crop: 2, cost: { wood:  360, clay:  330, iron:  280, crop:  120 } },
	reshephChariot:{tribe: 'egyptian', speed:10, carry: 70, a: 110, di: 120, dc: 150, crop: 3, cost: { wood:  450, clay:  560, iron:  610, crop:  180 } },
	ramEgyptian:  { tribe: 'egyptian', speed: 4, carry:  0, a:  55, di:  30, dc:  95, crop: 3, cost: { wood:  995, clay:  575, iron:  340, crop:   80 } },
	stonethrower: { tribe: 'egyptian', speed: 3, carry:  0, a:  65, di:  55, dc:  10, crop: 6, cost: { wood:  980, clay: 1510, iron:  660, crop:  100 } },

	// ──────────────────────────────── HUNS (tribeId 7) ────────────────────────────────
	mercenary:    { tribe: 'hun', speed: 6, carry: 50, a:  35, di:  40, dc:  30, crop: 1, cost: { wood:  130, clay:   80, iron:   40, crop:   40 } },
	bowman:       { tribe: 'hun', speed: 6, carry: 30, a:  50, di:  30, dc:  10, crop: 1, cost: { wood:  140, clay:  110, iron:   60, crop:   60 } },
	spotter:      { tribe: 'hun', speed:19, carry:  0, a:   0, di:  20, dc:  10, crop: 2, cost: { wood:  170, clay:  150, iron:   20, crop:   40 }, scout: true },
	steppeRider:  { tribe: 'hun', speed:16, carry:115, a: 120, di:  30, dc:  15, crop: 2, cost: { wood:  290, clay:  370, iron:  190, crop:   45 } },
	marksman:     { tribe: 'hun', speed:16, carry:105, a: 115, di:  80, dc:  70, crop: 2, cost: { wood:  320, clay:  350, iron:  330, crop:   50 } },
	marauder:     { tribe: 'hun', speed:14, carry: 80, a: 180, di:  60, dc:  40, crop: 3, cost: { wood:  450, clay:  560, iron:  610, crop:  140 } },
	logades:      { tribe: 'hun', speed: 4, carry:  0, a:  65, di:  30, dc:  90, crop: 3, cost: { wood: 1060, clay:  330, iron:  360, crop:   70 } },
	ballista:     { tribe: 'hun', speed: 3, carry:  0, a:  45, di:  55, dc:  10, crop: 6, cost: { wood:  950, clay: 1280, iron:  620, crop:   60 } },

	// ─────────────────────── SPARTANS (tribeId 8, 6-tribe only) ───────────────────────
	// NOTE: Kirilloid does not yet include 6-tribe Spartan data. Values below are
	// best-effort placeholders from community wikis. Correct me when an authoritative
	// source is available.
	hoplite:      { tribe: 'spartan', speed: 7, carry: 35, a:  25, di:  40, dc:  50, crop: 1, cost: { wood:  135, clay:  115, iron:  170, crop:   55 } },
	sentinel:     { tribe: 'spartan', speed: 9, carry:  0, a:   0, di:  20, dc:  10, crop: 1, cost: { wood:  140, clay:  100, iron:   20, crop:   40 }, scout: true },
	shieldsman:   { tribe: 'spartan', speed: 6, carry: 50, a:  60, di:  30, dc:  25, crop: 1, cost: { wood:  160, clay:  150, iron:  185, crop:   65 } },
	twinsteel:    { tribe: 'spartan', speed: 6, carry: 70, a:  85, di:  55, dc:  40, crop: 2, cost: { wood:  235, clay:  350, iron:  320, crop:   80 } },
	elpidaRider:  { tribe: 'spartan', speed:16, carry: 80, a:  70, di: 110, dc: 120, crop: 2, cost: { wood:  450, clay:  560, iron:  610, crop:  180 } },
	corinthian:   { tribe: 'spartan', speed:13, carry: 50, a: 140, di:  40, dc: 160, crop: 3, cost: { wood:  700, clay:  620, iron:  675, crop:  170 } },
	ramSpartan:   { tribe: 'spartan', speed: 4, carry:  0, a:  60, di:  30, dc:  80, crop: 3, cost: { wood:  950, clay:  470, iron:  360, crop:   70 } },
	catapultSpartan:{tribe:'spartan', speed: 3, carry:  0, a:  60, di:  55, dc:  10, crop: 6, cost: { wood:  875, clay: 1250, iron:  700, crop:   80 } },
};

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

export function unitCostSum(unitType) {
	const c = UNITS[unitType]?.cost;
	if (!c) return 0;
	return c.wood + c.clay + c.iron + c.crop;
}

export function unitSpeed(unitType) {
	return UNITS[unitType]?.speed || 0;
}

// Map internal unit name → Travian's tN index within the tribe (1-10).
export const UNIT_T_INDEX = {
	// Teutons
	clubswinger: 1, spearman: 2, axeman: 3, scout: 4, paladin: 5, tKnight: 6,
	ramTeuton: 7, catapultTeuton: 8,
	// Romans
	legionnaire: 1, praetorian: 2, imperian: 3, eqLegatus: 4, eqImperatoris: 5, eqCaesaris: 6,
	ram: 7, catapult: 8,
	// Gauls
	phalanx: 1, swordsman: 2, pathfinder: 3, tTheutates: 4, druidrider: 5, haeduan: 6,
	ramGaul: 7, trebuchet: 8,
	// Egyptians
	slaveMilitia: 1, ashWarden: 2, khopeshWarrior: 3, sopduExplorer: 4, anhurGuard: 5, reshephChariot: 6,
	ramEgyptian: 7, stonethrower: 8,
	// Huns
	mercenary: 1, bowman: 2, spotter: 3, steppeRider: 4, marksman: 5, marauder: 6,
	logades: 7, ballista: 8,
	// Spartans
	hoplite: 1, sentinel: 2, shieldsman: 3, twinsteel: 4, elpidaRider: 5, corinthian: 6,
	ramSpartan: 7, catapultSpartan: 8,
};
