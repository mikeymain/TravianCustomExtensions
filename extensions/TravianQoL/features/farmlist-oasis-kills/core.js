// Animal kill scraping: pure helpers. Animals killed come from the raid's
// report page: the defender (nature) table's dead row. Report links come from
// the farm list (last raid) and from the oasis tile's report list, which
// lists every raid on the tile.
(function () {
	const NATURE_NAMES = ['Rat', 'Spider', 'Snake', 'Bat', 'Wild boar', 'Wolf', 'Bear', 'Crocodile', 'Tiger', 'Elephant'];
	const WINDOW_MS = 3 * 60 * 60 * 1000;
	const SEEN_KEEP = 40;
	// Raid reports kept per oasis for the History tab.
	const KILLS_KEEP = 2000;

	const num = (text) => parseInt(String(text ?? '').replace(/[^\d]/g, ''), 10);
	// Travian wraps numbers in bidi marks and uses U+2212 for minus.
	const cleanCoord = (text) => String(text ?? '').replace(/[‪-‮‎‏]/g, '').replace(/−/g, '-');

	// Population 0 marks an oasis in any game language; villages never have 0.
	const isOasisRow = (row) => num(row.querySelector('td.population')?.textContent) === 0;

	/** Report href of the slot's last raid, or null. */
	const reportHref = (row) => row.querySelector('a.lastRaidReport')?.getAttribute('href') || null;

	/** Report id from a report href, or null. */
	const reportId = (href) => (href || '').match(/[?&]id=([^&#]+)/)?.[1] || null;

	/** Target coordinates { x, y } of a farm list row, or null. */
	function rowCoords(row) {
		const href = row.querySelector('td.target a[href]')?.getAttribute('href') || '';
		const q = href.match(/[?&]x=(-?\d+)&(?:amp;)?y=(-?\d+)/);
		if (q) return { x: Number(q[1]), y: Number(q[2]) };
		const t = cleanCoord(row.querySelector('td.target')?.textContent).match(/\((-?\d+)\|(-?\d+)\)/);
		return t ? { x: Number(t[1]), y: Number(t[2]) } : null;
	}

	/** "25.11.26, 16:09" (DD.MM.YY, HH:MM) as a local timestamp, or null. */
	function parseTravianDate(text) {
		const m = String(text || '').match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})[\s,]+(\d{1,2}):(\d{2})/);
		if (!m) return null;
		const year = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
		const ts = new Date(year, Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5])).getTime();
		return Number.isFinite(ts) ? ts : null;
	}

	/** Bounty and carry capacity from a tile row's carry icon ("16/75"), or null. */
	function tileCarry(a) {
		const alt = a.closest('tr')?.querySelector('img.carry')?.getAttribute('alt') || '';
		const m = alt.replace(/[^\d/]/g, '').match(/^(\d+)\/(\d+)$/);
		return m && Number(m[2]) > 0 ? { bounty: Number(m[1]), cap: Number(m[2]) } : null;
	}

	/** Reports listed on an oasis tile: [{ id, href, at, carry }], newest first as listed. */
	function parseTileReports(root) {
		const out = [];
		for (const a of root.querySelectorAll('a[href*="report?id="]')) {
			const href = a.getAttribute('href');
			const id = reportId(href);
			const at = parseTravianDate(a.textContent);
			if (id && at && !out.some((r) => r.id === id)) out.push({ id, href, at, carry: tileCarry(a) });
		}
		return out;
	}

	/**
	 * Animals killed per species [u31..u40] from a report document, or null
	 * when it is not an oasis report.
	 */
	function parseKills(doc) {
		const table = [...doc.querySelectorAll('table')].find((t) => t.querySelector('tbody.units img.unit.u31'));
		if (!table) return null;
		const row = table.querySelector('tbody.units i.troopDead_small')?.closest('tr');
		const cells = row ? [...row.querySelectorAll('td.unit')] : [];
		return Array.from({ length: 10 }, (_, i) => num(cells[i]?.textContent) || 0);
	}

	/**
	 * Attacking village { d, name } from a report document, or null. The
	 * attacker's headline comes first; `d` is the village's map id.
	 */
	function parseAttacker(doc) {
		const a = doc.querySelector('.troopHeadline a.village[href*="d="]');
		const d = Number(a?.getAttribute('href')?.match(/[?&]d=(\d+)/)?.[1]);
		if (!a || !Number.isFinite(d)) return null;
		return { d, name: (a.textContent || '').trim() };
	}

	/**
	 * Entry with the report marked seen and, when given, its kills added at `at`.
	 * `from` is the attacking village ({ d, name }) when known.
	 * Every read report is kept (last KILLS_KEEP, oldest first) for the History tab.
	 */
	function addReport(entry, id, kills, at = Date.now(), from = null) {
		const seen = [...(entry?.seen || []).filter((s) => s !== id), id].slice(-SEEN_KEEP);
		const old = entry?.kills || [];
		if (!kills) return { ...entry, seen, kills: old };
		const next = [...old.filter((k) => k.id !== id), { id, t: at, n: kills, ...(from ? { from } : {}) }]
			.sort((a, b) => a.t - b.t)
			.slice(-KILLS_KEEP);
		return { ...entry, seen, kills: next };
	}

	/** Kills per species in the last three hours, or null when none were read. */
	function killsLastThreeHours(entry, now = Date.now()) {
		const recent = (entry?.kills || []).filter((k) => now - k.t < WINDOW_MS);
		if (recent.length === 0) return null;
		return recent.reduce((sum, k) => sum.map((v, i) => v + (k.n[i] || 0)), Array(10).fill(0));
	}

	window.TravianQoLOasisKills = {
		NATURE_NAMES, WINDOW_MS, KILLS_KEEP, isOasisRow, reportHref, reportId, rowCoords,
		parseTravianDate, parseTileReports, parseKills, parseAttacker, addReport, killsLastThreeHours,
	};
})();
