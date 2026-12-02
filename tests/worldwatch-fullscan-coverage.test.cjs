const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "../extensions/WorldWatch");

// Load full-scan-bridge in a VM, injecting stubs and capturing internals.
function loadBridge() {
	const src = fs.readFileSync(path.join(root, "full-scan-bridge.js"), "utf8");
	// Patch: replace the IIFE opening and early-return guards,
	// and add exports at the end before the closing })();
	const exports = `
		globalThis.__bridge = {
			createCoverage, coverageFromBase64, generatePoints,
			wrap, idx, learnStep, extractPositions,
		};
	`;
	// Insert exports just before the chrome.runtime.onMessage block ends.
	const patched = src.replace(
		/\}\)\(\);[\s]*$/,
		exports + "\n})();\n"
	);

	const ctx = vm.createContext({
		globalThis: {},
		location: { hostname: "test.travian.com", pathname: "/map", origin: "https://test.travian.com" },
		chrome: {
			storage: { local: { get: async () => ({}), set: async () => {} } },
			runtime: { sendMessage: async () => ({}), onMessage: { addListener() {} } },
		},
		window: { addEventListener() {}, postMessage() {} },
		atob: globalThis.atob ?? ((s) => Buffer.from(s, "base64").toString("binary")),
		btoa: globalThis.btoa ?? ((s) => Buffer.from(s, "binary").toString("base64")),
		clearTimeout: globalThis.clearTimeout,
		setTimeout: globalThis.setTimeout,
		Number, Math, String, Array, Object, Error, Promise, JSON,
		Uint8Array, Float32Array, Boolean,
		WWCroppers: { mapTiles: () => [] },
	});
	vm.runInContext(patched, ctx);
	return ctx.globalThis.__bridge;
}

test("createCoverage tracks individual tiles", () => {
	const b = loadBridge();
	const cov = b.createCoverage();
	assert.equal(cov.count(), 0);
	assert.ok(!cov.has(0, 0));
	cov.set(0, 0);
	assert.ok(cov.has(0, 0));
	assert.equal(cov.count(), 1);
	cov.set(-200, -200);
	cov.set(200, 200);
	assert.equal(cov.count(), 3);
	assert.ok(cov.has(-200, -200));
	assert.ok(cov.has(200, 200));
});

test("coverage base64 round-trip preserves data", () => {
	const b = loadBridge();
	const cov = b.createCoverage();
	cov.set(10, 20);
	cov.set(-50, -100);
	cov.set(0, 0);
	const b64 = cov.toBase64();
	assert.ok(typeof b64 === "string" && b64.length > 0);
	const restored = b.coverageFromBase64(b64);
	assert.ok(restored.has(10, 20));
	assert.ok(restored.has(-50, -100));
	assert.ok(restored.has(0, 0));
	assert.ok(!restored.has(1, 1));
	assert.equal(restored.count(), 3);
});

test("coverageFromBase64 handles empty/corrupt input", () => {
	const b = loadBridge();
	assert.equal(b.coverageFromBase64("").count(), 0);
	assert.equal(b.coverageFromBase64("!!!not-base64!!!").count(), 0);
});

test("generatePoints covers the grid with given step", () => {
	const b = loadBridge();
	const points = b.generatePoints(30);
	assert.ok(points.length > 100, `should have many points, got ${points.length}`);
	for (const p of points) {
		assert.ok(p.x >= -200 && p.x <= 200, `x=${p.x} out of range`);
		assert.ok(p.y >= -200 && p.y <= 200, `y=${p.y} out of range`);
	}
});

test("wrap normalizes coordinates to -200..200 range", () => {
	const b = loadBridge();
	assert.equal(b.wrap(0), 0);
	assert.equal(b.wrap(200), 200);
	assert.equal(b.wrap(-200), -200);
});

test("learnStep returns a step between 10 and 40", () => {
	const b = loadBridge();
	const positions = [];
	for (let x = -15; x <= 15; x++) {
		for (let y = -15; y <= 15; y++) {
			positions.push({ x, y });
		}
	}
	const step = b.learnStep(positions);
	assert.ok(step >= 10 && step <= 40, `step=${step} out of range`);
	assert.equal(step, 29);
});

test("learnStep returns default 30 for small responses", () => {
	const b = loadBridge();
	assert.equal(b.learnStep([{ x: 0, y: 0 }]), 30);
	assert.equal(b.learnStep([]), 30);
});

test("extractPositions finds nested position objects", () => {
	const b = loadBridge();
	const payload = {
		response: {
			tiles: [
				{ position: { x: 5, y: 10 }, other: "data" },
				{ position: { x: -100, y: 200 } },
			],
		},
	};
	const positions = b.extractPositions(payload);
	assert.equal(positions.length, 2);
	assert.deepEqual({ ...positions[0] }, { x: 5, y: 10 });
	assert.deepEqual({ ...positions[1] }, { x: -100, y: 200 });
});

test("extractPositions skips out-of-range coordinates", () => {
	const b = loadBridge();
	const payload = {
		tiles: [
			{ position: { x: 300, y: 0 } },
			{ position: { x: 0, y: 0 } },
		],
	};
	const positions = b.extractPositions(payload);
	assert.equal(positions.length, 1);
	assert.deepEqual({ ...positions[0] }, { x: 0, y: 0 });
});
