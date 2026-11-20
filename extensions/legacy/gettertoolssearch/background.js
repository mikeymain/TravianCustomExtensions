// background.js

// Chrome/Firefox cross-browser shim: Chrome lacks the `browser` global
const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef

let tabQueue = [];
let totalVillages = 0;
let processedCount = 0;
let activeTabs = new Set();
let getterTabId = null;
let openInBackground = false;

let concurrencyLimit = 1;
let currentRunId = 0;
let ghostTabs = new Set();

browser.storage.local.get(["queueState"]).then(restoreState);

function restoreState(data) {
	// A Start/Stop handled before this read finished is newer than storage.
	if (currentRunId !== 0) return;
	if (data.queueState) {
		tabQueue = data.queueState.tabQueue || [];
		totalVillages = data.queueState.totalVillages || 0;
		processedCount = data.queueState.processedCount || 0;
		getterTabId = data.queueState.getterTabId || null;
		concurrencyLimit = data.queueState.concurrency || 1;
		openInBackground = !!data.queueState.openInBackground;
		activeTabs.clear();
		ghostTabs.clear();
	}
}

function saveState() {
	browser.storage.local
		.set({
			queueState: {
				tabQueue,
				totalVillages,
				processedCount,
				getterTabId,
				concurrency: concurrencyLimit,
				openInBackground,
			},
		})
		.catch(() => {});
}

browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
	switch (msg.type) {
		case "START_QUEUE":
			currentRunId++;
			tabQueue = msg.urls || [];
			totalVillages = tabQueue.length;
			processedCount = 0;

			activeTabs.forEach((id) => {
				if (typeof id === "number") browser.tabs.remove(id).catch(() => {});
			});
			activeTabs.clear();
			ghostTabs.clear();

			concurrencyLimit = Math.min(15, Math.max(1, parseInt(msg.concurrency, 10) || 1));
			openInBackground = !!msg.openInBackground;

			if (sender.tab?.id) {
				getterTabId = sender.tab.id;
			}

			saveState();

			streamQueue();
			break;

		case "STOP_QUEUE":
			currentRunId++;
			tabQueue = [];
			totalVillages = 0;
			processedCount = 0;

			activeTabs.forEach((id) => {
				if (typeof id === "number") browser.tabs.remove(id).catch(() => {});
			});
			activeTabs.clear();
			ghostTabs.clear();

			saveState();
			updateGetterUI();
			break;
	}
});

browser.tabs.onRemoved.addListener((tabId) => {
	ghostTabs.add(tabId);
	setTimeout(
		() => ghostTabs.delete(tabId),
		Math.round(30000 * (0.7 + Math.random() * 0.8)),
	);

	if (activeTabs.has(tabId)) {
		activeTabs.delete(tabId);
		streamQueue();
	}
});

function streamQueue() {
	updateGetterUI();

	while (activeTabs.size < concurrencyLimit && tabQueue.length > 0) {
		spawnNextTab();
	}
}

function spawnNextTab() {
	if (tabQueue.length === 0) return;

	const url = tabQueue.shift();
	processedCount++;

	const placeholderId = "pending_" + Date.now() + "_" + Math.random();
	activeTabs.add(placeholderId);

	const capturedRunId = currentRunId;

	saveState();

	browser.tabs
		.create({
			url: url,
			active: !openInBackground,
		})
		.then((tab) => {
			if (currentRunId !== capturedRunId) {
				if (tab && tab.id) browser.tabs.remove(tab.id).catch(() => {});
				return;
			}

			activeTabs.delete(placeholderId);
			if (tab && tab.id) {
				if (ghostTabs.has(tab.id)) {
					ghostTabs.delete(tab.id);
					streamQueue();
				} else {
					activeTabs.add(tab.id);
				}
			} else {
				streamQueue();
			}
		})
		.catch(() => {
			if (currentRunId === capturedRunId) {
				activeTabs.delete(placeholderId);
				streamQueue();
			}
		});
}

function updateGetterUI() {
	if (getterTabId) {
		const isDone =
			totalVillages > 0 && tabQueue.length === 0 && activeTabs.size === 0;

		browser.tabs
			.sendMessage(getterTabId, {
				type: "UPDATE_PROGRESS",
				processed: processedCount,
				total: totalVillages,
				done: isDone,
			})
			.catch(() => {});
	}
}
