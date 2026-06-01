// background.js

// Chrome/Firefox cross-browser shim: Chrome lacks the `browser` global
const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef

let tabQueue = [];
let totalVillages = 0;
let processedCount = 0;
let activeTabs = new Set();
let getterTabId = null;
let openInBackground = false;

let currentRunId = 0;
let ghostTabs = new Set();

// FarmList Pro's extension ID (derived from its unpacked load path). It must
// list this extension's ID in its manifest's externally_connectable.ids.
const FARMLISTPRO_ID = "hccbpmpcggoclmglgaejamohgdfebmao";

browser.storage.local.get(["queueState"]).then(restoreState);

function restoreState(data) {
	if (data.queueState) {
		tabQueue = data.queueState.tabQueue || [];
		totalVillages = data.queueState.totalVillages || 0;
		processedCount = data.queueState.processedCount || 0;
		getterTabId = data.queueState.getterTabId || null;
		openInBackground = !!data.queueState.openInBackground;
		activeTabs.clear();
		ghostTabs.clear();
	}
}

function saveState() {
	browser.storage.local
		.set({
			queueState: {
				tabQueue: tabQueue,
				totalVillages: totalVillages,
				processedCount: processedCount,
				getterTabId: getterTabId,
				openInBackground: openInBackground,
			},
		})
		.catch(() => {});
}

// Injected into a rendered rally-point farm-list page to read the player's
// villages and farm lists (with each list's owning village, pulled from the
// React fiber). Runs in the page so the React-rendered list DOM is present.
function scrapeFarmListsFromDOM() {
	const clean = (s) =>
		(s || "").replace(/[‪-‮⁦-⁩‎‏]/g, "").replace(/\s+/g, " ").trim();
	const villages = {};
	document.querySelectorAll('[data-sortid^="village"][data-did]').forEach((v) => {
		const did = v.dataset.did;
		if (did && !villages[did]) villages[did] = { did, name: clean(v.textContent).slice(0, 30) };
	});
	const lists = [];
	document.querySelectorAll(".farmListWrapper").forEach((w) => {
		const id = w.querySelector("input[data-farm-list-id]")?.getAttribute("data-farm-list-id");
		const name = clean(w.querySelector(".farmListName")?.textContent);
		let villageDid = null;
		const fk = Object.keys(w).find((k) => k.startsWith("__reactFiber$"));
		if (fk) {
			let f = w[fk];
			for (let i = 0; i < 30 && f; i++) {
				const p = f.memoizedProps;
				if (p && typeof p === "object") {
					for (const val of Object.values(p)) {
						if (val && typeof val === "object" && val.ownerVillage && val.id) {
							villageDid = String(val.ownerVillage.id);
							break;
						}
					}
				}
				if (villageDid) break;
				f = f.return;
			}
		}
		if (id) lists.push({ id, name, villageDid });
	});
	return { villages: Object.values(villages), lists };
}

// Open the rally-point farm-list page in a background tab, wait for the React
// widget to render, scrape villages + lists, then close it.
async function fetchFarmLists(host) {
	if (!host) return { ok: false, error: "No server host." };
	const tab = await browser.tabs.create({
		url: `https://${host}/build.php?gid=16&tt=99`,
		active: false,
	});
	try {
		for (let i = 0; i < 20; i++) {
			await new Promise((r) => setTimeout(r, Math.round(400 * (0.7 + Math.random() * 0.8))));
			try {
				const [{ result }] = await browser.scripting.executeScript({
					target: { tabId: tab.id },
					func: scrapeFarmListsFromDOM,
				});
				if (result && (result.villages.length || result.lists.length)) {
					return { ok: true, villages: result.villages, lists: result.lists };
				}
			} catch (e) {
				void e;
			}
		}
		return { ok: false, error: "No farm lists found (is the rally point built?)." };
	} finally {
		browser.tabs.remove(tab.id).catch(() => {});
	}
}

browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
	if (msg.type === "GET_FARM_LISTS") {
		fetchFarmLists(msg.host)
			.then((res) => sendResponse(res))
			.catch((err) => sendResponse({ ok: false, error: err?.message || "failed" }));
		return true; // async sendResponse
	}

	switch (msg.type) {
		case "START_QUEUE":
			currentRunId++;
			if (spawnTimer !== null) {
				clearTimeout(spawnTimer);
				spawnTimer = null;
			}
			tabQueue = msg.urls || [];
			totalVillages = tabQueue.length;
			processedCount = 0;

			activeTabs.forEach((id) => {
				if (typeof id === "number") browser.tabs.remove(id).catch(() => {});
			});
			activeTabs.clear();
			ghostTabs.clear();

			openInBackground = !!msg.openInBackground;

			if (sender.tab && sender.tab.id) {
				getterTabId = sender.tab.id;
			}

			saveState();

			streamQueue();
			break;

		case "STOP_QUEUE":
			currentRunId++;
			if (spawnTimer !== null) {
				clearTimeout(spawnTimer);
				spawnTimer = null;
			}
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

		case "FARM_TAB_DONE": {
			// farm_adder finished with this tile — close it after a short, jittered
			// pause. onRemoved advances the open queue to the next village.
			const doneId = sender.tab?.id;
			if (typeof doneId === "number") {
				setTimeout(
					() => browser.tabs.remove(doneId).catch(() => {}),
					Math.round(900 * (0.7 + Math.random() * 0.8)),
				);
			}
			break;
		}

		case "SEND_TO_FARMLIST": {
			const getterTab = sender.tab?.id;
			const reply = (payload) => {
				if (getterTab) {
					browser.tabs
						.sendMessage(getterTab, { type: "FARMLIST_RESULT", ...payload })
						.catch(() => {});
				}
			};
			browser.runtime
				.sendMessage(FARMLISTPRO_ID, {
					type: "flp:importTargets",
					host: msg.host,
					targets: msg.targets || [],
				})
				.then((res) => reply({ ok: !!res?.ok, res }))
				.catch((err) =>
					reply({ ok: false, error: err?.message || "FarmList Pro not reachable" }),
				);
			break;
		}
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

const SPAWN_DELAY_MS = 300;
let spawnTimer = null;

function streamQueue() {
	updateGetterUI();

	if (spawnTimer !== null) return;
	if (tabQueue.length === 0) return;

	spawnNextTab();
	scheduleNextSpawn();
}

function scheduleNextSpawn() {
	if (spawnTimer !== null) return;
	if (tabQueue.length === 0) return;

	spawnTimer = setTimeout(() => {
		spawnTimer = null;
		if (tabQueue.length === 0) return;
		spawnNextTab();
		scheduleNextSpawn();
	}, Math.round(SPAWN_DELAY_MS * (0.7 + Math.random() * 0.8)));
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
		.create({ url, active: !openInBackground })
		.then((tab) => {
			if (currentRunId !== capturedRunId) {
				tab?.id && browser.tabs.remove(tab.id).catch(() => {});
				return;
			}

			activeTabs.delete(placeholderId);
			if (tab?.id) {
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
