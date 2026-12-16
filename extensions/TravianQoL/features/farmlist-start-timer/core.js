// Farm list start timer: pure helpers, shared by the page feature and tests.
(function (root) {
	const DEFAULT_INTERVAL_MIN = 10;
	const MAX_STARTS = 500;

	/** Minutes between starts for one list, from the Troops needed settings. */
	function intervalMs(settings, key) {
		const min = Number(settings?.intervals?.[key]);
		return (Number.isFinite(min) && min > 0 ? min : DEFAULT_INTERVAL_MIN) * 60000;
	}

	/** Records a start time for each key, keeping the newest entries. */
	function recordStarts(starts, keys, now) {
		const next = { ...(starts || {}) };
		for (const key of keys) next[key] = now;
		return Object.fromEntries(
			Object.entries(next).sort((a, b) => b[1] - a[1]).slice(0, MAX_STARTS),
		);
	}

	/** Milliseconds until a list is due; 0 when never started here. */
	function remainingMs(lastStart, interval, now) {
		return Number.isFinite(lastStart) ? Math.max(0, lastStart + interval - now) : 0;
	}

	function formatLeft(ms) {
		const total = Math.ceil(ms / 1000);
		const h = Math.floor(total / 3600);
		const m = Math.floor((total % 3600) / 60);
		const ss = String(total % 60).padStart(2, '0');
		return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
	}

	const api = { intervalMs, recordStarts, remainingMs, formatLeft, DEFAULT_INTERVAL_MIN };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.TravianQoLStartTimer = api;
})(typeof window !== 'undefined' ? window : globalThis);
