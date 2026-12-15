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

	/**
	 * Troops needed to start the list's enabled slots every `intervalMin`.
	 * Returns { units: [{ tribe, t, count }], slots, skipped, longest } where
	 * `longest` is the longest round trip in seconds.
	 */
	function listNeeds(rows, { intervalMin, troopSpeed = 1, tsLevel = 0 }) {
		const interval = intervalMin * 60;
		const totals = new Map();
		let slots = 0;
		let skipped = 0;
		let longest = 0;
		for (const row of rows) {
			if (row.classList.contains('disabled')) continue;
			const units = slotUnits(row);
			const dist = slotDistance(row);
			if (!units || !units.length || dist === null) {
				skipped++;
				continue;
			}
			const speed = Math.min(...units.map((u) => UNIT_SPEED[u.tribe][u.t - 1])) * troopSpeed;
			const roundTrip = 2 * travelSeconds(dist, speed, tsLevel);
			const copies = interval > 0 ? Math.max(1, Math.ceil(roundTrip / interval)) : 1;
			longest = Math.max(longest, roundTrip);
			slots++;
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
		return { units, slots, skipped, longest };
	}

	function fmtDuration(sec) {
		if (!Number.isFinite(sec) || sec < 0) return '—';
		sec = Math.round(sec);
		const pad = (n) => String(n).padStart(2, '0');
		return `${Math.floor(sec / 3600)}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
	}

	window.TravianQoLTroopsNeeded = {
		UNIT_SPEED,
		serverTroopSpeed,
		travelSeconds,
		slotUnits,
		slotDistance,
		listNeeds,
		fmtDuration,
	};
})();
