/**
 * Unit tests for KalmanFilter and solveQuadratic.
 * Run with: node tests/test_kalman_filter.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Load shared.js in a way that works outside Chrome extension context
globalThis.chrome = { storage: {}, runtime: {} };
const sharedCode = readFileSync("extensions/NextSettlementCalc/shared.js", "utf8");
eval(sharedCode);
const { KalmanFilter, solveQuadratic } = globalThis.TSP;

let passed = 0;
let failed = 0;

function test(name, fn) {
	try {
		fn();
		passed++;
		console.log(`  \u2713 ${name}`);
	} catch (e) {
		failed++;
		console.log(`  \u2717 ${name}`);
		console.log(`    ${e.message}`);
	}
}

// =========================================================================
//  solveQuadratic tests
// =========================================================================

console.log("\nsolveQuadratic:");

test("linear: constant velocity", () => {
	const t = solveQuadratic(1000, 10, 0); // 1000 CP at 10 CP/s
	assert.ok(Math.abs(t - 100) < 0.01, `Expected ~100, got ${t}`);
});

test("linear: zero velocity returns UNREACHABLE", () => {
	const t = solveQuadratic(1000, 0, 0);
	assert.equal(t, 99_999_999);
});

test("quadratic: with acceleration", () => {
	// distance = v*t + 0.5*a*t^2, v=10, a=2, distance=1000
	// t^2 + 10t - 1000 = 0 -> t = (-10 + sqrt(100+4000))/2 = (-10+64.03)/2 ~ 27.02
	const t = solveQuadratic(1000, 10, 2);
	assert.ok(Math.abs(t - 27.016) < 0.1, `Expected ~27.02, got ${t}`);
});

test("quadratic: distance already reached", () => {
	const t = solveQuadratic(0, 10, 1);
	assert.equal(t, 0);
});

test("quadratic: negative distance returns 0", () => {
	const t = solveQuadratic(-5, 10, 1);
	assert.equal(t, 0);
});

test("quadratic: negative discriminant returns UNREACHABLE", () => {
	// v=-1, a=-1, distance=1000 -> disc = 1 - 2000 < 0
	const t = solveQuadratic(1000, -1, -1);
	assert.equal(t, 99_999_999);
});

// =========================================================================
//  KalmanFilter tests
// =========================================================================

console.log("\nKalmanFilter:");

test("constructor initializes state", () => {
	const kf = new KalmanFilter(5000, 0.1);
	const s = kf.state;
	assert.equal(s.cp, 5000);
	assert.equal(s.v, 0.1);
	assert.equal(s.a, 0);
});

test("predict advances CP by v*dt for zero acceleration", () => {
	const kf = new KalmanFilter(1000, 0.1); // 0.1 CP/s
	kf.predict(100); // 100 seconds
	const s = kf.state;
	assert.ok(Math.abs(s.cp - 1010) < 0.01, `Expected ~1010, got ${s.cp}`);
	assert.ok(Math.abs(s.v - 0.1) < 0.001, `Velocity should stay ~0.1, got ${s.v}`);
});

test("predict with acceleration", () => {
	const kf = new KalmanFilter(1000, 0.1);
	kf.x[2] = 0.001; // Set acceleration
	kf.predict(100);
	const s = kf.state;
	// cp = 1000 + 0.1*100 + 0.5*0.001*10000 = 1000 + 10 + 5 = 1015
	assert.ok(Math.abs(s.cp - 1015) < 0.1, `Expected ~1015, got ${s.cp}`);
	// v = 0.1 + 0.001*100 = 0.2
	assert.ok(Math.abs(s.v - 0.2) < 0.01, `Expected v ~0.2, got ${s.v}`);
});

test("predict clamps negative velocity to 0", () => {
	const kf = new KalmanFilter(1000, 0.01);
	kf.x[2] = -0.001; // Strong negative acceleration
	kf.predict(100);
	assert.ok(kf.state.v >= 0, `Velocity should be >= 0, got ${kf.state.v}`);
});

test("predict with dt <= 0 does nothing", () => {
	const kf = new KalmanFilter(1000, 0.1);
	kf.predict(0);
	assert.equal(kf.state.cp, 1000);
	kf.predict(-5);
	assert.equal(kf.state.cp, 1000);
});

test("update corrects state toward measurement", () => {
	const kf = new KalmanFilter(1000, 0.1);
	kf.predict(300); // Predict 5 minutes forward
	const predicted = kf.state.cp;
	kf.update(predicted + 50, 0.12); // 50 more CP than expected, higher velocity
	const s = kf.state;
	assert.ok(s.cp > predicted, `CP should increase after update`);
	assert.ok(s.v > 0.1, `Velocity should increase after higher measurement`);
});

test("update with exact prediction doesn't change state much", () => {
	const kf = new KalmanFilter(1000, 0.1);
	kf.predict(300);
	const before = { ...kf.state };
	kf.update(before.cp, before.v);
	const after = kf.state;
	assert.ok(Math.abs(after.cp - before.cp) < 1, `CP shouldn't change much`);
	assert.ok(Math.abs(after.v - before.v) < 0.001, `Velocity shouldn't change much`);
});

test("multiple predict-update cycles converge", () => {
	const kf = new KalmanFilter(1000, 0.1);
	// Simulate 10 measurement cycles, each 300s apart
	// True velocity is 0.12 CP/s (higher than initial estimate)
	let trueCp = 1000;
	const trueV = 0.12;
	for (let i = 0; i < 10; i++) {
		kf.predict(300);
		trueCp += trueV * 300;
		kf.update(trueCp, trueV);
	}
	const s = kf.state;
	assert.ok(Math.abs(s.v - trueV) < 0.005, `Velocity should converge to ~${trueV}, got ${s.v}`);
	assert.ok(Math.abs(s.cp - trueCp) < 5, `CP should track true value, got ${s.cp} vs ${trueCp}`);
});

test("filter detects acceleration from measurements", () => {
	const kf = new KalmanFilter(1000, 0.1);
	// Simulate accelerating production: velocity increases by 0.0001/s each cycle
	let trueCp = 1000;
	let trueV = 0.1;
	const trueA = 0.0001; // CP/s^2
	for (let i = 0; i < 20; i++) {
		const dt = 300;
		kf.predict(dt);
		trueCp += trueV * dt + 0.5 * trueA * dt * dt;
		trueV += trueA * dt;
		kf.update(trueCp, trueV);
	}
	const s = kf.state;
	// Filter should have learned a positive acceleration
	assert.ok(s.a > 0, `Acceleration should be positive, got ${s.a}`);
});

test("serialization round-trip", () => {
	const kf = new KalmanFilter(5000, 0.5);
	kf.predict(100);
	kf.update(5060, 0.52);

	const json = kf.toJSON();
	const restored = KalmanFilter.fromJSON(json);

	assert.deepEqual(restored.x, kf.x);
	assert.deepEqual(restored.P, kf.P);
});

test("long gap: filter recovers after gap", () => {
	const kf = new KalmanFilter(1000, 0.1);
	// Predict forward a long gap (24 hours)
	kf.predict(86400);
	// Measurement after gap — actual CP is quite different
	kf.update(10000, 0.15);
	const s = kf.state;
	// After a long gap with high process noise growth, measurement should dominate
	assert.ok(Math.abs(s.cp - 10000) < 100, `CP should be near measurement after long gap`);
});

// =========================================================================
//  Summary
// =========================================================================

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
