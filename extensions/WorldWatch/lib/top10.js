// Weekly Top 10 lists (PvP, PvE, defenders, robbers): parsing and history.
(function (root) {
	"use strict";
	const LISTS = ["robbers", "pve", "pvp", "defenders"];
	const LABELS = { pvp: "PvP", pve: "PvE", defenders: "Defenders", robbers: "Robbers" };
	const MAX_CAPTURES = 3000;
	const BIDI = /[؜‎‏‪-‮⁦-⁩]/g;

	// Table order on /statistics/player/top10: PvP and PvE share id top10_offs.
	function listKinds(tableIds) {
		let offs = 0;
		return tableIds.map((id) => id === "top10_offs" ? (offs++ ? "pve" : "pvp") :
			id === "top10_defs" ? "defenders" : id === "top10_raiders" ? "robbers" : null);
	}

	function parseCount(text) {
		const clean = String(text ?? "").replace(BIDI, "").trim();
		if (!/^\d{1,3}(?:[,.'’\s  ]?\d{3})*$/.test(clean)) return null;
		const n = Number(clean.replace(/\D/g, ""));
		return Number.isSafeInteger(n) ? n : null;
	}

	// raw: [{ id, rows: [{ rank, tribe, href, name, value }] }] read from the page.
	function normalize(raw) {
		if (!Array.isArray(raw)) return null;
		const kinds = listKinds(raw.map((t) => t?.id));
		const lists = {};
		raw.forEach((table, i) => {
			const kind = kinds[i];
			if (!kind || lists[kind]) return;
			const rows = [];
			for (const r of Array.isArray(table.rows) ? table.rows : []) {
				const rank = /^\s*(\d+)\.\s*$/.exec(String(r?.rank ?? "").replace(BIDI, ""));
				const uid = /\/profile\/(\d+)(?:$|[/?#])/.exec(String(r?.href ?? ""));
				const value = parseCount(r?.value);
				if (!rank || !uid || value === null || Number(rank[1]) > 10) continue;
				const tribe = /tribe(\d+)/.exec(String(r.tribe ?? ""));
				rows.push({ rank: Number(rank[1]), uid: Number(uid[1]), name: String(r.name ?? "").replace(BIDI, "").trim().slice(0, 64),
					tribe: tribe ? Number(tribe[1]) : 0, value });
			}
			lists[kind] = rows;
		});
		return LISTS.some((k) => lists[k]?.length) ? lists : null;
	}

	const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

	// Returns a new history with the capture appended unless it repeats the last one.
	function addCapture(history, t, lists) {
		const prev = Array.isArray(history) ? history : [];
		const last = prev[prev.length - 1];
		if (last && same(last.lists, lists)) return prev;
		return [...prev, { t, lists }].slice(-MAX_CAPTURES);
	}

	// Week starting Monday, local time, as "YYYY-MM-DD".
	function weekKey(t) {
		const d = new Date(t);
		d.setHours(0, 0, 0, 0);
		d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
		const pad = (n) => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	}

	// Per player for one list: weekly peak (the game resets weekly), series and ranks.
	function players(history, kind) {
		const byUid = new Map();
		const weeks = new Set();
		for (const { t, lists } of history || []) {
			const week = weekKey(t);
			for (const row of lists?.[kind] || []) {
				weeks.add(week);
				let p = byUid.get(row.uid);
				if (!p) byUid.set(row.uid, p = { uid: row.uid, name: row.name, tribe: row.tribe, appearances: 0,
					bestRank: row.rank, weeks: {}, series: [], first: t, last: t });
				p.name = row.name || p.name;
				p.tribe = row.tribe || p.tribe;
				p.appearances++;
				p.bestRank = Math.min(p.bestRank, row.rank);
				p.weeks[week] = Math.max(p.weeks[week] ?? 0, row.value);
				p.series.push({ t, value: row.value, rank: row.rank });
				p.last = t;
			}
		}
		const result = [...byUid.values()].map((p) => ({ ...p,
			total: Object.values(p.weeks).reduce((s, n) => s + n, 0),
			latest: p.series[p.series.length - 1] }));
		result.sort((a, b) => b.total - a.total || a.bestRank - b.bestRank);
		return { players: result, weeks: [...weeks].sort() };
	}

	// Value gained per player between the last two captures of one list.
	// After a weekly reset the whole current value counts as gain.
	// Players missing from the previous capture in the same week get no entry (value unknown).
	function gains(history, kind) {
		const out = new Map();
		const list = Array.isArray(history) ? history : [];
		const latest = list[list.length - 1];
		const prev = list[list.length - 2];
		if (!latest || !prev) return out;
		const reset = weekKey(prev.t) !== weekKey(latest.t);
		const before = new Map((prev.lists?.[kind] || []).map((r) => [r.uid, r.value]));
		for (const row of latest.lists?.[kind] || []) {
			if (reset) out.set(row.uid, row.value);
			else if (before.has(row.uid)) out.set(row.uid, row.value - before.get(row.uid));
		}
		return out;
	}

	// Newest capture whose list of this kind has rows, as { t, rows }, or null.
	function latest(history, kind) {
		const list = Array.isArray(history) ? history : [];
		for (let i = list.length - 1; i >= 0; i--) {
			const rows = list[i]?.lists?.[kind];
			if (Array.isArray(rows) && rows.length) return { t: list[i].t, rows };
		}
		return null;
	}

	// Rows with x and y of each player's largest village in the snapshot; players not in it are skipped.
	function placeOnMap(rows, snap) {
		if (!snap || !Array.isArray(rows)) return [];
		const best = new Map(rows.map((r) => [r.uid, -1]));
		for (let i = 0; i < snap.uid.length; i++) {
			const b = best.get(snap.uid[i]);
			if (b !== undefined && (b < 0 || snap.pop[i] > snap.pop[b])) best.set(snap.uid[i], i);
		}
		return rows.filter((r) => best.get(r.uid) >= 0).map((r) => ({ ...r, x: snap.x[best.get(r.uid)], y: snap.y[best.get(r.uid)] }));
	}

	root.WWTop10 = { LISTS, LABELS, listKinds, parseCount, normalize, addCapture, weekKey, players, gains, latest, placeOnMap, MAX_CAPTURES };
})(globalThis);
