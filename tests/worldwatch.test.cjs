const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "../extensions/WorldWatch");
const HOUR = 3_600_000;

test("popup prefills the active Travian world without adding it", async () => {
	for (const [url, expected] of [
		["https://ts30.x3.europe.travian.com/karte.php?x=5&y=1", "ts30.x3.europe.travian.com"],
		["https://ts4.x1.arabics.travian.com/dorf1.php", "ts4.x1.arabics.travian.com"],
		["https://example.com/", ""],
		[undefined, ""],
	]) {
		const dom = new JSDOM(fs.readFileSync(path.join(root, "popup.html"), "utf8"), { runScripts: "outside-only" });
		try {
			dom.window.chrome = {
				tabs: { query: async (query) => {
					assert.deepEqual({ ...query }, { active: true, currentWindow: true });
					return [{ url }];
				} },
				storage: { local: { get: async () => ({}) }, onChanged: { addListener() {} } },
			};
			for (const file of ["lib/core.js", "popup.js"]) {
				dom.window.eval(fs.readFileSync(path.join(root, file), "utf8"));
			}
			await new Promise(setImmediate);
			assert.equal(dom.window.document.getElementById("host-input").value, expected);
			assert.equal(dom.window.document.getElementById("hosts").children.length, 0);
		} finally {
			dom.window.close();
		}
	}
});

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

test("cropper scores use three oases in the centered 7 × 7 square and preserve partial coverage", () => {
	const { WWCroppers } = load(["lib/core.js", "lib/croppers.js"]);
	const tile = (x, y, title, text) => ({ position: { x, y }, title, text });
	const parsed = WWCroppers.mapTiles({ tiles: [
		tile(-200, 1, "{k.bt}", "{a:r4} {a.r4} 50%"),
		tile(199, 1, "{k.fo}", "{a:r2} {a.r2} 25%<br />{a:r4} {a.r4} ‭25%‬"),
		tile(200, 1, "{k.fo}", "{a:r4} {a.r4} 25%"),
		tile(200, -1, "{k.fo}", "{a:r4} {a.r4} 25%"),
		tile(199, 0, "{k.fo}", "{a:r2} {a.r2} 25%"),
		tile(199, -1, "{k.fo}", "{a:r4} missing"),
		tile(-198, 3, "{k.fo}", "{a:r4} {a.r4} 50%"),
		tile(-197, 3, "{k.fo}", "{a:r4} {a.r4} 50%"),
	] });
	const observations = Object.fromEntries(parsed.map(({ x, y, crop, occupied, bonuses }) =>
		[`${x}|${y}`, { crop: Object.keys(bonuses).length ? crop : null, occupied }]));
	const score = WWCroppers.oasisScore({ x: 200, y: 0 }, observations);
	assert.equal(score.seen, 6);
	assert.equal(score.total, 48);
	assert.equal(score.potential, 125);
	assert.equal(score.free, 100);
	assert.equal(score.best.length, 3);
	assert.equal(score.best[0].x, -198);
	assert.equal(score.best[1].occupied, true);
});

test("owned villages need an explicit cropper layout and mixed oases retain both resources", () => {
	const { WWCroppers } = load(["lib/croppers.js"]);
	const text = [1, 1, 1, 15].map((n, i) => "{a:r" + (i+1) + "} {a.r" + (i+1) + "} " + n).join("<br>");
	const result = WWCroppers.mapTiles({ tiles: [
		{ position: { x: 1, y: 0 }, title: "Village", uid: 1, text },
		{ position: { x: 2, y: 0 }, title: "Village", uid: 2, text: text.replace("15", "15%") },
		{ position: { x: 3, y: 0 }, title: "{k.fo}", text: "{a:r2} {a.r2} 25%<br>{a:r4} {a.r4} 25%" },
	] });
	assert.equal(result[0].claimed && result[0].cropper, true);
	assert.equal(result[1].cropper, false);
	assert.deepEqual({ ...result[2].bonuses }, { 2: 25, 4: 25 });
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

test("page fetch and XHR forward only successful map responses without consuming the originals", async () => {
	const body = JSON.stringify({ tiles: [{ position: { x: -14, y: 76 }, title: "{k.vt} {k.f6}" }] });
	const sql = row(-14, 76, 1, 1, 19, "Scout", 0, "", 20);
	for (const europeOne of [false, true]) {
		const ctx = load(["lib/core.js", "lib/croppers.js"]);
		const origin = `https://${europeOne ? "ts1.x1" : "ts30.x3"}.europe.travian.com`;
		const mapUrl = `${origin}/api/v1/map/position`, dumpUrl = `${origin}/map.sql`;
		let receive, cloneCount = 0;
		const sent = [];
		ctx.location = new URL(`${origin}/map`);
		ctx.window = {
			fetch: () => Promise.resolve(response),
			addEventListener: (_type, fn) => { receive = fn; },
			postMessage(data, target) {
				assert.equal(target, origin);
				receive({ data, source: ctx.window, origin });
			},
		};
		ctx.XMLHttpRequest = class extends EventTarget {
			send() { this.dispatchEvent(new Event("loadend")); }
		};
		ctx.chrome = { runtime: { sendMessage: async (msg) => sent.push(msg) } };
		const response = { url: dumpUrl, status: 200, clone: () => { cloneCount++; return { text: async () => sql }; } };
		for (const file of ["map-capture.js", "map-interceptor.js"]) vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), ctx);
		assert.equal(await ctx.window.fetch(), response);
		await new Promise(setImmediate);
		assert.equal(cloneCount, 1);
		for (const [responseURL, status] of [[`${origin}/map.sql.bak`, 200], ["https://other.travian.com/map.sql", 200], [dumpUrl, 403], [mapUrl, 200]]) {
			Object.assign(new ctx.XMLHttpRequest(), { responseURL, status, responseType: "json", response: JSON.parse(body) }).send();
		}
		assert.deepEqual(JSON.parse(JSON.stringify(sent)), [
			{ type: "ww-map-sql", url: dumpUrl, body: sql },
			...(europeOne ? [] : [{ type: "ww-tile-batch", url: mapUrl, tiles: [{ x: -14, y: 76, cropper: true, crop: 0 }] }]),
		]);
	}
});

test("worker keeps a confirmed 15c when another row in the same batch is invalid", async () => {
	const ctx = load(["lib/core.js", "lib/croppers.js", "lib/map-scan.js"]);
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
		{ x: 30, y: 53, cropper: false, crop: 0, bonuses: { 2: 50 }, occupied: false },
	] };
	const sender = { url: `https://${host}/map`, frameId: 0 };
	assert.equal(receive(batch, { ...sender, frameId: 1 }, () => assert.fail("accepted child frame")), false);
	await new Promise((resolve) => assert.equal(receive(batch, sender, resolve), true));
	assert.deepEqual(Object.keys(saved.wwCroppers[host]), ["29|53"]);
	const oasis = saved["wwOasis:" + host]["30|53"];
	assert.equal(oasis.bonuses[2], 50);
	assert.ok(oasis.seenAt > 0);
	batch.tiles = [{ x: 30, y: 53, crop: 0, bonuses: {}, occupied: true }];
	await new Promise((resolve) => receive(batch, sender, resolve));
	assert.equal(saved["wwOasis:" + host]["30|53"].occupied, true);
	assert.equal(saved["wwOasis:" + host]["30|53"].bonuses[2], 50);
});

test("worker stores intercepted public dumps using the same snapshot parser and deduplication", async () => {
	const ctx = load(["lib/mapsql.js", "lib/core.js", "lib/croppers.js", "lib/map-scan.js"]);
	const host = "ts30.x3.europe.travian.com";
	const saved = { wwHosts: [host] }, metas = [];
	const ignore = { addListener() {} };
	let receive;
	ctx.WWDb = { list: async () => [...metas], add: async (meta, snap) => { metas.push(meta); assert.equal(snap.x[0], -14); } };
	ctx.chrome = {
		alarms: { onAlarm: ignore },
		runtime: { onInstalled: ignore, onStartup: ignore, onMessage: { addListener: (fn) => { receive = fn; } } },
		storage: { local: { get: async () => ({ ...saved }), set: async (data) => Object.assign(saved, data) } },
	};
	vm.runInContext(fs.readFileSync(path.join(root, "background.js"), "utf8"), ctx);
	const msg = { type: "ww-map-sql", url: `https://${host}/map.sql`, body: row(-14, 76, 1, 1, 19, "Scout", 0, "", 20) };
	const sender = { url: `https://${host}/map`, frameId: 0 };
	assert.equal(receive(msg, { ...sender, url: "https://other.travian.com/map" }, () => assert.fail("accepted a foreign dump")), false);
	for (let i = 0; i < 2; i++) await new Promise((resolve) => assert.equal(receive(msg, sender, resolve), true));
	assert.equal(metas.length, 1);
	assert.equal(saved.wwStatus[host].snapshots, 1);
});

test("grid scanner wraps, advances only after matching saved terrain, and can stop or time out", async () => {
	const ctx = load(["lib/core.js", "lib/map-scan.js"]);
	const host = "https://test.travian.com";
	let url = `${host}/map`, onUpdated, onRemoved;
	const timers = new Map();
	ctx.setTimeout = (fn, ms) => { const timer = Symbol(); timers.set(timer, { fn, ms }); return timer; };
	ctx.clearTimeout = (timer) => timers.delete(timer);
	const advance = async (ms) => {
		const [timer, { fn }] = [...timers].find(([, task]) => task.ms === ms);
		timers.delete(timer);
		fn();
		await new Promise(setImmediate);
	};
	const visited = [];
	const scan = ctx.WWMapScan.create({
		get: async () => ({ url }),
		update: async (id, next) => { url = next.url; visited.push(url); onUpdated(id, { url }); },
		reload: async () => visited.push(url),
		onUpdated: { addListener: (fn) => { onUpdated = fn; } },
		onRemoved: { addListener: (fn) => { onRemoved = fn; } },
	});
	await assert.rejects(scan.start(4, "201|0", 5), /centre/);
	assert.equal((await scan.start(4, "200|200", 5)).total, 9);
	await assert.rejects(scan.start(5, "0|0", 5), /already running/);
	assert.equal(url, `${host}/map?x=195&y=-196`);
	scan.observe(4, `${host}/map?x=200&y=-196`, [{ x: 195, y: -196 }]);
	scan.observe(4, url, [{ x: 195, y: 200 }]);
	assert.equal(scan.status(4).saved, 0);
	for (let i = 0; i < 9; i++) {
		const [x, y] = [...new URL(url).searchParams.values()].map(Number);
		scan.observe(4, url, [{ x, y }]);
		scan.observe(4, url, [{ x, y }]);
		assert.equal(scan.status(4).saved, i + 1);
		if (i < 8) await advance(2000);
	}
	assert.equal(scan.status(4).state, "complete");
	assert.equal(new Set(visited).size, 9);
	assert.equal(timers.size, 0);
	await scan.start(4, "0|0", 10);
	await new Promise(setImmediate);
	assert.equal(scan.status(4).total, 25);
	scan.observe(4, url, [{ x: -10, y: 10 }]);
	assert.equal(scan.stop(4).saved, 1);
	assert.equal(timers.size, 0);
	await scan.start(4, "0|0", 15);
	await new Promise(setImmediate);
	assert.equal(scan.status(4).total, 49);
	await advance(15000);
	assert.match(scan.status(4).error, /No saved map tiles/);
	await scan.start(4, "0|0", 5);
	onUpdated(4, { url: `${host}/dorf1.php` });
	assert.equal(scan.status(4).state, "stopped");
	onRemoved(4);
	assert.equal(scan.status(4), null);
	assert.equal(timers.size, 0);
});

test("heat layers distinguish spawn areas, wrap settlement reach and exclude claimed and grey sites", () => {
	const ctx = load(["lib/mapsql.js", "lib/analysis.js", "lib/heatmap.js"]);
	const snap = snapOf(ctx, [row(-200, 4, 1, 1, 19, "Scout", 7, "Test", 20)]);
	const observations = { "200|3": 1000, "199|3": 1000, "-200|4": 1000, "0|0": 1000, "199|4": 0,
		"-198|3": { crop: 50, occupied: false }, "198|3": { crop: 50, occupied: true },
		"200|5": { crop: 0, occupied: false, bonuses: { 2: 50 } } };
	const croppers = { "200|3": { seenAt: 900 }, "-200|4": { seenAt: 500 }, "0|0": { seenAt: 900 } };
	const { cells, records } = ctx.WWHeat.survey(observations, croppers, snap, { target: { x: -200, y: 3 }, greyRadius: 10 });
	const site = records.find((r) => r.point === "200|3");
	assert.deepEqual({ ...site.parts }, { Terrain: 35, Oases: 15, Target: 19, Competition: 10 });
	assert.equal(site.settle, 79);
	assert.equal(site.distance, 1);
	assert.equal(site.coverage, "6/48");
	assert.match(site.oases, /-198\|3 Crop \+50%/);
	assert.match(site.neighbours, /1 players, 1 alliances/);
	assert.equal(cells.get(site.cell).croppers, 1);
	assert.equal(cells.get(site.cell).best.point, site.point);
	assert.equal(cells.get(site.cell).parts["Spawn ring"], 0); // No NE spawns.
	assert.equal(records.find((r) => r.point === "-200|4").settle, undefined);
	assert.equal(records.find((r) => r.point === "0|0").settle, undefined);
	assert.equal(records.some((r) => r.point === "199|4"), false); // Legacy coverage cannot identify terrain.
	const sparse = ctx.WWHeat.survey({}, croppers, null);
	assert.equal(sparse.records[0].settle, 35);
	assert.equal(sparse.records[0].status, "Unverified");
	assert.equal(sparse.records[0].coverage, "1/48");
});

test("heat dashboard drills down to a coordinate, switches layers and exports the filtered records", async () => {
	const dom = new JSDOM(fs.readFileSync(path.join(root, "dashboard.html"), "utf8"), { runScripts: "outside-only" });
	const w = dom.window, host = "sample.travian.com", tick = () => new Promise(setImmediate);
	const data = { wwHosts: [host], wwCroppers: { [host]: { "20|20": { seenAt: 1000 } } },
		["wwOasis:" + host]: { "20|20": 1000, "22|22": { crop: 25, occupied: false }, "-12|-10": 1000 } };
	try {
		w.chrome = { storage: { local: { get: async () => data }, onChanged: { addListener() {} } } };
		w.WWDb = { list: async () => [] };
		for (const file of ["lib/analysis.js", "lib/heatmap.js", "heat-view.js", "lib/top10.js", "top10-view.js", "dashboard.js"])
			w.eval(fs.readFileSync(path.join(root, file), "utf8"));
		await tick();
		const el = (id) => w.document.getElementById(id);
		const change = async (id, value) => {
			el(id).value = value;
			el(id).dispatchEvent(new w.Event("change"));
			await tick();
		};
		w.document.querySelector('[data-view="heat"]').click();
		await tick();
		assert.equal(el("heat-grid").children.length, 2);
		await change("heat-layer", "settle");
		await change("heat-quad", "NE");
		assert.match(el("heat-detail").textContent, /22\|22 Crop \+25%/);
		el("heat-grid").firstChild.click();
		await tick();
		await change("heat-type", "Oasis");
		assert.equal(el("table").tBodies[0].rows.length, 1);
		assert.equal(el("table").querySelector("a").href, "https://" + host + "/map?x=22&y=22");
		let csv;
		w.Blob = Blob;
		w.URL.createObjectURL = (blob) => { csv = blob.text(); return "blob:test"; };
		w.HTMLAnchorElement.prototype.click = () => {};
		el("csv").click();
		assert.match(await csv, /\r\n22,22,22\|22,NE,Oasis/);
		assert.doesNotMatch(await csv, /20\|20,NE,15c/);
		await change("heat-min", "100");
		assert.equal(el("heat-grid").children.length, 0);
	} finally { dom.window.close(); }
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

test("pollHost reports HTTP, invalid dump, and network errors without storing", async () => {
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

test("an empty map download preserves history and the next populated download can be saved", async () => {
	const { WWCore: C } = load();
	const store = memoryStore();
	const host = "ts8.x1.europe.travian.com";
	let body = row(1, 1, 1, 1, 10, "a", 0, "", 5);
	let now = 0;
	const deps = { store, cap: 30, now: () => ++now, fetch: async () => ({ ok: true, text: async () => body }) };
	await C.pollHost(host, deps);
	body = "";
	const empty = await C.pollHost(host, deps);
	assert.equal(empty.error, "No map data yet");
	assert.equal(empty.changed, false);
	assert.equal(store.metas.length, 1);
	body = row(1, 1, 1, 1, 10, "a", 0, "", 6);
	const recovered = await C.pollHost(host, deps);
	assert.equal(recovered.error, null);
	assert.equal(recovered.snapshots, 2);
});

test("popup rejects invalid hosts and adds valid ones", async () => {
	const html = fs.readFileSync(path.join(root, "popup.html"), "utf8").replace(/<script[^>]*><\/script>/g, "");
	const dom = new JSDOM(html, { runScripts: "outside-only" });
	const host = "ts4.x1.arabics.travian.com";
	const data = { wwStatus: { [host]: { error: "No map data yet" } } };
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
		tabs: { create() {}, query: async () => [] },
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
	assert.equal(doc.querySelector("#hosts td:nth-child(4)").textContent, "No map data yet");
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

test("the zoomed-out canvas repeats villages and hover coordinates across both seams", () => {
	const ctx = load(["map-view.js"]);
	const arcs = [];
	const canvas = {
		style: {},
		addEventListener(type, listener) { this[type] = listener; },
		getBoundingClientRect: () => ({ left: 0, top: 0 }),
		getContext: () => new Proxy({ arc: (x, y) => arcs.push([x, y]), clearRect: () => { arcs.length = 0; } }, {
			get: (target, key) => target[key] ?? (() => {}),
		}),
	};
	ctx.document = { createElement: (tag) => tag === "canvas" ? canvas : {} };
	const tip = { style: {}, replaceChildren(...lines) { this.text = lines.map((line) => line.textContent); } };
	const map = ctx.WWMap.createMap({
		getBoundingClientRect: () => ({ width: 1500, height: 418 }),
		replaceChildren() {},
	}, tip);
	map.centre(0, 150);
	map.setZoom(99);
	map.setData({
		x: [-160], y: [-180], uid: [1], vid: [1], pop: [25], aid: [0], players: { 1: "Edge village" },
	}, { alliances: [], spawnVids: new Set() });
	assert.deepEqual(arcs, [[202, 129.5], [603, 129.5], [1004, 129.5], [1405, 129.5]]);
	for (const [clientX, clientY] of arcs) {
		canvas.pointermove({ clientX, clientY });
		assert.equal(tip.hidden, false);
		assert.deepEqual(tip.text, ["Edge village", "(-160|-180)", "Population: 25"]);
	}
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
