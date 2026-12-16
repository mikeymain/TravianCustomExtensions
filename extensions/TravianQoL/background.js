// Background worker for TravianQoL features that need privileged APIs
// (chrome.tabs.create, chrome.contextMenus) — these can't be called from a
// content script.
//
// Two responsibilities:
//   1. open background tabs on request from the report-opener feature.
//   2. own the "Calculate Troops Needed" context menu for loot-calc, and
//      forward the click to the active tab as an OPEN_CALCULATOR message.
//
// Both feature-specific code paths early-return when the feature is
// disabled in chrome.storage.sync, so the QoL toggle in the options page
// is the single source of truth.

const ENABLED_KEY = 'travianQoL.enabled';
const CONTEXT_MENU_ID = 'travianqol-loot-calc';

function isFeatureEnabled(id) {
	return new Promise((resolve) => {
		chrome.storage.sync.get([ENABLED_KEY], (res) => {
			const map = res[ENABLED_KEY] || {};
			// Default is enabled — matches the loader in content.js.
			resolve(map[id] !== false);
		});
	});
}

// --- report-opener: open a list of URLs as background tabs ---
// --- loot-calc: forward OPEN_CALCULATOR with the selection text ---
// Only Travian pages are opened, and only for this extension's own scripts.
const isTravianUrl = (url) => {
	try {
		const { protocol, hostname } = new URL(url);
		return /^https?:$/.test(protocol) && /(^|\.)travian\.[a-z.]+$/i.test(hostname);
	} catch {
		return false;
	}
};
// travAlarm's fixed extension id (from the key in its manifest).
const TRAVALARM_ID = 'ebkjalailcfpfhddfnlapiadnllnncch';
const MAX_FARM_INTERVAL_MS = 1440 * 60000;
chrome.runtime.onMessage.addListener((request, sender) => {
	if (!request || sender.id !== chrome.runtime.id) return;
	if (request.action === 'qol_farm_started' && Array.isArray(request.intervals)) {
		// Restart travAlarm Farm List cards with the same period; ignore when it is not installed.
		const intervals = request.intervals.filter((ms) => Number.isFinite(ms) && ms > 0 && ms <= MAX_FARM_INTERVAL_MS);
		if (!intervals.length || !Number.isFinite(request.at)) return;
		chrome.runtime.sendMessage(TRAVALARM_ID, { type: 'FARM_LISTS_STARTED', intervals, at: request.at })
			.catch(() => {});
		return;
	}
	if (request.action === 'qol_open_tabs' && Array.isArray(request.urls)) {
		request.urls.filter(isTravianUrl).forEach((url, index) => {
			const open = () => chrome.tabs.create({ url, active: false });
			if (request.farmTargets && index > 0) setTimeout(open, index * 180);
			else open();
		});
	}
});

// --- Context menu lifecycle ---
// Re-creating on every install/update is the safe pattern (contextMenus.create
// throws if the id already exists, so we remove-then-add). We do NOT condition
// menu existence on the feature toggle — toggling would require listening to
// storage changes here, and the click handler already gates on the toggle.
function installContextMenu() {
	chrome.contextMenus.removeAll(() => {
		chrome.contextMenus.create({
			id: CONTEXT_MENU_ID,
			title: 'Calculate Troops Needed',
			contexts: ['selection'],
		});
	});
}
chrome.runtime.onInstalled.addListener(installContextMenu);
chrome.runtime.onStartup.addListener(installContextMenu);

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
	if (info.menuItemId !== CONTEXT_MENU_ID) return;
	if (!(await isFeatureEnabled('loot-calc'))) return;
	if (!tab || !tab.id) return;
	chrome.tabs
		.sendMessage(tab.id, { type: 'OPEN_CALCULATOR', selection: info.selectionText })
		.catch(() => {
			// Content script not loaded on this page (e.g. chrome://new-tab) — ignore.
		});
});

// --- farmlist-start-reorder: learn the Start API format ---
// When the content script lets the first Start click through, we observe
// the request via chrome.webRequest, extract the endpoint and payload
// structure, and store it for future intercepts.
const START_FORMAT_KEY = 'travianQoL.startApiFormat.v3';
const START_LEARN_WINDOW_MS = 10000;
// Request headers the game's own API client sets; replayed as-is.
const START_HEADER_ALLOW = /^(x-|accept$)/i;
// { tabId, lists: Map<listId, Set<slotId>>, until } while a learning click
// is pending.
let startLearning = null;
// requestId of the learned send request, to attach its headers.
let startLearnedRequestId = null;

chrome.runtime.onMessage.addListener((request, sender) => {
	if (!request || sender.id !== chrome.runtime.id) return;
	if (request.action !== 'qol_start_learn' || sender.tab?.id == null) return;
	const lists = Array.isArray(request.lists) ? request.lists : [];
	const valid = lists.filter(
		(l) => l && l.listId != null && Array.isArray(l.slotIds) && l.slotIds.length,
	);
	if (!valid.length || valid.length !== lists.length) return;
	startLearning = {
		tabId: sender.tab.id,
		lists: new Map(valid.map((l) => [String(l.listId), new Set(l.slotIds.map(String))])),
		until: Date.now() + START_LEARN_WINDOW_MS,
	};
});

// Each list entry must hold exactly the slots shown for the list the user
// clicked Start (or Start all) on; any other POST is ignored.
function matchesLearnList(entry) {
	if (!entry || typeof entry !== 'object' || entry.id == null) return false;
	const slots = startLearning.lists.get(String(entry.id));
	const arr = entry.targets;
	if (!slots || !Array.isArray(arr) || arr.length !== slots.size) return false;
	return arr.every((id) => slots.has(String(id)));
}

// The game's send request:
//   POST /api/v1/farm-list/send
//   {"action":"farmList","lists":[{"id":<listId>,"targets":[<slotId>, ...]}]}
// Returns { url, bodyTemplate, listTemplate } or null.
function extractStartFormat(url, body) {
	if (!body || typeof body !== 'object' || !Array.isArray(body.lists)) return null;
	if (body.lists.length !== startLearning.lists.size) return null;
	if (!body.lists.every(matchesLearnList)) return null;
	const ids = new Set(body.lists.map((e) => String(e.id)));
	if (ids.size !== body.lists.length) return null;
	const { lists, ...bodyTemplate } = body;
	const { targets, id, ...listTemplate } = body.lists[0];
	return { url, bodyTemplate, listTemplate };
}

if (chrome.webRequest) {
	const TRAVIAN_URLS = [
		'*://*.travian.com/*',
		'*://*.travian.de/*',
		'*://*.travian.co.uk/*',
		'*://*.travian.us/*',
		'*://*.travian.net/*',
		'*://*.travian.fr/*',
		'*://*.travian.it/*',
		'*://*.travian.cz/*',
		'*://*.travian.pl/*',
		'*://*.travian.ru/*',
		'*://*.travian.tr/*',
		'*://*.travian.ae/*',
	];
	chrome.webRequest.onBeforeRequest.addListener(
		(details) => {
			if (!startLearning) return;
			if (Date.now() > startLearning.until) {
				startLearning = null;
				return;
			}
			if (details.tabId !== startLearning.tabId) return;
			if (details.method !== 'POST') return;
			if (!details.requestBody?.raw?.length) return;

			let body;
			try {
				const decoder = new TextDecoder();
				const text = details.requestBody.raw
					.map((r) => decoder.decode(new Uint8Array(r.bytes)))
					.join('');
				body = JSON.parse(text);
			} catch {
				return;
			}

			const format = extractStartFormat(details.url, body);
			if (!format) return;
			chrome.storage.local.set({ [START_FORMAT_KEY]: format });
			startLearnedRequestId = details.requestId;
			startLearning = null;
		},
		{ urls: TRAVIAN_URLS },
		['requestBody'],
	);

	// Copy the game's API headers (e.g. X-Version) onto the learned format.
	chrome.webRequest.onBeforeSendHeaders.addListener(
		(details) => {
			if (!startLearnedRequestId || details.requestId !== startLearnedRequestId) return;
			startLearnedRequestId = null;
			const headers = {};
			for (const h of details.requestHeaders || []) {
				if (START_HEADER_ALLOW.test(h.name) && typeof h.value === 'string') headers[h.name] = h.value;
			}
			chrome.storage.local.get(START_FORMAT_KEY, (res) => {
				const format = res[START_FORMAT_KEY];
				if (!format || format.url !== details.url) return;
				chrome.storage.local.set({ [START_FORMAT_KEY]: { ...format, headers } });
			});
		},
		{ urls: TRAVIAN_URLS },
		['requestHeaders'],
	);
}
