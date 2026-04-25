import { mutate } from '../lib/storage.js';
import { distance } from '../lib/distance.js';
import { sendList } from './send-list.js';
import { openEditTemplateModal, openPerTargetTemplateModal } from './edit-template.js';
import { iconHtmlFor } from '../lib/unit-icons.js';
import { unitDisplayName } from '../lib/troop-data.js';

export function renderPlaceholder(root, state) {
	const vCount = Object.keys(state.villages).length;
	const msg = vCount === 0
		? 'Add your first village from the sidebar to get started.'
		: 'Select a list from the sidebar.';
	root.innerHTML = `<div id="placeholder">${msg}</div>`;
}

export function renderList(root, app, { onChange }) {
	const { state, selectedListId } = app;
	const list = state.lists[selectedListId];
	if (!list) { renderPlaceholder(root, state); return; }

	const village = list.villageId ? state.villages[list.villageId] : null;
	const mapSize = state.settings.mapSize;

	root.innerHTML = '';

	// Header
	const header = document.createElement('div');
	header.className = 'list-header';
	const title = document.createElement('h2');
	title.textContent = list.name;
	if (village) {
		const sub = document.createElement('span');
		sub.className = 'list-subtitle';
		sub.textContent = ` — ${village.name}`;
		title.appendChild(sub);
	}
	header.appendChild(title);

	const metaBar = document.createElement('div');
	metaBar.className = 'list-meta';
	const sentSpan = document.createElement('span');
	sentSpan.textContent = list.lastSentAt
		? `Last sent: ${timeAgo(list.lastSentAt)}`
		: 'Never sent';
	metaBar.appendChild(sentSpan);

	// Troop template (shown + editable)
	const tplTxt = describeTemplate(village, list);
	const tpl = village ? getListTemplate(village, list) : null;
	const tplWithIcons = tpl ? describeTplWithIcons(tpl) : null;
	const tplBtn = document.createElement('button');
	tplBtn.className = 'tpl-btn';
	tplBtn.innerHTML = tplWithIcons
		? `<span class="tpl-btn-label">Troops:</span> ${tplWithIcons}`
		: (tplTxt ? `Troops: ${escapeHtml(tplTxt)}` : 'Set troop template…');
	tplBtn.addEventListener('click', async () => {
		const tpl = await openEditTemplateModal(state, list);
		if (!tpl) return;
		await mutate(st => {
			if (tpl.__global) {
				// Global list: store per-village templates on the list itself
				const l = st.lists[list.id];
				l.troopTemplates = tpl.troopTemplates;
			} else {
				// Village-scoped list: store on the village, keyed by bucket/kind
				const v = st.villages[list.villageId];
				if (!v) return;
				if (!v.troopTemplates) v.troopTemplates = {};
				const key = list.bucketId || list.kind;
				v.troopTemplates[key] = tpl;
			}
		});
		onChange();
	});
	metaBar.appendChild(tplBtn);

	// Fetch/refresh names button — always visible when the list has targets
	if (list.targetIds.length > 0) {
		const missingNames = list.targetIds.filter(id => state.targets[id] && !state.targets[id].name).length;
		const refreshBtn = document.createElement('button');
		refreshBtn.textContent = missingNames > 0
			? `Fetch names (${missingNames})`
			: 'Refresh names';
		refreshBtn.title = 'Fetch village names + tribe + population via tile-details';
		refreshBtn.addEventListener('click', () => window.flpRefreshNames?.());
		metaBar.appendChild(refreshBtn);
	}

	const sendBtn = document.createElement('button');
	sendBtn.className = 'primary';
	sendBtn.textContent = `Send list (${list.targetIds.length})`;
	sendBtn.disabled = list.targetIds.length === 0;
	sendBtn.addEventListener('click', async () => {
		sendBtn.disabled = true;
		sendBtn.textContent = 'Opening…';
		try {
			const result = await sendList(app, list);
			if (result.opened > 0) {
				sendBtn.textContent = `Opened ${result.opened}${result.skipped ? ' / ' + (result.opened + result.skipped) : ''}`;
			} else {
				alert('No tabs opened: ' + (result.reason || 'unknown'));
			}
		} catch (e) {
			alert('Send failed: ' + e.message);
		} finally {
			onChange();
		}
	});
	metaBar.appendChild(sendBtn);
	header.appendChild(metaBar);
	root.appendChild(header);

	// Targets table
	if (list.targetIds.length === 0) {
		const empty = document.createElement('div');
		empty.className = 'empty-list';
		empty.textContent = 'No targets in this list. Click "Add target" above.';
		root.appendChild(empty);
		return;
	}

	const isBp = list.scope === 'global' && list.kind === 'beginnersProtection';

	const table = document.createElement('table');
	table.className = 'targets-table';
	table.innerHTML = isBp
		? `
		<thead>
			<tr>
				<th>Name</th>
				<th>Coords</th>
				<th>Type</th>
				<th>Pop</th>
				<th>Tags</th>
				<th>BP ends</th>
				<th></th>
			</tr>
		</thead>
		<tbody></tbody>
		`
		: `
		<thead>
			<tr>
				<th>Name</th>
				<th>Coords</th>
				<th>Type</th>
				<th>Dist</th>
				<th>Pop</th>
				<th>Troops</th>
				<th>Tags</th>
				<th>Last raid</th>
				<th>Loot</th>
				<th>Profit</th>
				<th></th>
			</tr>
		</thead>
		<tbody></tbody>
	`;
	const tbody = table.querySelector('tbody');

	for (const tid of list.targetIds) {
		const t = state.targets[tid];
		if (!t) continue;
		const tr = document.createElement('tr');

		const distCell = village ? distance(village, t, mapSize).toFixed(1) : '—';
		const tagHtml = (t.tags || []).map(tag => `<span class="tag tag-${tag}">${tag}</span>`).join(' ');

		const displayName = t.name ? escapeHtml(t.name) : `<span class="unknown-name">unknown</span>`;
		const override = list.troopOverrides?.[t.id];
		const effectiveTpl = override || getListTemplate(village, list);
		const tplDesc = describeTplWithIcons(effectiveTpl) || '—';
		const tplCell = override
			? `<span class="tpl-override" title="per-target override">${tplDesc}</span>`
			: `<span class="tpl-inherit" title="inherits list template">${tplDesc}</span>`;

		if (isBp) {
			const bpCell = t.bpEndsAt ? formatBpEnd(t.bpEndsAt) : '—';
			tr.innerHTML = `
				<td><a class="name-link" href="#" target="_blank">${displayName}</a></td>
				<td><a class="coord-link" href="#" target="_blank">(${t.x}|${t.y})</a></td>
				<td>${t.type}</td>
				<td>${t.population ?? '—'}</td>
				<td>${tagHtml}</td>
				<td class="bp-ends">${bpCell}</td>
				<td><button class="remove-btn" data-tid="${t.id}" title="Remove from this list">×</button></td>
			`;
		} else {
			tr.innerHTML = `
				<td><a class="name-link" href="#" target="_blank">${displayName}</a></td>
				<td><a class="coord-link" href="#" target="_blank">(${t.x}|${t.y})</a></td>
				<td>${t.type}</td>
				<td>${distCell}</td>
				<td>${t.population ?? '—'}</td>
				<td><button class="tpl-edit-btn" title="Edit troops for this target">${tplCell}</button></td>
				<td>${tagHtml}</td>
				<td>—</td>
				<td>—</td>
				<td>—</td>
				<td><button class="remove-btn" data-tid="${t.id}" title="Remove from this list">×</button></td>
			`;
		}
		const origin = app.gameOrigin || localStorage.getItem('flp_game_origin') || '';
		const mapUrl = origin + `/karte.php?x=${t.x}&y=${t.y}`;
		tr.querySelector('.name-link').href = mapUrl;
		tr.querySelector('.coord-link').href = mapUrl;
		tr.querySelector('.tpl-edit-btn')?.addEventListener('click', async () => {
			const current = list.troopOverrides?.[t.id] || getListTemplate(village, list) || null;
			const next = await openPerTargetTemplateModal(state, list, t, current);
			if (next === undefined) return; // cancelled
			await mutate(st => {
				const l = st.lists[list.id];
				if (!l.troopOverrides) l.troopOverrides = {};
				if (next === null) delete l.troopOverrides[t.id];
				else l.troopOverrides[t.id] = next;
			});
			onChange();
		});

		tr.querySelector('.remove-btn').addEventListener('click', async () => {
			await mutate(st => {
				const l = st.lists[list.id];
				l.targetIds = l.targetIds.filter(id => id !== t.id);
			});
			onChange();
		});
		tbody.appendChild(tr);
	}

	root.appendChild(table);
}

function getListTemplate(village, list) {
	if (!village) return null;
	const key = list.bucketId || list.kind;
	return village.troopTemplates?.[key] || null;
}

function describeTpl(t) {
	if (!t) return null;
	if (Array.isArray(t.units)) return t.units.map(u => `${u.count} ${unitDisplayName(u.unitType)}`).join(' + ');
	if (t.unitType) return `${t.count} ${unitDisplayName(t.unitType)}`;
	return null;
}

function describeTplWithIcons(t) {
	if (!t) return null;
	const fmt = (u) => {
		const icon = iconHtmlFor(u.unitType);
		const txt = `${u.count}`;
		return icon
			? `<span class="tpl-unit">${icon}<span class="tpl-count">${txt}</span></span>`
			: `<span class="tpl-unit">${escapeHtml(u.count + ' ' + unitDisplayName(u.unitType))}</span>`;
	};
	if (Array.isArray(t.units)) return t.units.map(fmt).join(' ');
	if (t.unitType) return fmt(t);
	return null;
}

function describeTemplate(village, list) {
	// Global list: per-village templates live on the list itself
	if (list.scope === 'global') {
		const map = list.troopTemplates || {};
		const count = Object.keys(map).length;
		if (count === 0) return null;
		return `${count} per-village template${count > 1 ? 's' : ''}`;
	}
	if (!village) return null;
	const key = list.bucketId || list.kind;
	const t = village.troopTemplates?.[key];
	if (!t) return null;
	if (Array.isArray(t.units)) return t.units.map(u => `${u.count} ${u.unitType}`).join(' + ');
	if (t.unitType) return `${t.count} ${t.unitType}`;
	return null;
}

function formatBpEnd(ts) {
	const ms = ts - Date.now();
	if (ms <= 0) return 'expired';
	const d = new Date(ts);
	const dateStr = d.toLocaleString(undefined, {
		month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
	});
	const days = Math.floor(ms / 86400000);
	const hours = Math.floor((ms % 86400000) / 3600000);
	const mins = Math.floor((ms % 3600000) / 60000);
	const rel = days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
	return `${dateStr} <span class="bp-rel">(in ${rel})</span>`;
}

function timeAgo(ts) {
	const s = Math.floor((Date.now() - ts) / 1000);
	if (s < 60) return s + 's ago';
	if (s < 3600) return Math.floor(s / 60) + 'm ago';
	if (s < 86400) return Math.floor(s / 3600) + 'h ago';
	return Math.floor(s / 86400) + 'd ago';
}

function escapeHtml(s) {
	return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
}

function inferGameOrigin() {
	// Stored per-session once user opens dashboard from a game page; fall back to empty relative link.
	return localStorage.getItem('flp_game_origin') || '';
}
