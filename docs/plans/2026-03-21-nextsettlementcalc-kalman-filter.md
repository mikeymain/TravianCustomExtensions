# NextSettlementCalc Kalman Filter Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the 4th-order Taylor series prediction with a self-correcting Kalman filter while retaining the existing celebration simulation.

**Architecture:** A `KalmanFilter` class in `shared.js` manages state `[cp, v, a]` with predict/update cycle. The popup and background use the filter's state instead of Taylor polynomial derivatives. Celebration event queue stays, fed by filter's `v` and `a`. A `solveQuadratic()` replaces the Newton-Raphson solver.

**Tech Stack:** Vanilla JS (Chrome MV3 extension), no dependencies. Tests: Node.js with a lightweight runner (the project has no test framework for unit tests — we'll use Node's built-in `assert`).

---

## Task 1: Add KalmanFilter class and solveQuadratic to shared.js

**Files:**
- Modify: `extensions/NextSettlementCalc/shared.js`

**Step 1: Add tuning constants after the existing time constants block (after line 31)**

Add this right after the `DAY_FOURTH` line:

```javascript
// =========================================================================
//  KALMAN FILTER TUNING CONSTANTS
// =========================================================================

/** Process noise — how much we expect each state to change between updates */
const KF_PROCESS_NOISE = {
	cp: 0.1,                              // CP² per second — well-modeled
	v:  (0.5 / SECS_PER_DAY) ** 2,        // ~0.5 CP/day velocity uncertainty
	a:  (0.1 / DAY_SQUARED) ** 2,          // acceleration changes unpredictably
};

/** Measurement noise — how much we trust scraped values */
const KF_MEASUREMENT_NOISE = {
	cp: 1.0,       // Total CP readout is very accurate
	v:  (1.0 / SECS_PER_DAY) ** 2,  // Daily CP rate has ~1 CP/day noise
};
```

**Step 2: Add KalmanFilter class (replace the TREND ANALYSIS section, lines 215–327)**

Delete everything from `// TREND ANALYSIS` through `calculateTrends()` and replace with:

```javascript
// =========================================================================
//  KALMAN FILTER (replaces Taylor trend analysis)
// =========================================================================

/**
 * Kalman filter for CP prediction with constant-acceleration model.
 *
 * State vector: [cp, v, a]
 *   cp = total culture points
 *   v  = CP production rate (CP/second)
 *   a  = acceleration (CP/second², captures building upgrades & new villages)
 *
 * Measurement vector: [totalCp, dailyCp/86400]
 */
class KalmanFilter {
	/**
	 * @param {number} cp0 - Initial total CP
	 * @param {number} v0  - Initial velocity (CP/second)
	 */
	constructor(cp0 = 0, v0 = 0) {
		// State vector [cp, v, a]
		this.x = [cp0, v0, 0];

		// Covariance matrix (3x3, stored flat as [row0, row1, row2])
		// High initial uncertainty on acceleration, low on cp and v
		this.P = [
			[10, 0, 0],
			[0, 1e-8, 0],
			[0, 0, 1e-14],
		];
	}

	/**
	 * Predict step: project state forward by dt seconds.
	 * State transition: cp' = cp + v*dt + 0.5*a*dt²
	 *                   v'  = v + a*dt
	 *                   a'  = a
	 *
	 * @param {number} dt - Time step in seconds
	 */
	predict(dt) {
		if (dt <= 0) return;

		const [cp, v, a] = this.x;
		const dt2 = dt * dt;

		// State transition
		this.x = [
			cp + v * dt + 0.5 * a * dt2,
			v + a * dt,
			a,
		];

		// State transition matrix F
		const F = [
			[1, dt, 0.5 * dt2],
			[0, 1,  dt],
			[0, 0,  1],
		];

		// Process noise Q (scaled by dt)
		const Q = [
			[KF_PROCESS_NOISE.cp * dt, 0, 0],
			[0, KF_PROCESS_NOISE.v * dt, 0],
			[0, 0, KF_PROCESS_NOISE.a * dt],
		];

		// P' = F * P * F^T + Q
		this.P = mat3Add(mat3Mult(mat3Mult(F, this.P), mat3Transpose(F)), Q);

		// Clamp velocity: CP production can never go negative
		if (this.x[1] < 0) this.x[1] = 0;
	}

	/**
	 * Update step: correct state from measurement.
	 *
	 * @param {number} measuredCp - Scraped total CP
	 * @param {number} measuredV  - Scraped daily CP / 86400 (CP/second)
	 */
	update(measuredCp, measuredV) {
		// Observation matrix H: we observe cp and v directly
		const H = [
			[1, 0, 0],
			[0, 1, 0],
		];

		// Measurement noise R
		const R = [
			[KF_MEASUREMENT_NOISE.cp, 0],
			[0, KF_MEASUREMENT_NOISE.v],
		];

		// Innovation: y = z - H*x
		const y = [
			measuredCp - this.x[0],
			measuredV - this.x[1],
		];

		// S = H * P * H^T + R (2x2)
		const HPHt = mat2x3_mult_3x3_mult_3x2(H, this.P);
		const S = [
			[HPHt[0][0] + R[0][0], HPHt[0][1] + R[0][1]],
			[HPHt[1][0] + R[1][0], HPHt[1][1] + R[1][1]],
		];

		// K = P * H^T * S^-1 (3x2)
		const Ht = [[H[0][0], H[1][0]], [H[0][1], H[1][1]], [H[0][2], H[1][2]]];
		const PHt = mat3x2Mult(this.P, Ht);
		const Sinv = mat2Inv(S);
		if (!Sinv) return; // Singular — skip update
		const K = mat3x2_mult_2x2(PHt, Sinv);

		// x' = x + K * y
		for (let i = 0; i < 3; i++) {
			this.x[i] += K[i][0] * y[0] + K[i][1] * y[1];
		}

		// P' = (I - K*H) * P
		const KH = [
			[K[0][0] * H[0][0] + K[0][1] * H[1][0], K[0][0] * H[0][1] + K[0][1] * H[1][1], K[0][0] * H[0][2] + K[0][1] * H[1][2]],
			[K[1][0] * H[0][0] + K[1][1] * H[1][0], K[1][0] * H[0][1] + K[1][1] * H[1][1], K[1][0] * H[0][2] + K[1][1] * H[1][2]],
			[K[2][0] * H[0][0] + K[2][1] * H[1][0], K[2][0] * H[0][1] + K[2][1] * H[1][1], K[2][0] * H[0][2] + K[2][1] * H[1][2]],
		];
		const IminusKH = [
			[1 - KH[0][0], -KH[0][1], -KH[0][2]],
			[-KH[1][0], 1 - KH[1][1], -KH[1][2]],
			[-KH[2][0], -KH[2][1], 1 - KH[2][2]],
		];
		this.P = mat3Mult(IminusKH, this.P);

		// Clamp velocity
		if (this.x[1] < 0) this.x[1] = 0;
	}

	/** @returns {{cp: number, v: number, a: number}} Current state */
	get state() {
		return { cp: this.x[0], v: this.x[1], a: this.x[2] };
	}

	/** Serialize for chrome.storage */
	toJSON() {
		return { x: this.x, P: this.P };
	}

	/** Restore from chrome.storage */
	static fromJSON(obj) {
		const kf = new KalmanFilter();
		kf.x = obj.x;
		kf.P = obj.P;
		return kf;
	}
}

// --- Small matrix helpers (3x3 and 2x2) ---

function mat3Mult(A, B) {
	const C = [[0,0,0],[0,0,0],[0,0,0]];
	for (let i = 0; i < 3; i++)
		for (let j = 0; j < 3; j++)
			for (let k = 0; k < 3; k++)
				C[i][j] += A[i][k] * B[k][j];
	return C;
}

function mat3Add(A, B) {
	return A.map((row, i) => row.map((v, j) => v + B[i][j]));
}

function mat3Transpose(A) {
	return [[A[0][0], A[1][0], A[2][0]], [A[0][1], A[1][1], A[2][1]], [A[0][2], A[1][2], A[2][2]]];
}

/** H(2x3) * P(3x3) * H^T(3x2) → 2x2 */
function mat2x3_mult_3x3_mult_3x2(H, P) {
	// HP = H * P (2x3)
	const HP = [[0,0,0],[0,0,0]];
	for (let i = 0; i < 2; i++)
		for (let j = 0; j < 3; j++)
			for (let k = 0; k < 3; k++)
				HP[i][j] += H[i][k] * P[k][j];
	// HPHt = HP * H^T (2x2)
	const Ht = [[H[0][0], H[1][0]], [H[0][1], H[1][1]], [H[0][2], H[1][2]]];
	const R = [[0,0],[0,0]];
	for (let i = 0; i < 2; i++)
		for (let j = 0; j < 2; j++)
			for (let k = 0; k < 3; k++)
				R[i][j] += HP[i][k] * Ht[k][j];
	return R;
}

/** P(3x3) * Ht(3x2) → 3x2 */
function mat3x2Mult(A, B) {
	const C = [[0,0],[0,0],[0,0]];
	for (let i = 0; i < 3; i++)
		for (let j = 0; j < 2; j++)
			for (let k = 0; k < 3; k++)
				C[i][j] += A[i][k] * B[k][j];
	return C;
}

/** 2x2 matrix inverse (returns null if singular) */
function mat2Inv(M) {
	const det = M[0][0] * M[1][1] - M[0][1] * M[1][0];
	if (Math.abs(det) < 1e-30) return null;
	const invDet = 1 / det;
	return [
		[M[1][1] * invDet, -M[0][1] * invDet],
		[-M[1][0] * invDet, M[0][0] * invDet],
	];
}

/** K(3x2) * Sinv(2x2) → 3x2 */
function mat3x2_mult_2x2(A, B) {
	const C = [[0,0],[0,0],[0,0]];
	for (let i = 0; i < 3; i++)
		for (let j = 0; j < 2; j++)
			for (let k = 0; k < 2; k++)
				C[i][j] += A[i][k] * B[k][j];
	return C;
}
```

**Step 3: Replace the PHYSICS / TAYLOR SERIES UTILITIES section (lines 329–433) with solveQuadratic**

Delete everything from `// PHYSICS / TAYLOR SERIES` through `solveTime()` and replace with:

```javascript
// =========================================================================
//  QUADRATIC SOLVER (replaces Newton-Raphson on 4th-order polynomial)
// =========================================================================

/**
 * Solve time to accumulate `distance` CP given constant acceleration.
 *
 *   distance = v·t + ½·a·t²
 *
 * @param {number} distance - CP still needed
 * @param {number} v - Current velocity (CP/sec)
 * @param {number} a - Current acceleration (CP/sec²)
 * @returns {number} Seconds until target reached (99999999 if unsolvable)
 */
function solveQuadratic(distance, v, a) {
	const UNREACHABLE = 99_999_999;
	if (distance <= 0) return 0;

	// Linear case: no acceleration
	if (Math.abs(a) < 1e-15) {
		return v > 0 ? distance / v : UNREACHABLE;
	}

	// Quadratic: ½·a·t² + v·t - distance = 0
	const discriminant = v * v + 2 * a * distance;
	if (discriminant < 0) return UNREACHABLE;

	const sqrtDisc = Math.sqrt(discriminant);
	// Take the positive root
	const t1 = (-v + sqrtDisc) / a;
	const t2 = (-v - sqrtDisc) / a;

	// Return smallest positive root
	const candidates = [t1, t2].filter(t => t > 0);
	return candidates.length > 0 ? Math.min(...candidates) : UNREACHABLE;
}
```

**Step 4: Update the public API return object**

Replace the exports section (lines 503–542) — remove old exports, add new ones:

```javascript
return {
	// Browser API
	api,

	// Time constants
	SECS_PER_DAY,
	SECS_PER_HOUR,
	SECS_PER_MIN,
	DAY_SQUARED,
	DAY_CUBED,
	DAY_FOURTH,

	// Game data
	CEL_CAPS,
	CP_REQUIREMENTS,
	SMALL_CEL_SECS,
	LARGE_CEL_SECS,

	// Parsing
	parseGameNumber,
	extractProgression,

	// Kalman filter
	KalmanFilter,

	// Solver
	solveQuadratic,

	// Formatting
	formatDuration,
	formatHMS,
	getCelebrationDuration,

	// Storage
	storageKey,
	targetCpKey,
};
```

**Step 5: Run to verify no syntax errors**

Run: `node -c extensions/NextSettlementCalc/shared.js`
Expected: No output (clean syntax check)

**Step 6: Commit**

```bash
git add extensions/NextSettlementCalc/shared.js
git commit -m "feat(nextsettlementcalc): add KalmanFilter class and solveQuadratic, remove Taylor series"
```

---

## Task 2: Write unit tests for KalmanFilter and solveQuadratic

**Files:**
- Create: `tests/test_kalman_filter.mjs`

**Step 1: Write the test file**

```javascript
/**
 * Unit tests for KalmanFilter and solveQuadratic.
 * Run with: node tests/test_kalman_filter.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Load shared.js in a way that works outside Chrome extension context
// We need to mock globalThis.chrome and then eval shared.js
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
		console.log(`  ✓ ${name}`);
	} catch (e) {
		failed++;
		console.log(`  ✗ ${name}`);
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
	// distance = v*t + 0.5*a*t², v=10, a=2, distance=1000
	// t² + 10t - 1000 = 0 → t = (-10 + sqrt(100+4000))/2 = (-10+64.03)/2 ≈ 27.02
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
	// v = -100, a = -1, distance = 1000 → discriminant = 10000 - 2000 = 8000 > 0
	// Actually need a case where disc < 0: v=-1, a=-1, distance=1000
	// disc = 1 + 2*(-1)*1000 = 1 - 2000 < 0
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

test("update corrects state toward measurement", () => {
	const kf = new KalmanFilter(1000, 0.1);
	kf.predict(300); // Predict 5 minutes forward
	// Now suppose measurement says CP is actually higher than predicted
	const predicted = kf.state.cp;
	kf.update(predicted + 50, 0.12); // 50 more CP than expected, slightly higher velocity
	const s = kf.state;
	assert.ok(s.cp > predicted, `CP should increase after update, got ${s.cp} vs predicted ${predicted}`);
	assert.ok(s.v > 0.1, `Velocity should increase after higher-than-expected measurement`);
});

test("update with exact prediction doesn't change state much", () => {
	const kf = new KalmanFilter(1000, 0.1);
	kf.predict(300);
	const before = { ...kf.state };
	kf.update(before.cp, before.v);
	const after = kf.state;
	assert.ok(Math.abs(after.cp - before.cp) < 1, `CP should barely change`);
	assert.ok(Math.abs(after.v - before.v) < 0.001, `Velocity should barely change`);
});

test("serialize and deserialize", () => {
	const kf = new KalmanFilter(5000, 0.5);
	kf.predict(60);
	kf.update(5035, 0.52);
	const json = kf.toJSON();
	const kf2 = KalmanFilter.fromJSON(json);
	assert.deepEqual(kf2.x, kf.x);
	assert.deepEqual(kf2.P, kf.P);
});

test("self-correction after production jump", () => {
	// Simulate: steady production, then a building completes and production jumps
	const kf = new KalmanFilter(10000, 1.0); // 1 CP/s = 86400 CP/day

	// 5 normal updates (every 300s = 5 min)
	for (let i = 0; i < 5; i++) {
		kf.predict(300);
		kf.update(kf.state.cp, 1.0);
	}

	// Now production jumps to 1.5 CP/s (building upgrade)
	kf.predict(300);
	const cpWithJump = kf.state.cp + 150; // 300s * 0.5 extra CP/s
	kf.update(cpWithJump, 1.5);

	// After 2 more updates at new rate, filter should have adapted
	for (let i = 0; i < 2; i++) {
		kf.predict(300);
		kf.update(kf.state.cp + 1.5 * 300 - (kf.state.v * 300), 1.5);
	}

	assert.ok(kf.state.v > 1.3, `Velocity should approach 1.5 after correction, got ${kf.state.v}`);
});

// =========================================================================
//  Summary
// =========================================================================

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
```

**Step 2: Run the tests**

Run: `node tests/test_kalman_filter.mjs`
Expected: All tests pass

**Step 3: Commit**

```bash
git add tests/test_kalman_filter.mjs
git commit -m "test(nextsettlementcalc): unit tests for KalmanFilter and solveQuadratic"
```

---

## Task 3: Update popup.js to use KalmanFilter

**Files:**
- Modify: `extensions/NextSettlementCalc/popup.js`

**Step 1: Update imports (lines 17–32)**

Replace the destructured imports with:

```javascript
const {
	api,
	CEL_CAPS,
	CP_REQUIREMENTS,
	SMALL_CEL_SECS,
	LARGE_CEL_SECS,
	SECS_PER_DAY,
	KalmanFilter,
	solveQuadratic,
	getCelebrationDuration,
	formatDuration,
	formatHMS,
	storageKey,
	targetCpKey,
} = TSP;
```

**Step 2: Update state variables (lines 38–49)**

Replace with:

```javascript
let currentServerUrl = null;
let villages = [];
let speed = 1;
let storedTotalCp = 0;
let actualDailyCp = 0;
let lastUpdate = 0;
let calculatedTargetDate = null;
let isMuted = false;
let currentZoom = 1;

/** @type {KalmanFilter|null} */
let kalmanFilter = null;
```

Remove `autoGrowthRate`, `autoJerkRate`, `autoSnapRate`.

**Step 3: Update cacheDom() (lines 58–76)**

Remove `"autoGrowthLabel"` and `"autoJerkLabel"` from the ids array (they no longer exist in the UI — we'll remove them from the HTML in Task 5). Keep all other IDs the same.

```javascript
function cacheDom() {
	const ids = [
		"serverSelect",
		"speed-display",
		"cpDisplay",
		"targetSlot",
		"timeRemaining",
		"targetDate",
		"totalProdDisplay",
		"villageList",
		"alarmToggle",
		"dateRow",
		"refreshIndicator",
		"progressFill",
	];
	for (const id of ids) dom[id] = document.getElementById(id);
}
```

**Step 4: Update loadServerData() (lines 281–310)**

Replace with:

```javascript
async function loadServerData() {
	if (!currentServerUrl) return;

	const key = storageKey(currentServerUrl);
	const tKey = targetCpKey(currentServerUrl);
	const kfKey = `tsp_kf_${currentServerUrl}`;
	const result = await api.storage.local.get([key, tKey, kfKey]);
	const data = result[key];
	if (!data) return;

	villages = data.villages || [];
	speed = data.speed || 1;
	storedTotalCp = data.totalCp || 0;
	actualDailyCp = data.actualDailyCp || 0;
	lastUpdate = data.lastUpdate || Date.now();

	if (!CP_REQUIREMENTS[speed]) speed = 1;
	dom["speed-display"].textContent = speed;

	// Restore or initialize Kalman filter
	if (result[kfKey]) {
		kalmanFilter = KalmanFilter.fromJSON(result[kfKey]);
	} else {
		const dailyCp = actualDailyCp > 0
			? actualDailyCp
			: villages.reduce((sum, v) => sum + v.cpProduction, 0);
		kalmanFilter = new KalmanFilter(storedTotalCp, dailyCp / SECS_PER_DAY);
	}

	renderVillages();
	setupTargetDropdown(result[tKey]);
	calculate();
}
```

**Step 5: Replace the calculate() function (lines 498–700) and taylorStep (lines 707–716)**

Delete `calculate()` and `taylorStep()` entirely. Replace with:

```javascript
/**
 * Main calculation loop (runs every second).
 *
 * Uses the Kalman filter's state [cp, v, a] for extrapolation,
 * then an event-queue simulation for celebration rewards.
 */
function calculate() {
	try {
		if (!kalmanFilter) return;

		const now = Date.now();
		const dt = (now - lastUpdate) / 1000;

		// --- Extrapolate current CP from filter state ---
		const { cp: baseCp, v: baseV, a: baseA } = kalmanFilter.state;
		let currentSimCp = baseCp + baseV * dt + 0.5 * baseA * dt * dt;
		let currentVelocity = baseV + baseA * dt;
		let currentAccel = baseA;

		// Clamp: velocity can never go negative
		if (currentVelocity < 0) currentVelocity = 0;

		const liveRatePerDay = currentVelocity * SECS_PER_DAY;

		// --- Update display ---
		dom["cpDisplay"].textContent = Math.floor(currentSimCp).toLocaleString();
		dom["totalProdDisplay"].textContent = Math.round(liveRatePerDay).toLocaleString();

		// --- Build celebration event queue ---
		const smallCap = CEL_CAPS.small * speed;
		const largeCap = CEL_CAPS.large * speed;
		const eventQueue = [];

		for (const vi of villages) {
			const type = vi.smallCel ? "small" : vi.largeCel ? "large" : null;
			if (!type) continue;

			const duration = getCelebrationDuration(type, vi.townHall || 1, speed);
			let timeLeft = vi.timerSeconds > 0 ? vi.timerSeconds - dt : duration;

			// Process celebrations that completed during the elapsed time
			while (timeLeft <= 0) {
				const reward = type === "small"
					? Math.min(vi.cpProduction, smallCap)
					: Math.min(liveRatePerDay, largeCap);
				currentSimCp += reward;
				timeLeft += duration;
			}

			eventQueue.push({
				secondsFromNow: timeLeft,
				type,
				duration,
				baseProd: vi.cpProduction,
				oneShot: false,
			});
		}

		// --- Target & progress bar ---
		const target = parseInt(dom["targetSlot"].value, 10) || 0;
		if (target > 0 && dom["progressFill"]) {
			const pct = Math.min(100, (Math.floor(currentSimCp) / target) * 100);
			dom["progressFill"].style.width = pct.toFixed(1) + "%";
		}

		// --- Check if already reached ---
		if (target > 0 && currentSimCp >= target) {
			dom["timeRemaining"].textContent = "Ready!";
			dom["targetDate"].textContent = "Right Now";
			if (dom["progressFill"]) dom["progressFill"].style.width = "100%";
			calculatedTargetDate = new Date();
			return;
		}

		// --- Event-driven simulation ---
		eventQueue.sort((a, b) => a.secondsFromNow - b.secondsFromNow);

		let simTime = 0;
		let reached = false;
		let iterations = 0;

		while (eventQueue.length > 0 && iterations++ < 5000) {
			const event = eventQueue.shift();
			const stepDt = event.secondsFromNow - simTime;
			if (stepDt < 0) {
				simTime = event.secondsFromNow;
				continue;
			}

			// CP gained from passive production during this step
			const passive = currentVelocity * stepDt + 0.5 * currentAccel * stepDt * stepDt;

			// Check if target is reached during this step (before celebration)
			if (currentSimCp + passive >= target) {
				simTime += solveQuadratic(
					target - currentSimCp,
					currentVelocity,
					currentAccel,
				);
				reached = true;
				break;
			}

			// Advance simulation state
			currentSimCp += passive;
			currentVelocity += currentAccel * stepDt;
			simTime = event.secondsFromNow;

			// Clamp velocity
			if (currentVelocity < 0) currentVelocity = 0;

			// Apply celebration reward
			const reward = event.type === "small"
				? Math.min(event.baseProd, smallCap)
				: Math.min(currentVelocity * SECS_PER_DAY, largeCap);
			currentSimCp += reward;

			if (currentSimCp >= target) {
				reached = true;
				break;
			}

			// Re-queue repeating celebrations
			if (!event.oneShot) {
				eventQueue.push({
					secondsFromNow: simTime + event.duration,
					type: event.type,
					duration: event.duration,
					baseProd: event.baseProd,
					oneShot: false,
				});
				eventQueue.sort((a, b) => a.secondsFromNow - b.secondsFromNow);
			}
		}

		// --- Solve remaining distance after all queued events ---
		if (!reached) {
			const needed = target - currentSimCp;
			if (currentVelocity > 0 || currentAccel > 0) {
				simTime += solveQuadratic(needed, currentVelocity, currentAccel);
			} else {
				dom["timeRemaining"].textContent = "Never";
				return;
			}
		}

		// --- Update display ---
		calculatedTargetDate = new Date(now + simTime * 1000);
		dom["targetDate"].textContent = calculatedTargetDate.toLocaleString([], {
			weekday: "short",
			month: "short",
			day: "numeric",
			hour: "2-digit",
			minute: "2-digit",
		});
		dom["timeRemaining"].textContent = formatDuration(simTime);
	} catch (err) {
		void err;
	}
}
```

**Step 6: Run syntax check**

Run: `node -c extensions/NextSettlementCalc/popup.js`
Expected: No output (clean)

**Step 7: Commit**

```bash
git add extensions/NextSettlementCalc/popup.js
git commit -m "feat(nextsettlementcalc): replace Taylor series with Kalman filter in popup"
```

---

## Task 4: Update background.js to use KalmanFilter

**Files:**
- Modify: `extensions/NextSettlementCalc/background.js`

**Step 1: Update imports (lines 18–35)**

Replace with:

```javascript
const {
	api,
	CEL_CAPS,
	CP_REQUIREMENTS,
	SMALL_CEL_SECS,
	LARGE_CEL_SECS,
	SECS_PER_DAY,
	parseGameNumber,
	extractProgression,
	KalmanFilter,
	solveQuadratic,
	storageKey,
	targetCpKey,
} = TSP;
```

Remove `calculateTrends`, `taylorCP`, `toPerSecond`, `DAY_SQUARED`, `DAY_CUBED`, `DAY_FOURTH`.

**Step 2: Update checkAlarmCondition() (lines 206–287)**

Replace with:

```javascript
/**
 * Simulate current CP using Kalman filter state,
 * then check if the target has been reached.
 */
async function checkAlarmCondition() {
	const meta = await api.storage.local.get(["tsp_last_viewed", "tsp_is_muted"]);

	if (meta.tsp_is_muted || !meta.tsp_last_viewed) return;

	const serverUrl = meta.tsp_last_viewed;
	const key = storageKey(serverUrl);
	const tKey = targetCpKey(serverUrl);
	const kfKey = `tsp_kf_${serverUrl}`;
	const result = await api.storage.local.get([key, tKey, kfKey]);
	const data = result[key];
	if (!data) return;

	// --- Restore or create Kalman filter ---
	let kf;
	if (result[kfKey]) {
		kf = KalmanFilter.fromJSON(result[kfKey]);
	} else {
		let dailyCp = data.actualDailyCp || 0;
		if (!dailyCp) {
			dailyCp = (data.villages || []).reduce((sum, v) => sum + v.cpProduction, 0);
		}
		kf = new KalmanFilter(data.totalCp || 0, dailyCp / SECS_PER_DAY);
	}

	// --- Extrapolate current CP ---
	const now = Date.now();
	const dt = (now - (data.lastUpdate || now)) / 1000;

	const { cp: baseCp, v: baseV, a: baseA } = kf.state;
	let currentCp = baseCp + baseV * dt + 0.5 * baseA * dt * dt;
	let currentVelocity = baseV + baseA * dt;
	if (currentVelocity < 0) currentVelocity = 0;
	const liveRatePerDay = currentVelocity * SECS_PER_DAY;

	// --- Add celebration rewards ---
	const speed = data.speed || 1;
	const smallCap = CEL_CAPS.small * speed;
	const largeCap = CEL_CAPS.large * speed;

	for (const vi of data.villages || []) {
		const type = vi.smallCel ? "small" : vi.largeCel ? "large" : null;
		if (!type) continue;

		const table = type === "small" ? SMALL_CEL_SECS : LARGE_CEL_SECS;
		const fallback = type === "small" ? SECS_PER_DAY : 259200;
		const duration = (table[vi.townHall || 1] || fallback) / speed;

		let timeLeft = vi.timerSeconds > 0 ? vi.timerSeconds - dt : duration;

		while (timeLeft <= 0) {
			const reward = type === "small"
				? Math.min(vi.cpProduction, smallCap)
				: Math.min(liveRatePerDay, largeCap);
			currentCp += reward;
			timeLeft += duration;
		}
	}

	// --- Determine target ---
	let target = result[tKey];
	if (!target) {
		const thresholds = CP_REQUIREMENTS[speed] || CP_REQUIREMENTS[1];
		target = thresholds.find((th) => th > (data.totalCp || 0)) || 0;
	}

	// --- Trigger or clear alarm ---
	if (target > 0 && currentCp >= target) {
		if (!isSnoozed && !alarmActive) startAlarm();
	} else if (currentCp < target) {
		isSnoozed = false;
		if (alarmActive) stopAlarm();
	}
}
```

**Step 3: Update fetchServerData() to run Kalman filter update (lines 304–449)**

In the `fetchServerData` function, after building the `updates` object (around line 426), replace the `jsonTrends` storage with Kalman filter update logic.

Replace lines 435–441 (the jsonTrends and storage save block) with:

```javascript
		// --- Kalman filter update ---
		const kfKey = `tsp_kf_${origin}`;
		const kfStored = await api.storage.local.get(kfKey);
		let kf;

		const dailyCpForFilter = actualDailyCp > 0
			? actualDailyCp
			: mergedVillages.reduce((sum, v) => sum + v.cpProduction, 0);

		if (kfStored[kfKey]) {
			kf = KalmanFilter.fromJSON(kfStored[kfKey]);
			// Predict forward from last update, then correct with measurement
			const prevUpdate = data.lastUpdate || Date.now();
			const dt = (Date.now() - prevUpdate) / 1000;
			if (dt > 0) kf.predict(dt);
			if (currentTotal > 0) {
				kf.update(currentTotal, dailyCpForFilter / SECS_PER_DAY);
			}
		} else {
			// First time — initialize from scraped data
			kf = new KalmanFilter(
				currentTotal || (data.totalCp || 0),
				dailyCpForFilter / SECS_PER_DAY,
			);
		}

		// Store filter state alongside server data
		await api.storage.local.set({
			[key]: { ...data, ...updates },
			[kfKey]: kf.toJSON(),
		});
		api.action.setBadgeText({ text: "" });
		return true;
```

Remove the old lines that stored `graphGrowth`, `graphJerk`, `graphSnap`. Also remove the `jsonTrends` variable declaration and the `calculateTrends` call (around lines 325 and 348).

**Step 4: Run syntax check**

Run: `node -c extensions/NextSettlementCalc/background.js`
Expected: No output (clean)

**Step 5: Commit**

```bash
git add extensions/NextSettlementCalc/background.js
git commit -m "feat(nextsettlementcalc): replace Taylor series with Kalman filter in background"
```

---

## Task 5: Update content.js to remove trend analysis

**Files:**
- Modify: `extensions/NextSettlementCalc/content.js`

**Step 1: Update imports (lines 15–22)**

Replace with:

```javascript
const {
	api,
	SECS_PER_DAY,
	parseGameNumber,
	storageKey,
} = TSP;
```

Remove `extractProgression` and `calculateTrends` — content.js no longer needs trend analysis. The Kalman filter update happens in `background.js` when it fetches data.

**Step 2: Remove trend analysis from scanPage() (lines 113–116)**

Delete:
```javascript
	let jsonTrends = null;
	const progArray = extractProgression(html);
	if (progArray) jsonTrends = calculateTrends(progArray);
```

**Step 3: Remove trend storage from the save block (lines 164–168)**

Delete:
```javascript
	if (jsonTrends) {
		updates.graphGrowth = jsonTrends.growth;
		updates.graphJerk = jsonTrends.jerk;
		updates.graphSnap = jsonTrends.snap;
	}
```

**Step 4: Run syntax check**

Run: `node -c extensions/NextSettlementCalc/content.js`
Expected: No output (clean)

**Step 5: Commit**

```bash
git add extensions/NextSettlementCalc/content.js
git commit -m "refactor(nextsettlementcalc): remove trend analysis from content script"
```

---

## Task 6: Update popup.html to remove growth/jerk display

**Files:**
- Modify: `extensions/NextSettlementCalc/popup.html`

**Step 1: Read popup.html to find the growth/jerk labels**

Read the file and find the HTML elements with IDs `autoGrowthLabel` and `autoJerkLabel`.

**Step 2: Remove or repurpose those display rows**

Remove the rows containing `autoGrowthLabel` and `autoJerkLabel`. These displayed "Growth: X CP/d²" and "Jerk: X" which are Taylor-series-specific concepts that no longer apply.

**Step 3: Commit**

```bash
git add extensions/NextSettlementCalc/popup.html
git commit -m "refactor(nextsettlementcalc): remove growth/jerk display from popup UI"
```

---

## Task 7: Run unit tests and verify everything

**Files:**
- None (verification only)

**Step 1: Run unit tests**

Run: `node tests/test_kalman_filter.mjs`
Expected: All tests pass

**Step 2: Run syntax checks on all modified files**

Run: `node -c extensions/NextSettlementCalc/shared.js && node -c extensions/NextSettlementCalc/popup.js && node -c extensions/NextSettlementCalc/background.js && node -c extensions/NextSettlementCalc/content.js`
Expected: No output (all clean)

**Step 3: Verify no leftover references to removed functions**

Search for: `taylorCP`, `taylorStep`, `solveTime`, `calculateTrends`, `toPerSecond`, `autoGrowthRate`, `autoJerkRate`, `autoSnapRate`, `graphGrowth`, `graphJerk`, `graphSnap` in `extensions/NextSettlementCalc/`.

Expected: No matches (all removed).

**Step 4: Verify KalmanFilter and solveQuadratic are properly exported**

Search for: `KalmanFilter`, `solveQuadratic` in `extensions/NextSettlementCalc/shared.js`.

Expected: Both appear in the class definition AND in the return object.

---

## Task 8: Compliance check and final commit

**Files:**
- None (review only)

**Step 1: Run travian-compliance-check skill**

Verify no prohibited automation actions were introduced. The Kalman filter is purely a calculation — no new DOM interactions, no fetch calls, no click simulation.

**Step 2: Bump version in manifest.json**

Update `"version"` from `"2.0"` to `"2.1"` in `extensions/NextSettlementCalc/manifest.json`.

**Step 3: Commit version bump**

```bash
git add extensions/NextSettlementCalc/manifest.json
git commit -m "chore(nextsettlementcalc): bump version to 2.1 for Kalman filter prediction"
```
