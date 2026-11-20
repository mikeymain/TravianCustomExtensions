const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "../extensions/WorldWatch");
const HOUR = 3_600_000;

function load(files = ["lib/mapsql.js", "lib/analysis.js", "lib/core.js"]) {
	const context = vm.createContext({ console, URL, TextEncoder, crypto: globalThis.crypto, Int32Array, Uint8Array });
	for (const file of files) vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
	return context;
}

// Synthetic rows: (fieldId,x,y,tribe,vid,'village',uid,'player',aid,'alliance',pop,region,capital,city,harbor,vp)
function row(x, y, tribe, vid, uid, player, aid, tag, pop, village = "v") {
	const q = (s) => `'${s}'`;
	return `INSERT INTO \`x_world\` VALUES (${vid + 1000},${x},${y},${tribe},${vid},${q(village)},${uid},${q(player)},${aid},${q(tag)},${pop},NULL,TRUE,NULL,NULL,NULL);`;
}

function snapOf(ctx, lines) {
	return ctx.WWMapSql.parseMapSql(lines.join("\n"));
}

test("cropper batch accepts the live valley layout token and deduplicates coordinates", () => {
	const { WWCroppers } = load(["lib/core.js", "lib/croppers.js"]);
	const cropper = { position: { x: -14, y: 76 }, title: "{k.vt} {k.f6}", text: "<span class=\"coordinates\"></span>" };
	const tiles = WWCroppers.mapTiles({ data: { tiles: [
		cropper, cropper,
		{ position: { x: "5", y: "-2" }, tile: cropper },
		{ ...cropper, position: { x: null, y: 0 } },
		{ ...cropper, position: { x: 0, y: 0 }, title: "{k.vt} {k.f60}" },
		{ ...cropper, position: { x: 1, y: 1 }, title: "{k.fo} {k.f6}" },
	] } });
	assert.deepEqual(Array.from(tiles.filter((tile) => tile.cropper), ({ x, y }) => ({ x, y })), [{ x: -14, y: 76 }, { x: 5, y: -2 }]);
});

test("cropper scores use three oases in the centered 3 × 3 square and preserve partial coverage", () => {
	const { WWCroppers } = load(["lib/core.js", "lib/croppers.js"]);
	const tile = (x, y, title, text) => ({ position: { x, y }, title, text });
	const parsed = WWCroppers.mapTiles({ tiles: [
		tile(-200, 1, "{k.bt}", "{a:r4} {a.r4} 50%"),
		tile(199, 1, "{k.fo}", "{a:r2} {a.r2} 25%<br />{a:r4} {a.r4} ‭25%‬"),
		tile(200, 1, "{k.fo}", "{a:r4} {a.r4} 25%"),
		tile(200, -1, "{k.fo}", "{a:r4} {a.r4} 25%"),
		tile(199, 0, "{k.fo}", "{a:r2} {a.r2} 25%"),
		tile(199, -1, "{k.fo}", "{a:r4} missing"),
		tile(200, 2, "{k.fo}", "{a:r4} {a.r4} 50%"),
	] });
	const observations = Object.fromEntries(parsed.map(({ x, y, crop, occupied }) => [`${x}|${y}`, crop ? { crop, occupied } : 0]));
	const score = WWCroppers.oasisScore({ x: 200, y: 0 }, observations);
	assert.equal(score.seen, 5);
	assert.equal(score.total, 8);
	assert.equal(score.potential, 100);
	assert.equal(score.free, 75);
	assert.equal(score.best.length, 3);
	assert.equal(score.best[0].occupied, true);
});

test("opening a tile with fifteen croplands saves it without DevTools", async () => {
	const dom = new JSDOM("<body></body>", { runScripts: "outside-only" });
	const messages = [];
	dom.window.chrome = { runtime: { sendMessage: async (msg) => { messages.push({ ...msg }); return { ok: true }; } } };
	dom.window.eval(fs.readFileSync(path.join(root, "cropper-collector.js"), "utf8"));
	const row = (i, n) => `<tr><td class="ico"><i class="r${i}"></i></td><td class="val">${n}</td></tr>`;
	dom.window.document.body.innerHTML = `<div id="tileDetails"><h1><span class="coordinatesWrapper"><span class="coordinateX">(29</span><span class="coordinateY">53)</span></span></h1><table id="distribution">${row(1, 1)}${row(2, 1)}${row(3, 1)}${row(4, 15)}</table></div>`;
	await Promise.resolve();
	assert.deepEqual(messages, [{ type: "ww-cropper", x: 29, y: 53 }]);
	dom.window.close();
});

test("cropper capture reads only successful Travian map responses and excludes Europe 1", () => {
	const ctx = load(["lib/core.js", "lib/croppers.js"]);
	let onFinished;
	const sent = [];
	ctx.chrome = {
		devtools: { network: { onRequestFinished: { addListener: (fn) => { onFinished = fn; } } } },
		runtime: { sendMessage: async (msg) => sent.push(msg) },
	};
	vm.runInContext(fs.readFileSync(path.join(root, "map-capture.js"), "utf8"), ctx);
	const body = JSON.stringify({ tiles: [{ position: { x: -14, y: 76 }, title: "{k.vt} {k.f6}" }] });
	let reads = 0;
	const entry = (url, status = 200) => ({ request: { url }, response: { status }, getContent: (fn) => { reads++; fn(body); } });
	const url = "https://ts30.x3.europe.travian.com/api/v1/map/position";
	for (const ignored of [url.replace("position", "info"), url.replace("ts30.x3", "ts1.x1"), url.replace("travian.com", "example.com")]) onFinished(entry(ignored));
	onFinished(entry(url, 403));
	onFinished(entry(url));
	assert.equal(reads, 1);
	assert.deepEqual(JSON.parse(JSON.stringify(sent)), [{ type: "ww-tile-batch", url, tiles: [{ x: -14, y: 76, cropper: true, crop: 0 }] }]);
});

test("worker keeps a confirmed 15c when another row in the same batch is invalid", async () => {
	const ctx = load(["lib/core.js", "lib/croppers.js"]);
	let receive;
	const saved = {};
	const extensionUrl = (file) => `chrome-extension://worldwatch/${file}`;
	const ignore = { addListener() {} };
	ctx.importScripts = () => {};
	ctx.chrome = {
		alarms: { onAlarm: ignore },
		runtime: { onInstalled: ignore, onStartup: ignore, getURL: extensionUrl, onMessage: { addListener: (fn) => { receive = fn; } } },
		storage: { local: { get: async () => ({ ...saved }), set: async (data) => Object.assign(saved, data) } },
	};
	vm.runInContext(fs.readFileSync(path.join(root, "background.js"), "utf8"), ctx);
	const host = "ts30.x3.europe.travian.com";
	const batch = { type: "ww-tile-batch", url: `https://${host}/api/v1/map/position`, tiles: [
		{ x: 201, y: 53, cropper: false, crop: 0 },
		{ x: 29, y: 53, cropper: true, crop: 0 },
	] };
	await new Promise((resolve) => assert.equal(receive(batch, { url: extensionUrl("map-capture.html") }, resolve), true));
	assert.deepEqual(Object.keys(saved.wwCroppers[host]), ["29|53"]);
});

test("parser reads columns, escaped quotes, commas and parens in names", () => {
	const ctx = load();
	const text = [
		"INSERT INTO `x_world` VALUES (1,2,52,2,100,'O\\'Neil, (main)',624,'It''s me',7,'A,B',8,NULL,TRUE,NULL,NULL,NULL);",
		"INSERT INTO `x_world` VALUES (2,-9,-51,1,101,'x`s village',975,'Zoë',0,'',21,NULL,FALSE,NULL,NULL,NULL)",
		"garbage line",
		"",
	].join("\r\n");
	const snap = ctx.WWMapSql.parseMapSql(text);
	assert.equal(snap.uid.length, 2);
	assert.equal(snap.skipped, 1);
	assert.deepEqual([...snap.x], [2, -9]);
	assert.deepEqual([...snap.y], [52, -51]);
	assert.deepEqual([...snap.tribe], [2, 1]);
	assert.deepEqual([...snap.vid], [100, 101]);
	assert.deepEqual([...snap.uid], [624, 975]);
	assert.deepEqual([...snap.aid], [7, 0]);
	assert.deepEqual([...snap.pop], [8, 21]);
	assert.equal(snap.players[624], "It's me");
	assert.equal(snap.players[975], "Zoë");
	assert.equal(snap.alliances[7], "A,B");
	assert.equal(ctx.WWMapSql.parseLine(text.split("\r\n")[0]).village, "O'Neil, (main)");
});

test("parser drops Nature and Natar rows and rejects malformed tuples", () => {
	const ctx = load();
	const snap = snapOf(ctx, [row(1, 1, 5, 1, 1, "Natars", 0, "", 500), row(3, 3, 3, 2, 50, "p", 0, "", 10), "INSERT INTO `x_world` VALUES (3,1,1,1,9,'open,9,'p',0,'',2);"]);
	assert.equal(snap.uid.length, 1);
	assert.equal(snap.uid[0], 50);
	assert.equal(snap.skipped, 1);
	assert.equal(ctx.WWMapSql.parseLine("INSERT INTO `x_world` VALUES (1,a,2,1,1,'v',1,'p',0,'',2);"), null);
});

test("summarize gives sign-ups, accounts, villages and pop", () => {
	const ctx = load();
	const snap = snapOf(ctx, [row(1, 1, 1, 1, 10, "a", 0, "", 5), row(2, 2, 1, 2, 10, "a", 0, "", 7), row(3, 3, 2, 3, 42, "b", 0, "", 3)]);
	assert.deepEqual({ ...ctx.WWMapSql.summarize(snap) }, { maxUid: 42, accounts: 2, villages: 3, pop: 15 });
});

test("quadrants use positive y as north", () => {
	const { WWAnalysis: A } = load();
	assert.equal(A.quadrantOf(5, 5), "NE");
	assert.equal(A.quadrantOf(-5, 5), "NW");
	assert.equal(A.quadrantOf(5, -5), "SE");
	assert.equal(A.quadrantOf(-5, -5), "SW");
	assert.equal(A.quadrantOf(0, 0), "NE");
});

test("distance wraps around the map edge", () => {
	const { WWAnalysis: A } = load();
	assert.equal(A.distance(200, 0, -200, 0), 1);
	assert.equal(A.distance(0, 0, 3, 4), 5);
});

test("percentile and median", () => {
	const { WWAnalysis: A } = load();
	const values = Array.from({ length: 100 }, (_, i) => i + 1);
	assert.equal(A.percentile(values, 99), 99);
	assert.equal(A.percentile([5], 99), 5);
	assert.equal(A.percentile([], 99), null);
	assert.equal(A.median([3, 1, 2]), 2);
	assert.equal(A.median([4, 1, 2, 3]), 2.5);
});

test("spawn ring takes the newest accounts per quadrant using their lowest vid", () => {
	const ctx = load();
	const lines = [];
	// NE: uids 1..5 at distance 10*uid on the x axis (y=0 -> north side).
	for (let uid = 1; uid <= 5; uid++) lines.push(row(10 * uid, 0, 1, uid * 10, uid, `p${uid}`, 0, "", 5));
	// uid 5 also owns a later village in SW; spawn stays its lowest vid.
	lines.push(row(-100, -100, 1, 999, 5, "p5", 0, "", 50));
	// SW: one account.
	lines.push(row(-30, -40, 2, 60, 6, "p6", 0, "", 5));
	const ring = ctx.WWAnalysis.spawnRing(snapOf(ctx, lines), 3, 2);
	const ne = ring.find((r) => r.quadrant === "NE");
	assert.equal(ne.accounts, 3);
	assert.equal(ne.newestUid, 5);
	assert.equal(ne.minDist, 30);
	assert.equal(ne.medianDist, 40);
	assert.equal(ne.maxDist, 50);
	assert.equal(ne.examples, "50|0 40|0");
	const sw = ring.find((r) => r.quadrant === "SW");
	assert.equal(sw.accounts, 1);
	assert.equal(sw.medianDist, 50);
	assert.equal(ring.find((r) => r.quadrant === "NW").medianDist, null);
});

test("gold suspects: gain, per-hour, village delta, p99 flag and radius filter", () => {
	const ctx = load();
	const before = [];
	const after = [];
	for (let uid = 1; uid <= 100; uid++) {
		before.push(row(uid, 0, 1, uid, uid, `p${uid}`, 0, "", 100));
		after.push(row(uid, 0, 1, uid, uid, `p${uid}`, 0, "", 100 + uid));
	}
	after.push(row(-50, -50, 1, 500, 100, "p100", 0, "", 400)); // uid 100 settles a second village
	after.push(row(0, 0, 1, 600, 200, "new", 0, "", 2)); // only in latest: ignored
	const prev = { t: 0, snap: snapOf(ctx, before) };
	const cur = { t: 10 * HOUR, snap: snapOf(ctx, after) };
	const res = ctx.WWAnalysis.goldSuspects(prev, cur);
	assert.equal(res.compared, 100);
	assert.equal(res.hours, 10);
	assert.equal(res.rows[0].uid, 100);
	assert.equal(res.rows[0].gain, 500);
	assert.equal(res.rows[0].perHour, 50);
	assert.equal(res.rows[0].villagesDelta, 1);
	assert.equal(res.rows[0].flag, true);
	assert.equal(res.rows.filter((r) => r.flag).length, 1);
	assert.equal(res.p99, 99);

	const near = ctx.WWAnalysis.goldSuspects(prev, cur, { point: { x: 10, y: 0 }, radius: 2 });
	assert.deepEqual([...near.rows].map((r) => r.uid).sort((a, b) => a - b), [8, 9, 10, 11, 12]);
	assert.equal(near.rows[0].distance, 2);
});

test("parsePoint accepts x|y and rejects out-of-map values", () => {
	const { WWAnalysis: A } = load();
	assert.deepEqual({ ...A.parsePoint(" -12|34 ") }, { x: -12, y: 34 });
	assert.deepEqual({ ...A.parsePoint("(5|-6)") }, { x: 5, y: -6 });
	assert.equal(A.parsePoint("201|0"), null);
	assert.equal(A.parsePoint("abc"), null);
});

test("top alliances: members, pop, weighted centre and main quadrant", () => {
	const ctx = load();
	const snap = snapOf(ctx, [
		row(10, 10, 1, 1, 1, "a", 3, "BIG", 300),
		row(20, 10, 1, 2, 2, "b", 3, "BIG", 100),
		row(-50, -50, 1, 3, 3, "c", 4, "SMALL", 50),
		row(0, 0, 1, 4, 4, "d", 0, "", 999),
	]);
	const top = ctx.WWAnalysis.topAlliances(snap);
	assert.equal(top.length, 2);
	assert.equal(top[0].tag, "BIG");
	assert.equal(top[0].members, 2);
	assert.equal(top[0].pop, 400);
	assert.equal(top[0].centre, "13|10");
	assert.equal(top[0].quadrant, "NE");
	assert.equal(top[1].quadrant, "SW");
});

test("growth rows add sign-up deltas in time order", () => {
	const { WWAnalysis: A } = load();
	const rows = A.growth([
		{ t: 2, maxUid: 150, accounts: 140, villages: 141, pop: 900 },
		{ t: 1, maxUid: 100, accounts: 95, villages: 95, pop: 500 },
	]);
	assert.deepEqual([...rows].map((r) => r.signupsDelta), [null, 50]);
});

test("CSV quotes separators and neutralises formulas", () => {
	const { WWAnalysis: A } = load();
	const csv = A.toCsv(
		[
			{ key: "a", label: "A" },
			{ key: "b", label: "B" },
		],
		[
			{ a: 'x,"y"', b: "=HYPERLINK(1)" },
			{ a: -5, b: null },
		],
	);
	assert.equal(csv, 'A,B\r\n"x,""y""",\'=HYPERLINK(1)\r\n-5,\r\n');
});

test("normalizeHost and normalizeSettings validate input", () => {
	const { WWCore: C } = load();
	assert.equal(C.normalizeHost(" https://TS4.x1.Arabics.travian.com/dorf1.php "), "ts4.x1.arabics.travian.com");
	assert.equal(C.normalizeHost("ts1.x1.europe.travian.com"), "ts1.x1.europe.travian.com");
	assert.equal(C.normalizeHost("evil.example.com"), null);
	assert.equal(C.normalizeHost("travian.com.evil.net"), null);
	assert.equal(C.normalizeHost(""), null);
	assert.deepEqual({ ...C.normalizeSettings({ intervalMin: 1, cap: 9999 }) }, { intervalMin: 15, cap: 200 });
	assert.deepEqual({ ...C.normalizeSettings(null) }, { intervalMin: 60, cap: 30 });
});

function memoryStore() {
	const metas = [];
	let next = 1;
	return {
		metas,
		async list(host) {
			return metas.filter((m) => m.host === host).map((m) => ({ ...m }));
		},
		async add(meta) {
			metas.push({ ...meta, id: next++ });
		},
		async remove(ids) {
			for (const id of ids) metas.splice(metas.findIndex((m) => m.id === id), 1);
		},
	};
}

test("pollHost stores only changed content and caps history", async () => {
	const { WWCore: C } = load();
	const store = memoryStore();
	let body = row(1, 1, 1, 1, 10, "a", 0, "", 5);
	const calls = [];
	let clock = 0;
	const deps = {
		store,
		cap: 2,
		now: () => (clock += HOUR),
		fetch: async (url, init) => {
			calls.push({ url, init });
			return { ok: true, status: 200, text: async () => body };
		},
	};
	const host = "ts4.x1.arabics.travian.com";
	let s = await C.pollHost(host, deps);
	assert.equal(s.changed, true);
	assert.equal(s.error, null);
	assert.equal(calls[0].url, `https://${host}/map.sql`);
	assert.equal(calls[0].init.credentials, "omit");
	s = await C.pollHost(host, deps);
	assert.equal(s.changed, false);
	assert.equal(store.metas.length, 1);
	assert.equal(s.lastChangeAt, HOUR);
	body += "\n" + row(2, 2, 1, 2, 11, "b", 0, "", 5);
	await C.pollHost(host, deps);
	body += "\n" + row(3, 3, 1, 3, 12, "c", 0, "", 5);
	s = await C.pollHost(host, deps);
	assert.equal(store.metas.length, 2);
	assert.deepEqual(store.metas.map((m) => m.maxUid), [11, 12]);
	assert.equal(s.snapshots, 2);
});

test("pollHost reports HTTP and empty-dump errors without storing", async () => {
	const { WWCore: C } = load();
	const store = memoryStore();
	const base = { store, cap: 30, now: () => 1 };
	let s = await C.pollHost("ts1.x1.europe.travian.com", { ...base, fetch: async () => ({ ok: false, status: 503 }) });
	assert.equal(s.error, "HTTP 503");
	s = await C.pollHost("ts1.x1.europe.travian.com", { ...base, fetch: async () => ({ ok: true, text: async () => "<html>lobby</html>" }) });
	assert.match(s.error, /No villages parsed/);
	s = await C.pollHost("ts1.x1.europe.travian.com", { ...base, fetch: async () => { throw new TypeError("Failed to fetch"); } });
	assert.equal(s.error, "Failed to fetch");
	assert.equal(store.metas.length, 0);
});

test("popup rejects invalid hosts and adds valid ones", async () => {
	const html = fs.readFileSync(path.join(root, "popup.html"), "utf8").replace(/<script[^>]*><\/script>/g, "");
	const dom = new JSDOM(html, { runScripts: "outside-only" });
	const data = {};
	const sent = [];
	dom.window.chrome = {
		storage: {
			local: {
				async get(keys) {
					return Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
				},
				async set(items) {
					Object.assign(data, structuredClone(items));
				},
			},
			onChanged: { addListener() {} },
		},
		runtime: { async sendMessage(m) { sent.push(m); return { ok: true }; }, getURL: (p) => p },
		tabs: { create() {} },
	};
	for (const file of ["lib/core.js", "popup.js"]) dom.window.eval(fs.readFileSync(path.join(root, file), "utf8"));
	const doc = dom.window.document;
	const submit = async (value) => {
		doc.getElementById("host-input").value = value;
		doc.getElementById("add-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
		await new Promise((r) => setTimeout(r, 20));
	};
	await submit("not a host");
	assert.match(doc.getElementById("msg").textContent, /Enter a host/);
	assert.equal(data.wwHosts, undefined);
	await submit("https://ts4.x1.arabics.travian.com/");
	assert.deepEqual(JSON.parse(JSON.stringify(data.wwHosts)), ["ts4.x1.arabics.travian.com"]);
	assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1))), { type: "ww-poll", hosts: ["ts4.x1.arabics.travian.com"] });
	assert.equal(doc.querySelectorAll("#hosts tr").length, 1);
	assert.equal(doc.querySelector("#hosts td").textContent, "ts4.x1.arabics.travian.com");
	await submit("ts4.x1.arabics.travian.com");
	assert.match(doc.getElementById("msg").textContent, /Already watched/);
	dom.window.close();
});

test("mapLayers: newest spawns per quadrant, ring and coloured top alliances", () => {
	const ctx = load();
	const lines = [];
	for (let uid = 1; uid <= 6; uid++) lines.push(row(10 * uid, 1, 1, uid * 10, uid, `p${uid}`, uid <= 3 ? 7 : 0, uid <= 3 ? "BIG" : "", 50));
	lines.push(row(-20, -20, 1, 200, 9, "p9", 8, "SMALL", 5));
	const layers = ctx.WWAnalysis.mapLayers(snapOf(ctx, lines), { spawnCount: 2, allianceCount: 1 });
	assert.deepEqual([...layers.spawnUids].sort((a, b) => a - b), [5, 6, 9]);
	assert.ok(layers.spawnVids.has(60));
	assert.equal(layers.newest.uid, 9);
	assert.equal(layers.ring.max, 60);
	assert.equal(layers.alliances.length, 1);
	assert.equal(layers.alliances[0].tag, "BIG");
	assert.match(layers.alliances[0].color, /^#[0-9a-f]{6}$/);
});

test("map wraps coordinates across the ±200 edge", () => {
	const ctx = load(["map-view.js"]);
	const M = ctx.WWMap;
	assert.equal(M.FIELD_PX, 60);
	assert.equal(M.VIEW_W, 543);
	assert.equal(M.VIEW_H, 401);
	assert.equal(M.wrapCoord(201), -200);
	assert.equal(M.wrapCoord(-201), 200);
	assert.equal(M.signedWrap(400), -1);
	assert.equal(M.signedWrap(-3), -3);
	assert.deepEqual([0, 99, 100, 250, 500].map(M.sizeClass), [0, 0, 1, 2, 3]);
	assert.deepEqual([0.4, 3, 28, 37, 2240].map(M.niceStep), [1, 5, 50, 50, 100]);
	const levels = M.zoomLevels(1000, 600);
	assert.equal(levels[0], 1);
	assert.ok(Math.abs(levels.at(-1) * M.FIELD_PX * 401 - 600) < 1e-9);
	assert.ok(levels.every((z, i) => !i || z < levels[i - 1]));
});

test("topAccounts ranks by total population and points at the largest village", () => {
	const ctx = load();
	const snap = snapOf(ctx, [
		row(1, 1, 1, 1, 10, "a", 0, "", 100),
		row(5, 5, 1, 2, 10, "a", 0, "", 300),
		row(2, 2, 1, 3, 20, "b", 3, "X", 350),
		row(3, 3, 1, 4, 30, "c", 0, "", 50),
	]);
	const top = ctx.WWAnalysis.topAccounts(snap, 2);
	assert.deepEqual([...top].map((t) => [t.rank, t.uid, t.pop, t.x, t.y]), [[1, 10, 400, 5, 5], [2, 20, 350, 2, 2]]);
	assert.equal(top[1].alliance, "X");
	const layers = ctx.WWAnalysis.mapLayers(snap);
	assert.equal(layers.topRank.get(30), 3);
});

test("own-village parser reads sidebar villages with unicode minus and bidi marks", () => {
	const html = `<div class="playerName">me</div><div id="sidebarBoxVillageList">
		<div class="listEntry village active" data-did="38736"><span class="name">v1</span>
			<span class="coordinateX">(\u202d\u2212\u202d14\u202c\u202c</span><span class="coordinatePipe">|</span><span class="coordinateY">\u202d\u2212\u202d79\u202c\u202c)</span></div>
		<div class="listEntry village" data-did="40001"><span class="name">v2</span>
			<span class="coordinateX">(\u202d5\u202c</span><span class="coordinateY">\u202d12\u202c)</span></div>
		<div class="listEntry village" data-did="1"><span class="name">broken</span></div></div>`;
	const dom = new JSDOM(html, { runScripts: "outside-only", url: "https://example.org/" });
	dom.window.eval(fs.readFileSync(path.join(root, "own-village.js"), "utf8"));
	const own = JSON.parse(JSON.stringify(dom.window.WWOwn.parseOwnVillages(dom.window.document)));
	assert.deepEqual(own, {
		player: "me",
		villages: [
			{ did: 38736, name: "v1", x: -14, y: -79, active: true },
			{ did: 40001, name: "v2", x: 5, y: 12, active: false },
		],
	});
	assert.equal(dom.window.WWOwn.parseOwnVillages(new JSDOM("<p></p>").window.document), null);
	dom.window.close();
});
