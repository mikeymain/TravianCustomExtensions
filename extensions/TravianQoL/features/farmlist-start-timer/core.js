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

	/** Milliseconds until a list is due, negative once overdue; null when never started here. */
	function remainingMs(lastStart, interval, now) {
		return Number.isFinite(lastStart) ? lastStart + interval - now : null;
	}

	/** m:ss or h:mm:ss; overdue time gets a leading minus. */
	function formatLeft(ms) {
		const signed = Math.ceil(ms / 1000);
		const sign = signed < 0 ? '-' : '';
		const total = Math.abs(signed);
		const h = Math.floor(total / 3600);
		const m = Math.floor((total % 3600) / 60);
		const ss = String(total % 60).padStart(2, '0');
		return sign + (h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`);
	}

	const api = { intervalMs, recordStarts, remainingMs, formatLeft, DEFAULT_INTERVAL_MIN };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.TravianQoLStartTimer = api;
})(typeof window !== 'undefined' ? window : globalThis);
