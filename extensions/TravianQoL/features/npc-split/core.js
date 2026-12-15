// NPC split: pure integer math. Picks how many whole targets the pool buys,
// then spreads the leftover over the four boxes by mode.
(function (root) {
	const MODE_INDEX = { wood: 0, clay: 1, iron: 2, crop: 3 };
	const BOXES = 4;

	const sum = (a) => a.reduce((s, v) => s + v, 0);
	const zeros = () => [0, 0, 0, 0];
	const isCost = (c) => Array.isArray(c) && c.length === BOXES && c.every((v) => Number.isFinite(v) && v >= 0);
	const isCapacity = (c) => Array.isArray(c) && c.length === BOXES && c.every((v) => Number.isFinite(v) && v >= 0);

	const round5 = (x) => Math.round(x / 5) * 5;

	// Largest-remainder share of `amount` over `weights`, integers only.
	// Ties go to the lower index.
	function share(amount, weights) {
		const total = sum(weights);
		const raw = weights.map((w) => (amount * w) / total);
		const out = raw.map(Math.floor);
		let rest = amount - sum(out);
		const order = raw.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
		for (let k = 0; rest > 0 && order.length; k = (k + 1) % order.length, rest--) out[order[k].i] += 1;
		// Float noise can overshoot by a unit; take it back from the smallest fractions.
		for (let k = order.length - 1; rest < 0 && k >= 0; k--) {
			if (out[order[k].i] > 0) { out[order[k].i] -= 1; rest++; }
			if (k === 0 && rest < 0) k = order.length;
		}
		return out;
	}

	// Spread `amount` over weighted boxes without passing `room`. Overflow goes
	// to boxes with room left, using the same weights, then in box order.
	function distribute(amount, weights, room) {
		const out = zeros();
		let left = amount;
		while (left > 0) {
			const active = [0, 1, 2, 3].filter((i) => room[i] - out[i] > 0);
			if (!active.length) break;
			const w = active.map((i) => weights[i]);
			const parts = sum(w) > 0 ? share(left, w) : null;
			let placed = 0;
			active.forEach((box, n) => {
				const free = room[box] - out[box];
				const want = parts ? parts[n] : left - placed;
				const take = Math.min(free, want);
				out[box] += take;
				placed += take;
			});
			if (!placed) break;
			left -= placed;
		}
		return out;
	}

	function modeWeights(mode, cost, current) {
		if (mode in MODE_INDEX) return [0, 1, 2, 3].map((i) => (i === MODE_INDEX[mode] ? 1 : 0));
		if (mode === 'keep' && Array.isArray(current) && current.length === BOXES && sum(current) > 0 && current.every((v) => Number.isFinite(v) && v >= 0)) return current;
		return cost;
	}

	function split({ pool, cost, mode = 'ratio', current = null, capacity = null } = {}) {
		const fallback = () => ({ count: 0, fill: Array.isArray(current) && current.length === BOXES ? current.slice() : zeros(), leftover: pool });
		if (!Number.isInteger(pool) || pool < 0 || !isCost(cost) || sum(cost) <= 0) return fallback();
		const cap = isCapacity(capacity) ? capacity : [Infinity, Infinity, Infinity, Infinity];

		let count = Math.floor(pool / sum(cost));
		cost.forEach((c, i) => { if (c > 0) count = Math.min(count, Math.floor(cap[i] / c)); });
		count = Math.max(0, count);

		const base = cost.map((c) => count * c);
		const leftover = pool - sum(base);
		const room = base.map((b, i) => cap[i] - b);
		const extra = distribute(leftover, modeWeights(mode, cost, current), room);
		return { count, fill: base.map((b, i) => b + extra[i]), leftover };
	}

	// Whole pool by a ratio (decimals allowed), within capacity. null if the ratio is empty or invalid.
	function ratioSplit({ pool, ratio, capacity = null } = {}) {
		if (!Number.isInteger(pool) || pool < 0 || !isCost(ratio) || sum(ratio) <= 0) return null;
		const room = isCapacity(capacity) ? capacity : [Infinity, Infinity, Infinity, Infinity];
		return distribute(pool, ratio, room);
	}

	const mixCost = (items) => (items || []).reduce(
		(acc, { cost, count }) => acc.map((v, i) => v + (cost?.[i] || 0) * (count || 0)),
		zeros()
	);

	// `cap` (Wonder of the World) limits each resource of a level.
	const buildingCost = ({ cost, k, cap = Infinity }, level) =>
		cost.map((c) => Math.min(cap, round5(c * k ** (level - 1))));

	const api = { split, ratioSplit, mixCost, buildingCost, round5 };
	root.TravianQoLNpcSplit = api;
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
