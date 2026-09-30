/* global chrome */
/**
 * Publishes Rank Tracker's recent raid-income average to the current Travian
 * origin. Other installed helpers can read this passive summary without access
 * to Rank Tracker's private extension storage.
 */
var RankTrackerRaidIncome = {
	hourlyAverage(history) {
		if (!Array.isArray(history) || history.length < 2) return null;

		let gained = 0;
		let elapsedHours = 0;
		for (let i = 1; i < history.length; i++) {
			const previous = history[i - 1];
			const current = history[i];
			const hours = (current.timestamp - previous.timestamp) / 3_600_000;
			const increase = current.valBounty - previous.valBounty;
			// A negative change is the daily counter reset, not negative income.
			if (!(hours > 0) || !(increase >= 0)) continue;
			gained += increase;
			elapsedHours += hours;
		}
		return elapsedHours > 0 ? gained / elapsedHours : null;
	},
};

(async function publishRaidIncome() {
	const storageKey = `history_${location.origin}`;
	const pageKey = "_rt_ri";

	const publish = async () => {
		const result = await chrome.storage.local.get(storageKey);
		const perHour = RankTrackerRaidIncome.hourlyAverage(result[storageKey]);
		if (perHour == null) {
			localStorage.removeItem(pageKey);
			return;
		}
		localStorage.setItem(
			pageKey,
			JSON.stringify({ perHour, updatedAt: Date.now() }),
		);
	};

	await publish();
	chrome.storage.onChanged.addListener((changes, area) => {
		if (area === "local" && changes[storageKey]) publish();
	});
})();
