const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const src = fs.readFileSync(path.join(__dirname, "../extensions/travAlarm/fetchers.js"), "utf8");
const sidebar = (did) => `<div class="villageList"><div class="listEntry village ${did === "1" ? "active" : ""}" data-did="1"><a href="#">v1</a></div><div class="listEntry village ${did === "2" ? "active" : ""}" data-did="2"><a href="#" id="v2">v2</a></div><div class="listEntry village ${did === "3" ? "active" : ""}" data-did="3"><a href="#">v3</a></div></div>`;
// `graphql: true` answers the game's GraphQL active-village query; `ssrSidebar:
// false` serves pages without village-list markup (React renders it client-side).
function setup({ pageDid = "1", serverDid = "1", graphql = false, ssrSidebar = true, session = {} } = {}) {
	const dom = new JSDOM(`<body>${sidebar(pageDid)}</body>`, { url: "https://ts1.x1.europe.travian.com/dorf1.php", runScripts: "outside-only" });
	const w = dom.window;
	const state = { server: serverDid, requests: [], beacons: [], channels: [] };
	for (const [k, v] of Object.entries(session)) w.sessionStorage.setItem(k, JSON.stringify(v));
	w.fetch = async (url) => {
		const m = String(url).match(/newdid=(\d+)/);
		state.requests.push(String(url));
		if (String(url).includes("/api/v1/graphql")) {
			if (!graphql) return { ok: false, status: 404, json: async () => ({}) };
			return { ok: true, json: async () => ({ data: { ownPlayer: { village: { id: Number(state.server) } } } }) };
		}
		if (m) state.server = m[1];
		return { ok: true, text: async () => (ssrSidebar ? sidebar(state.server) : "<body></body>") };
	};
	w.navigator.sendBeacon = (url) => { state.beacons.push(url); const m = url.match(/newdid=(\d+)/); if (m) state.server = m[1]; return true; };
	w.BroadcastChannel = class { constructor() { state.channels.push(this); } postMessage() {} };
	w.console.warn = () => {};
	w.eval(src);
	return { w, state };
}
test("restores the server's village, not the stale page's", async () => {
	const { w, state } = setup({ pageDid: "1", serverDid: "2" });
	await w.eval("withVillageLock(() => fetch('/build.php?gid=16&newdid=3'))");
	assert.equal(state.server, "2");
});
test("user switch mid-burst wins at pagehide", async () => {
	const { w, state } = setup();
	let release;
	const burst = w.eval("withVillageLock")(() => new w.Promise((r) => { w.fetch("/x?newdid=3"); release = r; }));
	await new Promise((r) => setTimeout(r, 10));
	w.document.getElementById("v2").click();
	w.dispatchEvent(new w.Event("pagehide"));
	assert.deepEqual(state.beacons, ["/dorf1.php?newdid=2"]);
	release(); await burst;
	assert.equal(state.server, "2");
});
test("ordinary menu links with newdid do not override the village lock restore", async () => {
	const { w, state } = setup();
	let release;
	const burst = w.eval("withVillageLock")(() => new w.Promise((r) => { w.fetch("/x?newdid=3"); release = r; }));
	await new Promise((r) => setTimeout(r, 10));
	const menu = w.document.createElement("a");
	menu.href = "/build.php?gid=16&newdid=2";
	menu.addEventListener("click", (event) => event.preventDefault());
	w.document.body.appendChild(menu);
	menu.click();
	w.dispatchEvent(new w.Event("pagehide"));
	assert.deepEqual(state.beacons, ["/dorf1.php?newdid=1"]);
	release(); await burst;
	assert.equal(state.server, "1");
});
test("no switch → restores original village", async () => {
	const { w, state } = setup();
	await w.eval("withVillageLock(() => fetch('/x?newdid=3'))");
	assert.equal(state.server, "1");
});
test("overlapping bursts serialize", async () => {
	const { w, state } = setup();
	await Promise.all([
		w.eval("withVillageLock(async () => { await fetch('/x?newdid=3'); await new Promise(r => setTimeout(r, 5)); })"),
		w.eval("withVillageLock(async () => { await fetch('/x?newdid=2'); })"),
	]);
	assert.equal(state.server, "1");
});
test("GraphQL gives the server's village when pages carry no sidebar markup", async () => {
	const { w, state } = setup({ pageDid: "1", serverDid: "2", graphql: true, ssrSidebar: false });
	await w.eval("withVillageLock(() => fetch('/build.php?gid=16&newdid=3'))");
	assert.equal(state.server, "2");
});
test("a burst request that lands after a refresh is undone on the new page", async () => {
	const now = Date.now();
	const { state } = setup({
		graphql: true,
		session: { _twVlockPending: { did: "1", ts: now }, _twVlockTargets: { vids: ["3"], ts: now } },
	});
	state.server = "3"; // the interrupted burst's newdid=3 is processed after the reload
	await new Promise((r) => setTimeout(r, 4300));
	assert.equal(state.server, "1");
});
test("a switch announced by another tab just after our restore is reasserted", async () => {
	const { w, state } = setup({ graphql: true });
	await w.eval("withVillageLock(() => fetch('/x?newdid=3'))");
	assert.equal(state.server, "1");
	state.channels[0].onmessage({ data: { did: "2" } }); // user switched to 2 in another tab…
	state.server = "1"; // …but our restore reached the server after their switch
	await new Promise((r) => setTimeout(r, 2200));
	assert.equal(state.server, "2");
});
