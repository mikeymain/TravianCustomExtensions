// Start the report opener while the game is still parsing, so "Open Unread"
// appears with "Delete all reports" instead of after the page finishes. The
// main loader skips it if this already started it.
(function () {
	const qol = window.TravianQoL;
	const feature = qol.features.find((entry) => entry.id === 'report-opener');
	if (!feature || !/\/report/.test(location.pathname)) return;

	chrome.storage.sync.get([qol.STORAGE_KEY], (res) => {
		if (chrome.runtime?.lastError || qol.contentStarted) return;
		if (res[qol.STORAGE_KEY]?.[feature.id] === false) return;
		feature.init();
		qol.earlyFeatures = (qol.earlyFeatures || []).concat(feature);
	});
})();
