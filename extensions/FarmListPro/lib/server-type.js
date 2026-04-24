// Detect server type ('3-tribe' | '5-tribe' | '6-tribe') by scanning the
// page DOM (content-script context) or via /statistics/general fetch
// (service-worker / background context).
//
// Port of OasisCalc/utils.js:detectServerTypeFromDOM + detectServerTypeFromStats.
// Tribe IDs in the wild:
//   1 Roman, 2 Teuton, 3 Gaul  → always present
//   6 Egyptian, 7 Hun          → 5-tribe+
//   8 Spartan                  → 6-tribe

export function tribeNameFromId(id) {
	return { 1: 'roman', 2: 'teuton', 3: 'gaul', 6: 'egyptian', 7: 'hun', 8: 'spartan' }[id] || null;
}

export function serverTypeFromMaxTribe(maxTribe) {
	if (maxTribe >= 8) return '6-tribe';
	if (maxTribe > 3) return '5-tribe';
	if (maxTribe > 0) return '3-tribe';
	return null;
}

// DOM-based detection (use from content scripts running on any Travian page).
export function detectServerTypeFromDOM(doc = document) {
	let maxTribe = 0;
	doc.querySelectorAll('[class*="tribe"]').forEach(el => {
		const m = el.className.match(/tribe(\d+)/);
		if (m) maxTribe = Math.max(maxTribe, parseInt(m[1], 10));
	});
	if (maxTribe <= 3) {
		doc.querySelectorAll('script:not([src])').forEach(script => {
			for (const m of script.textContent.matchAll(/["']?tribeId["']?\s*[:=]\s*(\d)/g)) {
				maxTribe = Math.max(maxTribe, parseInt(m[1], 10));
			}
		});
	}
	return serverTypeFromMaxTribe(maxTribe);
}

// Regex-based detection from raw HTML (service-worker safe, no DOMParser).
export function detectServerTypeFromHtml(html) {
	if (!html) return null;
	let maxTribe = 0;
	for (const m of html.matchAll(/tribe(\d+)/g)) {
		const n = parseInt(m[1], 10);
		if (Number.isFinite(n)) maxTribe = Math.max(maxTribe, n);
	}
	if (maxTribe <= 3) {
		for (const m of html.matchAll(/["']?tribeId["']?\s*[:=]\s*(\d)/g)) {
			maxTribe = Math.max(maxTribe, parseInt(m[1], 10));
		}
	}
	return serverTypeFromMaxTribe(maxTribe);
}

// Service-worker / dashboard: fetch the stats page and detect from its HTML.
// Caller supplies the origin because we don't have one in the SW context.
export async function fetchServerType(origin) {
	try {
		const res = await fetch(`${origin}/statistics/general`, { credentials: 'include' });
		if (!res.ok) return null;
		const html = await res.text();
		return detectServerTypeFromHtml(html);
	} catch {
		return null;
	}
}
