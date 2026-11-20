export function renderSidebar(app, { onSelectList, onAddVillage, onAutoDiscover, onMultiSelectChange, onRemoveVillage }) {
	app.multiSelectedIds = app.multiSelectedIds || new Set();

	// Reset row-order tracking each render; anchor persists across re-renders.
	app._rowOrder = [];
	app._lastAnchor = app._lastAnchor || null;
	const { state, selectedListId } = app;
	const globalUl = document.getElementById('global-lists');
	const villagesUl = document.getElementById('village-tree');
	globalUl.innerHTML = '';
	villagesUl.innerHTML = '';

	// Global lists — Scout first, then the rest in the order defined below.
	const globalOrder = ['scout', 'bigHit', 'beginnersProtection', 'failedScout', 'wall', 'defended', 'cranny', 'banned'];
	const globals = Object.values(state.lists)
		.filter(l => l.scope === 'global')
		.sort((a, b) => {
			const ai = globalOrder.indexOf(a.kind);
			const bi = globalOrder.indexOf(b.kind);
			return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
		});
	for (const list of globals) {
		globalUl.appendChild(listRow(list, state, selectedListId, onSelectList, app, onMultiSelectChange));
	}

	// Reports pseudo-entry (not a list — selects the reports view)
	const reportsLi = document.createElement('li');
	reportsLi.className = 'list-row';
	if (selectedListId === '__reports') reportsLi.classList.add('active');
	const rname = document.createElement('span');
	rname.textContent = 'Reports';
	const rcount = document.createElement('span');
	rcount.className = 'list-count';
	const unread = Object.values(state.reports || {}).filter(r => !r.seenAt).length;
	rcount.textContent = unread || Object.keys(state.reports || {}).length;
	if (unread > 0) rcount.classList.add('list-count-unread');
	reportsLi.append(rname, rcount);
	reportsLi.addEventListener('click', () => onSelectList('__reports'));
	globalUl.appendChild(reportsLi);

	// Per-village groups
	const collapsed = loadCollapsed();
	const collapsedGroups = loadCollapsedGroups();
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
		label.className = 'village-name';
		label.textContent = village.name + (village.isScouter ? ' ⚑' : '');
		const coords = document.createElement('span');
		coords.className = 'village-coords';
		coords.textContent = `(${village.x}|${village.y})`;
		const removeBtn = document.createElement('button');
		removeBtn.className = 'village-remove';
		removeBtn.title = 'Remove this village';
		removeBtn.textContent = '×';
		removeBtn.addEventListener('click', (e) => {
			e.stopPropagation();
			onRemoveVillage?.(village);
		});
		header.appendChild(caret);
		header.appendChild(label);
		header.appendChild(coords);
		header.appendChild(removeBtn);
		const toggleCollapse = () => {
			wrap.classList.toggle('collapsed');
			if (wrap.classList.contains('collapsed')) collapsed.add(village.id);
			else collapsed.delete(village.id);
			saveCollapsed(collapsed);
		};
		header.addEventListener('click', toggleCollapse);
		// Also collapse when the user clicks the empty space inside the wrap
		// (left of the nested list-rows, or the wrap padding itself), not on a list row.
		wrap.addEventListener('click', (e) => {
			if (e.target === wrap || e.target === inner) toggleCollapse();
		});
		wrap.appendChild(header);

		const inner = document.createElement('ul');
		inner.className = 'village-lists';
		// Per-village lists are single-branch distance/oasis lists, grouped under
		// a clickable Infantry / Cavalry header (opens the category view) with
		// the individual range/oasis lists nested + visible beneath it.
		const villageLists = Object.values(state.lists).filter(l => l.villageId === village.id);

		// Oasis group: one "Oasis" header per village with the infantry +
		// cavalry oasis lists nested under it. Always rendered so users can
		// drop into the empty list and start adding oases.
		const oasisLists = ['infantry', 'cavalry']
			.map(branch => villageLists.find(l => l.kind === 'oasis' && l.branch === branch))
			.filter(Boolean);
		if (oasisLists.length > 0) {
			inner.appendChild(oasisGroup('Oasis', village.id, oasisLists, state, selectedListId, onSelectList, app, onMultiSelectChange, collapsedGroups));
		}

		// Natars group: like Oasis, one header per village with the per-branch
		// Natars lists nested under it. Lazily created on detection, so only
		// shown once the village has natar targets.
		const natarLists = ['infantry', 'cavalry']
			.map(branch => villageLists.find(l => l.kind === 'natar' && l.branch === branch))
			.filter(Boolean);
		if (natarLists.length > 0) {
			inner.appendChild(oasisGroup('Natars', village.id, natarLists, state, selectedListId, onSelectList, app, onMultiSelectChange, collapsedGroups));
		}

		for (const branch of ['infantry', 'cavalry']) {
			const branchLists = villageLists
				.filter(l => l.branch === branch && l.kind !== 'oasis' && l.kind !== 'natar' && l.targetIds.length > 0)
				.sort(listOrder);
			if (branchLists.length === 0) continue;
			inner.appendChild(branchGroup(village.id, branch, branchLists, state, selectedListId, onSelectList, app, onMultiSelectChange, collapsedGroups));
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

// Synthetic selection id for a village's branch category view.
export function categoryId(villageId, branch) {
	return `category:${villageId}:${branch}`;
}
export function parseCategoryId(id) {
	if (typeof id !== 'string' || !id.startsWith('category:')) return null;
	const [, villageId, branch] = id.split(':');
	return { villageId, branch };
}

// Special-target group (Oasis / Natars): a non-clickable header with the
// per-branch lists (Infantry / Cavalry) nested beneath it.
function oasisGroup(label, villageId, oasisLists, state, selectedListId, onSelectList, app, onMultiSelectChange, collapsedGroups) {
	const groupLi = document.createElement('li');
	groupLi.className = 'branch-group';
	const groupKey = `special:${villageId}:${label}`;
	if (collapsedGroups?.has(groupKey)) groupLi.classList.add('collapsed');

	const header = document.createElement('div');
	header.className = 'branch-header';
	const caret = document.createElement('span');
	caret.className = 'caret';
	caret.textContent = '▾';
	const name = document.createElement('span');
	name.className = 'branch-name';
	name.textContent = label;
	const count = document.createElement('span');
	count.className = 'list-count';
	count.textContent = oasisLists.reduce((n, l) => n + l.targetIds.length, 0);
	header.append(caret, name, count);
	// No select action on Oasis/Natars headers, so the whole header toggles.
	header.addEventListener('click', () => toggleGroup(groupLi, groupKey, collapsedGroups));
	groupLi.appendChild(header);

	const ul = document.createElement('ul');
	ul.className = 'branch-lists';
	for (const list of oasisLists) {
		const row = listRow(list, state, selectedListId, onSelectList, app, onMultiSelectChange);
		// Override the row's label so it shows the branch instead of "Oasis".
		const labelSpan = row.querySelector('span');
		if (labelSpan) labelSpan.textContent = list.branch === 'infantry' ? 'Infantry' : 'Cavalry';
		ul.appendChild(row);
	}
	groupLi.appendChild(ul);
	return groupLi;
}

// A branch group: a clickable Infantry / Cavalry header (opens the category
// view) with the branch's individual range/oasis lists nested beneath it.
function branchGroup(villageId, branch, branchLists, state, selectedListId, onSelectList, app, onMultiSelectChange, collapsedGroups) {
	const id = categoryId(villageId, branch);
	const groupLi = document.createElement('li');
	groupLi.className = 'branch-group';
	if (collapsedGroups?.has(id)) groupLi.classList.add('collapsed');

	const header = document.createElement('div');
	header.className = 'branch-header';
	if (id === selectedListId) header.classList.add('active');
	const caret = document.createElement('span');
	caret.className = 'caret';
	caret.textContent = '▾';
	// Caret toggles collapse without triggering the header's select action.
	caret.addEventListener('click', (e) => {
		e.stopPropagation();
		toggleGroup(groupLi, id, collapsedGroups);
	});
	const name = document.createElement('span');
	name.className = 'branch-name';
	name.textContent = branch === 'infantry' ? 'Infantry' : 'Cavalry';
	const count = document.createElement('span');
	count.className = 'list-count';
	count.textContent = branchLists.reduce((n, l) => n + l.targetIds.length, 0);
	header.append(caret, name, count);
	header.addEventListener('click', () => onSelectList(id));
	groupLi.appendChild(header);

	const ul = document.createElement('ul');
	ul.className = 'branch-lists';
	for (const list of branchLists) {
		ul.appendChild(listRow(list, state, selectedListId, onSelectList, app, onMultiSelectChange));
	}
	groupLi.appendChild(ul);
	return groupLi;
}

function listRow(list, state, selectedListId, onSelectList, app, onMultiSelectChange) {
	// Track flat visual order for shift-range selection
	app._rowOrder.push(list.id);

	const li = document.createElement('li');
	li.className = 'list-row';
	if (list.id === selectedListId) li.classList.add('active');
	if (app?.multiSelectedIds?.has(list.id)) li.classList.add('multi-selected');

	const toggleOne = (on) => {
		if (on) app.multiSelectedIds.add(list.id);
		else app.multiSelectedIds.delete(list.id);
		li.classList.toggle('multi-selected', on);
	};

	const name = document.createElement('span');
	name.textContent = list.name;
	const count = document.createElement('span');
	count.className = 'list-count';
	count.textContent = list.targetIds.length;

	if (!list.rampageEnabled) {
		li.classList.add('rampage-off');
	}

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
		// Ctrl/Cmd-click → toggle this row's selection without touching others
		if (e.ctrlKey || e.metaKey) {
			e.preventDefault();
			const newState = !app.multiSelectedIds.has(list.id);
			toggleOne(newState);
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

// Collapse state for the Oasis / Natars / Infantry / Cavalry sub-groups,
// keyed per group so each village's groups remember their own state.
const GROUP_COLLAPSE_KEY = 'flp_collapsed_groups';
function loadCollapsedGroups() {
	try { return new Set(JSON.parse(localStorage.getItem(GROUP_COLLAPSE_KEY) || '[]')); }
	catch { return new Set(); }
}
function saveCollapsedGroups(set) {
	localStorage.setItem(GROUP_COLLAPSE_KEY, JSON.stringify([...set]));
}
function toggleGroup(groupLi, key, collapsedGroups) {
	groupLi.classList.toggle('collapsed');
	if (groupLi.classList.contains('collapsed')) collapsedGroups.add(key);
	else collapsedGroups.delete(key);
	saveCollapsedGroups(collapsedGroups);
}

const LIST_KIND_ORDER = [
	'oasis', 'natar', 'distance',
	'scout', 'wall', 'defended', 'failedScout', 'cranny', 'bigHit',
];
export function listOrder(a, b) {
	const ka = LIST_KIND_ORDER.indexOf(a.kind);
	const kb = LIST_KIND_ORDER.indexOf(b.kind);
	if (ka !== kb) return ka - kb;
	// Within distance: sort by bucket min (parsed from bucketId "b-<lo>-<hi>")
	if (a.kind === 'distance' && b.kind === 'distance') {
		const ma = parseInt((a.bucketId || '').replace(/^b-/, ''), 10) || 0;
		const mb = parseInt((b.bucketId || '').replace(/^b-/, ''), 10) || 0;
		return ma - mb;
	}
	return a.name.localeCompare(b.name);
}
