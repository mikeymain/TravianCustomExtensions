// Local Rank Tracker preview: synthetic storage and responses only. No game requests are made.
// Query: ?state=ok (default) | empty | error | loading | partial
(() => {
	const origin = "https://ts1.x1.demo.travian.com";
	const state = new URLSearchParams(location.search).get("state") || "ok";
	const H = 3_600_000;
	const now = Date.now();
	const wave = (i, period, amp) => Math.round(Math.sin(i / period) * amp);
	const history = [];
	for (let i = 0; i < 7 * 48; i++) {
		const t = now - (7 * 48 - i) * H / 2;
		history.push({
			timestamp: t,
			rankPop: 180 - Math.floor(i / 6) + wave(i, 9, 3),
			valPop: 4200 + i * 9,
			rankProd: 140 - Math.floor(i / 8),
			valProd: 9800 + i * 21,
			rankProdSoFar: 210 - Math.floor(i / 7),
			valProdSoFar: 1_500_000 + i * 9_900,
			valBounty: 260_000 + i * 2_100,
			rankCp: 95 - Math.floor(i / 12),
			cpProd: 1450 + i * 2,
			rankCpSoFar: 120 - Math.floor(i / 10),
			valCpSoFar: 41_000 + i * 31,
			rankOff: 60 + wave(i, 14, 6),
			pointsOff: 48_000 + i * 120,
			rankDef: 240 + wave(i, 11, 12),
			pointsDef: 9_000 + i * 15,
			rankPvp: 18 + wave(i, 7, 5),
			rankDefTop: 44 + wave(i, 10, 9),
			rankRob: 9 + wave(i, 12, 3),
			rankPve: 6 + wave(i, 8, 2),
			valRob: 80_000 + i * 5_400,
			valPve: 120 + i * 7,
			top10: [
				{ label: "PvP of the week", rank: 18 + wave(i, 7, 5), val: 2400 + i * 11 },
				{ label: "Defenders of the week", rank: 44 + wave(i, 10, 9), val: 900 + i * 4 },
				{ label: "PvE of the week", rank: 6 + wave(i, 8, 2), val: 120 + i * 7 },
				{ label: "Robbers of the week", rank: 9 + wave(i, 12, 3), val: 80_000 + i * 5_400 },
			],
		});
	}
	const last = history[history.length - 1];
	const latest = { ...last, totalPlayers: 18_420, weeklyTimestamp: last.timestamp };
	if (state === "partial") {
		delete latest.rankDef; delete latest.pointsDef; delete latest.valBounty;
		latest.top10 = latest.top10.slice(0, 2);
	}
	const store = {};
	if (state !== "empty") {
		Object.assign(store, {
			serverUrl: origin,
			serverUrls: [origin],
			[`history_${origin}`]: history,
			[`latest_${origin}`]: latest,
			[`baseline_${origin}`]: { timestamp: now - 2 * H, data: history[history.length - 5] },
			[`gameStart_${origin}`]: now - 41 * 24 * H - 5 * H,
			[`serverStart_${origin}`]: now - 41 * 24 * H - 9 * H,
			customGroups: { Weekly: ["Attacker of the week", "Defenders of the week", "PvE of the week"] },
		});
	}
	const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
	window.__preview = { origin, state, latest };
	window.chrome = {
		storage: {
			local: {
				get: async (keys) => {
					if (keys == null) return clone(store);
					const out = {};
					for (const k of [].concat(keys)) if (k in store) out[k] = clone(store[k]);
					return out;
				},
				set: async (items) => { Object.assign(store, clone(items)); },
				remove: async (keys) => { for (const k of [].concat(keys)) delete store[k]; },
			},
		},
		tabs: {
			query: async () => [{ id: 1, url: "https://example.com/" }],
			getCurrent: async () => null,
			create: async () => ({}),
		},
		runtime: { getURL: (p) => p },
		downloads: { download: async () => 1 },
		scripting: { executeScript: async () => [] },
	};
})();
