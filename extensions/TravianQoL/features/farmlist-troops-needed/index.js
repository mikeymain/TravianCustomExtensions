// Farm list troops needed. Under each farm list header: an interval input
// (minutes between list starts) and a Tournament Square level input, then the
// troops the list's enabled slots need so every start finds them at home.
//
// Compliance note: pure read + DOM annotation. No clicks, no fetches.
(function () {
	const STORE_KEY = 'travianQoL.troopsNeeded';
	const PANEL_CLASS = 'tqol-troops-needed';
	const DEFAULT_INTERVAL_MIN = 10;
	const SCAN_DELAY_MS = 300;

	// { intervals: { 'host|listId': minutes }, ts: { host: level } }
	let settings = { intervals: {}, ts: {} };
	let loaded = false;
	let observer = null;
	let scanTimer = null;
	const added = new Set();

	const core = () => window.TravianQoLTroopsNeeded;
	const isFarmListPage = () =>
		/^\/(build\.php|building)$/.test(location.pathname) && /\btt=99\b/.test(location.search);
	const host = () => location.hostname;

	function save() {
		chrome.storage.local.set({ [STORE_KEY]: settings });
	}

	function clampInt(value, min, max, fallback) {
		const n = parseInt(value, 10);
		return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
	}

	function numberInput(label, value, min, max, onChange) {
		const wrap = document.createElement('label');
		wrap.style.cssText = 'display:inline-flex;align-items:center;gap:4px;margin-right:10px';
		const input = document.createElement('input');
		input.type = 'number';
		input.min = String(min);
		input.max = String(max);
		input.value = String(value);
		input.style.cssText = 'width:56px';
		input.addEventListener('input', () => onChange(input.value));
		for (const type of ['click', 'mousedown', 'keydown']) input.addEventListener(type, (e) => e.stopPropagation());
		wrap.append(label, input);
		return wrap;
	}

	function createPanel(wrapper, listKey) {
		const panel = document.createElement('div');
		panel.className = PANEL_CLASS;
		panel.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;padding:4px 8px;font-size:12px';
		const interval = numberInput('Every (min)', settings.intervals[listKey] ?? DEFAULT_INTERVAL_MIN, 1, 1440, (v) => {
			settings = { ...settings, intervals: { ...settings.intervals, [listKey]: clampInt(v, 1, 1440, DEFAULT_INTERVAL_MIN) } };
			save();
			renderPanel(wrapper, panel);
		});
		const ts = numberInput('TS', settings.ts[host()] ?? 0, 0, 20, (v) => {
			settings = { ...settings, ts: { ...settings.ts, [host()]: clampInt(v, 0, 20, 0) } };
			save();
			scheduleScan();
		});
		const result = document.createElement('span');
		result.className = `${PANEL_CLASS}-result`;
		result.style.cssText = 'display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px 10px';
		panel.append(interval, ts, result);
		const header = wrapper.querySelector(':scope > .farmListHeader');
		if (header) header.after(panel);
		else wrapper.prepend(panel);
		added.add(panel);
		return panel;
	}

	function renderPanel(wrapper, panel) {
		const listKey = panel.dataset.listKey;
		const result = panel.querySelector(`.${PANEL_CLASS}-result`);
		const rows = wrapper.querySelectorAll('table.slots tr.slot');
		if (!rows.length) {
			result.textContent = '';
			return;
		}
		const needs = core().listNeeds(rows, {
			intervalMin: settings.intervals[listKey] ?? DEFAULT_INTERVAL_MIN,
			troopSpeed: core().serverTroopSpeed(host()),
			tsLevel: settings.ts[host()] ?? 0,
		});
		const parts = needs.units.map(({ tribe, t, count }) => {
			const span = document.createElement('span');
			span.style.cssText = 'display:inline-flex;align-items:center;gap:3px';
			const icon = document.createElement('i');
			icon.className = `unit_small tribe${tribe} t${t}`;
			const value = document.createElement('b');
			value.textContent = count.toLocaleString();
			span.append(icon, value);
			return span;
		});
		const trip = document.createElement('span');
		trip.textContent = `Longest round trip ${core().fmtDuration(needs.longest)}`;
		parts.push(trip);
		if (needs.skipped) {
			const skipped = document.createElement('span');
			skipped.style.color = '#e05555';
			skipped.textContent = `${needs.skipped} slot${needs.skipped === 1 ? '' : 's'} not counted`;
			parts.push(skipped);
		}
		const signature = JSON.stringify([needs, settings.intervals[listKey], settings.ts[host()]]);
		if (panel.dataset.signature === signature) return;
		panel.dataset.signature = signature;
		result.replaceChildren(...parts);
	}

	function scan() {
		if (!loaded || !core()) return;
		const wrappers = document.querySelectorAll('.farmListWrapper');
		wrappers.forEach((wrapper, index) => {
			const listId = wrapper.querySelector('input[data-farm-list-id]')?.dataset.farmListId;
			const listKey = `${host()}|${listId ?? `#${index}`}`;
			let panel = wrapper.querySelector(`:scope > .${PANEL_CLASS}`);
			if (!panel) {
				if (!wrapper.querySelector('table.slots tr.slot')) return; // collapsed list
				panel = createPanel(wrapper, listKey);
			}
			panel.dataset.listKey = listKey;
			renderPanel(wrapper, panel);
		});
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
		description: 'Troops each farm list needs to start every N minutes, from the slowest unit of each slot.',
		init() {
			if (!isFarmListPage()) return;
			chrome.storage.local.get([STORE_KEY], (res) => {
				const stored = res?.[STORE_KEY] || {};
				settings = { intervals: stored.intervals || {}, ts: stored.ts || {} };
				loaded = true;
				scan();
			});
			observer = new MutationObserver((mutations) => {
				// Ignore changes inside our own panels.
				if (mutations.every((m) => m.target.closest?.(`.${PANEL_CLASS}`))) return;
				scheduleScan();
			});
			observer.observe(document.getElementById('content') || document.body, { childList: true, subtree: true });
		},
		destroy() {
			observer?.disconnect();
			observer = null;
			clearTimeout(scanTimer);
			scanTimer = null;
			added.forEach((el) => el.remove());
			added.clear();
			loaded = false;
		},
	});
})();
