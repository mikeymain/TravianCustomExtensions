import { loadState, mutate, makeVillage, makeTarget, seedVillageLists, ensureGlobalBpList } from '../lib/storage.js';
import { parseCoordBatch } from '../lib/parsers.js';
import { routeTarget, distance } from '../lib/distance.js';
import { renderSidebar } from './sidebar.js';
import { renderList, renderPlaceholder } from './lists-view.js';
import { openAddTargetModal } from './add-target.js';

const app = {
	state: null,
	selectedListId: null,
};

async function refresh() {
	app.state = await loadState();
	// Ensure global BP list exists
	if (!Object.values(app.state.lists).some(l => l.scope === 'global' && l.kind === 'beginnersProtection')) {
		await mutate(st => { ensureGlobalBpList(st); });
		app.state = await loadState();
	}
	renderSidebar(app, {
		onSelectList: id => { app.selectedListId = id; renderContent(); },
		onAddVillage: addVillageFlow,
	});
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

async function addVillageFlow() {
	const name = prompt('Village name:');
	if (!name) return;
	const coords = prompt('Coords (x|y):');
	if (!coords) return;
	const m = coords.match(/(-?\d+)\s*[|,]\s*(-?\d+)/);
	if (!m) { alert('Invalid coords'); return; }
	const x = parseInt(m[1], 10), y = parseInt(m[2], 10);
	const isScouter = confirm('Is this a scouter village? (ignores distance buckets)');
	await mutate(st => {
		const id = 'v-' + Date.now();
		const v = makeVillage({ id, name, x, y, isScouter });
		st.villages[v.id] = v;
		seedVillageLists(st, v);
	});
	refresh();
}

async function addTargetsFlow() {
	const selected = await openAddTargetModal(app.state);
	if (!selected || selected.coords.length === 0) return;
	await mutate(st => {
		const mapSize = st.settings.mapSize;
		for (const c of selected.coords) {
			const id = `${c.x}|${c.y}`;
			if (!st.targets[id]) {
				st.targets[id] = makeTarget({ x: c.x, y: c.y, type: selected.type, sourceUrl: c.source });
			}
			const t = st.targets[id];
			const route = routeTarget(t, st.villages, mapSize);
			for (const [villageId, info] of Object.entries(route)) {
				const village = st.villages[villageId];
				if (!village) continue;
				// Find the matching list for this village
				let list;
				if (village.isScouter) {
					list = Object.values(st.lists).find(l => l.villageId === villageId && l.kind === 'scout');
				} else if (selected.type === 'oasis') {
					list = Object.values(st.lists).find(l => l.villageId === villageId && l.kind === 'oasis');
				} else if (info.bucketId) {
					list = Object.values(st.lists).find(l => l.villageId === villageId && l.kind === 'distance' && l.bucketId === info.bucketId);
				}
				if (list && !list.targetIds.includes(id)) {
					list.targetIds.push(id);
					// Sort distance lists by distance to the village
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
}

document.getElementById('btn-add-target').addEventListener('click', addTargetsFlow);
document.getElementById('btn-rampage').addEventListener('click', () => alert('Rampage lands in Phase 8'));
document.getElementById('btn-wall-calc').addEventListener('click', () => alert('Wall calc lands in Phase 9'));
document.getElementById('btn-import').addEventListener('click', () => alert('Cross-extension import lands in Phase 10'));
document.getElementById('btn-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

refresh();
