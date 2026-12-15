// Map zoom.
// The top navigation Map button opens the map at zoom level 3.
//
// Compliance note: changes the href of the native nav link only. No clicks,
// no network calls, no storage. The original href is kept in this closure and
// restored on destroy.
(function () {
	const MAP_URL = '/map?zoom=3';
	const NAV_MAP_SELECTOR = '#navigation a.map, #navigation a[href^="/karte.php"], #navigation a[href^="/map"]';

	const original = new Map(); // nav link -> original href attribute

	window.TravianQoL.register({
		id: 'map-zoom',
		label: 'Map opens at zoom 3',
		description: 'The navigation Map button opens the map at zoom level 3.',
		init() {
			for (const link of document.querySelectorAll(NAV_MAP_SELECTOR)) {
				if (original.has(link)) continue;
				original.set(link, link.getAttribute('href'));
				link.setAttribute('href', MAP_URL);
			}
		},
		destroy() {
			for (const [link, href] of original) {
				if (href == null) link.removeAttribute('href');
				else link.setAttribute('href', href);
			}
			original.clear();
		},
	});
})();
