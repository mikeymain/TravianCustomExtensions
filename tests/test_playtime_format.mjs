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
const _queue = [];
function test(name, fn) {
	_queue.push({ name, fn });
}
// Queue a section header so it prints in order with the tests below it
// (test bodies run later, inside runAll).
function section(name) {
	_queue.push({ section: name });
}

async function runAll() {
	for (const item of _queue) {
		if (item.section) {
			console.log(`\n${item.section}:`);
			continue;
		}
		const { name, fn } = item;
		try {
			await fn();
			passed++;
			console.log(`  ✓ ${name}`);
		} catch (e) {
			failed++;
			console.log(`  ✗ ${name}`);
			console.log(`    ${e.message}`);
		}
	}
	console.log(
		`\n${passed + failed} tests: ${passed} passed, ${failed} failed\n`,
	);
	process.exit(failed > 0 ? 1 : 0);
}

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

section("formatDuration");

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

// --- saveToHistory firstSeen anchor ------------------------------------

function makeApi(initial = {}) {
	const store = { ...initial };
	const norm = (keys) => (Array.isArray(keys) ? keys : [keys]);
	return {
		__store: store,
		storage: {
			local: {
				async get(keys) {
					const out = {};
					for (const k of norm(keys)) if (k in store) out[k] = store[k];
					return out;
				},
				async set(obj) {
					Object.assign(store, obj);
				},
			},
		},
	};
}

const KEY = "history_https://ts1.travian.com";
const FS = "firstSeen_https://ts1.travian.com";

section("saveToHistory firstSeen anchor");

test("new server: anchor = first snapshot timestamp", async () => {
	const api = makeApi();
	await saveToHistory({ timestamp: 1000 }, api, KEY);
	assert.equal(api.__store[FS], 1000);
});

test("existing history: anchor backfills from oldest entry", async () => {
	const api = makeApi({
		[KEY]: [{ timestamp: 500 }, { timestamp: 99999 }],
	});
	await saveToHistory({ timestamp: 5_000_000 }, api, KEY);
	assert.equal(api.__store[FS], 500);
});

test("anchor is set once and never advanced", async () => {
	const api = makeApi({ [FS]: 1000, [KEY]: [{ timestamp: 1000 }] });
	await saveToHistory({ timestamp: 9_000_000 }, api, KEY);
	assert.equal(api.__store[FS], 1000);
});

runAll();
