// Read the settings while the game is still parsing. The main loader takes
// over normally if it starts first or the sidebar never appears.
(function () {
	const qol = window.TravianQoL;
	const feature = qol.features.find((entry) => entry.id === 'build-order');
	if (!feature?.isHighlightPage()) return;

	const read = (area, keys) => new Promise((resolve) => {
		area.get(keys, (result) => resolve(chrome.runtime?.lastError ? null : result));
	});
	Promise.all([
		read(chrome.storage.sync, [qol.STORAGE_KEY]),
		read(chrome.storage.local, feature.guideKeys()),
	]).then(([settings, guide]) => {
		if (!settings || !guide || settings[qol.STORAGE_KEY]?.[feature.id] === false || qol.contentStarted) return;

		const observer = new MutationObserver(start);
		function start() {
			if (qol.earlyBuildOrder) return;
			if (!qol.contentStarted && document.body && feature.hasActiveVillage()) {
				observer.disconnect();
				feature.init(guide);
				qol.earlyBuildOrder = feature;
			} else if (qol.contentStarted || document.readyState !== 'loading') {
				observer.disconnect();
			}
		}
		if (document.readyState === 'loading') {
			observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-did'] });
			document.addEventListener('DOMContentLoaded', start, { once: true });
		}
		start();
	}).catch(() => { /* The normal loader will read the settings again. */ });
})();
