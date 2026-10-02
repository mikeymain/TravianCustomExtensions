const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const src = fs.readFileSync(path.join(__dirname, "../extensions/travAlarm/fetchers.js"), "utf8");
const sidebar = (did) => `<div class="villageList"><div class="listEntry village ${did === "1" ? "active" : ""}" data-did="1"><a href="#">v1</a></div><div class="listEntry village ${did === "2" ? "active" : ""}" data-did="2"><a href="#" id="v2">v2</a></div><div class="listEntry village ${did === "3" ? "active" : ""}" data-did="3"><a href="#">v3</a></div></div>`;
function setup({ pageDid = "1", serverDid = "1" } = {}) {
	const dom = new JSDOM(`<body>${sidebar(pageDid)}</body>`, { url: "https://ts1.x1.europe.travian.com/dorf1.php", runScripts: "outside-only" });
	const w = dom.window;
	const state = { server: serverDid, requests: [], beacons: [] };
	w.fetch = async (url) => {
		const m = String(url).match(/newdid=(\d+)/);
		state.requests.push(String(url));
		if (m) state.server = m[1];
		return { ok: true, text: async () => sidebar(state.server) };
	};
	w.navigator.sendBeacon = (url) => { state.beacons.push(url); const m = url.match(/newdid=(\d+)/); if (m) state.server = m[1]; return true; };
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
