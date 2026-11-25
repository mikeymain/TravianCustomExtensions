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
test("per-slot CP after a threshold is counted from the threshold reached", () => {
	const page = (produced) =>
		`<script>{"culturalPointsOverview":{"usedSlots":2,"cpProducedForNextSlot":${produced},"cpProductionTotal":500}}</script>`;
	// CP crossed 8000 but the third village is not founded yet: usedSlots
	// still counts from 2000, so 743 must be read as 8000 + 743.
	const crossed = data.mergeScan(
		{ totalCp: 7990, lastUpdate: at - 3600000, speed: 1 },
		data.parsePage(page(743), origin, at),
	);
	assert.equal(crossed.totalCp, 8743);
	// Before the crossing the slot base is right and stays as it is.
	const before = data.mergeScan(
		{ totalCp: 7900, lastUpdate: at - 3600000, speed: 1 },
		data.parsePage(page(5950), origin, at),
	);
	assert.equal(before.totalCp, 7950);
	// Without an earlier reading there is nothing to correct against.
	assert.equal(data.mergeScan({}, data.parsePage(page(743), origin, at)).totalCp, 2743);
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
const snapshot = (overrides = {}) => ({
	totalCp: 1000,
	lastUpdate: at,
	actualDailyCp: 240,
	speed: 1,
	villages: [
		{ id: "1", name: "v", cpProduction: 240, townHall: 1, smallCel: true },
	],
	...overrides,
});
test("an unchanged CP reading projects production from its first appearance", () => {
	const hour = 3600000;
	const read = (previous, hours, totalCp) =>
		data.mergeScan(previous, {
			observedAt: at + hours * hour,
			totalCp,
			actualDailyCp: 24,
		});
	let state = read(undefined, 0, 167);
	state = read(state, 5, 167);
	state = read(state, 10, 167);
	assert.equal(state.lastUpdate, at + 10 * hour, "the reading itself is fresh");
	assert.equal(state.cpSince, at);
	const inputs = data.forecastInputs(state, 500, at + 10 * hour);
	assert.equal(inputs.dt, 10 * 3600);
	assert.equal(
		Math.round(data.predictSettlement(inputs).currentCp * 1000) / 1000,
		177,
		"167 + 24 CP/day for 10 h",
	);
	state = read(state, 11, 178);
	assert.equal(state.cpSince, at + 11 * hour);
});
test("rate history keeps each change and one reading before the window", () => {
	const dayMs = 86400000;
	let state;
	for (const [days, daily] of [
		[0, 300],
		[1, 300],
		[2, 330],
		[4, 360],
		[4.5, 390],
		[5, 390],
	])
		state = data.mergeScan(state, {
			observedAt: at + days * dayMs,
			totalCp: 1000 + days * 400,
			actualDailyCp: daily,
		});
	assert.deepEqual(JSON.parse(JSON.stringify(state.rateHistory)), [
		[at + 2 * dayMs, 330],
		[at + 4 * dayMs, 360],
		[at + 4.5 * dayMs, 390],
	]);
	const inputs = data.forecastInputs(state, 99999, at + 5 * dayMs);
	// The window opens at day 2 with 330/day: +60 CP/day over 3 days.
	assert.equal(Math.round(inputs.measuredAccel * 86400 * 86400), 20);
	const entry = data.forecastEntry(state, 99999, at + 5 * dayMs, "scan");
	assert.equal(entry.measuredAccelPerDay, 20);
});
test("forecast samples record absolute ETAs for every scenario", () => {
	const entry = data.forecastEntry(snapshot(), 2000, at, "scan", "2.2");
	assert.equal(entry.cp, 1000);
	assert.equal(entry.daily, 240);
	assert.equal(entry.eta.baseline, at + 100 * 3600000);
	assert.ok(entry.eta.parties < entry.eta.baseline);
	assert.equal(entry.villages[0].th, 1);
	assert.equal(entry.villages[0].sc, true);
	assert.equal(data.forecastEntry({ villages: [] }, 2000, at, "scan"), null);
	const stalled = snapshot({ actualDailyCp: 0, villages: [] });
	assert.equal(data.forecastEntry(stalled, 2000, at, "scan").eta.parties, null);
});
test("forecast log throttles scans but keeps the target crossing", () => {
	const entry = (minutes, cp, reason = "scan") =>
		data.forecastEntry(
			snapshot({ totalCp: cp, lastUpdate: at + minutes * 60000 }),
			2000,
			at + minutes * 60000,
			reason,
		);
	let log = data.appendForecastLog([], entry(0, 1000));
	log = data.appendForecastLog(log, entry(5, 1001));
	assert.equal(log.length, 1);
	log = data.appendForecastLog(log, entry(30, 1005));
	assert.equal(log.length, 2);
	assert.equal(log[1].villages, undefined, "unchanged villages are omitted");
	log = data.appendForecastLog(log, entry(35, 2001));
	assert.equal(log.length, 3, "first scan at or above the target is logged");
	log = data.appendForecastLog(log, entry(35, 2001));
	assert.equal(log.length, 3, "a repeated observation is not logged");
});
test("rapid settings edits collapse into one sample", () => {
	const edit = (minutes, townHall) =>
		data.forecastEntry(
			snapshot({
				villages: [{ id: "1", cpProduction: 240, townHall, smallCel: true }],
			}),
			2000,
			at + minutes * 60000,
			"settings",
		);
	let log = data.appendForecastLog([], edit(0, 1));
	log = data.appendForecastLog(log, edit(0.5, 2));
	log = data.appendForecastLog(log, edit(1, 3));
	assert.equal(log.length, 1);
	assert.equal(log[0].villages[0].th, 3);
	log = data.appendForecastLog(log, edit(5, 4));
	assert.equal(log.length, 2);
});
test("trimming the forecast log keeps village settings on the oldest entry", () => {
	let log = [];
	for (let i = 0; i < 3005; i++)
		log = data.appendForecastLog(
			log,
			data.forecastEntry(
				snapshot({ totalCp: 1000 + i, lastUpdate: at + i * 1800000 }),
				99999,
				at + i * 1800000,
				"scan",
			),
		);
	assert.equal(log.length, 3000);
	assert.equal(log[0].cp, 1005);
	assert.equal(log[0].villages[0].th, 1);
	assert.equal(log[1].villages, undefined);
});
