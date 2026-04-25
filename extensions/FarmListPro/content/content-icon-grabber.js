// Runs once per Travian page load. Walks every img.unit.uN visible on the
// page, reads its rendered src, and ships it to the service worker for
// caching as a data URL. The dashboard reads from that cache to render
// icons offline at chrome-extension://...
(async () => {
	if (window.__flpIconGrabberRan) return;
	window.__flpIconGrabberRan = true;

	const seen = new Set();
	const captures = [];

	for (const el of document.querySelectorAll('img.unit, i.unit')) {
		const m = el.className.match(/\bu(\d+)\b/);
		if (!m) continue;
		const uid = m[1];
		if (seen.has(uid)) continue;

		// img tag — has direct src
		let src = el.tagName === 'IMG' ? el.src : null;
		// i tag — read background-image from computed style
		if (!src && el.tagName === 'I') {
			const bg = getComputedStyle(el).backgroundImage;
			const urlMatch = bg.match(/url\(["']?(.+?)["']?\)/);
			if (urlMatch) src = urlMatch[1];
		}
		if (!src) continue;
		seen.add(uid);
		captures.push({ uid, src });
	}

	if (captures.length === 0) return;

	chrome.runtime.sendMessage({
		type: 'flp:cacheUnitIcons',
		captures,
	}).catch(() => {});
})();
