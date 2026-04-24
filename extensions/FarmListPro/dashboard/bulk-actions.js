import { mutate } from '../lib/storage.js';
import { openEditTemplateModal } from './edit-template.js';
import { sendList } from './send-list.js';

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
		<button class="bulk-send primary">Send selected</button>
		<button class="bulk-template">Set template</button>
		<button class="bulk-enable-rampage">Enable</button>
		<button class="bulk-disable-rampage">Disable</button>
		<button class="bulk-clear">Clear selection</button>
	`;
	document.body.appendChild(bar);

	bar.querySelector('.bulk-send').addEventListener('click', async () => {
		const sendBtn = bar.querySelector('.bulk-send');
		sendBtn.disabled = true;
		const originalLabel = sendBtn.textContent;
		let totalOpened = 0;
		let skippedLists = [];
		for (const id of ids) {
			const list = app.state.lists[id];
			if (!list) continue;
			if (list.targetIds.length === 0) { skippedLists.push(`${list.name} (empty)`); continue; }
			sendBtn.textContent = `Sending ${list.name}…`;
			try {
				const res = await sendList(app, list);
				totalOpened += res.opened || 0;
				if (res.opened === 0) skippedLists.push(`${list.name} (${res.reason || 'no send'})`);
			} catch (e) {
				skippedLists.push(`${list.name} (error: ${e.message})`);
			}
		}
		sendBtn.textContent = originalLabel;
		sendBtn.disabled = false;
		const msg = `Opened ${totalOpened} tab${totalOpened !== 1 ? 's' : ''} across ${ids.length} list${ids.length > 1 ? 's' : ''}.`
			+ (skippedLists.length ? `\nSkipped: ${skippedLists.join(', ')}` : '');
		alert(msg);
		app.multiSelectedIds.clear();
		onChange();
	});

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
