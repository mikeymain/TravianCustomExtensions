// Oasis-richness heatmap: scores every tile by nearby oases within a radius.
// Pure computation — no DOM. Used by map-view.js for the canvas overlay.
(function (root) {
	"use strict";

	const SPAN = 401;
	const TOTAL = SPAN * SPAN;
	const SEARCH_RADIUS = 15;

	const wrap = (n) => n > 200 ? n - SPAN : n < -200 ? n + SPAN : n;
	const idx = (x, y) => (x + 200) * SPAN + (y + 200);

	// Precompute circular kernel: offsets within SEARCH_RADIUS with smooth falloff.
	const KERNEL = [];
	for (let dy = -SEARCH_RADIUS; dy <= SEARCH_RADIUS; dy++) {
		for (let dx = -SEARCH_RADIUS; dx <= SEARCH_RADIUS; dx++) {
			const dist = Math.sqrt(dx * dx + dy * dy);
			if (dist <= SEARCH_RADIUS) {
				// Linear falloff: 1 at centre, 0 at edge.
				const weight = 1 - dist / (SEARCH_RADIUS + 1);
				KERNEL.push({ dx, dy, weight });
			}
		}
	}

	// Color LUT: 256 entries from transparent blue through green, yellow, orange to red.
	const COLOR_LUT = new Uint32Array(256);
	(function buildLUT() {
		const stops = [
			{ t: 0, r: 0, g: 0, b: 0, a: 0 },        // transparent
			{ t: 0.05, r: 30, g: 60, b: 180, a: 80 },  // blue
			{ t: 0.25, r: 30, g: 160, b: 80, a: 140 },  // green
			{ t: 0.5, r: 200, g: 200, b: 30, a: 170 },  // yellow
			{ t: 0.75, r: 240, g: 130, b: 20, a: 190 }, // orange
			{ t: 1.0, r: 220, g: 30, b: 20, a: 210 },  // red
		];
		for (let i = 0; i < 256; i++) {
			const t = i / 255;
			let lo = stops[0], hi = stops[stops.length - 1];
			for (let s = 0; s < stops.length - 1; s++) {
				if (t >= stops[s].t && t <= stops[s + 1].t) { lo = stops[s]; hi = stops[s + 1]; break; }
			}
			const f = lo.t === hi.t ? 0 : (t - lo.t) / (hi.t - lo.t);
			const r = Math.round(lo.r + (hi.r - lo.r) * f);
			const g = Math.round(lo.g + (hi.g - lo.g) * f);
			const b = Math.round(lo.b + (hi.b - lo.b) * f);
			const a = Math.round(lo.a + (hi.a - lo.a) * f);
			// RGBA packed as little-endian uint32 for ImageData.
			COLOR_LUT[i] = (a << 24) | (b << 16) | (g << 8) | r;
		}
	})();

	/**
	 * Compute the oasis richness scores for the full map.
	 * @param {Object} observations — oasis observations keyed by "x|y"
	 * @returns {{ scores: Float32Array, max: number }}
	 */
	function compute(observations) {
		const scores = new Float32Array(TOTAL);

		// Collect oasis sources with their weighted values.
		const sources = [];
		for (const [key, obs] of Object.entries(observations)) {
			if (!obs || typeof obs !== "object" || obs.crop === null) continue;
			const [x, y] = key.split("|").map(Number);
			if (!Number.isInteger(x) || !Number.isInteger(y)) continue;
			const bonuses = obs.bonuses || (obs.crop ? { 4: obs.crop } : {});
			if (!Object.keys(bonuses).length) continue;
			// Crop at full value, other resources at half — matches heatmap.js convention.
			let value = 0;
			for (const [res, pct] of Object.entries(bonuses)) {
				value += Number(res) === 4 ? pct : pct * 0.5;
			}
			// Discount occupied oases by 60%.
			if (obs.occupied) value *= 0.4;
			if (value > 0) sources.push({ x, y, value });
		}

		// Splat each oasis onto the score grid through the kernel.
		for (const src of sources) {
			for (const { dx, dy, weight } of KERNEL) {
				const tx = wrap(src.x + dx);
				const ty = wrap(src.y + dy);
				scores[idx(tx, ty)] += src.value * weight;
			}
		}

		// Normalize by p99 for stable color mapping.
		const sorted = Float32Array.from(scores).sort();
		const p99Idx = Math.floor(sorted.length * 0.99);
		const maxVal = sorted[p99Idx] || 1;

		return { scores, max: maxVal };
	}

	/**
	 * Render scores to a 401x401 ImageData.
	 * @param {Float32Array} scores
	 * @param {number} max — normalization ceiling
	 * @returns {ImageData}
	 */
	function renderImageData(scores, max) {
		const imageData = new ImageData(SPAN, SPAN);
		const pixels = new Uint32Array(imageData.data.buffer);
		for (let gy = 0; gy < SPAN; gy++) {
			// Map canvas row to game coordinate: row 0 = y 200, row 400 = y -200.
			const gameY = 200 - gy;
			for (let gx = 0; gx < SPAN; gx++) {
				const gameX = gx - 200;
				const score = scores[idx(gameX, gameY)];
				const normalized = Math.min(1, score / max);
				const lutIndex = Math.round(normalized * 255);
				pixels[gy * SPAN + gx] = COLOR_LUT[lutIndex];
			}
		}
		return imageData;
	}

	/**
	 * Create a canvas element with the heatmap rendered.
	 * @param {Object} observations
	 * @returns {{ canvas: HTMLCanvasElement, scores: Float32Array, max: number, oasisCount: number }}
	 */
	function createHeatCanvas(observations) {
		const { scores, max } = compute(observations);
		const imageData = renderImageData(scores, max);
		const canvas = new OffscreenCanvas(SPAN, SPAN);
		const ctx = canvas.getContext("2d");
		ctx.putImageData(imageData, 0, 0);
		return { canvas, scores, max, oasisCount: Object.keys(observations).length };
	}

	root.WWOasisHeat = { compute, renderImageData, createHeatCanvas, SPAN, SEARCH_RADIUS, COLOR_LUT };
})(globalThis);
