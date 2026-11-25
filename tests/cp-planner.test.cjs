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
test("a timer longer than one celebration pays its queued party at its start", () => {
	const predict = (target) =>
		tsp.predictSettlement({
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
			target,
		});
	assert.equal(Math.round(predict(100).seconds), day + 10);
	assert.equal(
		Math.round(predict(200).seconds),
		day * 2 + 10,
		"the next planned party still waits for the whole timer",
	);
});
test("a party chained to a cooldown before the CP reading is not paid twice", () => {
	// Measured 10 min ago, after the cooldown ended 30 min ago: the reward of
	// the party that started then is already in totalCp.
	const result = tsp.predictSettlement({
		totalCp: 1000,
		passiveRate: 0,
		now,
		dt: 600,
		villages: [
			{
				smallCel: true,
				townHall: 1,
				cpProduction: 100,
				cooldownEndsAt: now - 1800000,
			},
		],
		target: 1100,
	});
	assert.equal(Math.round(result.seconds), day - 1800);
});
test("a party chained to a cooldown after the CP reading still pays", () => {
	const result = tsp.predictSettlement({
		totalCp: 1000,
		passiveRate: 0,
		now,
		dt: 1800,
		villages: [
			{
				smallCel: true,
				townHall: 1,
				cpProduction: 100,
				cooldownEndsAt: now - 600000,
			},
		],
		target: 1100,
	});
	assert.equal(result.seconds, 0);
	assert.equal(result.currentCp, 1000, "it is forecast, not current CP");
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

test("main forecast continues the history growth trend, not measured swings", () => {
	const base = { totalCp: 0, passiveRate: 100 / day, target: 110 };
	// 100 CP/day growing 20 CP/day per day: 100 + 20 / 2 = 110 CP after a day.
	for (const measured of [0, 5, 50]) {
		const result = tsp.predictSettlement({
			...base,
			measuredAccel: measured / (day * day),
			passiveAccel: 20 / (day * day),
		});
		assert.ok(Math.abs(result.seconds - day) < 1);
	}
});
test("main forecast falls back to measured growth without a history trend", () => {
	const base = { totalCp: 0, passiveRate: 100 / day, target: 110 };
	for (const passiveAccel of [0, undefined]) {
		const result = tsp.predictSettlement({
			...base,
			measuredAccel: 20 / (day * day),
			passiveAccel,
		});
		assert.ok(Math.abs(result.seconds - day) < 1);
	}
	const flat = tsp.predictSettlement({ ...base, passiveAccel: 0 });
	assert.ok(Math.abs(flat.seconds - 1.1 * day) < 1);
});
test("growth scenario takes the faster of history and measured growth", () => {
	const base = { totalCp: 0, passiveRate: 100 / day, target: 110 };
	const main = tsp.predictSettlement({
		...base,
		measuredAccel: 50 / (day * day),
		passiveAccel: 20 / (day * day),
	});
	const growth = tsp.predictSettlement({
		...base,
		measuredAccel: 50 / (day * day),
		passiveAccel: 20 / (day * day),
		useGrowthTrend: true,
	});
	assert.ok(growth.seconds < main.seconds - 1000);
});
test("measured growth needs half a day of readings within the window", () => {
	const at = now + 4 * day * 1000;
	const perDay2 = (value) => Math.round(value * day * day * 100) / 100;
	assert.equal(tsp.measuredRateSlope([[at - 6 * 3600000, 400]], 430, at), 0);
	assert.equal(
		perDay2(tsp.measuredRateSlope([[at - day * 1000, 400]], 430, at)),
		30,
	);
	// 300/day held from 4 days ago until 12 h ago: the window opens at 300.
	const history = [
		[now, 300],
		[at - 43200000, 400],
	];
	assert.equal(perDay2(tsp.measuredRateSlope(history, 390, at)), 30);
	assert.equal(tsp.measuredRateSlope(history, 200, at), 0);
	assert.equal(tsp.measuredRateSlope([null, [NaN, 1]], 430, at), 0);
});
test("growth is a separate scenario and never fabricates current CP", () => {
	const base = {
		totalCp: 100,
		passiveRate: 100 / day,
		passiveAccel: 100 / (day * day),
		measuredAccel: 200 / (day * day),
		dt: day,
		target: 1000,
	};
	const scenario = tsp.predictSettlement({ ...base, useGrowthTrend: true });
	assert.equal(scenario.currentCp, 200);
	assert.equal(scenario.ratePerDay, 100);
	assert.ok(scenario.seconds < tsp.predictSettlement(base).seconds);
});

module.exports = { root, shared, now };
