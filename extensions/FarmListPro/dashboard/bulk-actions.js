import { mutate } from '../lib/storage.js';
import { openEditTemplateModal } from './edit-template.js';

export function renderBulkBar(app, { onChange }) {
	const existing = document.getElementById('bulk-bar');
	if (existing) existing.remove();

	const ids = [...(app.multiSelectedIds || [])];
	if (ids.length === 0) return;

	const bar = document.createElement('div');
	bar.id = 'bulk-bar';
	bar.className = 'bulk-bar';
	bar.innerHTML = `
		<span class="bulk-count">${ids.length} list${ids.length > 1 ? 's' : ''} selected</span>
		<button class="bulk-template">Set template</button>
		<button class="bulk-enable-rampage">Enable Rampage</button>
		<button class="bulk-disable-rampage">Disable Rampage</button>
		<button class="bulk-clear">Clear selection</button>
	`;
	document.body.appendChild(bar);

	bar.querySelector('.bulk-template').addEventListener('click', async () => {
		// Pick the first selected list to shape the modal (must belong to a village)
		const firstList = ids.map(id => app.state.lists[id]).find(l => l && l.scope === 'village');
		if (!firstList) {
			alert('Pick at least one village list (global lists like BP have no template).');
			return;
		}
		const tpl = await openEditTemplateModal(app.state, firstList);
		if (!tpl) return;
		await mutate(st => {
			for (const id of ids) {
				const list = st.lists[id];
				if (!list || list.scope !== 'village') continue;
				const v = st.villages[list.villageId];
				if (!v) continue;
				if (!v.troopTemplates) v.troopTemplates = {};
				const key = list.bucketId || list.kind;
				v.troopTemplates[key] = tpl;
			}
		});
		app.multiSelectedIds.clear();
		onChange();
	});

	bar.querySelector('.bulk-enable-rampage').addEventListener('click', async () => {
		await mutate(st => {
			for (const id of ids) {
				const list = st.lists[id];
				if (!list) continue;
				list.rampageEnabled = true;
			}
		});
		onChange();
	});

	bar.querySelector('.bulk-disable-rampage').addEventListener('click', async () => {
		await mutate(st => {
			for (const id of ids) {
				const list = st.lists[id];
				if (!list) continue;
				list.rampageEnabled = false;
			}
		});
		onChange();
	});

	bar.querySelector('.bulk-clear').addEventListener('click', () => {
		app.multiSelectedIds.clear();
		onChange();
	});
}
