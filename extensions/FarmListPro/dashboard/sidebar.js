export function renderSidebar(app, { onSelectList, onAddVillage, onAutoDiscover, onMultiSelectChange }) {
	app.multiSelectedIds = app.multiSelectedIds || new Set();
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
	const li = document.createElement('li');
	li.className = 'list-row';
	if (list.id === selectedListId) li.classList.add('active');
	if (app?.multiSelectedIds?.has(list.id)) li.classList.add('multi-selected');

	const checkbox = document.createElement('input');
	checkbox.type = 'checkbox';
	checkbox.className = 'list-checkbox';
	checkbox.checked = !!app?.multiSelectedIds?.has(list.id);
	checkbox.addEventListener('click', e => {
		e.stopPropagation();
		if (checkbox.checked) app.multiSelectedIds.add(list.id);
		else app.multiSelectedIds.delete(list.id);
		li.classList.toggle('multi-selected', checkbox.checked);
		onMultiSelectChange?.();
	});

	const name = document.createElement('span');
	name.textContent = list.name;
	const count = document.createElement('span');
	count.className = 'list-count';
	count.textContent = list.targetIds.length;

	// Dim if rampage-disabled (for at-a-glance state)
	if (!list.rampageEnabled && (list.kind === 'distance' || list.kind === 'oasis')) {
		li.classList.add('rampage-off');
	}

	li.appendChild(checkbox);
	li.appendChild(name);
	li.appendChild(count);
	li.addEventListener('click', () => onSelectList(list.id));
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
