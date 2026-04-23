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

// Injected into a live Travian tab. Reads the sidebar village list from the DOM
// the same way OasisCalc does. Must be a self-contained function (serialized across).
function readSidebarVillagesFromDOM() {
	const BIDI = /[‎‏‪-‮⁦-⁩]/g;
	const villages = [];
	const items = document.querySelectorAll(
		'#sidebarBoxVillagelist .listEntry, .villageList .listEntry'
	);
	for (const item of items) {
		const nameEl = item.querySelector('.name') || item;
		let name = (nameEl.innerText || '').trim().split('\n')[0].trim();

		let coordText = item.innerText || '';
		const grid = item.querySelector('.coordinatesGrid');
		if (grid) {
			const x = grid.querySelector('.coordinateX')?.innerText;
			const y = grid.querySelector('.coordinateY')?.innerText;
			if (x && y) coordText = `(${x}|${y})`;
		}
		coordText = coordText.replace(BIDI, '');
		const m = coordText.match(/\(?\s*(-?\d+)\s*[|/]\s*(-?\d+)\s*\)?/);
		if (!m) continue;

		let did = item.getAttribute('data-did')
			|| item.closest('[data-did]')?.getAttribute('data-did');
		if (!did) {
			const href = item.querySelector('a[href]')?.getAttribute('href') || '';
			const hm = href.match(/newdid=(\d+)|\/village\/(\d+)/);
			if (hm) did = hm[1] || hm[2];
		}
		if (!did) continue;

		villages.push({
			id: did,
			name: name.replace(BIDI, '') || `village ${did}`,
			x: parseInt(m[1], 10),
			y: parseInt(m[2], 10),
			active: item.classList.contains('active'),
		});
	}
	return villages;
}

async function findGameTab() {
	const tabs = await chrome.tabs.query({ url: '*://*.travian.com/*' });
	return tabs[0] || null;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
	if (msg?.type === 'flp:raidArmed') {
		// Content script confirms troop field is filled; no-op for now (telemetry hook)
		console.log('[FLP] raid armed on target', msg.targetId, msg.raidId);
		sendResponse({ ok: true });
		return;
	}
	if (msg?.type === 'flp:bpDetected') {
		(async () => {
			const ROOT = 'flp_state_v1';
			const st = (await chrome.storage.local.get(ROOT))[ROOT];
			if (!st) return sendResponse({ ok: false, error: 'no state' });
			const t = st.targets[msg.targetId];
			if (t) {
				const parsed = Date.parse(msg.untilText.replace(/\./g, '-'));
				t.bpEndsAt = Number.isFinite(parsed) ? parsed : Date.now() + 7 * 86400000;
				if (!t.tags.includes('bp')) t.tags.push('bp');
			}
			await chrome.storage.local.set({ [ROOT]: st });
			sendResponse({ ok: true });
		})();
		return true;
	}
	if (msg?.type === 'flp:autodiscoverVillages') {
		(async () => {
			const tab = await findGameTab();
			if (!tab) { sendResponse({ ok: false, error: 'No Travian tab open — please open any Travian page and try again.' }); return; }
			try {
				const [{ result }] = await chrome.scripting.executeScript({
					target: { tabId: tab.id },
					func: readSidebarVillagesFromDOM,
				});
				const origin = new URL(tab.url).origin;
				sendResponse({ ok: true, villages: result || [], origin });
			} catch (e) {
				sendResponse({ ok: false, error: e.message });
			}
		})();
		return true;
	}
});
