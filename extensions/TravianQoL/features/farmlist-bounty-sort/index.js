// Farm-list bounty sort.
// When the user picks "By bounty" from Travian's sort menu, we enter a
// persistent "bounty mode" that sorts every farm list on the page by:
//   * Last raid bounty, DESCENDING (most profitable targets first).
//   * Distance from the sending village, ASCENDING, as a tie-breaker.
//
// Mode persistence is important because Travian's React tree re-renders the
// slot rows in response to all sorts of unrelated actions (opening a context
// menu, navigating between lists, periodic refreshes) and each re-render
// reverts row order back to React's own state. A single sort-on-click is not
// enough — we install a MutationObserver per tbody that re-applies the sort
// whenever the rows reorder, for as long as bounty mode is active. Picking
// any other sort (a column header, a non-bounty option in the lastRaid
// menu) turns the mode off. The active flag is stored in chrome.storage.local
// so it survives page navigation within the same Chrome profile.
//
// Compliance note: we only reorder existing <tr> elements inside the page's
// own table. No raids are sent, no events are dispatched to game endpoints,
// no timers run. Equivalent to the user clicking column headers manually.
(function () {
	const STATE_KEY = 'travianQoL.bountySort.active';
	let active = false;
	let applying = false; // re-entry guard for our own appendChild calls
	let clickHandler = null;
	let storageListener = null;
	const observedTables = new WeakSet();

	function parseNum(text) {
		if (!text) return NaN;
		// Strip Travian's invisible bidi markers and any non-numeric formatting
		// (commas, dots used as thousands separators) so we can compare as ints.
		const cleaned = String(text).replace(/[‪-‮⁦-⁩​-‏]/g, '').replace(/[^\d.-]/g, '');
		return cleaned ? parseFloat(cleaned) : NaN;
	}

	function readRow(slot) {
		const bounty = parseNum(slot.querySelector('.lastRaidBounty .value')?.textContent);
		// The .distance cell holds the number in a plain <span> with no class,
		// not a .value span like the bounty cells do. Read the cell text
		// directly to stay robust to either layout.
		const distance = parseNum(
			slot.querySelector('.distance .value')?.textContent ??
				slot.querySelector('.distance')?.textContent,
		);
		return { bounty, distance };
	}

	function sortTable(table) {
		const tbody = table.querySelector('tbody');
		if (!tbody) return;
		const rows = [...tbody.querySelectorAll(':scope > tr.slot')];
		if (rows.length < 2) return;
		const rowData = rows.map((row) => ({ row, ...readRow(row) }));
		// Quick check: if the rows are already in the desired order, skip the
		// appendChild loop entirely. Avoids triggering our own observer.
		const sorted = rowData.slice().sort((a, b) => {
			const aB = Number.isFinite(a.bounty) ? a.bounty : -Infinity;
			const bB = Number.isFinite(b.bounty) ? b.bounty : -Infinity;
			if (aB !== bB) return bB - aB;
			const aD = Number.isFinite(a.distance) ? a.distance : Infinity;
			const bD = Number.isFinite(b.distance) ? b.distance : Infinity;
			return aD - bD;
		});
		let identical = true;
		for (let i = 0; i < sorted.length; i++) {
			if (sorted[i].row !== rowData[i].row) { identical = false; break; }
		}
		if (identical) return;
		for (const { row } of sorted) tbody.appendChild(row);
		// The "Add target" row and any other non-.slot trailing row belong
		// at the very bottom of the list — our loop above would otherwise
		// push them above the sorted slots.
		const trailing = tbody.querySelectorAll(':scope > tr:not(.slot)');
		for (const t of trailing) tbody.appendChild(t);
	}

	function sortAll() {
		if (applying) return;
		applying = true;
		try {
			for (const t of document.querySelectorAll('table.slots')) sortTable(t);
		} finally {
			applying = false;
		}
		ensureObservers();
	}

	function ensureObservers() {
		// One MutationObserver per <tbody>: when the rows reorder (Travian
		// re-render, native sort, etc.), re-apply our preferred order. Guarded
		// by `applying` so our own appendChild burst doesn't recurse.
		for (const table of document.querySelectorAll('table.slots')) {
			if (observedTables.has(table)) continue;
			const tbody = table.querySelector('tbody');
			if (!tbody) continue;
			const obs = new MutationObserver(() => {
				if (!active || applying) return;
				// Defer slightly so we sort the FINAL post-mutation order,
				// not an intermediate one.
				Promise.resolve().then(() => {
					if (active && !applying) {
						applying = true;
						try { sortTable(table); } finally { applying = false; }
					}
				});
			});
			obs.observe(tbody, { childList: true });
			observedTables.add(table);
		}
	}

	function setActive(value) {
		if (active === value) return;
		active = value;
		chrome.storage.local.set({ [STATE_KEY]: value });
		if (value) sortAll();
	}

	function classifySortClick(ev) {
		// Returns 'bounty' if the click activates bounty sort, 'other' if it
		// activates any other sort (which should turn bounty mode off), or
		// null if the click is unrelated to sorting.
		// 1) A click on a sortable column header → some other sort is active.
		const sortableTh = ev.target.closest('th.sortable');
		if (sortableTh) return 'other';
		// 2) A click on the .sorting link inside th.lastRaid alone does NOT
		//    confirm bounty — it opens the menu. We wait for the menu option.
		// 3) A click on a menu option / button that mentions "bounty".
		const candidate = ev.target.closest('a, button, li, [role="menuitem"], [class*="dropdown"] *, [class*="menu"] *');
		if (!candidate) return null;
		const text = (candidate.textContent || '').toLowerCase();
		if (!text) return null;
		if (/bounty/.test(text)) return 'bounty';
		// Common non-bounty options in the lastRaid sort dropdown ("Last raid
		// time", "By time", etc.). Treat any sort-menu-shaped click that
		// isn't a bounty pick as turning bounty mode off, but only if the
		// menu actually lives inside or near a farm list.
		if (candidate.closest('.contextMenuWrapper, [class*="contextMenu" i], [class*="dropdown" i], [class*="menu" i]')) {
			if (/(sort|time|raid|name|population|distance|troops)/.test(text)) return 'other';
		}
		return null;
	}

	function onClick(ev) {
		const kind = classifySortClick(ev);
		if (kind === 'bounty') setActive(true);
		else if (kind === 'other') setActive(false);
	}

	window.TravianQoL.register({
		id: 'farmlist-bounty-sort',
		label: 'Farm list bounty sort',
		description: 'When "By bounty" is selected, keeps targets sorted by last bounty descending with distance ascending as a tie-breaker — persistent across page re-renders until another sort is chosen.',
		init() {
			// Page-scope guard: only run on the farm list page.
			const url = location.pathname + location.search;
			const onFarmListUrl = /build\.php/.test(url) && /\btt=99\b/.test(url);
			const hasFarmListDom = document.querySelector('.farmListWrapper, .raidList, [class*="raidList"], [class*="farmList"]') !== null;
			if (!onFarmListUrl && !hasFarmListDom) return;

			if (clickHandler) return;
			clickHandler = onClick;
			document.addEventListener('click', clickHandler, true);

			// Restore the persisted active state and start observing/sorting.
			chrome.storage.local.get([STATE_KEY], (res) => {
				active = !!res[STATE_KEY];
				if (active) sortAll();
				else ensureObservers();
			});

			// Watch for the flag changing in another tab (or via options).
			storageListener = (changes, area) => {
				if (area !== 'local' || !changes[STATE_KEY]) return;
				active = !!changes[STATE_KEY].newValue;
				if (active) sortAll();
			};
			chrome.storage.onChanged.addListener(storageListener);
		},
		destroy() {
			if (clickHandler) {
				document.removeEventListener('click', clickHandler, true);
				clickHandler = null;
			}
			if (storageListener) {
				chrome.storage.onChanged.removeListener(storageListener);
				storageListener = null;
			}
			active = false;
		},
	});
})();
