// Farm list troops needed: records each farm list slot's troops and distance
// as the Farm List page shows them. The Troops needed settings tab turns them
// into totals per list.
//
// Compliance note: pure read. No clicks, no fetches, nothing added to the page.
(function () {
	const SLOTS_KEY = 'travianQoL.farmSlots';
	const STALE_MS = 30 * 24 * 60 * 60 * 1000; // drop slots not seen for 30 days
	const SCAN_DELAY_MS = 500;

	let slots = {};
	let loaded = false;
	let observer = null;
	let scanTimer = null;

	const core = () => window.TravianQoLTroopsNeeded;
	const isFarmListPage = () =>
		/^\/(build\.php|building)$/.test(location.pathname) && /\btt=99\b/.test(location.search);
	const clean = (text) => String(text ?? '').replace(/[‪-‮‎‏]/g, '').trim();

	function scan() {
		if (!loaded || !core()) return;
		const host = location.hostname;
		const now = Date.now();
		const wrappers = [...document.querySelectorAll('.farmListWrapper')];
		const next = {};
		const shown = new Set(); // list ids whose slots are rendered
		for (const [index, wrapper] of wrappers.entries()) {
			const rows = wrapper.querySelectorAll('table.slots tr.slot');
			if (!rows.length) continue;
			const listName = clean(wrapper.querySelector('.farmListName .name')?.textContent) || null;
			const village = clean(wrapper.closest('.villageWrapper')?.querySelector(':scope > .villageHeader')?.textContent) || null;
			for (const row of rows) {
				const input = row.querySelector('input[data-slot-id]');
				const slotId = input?.dataset.slotId;
				const listId = input?.dataset.farmListId;
				if (!slotId || !listId) continue;
				shown.add(listId);
				next[`${host}|${slotId}`] = { ...core().readSlot(row), listId, list: listName, listIndex: index, village };
			}
		}
		if (!shown.size) return;
		// Keep slots of other servers and of lists not rendered now, unless stale.
		const kept = Object.entries(slots).filter(
			([id, s]) => !(id.startsWith(`${host}|`) && shown.has(s.listId)) && now - (s.seenAt || 0) < STALE_MS,
		);
		const merged = Object.fromEntries(kept);
		for (const [id, s] of Object.entries(next)) {
			const old = slots[id];
			const { seenAt, ...rest } = old || {};
			merged[id] = old && JSON.stringify(rest) === JSON.stringify(s) && now - seenAt < 60 * 60 * 1000
				? old
				: { ...s, seenAt: now };
		}
		if (JSON.stringify(merged) === JSON.stringify(slots)) return;
		slots = merged;
		chrome.storage.local.set({ [SLOTS_KEY]: slots });
	}

	function scheduleScan() {
		if (scanTimer) return;
		scanTimer = setTimeout(() => {
			scanTimer = null;
			scan();
		}, SCAN_DELAY_MS);
	}

	window.TravianQoL.register({
		id: 'farmlist-troops-needed',
		label: 'Farm list troops needed',
		description: 'Records farm list slots for the Troops needed settings tab: troops each list needs to start every N minutes.',
		init() {
			if (!isFarmListPage()) return;
			chrome.storage.local.get([SLOTS_KEY], (res) => {
				slots = res?.[SLOTS_KEY] || {};
				loaded = true;
				scan();
			});
			observer = new MutationObserver(scheduleScan);
			observer.observe(document.getElementById('content') || document.body, { childList: true, subtree: true });
		},
		destroy() {
			observer?.disconnect();
			observer = null;
			clearTimeout(scanTimer);
			scanTimer = null;
			loaded = false;
		},
	});
})();
