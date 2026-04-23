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

function parseSidebarVillages(html) {
	// Use a DOMParser (available in service workers as of MV3 in newer Chrome)
	// but fall back to regex scrape if unavailable.
	const entries = [];
	if (typeof DOMParser !== 'undefined') {
		const doc = new DOMParser().parseFromString(html, 'text/html');
		const nodes = doc.querySelectorAll('.villageList .listEntry, #sidebarBoxVillagelist .listEntry');
		for (const n of nodes) {
			const did = n.getAttribute('data-did');
			const text = (n.textContent || '').replace(BIDI_STRIP, '');
			const nameMatch = text.trim().split('\n')[0]?.trim();
			const coordMatch = text.match(/\(\s*(-?\d+)\s*\|\s*(-?\d+)\s*\)/);
			if (did && coordMatch) {
				entries.push({
					id: did,
					name: nameMatch || `village ${did}`,
					x: parseInt(coordMatch[1], 10),
					y: parseInt(coordMatch[2], 10),
					active: n.classList.contains('active'),
				});
			}
		}
		return entries;
	}
	// Regex fallback
	const re = /<div\s+class="listEntry[^"]*"\s+data-did="(\d+)"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/g;
	let m;
	while ((m = re.exec(html)) !== null) {
		const did = m[1];
		const inner = m[2].replace(BIDI_STRIP, '');
		const coord = inner.match(/\(\s*(-?\d+)\s*\|\s*(-?\d+)\s*\)/);
		const nameMatch = inner.match(/>([^<>\n][^<>]*?)</);
		if (did && coord) {
			entries.push({
				id: did,
				name: nameMatch ? nameMatch[1].trim() : `village ${did}`,
				x: parseInt(coord[1], 10),
				y: parseInt(coord[2], 10),
				active: false,
			});
		}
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
				sendResponse({ ok: true, villages, origin });
			} catch (e) {
				sendResponse({ ok: false, error: e.message });
			}
		})();
		return true; // async
	}
});
