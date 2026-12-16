// Farm list troops needed: pure helpers. Each slot's round trip runs at its
// slowest unit's speed. To start a list every `interval` minutes, a slot needs
// ceil(roundTrip / interval) copies of its troops, because its earlier raids
// are still out when the list starts again.
(function () {
	// Base speed (fields/hour on x1) of units t1..t10, by the tribe id in
	// `unit_small tribeN tM`. Rebalanced values, as on 5- and 6-tribe servers
	// (same data as OasisCalc's TROOP_DATA_REBALANCED).
	const UNIT_SPEED = {
		1: [7, 6, 7, 16, 15, 10, 4, 3, 4, 5], // Romans
		2: [7, 7, 7, 9, 14, 12, 4, 3, 4, 5], // Teutons
		3: [7, 7, 17, 19, 16, 13, 4, 3, 5, 5], // Gauls
		6: [7, 6, 7, 16, 15, 10, 4, 3, 4, 5], // Egyptians
		7: [6, 6, 19, 16, 15, 14, 4, 3, 5, 5], // Huns
		8: [6, 9, 8, 6, 16, 9, 4, 3, 4, 5], // Spartans
	};
	// Travian help, "Game Versions and Speed": troops move x2 on x2, x3 and
	// x5 servers and x4 on x10.
	const TROOP_SPEED = { 1: 1, 2: 2, 3: 2, 5: 2, 10: 4 };
	// Tournament Square: +20% per level, only for the fields beyond the first 20.
	const TS_FREE_FIELDS = 20;
	const TS_BONUS_PER_LEVEL = 0.2;

	const num = (text) => parseInt(String(text ?? '').replace(/[^\d]/g, ''), 10);
	const clean = (text) =>
		String(text ?? '').replace(/[‪-‮‎‏]/g, '').replace(/−/g, '-').trim();

	/** Troop speed multiplier for a host like ts30.x3.europe.travian.com. */
	function serverTroopSpeed(hostname) {
		const raw = Number(String(hostname || '').match(/\.x(\d+)\./)?.[1] || 1);
		return TROOP_SPEED[raw] || raw;
	}

	/** One-way travel time in seconds, or Infinity when speed is unknown. */
	function travelSeconds(dist, speed, tsLevel = 0) {
		if (!(speed > 0) || !Number.isFinite(dist) || dist < 0) return Infinity;
		const near = Math.min(TS_FREE_FIELDS, dist);
		const far = Math.max(0, dist - TS_FREE_FIELDS) / (1 + TS_BONUS_PER_LEVEL * tsLevel);
		return ((near + far) / speed) * 3600;
	}

	/** Slot troops as [{ tribe, t, count }]; null when a unit is unknown. */
	function slotUnits(row) {
		const units = [];
		for (const icon of row.querySelectorAll('td.troops i.unit_small')) {
			const cls = icon.className;
			if (/\buhero\b|\bhero\b/.test(cls)) continue;
			const tribe = Number(cls.match(/\btribe(\d+)\b/)?.[1]);
			const t = Number(cls.match(/\bt(\d+)\b/)?.[1]);
			if (UNIT_SPEED[tribe]?.[t - 1] === undefined) return null;
			const count = num(icon.parentElement?.querySelector('.value')?.textContent);
			if (count > 0) units.push({ tribe, t, count });
		}
		return units;
	}

	function slotDistance(row) {
		const cell = row.querySelector('td.distance');
		const text = clean(cell?.querySelector('.value')?.textContent ?? cell?.textContent);
		const dist = parseFloat(text.replace(',', '.'));
		return Number.isFinite(dist) ? dist : null;
	}

	/** A farm list row as stored data: { units, dist, disabled }. */
	function readSlot(row) {
		return {
			units: slotUnits(row),
			dist: slotDistance(row),
			disabled: row.classList.contains('disabled'),
		};
	}

	/**
	 * Troops needed to start a list's enabled slots every `intervalMin`.
	 * `slots` are readSlot() results. Returns { units: [{ tribe, t, count }],
	 * slots, skipped, longest } where `longest` is the longest round trip in seconds.
	 */
	function listNeeds(slots, { intervalMin, troopSpeed = 1, tsLevel = 0 }) {
		const interval = intervalMin * 60;
		const totals = new Map();
		let counted = 0;
		let skipped = 0;
		let longest = 0;
		for (const slot of slots) {
			if (slot.disabled) continue;
			const units = (slot.units || []).filter((u) => UNIT_SPEED[u.tribe]?.[u.t - 1] !== undefined);
			if (!slot.units || !units.length || units.length !== slot.units.length || !Number.isFinite(slot.dist)) {
				skipped++;
				continue;
			}
			const speed = Math.min(...units.map((u) => UNIT_SPEED[u.tribe][u.t - 1])) * troopSpeed;
			const roundTrip = 2 * travelSeconds(slot.dist, speed, tsLevel);
			const copies = interval > 0 ? Math.max(1, Math.ceil(roundTrip / interval)) : 1;
			longest = Math.max(longest, roundTrip);
			counted++;
			for (const u of units) {
				const key = `${u.tribe}|${u.t}`;
				totals.set(key, (totals.get(key) || 0) + u.count * copies);
			}
		}
		const units = [...totals]
			.map(([key, count]) => {
				const [tribe, t] = key.split('|').map(Number);
				return { tribe, t, count };
			})
			.sort((a, b) => a.tribe - b.tribe || a.t - b.t);
		return { units, slots: counted, skipped, longest };
	}

	// Unit names t1..t10 by tribe id, for the settings tab.
	const UNIT_NAMES = {
		1: ['Legionnaire', 'Praetorian', 'Imperian', 'Equites Legati', 'Equites Imperatoris', 'Equites Caesaris', 'Battering Ram', 'Fire Catapult', 'Senator', 'Settler'],
		2: ['Clubswinger', 'Spearman', 'Axeman', 'Scout', 'Paladin', 'Teutonic Knight', 'Ram', 'Catapult', 'Chief', 'Settler'],
		3: ['Phalanx', 'Swordsman', 'Pathfinder', 'Theutates Thunder', 'Druidrider', 'Haeduan', 'Ram', 'Trebuchet', 'Chieftain', 'Settler'],
		6: ['Slave Militia', 'Ash Warden', 'Khopesh Warrior', 'Sopdu Explorer', 'Anhur Guard', 'Resheph Chariot', 'Ram', 'Stone Catapult', 'Nomarch', 'Settler'],
		7: ['Mercenary', 'Bowman', 'Spotter', 'Steppe Rider', 'Marksman', 'Marauder', 'Ram', 'Catapult', 'Logades', 'Settler'],
		8: ['Hoplite', 'Sentinel', 'Shieldsman', 'Twinsteel Therion', 'Elpida Rider', 'Corinthian Crusher', 'Ram', 'Ballista', 'Ephor', 'Settler'],
	};

	function fmtDuration(sec) {
		if (!Number.isFinite(sec) || sec < 0) return '—';
		sec = Math.round(sec);
		const pad = (n) => String(n).padStart(2, '0');
		return `${Math.floor(sec / 3600)}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
	}

	window.TravianQoLTroopsNeeded = {
		UNIT_SPEED,
		UNIT_NAMES,
		readSlot,
		serverTroopSpeed,
		travelSeconds,
		slotUnits,
		slotDistance,
		listNeeds,
		fmtDuration,
	};
})();
