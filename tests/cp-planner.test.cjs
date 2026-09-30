const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "../extensions/NextSettlementCalc");
function shared() {
	const context = vm.createContext({ chrome: {}, URL, console });
	vm.runInContext(
		fs.readFileSync(path.join(root, "shared.js"), "utf8"),
		context,
	);
	return context.TSP;
}
const tsp = shared();
const day = 86400;
const now = 1_800_000_000_000;
test("celebration cooldown uses the culture-point speed factor", () => {
	assert.equal(tsp.getCelebrationDuration("small", 1, 2), day);
	assert.equal(tsp.getCelebrationDuration("small", 1, 3), day / 2);
	assert.equal(tsp.getCelebrationDuration("small", 1, 5), day / 2);
	assert.equal(tsp.getCelebrationDuration("small", 1, 10), day / 4);
});
test("large celebrations require town hall 10", () => {
	assert.equal(tsp.getCelebrationDuration("large", 9, 1), 0);
});
test("x3 small celebrations award at most 250 CP", () => {
	const result = tsp.predictSettlement({
		totalCp: 0,
		passiveRate: 0,
		villages: [
			{ smallCel: true, townHall: 1, cpProduction: 2000, timerSeconds: 10 },
		],
		speed: 3,
		target: 251,
	});
	assert.equal(Math.round(result.seconds), 10 + day / 2);
});
test("planning an available celebration awards CP at its start", () => {
	const result = tsp.predictSettlement({
		totalCp: 100,
		passiveRate: 0,
		villages: [
			{ smallCel: true, townHall: 1, cpProduction: 200, timerSeconds: 0 },
		],
		target: 250,
	});
	assert.equal(result.seconds, 0);
	assert.equal(
		result.currentCp,
		100,
		"a planned celebration must not become observed CP",
	);
});
test("elapsed cooldowns do not fabricate rewards in current CP", () => {
	const result = tsp.predictSettlement({
		totalCp: 100,
		passiveRate: 1,
		villages: [
			{ smallCel: true, townHall: 1, cpProduction: 200, timerSeconds: 10 },
		],
		dt: 20,
		target: 500,
	});
	assert.equal(result.currentCp, 120);
});
test("long cooldowns are not shortened modulo celebration duration", () => {
	const result = tsp.predictSettlement({
		totalCp: 0,
		passiveRate: 0,
		villages: [
			{
				smallCel: true,
				townHall: 1,
				cpProduction: 100,
				timerSeconds: day * 2 + 10,
			},
		],
		target: 100,
	});
	assert.equal(Math.round(result.seconds), day * 2 + 10);
});
test("predictions include celebrations beyond 5000 events", () => {
	const result = tsp.predictSettlement({
		totalCp: 0,
		passiveRate: 0,
		villages: [
			{ smallCel: true, townHall: 1, cpProduction: 1, timerSeconds: 1 },
		],
		target: 6000,
	});
	assert.equal(Math.round(result.seconds), 1 + 5999 * day);
});
test("numeric values can be parsed without throwing", () =>
	assert.equal(tsp.parseGameNumber(159), 159));
test("unsupported speed and malformed inputs do not produce NaN", () => {
	const result = tsp.predictSettlement({
		totalCp: 100,
		passiveRate: NaN,
		passiveAccel: Infinity,
		villages: [null, { smallCel: true, cpProduction: NaN }],
		speed: 0,
		dt: -1,
		target: 200,
	});
	assert.equal(result.currentCp, 100);
	assert.equal(result.seconds, Infinity);
});
test("an absolute cooldown is independent of the CP snapshot age", () => {
	const result = tsp.predictSettlement({
		totalCp: 100,
		passiveRate: 0,
		now,
		dt: day,
		villages: [
			{
				smallCel: true,
				townHall: 1,
				cpProduction: 100,
				cooldownEndsAt: now + 10000,
			},
		],
		target: 200,
	});
	assert.equal(Math.round(result.seconds), 10);
});
test("passive prediction remains accurate without celebrations", () => {
	const result = tsp.predictSettlement({
		totalCp: 100,
		passiveRate: 100 / day,
		dt: day,
		target: 400,
	});
	assert.equal(result.currentCp, 200);
	assert.ok(Math.abs(result.seconds - day * 2) < 0.001);
});

test("main forecast does not assume that historical building growth continues", () => {
	const result = tsp.predictSettlement({
		totalCp: 991,
		passiveRate: 159 / day,
		passiveAccel: 35 / (day * day),
		target: 2000,
	});
	assert.ok(Math.abs(result.seconds - ((2000 - 991) / 159) * day) < 0.001);
});
test("growth is a separate scenario and never fabricates current CP", () => {
	const base = {
		totalCp: 100,
		passiveRate: 100 / day,
		passiveAccel: 100 / (day * day),
		dt: day,
		target: 1000,
	};
	const scenario = tsp.predictSettlement({ ...base, useGrowthTrend: true });
	assert.equal(scenario.currentCp, 200);
	assert.equal(scenario.ratePerDay, 100);
	assert.ok(scenario.seconds < tsp.predictSettlement(base).seconds);
});

module.exports = { root, shared, now };
