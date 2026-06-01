import { loadState, mutate, setActiveHost, getActiveHost, makeVillage, makeTarget, ensureBranchList, ensureGlobalLists, migrateScoutListsToGlobal, migrateSpecialsToGlobal } from '../lib/storage.js';
import { routeTarget, distance } from '../lib/distance.js';
import { BRANCHES } from '../lib/branch.js';
import { renderSidebar } from './sidebar.js';
import { renderList, renderCategory, renderPlaceholder } from './lists-view.js';
import { renderReports } from './reports-view.js';
import { openAddTargetModal } from './add-target.js';
import { renderBulkBar } from './bulk-actions.js';

const app = {
	state: null,
	selectedListId: null,
	gameOrigin: null,
	gameHost: null,
};

async function detectGameOrigin() {
	try {
		const tabs = await chrome.tabs.query({ url: '*://*.travian.com/*' });
		if (tabs[0]) {
			const u = new URL(tabs[0].url);
			app.gameOrigin = u.origin;
			app.gameHost = u.host;
			localStorage.setItem('flp_game_origin', u.origin);
			localStorage.setItem('flp_game_host', u.host);
			return;
		}
	} catch { /* fall through to cache */ }
	app.gameOrigin = localStorage.getItem('flp_game_origin') || null;
	app.gameHost = localStorage.getItem('flp_game_host') || null;
}

async function refresh() {
	await detectGameOrigin();
	if (app.gameHost) {
		const active = await getActiveHost();
		if (active !== app.gameHost) await setActiveHost(app.gameHost);
	}
	app.state = await loadState(app.gameHost);

	// One-shot server-type detection (3-tribe / 5-tribe / 6-tribe)
	if (!app.state.settings.serverType && app.gameOrigin) {
		try {
			const res = await chrome.runtime.sendMessage({ type: 'flp:detectServerType' });
			if (res?.ok && res.serverType) {
				await mutate(st => { st.settings.serverType = res.serverType; });
				app.state = await loadState();
				console.log('[FLP] server type detected:', res.serverType);
			}
		} catch { /* non-critical */ }
	}
	// One-shot migration: move any per-village scout/failedScout lists into global,
	// and ensure all required global lists exist.
	await mutate(st => {
		migrateScoutListsToGlobal(st);
		migrateSpecialsToGlobal(st);
		ensureGlobalLists(st);
		// Oasis lists should be visible in the sidebar even before they have
		// targets, so create them up front for every village/branch.
		for (const v of Object.values(st.villages)) {
			for (const branch of ['infantry', 'cavalry']) {
				ensureBranchList(st, { villageId: v.id, kind: 'oasis', branch });
			}
		}
	});
	app.state = await loadState();
	// Restore the previously selected list (or the Reports view) on first
	// render so a refresh doesn't kick the user back to the placeholder.
	if (app.selectedListId == null) {
		try {
			const key = app.gameHost ? `flp_selected_list_id:${app.gameHost}` : 'flp_selected_list_id';
			const saved = localStorage.getItem(key);
			if (saved === '__reports' || saved?.startsWith('category:') || (saved && app.state.lists?.[saved])) {
				app.selectedListId = saved;
			} else if (saved) {
				localStorage.removeItem(key); // stale id — list was deleted
			}
		} catch { /* non-fatal */ }
	}
	// Restore per-list sort state (sort key + direction per list id).
	if (app.listSort == null) {
		try {
			const key = app.gameHost ? `flp_list_sort:${app.gameHost}` : 'flp_list_sort';
			const raw = localStorage.getItem(key);
			if (raw) {
				const parsed = JSON.parse(raw);
				if (parsed && typeof parsed === 'object') app.listSort = parsed;
			}
		} catch { /* non-fatal — start fresh */ }
	}
	renderSidebar(app, {
		onSelectList: selectList,
		onAddVillage: addVillageFlow,
		onAutoDiscover: autoDiscoverVillages,
		onMultiSelectChange: () => renderBulkBar(app, { onChange: refresh }),
		onRemoveVillage: removeVillageFlow,
	});
	renderBulkBar(app, { onChange: refresh });
	renderContent();
}

function selectList(id) {
	app.selectedListId = id;
	// Persist so a page refresh lands the user back on the same list.
	// Per-host so different game worlds don't bleed selection.
	try {
		const key = app.gameHost ? `flp_selected_list_id:${app.gameHost}` : 'flp_selected_list_id';
		if (id) localStorage.setItem(key, id);
		else localStorage.removeItem(key);
	} catch { /* localStorage unavailable — non-fatal */ }
	renderSidebar(app, {
		onSelectList: selectList,
		onAddVillage: addVillageFlow,
		onAutoDiscover: autoDiscoverVillages,
		onMultiSelectChange: () => renderBulkBar(app, { onChange: refresh }),
		onRemoveVillage: removeVillageFlow,
	});
	renderBulkBar(app, { onChange: refresh });
	renderContent();
}

function renderContent() {
	const root = document.getElementById('content');
	if (app.selectedListId === '__reports') {
		renderReports(root, app, { onChange: refresh });
		return;
	}
	if (typeof app.selectedListId === 'string' && app.selectedListId.startsWith('category:')) {
		renderCategory(root, app, { onChange: refresh, onSelectList: selectList });
		return;
	}
	if (!app.selectedListId || !app.state.lists[app.selectedListId]) {
		renderPlaceholder(root, app.state);
		return;
	}
	renderList(root, app, { onChange: refresh });
}

async function autoDiscoverVillages() {
	const res = await chrome.runtime.sendMessage({ type: 'flp:autodiscoverVillages' });
	if (!res?.ok) { alert(res?.error || 'Auto-discover failed.'); return; }
	console.log('[FLP] autodiscover response:', res);
	if (res.villages.length === 0) {
		alert(`Fetch returned but no villages parsed. Page size: ${res.debug?.htmlLen}, data-did occurrences: ${res.debug?.didCount}. Check service worker console for details.`);
		return;
	}
	const existing = new Set(Object.keys(app.state.villages));
	const toAdd = res.villages.filter(v => !existing.has(v.id));
	const toUpdate = res.villages.filter(v => existing.has(v.id));

	await mutate(st => {
		for (const v of toAdd) {
			const village = makeVillage({ id: v.id, name: v.name, x: v.x, y: v.y, isScouter: false, tribe: v.tribe });
			st.villages[village.id] = village;
		}
		// Refresh mutable fields on existing villages (tribe, coords, name) without
		// clobbering user edits like isScouter.
		for (const v of toUpdate) {
			const cur = st.villages[v.id];
			if (!cur) continue;
			if (v.tribe && !cur.tribe) cur.tribe = v.tribe;
			if (v.name && !cur.name) cur.name = v.name;
			cur.x = v.x;
			cur.y = v.y;
		}
	});

	const msg = [
		toAdd.length ? `Added ${toAdd.length}: ${toAdd.map(v => v.name).join(', ')}` : null,
		toUpdate.length ? `Refreshed ${toUpdate.length} existing (tribe, coords).` : null,
	].filter(Boolean).join(' • ');
	alert(msg || 'No changes.');
	refresh();
}

async function removeVillageFlow(village) {
	const ok = confirm(
		`Remove village "${village.name}" (${village.x}|${village.y})?\n\n` +
		`This deletes the village and all of its lists (distance buckets, oasis). ` +
		`Targets stay in storage and remain in any global lists they belong to.`
	);
	if (!ok) return;
	await mutate(st => {
		for (const [id, l] of Object.entries(st.lists)) {
			if (l.villageId === village.id) delete st.lists[id];
		}
		delete st.villages[village.id];
	});
	if (app.selectedListId && !app.state?.lists?.[app.selectedListId]) app.selectedListId = null;
	refresh();
}

async function addVillageFlow() {
	const input = prompt('Paste village name + coords (e.g. "KET (22|42)" or "von 23|20"):');
	if (!input) return;
	// Strip Unicode bidi/formatting control chars Travian wraps numbers in,
	// and normalize Unicode minus-like glyphs (U+2212, en/em dash, etc.) to ASCII '-'.
	const cleaned = input
		.replace(/[‪-‮⁦-⁩‎‏]/g, '')
		.replace(/[−–—‐‑﹣－]/g, '-');
	const m = cleaned.match(/(-?\d+)\s*[|,]\s*(-?\d+)/);
	if (!m) { alert('Could not find coords in: ' + input); return; }
	const x = parseInt(m[1], 10), y = parseInt(m[2], 10);
	// Name = everything before the coord match, cleaned up
	const coordStart = cleaned.search(/\(?\s*-?\d+\s*[|,]\s*-?\d+\s*\)?/);
	const name = cleaned.slice(0, coordStart).trim() || `village (${x}|${y})`;
	const isScouter = confirm(`Adding "${name}" at (${x}|${y}). Is this a scouter village? (ignores distance buckets)`);
	await mutate(st => {
		const id = 'v-' + Date.now();
		const v = makeVillage({ id, name, x, y, isScouter });
		st.villages[v.id] = v;
	});
	refresh();
}

async function addTargetsFlow() {
	if (Object.keys(app.state.villages).length === 0) {
		alert('Add a sender village first — targets are routed into per-village distance lists, so we need at least one village to know distances from.');
		return;
	}
	const selected = await openAddTargetModal(app.state);
	if (!selected || selected.coords.length === 0) return;

	// Global-kind shortcut: drop every coord straight into the named global list.
	if (selected.type.startsWith('global:')) {
		const kind = selected.type.slice('global:'.length);
		await mutate(st => {
			const list = Object.values(st.lists).find(l => l.scope === 'global' && l.kind === kind);
			if (!list) return;
			for (const c of selected.coords) {
				const id = `${c.x}|${c.y}`;
				if (!st.targets[id]) {
					st.targets[id] = makeTarget({ x: c.x, y: c.y, type: 'village', sourceUrl: c.source });
				}
				if (!list.targetIds.includes(id)) list.targetIds.push(id);
			}
		});
		refresh();
		// Still fetch names + pop in the background
		const coords = selected.coords.map(c => ({ x: c.x, y: c.y }));
		chrome.runtime.sendMessage({ type: 'flp:fetchTileDetails', coords }).then(res => {
			if (res?.ok && res.count > 0) refresh();
		}).catch(() => {});
		return;
	}

	await mutate(st => {
		const mapSize = st.settings.mapSize;
		for (const c of selected.coords) {
			const id = `${c.x}|${c.y}`;
			if (!st.targets[id]) {
				st.targets[id] = makeTarget({ x: c.x, y: c.y, type: selected.type, sourceUrl: c.source });
			}
			const t = st.targets[id];
			const route = routeTarget(t, st.villages, mapSize);
			const globalScout = Object.values(st.lists).find(l => l.scope === 'global' && l.kind === 'scout');
			let addedToScout = false;

			for (const [villageId, info] of Object.entries(route)) {
				const village = st.villages[villageId];
				if (!village) continue;
				if (village.isScouter) {
					// Any scouter village in our group means the target is scoutable → global scout list
					if (globalScout && !globalScout.targetIds.includes(id) && !addedToScout) {
						globalScout.targetIds.push(id);
						addedToScout = true;
					}
					continue;
				}
				// Route into both the infantry and cavalry branch lists for this
				// village; the bucket/oasis list is created lazily on first use.
				const kind = selected.type === 'oasis' ? 'oasis'
					: selected.type === 'natar' ? 'natar' : 'distance';
				const bucketId = kind === 'distance' ? info.bucketId : null;
				for (const branch of BRANCHES) {
					const list = ensureBranchList(st, { villageId, kind, bucketId, branch });
					if (!list.targetIds.includes(id)) {
						list.targetIds.push(id);
						list.targetIds.sort((a, b) => {
							const ta = st.targets[a], tb = st.targets[b];
							return distance(village, ta, mapSize) - distance(village, tb, mapSize);
						});
					}
				}
			}
		}
	});
	refresh();

	// Kick off tile-details fetch in background — don't block the UI
	const coords = selected.coords.map(c => ({ x: c.x, y: c.y }));
	chrome.runtime.sendMessage({ type: 'flp:fetchTileDetails', coords }).then(res => {
		if (res?.ok && res.count > 0) refresh();
	}).catch(() => {});
}

async function refreshNamesForCurrentList() {
	if (!app.selectedListId) return;
	const list = app.state.lists[app.selectedListId];
	if (!list) return;
	const missing = list.targetIds
		.map(id => app.state.targets[id])
		.filter(t => t && !t.name)
		.map(t => ({ x: t.x, y: t.y }));
	const coords = missing.length > 0
		? missing
		: list.targetIds.map(id => app.state.targets[id]).filter(Boolean).map(t => ({ x: t.x, y: t.y }));
	if (coords.length === 0) { alert('No targets in this list.'); return; }
	const res = await chrome.runtime.sendMessage({ type: 'flp:fetchTileDetails', coords });
	if (res?.ok) refresh();
	else alert(res?.error || 'Fetch failed.');
}
window.flpRefreshNames = refreshNamesForCurrentList;

document.getElementById('btn-add-target').addEventListener('click', addTargetsFlow);
document.getElementById('btn-wall-calc').addEventListener('click', () => alert('Wall calc lands in Phase 9'));
document.getElementById('btn-import').addEventListener('click', () => alert('Cross-extension import lands in Phase 10'));
document.getElementById('btn-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

refresh();
