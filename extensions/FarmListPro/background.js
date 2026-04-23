chrome.action.onClicked.addListener(async () => {
	const url = chrome.runtime.getURL('dashboard/dashboard.html');
	const existing = await chrome.tabs.query({ url });
	if (existing.length > 0) {
		await chrome.tabs.update(existing[0].id, { active: true });
		await chrome.windows.update(existing[0].windowId, { focused: true });
		return;
	}
	await chrome.tabs.create({ url });
});

chrome.runtime.onInstalled.addListener(() => {
	console.log('[FarmListPro] installed');
});

// Find a travian.com tab the user is logged into — returns the origin we can fetch from.
async function findGameOrigin() {
	const tabs = await chrome.tabs.query({ url: '*://*.travian.com/*' });
	for (const t of tabs) {
		try { return new URL(t.url).origin; } catch {}
	}
	return null;
}

const BIDI_STRIP = /[‪-‮⁦-⁩‎‏]/g;

// Service workers don't have DOMParser. We parse without it.
// Strategy: locate every `data-did="<digits>"`, then grab a window of HTML after it
// and extract the name (entryName span) + coords (first (x|y) match).
function parseSidebarVillages(html) {
	const entries = [];
	const didRe = /data-did="(\d+)"/g;
	const seen = new Set();
	let m;
	while ((m = didRe.exec(html)) !== null) {
		const did = m[1];
		if (seen.has(did)) continue;
		const windowHtml = html.slice(m.index, m.index + 2000);
		const isVillage = /class="[^"]*village[^"]*"/.test(html.slice(Math.max(0, m.index - 100), m.index + 50));
		if (!isVillage) continue;

		const cleaned = windowHtml.replace(BIDI_STRIP, '');
		const coord = cleaned.match(/\(\s*(-?\d+)\s*\|\s*(-?\d+)\s*\)/);
		if (!coord) continue;

		// Name lives in .entryName or .name — try several patterns, fall back to first text node
		let name = null;
		const nameMatch = cleaned.match(/class="[^"]*(?:entryName|village-name|name)[^"]*"[^>]*>([^<]+)</i);
		if (nameMatch) name = nameMatch[1].trim();
		if (!name) {
			// Fall back: first visible text after stripping tags, before coords
			const beforeCoord = cleaned.slice(0, cleaned.indexOf(coord[0]));
			const text = beforeCoord.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
			const parts = text.split(' ').filter(Boolean);
			name = parts.slice(-3).join(' ') || `village ${did}`;
		}

		entries.push({
			id: did,
			name: name || `village ${did}`,
			x: parseInt(coord[1], 10),
			y: parseInt(coord[2], 10),
			active: /class="[^"]*\bactive\b/.test(html.slice(Math.max(0, m.index - 100), m.index + 50)),
		});
		seen.add(did);
	}
	return entries;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
	if (msg?.type === 'flp:autodiscoverVillages') {
		(async () => {
			const origin = await findGameOrigin();
			if (!origin) { sendResponse({ ok: false, error: 'No Travian tab open — please open any Travian page and try again.' }); return; }
			try {
				const res = await fetch(origin + '/dorf1.php', { credentials: 'include' });
				const html = await res.text();
				if (html.includes('name="login"')) {
					sendResponse({ ok: false, error: 'Not logged in to Travian.' });
					return;
				}
				const villages = parseSidebarVillages(html);
				const didCount = (html.match(/data-did="\d+"/g) || []).length;
				const htmlLen = html.length;
				console.log('[FLP] autodiscover: html=' + htmlLen + ' chars, dids=' + didCount + ', parsed=' + villages.length);
				sendResponse({ ok: true, villages, origin, debug: { didCount, htmlLen } });
			} catch (e) {
				sendResponse({ ok: false, error: e.message });
			}
		})();
		return true; // async
	}
});
