const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "../extensions/WorldWatch");

function load() {
	const ctx = vm.createContext({ globalThis: {} });
	vm.runInContext(fs.readFileSync(path.join(root, "lib/top10.js"), "utf8"), ctx);
	return ctx.globalThis.WWTop10;
}

const row = (rank, uid, name, value, tribe = "tribe2_medium") =>
	({ rank: `${rank}.`, tribe, href: `/profile/${uid}`, name, value: `‭${value}‬` });

function page(robbers) {
	return [
		{ id: "top10_offs", rows: [{ rank: "", href: "", value: "" }, { rank: "5218", href: "/profile/783", name: "me", value: "0" }] },
		{ id: "top10_offs", rows: [row(1, 5124, "iggi", 354), row(2, 4362, "testeur", 330)] },
		{ id: "top10_defs", rows: [] },
		{ id: "top10_raiders", rows: robbers },
	];
}

test("normalize maps tables by order and skips own and separator rows", () => {
	const T = load();
	const lists = T.normalize(page([row(1, 99, "farmer", "12,345", "tribe1_medium")]));
	assert.equal(lists.pvp.length, 0);
	assert.equal(lists.pve.length, 2);
	assert.deepEqual({ ...lists.pve[0] }, { rank: 1, uid: 5124, name: "iggi", tribe: 2, value: 354 });
	assert.equal(lists.robbers[0].value, 12345);
	assert.equal(lists.robbers[0].tribe, 1);
});

test("normalize rejects pages without usable rows", () => {
	const T = load();
	assert.equal(T.normalize([]), null);
	assert.equal(T.normalize("bad"), null);
	assert.equal(T.normalize([{ id: "top10_raiders", rows: [{ rank: "1.", href: "/profile/x", value: "?" }] }]), null);
});

test("parseCount rejects partial or unknown values", () => {
	const T = load();
	assert.equal(T.parseCount("1.234.567"), 1234567);
	assert.equal(T.parseCount("12?"), null);
	assert.equal(T.parseCount(""), null);
});

test("addCapture skips identical captures and does not mutate history", () => {
	const T = load();
	const lists = T.normalize(page([row(1, 99, "farmer", 100)]));
	const h1 = T.addCapture([], 1000, lists);
	const h2 = T.addCapture(h1, 2000, JSON.parse(JSON.stringify(lists)));
	assert.equal(h2, h1);
	const h3 = T.addCapture(h1, 3000, T.normalize(page([row(1, 99, "farmer", 200)])));
	assert.equal(h1.length, 1);
	assert.equal(h3.length, 2);
});

test("players keeps the weekly peak and sums weeks", () => {
	const T = load();
	const mon = new Date(2026, 10, 23, 12).getTime(); // Monday
	const nextMon = mon + 7 * 86_400_000;
	let h = [];
	h = T.addCapture(h, mon, T.normalize(page([row(1, 99, "farmer", 100), row(2, 7, "other", 50)])));
	h = T.addCapture(h, mon + 86_400_000, T.normalize(page([row(1, 99, "farmer", 300)])));
	h = T.addCapture(h, nextMon, T.normalize(page([row(2, 99, "farmer", 40), row(1, 7, "other", 90)])));
	const { players, weeks } = T.players(h, "robbers");
	assert.equal(weeks.length, 2);
	const farmer = players.find((p) => p.uid === 99);
	assert.equal(farmer.total, 340);
	assert.equal(farmer.bestRank, 1);
	assert.equal(farmer.appearances, 3);
	assert.equal(players[0].uid, 99);
	assert.equal(players.find((p) => p.uid === 7).total, 140);
});

test("dashboard Top 10 tab lists tracked players with their villages from map.sql", async () => {
	const { JSDOM } = require("jsdom");
	const dom = new JSDOM(fs.readFileSync(path.join(root, "dashboard.html"), "utf8"), { runScripts: "outside-only" });
	const w = dom.window, host = "sample.travian.com", tick = () => new Promise(setImmediate);
	try {
		for (const file of ["lib/mapsql.js", "lib/analysis.js", "lib/top10.js", "top10-view.js"])
			w.eval(fs.readFileSync(path.join(root, file), "utf8"));
		const T = w.WWTop10;
		const history = T.addCapture([], Date.now(), T.normalize(page([row(1, 99, "farmer", 500), row(2, 7, "other", 80)])));
		const sql = (x, y, vid, uid, name, pop) =>
			`INSERT INTO \`x_world\` VALUES (${vid},${x},${y},1,${vid},'v',${uid},'${name}',0,'',${pop},NULL,TRUE,NULL,NULL,NULL);`;
		const snap = w.WWMapSql.parseMapSql([sql(10, -5, 1, 99, "farmer", 400), sql(12, -6, 2, 99, "farmer", 120), sql(-50, 50, 3, 7, "other", 90)].join("\n"));
		const data = { wwTop10Hosts: [host], [`wwTop10:${host}`]: history };
		w.chrome = { storage: { local: { get: async (keys) => Object.fromEntries([keys].flat().filter((k) => k in data).map((k) => [k, data[k]])) },
			onChanged: { addListener() {} } } };
		w.WWDb = { list: async () => [{ id: 1, t: Date.now(), maxUid: 99 }], getData: async () => snap };
		w.eval(fs.readFileSync(path.join(root, "dashboard.js"), "utf8"));
		await tick(); await tick();
		w.document.querySelector('[data-view="top10"]').click();
		await tick(); await tick();
		const el = (id) => w.document.getElementById(id);
		assert.equal(el("top10-section").hidden, false);
		const rows = [...el("table").tBodies[0].rows];
		assert.equal(rows.length, 2);
		assert.equal(rows[0].cells[0].textContent, "farmer");
		assert.equal(rows[0].querySelector("a").href, `https://${host}/profile/99`);
		assert.match(rows[0].textContent, /10\|-5 12\|-6/);
		assert.match(el("summary").textContent, /1 captures · 1 weeks · 2 players/);
		el("top10-list").value = "pve";
		el("top10-list").dispatchEvent(new w.Event("change"));
		await tick(); await tick();
		assert.equal(el("table").tBodies[0].rows[0].cells[0].textContent, "iggi");
	} finally { dom.window.close(); }
});

test("gains compares the last two captures and resets weekly", () => {
	const T = load();
	const cap = (t, robbers) => ({ t, lists: { robbers } });
	const r = (uid, value) => ({ rank: 1, uid, name: `p${uid}`, tribe: 1, value });
	const mon = new Date(2026, 10, 30, 12).getTime();
	assert.equal(T.gains([cap(mon, [r(1, 10)])], "robbers").size, 0);
	const same = T.gains([cap(mon, [r(1, 100), r(2, 50)]), cap(mon + 3_600_000, [r(1, 160), r(3, 40)])], "robbers");
	assert.equal(same.get(1), 60);
	assert.equal(same.has(3), false);
	const reset = T.gains([cap(mon - 86_400_000, [r(1, 900)]), cap(mon + 3_600_000, [r(1, 30)])], "robbers");
	assert.equal(reset.get(1), 30);
	assert.equal(T.gains([], "robbers").size, 0);
});

test("latest returns the newest capture that has the list", () => {
	const T = load();
	const history = [
		{ t: 1, lists: { robbers: [{ rank: 1, uid: 5, name: "a", value: 10 }], pve: [] } },
		{ t: 2, lists: { robbers: [], pve: [{ rank: 1, uid: 7, name: "b", value: 3 }] } },
	];
	assert.equal(T.latest(history, "robbers").t, 1);
	assert.equal(T.latest(history, "pve").t, 2);
	assert.equal(T.latest(history, "defenders"), null);
	assert.equal(T.latest(null, "pve"), null);
});

test("placeOnMap puts each player on their largest village and skips missing players", () => {
	const T = load();
	const snap = { uid: [5, 5, 9], x: [1, 2, 3], y: [4, 5, 6], pop: [100, 300, 50] };
	const placed = T.placeOnMap([{ rank: 1, uid: 5, name: "a", value: 10 }, { rank: 2, uid: 8, name: "gone", value: 4 }], snap);
	assert.equal(placed.length, 1);
	assert.deepEqual({ ...placed[0] }, { rank: 1, uid: 5, name: "a", value: 10, x: 2, y: 5 });
	assert.equal(T.placeOnMap([{ rank: 1, uid: 5 }], null).length, 0);
});
