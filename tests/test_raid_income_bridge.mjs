/**
 * Unit tests for the Rank Tracker raid-income bridge.
 * Run with: node tests/test_raid_income_bridge.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const bridgeCode = readFileSync(
	"extensions/TravianRankTracker/raid-income-bridge.js",
	"utf8",
);
// Stubs so the page-load publisher at the bottom of the file runs harmlessly.
globalThis.location = { origin: "https://test.invalid" };
globalThis.localStorage = { setItem() {}, removeItem() {} };
globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } } };
(0, eval)(bridgeCode);

const HOUR = 60 * 60 * 1000;

assert.equal(
	RankTrackerRaidIncome.hourlyAverage([
		{ timestamp: 0, valBounty: 1_000 },
		{ timestamp: 2 * HOUR, valBounty: 1_600 },
	]),
	300,
);

assert.equal(
	RankTrackerRaidIncome.hourlyAverage([
		{ timestamp: 0, valBounty: 8_000 },
		{ timestamp: HOUR, valBounty: 200 }, // daily reset
		{ timestamp: 3 * HOUR, valBounty: 800 },
	]),
	800 / 3, // 200 after the reset + 600 more, over 3h
);

assert.equal(
	RankTrackerRaidIncome.hourlyAverage([{ timestamp: 0, valBounty: 1_000 }]),
	null,
);

// Long quiet history, recent burst: only the trailing 3h counts (popup parity).
assert.equal(
	RankTrackerRaidIncome.hourlyAverage([
		{ timestamp: 0, valBounty: 0 },
		{ timestamp: 20 * HOUR, valBounty: 2_000 },
		{ timestamp: 21 * HOUR, valBounty: 6_000 },
		{ timestamp: 23 * HOUR, valBounty: 14_000 },
	]),
	4_000,
);

// Window start falls between samples: interpolate.
assert.equal(
	RankTrackerRaidIncome.hourlyAverage([
		{ timestamp: 0, valBounty: 0 },
		{ timestamp: 4 * HOUR, valBounty: 4_000 },
		{ timestamp: 5 * HOUR, valBounty: 7_000 },
	]),
	(7_000 - 2_000) / 3,
);

console.log("5 tests: 5 passed");
