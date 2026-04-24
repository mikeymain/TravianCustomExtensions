import { loadState, mutate, makeVillage, makeTarget, seedVillageLists, ensureGlobalBpList, ensureGlobalLists, migrateScoutListsToGlobal, migrateSpecialsToGlobal } from '../lib/storage.js';
import { parseCoordBatch } from '../lib/parsers.js';
import { routeTarget, distance } from '../lib/distance.js';
import { renderSidebar } from './sidebar.js';
import { renderList, renderPlaceholder } from './lists-view.js';
import { openAddTargetModal } from './add-target.js';
import { renderBulkBar } from './bulk-actions.js';

const app = {
	state: null,
	selectedListId: null,
	gameOrigin: null,
};

async function detectGameOrigin() {
	try {
		const tabs = await chrome.tabs.query({ url: '*://*.travian.com/*' });
		if (tabs[0]) {
			const origin = new URL(tabs[0].url).origin;
			app.gameOrigin = origin;
			localStorage.setItem('flp_game_origin', origin);
		} else {
			app.gameOrigin = localStorage.getItem('flp_game_origin') || null;
		}
	} catch {
		app.gameOrigin = localStorage.getItem('flp_game_origin') || null;
	}
}

async function refresh() {
	await detectGameOrigin();
	app.state = await loadState();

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
	});
	app.state = await loadState();
	renderSidebar(app, {
		onSelectList: selectList,
		onAddVillage: addVillageFlow,
		onAutoDiscover: autoDiscoverVillages,
		onMultiSelectChange: () => renderBulkBar(app, { onChange: refresh }),
	});
	renderBulkBar(app, { onChange: refresh });
	renderContent();
}

function selectList(id) {
	app.selectedListId = id;
	renderSidebar(app, {
		onSelectList: selectList,
		onAddVillage: addVillageFlow,
		onAutoDiscover: autoDiscoverVillages,
		onMultiSelectChange: () => renderBulkBar(app, { onChange: refresh }),
	});
	renderBulkBar(app, { onChange: refresh });
	renderContent();
}

function renderContent() {
	const root = document.getElementById('content');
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
			seedVillageLists(st, village);
		}
		// Refresh mutable fields on existing villages (tribe, coords, name) without
		// clobbering user edits like isScouter or troopTemplates.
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

async function addVillageFlow() {
	const input = prompt('Paste village name + coords (e.g. "KET (22|42)" or "von 23|20"):');
	if (!input) return;
	// Strip Unicode bidi/formatting control chars Travian wraps numbers in
	const cleaned = input.replace(/[‪-‮⁦-⁩‎‏]/g, '');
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
		seedVillageLists(st, v);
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
				let list;
				if (village.isScouter) {
					// Any scouter village in our group means the target is scoutable → global scout list
					if (globalScout && !globalScout.targetIds.includes(id) && !addedToScout) {
						globalScout.targetIds.push(id);
						addedToScout = true;
					}
					continue;
				}
				if (selected.type === 'oasis') {
					list = Object.values(st.lists).find(l => l.villageId === villageId && l.kind === 'oasis');
				} else if (info.bucketId) {
					list = Object.values(st.lists).find(l => l.villageId === villageId && l.kind === 'distance' && l.bucketId === info.bucketId);
				}
				if (list && !list.targetIds.includes(id)) {
					list.targetIds.push(id);
					if (list.kind === 'distance' || list.kind === 'oasis') {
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
document.getElementById('btn-rampage').addEventListener('click', () => alert('Rampage lands in Phase 8'));
document.getElementById('btn-wall-calc').addEventListener('click', () => alert('Wall calc lands in Phase 9'));
document.getElementById('btn-import').addEventListener('click', () => alert('Cross-extension import lands in Phase 10'));
document.getElementById('btn-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

refresh();
