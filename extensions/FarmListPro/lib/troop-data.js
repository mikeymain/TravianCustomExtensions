// Unit stats: speed in fields/hour, carry capacity, costs (wood, clay, iron, crop).
// Source: Travian T4 base values. Speeds are 1x server; scale by server speed multiplier at use site.

export const UNITS = {
	// Romans
	legionnaire:  { tribe: 'roman',    speed: 6,  carry: 50,  cost: { wood: 120, clay: 100, iron: 150, crop: 30 } },
	praetorian:   { tribe: 'roman',    speed: 5,  carry: 20,  cost: { wood: 100, clay: 130, iron: 160, crop: 70 } },
	imperian:     { tribe: 'roman',    speed: 7,  carry: 50,  cost: { wood: 150, clay: 160, iron: 210, crop: 80 } },
	eqLegatus:    { tribe: 'roman',    speed: 16, carry: 0,   cost: { wood: 140, clay: 160, iron: 20,  crop: 40 } },
	eqImperatoris:{ tribe: 'roman',    speed: 14, carry: 100, cost: { wood: 550, clay: 440, iron: 320, crop: 100 } },
	eqCaesaris:   { tribe: 'roman',    speed: 10, carry: 70,  cost: { wood: 550, clay: 640, iron: 800, crop: 180 } },
	ram:          { tribe: 'roman',    speed: 4,  carry: 0,   cost: { wood: 900, clay: 360, iron: 500, crop: 70 } },
	catapult:     { tribe: 'roman',    speed: 3,  carry: 0,   cost: { wood: 950, clay: 1350, iron: 600, crop: 90 } },

	// Teutons
	clubswinger:  { tribe: 'teuton',   speed: 7,  carry: 60,  cost: { wood: 95,  clay: 75,  iron: 40,  crop: 40 } },
	spearman:     { tribe: 'teuton',   speed: 7,  carry: 40,  cost: { wood: 145, clay: 70,  iron: 85,  crop: 40 } },
	axeman:       { tribe: 'teuton',   speed: 6,  carry: 50,  cost: { wood: 130, clay: 120, iron: 170, crop: 70 } },
	scout:        { tribe: 'teuton',   speed: 9,  carry: 0,   cost: { wood: 160, clay: 100, iron: 50,  crop: 50 } },
	paladin:      { tribe: 'teuton',   speed: 10, carry: 110, cost: { wood: 370, clay: 270, iron: 290, crop: 75 } },
	tKnight:      { tribe: 'teuton',   speed: 9,  carry: 80,  cost: { wood: 450, clay: 515, iron: 480, crop: 80 } },
	ramTeuton:    { tribe: 'teuton',   speed: 4,  carry: 0,   cost: { wood: 1000, clay: 300, iron: 350, crop: 70 } },
	catapultTeuton:{ tribe: 'teuton',  speed: 3,  carry: 0,   cost: { wood: 900, clay: 1200, iron: 600, crop: 60 } },

	// Gauls
	phalanx:      { tribe: 'gaul',     speed: 7,  carry: 35,  cost: { wood: 100, clay: 130, iron: 55,  crop: 30 } },
	swordsman:    { tribe: 'gaul',     speed: 6,  carry: 45,  cost: { wood: 140, clay: 150, iron: 185, crop: 60 } },
	pathfinder:   { tribe: 'gaul',     speed: 17, carry: 0,   cost: { wood: 170, clay: 150, iron: 20,  crop: 40 } },
	tTheutates:   { tribe: 'gaul',     speed: 19, carry: 75,  cost: { wood: 350, clay: 450, iron: 230, crop: 60 } },
	druidrider:   { tribe: 'gaul',     speed: 16, carry: 35,  cost: { wood: 360, clay: 330, iron: 280, crop: 120 } },
	haeduan:      { tribe: 'gaul',     speed: 13, carry: 65,  cost: { wood: 500, clay: 620, iron: 675, crop: 170 } },
	ramGaul:      { tribe: 'gaul',     speed: 4,  carry: 0,   cost: { wood: 950, clay: 555, iron: 330, crop: 75 } },
	trebuchet:    { tribe: 'gaul',     speed: 3,  carry: 0,   cost: { wood: 960, clay: 1450, iron: 630, crop: 90 } },

	// Egyptians
	slaveMilitia: { tribe: 'egyptian', speed: 7,  carry: 15,  cost: { wood: 45,  clay: 60,  iron: 30,  crop: 15 } },
	ashWarden:    { tribe: 'egyptian', speed: 6,  carry: 45,  cost: { wood: 115, clay: 100, iron: 145, crop: 60 } },
	khopeshWarrior:{ tribe: 'egyptian',speed: 7,  carry: 50,  cost: { wood: 170, clay: 180, iron: 220, crop: 80 } },
	sopduExplorer:{ tribe: 'egyptian', speed: 16, carry: 0,   cost: { wood: 170, clay: 150, iron: 20,  crop: 40 } },
	anhurGuard:   { tribe: 'egyptian', speed: 15, carry: 50,  cost: { wood: 360, clay: 330, iron: 280, crop: 120 } },
	reshephChariot:{tribe: 'egyptian', speed: 10, carry: 70,  cost: { wood: 450, clay: 560, iron: 610, crop: 180 } },
	ramEgyptian:  { tribe: 'egyptian', speed: 4,  carry: 0,   cost: { wood: 995, clay: 575, iron: 340, crop: 80 } },
	stonethrower: { tribe: 'egyptian', speed: 3,  carry: 0,   cost: { wood: 980, clay: 1510, iron: 660, crop: 100 } },

	// Huns
	mercenary:    { tribe: 'hun',      speed: 6,  carry: 65,  cost: { wood: 130, clay: 80,  iron: 40,  crop: 40 } },
	bowman:       { tribe: 'hun',      speed: 6,  carry: 30,  cost: { wood: 140, clay: 110, iron: 60,  crop: 60 } },
	spotter:      { tribe: 'hun',      speed: 19, carry: 0,   cost: { wood: 170, clay: 150, iron: 20,  crop: 40 } },
	steppeRider:  { tribe: 'hun',      speed: 16, carry: 75,  cost: { wood: 290, clay: 370, iron: 190, crop: 60 } },
	marksman:     { tribe: 'hun',      speed: 17, carry: 35,  cost: { wood: 320, clay: 350, iron: 330, crop: 100 } },
	marauder:     { tribe: 'hun',      speed: 14, carry: 80,  cost: { wood: 450, clay: 560, iron: 610, crop: 140 } },
	logades:      { tribe: 'hun',      speed: 4,  carry: 0,   cost: { wood: 1030, clay: 370, iron: 330, crop: 80 } },
	ballista:     { tribe: 'hun',      speed: 3,  carry: 0,   cost: { wood: 900, clay: 1200, iron: 600, crop: 60 } },

	// Spartans (6-tribe only). Stat values are T4.6 defaults; 6-tribe rebalance
	// of other tribes is TODO — currently all tribes share the 5-tribe values.
	hoplite:      { tribe: 'spartan',  speed: 7,  carry: 35,  cost: { wood: 135, clay: 115, iron: 170, crop: 55 } },
	sentinel:     { tribe: 'spartan',  speed: 9,  carry: 0,   cost: { wood: 140, clay: 100, iron: 20,  crop: 40 } },
	shieldsman:   { tribe: 'spartan',  speed: 6,  carry: 50,  cost: { wood: 160, clay: 150, iron: 185, crop: 65 } },
	twinsteel:    { tribe: 'spartan',  speed: 6,  carry: 70,  cost: { wood: 235, clay: 350, iron: 320, crop: 80 } },
	elpidaRider:  { tribe: 'spartan',  speed: 16, carry: 80,  cost: { wood: 450, clay: 560, iron: 610, crop: 180 } },
	corinthian:   { tribe: 'spartan',  speed: 13, carry: 50,  cost: { wood: 700, clay: 620, iron: 675, crop: 170 } },
	ramSpartan:   { tribe: 'spartan',  speed: 4,  carry: 0,   cost: { wood: 950, clay: 470, iron: 360, crop: 70 } },
	catapultSpartan:{tribe: 'spartan', speed: 3,  carry: 0,   cost: { wood: 875, clay: 1250, iron: 700, crop: 80 } },
};

// Wall defense bonus per level: baseMultiplier^level
// Tribes have different wall types with different multipliers.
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
// Tribe uN offsets: Teuton 1-10, Roman 11-20, Gaul 21-30, Egyptian 31-40, Hun 41-50.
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
