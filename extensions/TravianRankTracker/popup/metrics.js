/**
 * Rank Tracker 5.0 — chart metric definitions and history transforms.
 *
 * Datasets use their label as a storage key unless storageLabel provides
 * the original name. Keep storage keys byte-identical across versions.
 */

/**
 * One entry per chart line. `axis` "y" = rank (solid line), "y1" = value
 * (dashed line). `group` maps the metric into the picker.
 */
const DATASETS_CONFIG = [
	{ key: "rankAvg", label: "Average rank", color: "#f8f0da", dash: [6, 3], axis: "y", defHidden: true, group: "overview" },
	{ key: "pointsOff", label: "Offensive Strength", color: "#ff9a9a", dash: [2, 2], axis: "y1", defHidden: true, ceil: true, group: "military" },
	{ key: "pointsDef", label: "Defensive Strength", color: "#9de8a0", dash: [2, 2], axis: "y1", defHidden: true, ceil: true, group: "military" },
	{ key: "rankOff", label: "Offensive Strength Rank", color: "#e06666", dash: null, axis: "y", defHidden: true, group: "military" },
	{ key: "rankDef", label: "Defensive Strength Rank", color: "#5cbf72", dash: null, axis: "y", defHidden: true, group: "military" },
	{ key: "rankPvp", label: "Attacker of the week", color: "#ff6b6b", dash: null, axis: "y", defHidden: false, group: "weekly" },
	{ key: "rankDefTop", label: "Defenders of the week", color: "#5fd38d", dash: null, axis: "y", defHidden: false, group: "weekly" },
	{ key: "valRob", label: "Res Raided This Week", color: "#62c6e8", dash: [5, 5], axis: "y1", defHidden: false, group: "raids" },
	{ key: "rankRob", label: "Robbers of the week", color: "#5b9cff", dash: null, axis: "y", defHidden: true, group: "weekly" },
	{ key: "valPve", label: "Animals Killed", color: "#e8b45c", dash: [5, 5], axis: "y1", defHidden: true, group: "raids" },
	{ key: "valPveResources", label: "Res from Animal Kills", color: "#ffd88a", dash: [5, 5], axis: "y1", defHidden: true, group: "raids" },
	{ key: "valRobExcludingPve", label: "Res Raided (excl. PvE)", color: "#3fa7c9", dash: [5, 5], axis: "y1", defHidden: true, group: "raids" },
	{ key: "rankPve", label: "PvE of the week", color: "#f2a541", dash: null, axis: "y", defHidden: false, group: "weekly" },
	{ key: "rankPop", label: "Pop Rank", color: "#c9ced6", dash: null, axis: "y", defHidden: false, group: "population" },
	{ key: "valPop", label: "Population", color: "#f1efe9", dash: [2, 2], axis: "y1", defHidden: true, group: "population" },
	{ key: "rankProd", label: "Prod/Day Rank", color: "#e7c24a", dash: null, axis: "y", defHidden: true, group: "production" },
	{ key: "valProd", label: "Production per Hour", color: "#4fe0d2", dash: [2, 2], axis: "y1", defHidden: false, group: "production" },
	{ key: "fieldsAndRaids", label: "Fields + raiding", color: "#a8df73", dash: [4, 2], axis: "y1", defHidden: true, perHour: true, group: "production" },
	{ key: "raidIncome", label: "Raiding", storageLabel: "Raids", color: "#ff9d60", dash: [4, 2], axis: "y1", defHidden: true, perHour: true, group: "production" },
	{ key: "raidIncomeNoAnimals", label: "Raiding (no animals)", storageLabel: "Raids (no animals)", color: "#e3b45f", dash: [4, 2], axis: "y1", defHidden: true, perHour: true, group: "production" },
	{ key: "rankProdSoFar", label: "Prod So Far Rank", color: "#b8952c", dash: null, axis: "y", defHidden: true, group: "production" },
	{ key: "valProdSoFar", label: "Total Production", color: "#2fb5a8", dash: [4, 2], axis: "y1", defHidden: false, group: "production" },
	{ key: "valBounty", label: "Bounty (Raid Gained)", color: "#ff8f4d", dash: [4, 2], axis: "y1", defHidden: false, group: "raids" },
	{ key: "rankCp", label: "CP/Day Rank", color: "#a98bff", dash: null, axis: "y", defHidden: true, group: "culture" },
	{ key: "cpProd", label: "CP per Day", color: "#7ee08f", dash: [2, 2], axis: "y1", defHidden: true, group: "culture" },
	{ key: "rankCpSoFar", label: "CP So Far Rank", color: "#7c5fd6", dash: null, axis: "y", defHidden: true, group: "culture" },
	{ key: "valCpSoFar", label: "Total CP", color: "#3fc46a", dash: [4, 2], axis: "y1", defHidden: true, group: "culture" },
];

const DEFAULT_GRAPH_RANKS = DATASETS_CONFIG
	.filter(({ axis, key }) => axis === "y" && !["rankAvg", "rankPvp", "rankDefTop"].includes(key))
	.map(({ label }) => label);

/** Picker sections in display order; `keys` lists DATASETS_CONFIG keys. */
const METRIC_GROUPS = [
	{ id: "overview", title: "Overview", keys: ["rankAvg"] },
	{ id: "weekly", title: "Weekly", keys: ["rankPvp", "rankDefTop", "rankRob", "rankPve"] },
	{ id: "raids", title: "Raiding", keys: ["valRob", "valRobExcludingPve", "valPve", "valPveResources", "valBounty"] },
	{ id: "population", title: "Population", keys: ["rankPop", "valPop"] },
	{ id: "production", title: "Production", keys: ["rankProd", "valProd", "fieldsAndRaids", "raidIncome", "raidIncomeNoAnimals", "rankProdSoFar", "valProdSoFar"] },
	{ id: "culture", title: "Culture", keys: ["rankCp", "cpProd", "rankCpSoFar", "valCpSoFar"] },
	{ id: "military", title: "Military", keys: ["rankOff", "pointsOff", "rankDef", "pointsDef"] },
];

/** Picker labels inside a section; the full dataset label stays the tooltip. */
const METRIC_SHORT_LABELS = {
	rankPvp: "Attack rank", rankDefTop: "Defense rank", rankRob: "Robbers rank", rankPve: "PvE rank",
	valRob: "Raided", valRobExcludingPve: "Raided excl. PvE", valPve: "Animals killed", valPveResources: "Animal resources", valBounty: "Bounty",
	rankPop: "Rank", valPop: "Population",
	rankProd: "Rank", valProd: "Fields", rankProdSoFar: "Total rank", valProdSoFar: "Total",
	rankCp: "Rank", cpProd: "Per day", rankCpSoFar: "Total rank", valCpSoFar: "Total",
	rankOff: "Offense rank", pointsOff: "Offense", rankDef: "Defense rank", pointsDef: "Defense",
};

/** Weekly counters that reset; compared via their unwrapped `*Total` keys. */
const RESET_VALUE_KEYS = ["valRob", "valPve", "valPveResources", "valRobExcludingPve", "valBounty"];

/** Value keys (higher is better). */
const VALUE_KEYS = [
	"pointsOff",
	"pointsDef",
	"valRob",
	"valPve",
	"valPveResources",
	"valRobExcludingPve",
	"valPop",
	"valProd",
	"cpProd",
	"valProdSoFar",
	"valCpSoFar",
	"valBounty",
];

/** Rank keys (lower is better). */
const RANK_KEYS = [
	"rankOff",
	"rankDef",
	"rankPvp",
	"rankDefTop",
	"rankRob",
	"rankPve",
	"rankPop",
	"rankProd",
	"rankCp",
	"rankProdSoFar",
	"rankCpSoFar",
];

/**
 * Copy stored history, sanitise stale fields, add derived resource fields and
 * unwrap reset counters into `*Total` keys. The stored objects are not mutated.
 *
 * @param {Array<Object>} hist - Stored history points.
 * @returns {Array<Object>} New sorted points.
 */
function prepareHistory(hist) {
	const points = (hist || []).map((item) => {
		const point = { ...item, rankAvg: calcAvgRank(item) };
		if (point.valProd != null || point.pointsProd != null) point.valProd = grossProdOf(point);
		if (point.valRob > 100_000_000_000) point.valRob = null;
		if (point.valRob == null && point.valRes != null) point.valRob = point.valRes;
		if (point.valPve != null) point.valPveResources = point.valPve * 160;
		if (point.valRob != null && point.valPveResources != null) {
			point.valRobExcludingPve = point.valRob - point.valPveResources;
		}
		return point;
	});

	// Unwrap counters before aggregation/interpolation so reset drops never
	// become negative rates or comparison deltas. Keep absolute charts raw.
	points.sort((a, b) => a.timestamp - b.timestamp);
	for (const key of ["valRob", "valPve", "valBounty"]) {
		const totals = counterTotals(points, (point) => point[key]);
		points.forEach((point, i) => { point[`${key}Total`] = totals[i]; });
	}
	for (const point of points) {
		point.valPveResourcesTotal = point.valPveTotal == null ? null : point.valPveTotal * 160;
		point.valRobExcludingPveTotal = point.valRobTotal == null || point.valPveResourcesTotal == null
			? null : point.valRobTotal - point.valPveResourcesTotal;
	}
	return points;
}

const HOUR_MS = 60 * 60 * 1000;

/** Graph intervals: bucket length per filter key. "all" is raw points. */
const GRAPH_INTERVALS = {
	"1h": HOUR_MS,
	"3h": 3 * HOUR_MS,
	"6h": 6 * HOUR_MS,
	"12h": 12 * HOUR_MS,
	"24h": 24 * HOUR_MS,
	"48h": 48 * HOUR_MS,
	"72h": 72 * HOUR_MS,
	"1w": 168 * HOUR_MS,
};

/** Valid stored graph filters. */
const GRAPH_FILTERS = ["all", ...Object.keys(GRAPH_INTERVALS)];

/**
 * Stored graph filter, with the retired "daily" mapped to "24h".
 *
 * @param {*} value
 * @returns {string} A GRAPH_FILTERS entry.
 */
function normalizeGraphFilter(value) {
	if (value === "daily") return "24h";
	return GRAPH_FILTERS.includes(value) ? value : "all";
}

/** Monday 00:00 offset from the epoch (a Thursday), for weekly buckets. */
const WEEK_ALIGN_MS = 4 * 24 * HOUR_MS;

/**
 * Start of the local-time bucket holding `timestamp`. Buckets up to one day
 * align to local midnight; weekly buckets start on Monday.
 *
 * @param {number} timestamp
 * @param {number} intervalMs
 * @returns {number}
 */
function bucketStart(timestamp, intervalMs) {
	const offset = new Date(timestamp).getTimezoneOffset() * 60_000;
	const align = intervalMs === GRAPH_INTERVALS["1w"] ? WEEK_ALIGN_MS : 0;
	const local = timestamp - offset - align;
	return Math.floor(local / intervalMs) * intervalMs + offset + align;
}

/**
 * Group prepared history into fixed time buckets. Each bucket holds the mean
 * of every numeric field, the last `*Total` counter value, and `bucketEnd`.
 *
 * @param {Array<Object>} rawData - Output of prepareHistory (sorted).
 * @param {number} intervalMs
 * @returns {Array<Object>} One point per non-empty bucket; timestamp is the bucket start.
 */
function aggregateInterval(rawData, intervalMs) {
	const groups = new Map();
	for (const pt of rawData) {
		const start = bucketStart(pt.timestamp, intervalMs);
		let g = groups.get(start);
		if (!g) {
			g = { sums: {}, counts: {}, last: {} };
			groups.set(start, g);
		}
		for (const [key, value] of Object.entries(pt)) {
			if (key === "timestamp" || !Number.isFinite(value)) continue;
			if (key.endsWith("Total")) {
				g.last[key] = value;
				continue;
			}
			g.sums[key] = (g.sums[key] || 0) + value;
			g.counts[key] = (g.counts[key] || 0) + 1;
		}
	}
	return [...groups.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([start, g]) => {
			const point = { timestamp: start, bucketEnd: start + intervalMs, ...g.last };
			for (const key of Object.keys(g.sums)) point[key] = g.sums[key] / g.counts[key];
			return point;
		});
}

/** Shortest sampled share of a bucket that yields a rate (avoids partial-bucket spikes). */
const MIN_RATE_SHARE = 0.25;

/**
 * Average gain per hour of a cumulative series between `start` and `end`,
 * clamped to the sampled range. Null when the sampled part is too short.
 *
 * @param {Array<{timestamp: number, value: number}>} samples - Sorted samples.
 * @param {number} start
 * @param {number} end
 * @returns {number|null}
 */
function bucketRate(samples, start, end) {
	if (samples.length < 2) return null;
	const from = Math.max(start, samples[0].timestamp);
	const to = Math.min(end, samples[samples.length - 1].timestamp);
	if (to - from < (end - start) * MIN_RATE_SHARE) return null;
	const gain = cumulativeAt(samples, to) - cumulativeAt(samples, from);
	return Math.round((gain / ((to - from) / HOUR_MS)) * 10) / 10;
}

/**
 * Average change per hour inside each bucket, from linear interpolation of
 * the raw samples at the bucket edges (clamped to the sampled range).
 * Reset counters use their `*Total` keys.
 *
 * @param {Array<Object>} buckets  - Output of aggregateInterval.
 * @param {Array<Object>} prepared - Output of prepareHistory (raw, sorted).
 * @returns {Array<Object>} Points holding hourly rates per dataset key.
 */
function intervalVelocity(buckets, prepared) {
	const samplesByKey = {};
	for (const { key } of DATASETS_CONFIG) {
		const valueKey = RESET_VALUE_KEYS.includes(key) ? `${key}Total` : key;
		samplesByKey[key] = prepared
			.filter((point) => Number.isFinite(point[valueKey]))
			.map((point) => ({ timestamp: point.timestamp, value: point[valueKey] }));
	}
	return buckets.map((bucket) => {
		const rate = { timestamp: bucket.timestamp };
		for (const { key } of DATASETS_CONFIG) rate[key] = bucketRate(samplesByKey[key], bucket.timestamp, bucket.bucketEnd);
		return rate;
	});
}

/**
 * Fill large time-gaps between consecutive data points with linearly
 * interpolated "ghost" entries so the graph line stays smooth.
 *
 * @param {Array<Object>} rawData
 * @returns {Array<Object>}
 */
function interpolateGaps(rawData) {
	if (rawData.length === 0) return [];
	const STEP_MS = 30 * 60 * 1000; // 30 min
	const result = [rawData[0]];

	for (let i = 1; i < rawData.length; i++) {
		const prev = rawData[i - 1];
		const curr = rawData[i];
		const gap = curr.timestamp - prev.timestamp;

		if (gap > STEP_MS * 1.5 && gap <= 7 * 24 * 60 * 60 * 1000) {
			const steps = Math.floor(gap / STEP_MS);
			for (let s = 1; s < steps && result.length < MAX_HISTORY_LEN; s++) {
				const fakeTs = prev.timestamp + s * STEP_MS;
				const ratio = (fakeTs - prev.timestamp) / gap;
				const fakePoint = { timestamp: fakeTs };

				for (const key of Object.keys(curr)) {
					if (key === "timestamp" || typeof curr[key] !== "number") continue;
					fakePoint[key] =
						prev[key] != null && curr[key] != null
							? Math.round(prev[key] + (curr[key] - prev[key]) * ratio)
							: null;
				}
				result.push(fakePoint);
			}
		}
		result.push(curr);
	}
	return result;
}

/**
 * Convert points to per-hour change. Reset counters use their `*Total` keys.
 *
 * @param {Array<Object>} data - Prepared (and aggregated/interpolated) points.
 * @returns {Array<Object>} Points holding hourly deltas per dataset key.
 */
function toVelocity(data) {
	const previous = new Map();
	return data.map((point) => {
		const delta = { timestamp: point.timestamp };
		for (const { key } of DATASETS_CONFIG) {
			const valueKey = RESET_VALUE_KEYS.includes(key) ? `${key}Total` : key;
			const value = point[valueKey];
			const prev = previous.get(key);
			const hours = prev ? (point.timestamp - prev.timestamp) / 3_600_000 : 0;
			delta[key] = Number.isFinite(value) && prev && hours > 0
				? Math.round(((value - prev.value) / hours) * 10) / 10 : null;
			if (Number.isFinite(value)) previous.set(key, { value, timestamp: point.timestamp });
		}
		return delta;
	});
}

/** Trailing window for raid counters in rate mode; plotted as gain per hour. */
const ROLLING_WINDOW_MS = 3 * 60 * 60 * 1000;

/**
 * Linear value of a cumulative series at `time`, clamped to the last sample.
 *
 * @param {Array<{timestamp: number, value: number}>} samples - Sorted samples.
 * @param {number} time
 * @returns {number|null} Null before the first sample.
 */
function cumulativeAt(samples, time) {
	if (!samples.length || time < samples[0].timestamp) return null;
	const last = samples[samples.length - 1];
	if (time >= last.timestamp) return last.value;
	let lo = 0;
	let hi = samples.length - 1;
	while (hi - lo > 1) {
		const mid = (lo + hi) >> 1;
		if (samples[mid].timestamp <= time) lo = mid;
		else hi = mid;
	}
	const a = samples[lo];
	const b = samples[hi];
	const span = b.timestamp - a.timestamp;
	return span > 0 ? a.value + (b.value - a.value) * ((time - a.timestamp) / span) : b.value;
}

/**
 * Gain of a cumulative series in the window ending at each timestamp.
 *
 * @param {Array<{timestamp: number, value: number}>} samples - Sorted samples.
 * @param {Array<number>} timestamps - Evaluation times.
 * @param {number} [windowMs]
 * @returns {Array<number|null>} Null where the window starts before the first sample.
 */
function rollingWindowGain(samples, timestamps, windowMs = ROLLING_WINDOW_MS) {
	return timestamps.map((time) => {
		const end = cumulativeAt(samples, time);
		const start = cumulativeAt(samples, time - windowMs);
		return end == null || start == null ? null : Math.round(Math.max(0, end - start));
	});
}

/**
 * Replace reset-counter rates with the hourly average of the trailing 3h gain.
 *
 * @param {Array<Object>} velocity - Output of toVelocity.
 * @param {Array<Object>} prepared - Output of prepareHistory (raw, sorted).
 * @returns {Array<Object>} New points.
 */
function withRolling3h(velocity, prepared) {
	const timestamps = velocity.map((point) => point.timestamp);
	const gains = {};
	for (const key of RESET_VALUE_KEYS) {
		const samples = prepared
			.filter((point) => Number.isFinite(point[`${key}Total`]))
			.map((point) => ({ timestamp: point.timestamp, value: point[`${key}Total`] }));
		gains[key] = rollingWindowGain(samples, timestamps);
	}
	return velocity.map((point, i) => {
		const next = { ...point };
		for (const key of RESET_VALUE_KEYS) {
			const gain = gains[key][i];
			next[key] = gain == null ? null : Math.round(gain / (ROLLING_WINDOW_MS / 3_600_000));
		}
		return next;
	});
}

/** Hourly income at each saved observation, using the same readers as Now. */
function withHourlyIncome(prepared) {
	const raids = preparedRaidRateReader(prepared, "valBountyTotal");
	const noAnimals = preparedRaidRateReader(prepared, "valRobExcludingPveTotal");
	return prepared.map(point => ({
		...point,
		fieldsAndRaids: incomeOf(point, raids),
		raidIncome: raids(point),
		raidIncomeNoAnimals: noAnimals(point),
	}));
}

/**
 * Values at the edges of a drag selection: the first non-null value from
 * `i1` forward and the last non-null value from `i2` back.
 *
 * @param {Array<number|null>} values
 * @param {number} i1 - Lower index.
 * @param {number} i2 - Upper index.
 * @returns {{start: number, end: number}|null} Null with fewer than two values.
 */
function compareEdgeValues(values, i1, i2) {
	let lo = i1;
	while (lo <= i2 && !Number.isFinite(values[lo])) lo++;
	let hi = i2;
	while (hi >= i1 && !Number.isFinite(values[hi])) hi--;
	return lo < hi ? { start: values[lo], end: values[hi] } : null;
}

/** Time-weighted mean of the plotted samples, bridging nulls like spanGaps. */
function compareRangeAverage(values, timestamps, i1, i2) {
	let previous = null;
	let area = 0;
	let duration = 0;
	for (let i = i1; i <= i2; i++) {
		if (!Number.isFinite(values[i]) || !Number.isFinite(timestamps?.[i])) continue;
		if (previous != null) {
			const elapsed = timestamps[i] - timestamps[previous];
			if (elapsed > 0) {
				area += (values[previous] + values[i]) / 2 * elapsed;
				duration += elapsed;
			}
		}
		previous = i;
	}
	return duration > 0 ? area / duration : null;
}

/** Neighbours on each side averaged when smoothing per-hour lines. */
const RATE_SMOOTH_RADIUS = 2;

/**
 * Centred moving average over the non-null neighbours within `radius`.
 * Null points stay null so gaps are kept.
 *
 * @param {(number|null)[]} values
 * @param {number} radius
 * @returns {(number|null)[]}
 */
function smoothSeries(values, radius) {
	return values.map((v, i) => {
		if (v == null) return null;
		let sum = 0;
		let n = 0;
		for (let j = Math.max(0, i - radius); j <= Math.min(values.length - 1, i + radius); j++) {
			if (values[j] != null) {
				sum += values[j];
				n++;
			}
		}
		return Math.round((sum / n) * 10) / 10;
	});
}

/**
 * Index window covering the last `hours` of `timestamps` (at least 2 points).
 *
 * @param {number[]} timestamps - Ascending.
 * @param {number} hours
 * @returns {{min:number, max:number}|null}
 */
/** Local Monday 00:00 of the week containing `time`. */
function mondayMidnight(time) {
	const d = new Date(time);
	d.setHours(0, 0, 0, 0);
	d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
	return d.getTime();
}

function rangeWindow(timestamps, hours, sinceMonday = false) {
	const total = timestamps.length;
	if (total < 2) return null;
	const cutoff = sinceMonday ? mondayMidnight(timestamps[total - 1]) : timestamps[total - 1] - hours * 3_600_000;
	let min = timestamps.findIndex((t) => t >= cutoff);
	if (min < 0) min = 0;
	return { min: Math.min(min, total - 2), max: total - 1 };
}

/* ── chart configuration ─────────────────────────────────────────────── */

/** Compact axis tick: 1.5k / 2.3M / 1.1B. */
function hvCompactTick(v) {
	const val = Math.abs(Number(v));
	const sign = Number(v) < 0 ? "-" : "";
	if (val >= 1e9) return sign + parseFloat((val / 1e9).toFixed(2)) + "B";
	if (val >= 1e6) return sign + parseFloat((val / 1e6).toFixed(2)) + "M";
	if (val >= 1e3) return sign + parseFloat((val / 1e3).toFixed(val < 1e5 ? 1 : 0)) + "k";
	return sign + val;
}

/**
 * Index the hover tooltip and dot use: the nearest drawn point, which skips
 * null gaps. Falls back to the nearest label when no point is visible.
 */
function hvSnapIndex(chart, event, boundedX) {
	const hits = chart.getElementsAtEventForMode(event, "index", { intersect: false }, false);
	if (hits.length) return hits[0].index;
	const idx = Math.round(chart.scales.x.getValueForPixel(boundedX));
	return Math.max(0, Math.min(idx, chart.data.labels.length - 1));
}

/** Drag-to-compare plugin: selection band plus compare box updates. */
function hvDragComparePlugin(timestamps, tokens) {
	let dragStartIdx = null;
	let dragEndIdx = null;
	let dragging = false;
	return {
		id: "dragCompare",
		beforeEvent(chart, args) {
			const { type, x, y } = args.event;
			if (!["mousedown", "mousemove", "mouseup", "mouseout"].includes(type)) return;
			const { top, bottom, left, right } = chart.chartArea;
			if (type === "mousedown" && (y < top || y > bottom)) return;
			const idx = hvSnapIndex(chart, args.event, Math.max(left, Math.min(right, x)));

			if (type === "mousedown") {
				dragging = true;
				dragStartIdx = dragEndIdx = idx;
				hvUpdateCompareBox(chart, dragStartIdx, dragEndIdx, timestamps);
				args.changed = true;
			} else if (type === "mousemove" && dragging && dragEndIdx !== idx) {
				dragEndIdx = idx;
				hvUpdateCompareBox(chart, dragStartIdx, dragEndIdx, timestamps);
				args.changed = true;
			} else if ((type === "mouseup" || type === "mouseout") && dragging) {
				dragging = false;
				if (dragStartIdx === dragEndIdx) {
					dragStartIdx = dragEndIdx = null;
					hvUpdateCompareBox(chart, null, null, timestamps);
				}
				args.changed = true;
			}
		},
		beforeDraw(chart) {
			if (dragStartIdx == null || dragEndIdx == null || dragStartIdx === dragEndIdx) return;
			const ctx = chart.ctx;
			const xAxis = chart.scales.x;
			const l = Math.min(xAxis.getPixelForValue(dragStartIdx), xAxis.getPixelForValue(dragEndIdx));
			const r = Math.max(xAxis.getPixelForValue(dragStartIdx), xAxis.getPixelForValue(dragEndIdx));
			const { top, bottom } = chart.chartArea;
			ctx.save();
			ctx.fillStyle = tokens.selectFill;
			ctx.fillRect(l, top, r - l, bottom - top);
			ctx.beginPath();
			ctx.strokeStyle = tokens.selectLine;
			ctx.lineWidth = 1;
			ctx.moveTo(l, top);
			ctx.lineTo(l, bottom);
			ctx.moveTo(r, top);
			ctx.lineTo(r, bottom);
			ctx.stroke();
			ctx.restore();
		},
	};
}

/**
 * Move the value axis to the left and hide the rank axis while no rank line
 * is visible, so value-only charts read value on the left Y axis.
 */
function hvValueAxisPlugin() {
	return {
		id: "hvValueAxis",
		afterUpdate(chart) {
			const rankVisible = chart.data.datasets.some((ds, i) => ds.yAxisID === "y" && chart.isDatasetVisible(i));
			const { y, y1 } = chart.options.scales;
			const position = rankVisible ? "right" : "left";
			const values = chart.data.datasets.filter((ds, i) => ds.yAxisID === "y1" && chart.isDatasetVisible(i));
			const title = values.length && values.every(ds => ds.hourlyResources)
				? "Resources / h" : popupState.isVelocityMode ? "Value / h" : "Value";
			if (y.display === rankVisible && y1.position === position && y1.title.text === title) return;
			y1.title.text = title;
			y.display = rankVisible;
			y1.position = position;
			y1.grid.drawOnChartArea = !rankVisible;
			chart.update("none");
		},
	};
}

/** Tooltip number: grouped, at most one decimal, so 605.7 never reads as 605,727. */
function hvTooltipNum(n) {
	return n.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

/** Tooltip label: value plus change from the previous non-null point. */
function hvTooltipLabel(context) {
	let lbl = context.dataset.label ? `${context.dataset.label}: ` : "";
	if (context.parsed.y !== null) lbl += hvTooltipNum(context.parsed.y);
	if (context.dataset.perHour) lbl += " / h";
	if (!popupState.isVelocityMode && context.dataIndex > 0) {
		const values = context.dataset.comparisonData || context.dataset.data;
		const curr = values[context.dataIndex];
		let prev = null;
		for (let i = context.dataIndex - 1; i >= 0; i--) {
			if (values[i] != null) {
				prev = values[i];
				break;
			}
		}
		if (prev != null && curr != null) {
			const d = curr - prev;
			if (Math.abs(d) >= 0.05) lbl += ` (${d > 0 ? "+" : ""}${hvTooltipNum(d)})`;
		}
	}
	return lbl;
}

/** Point labels: "dd/mm" for intervals of a day or more, "dd/mm hh:mm" otherwise. */
function hvPointLabel(timestamp, filter) {
	const d = new Date(timestamp);
	const dd = String(d.getDate()).padStart(2, "0");
	const mm = String(d.getMonth() + 1).padStart(2, "0");
	if ((GRAPH_INTERVALS[filter] || 0) >= GRAPH_INTERVALS["24h"]) return `${dd}/${mm}`;
	return `${dd}/${mm} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Chart.js options for the history chart. */
function hvChartOptions(tokens, savedZoom) {
	const velocity = popupState.isVelocityMode;
	const font = { family: tokens.fontNum, size: 11 };
	const axisTitle = (text) => ({ display: true, text, color: tokens.muted, font });
	return {
		events: ["mousemove", "mouseout", "click", "touchstart", "touchmove", "mousedown", "mouseup"],
		responsive: true,
		maintainAspectRatio: false,
		animation: reducedMotion() ? false : { duration: 220 },
		interaction: { mode: "index", intersect: false },
		plugins: {
			legend: { display: false },
			tooltip: {
				backgroundColor: tokens.tooltipBg,
				titleColor: tokens.text,
				bodyColor: tokens.text,
				borderColor: tokens.grid,
				borderWidth: 1,
				padding: 10,
				cornerRadius: 8,
				boxPadding: 4,
				usePointStyle: true,
				titleFont: { ...font, weight: "600" },
				bodyFont: font,
				callbacks: { label: hvTooltipLabel },
			},
		},
		scales: {
			y: {
				reverse: !velocity,
				position: "left",
				grid: { color: tokens.grid },
				border: { display: false },
				ticks: { color: tokens.tick, font },
				title: axisTitle(velocity ? "Rank Δ / h" : "Rank"),
			},
			y1: {
				reverse: false,
				position: "right",
				grid: { drawOnChartArea: false },
				border: { display: false },
				ticks: { color: tokens.tick, font, callback: hvCompactTick },
				title: axisTitle(velocity ? "Value / h" : "Value"),
			},
			x: {
				min: savedZoom.min,
				max: savedZoom.max,
				grid: { color: tokens.grid },
				border: { display: false },
				ticks: { maxTicksLimit: 8, maxRotation: 0, minRotation: 0, autoSkipPadding: 20, color: tokens.tick, font },
			},
		},
		elements: {
			point: { radius: 0, hoverRadius: 4, hoverBorderWidth: 2 },
			line: { borderWidth: 1.75, tension: 0.4, cubicInterpolationMode: "monotone" },
		},
	};
}
