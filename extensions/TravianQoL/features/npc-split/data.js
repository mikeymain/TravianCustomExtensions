// NPC split data: unit and building costs, [wood, clay, iron, crop].
// Plain data, no DOM. Travian T4 / Legends, normal speed.
//
// Sources:
//   kirilloid  https://github.com/kirilloid/travian  src/model/{base,t3,t3.5,t4,t4.fs,t4.pp}
//   fandom     https://travian.fandom.com/wiki/Spartans and /wiki/Troops
//   Units 0-7 of the five older tribes equal TravianQoLSmithy.TRIBES (smithy-efficiency).
//   Fields and boost buildings equal TravianQoLBuildOrder.
(function (root) {
	if (root.TravianQoLNpcData) return;

	const TRIBES = ['romans', 'teutons', 'gauls', 'egyptians', 'huns', 'spartans'];
	// Unit image class uN: index in the tribe's list = N - base.
	const TRIBE_BASE = { romans: 1, teutons: 11, gauls: 21, egyptians: 51, huns: 61, spartans: 71 };

	// Game order: 8 military units, then chief (index 8) and settler (index 9).
	const UNITS = {
		// Units 0-7: kirilloid src/model/base/units.ts (same values as smithy-efficiency).
		// Chief/settler: kirilloid src/model/t3/units.ts (settler override) + base/units.ts.
		// Chief and settler totals match fandom /wiki/Troops (Senator 140450, Chief 114300, settler 22700).
		romans: [
			{ name: 'Legionnaire', cost: [120, 100, 150, 30] },
			{ name: 'Praetorian', cost: [100, 130, 160, 70] },
			{ name: 'Imperian', cost: [150, 160, 210, 80] },
			{ name: 'Equites Legati', cost: [140, 160, 20, 40] },
			{ name: 'Equites Imperatoris', cost: [550, 440, 320, 100] },
			{ name: 'Equites Caesaris', cost: [550, 640, 800, 180] },
			{ name: 'Battering Ram', cost: [900, 360, 500, 70] },
			{ name: 'Fire Catapult', cost: [950, 1350, 600, 90] },
			{ name: 'Senator', cost: [30750, 27200, 45000, 37500] },
			{ name: 'Settler', cost: [5800, 5300, 7200, 5500] },
		],
		teutons: [
			{ name: 'Clubswinger', cost: [95, 75, 40, 40] },
			{ name: 'Spearman', cost: [145, 70, 85, 40] },
			{ name: 'Axeman', cost: [130, 120, 170, 70] },
			{ name: 'Scout', cost: [160, 100, 50, 50] },
			{ name: 'Paladin', cost: [370, 270, 290, 75] },
			{ name: 'Teutonic Knight', cost: [450, 515, 480, 80] },
			{ name: 'Ram', cost: [1000, 300, 350, 70] },
			{ name: 'Catapult', cost: [900, 1200, 600, 60] },
			{ name: 'Chief', cost: [35500, 26600, 25000, 27200] },
			{ name: 'Settler', cost: [7200, 5500, 5800, 6500] },
		],
		gauls: [
			{ name: 'Phalanx', cost: [100, 130, 55, 30] },
			{ name: 'Swordsman', cost: [140, 150, 185, 60] },
			{ name: 'Pathfinder', cost: [170, 150, 20, 40] },
			{ name: 'Theutates Thunder', cost: [350, 450, 230, 60] },
			{ name: 'Druidrider', cost: [360, 330, 280, 120] },
			{ name: 'Haeduan', cost: [500, 620, 675, 170] },
			{ name: 'Ram', cost: [950, 555, 330, 75] },
			{ name: 'Trebuchet', cost: [960, 1450, 630, 90] },
			{ name: 'Chieftain', cost: [30750, 45400, 31000, 37500] },
			{ name: 'Settler', cost: [5500, 7000, 5300, 4900] },
		],
		// Egyptians and Huns: kirilloid src/model/t4.fs/units.ts. Chief totals match fandom (Nomarch 160000, Logades 117600).
		egyptians: [
			{ name: 'Slave Militia', cost: [45, 60, 30, 15] },
			{ name: 'Ash Warden', cost: [115, 100, 145, 60] },
			{ name: 'Khopesh Warrior', cost: [170, 180, 220, 80] },
			{ name: 'Sopdu Explorer', cost: [170, 150, 20, 40] },
			{ name: 'Anhur Guard', cost: [360, 330, 280, 120] },
			{ name: 'Resheph Chariot', cost: [450, 560, 610, 180] },
			{ name: 'Ram', cost: [995, 575, 340, 80] },
			{ name: 'Stone Catapult', cost: [980, 1510, 660, 100] },
			{ name: 'Nomarch', cost: [34000, 50000, 34000, 42000] },
			{ name: 'Settler', cost: [4560, 5890, 4370, 4180] },
		],
		huns: [
			{ name: 'Mercenary', cost: [130, 80, 40, 40] },
			{ name: 'Bowman', cost: [140, 110, 60, 60] },
			{ name: 'Spotter', cost: [170, 150, 20, 40] },
			{ name: 'Steppe Rider', cost: [290, 370, 190, 45] },
			{ name: 'Marksman', cost: [320, 350, 330, 50] },
			{ name: 'Marauder', cost: [450, 560, 610, 140] },
			{ name: 'Ram', cost: [1060, 330, 360, 70] },
			{ name: 'Catapult', cost: [950, 1280, 620, 60] },
			{ name: 'Logades', cost: [37200, 27600, 25200, 27600] },
			{ name: 'Settler', cost: [6100, 4600, 4800, 5400] },
		],
		// Spartans: not in kirilloid. fandom /wiki/Spartans (Ram, Ballista, Ephor, Settler)
		// and /wiki/Troops totals (440, 445, 530, 795, 1440, 2315, 1705, 2750, 114290, 19995).
		// Units 0-5 cross-checked on pilotrav.com/blog/travian-troop-costs-and-crop-upkeep.
		spartans: [
			{ name: 'Hoplite', cost: [110, 185, 110, 35] },
			{ name: 'Sentinel', cost: [185, 150, 35, 75] },
			{ name: 'Shieldsman', cost: [145, 95, 245, 45] },
			{ name: 'Twinsteel Therion', cost: [130, 200, 400, 65] },
			{ name: 'Elpida Rider', cost: [555, 445, 330, 110] },
			{ name: 'Corinthian Crusher', cost: [660, 495, 995, 165] },
			{ name: 'Ram', cost: [525, 260, 790, 130] },
			{ name: 'Ballista', cost: [550, 1240, 825, 135] },
			{ name: 'Ephor', cost: [33450, 30665, 36240, 13935] },
			{ name: 'Settler', cost: [5115, 5580, 6045, 3255] },
		],
	};

	// Level cost = round5(cost * k ^ (level - 1)); WW level cost is capped at `cap` per resource.
	// gid = kirilloid building id + 1 (matches the game's gid). Armory (gid 12) is gone in T4.
	// kirilloid src/model/base/buildings.ts, t3/buildings.ts, t3.5/buildings.ts, t4/buildings.ts,
	// t4.fs/buildings.ts. Hero's Mansion uses the kirilloid t4 cost (same as build-order).
	const BUILDINGS = [
		{ gid: 22, name: 'Academy', cost: [220, 160, 90, 40], k: 1.28, maxLevel: 20 },
		{ gid: 9, name: 'Bakery', cost: [1200, 1480, 870, 1600], k: 1.8, maxLevel: 5 },
		{ gid: 19, name: 'Barracks', cost: [210, 140, 260, 120], k: 1.28, maxLevel: 20 },
		{ gid: 35, name: 'Brewery', cost: [1460, 930, 1250, 1740], k: 1.4, maxLevel: 10 },
		{ gid: 6, name: 'Brickyard', cost: [440, 480, 320, 50], k: 1.8, maxLevel: 5 },
		{ gid: 31, name: 'City Wall', cost: [70, 90, 170, 70], k: 1.28, maxLevel: 20 },
		{ gid: 2, name: 'Clay Pit', cost: [80, 40, 80, 50], k: 1.67, maxLevel: 21 },
		{ gid: 44, name: 'Command Center', cost: [1600, 1250, 1050, 200], k: 1.22, maxLevel: 20 },
		{ gid: 23, name: 'Cranny', cost: [40, 50, 30, 10], k: 1.28, maxLevel: 20 },
		{ gid: 4, name: 'Cropland', cost: [70, 90, 70, 20], k: 1.67, maxLevel: 21 },
		{ gid: 32, name: 'Earth Wall', cost: [120, 200, 0, 80], k: 1.28, maxLevel: 20 },
		{ gid: 18, name: 'Embassy', cost: [180, 130, 150, 80], k: 1.28, maxLevel: 20 },
		{ gid: 8, name: 'Grain Mill', cost: [500, 440, 380, 1240], k: 1.8, maxLevel: 5 },
		{ gid: 11, name: 'Granary', cost: [80, 100, 70, 20], k: 1.28, maxLevel: 20 },
		{ gid: 29, name: 'Great Barracks', cost: [630, 420, 780, 360], k: 1.28, maxLevel: 20 },
		{ gid: 39, name: 'Great Granary', cost: [400, 500, 350, 100], k: 1.28, maxLevel: 20 },
		{ gid: 30, name: 'Great Stable', cost: [780, 420, 660, 300], k: 1.28, maxLevel: 20 },
		{ gid: 38, name: 'Great Warehouse', cost: [650, 800, 450, 200], k: 1.28, maxLevel: 20 },
		{ gid: 37, name: "Hero's Mansion", cost: [80, 120, 70, 90], k: 1.33, maxLevel: 20 },
		{ gid: 41, name: 'Horse Drinking Trough', cost: [780, 420, 660, 540], k: 1.28, maxLevel: 20 },
		{ gid: 7, name: 'Iron Foundry', cost: [200, 450, 510, 120], k: 1.8, maxLevel: 5 },
		{ gid: 3, name: 'Iron Mine', cost: [100, 80, 30, 60], k: 1.67, maxLevel: 20 },
		{ gid: 15, name: 'Main Building', cost: [70, 40, 60, 20], k: 1.28, maxLevel: 20 },
		{ gid: 43, name: 'Makeshift Wall', cost: [50, 80, 40, 30], k: 1.28, maxLevel: 20 },
		{ gid: 17, name: 'Marketplace', cost: [80, 70, 120, 70], k: 1.28, maxLevel: 20 },
		{ gid: 26, name: 'Palace', cost: [550, 800, 750, 250], k: 1.28, maxLevel: 20 },
		{ gid: 33, name: 'Palisade', cost: [160, 100, 80, 60], k: 1.28, maxLevel: 20 },
		{ gid: 16, name: 'Rally Point', cost: [110, 160, 90, 70], k: 1.28, maxLevel: 20 },
		{ gid: 25, name: 'Residence', cost: [580, 460, 350, 180], k: 1.28, maxLevel: 20 },
		{ gid: 5, name: 'Sawmill', cost: [520, 380, 290, 90], k: 1.8, maxLevel: 5 },
		{ gid: 13, name: 'Smithy', cost: [180, 250, 500, 160], k: 1.28, maxLevel: 20 },
		{ gid: 20, name: 'Stable', cost: [260, 140, 220, 100], k: 1.28, maxLevel: 20 },
		{ gid: 42, name: 'Stone Wall', cost: [110, 160, 70, 60], k: 1.28, maxLevel: 20 },
		{ gid: 34, name: 'Stonemason', cost: [155, 130, 125, 70], k: 1.28, maxLevel: 20 },
		{ gid: 14, name: 'Tournament Square', cost: [1750, 2250, 1530, 240], k: 1.28, maxLevel: 20 },
		{ gid: 24, name: 'Town Hall', cost: [1250, 1110, 1260, 600], k: 1.28, maxLevel: 20 },
		{ gid: 28, name: 'Trade Office', cost: [1400, 1330, 1200, 400], k: 1.28, maxLevel: 20 },
		{ gid: 36, name: 'Trapper', cost: [100, 100, 100, 100], k: 1.28, maxLevel: 20 },
		{ gid: 27, name: 'Treasury', cost: [2880, 2740, 2580, 990], k: 1.26, maxLevel: 20 },
		{ gid: 10, name: 'Warehouse', cost: [130, 160, 90, 40], k: 1.28, maxLevel: 20 },
		{ gid: 45, name: 'Waterworks', cost: [650, 670, 650, 240], k: 1.28, maxLevel: 20 },
		{ gid: 40, name: 'Wonder of the World', cost: [66700, 69050, 72200, 13200], k: 1.0275, maxLevel: 100, cap: 1000000 },
		{ gid: 1, name: 'Woodcutter', cost: [40, 100, 50, 60], k: 1.67, maxLevel: 20 },
		{ gid: 21, name: 'Workshop', cost: [460, 510, 600, 320], k: 1.28, maxLevel: 20 },
	];

	// Tribe-only buildings (wall + special). Gids not listed here are open to every tribe.
	// Spartan wall and Asclepeion are not in BUILDINGS yet.
	const TRIBE_BUILDINGS = {
		romans: [31, 41], // City Wall, Horse Drinking Trough
		teutons: [32, 35], // Earth Wall, Brewery
		gauls: [33, 36], // Palisade, Trapper
		egyptians: [42, 45], // Stone Wall, Waterworks
		huns: [43, 44], // Makeshift Wall, Command Center
		spartans: [],
	};

	root.TravianQoLNpcData = { TRIBES, TRIBE_BASE, UNITS, BUILDINGS, TRIBE_BUILDINGS };
	if (typeof module !== 'undefined' && module.exports) module.exports = root.TravianQoLNpcData;
})(typeof window !== 'undefined' ? window : globalThis);
