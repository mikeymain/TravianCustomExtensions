/**
 * shared.js — Travian Settlement Planner: Shared Constants & Utilities
 *
 * This module is loaded by background.js, content.js, and popup.js.
 * It attaches everything to `globalThis.TSP` so it works in all contexts
 * (background service worker, content scripts, popup) without ES module imports.
 */

/* eslint-disable no-unused-vars */
"use strict";

globalThis.TSP = (() => {
	// =========================================================================
	//  BROWSER API SHIM
	// =========================================================================

	/** @type {typeof chrome} Chrome extension API */
	const api = chrome;

	// =========================================================================
	//  TIME CONSTANTS (avoids magic numbers throughout the codebase)
	// =========================================================================

	const SECS_PER_DAY = 86400;
	const SECS_PER_HOUR = 3600;
	const SECS_PER_MIN = 60;

	/** Pre-computed powers of SECS_PER_DAY used in unit conversions */
	const DAY_SQUARED = SECS_PER_DAY * SECS_PER_DAY; // 86400²
	const DAY_CUBED = DAY_SQUARED * SECS_PER_DAY; // 86400³
	const DAY_FOURTH = DAY_CUBED * SECS_PER_DAY; // 86400⁴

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

	// =========================================================================
	//  GAME DATA CONSTANTS
	// =========================================================================

	/** CP awarded per celebration completion (base values, multiply by speed) */
	const CEL_CAPS = { small: 500, large: 2000 };

	/**
	 * CP thresholds required for each village slot, keyed by server speed.
	 * Index = village number (0-based), value = cumulative CP needed.
	 */
	const CP_REQUIREMENTS = {
		1: [
			0, 2000, 8000, 20000, 39000, 65000, 99000, 141000, 191000, 251000, 319000,
			397000, 486000, 584000, 692000, 811000, 941000, 1082000, 1234000, 1397000,
			1572000, 1759000, 1957000, 2168000, 2391000, 2627000, 2874000, 3135000,
			3409000, 3695000, 3995000, 4308000, 4634000, 4974000, 5327000, 5695000,
			6076000, 6471000, 6881000, 7304000, 7742000, 8195000, 8662000, 9143000,
			9640000, 10151000, 10677000, 11219000, 11775000, 12347000,
		],
		2: [
			0, 800, 3900, 10000, 19400, 32400, 49300, 70300, 95500, 125300, 159600,
			198700, 242800, 291800, 346100, 405600, 470500, 540900, 616900, 698600,
			786100, 879400, 978700, 1084100, 1195600, 1313300, 1437200, 1567600,
			1704300, 1847600, 1997400, 2153900, 2317000, 2487000, 2663700, 2847400,
			3038000, 3235600, 3440300, 3652100, 3871000, 4097300, 4330800, 4571600,
			4819800, 5075500, 5338700, 5609400, 5887700, 6173600,
		],
		3: [
			0, 500, 2600, 6700, 12900, 21600, 32900, 46900, 63700, 83500, 106400,
			132500, 161900, 194600, 230700, 270400, 313700, 360600, 411300, 465700,
			524000, 586300, 652500, 722700, 797000, 875500, 958200, 1045000, 1136200,
			1231700, 1331600, 1435900, 1544700, 1658000, 1775800, 1898300, 2025300,
			2157100, 2293500, 2434700, 2580700, 2731500, 2887200, 3047700, 3213200,
			3383700, 3559100, 3739600, 3925100, 4115800,
		],
		5: [
			0, 300, 1600, 4000, 7800, 13000, 19700, 28100, 38200, 50100, 63800, 79500,
			97100, 116700, 138400, 162200, 188200, 216400, 246800, 279400, 314400,
			351800, 391500, 433600, 478200, 525300, 574900, 627000, 681700, 739000,
			799000, 861600, 926800, 994800, 1065500, 1139000, 1215200, 1294200,
			1376100, 1460800, 1548400, 1638900, 1732300, 1828600, 1927900, 2030200,
			2135500, 2243800, 2355100, 2469500,
		],
		10: [
			0, 200, 800, 2000, 3900, 6500, 9900, 14100, 19100, 25100, 31900, 39700,
			48600, 58400, 69200, 81100, 94100, 108200, 123400, 139700, 157200, 175900,
			195700, 216800, 239100, 262700, 287400, 313500, 340900, 369500, 399500,
			430800, 463400, 497400, 532700, 569500, 607600, 647100, 688100, 730400,
			774200, 819500, 866200, 914300, 964000, 1015100, 1067700, 1121900,
			1177500, 1234700,
		],
	};

	/** Small celebration duration in seconds at x1 speed, indexed by Town Hall level (1–20) */
	const SMALL_CEL_SECS = [
		0, // Lvl 0 (placeholder)
		86400, // Lvl 1:  24:00:00
		83290, // Lvl 2:  23:08:10
		80291, // Lvl 3:  22:18:11
		77401, // Lvl 4:  21:30:01
		74614, // Lvl 5:  20:43:34
		71928, // Lvl 6:  19:58:48
		69339, // Lvl 7:  19:15:39
		66843, // Lvl 8:  18:34:03
		64436, // Lvl 9:  17:53:56
		62117, // Lvl 10: 17:15:17
		59880, // Lvl 11: 16:38:00
		57725, // Lvl 12: 16:02:05
		55647, // Lvl 13: 15:27:27
		53643, // Lvl 14: 14:54:03
		51712, // Lvl 15: 14:21:52
		49850, // Lvl 16: 13:50:50
		48056, // Lvl 17: 13:20:56
		46326, // Lvl 18: 12:52:06
		44658, // Lvl 19: 12:24:18
		43050, // Lvl 20: 11:57:30
	];

	/** Large celebration duration in seconds at x1 speed (available from TH level 10+) */
	const LARGE_CEL_SECS = [
		0,
		0,
		0,
		0,
		0,
		0,
		0,
		0,
		0,
		0, // Levels 0–9: not available
		155291, // Lvl 10: 43:08:11
		149701, // Lvl 11: 41:35:01
		144312, // Lvl 12: 40:05:12
		139116, // Lvl 13: 38:38:36
		134108, // Lvl 14: 37:15:08
		129280, // Lvl 15: 35:54:40
		124626, // Lvl 16: 34:37:06
		120140, // Lvl 17: 33:22:20
		115815, // Lvl 18: 32:10:15
		111645, // Lvl 19: 31:00:45
		107626, // Lvl 20: 29:53:46
	];

	// =========================================================================
	//  NUMBER PARSING
	// =========================================================================

	/**
	 * Parse Travian's formatted numbers (supports "1.2k", "3,500", "1.5M", etc.)
	 * Strips invisible Unicode characters and handles locale-specific separators.
	 *
	 * @param {string} str - Raw text from the Travian DOM
	 * @returns {number} Parsed integer value, or 0 on failure
	 */
	function parseGameNumber(str) {
		if (!str) return 0;

		// Strip zero-width / bidirectional Unicode chars
		str = str.replace(/[\u200B-\u200D\uFEFF\u202A-\u202E]/g, "").trim();
		const lower = str.toLowerCase();
		const hasK = lower.includes("k");
		const hasM = lower.includes("m");
		let clean = lower.replace(/[^0-9,.\-]/g, "");

		if (hasK || hasM) {
			// Abbreviated: treat comma as decimal separator (European locale)
			clean = clean.replace(",", ".");
			let val = parseFloat(clean) || 0;
			if (hasK) val *= 1_000;
			if (hasM) val *= 1_000_000;
			return Math.round(val);
		}

		// Full number: strip all separators
		clean = clean.replace(/[.,]/g, "");
		return parseInt(clean, 10) || 0;
	}

	// =========================================================================
	//  HTML / JSON EXTRACTION
	// =========================================================================

	/**
	 * Extract the `progression.perDay` array from Travian's embedded JSON.
	 * This array contains historical daily CP production data points.
	 *
	 * @param {string} html - Full page HTML
	 * @returns {Array|null} Array of {day, culture_points} objects, or null
	 */
	function extractProgression(html) {
		const keyPattern = /"progression"\s*:\s*\{\s*"perDay"\s*:\s*/;
		const match = html.match(keyPattern);
		if (!match) return null;

		const startIdx = match.index + match[0].length;
		let balance = 0;
		let endIdx = startIdx;
		let foundStart = false;

		for (let i = startIdx; i < html.length; i++) {
			if (html[i] === "[") {
				balance++;
				foundStart = true;
			} else if (html[i] === "]") {
				balance--;
				if (foundStart && balance === 0) {
					endIdx = i + 1;
					break;
				}
			}
		}

		if (!foundStart || endIdx === startIdx) return null;
		try {
			return JSON.parse(html.substring(startIdx, endIdx));
		} catch {
			return null;
		}
	}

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

			// Covariance matrix (3x3)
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
		const HP = [[0,0,0],[0,0,0]];
		for (let i = 0; i < 2; i++)
			for (let j = 0; j < 3; j++)
				for (let k = 0; k < 3; k++)
					HP[i][j] += H[i][k] * P[k][j];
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

	// =========================================================================
	//  FORMATTING HELPERS
	// =========================================================================

	/**
	 * Format seconds into "Xd Yh Zm" display string.
	 * @param {number} totalSeconds
	 * @returns {string}
	 */
	function formatDuration(totalSeconds) {
		if (totalSeconds <= 0) return "0d 0h 0m";
		const d = Math.floor(totalSeconds / SECS_PER_DAY);
		const h = Math.floor((totalSeconds % SECS_PER_DAY) / SECS_PER_HOUR);
		const m = Math.floor((totalSeconds % SECS_PER_HOUR) / SECS_PER_MIN);
		return `${d}d ${h}h ${m}m`;
	}

	/**
	 * Format seconds into "HH:MM:SS" for clipboard copy.
	 * @param {number} totalSeconds
	 * @returns {string}
	 */
	function formatHMS(totalSeconds) {
		const h = Math.floor(totalSeconds / SECS_PER_HOUR)
			.toString()
			.padStart(2, "0");
		const m = Math.floor((totalSeconds % SECS_PER_HOUR) / SECS_PER_MIN)
			.toString()
			.padStart(2, "0");
		const s = (totalSeconds % SECS_PER_MIN).toString().padStart(2, "0");
		return `${h}:${m}:${s}`;
	}

	/**
	 * Get the celebration duration in seconds for a given TH level, type, and speed.
	 * @param {"small"|"large"} type
	 * @param {number} thLevel - Town Hall level (1–20)
	 * @param {number} speed   - Server speed multiplier
	 * @returns {number} Duration in seconds
	 */
	function getCelebrationDuration(type, thLevel, speed) {
		const table = type === "large" ? LARGE_CEL_SECS : SMALL_CEL_SECS;
		const fallback = type === "large" ? 259200 : SECS_PER_DAY;
		return (table[thLevel] || fallback) / speed;
	}

	/**
	 * Build the storage key for a given server URL.
	 * @param {string} serverUrl - Server origin (e.g., "https://ts1.travian.com")
	 * @returns {string}
	 */
	function storageKey(serverUrl) {
		return `tsp_data_${serverUrl}`;
	}

	/**
	 * Build the per-server target CP storage key.
	 * @param {string} serverUrl - Server origin
	 * @returns {string}
	 */
	function targetCpKey(serverUrl) {
		return `tsp_target_cp_${serverUrl}`;
	}

	// =========================================================================
	//  PUBLIC API
	// =========================================================================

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
})();
