/**
 * Unit tests for formatDuration (Travian Rank Tracker playtime).
 * Run with: node tests/test_playtime_format.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// utils.js defines globals and degrades without DOM/chrome — safe to eval here.
globalThis.chrome = { storage: {}, runtime: {} };
const utilsCode = readFileSync(
	"extensions/TravianRankTracker/utils.js",
	"utf8",
);
// Indirect eval runs in global (sloppy) scope so utils.js's bare top-level
// function declarations become global properties (utils.js attaches nothing
// to globalThis itself).
(0, eval)(utilsCode);

let passed = 0;
let failed = 0;
function test(name, fn) {
	try {
		fn();
		passed++;
		console.log(`  ✓ ${name}`);
	} catch (e) {
		failed++;
		console.log(`  ✗ ${name}`);
		console.log(`    ${e.message}`);
	}
}

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

console.log("\nformatDuration:");

test("zero → 0m", () => assert.equal(formatDuration(0), "0m"));
test("sub-minute floors to 0m", () =>
	assert.equal(formatDuration(59 * 1000), "0m"));
test("59 minutes", () => assert.equal(formatDuration(59 * MIN), "59m"));
test("exactly 1 hour → 1h 0m", () =>
	assert.equal(formatDuration(HOUR), "1h 0m"));
test("6h 12m", () =>
	assert.equal(formatDuration(6 * HOUR + 12 * MIN), "6h 12m"));
test("23h 59m", () =>
	assert.equal(formatDuration(23 * HOUR + 59 * MIN), "23h 59m"));
test("exactly 1 day → 1d 0h", () => assert.equal(formatDuration(DAY), "1d 0h"));
test("4d 6h", () =>
	assert.equal(formatDuration(4 * DAY + 6 * HOUR + 30 * MIN), "4d 6h"));
test("negative clamps to 0m", () => assert.equal(formatDuration(-5000), "0m"));

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
