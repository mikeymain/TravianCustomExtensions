export function renderSidebar(app, { onSelectList, onAddVillage, onAutoDiscover, onMultiSelectChange }) {
	app.multiSelectedIds = app.multiSelectedIds || new Set();

	// Reset row-order tracking each render; anchor persists across re-renders.
	app._rowOrder = [];
	app._lastAnchor = app._lastAnchor || null;
	const { state, selectedListId } = app;
	const globalUl = document.getElementById('global-lists');
	const villagesUl = document.getElementById('village-tree');
	globalUl.innerHTML = '';
	villagesUl.innerHTML = '';

	// Global lists (BP only, for now)
	for (const list of Object.values(state.lists).filter(l => l.scope === 'global')) {
		globalUl.appendChild(listRow(list, state, selectedListId, onSelectList, app, onMultiSelectChange));
	}

	// Per-village groups
	const collapsed = loadCollapsed();
	const villages = Object.values(state.villages);
	for (const village of villages) {
		const wrap = document.createElement('li');
		wrap.className = 'village-group';
		const isCollapsed = collapsed.has(village.id);
		if (isCollapsed) wrap.classList.add('collapsed');

		const header = document.createElement('div');
		header.className = 'village-header';
		const caret = document.createElement('span');
		caret.className = 'caret';
		caret.textContent = '▾';
		const label = document.createElement('span');
		label.textContent = village.name + (village.isScouter ? ' ⚑' : '');
		header.appendChild(caret);
		header.appendChild(label);
		header.addEventListener('click', () => {
			wrap.classList.toggle('collapsed');
			if (wrap.classList.contains('collapsed')) collapsed.add(village.id);
			else collapsed.delete(village.id);
			saveCollapsed(collapsed);
		});
		wrap.appendChild(header);

		const inner = document.createElement('ul');
		inner.className = 'village-lists';
		const lists = Object.values(state.lists)
			.filter(l => l.villageId === village.id)
			.sort(listOrder);
		for (const list of lists) {
			inner.appendChild(listRow(list, state, selectedListId, onSelectList, app, onMultiSelectChange));
		}
		wrap.appendChild(inner);
		villagesUl.appendChild(wrap);
	}

	// Auto-discover button
	const autoBtn = document.createElement('li');
	autoBtn.className = 'add-village';
	autoBtn.textContent = '⟳ Auto-discover villages';
	autoBtn.title = 'Fetch your village list from any open Travian tab';
	autoBtn.addEventListener('click', onAutoDiscover);
	villagesUl.appendChild(autoBtn);

	// Manual Add-village
	const addBtn = document.createElement('li');
	addBtn.className = 'add-village';
	addBtn.textContent = '+ Add village manually';
	addBtn.addEventListener('click', onAddVillage);
	villagesUl.appendChild(addBtn);
}

function listRow(list, state, selectedListId, onSelectList, app, onMultiSelectChange) {
	// Track flat visual order for shift-range selection
	app._rowOrder.push(list.id);

	const li = document.createElement('li');
	li.className = 'list-row';
	if (list.id === selectedListId) li.classList.add('active');
	if (app?.multiSelectedIds?.has(list.id)) li.classList.add('multi-selected');

	const checkbox = document.createElement('input');
	checkbox.type = 'checkbox';
	checkbox.className = 'list-checkbox';
	checkbox.checked = !!app?.multiSelectedIds?.has(list.id);

	const toggleOne = (on) => {
		if (on) app.multiSelectedIds.add(list.id);
		else app.multiSelectedIds.delete(list.id);
		li.classList.toggle('multi-selected', on);
	};

	checkbox.addEventListener('click', e => {
		e.stopPropagation();
		toggleOne(checkbox.checked);
		app._lastAnchor = list.id;
		onMultiSelectChange?.();
	});

	const name = document.createElement('span');
	name.textContent = list.name;
	const count = document.createElement('span');
	count.className = 'list-count';
	count.textContent = list.targetIds.length;

	if (!list.rampageEnabled && (list.kind === 'distance' || list.kind === 'oasis')) {
		li.classList.add('rampage-off');
	}

	li.appendChild(checkbox);
	li.appendChild(name);
	li.appendChild(count);

	li.addEventListener('click', (e) => {
		// Shift-click → select range from anchor to this row
		if (e.shiftKey && app._lastAnchor) {
			e.preventDefault();
			const order = app._rowOrder;
			const a = order.indexOf(app._lastAnchor);
			const b = order.indexOf(list.id);
			if (a !== -1 && b !== -1) {
				const [lo, hi] = a < b ? [a, b] : [b, a];
				for (let i = lo; i <= hi; i++) app.multiSelectedIds.add(order[i]);
				onMultiSelectChange?.();
				// also make this the active view
				onSelectList(list.id);
			}
			return;
		}
		// Ctrl/Cmd-click → toggle this row's checkbox without touching others
		if (e.ctrlKey || e.metaKey) {
			e.preventDefault();
			const newState = !app.multiSelectedIds.has(list.id);
			toggleOne(newState);
			checkbox.checked = newState;
			app._lastAnchor = list.id;
			onMultiSelectChange?.();
			return;
		}
		// Plain click → set anchor, select as active list
		app._lastAnchor = list.id;
		onSelectList(list.id);
	});
	return li;
}

const COLLAPSE_KEY = 'flp_collapsed_villages';
function loadCollapsed() {
	try { return new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '[]')); }
	catch { return new Set(); }
}
function saveCollapsed(set) {
	localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...set]));
}

const LIST_KIND_ORDER = [
	'distance', 'oasis',
	'scout', 'wall', 'defended', 'failedScout', 'cranny', 'bigHit',
];
function listOrder(a, b) {
	const ka = LIST_KIND_ORDER.indexOf(a.kind);
	const kb = LIST_KIND_ORDER.indexOf(b.kind);
	if (ka !== kb) return ka - kb;
	// Within distance: sort by bucket min
	if (a.kind === 'distance' && b.kind === 'distance') {
		const ma = parseInt(a.name, 10) || 0;
		const mb = parseInt(b.name, 10) || 0;
		return ma - mb;
	}
	return a.name.localeCompare(b.name);
}
