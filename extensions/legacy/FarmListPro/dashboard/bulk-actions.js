import { mutate } from '../lib/storage.js';
import { openEditTemplateModal } from './edit-template.js';
import { sendList, sendTarget } from './send-list.js';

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
				list.template = tpl;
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

// Per-list target multi-select bar — appears when ≥1 target row is selected
// inside the currently displayed list's table. Mirrors renderBulkBar's API.
export function renderTargetBulkBar(app, { onChange, list }) {
	const existing = document.getElementById('target-bulk-bar');
	if (existing) existing.remove();

	const ids = [...(app.multiSelectedTargetIds || [])];
	if (ids.length === 0 || !list) return;

	const bar = document.createElement('div');
	bar.id = 'target-bulk-bar';
	bar.className = 'bulk-bar bulk-bar-targets';
	bar.innerHTML = `
		<span class="bulk-count">${ids.length} target${ids.length > 1 ? 's' : ''} selected</span>
		<button class="bulk-send-targets primary">Send selected</button>
		<button class="bulk-disable-targets">Disable</button>
		<button class="bulk-enable-targets">Enable</button>
		<button class="bulk-remove-targets">Remove from list</button>
		<button class="bulk-clear-targets">Clear selection</button>
	`;
	document.body.appendChild(bar);

	bar.querySelector('.bulk-send-targets').addEventListener('click', async () => {
		const btn = bar.querySelector('.bulk-send-targets');
		btn.disabled = true;
		const original = btn.textContent;
		const stagger = app.state.settings.staggerDelayMs || 1000;
		let opened = 0;
		const failures = [];
		for (let i = 0; i < ids.length; i++) {
			const tid = ids[i];
			const t = app.state.targets[tid];
			if (!t) continue;
			btn.textContent = `Sending ${i + 1}/${ids.length}…`;
			try {
				const res = await sendTarget(app, list, t);
				if (res.ok) opened++;
				else failures.push(`${t.name || tid}: ${res.reason}`);
			} catch (e) {
				failures.push(`${t.name || tid}: ${e.message}`);
			}
			if (i < ids.length - 1) await new Promise(r => setTimeout(r, stagger));
		}
		btn.textContent = original;
		btn.disabled = false;
		const msg = `Opened ${opened} tab${opened !== 1 ? 's' : ''}.`
			+ (failures.length ? `\nFailed: ${failures.join('\n')}` : '');
		alert(msg);
		app.multiSelectedTargetIds.clear();
		onChange();
	});

	bar.querySelector('.bulk-disable-targets').addEventListener('click', async () => {
		await mutate(st => {
			const l = st.lists[list.id];
			if (!l) return;
			const set = new Set(l.disabledTargetIds || []);
			for (const id of ids) if (l.targetIds.includes(id)) set.add(id);
			l.disabledTargetIds = [...set];
		});
		app.multiSelectedTargetIds.clear();
		onChange();
	});

	bar.querySelector('.bulk-enable-targets').addEventListener('click', async () => {
		await mutate(st => {
			const l = st.lists[list.id];
			if (!l || !Array.isArray(l.disabledTargetIds)) return;
			const rm = new Set(ids);
			l.disabledTargetIds = l.disabledTargetIds.filter(id => !rm.has(id));
		});
		app.multiSelectedTargetIds.clear();
		onChange();
	});

	bar.querySelector('.bulk-remove-targets').addEventListener('click', async () => {
		if (!confirm(`Remove ${ids.length} target${ids.length > 1 ? 's' : ''} from "${list.name}"?`)) return;
		await mutate(st => {
			const l = st.lists[list.id];
			if (!l) return;
			const rm = new Set(ids);
			l.targetIds = l.targetIds.filter(id => !rm.has(id));
		});
		app.multiSelectedTargetIds.clear();
		onChange();
	});

	bar.querySelector('.bulk-clear-targets').addEventListener('click', () => {
		app.multiSelectedTargetIds.clear();
		onChange();
	});
}
