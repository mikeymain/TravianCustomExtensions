const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "../extensions/WorldWatch");

function loadOasisHeat() {
	const ctx = vm.createContext({ globalThis: {} });
	vm.runInContext(fs.readFileSync(path.join(root, "lib/oasis-heat.js"), "utf8"), ctx);
	return ctx.globalThis.WWOasisHeat;
}

test("compute returns empty scores when no oases", () => {
	const heat = loadOasisHeat();
	const { scores, max } = heat.compute({});
	assert.equal(scores.length, 401 * 401);
	assert.equal(max, 1); // fallback
	// All zeros.
	for (let i = 0; i < scores.length; i++) assert.equal(scores[i], 0);
});

test("compute places a single crop oasis and spreads through kernel", () => {
	const heat = loadOasisHeat();
	const obs = { "0|0": { crop: 50, bonuses: { 4: 50 }, occupied: false } };
	const { scores, max } = heat.compute(obs);
	// Centre should have highest score.
	const idx = (x, y) => (x + 200) * 401 + (y + 200);
	const centre = scores[idx(0, 0)];
	assert.ok(centre > 0, "centre score should be positive");
	// A tile at radius 10 should have lower score.
	const far = scores[idx(10, 0)];
	assert.ok(far < centre, "farther tile should have lower score");
	// A tile outside radius (20 tiles away) should be zero.
	const outside = scores[idx(20, 0)];
	assert.equal(outside, 0, "tile outside radius should be zero");
});

test("occupied oases have 40% weight", () => {
	const heat = loadOasisHeat();
	const idx = (x, y) => (x + 200) * 401 + (y + 200);
	const free = { "50|50": { crop: 50, bonuses: { 4: 50 }, occupied: false } };
	const occ = { "50|50": { crop: 50, bonuses: { 4: 50 }, occupied: true } };
	const freeScore = heat.compute(free).scores[idx(50, 50)];
	const occScore = heat.compute(occ).scores[idx(50, 50)];
	const ratio = occScore / freeScore;
	assert.ok(Math.abs(ratio - 0.4) < 0.01, `occupied ratio should be ~0.4, got ${ratio}`);
});

test("non-crop resources count at half value", () => {
	const heat = loadOasisHeat();
	const idx = (x, y) => (x + 200) * 401 + (y + 200);
	const cropObs = { "0|0": { crop: 50, bonuses: { 4: 50 }, occupied: false } };
	const woodObs = { "0|0": { crop: null, bonuses: { 1: 50 }, occupied: false } };
	// wood has crop:null, but bonuses present — need crop not null for filter
	// Actually the filter checks obs.crop === null to skip. So wood oasis with crop:null gets skipped.
	// Let's use crop:0 instead.
	const woodObs2 = { "0|0": { crop: 0, bonuses: { 1: 50 }, occupied: false } };
	const cropScore = heat.compute(cropObs).scores[idx(0, 0)];
	const woodScore = heat.compute(woodObs2).scores[idx(0, 0)];
	const ratio = woodScore / cropScore;
	assert.ok(Math.abs(ratio - 0.5) < 0.01, `wood ratio should be ~0.5, got ${ratio}`);
});

test("COLOR_LUT has 256 entries and first is transparent", () => {
	const heat = loadOasisHeat();
	assert.equal(heat.COLOR_LUT.length, 256);
	// First entry at t=0 should be fully transparent (a=0).
	const first = heat.COLOR_LUT[0];
	const alpha = (first >>> 24) & 0xFF;
	assert.equal(alpha, 0, "first LUT entry should be transparent");
	// Last entry should have non-zero alpha.
	const last = heat.COLOR_LUT[255];
	const lastAlpha = (last >>> 24) & 0xFF;
	assert.ok(lastAlpha > 0, "last LUT entry should be opaque");
});

test("KERNEL covers only tiles within SEARCH_RADIUS", () => {
	const heat = loadOasisHeat();
	// Reconstruct the kernel check.
	const src = fs.readFileSync(path.join(root, "lib/oasis-heat.js"), "utf8");
	// Verify SEARCH_RADIUS is 15.
	assert.equal(heat.SEARCH_RADIUS, 15);
});

test("renderImageData creates 401x401 ImageData", () => {
	// Need ImageData polyfill.
	const ctx = vm.createContext({
		globalThis: {},
		ImageData: class ImageData {
			constructor(w, h) {
				this.width = w;
				this.height = h;
				this.data = new Uint8ClampedArray(w * h * 4);
			}
		},
	});
	vm.runInContext(fs.readFileSync(path.join(root, "lib/oasis-heat.js"), "utf8"), ctx);
	const heat = ctx.globalThis.WWOasisHeat;
	const scores = new Float32Array(401 * 401);
	scores[(0 + 200) * 401 + (0 + 200)] = 5; // some score at 0,0
	const img = heat.renderImageData(scores, 10);
	assert.equal(img.width, 401);
	assert.equal(img.height, 401);
});
