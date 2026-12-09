// NPC split core: pure math, no DOM.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const file = path.join(__dirname, '..', 'extensions', 'TravianQoL', 'features', 'npc-split', 'core.js');
const { split, mixCost, buildingCost, round5, ratioSplit } = require(file);

const TT = [350, 450, 230, 60];
const sum = (a) => a.reduce((s, v) => s + v, 0);
const near = (actual, expected, tol = 1) => {
	actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= tol, `box ${i}: ${v} vs ${expected[i]}`));
};

test('ratio: pool 3040 buys 2 Theutates Thunder, leftover follows cost ratio', () => {
	const r = split({ pool: 3040, cost: TT });
	assert.equal(r.count, 2);
	assert.equal(sum(r.fill), 3040);
	assert.equal(r.leftover, 860);
	near(r.fill, [976, 1255, 642, 167]);
});

test('ratio: pool 8531 buys 7', () => {
	const r = split({ pool: 8531, cost: TT });
	assert.equal(r.count, 7);
	assert.equal(sum(r.fill), 8531);
	assert.equal(r.leftover, 8531 - 7 * 1090);
});

test('crop mode puts all leftover in fill[3]', () => {
	const r = split({ pool: 3040, cost: TT, mode: 'crop' });
	assert.deepEqual(r.fill, [700, 900, 460, 120 + 860]);
});

test('wood, clay and iron modes target their own box', () => {
	assert.deepEqual(split({ pool: 3040, cost: TT, mode: 'wood' }).fill, [1560, 900, 460, 120]);
	assert.deepEqual(split({ pool: 3040, cost: TT, mode: 'clay' }).fill, [700, 1760, 460, 120]);
	assert.deepEqual(split({ pool: 3040, cost: TT, mode: 'iron' }).fill, [700, 900, 1320, 120]);
});

test('keep mode spreads leftover in current stock ratio', () => {
	const r = split({ pool: 3040, cost: TT, mode: 'keep', current: [860, 0, 0, 2180] });
	assert.equal(r.count, 2);
	assert.equal(sum(r.fill), 3040);
	near(r.fill, [700 + 243, 900, 460, 120 + 617]);
});

test('keep mode falls back to ratio when current is all zero', () => {
	const keep = split({ pool: 3040, cost: TT, mode: 'keep', current: [0, 0, 0, 0] });
	const ratio = split({ pool: 3040, cost: TT });
	assert.deepEqual(keep.fill, ratio.fill);
});

test('capacity clamp: crop overflow moves to other boxes, sum preserved', () => {
	const cap = [5000, 5000, 5000, 500];
	const r = split({ pool: 3040, cost: TT, mode: 'crop', capacity: cap });
	assert.equal(r.fill[3], 500);
	assert.equal(sum(r.fill), 3040);
	r.fill.forEach((v, i) => assert.ok(v <= cap[i]));
});

test('capacity limits count', () => {
	// pool allows 7, but clay box holds 1000 -> floor(1000/450) = 2
	const r = split({ pool: 8531, cost: TT, capacity: [9000, 1000, 9000, 9000] });
	assert.equal(r.count, 2);
	assert.ok(r.fill[1] <= 1000);
	assert.equal(sum(r.fill), 8531);
});

test('sum(capacity) < pool fills exactly to capacity', () => {
	const cap = [600, 700, 800, 400];
	const r = split({ pool: 5000, cost: TT, capacity: cap });
	assert.deepEqual(r.fill, cap);
});

test('mixCost sums count * cost', () => {
	assert.deepEqual(mixCost([{ cost: TT, count: 2 }, { cost: [360, 330, 280, 120], count: 1 }]), [1060, 1230, 740, 240]);
	assert.deepEqual(mixCost([]), [0, 0, 0, 0]);
});

test('buildingCost: level 1 equals base, higher levels scale and round to 5', () => {
	const b = { cost: [70, 40, 60, 20], k: 1.28 };
	assert.deepEqual(buildingCost(b, 1), [70, 40, 60, 20]);
	assert.deepEqual(buildingCost(b, 2), [70, 40, 60, 20].map((c) => round5(c * 1.28)));
	buildingCost(b, 5).forEach((v) => assert.equal(v % 5, 0));
});

test('round5', () => {
	assert.equal(round5(12), 10);
	assert.equal(round5(13), 15);
	assert.equal(round5(0), 0);
});

test('zero cost guard', () => {
	assert.deepEqual(split({ pool: 100, cost: [0, 0, 0, 0] }), { count: 0, fill: [0, 0, 0, 0], leftover: 100 });
	assert.deepEqual(split({ pool: 100, cost: [0, 0, 0, 0], current: [1, 2, 3, 94] }), { count: 0, fill: [1, 2, 3, 94], leftover: 100 });
});

test('invalid input guard', () => {
	assert.equal(split({ pool: NaN, cost: TT }).count, 0);
	assert.equal(split({ pool: 100, cost: [1, 2] }).count, 0);
	assert.equal(split({ pool: 100, cost: [-5, 2, 3, 4] }).count, 0);
	assert.equal(split({ pool: 100, cost: null }).count, 0);
});

test('pool smaller than one target: fill follows mode over whole pool', () => {
	const r = split({ pool: 500, cost: TT });
	assert.equal(r.count, 0);
	assert.equal(sum(r.fill), 500);
	near(r.fill, [160, 206, 105, 27]);
});

test('every fill is a non-negative integer with exact sum, across many inputs', () => {
	const modes = ['ratio', 'keep', 'wood', 'clay', 'iron', 'crop'];
	for (let pool = 0; pool < 6000; pool += 137) {
		for (const mode of modes) {
			const r = split({ pool, cost: TT, mode, current: [100, 700, 50, 900] });
			assert.equal(sum(r.fill), pool);
			r.fill.forEach((v) => {
				assert.ok(Number.isInteger(v) && v >= 0, `${pool} ${mode} ${v}`);
			});
		}
	}
});

test('works as a plain script (root export)', () => {
	const src = fs.readFileSync(file, 'utf8');
	const root = {};
	vm.runInNewContext(src, { globalThis: root, self: root, window: root });
	assert.equal(typeof (root.TravianQoLNpcSplit || {}).split, 'function');
});

test('buildingCost applies the per-resource cap (Wonder of the World)', () => {
	const ww = { cost: [66700, 69050, 72200, 13200], k: 1.0275, cap: 1000000 };
	buildingCost(ww, 100).forEach((v) => assert.ok(v <= 1000000));
	assert.deepEqual(buildingCost(ww, 1), [66700, 69050, 72200, 13200]);
});

test('ratioSplit spreads the whole pool by the ratio, decimals allowed', () => {
	const r = ratioSplit({ pool: 8531, ratio: [3, 2, 1, 0] });
	assert.equal(sum(r), 8531);
	assert.equal(r[3], 0);
	r.forEach((v, i) => assert.ok(Math.abs(v - (8531 * [3, 2, 1, 0][i]) / 6) < 1));
	const d = ratioSplit({ pool: 1000, ratio: [1.5, 1, 0, 0] });
	assert.deepEqual(d, [600, 400, 0, 0]);
});

test('ratioSplit respects capacity and moves overflow to boxes with room', () => {
	const r = ratioSplit({ pool: 10000, ratio: [1, 1, 1, 7], capacity: [9000, 9000, 9000, 4000] });
	assert.equal(r[3], 4000);
	assert.equal(sum(r), 10000);
});

test('ratioSplit returns null for an empty or invalid ratio', () => {
	assert.equal(ratioSplit({ pool: 100, ratio: [0, 0, 0, 0] }), null);
	assert.equal(ratioSplit({ pool: 100, ratio: [1, -1, 0, 0] }), null);
	assert.equal(ratioSplit({ pool: 100, ratio: [1, 2] }), null);
});
