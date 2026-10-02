const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "../extensions/NextSettlementCalc");
const context = vm.createContext({ chrome: {}, URL, console });
for (const file of ["shared.js", "data.js"]) {
	if (fs.existsSync(path.join(root, file)))
		vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context);
}
const data = context.TSP;
const origin = "https://ts12.x1.international.travian.com";
const at = 1800000000000;
// Reduced fixture based on the live village overview inspected on 2026-09-25.
const overview = `<table id="culture_points"><tbody><tr class="hl">
  <td class="vil fc"><a href="/dorf1.php?newdid=65756">A &amp; B</a></td>
  <td class="cps">159</td><td class="cel"><span value="17046" class="timer">4:44:06</span></td>
  </tr></tbody></table><script>{"culturalPointsOverview":{"usedSlots":1,"cpProducedForNextSlot":991,"cpProductionTotal":159}}</script>`;
test("live overview parses exact CP, production, village ID and cooldown", () => {
	const scan = data.parsePage(overview, origin, at);
	assert.equal(scan.totalCp, 991);
	assert.equal(scan.actualDailyCp, 159);
	assert.equal(scan.villages[0].id, "65756");
	assert.equal(scan.villages[0].name, "A & B");
	assert.equal(scan.villages[0].cooldownEndsAt, at + 17046000);
});
test("per-slot CP is converted to cumulative CP for target checks", () => {
	const html = (slots) =>
		`<script>{"culturalPointsOverview":{"usedSlots":${slots},"cpProducedForNextSlot":991,"cpProductionTotal":159}}</script>`;
	assert.equal(data.parsePage(html(3), origin, at).totalCp, 8000 + 991);
	assert.equal(
		data.parsePage(html(3), "https://ts1.x3.europe.travian.com", at).totalCp,
		2600 + 991,
	);
	assert.equal(data.parsePage(html(0), origin, at).totalCp, undefined);
	const both = data.parsePage(
		html(3) +
			'<script>{"culturePointsRank":{"rank":{"soFar":{"cpProduction":9500}}}}</script>',
		origin,
		at,
	);
	assert.equal(both.totalCp, 9500);
});
test("missing measurements remain missing while real zero is preserved", () => {
	assert.equal(data.parsePage("<html>Login</html>", origin, at).hasData, false);
	const scan = data.parsePage(
		'<script>{"culturalPointsOverview":{"usedSlots":1,"cpProducedForNextSlot":0,"cpProductionTotal":0}}</script>',
		origin,
		at,
	);
	assert.equal(scan.totalCp, 0);
	assert.equal(scan.actualDailyCp, 0);
	assert.equal(scan.hasData, true);
});
test("irrelevant tables and rounded daily CP are not total CP", () => {
	const scan = data.parsePage(
		'<div class="cpProduction"><span>9k</span></div><table><tr class="hl"><td class="vil">wrong</td><td class="cps">999</td></tr></table>',
		origin,
		at,
	);
	assert.equal(scan.hasData, false);
});
test("statistics parsing tolerates nested fields and JSON key order", () => {
	const html =
		'<script>{"culturePointsRank":{"rank":{"soFar":{"meta":{},"cpProduction":1234},"perDay":{"cpProduction":234}},"progression":{"soFar":[],"perDay":[{"day":1,"culture_points":100},{"day":2,"culture_points":150},{"day":3,"culture_points":200}]}}}</script>';
	const scan = data.parsePage(html, origin, at);
	assert.equal(scan.totalCp, 1234);
	assert.equal(scan.actualDailyCp, 234);
	assert.ok(scan.passiveAccel > 0);
});
test("timer-only scans do not change the CP timestamp or saved plans", () => {
	const before = {
		totalCp: 100,
		lastUpdate: at - 60000,
		villages: [
			{ id: "1", name: "old", townHall: 12, largeCel: true, smallCel: false },
		],
	};
	const next = data.mergeScan(before, {
		observedAt: at,
		timerObservedAt: at,
		villages: [{ id: "1", name: "new", cpProduction: 99, cooldownEndsAt: 0 }],
	});
	assert.equal(next.lastUpdate, before.lastUpdate);
	assert.equal(next.totalCp, 100);
	assert.equal(next.villages[0].largeCel, true);
	assert.equal(next.villages[0].townHall, 12);
	assert.equal(next.villages[0].name, "new");
});
test("stale observations cannot overwrite newer CP or cooldown data", () => {
	const before = {
		totalCp: 1000,
		lastUpdate: at,
		villagesUpdatedAt: at,
		villages: [
			{ id: "1", name: "v", smallCel: true, cooldownEndsAt: at + 10000 },
		],
	};
	const next = data.mergeScan(before, {
		observedAt: at - 1000,
		timerObservedAt: at - 1000,
		totalCp: 999,
		villages: [],
	});
	assert.equal(next.totalCp, 1000);
	assert.equal(next.villages.length, 1);
});
test("village edits preserve CP and cooldown anchors and clamp levels", () => {
	const before = {
		totalCp: 100,
		lastUpdate: at - 60000,
		villages: [
			{
				id: "1",
				name: "v",
				townHall: 10,
				largeCel: true,
				cooldownEndsAt: at + 10000,
			},
		],
	};
	const next = data.updateVillage(before, "1", { townHall: -5 });
	assert.equal(next.lastUpdate, before.lastUpdate);
	assert.equal(next.villages[0].cooldownEndsAt, at + 10000);
	assert.equal(next.villages[0].townHall, 1);
	assert.equal(next.villages[0].largeCel, false);
});
test("server validation rejects lookalike and external origins", () => {
	assert.equal(data.serverOrigin(origin + "/dorf1.php"), origin);
	assert.equal(data.serverOrigin("https://travian.com.evil.test/"), null);
	assert.equal(data.serverOrigin("file:///x"), null);
});
test("a fresh CP-only scan migrates legacy timers before moving the CP clock", () => {
	const before = {
		totalCp: 100,
		lastUpdate: at - 60000,
		villages: [{ name: "v", timerSeconds: 120, smallCel: true }],
	};
	const next = data.mergeScan(before, {
		totalCp: 101,
		observedAt: at,
		timerObservedAt: at,
	});
	assert.equal(next.villages[0].cooldownEndsAt, at + 60000);
	assert.equal(next.lastUpdate, at);
});
test("legacy escaped village names retain their settings on the first new scan", () => {
	const next = data.mergeScan(
		{ villages: [{ name: "A &amp; B", townHall: 12, largeCel: true }] },
		{
			observedAt: at,
			timerObservedAt: at,
			villages: [
				{ id: "123", name: "A & B", cpProduction: 100, cooldownEndsAt: 0 },
			],
		},
	);
	assert.equal(next.villages[0].townHall, 12);
	assert.equal(next.villages[0].largeCel, true);
});
