import { mutate } from '../lib/storage.js';
import { distance } from '../lib/distance.js';
import { sendList, sendTarget, fetchTroopsAtVillage } from './send-list.js';
import { renderTargetBulkBar } from './bulk-actions.js';
import { openEditTemplateModal, openPerTargetTemplateModal } from './edit-template.js';
import { iconHtmlFor } from '../lib/unit-icons.js';
import { unitDisplayName, unitNameByUid } from '../lib/troop-data.js';
import { isSkipTemplate, branchLabel } from '../lib/branch.js';
import { listOrder, parseCategoryId } from './sidebar.js';

// Resolve the live Travian origin: prefer the value the dashboard pulled from
// an open game tab; fall back to whatever the user's last session cached in
// localStorage. Returns '' when nothing is known.
function gameOrigin(app) {
	return app.gameOrigin || localStorage.getItem('flp_game_origin') || '';
}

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

	// Reset per-list target multi-selection state when the displayed list changes
	if (app._lastTargetListId !== list.id) {
		app.multiSelectedTargetIds = new Set();
		app._lastTargetAnchor = null;
		app._lastTargetListId = list.id;
	}
	app.multiSelectedTargetIds = app.multiSelectedTargetIds || new Set();
	app._targetRowOrder = [];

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
	sentSpan.className = 'last-sent-timer';
	const renderSent = () => {
		sentSpan.textContent = list.lastSentAt
			? `Last sent: ${formatHMS(Date.now() - list.lastSentAt)} ago`
			: 'Never sent';
	};
	renderSent();
	metaBar.appendChild(sentSpan);
	if (app._sentTimerId) clearInterval(app._sentTimerId);
	if (list.lastSentAt) {
		app._sentTimerId = setInterval(() => {
			if (!sentSpan.isConnected) { clearInterval(app._sentTimerId); app._sentTimerId = null; return; }
			renderSent();
		}, 1000);
	}

	// Troop template (shown + editable). Each distance/oasis list is
	// single-branch and stores its one template on the list object.
	{
		const tpl = village ? getListTemplate(list, village) : null;
		const tplWithIcons = tpl ? describeTplWithIcons(tpl) : null;
		const tplTxt = describeTemplate(list, village);
		const tplBtn = document.createElement('button');
		tplBtn.className = 'tpl-btn';
		tplBtn.innerHTML = tplWithIcons
			? `<span class="tpl-btn-label">Troops:</span> ${tplWithIcons}`
			: (tplTxt ? `Troops: ${escapeHtml(tplTxt)}` : 'Set troop template…');
		tplBtn.addEventListener('click', async () => {
			const newTpl = await openEditTemplateModal(state, list);
			if (!newTpl) return;
			await mutate(st => {
				const l = st.lists[list.id];
				if (!l) return;
				if (newTpl.__global) {
					l.troopTemplates = newTpl.troopTemplates;
				} else {
					l.template = newTpl;
				}
			});
			onChange();
		});
		metaBar.appendChild(tplBtn);
	}

	// OasisCalc import — only on per-village oasis lists
	if (list.kind === 'oasis' && list.scope === 'village' && village) {
		const importWrap = document.createElement('span');
		importWrap.className = 'oasiscalc-import';
		const radiusInput = document.createElement('input');
		radiusInput.type = 'number';
		radiusInput.min = '1';
		radiusInput.step = '1';
		radiusInput.value = state.settings?.lastOasisImportRadius || 15;
		radiusInput.title = 'Import radius (tiles), centered on this village';
		radiusInput.style.width = '52px';
		const importBtn = document.createElement('button');
		importBtn.textContent = 'Import from OasisCalc';
		importBtn.title = 'Pull known oases from OasisCalc within the given radius';
		importBtn.addEventListener('click', async () => {
			const radius = parseFloat(radiusInput.value);
			if (!Number.isFinite(radius) || radius <= 0) { alert('Enter a positive radius.'); return; }
			importBtn.disabled = true;
			importBtn.textContent = 'Importing…';
			try {
				await mutate(st => { st.settings.lastOasisImportRadius = radius; });
				const res = await chrome.runtime.sendMessage({
					type: 'flp:importOasesFromCalc',
					listId: list.id,
					villageId: village.id,
					radius,
				});
				if (!res?.ok) { alert(res?.error || 'Import failed.'); return; }
				const skipped = res.inRange - res.added;
				alert(
					`OasisCalc returned ${res.totalFromCalc} oases.\n` +
					`Within radius ${radius}: ${res.inRange}\n` +
					`Added to this list: ${res.added}` +
					(skipped > 0 ? `\nAlready in list: ${skipped}` : '')
				);
				onChange();
			} catch (e) {
				alert(`Import error: ${e.message}`);
			} finally {
				importBtn.disabled = false;
				importBtn.textContent = 'Import from OasisCalc';
			}
		});
		importWrap.append(document.createTextNode('Radius:'), radiusInput, importBtn);
		metaBar.appendChild(importWrap);
	}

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

	// BP list: re-scan every protected village. Those whose protection has ended
	// are updated and moved into their normal distance/oasis/natar lists.
	if (list.kind === 'beginnersProtection' && list.scope === 'global' && list.targetIds.length > 0) {
		const scanBtn = document.createElement('button');
		const idleLabel = `Scan protection (${list.targetIds.length})`;
		scanBtn.textContent = idleLabel;
		scanBtn.title = "Re-check each village via tile-details. Villages whose beginner's protection has ended are moved into their distance/oasis lists.";
		scanBtn.addEventListener('click', async () => {
			scanBtn.disabled = true;
			scanBtn.textContent = 'Scanning…';
			try {
				const coords = list.targetIds
					.map(id => state.targets[id])
					.filter(Boolean)
					.map(t => ({ x: t.x, y: t.y }));
				if (coords.length === 0) { alert('No targets to scan.'); return; }
				const res = await chrome.runtime.sendMessage({ type: 'flp:fetchTileDetails', coords });
				if (!res?.ok) { alert(res?.error || 'Scan failed.'); return; }
				const released = res.released || 0;
				alert(released > 0
					? `${released} village${released === 1 ? '' : 's'} came out of protection and moved into their lists.`
					: 'Scanned — no villages have come out of protection yet.');
				onChange();
			} catch (e) {
				alert(`Scan error: ${e.message}`);
			} finally {
				scanBtn.disabled = false;
				scanBtn.textContent = idleLabel;
			}
		});
		metaBar.appendChild(scanBtn);
	}

	if (list.kind === 'oasis' && list.targetIds.length > 0) {
		const animalsBtn = document.createElement('button');
		animalsBtn.textContent = 'Refresh animals';
		animalsBtn.title = 'Pull oasis animal counts from OasisCalc (only oases you have already scanned will be updated)';
		animalsBtn.addEventListener('click', async () => {
			animalsBtn.disabled = true;
			const idle = animalsBtn.textContent;
			animalsBtn.textContent = 'Refreshing…';
			try {
				const res = await chrome.runtime.sendMessage({ type: 'flp:refreshOasisAnimals', listId: list.id });
				if (!res?.ok) { alert(res?.error || 'Refresh failed.'); return; }
				if (res.updated === 0 && res.unscanned > 0) {
					alert(`No animal data updated. ${res.unscanned} oases in this list have not been scanned in OasisCalc yet — open OasisCalc and walk the map first.`);
				}
				onChange();
			} catch (e) {
				alert(`Refresh error: ${e.message}`);
			} finally {
				animalsBtn.disabled = false;
				animalsBtn.textContent = idle;
			}
		});
		metaBar.appendChild(animalsBtn);
	}

	if (list.targetIds.length > 0) {
		const disabledSet = new Set(list.disabledTargetIds || []);
		const openableIds = list.targetIds.filter(id => !disabledSet.has(id));
		const openAllBtn = document.createElement('button');
		const idleLabel = `Open all (${openableIds.length})`;
		openAllBtn.textContent = idleLabel;
		openAllBtn.title = 'Open one tab per target.';
		let running = false;
		let cancelled = false;
		openAllBtn.addEventListener('click', async () => {
			if (running) { cancelled = true; openAllBtn.textContent = 'Cancelling…'; return; }
			running = true;
			cancelled = false;
			try {
				const origin = gameOrigin(app);
				if (!origin) { alert('No Travian tab open — open the game first.'); openAllBtn.textContent = idleLabel; running = false; return; }

				const toOpen = openableIds;
				let opened = 0;
				for (const tid of toOpen) {
					if (cancelled) break;
					const t = state.targets[tid];
					if (!t) continue;
					const url = `${origin}/karte.php?x=${t.x}&y=${t.y}`;
					await chrome.tabs.create({ url, active: false });
					opened++;
					openAllBtn.textContent = `Cancel (${opened}/${toOpen.length})`;
					if (opened < toOpen.length) {
						await new Promise(r => setTimeout(r, 250));
					}
				}
				openAllBtn.textContent = cancelled ? `Cancelled (${opened})` : `Opened ${opened}`;
			} catch (e) {
				alert('Open all failed: ' + e.message);
				openAllBtn.textContent = idleLabel;
			} finally {
				running = false;
			}
		});
		metaBar.appendChild(openAllBtn);
	}

	// Clear all targets from this list. Targets stay in storage (and in any
	// other lists they belong to) — only this list's membership is wiped.
	if (list.targetIds.length > 0) {
		const clearBtn = document.createElement('button');
		clearBtn.textContent = `Clear all (${list.targetIds.length})`;
		clearBtn.title = 'Remove every target from this list';
		clearBtn.addEventListener('click', async () => {
			if (!confirm(`Remove all ${list.targetIds.length} targets from "${list.name}"?`)) return;
			await mutate(st => {
				const l = st.lists[list.id];
				if (!l) return;
				l.targetIds = [];
				l.disabledTargetIds = [];
			});
			onChange();
		});
		metaBar.appendChild(clearBtn);
	}

	// Troop count display — for village-scoped lists where troop budget matters.
	if (village && list.scope === 'village') {
		app._villageTroopsCache = app._villageTroopsCache || {};
		const cached = app._villageTroopsCache[village.id];
		const troopsBox = document.createElement('span');
		troopsBox.className = 'village-troops-box';
		troopsBox.title = `Troops at ${village.name}`;
		const renderTroops = (troops, when) => {
			if (!troops || Object.keys(troops).length === 0) {
				troopsBox.innerHTML = `<span class="village-troops-empty">No troop data — click Fetch troops</span>`;
				return;
			}
			const parts = Object.entries(troops)
				.filter(([, n]) => n > 0)
				.map(([unitType, n]) => {
					const icon = iconHtmlFor(unitType);
					const label = icon
						? `${icon}<span class="vt-count">${n.toLocaleString()}</span>`
						: `<span class="vt-count">${n.toLocaleString()} ${escapeHtml(unitDisplayName(unitType))}</span>`;
					return `<span class="village-troops-unit" title="${escapeHtml(unitDisplayName(unitType))}">${label}</span>`;
				});
			const ts = when ? ` <span class="vt-when">(${timeAgo(when)})</span>` : '';
			troopsBox.innerHTML = parts.length
				? `<span class="vt-label">Troops:</span> ${parts.join(' ')}${ts}`
				: `<span class="village-troops-empty">No troops at this village</span>`;
		};
		renderTroops(cached?.troops, cached?.when);
		metaBar.appendChild(troopsBox);

		const fetchTroopsBtn = document.createElement('button');
		fetchTroopsBtn.className = 'btn-fetch-troops';
		fetchTroopsBtn.textContent = '⟳';
		fetchTroopsBtn.title = `Fetch current troop counts at ${village.name}`;
		fetchTroopsBtn.addEventListener('click', async () => {
			const origin = gameOrigin(app);
			if (!origin) { alert('No Travian tab open — open the game first.'); return; }
			fetchTroopsBtn.disabled = true;
			fetchTroopsBtn.classList.add('spinning');
			try {
				const troops = await fetchTroopsAtVillage(origin, village.id);
				app._villageTroopsCache[village.id] = { troops, when: Date.now() };
				renderTroops(troops, Date.now());
			} catch (e) {
				alert('Fetch failed: ' + e.message);
			} finally {
				fetchTroopsBtn.disabled = false;
				fetchTroopsBtn.classList.remove('spinning');
			}
		});
		metaBar.appendChild(fetchTroopsBtn);
	}

	const isBp = list.scope === 'global' && list.kind === 'beginnersProtection';
	const isOasis = list.kind === 'oasis';

	// Per-list sort state. Default: distance ascending (closest first) for
	// village-scoped lists with a sender village; otherwise name ascending.
	app.listSort = app.listSort || {};
	const defaultSortKey = village && !isBp ? 'distance' : 'name';
	const sort = app.listSort[list.id] = app.listSort[list.id] || { key: defaultSortKey, dir: 'asc' };
	const sortOptions = isBp
		? [['name', 'Name'], ['coords', 'Coords'], ['type', 'Type'], ['pop', 'Pop'], ['bpEnds', 'BP ends']]
		: [
			...(village ? [['distance', 'Distance']] : []),
			['name', 'Name'], ['coords', 'Coords'],
			...(isOasis ? [] : [['type', 'Type'], ['pop', 'Pop']]),
			['lastHit', 'Time since sent'],
			['loot', 'Last hit'], ['profit', 'Profit'],
			['profit3h', 'Profit 3h'], ['profit24h', 'Profit 24h'], ['profit3d', 'Profit 3d'],
		];
	if (!sortOptions.some(([k]) => k === sort.key)) sort.key = sortOptions[0][0];

	const sortWrap = document.createElement('span');
	sortWrap.className = 'list-sort';
	const sortSel = document.createElement('select');
	sortSel.title = 'Sort targets';
	for (const [k, label] of sortOptions) {
		const o = document.createElement('option');
		o.value = k; o.textContent = label;
		if (sort.key === k) o.selected = true;
		sortSel.appendChild(o);
	}
	sortSel.addEventListener('change', () => { sort.key = sortSel.value; persistSort(app); onChange(); });
	const dirBtn = document.createElement('button');
	dirBtn.className = 'list-sort-dir';
	dirBtn.textContent = sort.dir === 'asc' ? '↑' : '↓';
	dirBtn.title = sort.dir === 'asc' ? 'Ascending — click to reverse' : 'Descending — click to reverse';
	dirBtn.addEventListener('click', () => { sort.dir = sort.dir === 'asc' ? 'desc' : 'asc'; persistSort(app); onChange(); });
	sortWrap.append(document.createTextNode('Sort: '), sortSel, dirBtn);
	metaBar.appendChild(sortWrap);

	const enabledCount = list.targetIds.filter(id => !(list.disabledTargetIds || []).includes(id)).length;
	{
		const sendBtn = document.createElement('button');
		sendBtn.className = 'primary';
		sendBtn.textContent = `Send list (${enabledCount})`;
		sendBtn.disabled = enabledCount === 0;
		sendBtn.addEventListener('click', async () => {
			sendBtn.disabled = true;
			sendBtn.textContent = 'Checking troops…';
			try {
				if (village) {
					const origin = gameOrigin(app);
					if (origin) {
						try {
							const troops = await fetchTroopsAtVillage(origin, village.id);
							app._villageTroopsCache = app._villageTroopsCache || {};
							app._villageTroopsCache[village.id] = { troops, when: Date.now() };
						} catch { /* non-fatal — sendList re-fetches anyway */ }
					}
				}
				sendBtn.textContent = 'Opening…';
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
	}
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

	const arrow = (k) => sort.key === k ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
	const sortableTh = (k, label) => `<th class="sortable" data-sortkey="${k}">${label}${arrow(k)}</th>`;

	const table = document.createElement('table');
	table.className = 'targets-table';
	table.innerHTML = isBp
		? `
		<thead>
			<tr>
				${sortableTh('name', 'Name')}
				${sortableTh('coords', 'Coords')}
				${sortableTh('type', 'Type')}
				${sortableTh('pop', 'Pop')}
				<th>Tags</th>
				${sortableTh('bpEnds', 'BP ends')}
				<th></th>
			</tr>
		</thead>
		<tbody></tbody>
		`
		: `
		<thead>
			<tr>
				${sortableTh('name', 'Name')}
				${sortableTh('coords', 'Coords')}
				${isOasis ? '' : sortableTh('type', 'Type')}
				${village ? sortableTh('distance', 'Dist') : '<th>Dist</th>'}
				${isOasis ? '' : sortableTh('pop', 'Pop')}
				${isOasis ? '<th>Animals</th>' : ''}
				<th>Troops</th>
				${isOasis ? '' : '<th>Tags</th>'}
				${sortableTh('lastHit', 'Time since sent')}
				${sortableTh('loot', 'Last hit')}
				${sortableTh('profit', 'Profit')}
				<th></th>
			</tr>
		</thead>
		<tbody></tbody>
	`;
	const tbody = table.querySelector('tbody');

	// Sort targets by current sort state
	const aggCache = new Map();
	const aggFor = (tid) => {
		if (!aggCache.has(tid)) aggCache.set(tid, aggregateRaidsFor(state, list.id, tid));
		return aggCache.get(tid);
	};
	const sortValue = (tid) => {
		const t = state.targets[tid];
		if (!t) return null;
		switch (sort.key) {
			case 'name': return (t.name || '').toLowerCase();
			case 'coords': return t.x * 100000 + t.y;
			case 'type': return t.type || '';
			case 'distance': return village ? distance(village, t, mapSize) : 0;
			case 'pop': return t.population ?? -1;
			case 'lastHit': return aggFor(tid).lastSentAny || 0;
			case 'loot': return aggFor(tid).lastHitLoot ?? -1;
			case 'profit': return aggFor(tid).profit ?? -Infinity;
			case 'profit3h':  return aggFor(tid).profit3h  ?? -Infinity;
			case 'profit24h': return aggFor(tid).profit24h ?? -Infinity;
			case 'profit3d':  return aggFor(tid).profit3d  ?? -Infinity;
			case 'bpEnds': return t.bpEndsAt || 0;
			default: return 0;
		}
	};
	const sortedTids = [...list.targetIds].sort((a, b) => {
		const va = sortValue(a), vb = sortValue(b);
		let cmp;
		if (typeof va === 'string') cmp = va.localeCompare(vb);
		else cmp = (va > vb ? 1 : va < vb ? -1 : 0);
		return sort.dir === 'desc' ? -cmp : cmp;
	});

	table.querySelectorAll('th.sortable').forEach(th => {
		th.style.cursor = 'pointer';
		th.addEventListener('click', () => {
			const k = th.dataset.sortkey;
			if (sort.key === k) sort.dir = sort.dir === 'asc' ? 'desc' : 'asc';
			else { sort.key = k; sort.dir = 'asc'; }
			persistSort(app);
			onChange();
		});
	});

	const disabledTidSet = new Set(list.disabledTargetIds || []);
	for (const tid of sortedTids) {
		const t = state.targets[tid];
		if (!t) continue;
		app._targetRowOrder.push(tid);
		const tr = document.createElement('tr');
		tr.dataset.tid = tid;
		if (app.multiSelectedTargetIds.has(tid)) tr.classList.add('multi-selected');
		const isDisabled = disabledTidSet.has(tid);
		if (isDisabled) tr.classList.add('target-disabled');

		const distCell = village ? distance(village, t, mapSize).toFixed(2) : '—';
		const tagHtml = (t.tags || []).map(tag => `<span class="tag tag-${tag}">${tag}</span>`).join(' ');

		const displayName = t.name ? escapeHtml(t.name) : `<span class="unknown-name">unknown</span>`;
		const override = list.troopOverrides?.[t.id];

		const tplCellHtml = (() => {
			if (isSkipTemplate(override)) {
				return `<button class="tpl-edit-btn" title="Edit troops for this target"><span class="tpl-skip" title="this target is skipped">skip</span></button>`;
			}
			const effectiveTpl = override || getListTemplate(list, village);
			const tplDesc = describeTplWithIcons(effectiveTpl) || '—';
			const inner = override
				? `<span class="tpl-override" title="per-target override">${tplDesc}</span>`
				: `<span class="tpl-inherit" title="inherits list template">${tplDesc}</span>`;
			return `<button class="tpl-edit-btn" title="Edit troops for this target">${inner}</button>`;
		})();

		const sendActionsHtml = `<button class="send-one-btn" data-tid="${t.id}" title="Send only this target">▶</button>`;
		const toggleBtnHtml = `<button class="toggle-disabled-btn" data-tid="${t.id}" title="${isDisabled ? 'Enable — include in send/open' : 'Disable — skip on send/open'}">${isDisabled ? '⏵' : '⏸'}</button>`;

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
			const agg = aggCache.get(t.id) || aggregateRaidsFor(state, list.id, t.id);
			const lastHitCell = renderLastSentCell(agg);
			const lootCell = renderLootCell(agg);
			const profitCell = renderProfitCell(agg);
			tr.innerHTML = `
				<td><a class="name-link" href="#" target="_blank">${displayName}</a></td>
				<td><a class="coord-link" href="#" target="_blank">(${t.x}|${t.y})</a></td>
				${isOasis ? '' : `<td>${t.type}</td>`}
				<td>${distCell}</td>
				${isOasis ? '' : `<td>${t.population ?? '—'}</td>`}
				${isOasis ? `<td class="animals-cell">${describeAnimals(t)}</td>` : ''}
				<td class="tpl-cell">${tplCellHtml}</td>
				${isOasis ? '' : `<td>${tagHtml}</td>`}
				<td>${lastHitCell}</td>
				<td>${lootCell}</td>
				<td>${profitCell}</td>
				<td class="row-actions">
					${sendActionsHtml}
					${toggleBtnHtml}
					<button class="remove-btn" data-tid="${t.id}" title="Remove from this list">×</button>
				</td>
			`;
		}
		const origin = gameOrigin(app);
		const mapUrl = origin + `/karte.php?x=${t.x}&y=${t.y}`;
		tr.querySelector('.name-link').href = mapUrl;
		tr.querySelector('.coord-link').href = mapUrl;
		tr.querySelectorAll('.tpl-edit-btn').forEach(btn => {
			btn.addEventListener('click', async () => {
				const current = list.troopOverrides?.[t.id] || getListTemplate(list, village) || null;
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
		});

		tr.querySelectorAll('.send-one-btn').forEach(btn => btn.addEventListener('click', async (e) => {
			btn.disabled = true;
			const original = btn.textContent;
			btn.textContent = '…';
			try {
				const res = await sendTarget(app, list, t);
				if (!res.ok) { alert(res.reason || 'Send failed.'); return; }
				onChange();
			} catch (err) {
				alert(`Send error: ${err.message}`);
			} finally {
				btn.disabled = false;
				btn.textContent = original;
			}
		}));

		tr.querySelector('.toggle-disabled-btn')?.addEventListener('click', async () => {
			await mutate(st => {
				const l = st.lists[list.id];
				if (!l) return;
				l.disabledTargetIds = l.disabledTargetIds || [];
				const i = l.disabledTargetIds.indexOf(t.id);
				if (i >= 0) l.disabledTargetIds.splice(i, 1);
				else l.disabledTargetIds.push(t.id);
			});
			onChange();
		});

		tr.querySelector('.remove-btn').addEventListener('click', async () => {
			await mutate(st => {
				const l = st.lists[list.id];
				l.targetIds = l.targetIds.filter(id => id !== t.id);
				if (Array.isArray(l.disabledTargetIds)) {
					l.disabledTargetIds = l.disabledTargetIds.filter(id => id !== t.id);
				}
			});
			onChange();
		});

		// Multi-select on row click — same pattern as the list sidebar.
		// Buttons/links inside the row keep their own behavior.
		// preventDefault on mousedown stops the browser from starting a text
		// selection when the user shift-clicks across rows.
		tr.addEventListener('mousedown', (e) => {
			if (e.target.closest('button, a, input')) return;
			if (e.shiftKey) e.preventDefault();
		});
		tr.addEventListener('click', (e) => {
			if (e.target.closest('button, a, input')) return;
			if (e.shiftKey && app._lastTargetAnchor) {
				e.preventDefault();
				try { window.getSelection()?.removeAllRanges(); } catch {}
				const order = app._targetRowOrder;
				const a = order.indexOf(app._lastTargetAnchor);
				const b = order.indexOf(t.id);
				if (a !== -1 && b !== -1) {
					const [lo, hi] = a < b ? [a, b] : [b, a];
					for (let i = lo; i <= hi; i++) app.multiSelectedTargetIds.add(order[i]);
					renderTargetBulkBar(app, { onChange, list });
					tbody.querySelectorAll('tr[data-tid]').forEach(r => {
						r.classList.toggle('multi-selected', app.multiSelectedTargetIds.has(r.dataset.tid));
					});
				}
				return;
			}
			if (e.ctrlKey || e.metaKey) {
				e.preventDefault();
				const next = !app.multiSelectedTargetIds.has(t.id);
				if (next) app.multiSelectedTargetIds.add(t.id); else app.multiSelectedTargetIds.delete(t.id);
				tr.classList.toggle('multi-selected', next);
				app._lastTargetAnchor = t.id;
				renderTargetBulkBar(app, { onChange, list });
				return;
			}
			app._lastTargetAnchor = t.id;
		});

		tbody.appendChild(tr);
	}

	// List-level profit summary (sum of every target's aggregate). Skipped
	// for BP lists (no raid stats) and when nothing has resolved yet.
	if (!isBp) {
		const totals = { profit: 0, profit1h: 0, profit3h: 0, profit24h: 0, profit3d: 0, resolved: 0 };
		for (const tid of list.targetIds) {
			const a = aggFor(tid);
			totals.profit    += a.profit    || 0;
			totals.profit1h  += a.profit1h  || 0;
			totals.profit3h  += a.profit3h  || 0;
			totals.profit24h += a.profit24h || 0;
			totals.profit3d  += a.profit3d  || 0;
			totals.resolved  += a.resolvedCount || 0;
		}
		if (totals.resolved > 0) {
			const summary = document.createElement('div');
			summary.className = 'list-profit-summary';
			summary.innerHTML = `<span class="lps-label">List profit</span>`
				+ formatProfit(totals.profit)
				+ formatProfitWindow('1h',  totals.profit1h)
				+ formatProfitWindow('3h',  totals.profit3h)
				+ formatProfitWindow('24h', totals.profit24h)
				+ formatProfitWindow('3d',  totals.profit3d);
			root.appendChild(summary);
		}
	}

	root.appendChild(table);

	// Drop selections for targets no longer in this list, then render the bar
	const stillInList = new Set(list.targetIds);
	for (const id of [...app.multiSelectedTargetIds]) {
		if (!stillInList.has(id)) app.multiSelectedTargetIds.delete(id);
	}
	renderTargetBulkBar(app, { onChange, list });
}

// Branch category view — opened by clicking Infantry / Cavalry in the sidebar.
// Shows every range/oasis list for that village + branch with aggregate profit
// and last-sent, plus a category-level template the lists inherit.
export function renderCategory(root, app, { onChange, onSelectList }) {
	const { state, selectedListId } = app;
	const parsed = parseCategoryId(selectedListId);
	const village = parsed && state.villages[parsed.villageId];
	if (!village) { renderPlaceholder(root, state); return; }
	const branch = parsed.branch;

	const lists = Object.values(state.lists)
		.filter(l => l.villageId === village.id && l.branch === branch && l.targetIds.length > 0)
		.sort(listOrder);

	root.innerHTML = '';

	const header = document.createElement('div');
	header.className = 'list-header';
	const title = document.createElement('h2');
	title.textContent = branch === 'infantry' ? 'Infantry' : 'Cavalry';
	const sub = document.createElement('span');
	sub.className = 'list-subtitle';
	sub.textContent = ` — ${village.name}`;
	title.appendChild(sub);
	header.appendChild(title);

	// Category-level template: lists under this branch inherit it unless they
	// set their own. Reuses the template modal via a village-scoped pseudo-list.
	const metaBar = document.createElement('div');
	metaBar.className = 'list-meta';
	const catTpl = village.branchTemplates?.[branch] || null;
	const catTplBtn = document.createElement('button');
	catTplBtn.className = 'tpl-btn';
	const catDesc = catTpl ? describeTplWithIcons(catTpl) : null;
	catTplBtn.innerHTML = catDesc
		? `<span class="tpl-btn-label">${branchLabel(branch)} default troops:</span> ${catDesc}`
		: `Set ${branchLabel(branch)} default troops…`;
	catTplBtn.addEventListener('click', async () => {
		const pseudo = {
			scope: 'village', villageId: village.id, kind: branch,
			name: `${branch === 'infantry' ? 'Infantry' : 'Cavalry'} default`,
			template: catTpl,
		};
		const next = await openEditTemplateModal(state, pseudo);
		if (!next) return;
		await mutate(st => {
			const v = st.villages[village.id];
			if (!v) return;
			if (!v.branchTemplates) v.branchTemplates = { infantry: null, cavalry: null };
			v.branchTemplates[branch] = next;
		});
		onChange();
	});
	metaBar.appendChild(catTplBtn);
	header.appendChild(metaBar);
	root.appendChild(header);

	if (lists.length === 0) {
		const empty = document.createElement('div');
		empty.className = 'empty-list';
		empty.textContent = 'No targets routed into this branch yet. Add targets from the sidebar.';
		root.appendChild(empty);
		return;
	}

	const table = document.createElement('table');
	table.className = 'targets-table';
	table.innerHTML = `
		<thead><tr>
			<th>List</th><th>Targets</th><th>Last sent</th><th>Profit</th><th>Troops</th>
		</tr></thead>
		<tbody></tbody>`;
	const tbody = table.querySelector('tbody');

	for (const list of lists) {
		// Aggregate profit + last-sent across the list's targets.
		let profit = 0, resolved = 0, lastSent = 0;
		for (const tid of list.targetIds) {
			const agg = aggregateRaidsFor(state, list.id, tid);
			profit += agg.profit || 0;
			resolved += agg.resolvedCount || 0;
			if (agg.lastSentAny && agg.lastSentAny > lastSent) lastSent = agg.lastSentAny;
		}
		const tplTxt = describeTemplate(list, village);
		const tplLabel = tplTxt
			? `${escapeHtml(tplTxt)}${list.template ? '' : ' <span class="muted">(inherited)</span>'}`
			: 'Set troop template…';
		const tr = document.createElement('tr');
		tr.innerHTML = `
			<td><a class="name-link" href="#">${escapeHtml(list.name)}</a></td>
			<td class="num">${list.targetIds.length}</td>
			<td>${lastSent ? `${formatHMS(Date.now() - lastSent)} ago` : '<span class="muted">never</span>'}</td>
			<td>${resolved > 0 ? formatProfit(profit) : '<span class="muted">—</span>'}</td>
			<td><button class="tpl-edit-btn">${tplLabel}</button></td>
		`;
		tr.querySelector('.name-link').addEventListener('click', (e) => {
			e.preventDefault();
			onSelectList?.(list.id);
		});
		tr.querySelector('.tpl-edit-btn').addEventListener('click', async () => {
			const next = await openEditTemplateModal(state, list);
			if (!next) return;
			await mutate(st => {
				const l = st.lists[list.id];
				if (l) l.template = next;
			});
			onChange();
		});
		tbody.appendChild(tr);
	}
	root.appendChild(table);
}

// Effective template for a distance/oasis list: its own override, else the
// branch-category default on the owning village.
function getListTemplate(list, village) {
	return list.template || village?.branchTemplates?.[list.branch] || null;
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

function describeTemplate(list, village) {
	// Global list: per-village templates live on the list itself
	if (list.scope === 'global') {
		const map = list.troopTemplates || {};
		const count = Object.keys(map).length;
		if (count === 0) return null;
		return `${count} per-village template${count > 1 ? 's' : ''}`;
	}
	const t = getListTemplate(list, village);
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

function formatHMS(ms) {
	const total = Math.max(0, Math.floor(ms / 1000));
	const days = Math.floor(total / 86400);
	const h = Math.floor((total % 86400) / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	const pad = n => String(n).padStart(2, '0');
	const hms = `${pad(h)}:${pad(m)}:${pad(s)}`;
	return days > 0 ? `${days}d ${hms}` : hms;
}

// Aggregate from the report store (the authoritative source). Reports without
// a linked raid (manual/out-of-band sends) are still counted: orphan reports
// with no listId are attributed to the list currently being aggregated, since
// the target is a member of that list. When a report does have a linked raid
// we prefer the raid's loss-adjusted profit; otherwise we fall back to bounty
// (assume 0 losses).
function aggregateRaidsFor(state, listId, targetId) {
	let lootTotal = 0;
	let profit = 0;
	let resolvedCount = 0;
	let lastHitAt = null;
	let lastHitRid = -1;
	let lastHitLoot = null;
	let lastSentAny = null;
	let profit1h = 0;
	let profit3h = 0;
	let profit24h = 0;
	let profit3d = 0;
	const now = Date.now();
	const t1h  = now - 1 * 3600 * 1000;
	const t3h  = now - 3 * 3600 * 1000;
	const t24h = now - 24 * 3600 * 1000;
	const t3d  = now - 3 * 24 * 3600 * 1000;
	const raids = state.raids || {};
	for (const r of Object.values(state.reports || {})) {
		if (r.targetId !== targetId) continue;
		if (r.listId && r.listId !== listId) continue;
		if (r.kind === 'unknown') continue;
		// Hero-only hits on oasis targets don't count toward profit — the hero
		// loot is incidental and we don't want it skewing the per-target stats.
		// Match by stored subject (oasis raids have "oasis" in the subject) or by
		// the target's recorded type, so this catches oasis targets in distance
		// lists too — not just kind='oasis' lists.
		if (r.heroOnly) {
			const isOasis = state.targets?.[r.targetId]?.type === 'oasis'
				|| /\boasis\b/i.test(r.subject || '');
			if (isOasis) continue;
		}
		const linkedRaid = r.raidId ? raids[r.raidId] : null;
		const ts = r.when || linkedRaid?.sentAt || 0;
		// reportId is Travian's monotonic counter — the most reliable "which
		// report is newer" signal, since `when` can be null or coarsely parsed.
		const rid = Number(r.reportId) || 0;
		const l = Number(r.bounty?.sum) || 0;
		// Prefer the report's "Resources lost" (attacker) value — that's the
		// ground-truth cost of the raid as Travian reports it. Fall back to the
		// linked raid's pre-computed profit, then to raw loot.
		const p = r.resourcesLost != null
			? l - Number(r.resourcesLost)
			: (linkedRaid ? (Number(linkedRaid.profit) || 0) : l);
		lootTotal += l;
		profit += p;
		resolvedCount++;
		if (ts >= t1h)  profit1h  += p;
		if (ts >= t3h)  profit3h  += p;
		if (ts >= t24h) profit24h += p;
		if (ts >= t3d)  profit3d  += p;
		if (r.kind === 'hit' && rid > lastHitRid) {
			lastHitRid = rid;
			lastHitAt = ts;
			lastHitLoot = l;
		}
	}
	for (const r of Object.values(raids)) {
		if (r.targetId !== targetId) continue;
		const ts = r.sentAt || 0;
		if (ts > (lastSentAny || 0)) lastSentAny = ts;
	}
	return { lootTotal, profit, resolvedCount, lastHitAt, lastHitLoot, lastSentAny, profit1h, profit3h, profit24h, profit3d };
}

function formatSentAgo(ts) {
	if (!ts) return '<span class="muted">—</span>';
	return `<span title="${new Date(ts).toLocaleString()}">${formatHMS(Date.now() - ts)} ago</span>`;
}

function renderLastSentCell(agg) {
	return `<span class="last-hit-cell">${formatSentAgo(agg.lastSentAny)}</span>`;
}

function formatLoot(loot, lootTotal) {
	if (loot == null) return '<span class="muted">—</span>';
	return `<span class="num" title="Loot from the most recent successful hit (total across all resolved raids: ${lootTotal.toLocaleString()})">${loot.toLocaleString()}</span>`;
}

function renderLootCell(agg) {
	return formatLoot(agg.lastHitLoot, agg.lootTotal);
}

function renderProfitCell(agg) {
	return agg.resolvedCount > 0
		? `${formatProfit(agg.profit)}${formatProfitWindows(agg)}`
		: '<span class="muted">—</span>';
}

function formatProfit(p) {
	if (p == null) return '<span class="muted">—</span>';
	const cls = p > 0 ? 'profit-pos' : p < 0 ? 'profit-neg' : 'muted';
	const sign = p > 0 ? '+' : '';
	return `<span class="num ${cls}">${sign}${p.toLocaleString()}</span>`;
}

function formatProfitWindow(label, p) {
	if (!p) return `<span class="profit-win-zero">${label}: 0</span>`;
	const cls = p > 0 ? 'profit-pos' : 'profit-neg';
	const sign = p > 0 ? '+' : '';
	return `<span class="profit-win-val ${cls}">${label}: ${sign}${p.toLocaleString()}</span>`;
}

function formatProfitWindowsValues(p3h, p24h, p3d) {
	return `<div class="profit-windows" title="Profit by window — counts only resolved raids in each lookback">`
		+ formatProfitWindow('3h',  p3h)
		+ ' · ' + formatProfitWindow('24h', p24h)
		+ ' · ' + formatProfitWindow('3d',  p3d)
		+ `</div>`;
}

function formatProfitWindows(agg) {
	return formatProfitWindowsValues(agg.profit3h, agg.profit24h, agg.profit3d);
}

// Render the animal composition for an oasis target. Data lives on target.animals
// as [{id, count}], populated by the "Refresh animals" button via OasisCalc.
// Returns "—" when we've never been told about this oasis (animals undefined)
// and "empty" when OasisCalc scanned it and saw no animals.
function describeAnimals(t) {
	const animals = t?.animals;
	if (animals == null) return '<span class="muted">—</span>';
	if (animals.length === 0) return '<span class="animals-empty">empty</span>';
	const parts = animals
		.filter(a => a && a.count > 0)
		.map(a => `<span class="animals-unit" title="${escapeHtml(unitNameByUid(a.id))}">${a.count}×${escapeHtml(unitNameByUid(a.id))}</span>`);
	const ago = t.animalsUpdatedAt ? ` <span class="animals-when">(${timeAgo(t.animalsUpdatedAt)})</span>` : '';
	return parts.join(' ') + ago;
}

// Persist app.listSort (per-list {key, dir}) to localStorage, scoped per game
// host so different game worlds don't share sort state. Restored on dashboard
// load in refresh() — see dashboard.js.
function persistSort(app) {
	try {
		const key = app.gameHost ? `flp_list_sort:${app.gameHost}` : 'flp_list_sort';
		localStorage.setItem(key, JSON.stringify(app.listSort || {}));
	} catch { /* non-fatal */ }
}

function escapeHtml(s) {
	return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
}
