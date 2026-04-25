import { fetchTileDetails } from './lib/tile-details.js';
import { fetchServerType } from './lib/server-type.js';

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

// Allow content scripts to read session storage (needed for the rally-point
// troop-fill stash). Default is TRUSTED_CONTEXTS only → content scripts can't read.
try {
	chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });
} catch (e) {
	console.warn('[FarmListPro] could not set session access level:', e);
}

// Hourly BP expiry check — moves targets out of the BP list back into
// whatever routing fits now that protection has ended.
chrome.alarms.create('flp:bpCheck', { periodInMinutes: 60, when: Date.now() + 5000 });

function torusDeltaBg(a, b, mapSize) {
	if (!mapSize || mapSize <= 0) return a - b;
	const span = 2 * mapSize + 1;
	let d = a - b;
	if (d > mapSize) d -= span;
	if (d < -mapSize) d += span;
	return d;
}
function distanceBg(v1, v2, mapSize) {
	const dx = torusDeltaBg(v1.x, v2.x, mapSize);
	const dy = torusDeltaBg(v1.y, v2.y, mapSize);
	return Math.sqrt(dx * dx + dy * dy);
}

async function releaseExpiredBp() {
	const ROOT = 'flp_state_v1';
	const stored = await chrome.storage.local.get(ROOT);
	const st = stored[ROOT];
	if (!st) return;
	const bpList = Object.values(st.lists).find(
		l => l.scope === 'global' && l.kind === 'beginnersProtection'
	);
	if (!bpList) return;
	const now = Date.now();
	const mapSize = st.settings?.mapSize || 200;
	const released = [];
	const stillProtected = [];
	for (const tid of bpList.targetIds) {
		const t = st.targets[tid];
		if (!t) continue;
		if (t.bpEndsAt && t.bpEndsAt <= now) {
			t.bpEndsAt = null;
			t.tags = (t.tags || []).filter(x => x !== 'bp');
			// Route into the global Scout list so the user can verify activity
			// before farming. (Previously routed into distance/oasis directly.)
			const scoutList = Object.values(st.lists).find(
				l => l.scope === 'global' && l.kind === 'scout'
			);
			if (scoutList && !scoutList.targetIds.includes(tid)) scoutList.targetIds.push(tid);
			released.push(tid);
		} else {
			stillProtected.push(tid);
		}
	}
	if (released.length > 0) {
		bpList.targetIds = stillProtected;
		st.meta = st.meta || {};
		st.meta.bpReleasedTodayBadge = [...(st.meta.bpReleasedTodayBadge || []), ...released];
		await chrome.storage.local.set({ [ROOT]: st });
		console.log('[FLP] released from BP:', released);
	}
}

chrome.alarms.onAlarm.addListener(alarm => {
	if (alarm.name === 'flp:bpCheck') releaseExpiredBp();
});

// Injected into a live Travian tab. Reads the sidebar village list from the DOM
// the same way OasisCalc does. Must be a self-contained function (serialized across).
function readSidebarVillagesFromDOM() {
	const BIDI = /[‎‏‪-‮⁦-⁩]/g;

	// Detect the player's tribe by scanning inline scripts for the village's tribeId.
	// Pattern borrowed from OasisCalc/utils.js — scoped to the `"village"` object so
	// we don't accidentally pick up the player's tribeId.
	let tribeId = null;
	for (const script of document.querySelectorAll('script:not([src])')) {
		const text = script.textContent;
		const idx = text.indexOf('"village"');
		if (idx === -1) continue;
		const slice = text.substring(idx, idx + 200);
		const m = slice.match(/["']?tribeId["']?\s*[:=]\s*([1-8])/);
		if (m) { tribeId = Number(m[1]); break; }
	}
	const TRIBE_MAP = { 1: 'roman', 2: 'teuton', 3: 'gaul', 6: 'egyptian', 7: 'hun', 8: 'spartan' };
	const tribe = tribeId ? (TRIBE_MAP[tribeId] || null) : null;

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
			tribe,
		});
	}
	return villages;
}

async function findGameTab() {
	const tabs = await chrome.tabs.query({ url: '*://*.travian.com/*' });
	return tabs[0] || null;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
	if (msg?.type === 'flp:cacheUnitIcons') {
		(async () => {
			const ICON_KEY = 'flp_unit_icons_v1';
			const stored = (await chrome.storage.local.get(ICON_KEY))[ICON_KEY] || {};
			let added = 0;
			for (const { uid, src } of (msg.captures || [])) {
				if (stored[uid]) continue;
				try {
					const res = await fetch(src);
					if (!res.ok) continue;
					const blob = await res.blob();
					const dataUrl = await new Promise((resolve, reject) => {
						const r = new FileReader();
						r.onloadend = () => resolve(r.result);
						r.onerror = reject;
						r.readAsDataURL(blob);
					});
					stored[uid] = dataUrl;
					added++;
				} catch { /* skip */ }
			}
			if (added > 0) {
				await chrome.storage.local.set({ [ICON_KEY]: stored });
				console.log('[FLP] cached', added, 'unit icons; total:', Object.keys(stored).length);
			}
			sendResponse({ ok: true, added, total: Object.keys(stored).length });
		})();
		return true;
	}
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
			const tid = msg.targetId;
			const t = st.targets[tid];
			if (t) {
				const parsed = Date.parse(msg.untilText.replace(/\./g, '-'));
				t.bpEndsAt = Number.isFinite(parsed) ? parsed : Date.now() + 7 * 86400000;
				if (!t.tags.includes('bp')) t.tags.push('bp');

				// Reroute: remove from all non-BP lists (distance buckets, oasis, etc.)
				// and push into the global Beginner's Protection list.
				const bpList = Object.values(st.lists).find(
					l => l.scope === 'global' && l.kind === 'beginnersProtection'
				);
				for (const list of Object.values(st.lists)) {
					if (list === bpList) continue;
					if (list.targetIds.includes(tid)) {
						list.targetIds = list.targetIds.filter(id => id !== tid);
					}
				}
				if (bpList && !bpList.targetIds.includes(tid)) {
					bpList.targetIds.push(tid);
				}
			}
			await chrome.storage.local.set({ [ROOT]: st });
			sendResponse({ ok: true });
		})();
		return true;
	}
	if (msg?.type === 'flp:detectServerType') {
		(async () => {
			const tabs = await chrome.tabs.query({ url: '*://*.travian.com/*' });
			const tab = tabs[0];
			if (!tab) { sendResponse({ ok: false, error: 'No Travian tab open.' }); return; }
			const origin = new URL(tab.url).origin;
			const serverType = await fetchServerType(origin);
			sendResponse({ ok: true, serverType });
		})();
		return true;
	}
	if (msg?.type === 'flp:fetchTileDetails') {
		(async () => {
			const tabs = await chrome.tabs.query({ url: '*://*.travian.com/*' });
			const tab = tabs[0];
			if (!tab) { sendResponse({ ok: false, error: 'No Travian tab open.' }); return; }
			const origin = new URL(tab.url).origin;
			const ROOT = 'flp_state_v1';
			const coords = msg.coords || []; // [{x, y}]
			const results = [];
			for (const { x, y } of coords) {
				const info = await fetchTileDetails(origin, x, y);
				if (info) {
					results.push({ x, y, info });
					// jitter 200-800ms between requests to look human
					await new Promise(r => setTimeout(r, 200 + Math.random() * 600));
				}
			}
			// Apply results to targets
			const st = (await chrome.storage.local.get(ROOT))[ROOT];
			if (st) {
				for (const { x, y, info } of results) {
					const tid = `${x}|${y}`;
					const t = st.targets[tid];
					if (!t) continue;
					if (info.name) t.name = info.name;
					if (info.population != null) {
						t.population = info.population;
						t.populationHistory.push({ at: Date.now(), pop: info.population });
					}
					if (info.tribe) t.tribe = info.tribe;
					if (info.wallLevel != null) t.wallLevel = info.wallLevel;

					// If we learn this is an oasis and the target wasn't tagged as one,
					// reroute: remove from any distance-bucket list, add to per-village oasis lists.
					if (info.isOasis && t.type !== 'oasis') {
						t.type = 'oasis';
						for (const list of Object.values(st.lists)) {
							if (list.kind === 'distance' && list.targetIds.includes(tid)) {
								list.targetIds = list.targetIds.filter(id => id !== tid);
								const oasisList = Object.values(st.lists).find(
									l => l.scope === 'village' && l.villageId === list.villageId && l.kind === 'oasis'
								);
								if (oasisList && !oasisList.targetIds.includes(tid)) {
									oasisList.targetIds.push(tid);
								}
							}
						}
					}
					// Inverse: if we learn this isn't an oasis but it's sitting in oasis lists,
					// move it back to the correct distance bucket for each village.
					if (!info.isOasis && t.type === 'oasis') {
						t.type = 'village';
					}

					// BP / banned routing: both are un-raidable, but different lists.
					if (info.isBp) {
						const isBanned = !!info.bannedPlayer;
						const targetKind = isBanned ? 'banned' : 'beginnersProtection';
						const tag = isBanned ? 'banned' : 'bp';
						if (!t.tags.includes(tag)) t.tags.push(tag);
						if (!isBanned) {
							t.bpEndsAt = info.bpEndsAt || t.bpEndsAt || (Date.now() + 7 * 86400000);
						}
						const targetList = Object.values(st.lists).find(
							l => l.scope === 'global' && l.kind === targetKind
						);
						for (const list of Object.values(st.lists)) {
							if (list === targetList) continue;
							if (list.targetIds.includes(tid)) {
								list.targetIds = list.targetIds.filter(id => id !== tid);
							}
						}
						if (targetList && !targetList.targetIds.includes(tid)) {
							targetList.targetIds.push(tid);
						}
					}
				}
				await chrome.storage.local.set({ [ROOT]: st });
			}
			sendResponse({ ok: true, count: results.length });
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
