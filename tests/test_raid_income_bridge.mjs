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
	300,
);

assert.equal(
	RankTrackerRaidIncome.hourlyAverage([{ timestamp: 0, valBounty: 1_000 }]),
	null,
);

console.log("3 tests: 3 passed");
