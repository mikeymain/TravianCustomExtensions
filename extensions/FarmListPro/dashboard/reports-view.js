import { mutate } from '../lib/storage.js';
import { unitNameByUid } from '../lib/troop-data.js';

const KIND_LABELS = {
	hit: 'Hit',
	cranny: 'Cranny',
	defended: 'Defended',
	scoutSuccess: 'Scout',
	failedScout: 'Failed scout',
	unknown: 'Unknown',
};

const KIND_CLASSES = {
	hit: 'r-kind-hit',
	cranny: 'r-kind-cranny',
	defended: 'r-kind-defended',
	scoutSuccess: 'r-kind-scout',
	failedScout: 'r-kind-failed',
	unknown: 'r-kind-unknown',
};

export function renderReports(root, app, { onChange }) {
	const { state } = app;
	const filters = (app.reportsFilters = app.reportsFilters || { kind: 'all', listId: 'all', q: '', unreadOnly: false });
	app.multiSelectedReportIds = app.multiSelectedReportIds || new Set();
	app._reportRowOrder = [];

	root.innerHTML = '';

	const totalReports = Object.keys(state.reports || {}).length;

	const header = document.createElement('div');
	header.className = 'list-header';
	const title = document.createElement('h2');
	title.textContent = `Reports (${totalReports})`;
	header.appendChild(title);
	root.appendChild(header);

	// Filter bar
	const bar = document.createElement('div');
	bar.className = 'reports-filterbar';

	const kindSel = document.createElement('select');
	for (const [k, v] of [['all', 'All kinds'], ...Object.entries(KIND_LABELS)]) {
		const o = document.createElement('option');
		o.value = k; o.textContent = v;
		if (filters.kind === k) o.selected = true;
		kindSel.appendChild(o);
	}
	kindSel.addEventListener('change', () => { filters.kind = kindSel.value; renderReports(root, app, { onChange }); });

	const listSel = document.createElement('select');
	const allOpt = document.createElement('option');
	allOpt.value = 'all'; allOpt.textContent = 'All lists';
	listSel.appendChild(allOpt);
	const noneOpt = document.createElement('option');
	noneOpt.value = '__none'; noneOpt.textContent = '(unattributed)';
	if (filters.listId === '__none') noneOpt.selected = true;
	listSel.appendChild(noneOpt);
	for (const list of Object.values(state.lists)) {
		const o = document.createElement('option');
		o.value = list.id; o.textContent = list.name;
		if (filters.listId === list.id) o.selected = true;
		listSel.appendChild(o);
	}
	if (filters.listId === 'all') allOpt.selected = true;
	listSel.addEventListener('change', () => { filters.listId = listSel.value; renderReports(root, app, { onChange }); });

	const search = document.createElement('input');
	search.type = 'search';
	search.placeholder = 'Filter by target name or coords…';
	search.value = filters.q;
	search.addEventListener('input', () => { filters.q = search.value.trim().toLowerCase(); renderReports(root, app, { onChange }); });

	const unreadLabel = document.createElement('label');
	unreadLabel.className = 'r-unread-toggle';
	const unreadChk = document.createElement('input');
	unreadChk.type = 'checkbox';
	unreadChk.checked = !!filters.unreadOnly;
	unreadChk.addEventListener('change', () => { filters.unreadOnly = unreadChk.checked; renderReports(root, app, { onChange }); });
	unreadLabel.append(unreadChk, document.createTextNode(' Unread only'));

	const rescrapeAllBtn = document.createElement('button');
	rescrapeAllBtn.textContent = `Rescrape all (${totalReports})`;
	rescrapeAllBtn.disabled = totalReports === 0;
	rescrapeAllBtn.title = 'Re-fetch every stored report — useful after a parser change so new fields backfill.';
	rescrapeAllBtn.addEventListener('click', async () => {
		const ids = Object.keys(state.reports || {});
		if (ids.length === 0) return;
		if (!confirm(`Re-scrape all ${ids.length} report${ids.length > 1 ? 's' : ''}? This opens one background tab per report.`)) return;
		rescrapeAllBtn.disabled = true;
		rescrapeAllBtn.textContent = `Rescraping ${ids.length}…`;
		try {
			const res = await chrome.runtime.sendMessage({ type: 'flp:bulkRescrape', reportIds: ids });
			if (!res?.ok) {
				rescrapeAllBtn.textContent = `Failed: ${res?.error || 'unknown'}`;
				return;
			}
			rescrapeAllBtn.textContent = `Opened ${res.opened} tabs — wait, then refresh`;
		} catch (e) {
			rescrapeAllBtn.textContent = `Failed: ${e.message}`;
		}
	});

	const fetchAllBtn = document.createElement('button');
	fetchAllBtn.textContent = 'Fetch all from inbox';
	fetchAllBtn.title = 'Walk the inbox (up to 10 pages) and pull every report not already in storage.';
	const stopFetchBtn = document.createElement('button');
	stopFetchBtn.textContent = 'Stop';
	stopFetchBtn.style.display = 'none';
	stopFetchBtn.title = 'Cancel the in-flight Fetch all walk';
	stopFetchBtn.addEventListener('click', async () => {
		stopFetchBtn.disabled = true;
		stopFetchBtn.textContent = 'Stopping…';
		try { await chrome.runtime.sendMessage({ type: 'flp:cancelBulkOp' }); } catch {}
	});
	fetchAllBtn.addEventListener('click', async () => {
		fetchAllBtn.disabled = true;
		const orig = fetchAllBtn.textContent;
		fetchAllBtn.textContent = 'Walking inbox…';
		stopFetchBtn.style.display = '';
		stopFetchBtn.disabled = false;
		stopFetchBtn.textContent = 'Stop';
		try {
			const res = await chrome.runtime.sendMessage({ type: 'flp:fetchAllReports' });
			if (!res?.ok) {
				fetchAllBtn.textContent = `Failed: ${res?.error || 'unknown'}`;
			} else if (res.cancelled) {
				fetchAllBtn.textContent = `Stopped • found ${res.found} • opened ${res.opened}`;
			} else {
				fetchAllBtn.textContent = `Found ${res.found} • ${res.newIds} new • opened ${res.opened} tabs`;
			}
			setTimeout(() => { fetchAllBtn.textContent = orig; fetchAllBtn.disabled = false; }, 6000);
		} catch (e) {
			fetchAllBtn.textContent = `Failed: ${e.message}`;
			fetchAllBtn.disabled = false;
		} finally {
			stopFetchBtn.style.display = 'none';
		}
	});

	const markAllBtn = document.createElement('button');
	markAllBtn.textContent = 'Mark all seen';
	markAllBtn.addEventListener('click', async () => {
		const now = Date.now();
		await mutate(st => {
			for (const r of Object.values(st.reports || {})) if (!r.seenAt) r.seenAt = now;
		});
		onChange();
	});

	const cleanAllBtn = document.createElement('button');
	cleanAllBtn.textContent = `Clean all (${totalReports})`;
	cleanAllBtn.title = 'Delete every stored report from history';
	cleanAllBtn.disabled = totalReports === 0;
	cleanAllBtn.addEventListener('click', async () => {
		if (totalReports === 0) return;
		if (!confirm(`Delete all ${totalReports} report${totalReports > 1 ? 's' : ''} from history? This cannot be undone.`)) return;
		await mutate(st => { st.reports = {}; });
		app.multiSelectedReportIds = new Set();
		onChange();
	});

	const clearBtn = document.createElement('button');
	clearBtn.textContent = 'Reset filters';
	clearBtn.addEventListener('click', () => {
		filters.kind = 'all'; filters.listId = 'all'; filters.q = ''; filters.unreadOnly = false;
		renderReports(root, app, { onChange });
	});

	bar.append(kindSel, listSel, search, unreadLabel, markAllBtn, rescrapeAllBtn, fetchAllBtn, stopFetchBtn, cleanAllBtn, clearBtn);
	root.appendChild(bar);

	// Resolve raid → listId for attribution filtering
	const raidToList = {};
	for (const r of Object.values(state.raids || {})) {
		if (r.id && r.listId) raidToList[r.id] = r.listId;
	}

	// Fallback: index every targetId → all lists containing it. When the raid
	// pointer is missing (manual rally-point sends, lost pendingRaid window,
	// etc.) we still want a list attribution in the UI. Picking rules:
	//   1. If the target is an oasis → village-scoped 'oasis' list
	//   2. Else any village-scoped list (distance bucket, etc.)
	//   3. Else any list at all
	// In all cases, prefer over a previously-stored global catch-all.
	const targetLists = {}; // targetId → array of list objects
	for (const list of Object.values(state.lists || {})) {
		for (const tid of list.targetIds || []) {
			(targetLists[tid] ||= []).push(list);
		}
	}
	function pickListForTarget(tid) {
		const matches = targetLists[tid];
		if (!matches || matches.length === 0) return null;
		const target = state.targets?.[tid];
		if (target?.type === 'oasis') {
			const oasis = matches.find(l => l.kind === 'oasis' && l.scope === 'village');
			if (oasis) return oasis.id;
		}
		if (target?.type === 'natar') {
			const natar = matches.find(l => l.kind === 'natar' && l.scope === 'village');
			if (natar) return natar.id;
		}
		const villageScoped = matches.find(l => l.scope === 'village');
		if (villageScoped) return villageScoped.id;
		return matches[0].id;
	}

	const reports = Object.values(state.reports || {})
		// Hide hero adventures stored by older builds before the scrape-time
		// filter landed. They share the /report?id= URL but aren't raids.
		.filter(r => !((r.subject || '').toLowerCase().includes('adventure')))
		// Hide hero-only raids — the hero soloing a target isn't farm activity
		// worth reviewing in the reports tab.
		.filter(r => !r.heroOnly)
		.map(r => {
			let listId = r.raidId ? raidToList[r.raidId] || null : null;
			if (!listId && r.targetId) listId = pickListForTarget(`${r.targetId}`);
			return {
				...r,
				_sortKey: r.when || r.scrapedAt || 0,
				_listId: listId,
			};
		})
		.sort((a, b) => b._sortKey - a._sortKey);

	const filtered = reports.filter(r => {
		if (filters.unreadOnly && r.seenAt) return false;
		if (filters.kind !== 'all' && r.kind !== filters.kind) return false;
		if (filters.listId === '__none' && r._listId) return false;
		if (filters.listId !== 'all' && filters.listId !== '__none' && r._listId !== filters.listId) return false;
		if (filters.q) {
			const tid = r.targetId ? `${r.targetId}` : '';
			const target = state.targets[tid];
			const hay = `${r.subject || ''} ${target?.name || ''} ${target?.x ?? ''}|${target?.y ?? ''} ${tid}`.toLowerCase();
			if (!hay.includes(filters.q)) return false;
		}
		return true;
	});

	if (filtered.length === 0) {
		const empty = document.createElement('div');
		empty.className = 'reports-empty';
		empty.textContent = totalReports === 0
			? 'No reports scraped yet. Send a list and check back after the next inbox poll.'
			: 'No reports match the current filters.';
		root.appendChild(empty);
		return;
	}

	const table = document.createElement('table');
	table.className = 'list-table reports-table';
	table.innerHTML = `
		<thead><tr>
			<th>When</th>
			<th>Kind</th>
			<th>Target</th>
			<th>Troops sent</th>
			<th>List</th>
			<th class="num">Loot</th>
			<th class="num">Losses</th>
			<th></th>
		</tr></thead>
		<tbody></tbody>
	`;
	const tbody = table.querySelector('tbody');
	const origin = app.gameOrigin || (app.gameHost ? `https://${app.gameHost}` : '');

	for (const r of filtered) {
		app._reportRowOrder.push(r.reportId);
		const tr = document.createElement('tr');
		tr.dataset.rid = r.reportId;
		if (!r.seenAt) tr.classList.add('r-unread');
		if (app.multiSelectedReportIds.has(r.reportId)) tr.classList.add('multi-selected');
		const target = r.targetId ? state.targets[`${r.targetId}`] : null;
		const list = r._listId ? state.lists[r._listId] : null;
		const lootSum = r.bounty?.sum || (r.scout?.res?.reduce((a, b) => a + b, 0) || 0);
		const capacity = r.bounty?.capacity || 0;
		const lootCell = capacity
			? `${lootSum.toLocaleString()}/${capacity.toLocaleString()}`
			: (lootSum ? lootSum.toLocaleString() : '');
		const lossesValue = r.resourcesLost != null
			? Number(r.resourcesLost).toLocaleString()
			: '—';
		const troopsSentText = describeUnitMap(r.troopsSent);
		const kindCls = KIND_CLASSES[r.kind] || KIND_CLASSES.unknown;
		const kindLabel = KIND_LABELS[r.kind] || r.kind || 'unknown';
		const targetLabel = target?.name
			? `${escapeHtml(target.name)} <span class="muted">(${target.x}|${target.y})</span>`
			: target ? `(${target.x}|${target.y})` : (r.targetId ? `#${r.targetId}` : '—');

		const reportUrl = origin && r.reportId ? `${origin}/report?id=${r.reportId}&s=1` : null;
		const openLinkHtml = reportUrl ? ` <a class="r-act r-open-report" href="${reportUrl}" target="_blank" rel="noopener" title="Open original report">↗</a>` : '';
		tr.innerHTML = `
			<td>${formatWhen(r.when || r.scrapedAt)}</td>
			<td><span class="r-kind ${kindCls}">${escapeHtml(kindLabel)}</span></td>
			<td>${targetLabel}${openLinkHtml}</td>
			<td>${escapeHtml(troopsSentText)}</td>
			<td>${list ? escapeHtml(list.name) : '<span class="muted">—</span>'}</td>
			<td class="num">${lootCell}</td>
			<td class="num">${lossesValue}</td>
			<td class="row-actions"><button class="remove-btn r-delete" title="Remove this report from history">×</button></td>
		`;
		tr.querySelector('.r-delete').addEventListener('click', async (e) => {
			e.stopPropagation();
			await mutate(st => { delete st.reports[r.reportId]; });
			app.multiSelectedReportIds.delete(r.reportId);
			onChange();
		});
		tbody.appendChild(tr);
	}

	root.appendChild(table);


	// Multi-select on row click — same pattern as targets-table.
	tbody.querySelectorAll('tr[data-rid]').forEach(tr => {
		const rid = tr.dataset.rid;
		tr.addEventListener('mousedown', (e) => {
			if (e.target.closest('button, a, input')) return;
			if (e.shiftKey) e.preventDefault();
		});
		tr.addEventListener('click', (e) => {
			if (e.target.closest('button, a, input')) return;
			if (e.shiftKey && app._lastReportAnchor) {
				e.preventDefault();
				try { window.getSelection()?.removeAllRanges(); } catch {}
				const order = app._reportRowOrder;
				const a = order.indexOf(app._lastReportAnchor);
				const b = order.indexOf(rid);
				if (a !== -1 && b !== -1) {
					const [lo, hi] = a < b ? [a, b] : [b, a];
					for (let i = lo; i <= hi; i++) app.multiSelectedReportIds.add(order[i]);
					tbody.querySelectorAll('tr[data-rid]').forEach(r => {
						r.classList.toggle('multi-selected', app.multiSelectedReportIds.has(r.dataset.rid));
					});
					renderReportBulkBar(app, { onChange });
				}
				return;
			}
			if (e.ctrlKey || e.metaKey) {
				e.preventDefault();
				const next = !app.multiSelectedReportIds.has(rid);
				if (next) app.multiSelectedReportIds.add(rid); else app.multiSelectedReportIds.delete(rid);
				tr.classList.toggle('multi-selected', next);
				app._lastReportAnchor = rid;
				renderReportBulkBar(app, { onChange });
				return;
			}
			app._lastReportAnchor = rid;
		});
	});

	// Drop selections for reports that no longer exist in storage, then render
	// the bulk-action bar. We deliberately keep selections for reports that
	// merely fell out of the *current* filter so the user can toggle the filter
	// without losing their selection.
	for (const id of [...app.multiSelectedReportIds]) {
		if (!state.reports[id]) app.multiSelectedReportIds.delete(id);
	}
	renderReportBulkBar(app, { onChange });
}

function renderReportBulkBar(app, { onChange }) {
	const existing = document.getElementById('report-bulk-bar');
	if (existing) existing.remove();
	const ids = [...(app.multiSelectedReportIds || [])];
	if (ids.length === 0) return;

	const bar = document.createElement('div');
	bar.id = 'report-bulk-bar';
	bar.className = 'bulk-bar bulk-bar-targets';
	bar.innerHTML = `
		<span class="bulk-count">${ids.length} report${ids.length > 1 ? 's' : ''} selected</span>
		<button class="rb-seen">Mark seen</button>
		<button class="rb-rescrape">Rescrape</button>
		<button class="rb-delete">Delete</button>
		<button class="rb-clear">Clear selection</button>
	`;
	document.body.appendChild(bar);

	bar.querySelector('.rb-seen').addEventListener('click', async () => {
		const now = Date.now();
		await mutate(st => {
			for (const id of ids) if (st.reports[id]) st.reports[id].seenAt = now;
		});
		app.multiSelectedReportIds.clear();
		onChange();
	});
	bar.querySelector('.rb-rescrape').addEventListener('click', async () => {
		const btn = bar.querySelector('.rb-rescrape');
		btn.disabled = true;
		btn.textContent = `Rescraping ${ids.length}…`;
		try {
			const res = await chrome.runtime.sendMessage({ type: 'flp:bulkRescrape', reportIds: ids });
			if (!res?.ok) alert(res?.error || 'Rescrape failed');
		} catch (e) { alert(`Rescrape error: ${e.message}`); }
		app.multiSelectedReportIds.clear();
		onChange();
	});
	bar.querySelector('.rb-delete').addEventListener('click', async () => {
		if (!confirm(`Delete ${ids.length} report${ids.length > 1 ? 's' : ''} from history?`)) return;
		await mutate(st => { for (const id of ids) delete st.reports[id]; });
		app.multiSelectedReportIds.clear();
		onChange();
	});
	bar.querySelector('.rb-clear').addEventListener('click', () => {
		app.multiSelectedReportIds.clear();
		onChange();
	});
}

function formatWhen(ts) {
	if (!ts) return '';
	const d = new Date(ts);
	const diff = Date.now() - ts;
	if (diff < 86_400_000) {
		return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	}
	if (diff < 7 * 86_400_000) {
		return d.toLocaleDateString([], { weekday: 'short' }) + ' ' +
			d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	}
	return d.toLocaleDateString();
}

function describeUnitMap(units) {
	if (!units) return '—';
	const entries = Object.entries(units).filter(([, n]) => n > 0);
	if (entries.length === 0) return '—';
	return entries.map(([k, n]) => `${n}×${unitNameByUid(k)}`).join(', ');
}


function escapeHtml(s) {
	return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
