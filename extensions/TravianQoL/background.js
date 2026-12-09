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
chrome.runtime.onMessage.addListener((request, sender) => {
	if (!request || sender.id !== chrome.runtime.id) return;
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
const START_FORMAT_KEY = 'travianQoL.startApiFormat.v2';
const START_LEARN_WINDOW_MS = 10000;
// { tabId, slotIds: Set<string>, until } while a learning click is pending.
let startLearning = null;

chrome.runtime.onMessage.addListener((request, sender) => {
	if (!request || sender.id !== chrome.runtime.id) return;
	if (
		request.action === 'qol_start_learn' &&
		sender.tab?.id != null &&
		Array.isArray(request.slotIds) &&
		request.slotIds.length
	) {
		startLearning = {
			tabId: sender.tab.id,
			slotIds: new Set(request.slotIds.map(String)),
			until: Date.now() + START_LEARN_WINDOW_MS,
		};
	}
});

// The slot-ID array must hold exactly the slots the user clicked Start on;
// any other POST (statistics, other tabs) is ignored.
function matchesLearnSlots(arr) {
	if (arr.length !== startLearning.slotIds.size) return false;
	return arr.every((id) => startLearning.slotIds.has(String(id)));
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

			const decoder = new TextDecoder();
			let bodyText;
			try {
				bodyText = details.requestBody.raw
					.map((r) => decoder.decode(new Uint8Array(r.bytes)))
					.join('');
			} catch {
				return;
			}

			let body;
			try {
				body = JSON.parse(bodyText);
			} catch {
				return;
			}

			// Look for an array of numeric IDs — the slot ID list.
			const arrayFields = Object.entries(body).filter(
				([, v]) =>
					Array.isArray(v) &&
					v.length > 0 &&
					v.every(
						(id) =>
							typeof id === 'number' || /^\d+$/.test(String(id)),
					) &&
					matchesLearnSlots(v),
			);
			if (arrayFields.length === 0) return;

			const format = {
				url: details.url,
				bodyTemplate: { ...body },
				slotIdField: arrayFields[0][0],
			};
			delete format.bodyTemplate[format.slotIdField];

			// Identify a list-id field: single numeric value with key
			// containing "list" or "farm".
			const idFields = Object.entries(body).filter(
				([k, v]) =>
					/list|farm/i.test(k) &&
					(typeof v === 'number' || /^\d+$/.test(String(v))),
			);
			if (idFields.length) {
				format.listIdField = idFields[0][0];
				delete format.bodyTemplate[format.listIdField];
			}

			chrome.storage.local.set({ [START_FORMAT_KEY]: format });
			startLearning = null;
		},
		{ urls: TRAVIAN_URLS },
		['requestBody'],
	);
}
