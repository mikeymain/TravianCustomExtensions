import { UNITS, unitsForServer } from '../lib/troop-data.js';
import { createUnitDropdown } from './unit-dropdown.js';
import { SKIP_TEMPLATE, isSkipTemplate } from '../lib/branch.js';

export function openEditTemplateModal(state, list) {
	return new Promise(resolve => {
		const isGlobal = list.scope === 'global';
		const villages = Object.values(state.villages);
		if (villages.length === 0) {
			alert('Add a village first.');
			resolve(null);
			return;
		}

		// Picker state: which village's template are we currently editing?
		let village = isGlobal
			? villages[0]
			: state.villages[list.villageId];
		if (!village) { resolve(null); return; }

		const readExisting = () => {
			if (isGlobal) return list.troopTemplates?.[village.id] || null;
			return list.template || null;
		};

		let existing = readExisting();
		let tribe = village.tribe || null;

		const overlay = document.createElement('div');
		overlay.className = 'modal-overlay';
		const villagePickerHtml = isGlobal
			? `<label>Sender village</label>
			   <select class="village-picker" style="margin-bottom:12px;">
			     ${villages.map(v => `<option value="${v.id}">${escapeHtml(v.name)}${v.tribe ? ` (${v.tribe})` : ''}</option>`).join('')}
			   </select>`
			: '';

		overlay.innerHTML = `
			<div class="modal">
				<h3>Troop template — ${escapeHtml(list.name)}</h3>
				${villagePickerHtml}
				<div class="tpl-subtitle" style="color:var(--text-tertiary); font-size:11px; margin-bottom:10px;">
					${isGlobal ? `Configure per-village templates; sender is chosen at send time per target.` : (tribe ? `Sender: ${escapeHtml(village.name)} (${tribe})` : escapeHtml(village.name))}
				</div>
				<label>Units (add multiple for mixed sends)</label>
				<div class="tpl-rows"></div>
				<div class="modal-actions">
					<button class="cancel">Cancel</button>
					<button class="primary confirm">Save</button>
				</div>
			</div>
		`;
		document.body.appendChild(overlay);
		const rowsRoot = overlay.querySelector('.tpl-rows');

		// Cache of edits made per-village during this modal session
		// (only matters for global lists with the village picker)
		const pendingByVillage = {};

		const rows = [];

		function readRowsToTemplate() {
			const result = rows
				.map(r => ({
					unitType: r._dropdown?.value || '',
					count: parseInt(r.querySelector('.c').value, 10) || 0,
				}))
				.filter(r => r.unitType && r.count > 0);
			if (result.length === 0) return null;
			return result.length === 1
				? { unitType: result[0].unitType, count: result[0].count }
				: { units: result };
		}

		function rebuildRows(template) {
			rows.length = 0;
			rowsRoot.innerHTML = '';
			let initialRows;
			if (template?.units?.length) initialRows = template.units.map(u => ({ unitType: u.unitType, count: u.count }));
			else if (template?.unitType) initialRows = [{ unitType: template.unitType, count: template.count }];
			else initialRows = [{ unitType: '', count: 0 }];
			for (const r of initialRows) addRow(r);
			const addBtn = document.createElement('button');
			addBtn.textContent = '+ Add unit';
			addBtn.style.marginBottom = '12px';
			addBtn.addEventListener('click', () => addRow({ unitType: '', count: 0 }));
			rowsRoot.appendChild(addBtn);
		}

		function addRow(initial) {
			const row = document.createElement('div');
			row.className = 'tpl-row';
			row.style.cssText = 'display:flex; gap:8px; margin-bottom:8px; align-items:center;';
			row.innerHTML = `
				<div class="u-slot" style="flex:1;"></div>
				<input type="number" class="c" min="0" value="${initial.count || 0}" style="width: 80px;"/>
				<button class="rm" title="Remove unit">×</button>
			`;
			rowsRoot.appendChild(row);
			rows.push(row);
			const dd = createUnitDropdown({
				tribe,
				serverType: state.settings.serverType,
				value: initial.unitType || '',
			});
			row.querySelector('.u-slot').appendChild(dd.el);
			row._dropdown = dd;
			const countInput = row.querySelector('.c');
			countInput.addEventListener('focus', () => countInput.select());
			countInput.addEventListener('click', () => countInput.select());
			row.querySelector('.rm').addEventListener('click', () => {
				if (rows.length <= 1) return;
				row.remove();
				const i = rows.indexOf(row);
				if (i >= 0) rows.splice(i, 1);
			});
		}

		rebuildRows(existing);

		// Village picker (globals only)
		const picker = overlay.querySelector('.village-picker');
		if (picker) {
			picker.addEventListener('change', () => {
				// Stash current edits under the outgoing village
				pendingByVillage[village.id] = readRowsToTemplate();
				// Switch village
				village = state.villages[picker.value];
				tribe = village?.tribe || null;
				existing = pendingByVillage[village.id] !== undefined
					? pendingByVillage[village.id]
					: (list.troopTemplates?.[village.id] || null);
				rebuildRows(existing);
			});
		}

		overlay.querySelector('.cancel').addEventListener('click', () => { overlay.remove(); resolve(null); });
		overlay.querySelector('.confirm').addEventListener('click', () => {
			// Capture the current editor state under the current village
			pendingByVillage[village.id] = readRowsToTemplate();
			overlay.remove();
			if (isGlobal) {
				// Return a map of all villages we edited this session
				const map = { ...(list.troopTemplates || {}) };
				for (const [vid, tpl] of Object.entries(pendingByVillage)) {
					if (tpl) map[vid] = tpl;
					else delete map[vid];
				}
				resolve({ __global: true, troopTemplates: map });
				return;
			}
			resolve(pendingByVillage[village.id]);
		});
		overlay.addEventListener('click', e => { if (e.target === overlay) { overlay.remove(); resolve(null); } });
	});
}

export function openPerTargetTemplateModal(state, list, target, initial) {
	// Resolves to:
	//   undefined   → cancelled
	//   null        → clear override (use list default)
	//   {unitType,count} | {units:[...]}  → new override
	return new Promise(resolve => {
		const village = state.villages[list.villageId];
		const tribe = village?.tribe || null;

		const overlay = document.createElement('div');
		overlay.className = 'modal-overlay';
		overlay.innerHTML = `
			<div class="modal">
				<h3>Troops — ${escapeHtml(target.name || `(${target.x}|${target.y})`)}</h3>
				<div class="tpl-subtitle" style="color:var(--text-tertiary); font-size:11px; margin-bottom:10px;">
					Override this target's troops. Remove every row and Save to skip this branch for this target.
				</div>
				<label>Units</label>
				<div class="tpl-rows"></div>
				<div class="modal-actions">
					<button class="cancel">Cancel</button>
					<button class="use-default">Use list default</button>
					<button class="primary confirm">Save override</button>
				</div>
			</div>
		`;
		document.body.appendChild(overlay);
		const rowsRoot = overlay.querySelector('.tpl-rows');

		let initialRows;
		if (isSkipTemplate(initial)) initialRows = [];
		else if (initial?.units?.length) initialRows = initial.units.map(u => ({ unitType: u.unitType, count: u.count }));
		else if (initial?.unitType) initialRows = [{ unitType: initial.unitType, count: initial.count }];
		else initialRows = [{ unitType: '', count: 0 }];

		const rows = [];
		function addRow(initial) {
			const row = document.createElement('div');
			row.className = 'tpl-row';
			row.style.cssText = 'display:flex; gap:8px; margin-bottom:8px; align-items:center;';
			row.innerHTML = `
				<div class="u-slot" style="flex:1;"></div>
				<input type="number" class="c" min="0" value="${initial.count || 0}" style="width: 80px;"/>
				<button class="rm" title="Remove unit">×</button>
			`;
			rowsRoot.appendChild(row);
			rows.push(row);
			const dd = createUnitDropdown({
				tribe,
				serverType: state.settings.serverType,
				value: initial.unitType || '',
			});
			row.querySelector('.u-slot').appendChild(dd.el);
			row._dropdown = dd;
			const countInput = row.querySelector('.c');
			countInput.addEventListener('focus', () => countInput.select());
			countInput.addEventListener('click', () => countInput.select());
			// Remove any row, even the last one — a zero-row save means
			// "skip this branch for this target" (SKIP_TEMPLATE sentinel).
			row.querySelector('.rm').addEventListener('click', () => {
				row.remove();
				const i = rows.indexOf(row); if (i >= 0) rows.splice(i, 1);
			});
		}
		for (const r of initialRows) addRow(r);

		const addBtn = document.createElement('button');
		addBtn.textContent = '+ Add unit';
		addBtn.style.marginBottom = '12px';
		addBtn.addEventListener('click', () => addRow({ unitType: '', count: 0 }));
		rowsRoot.appendChild(addBtn);

		overlay.querySelector('.cancel').addEventListener('click', () => { overlay.remove(); resolve(undefined); });
		overlay.querySelector('.use-default').addEventListener('click', () => { overlay.remove(); resolve(null); });
		overlay.querySelector('.confirm').addEventListener('click', () => {
			const result = rows
				.map(r => ({
					unitType: r._dropdown?.value || '',
					count: parseInt(r.querySelector('.c').value, 10) || 0,
				}))
				.filter(r => r.unitType && r.count > 0);
			overlay.remove();
			// Zero rows on Save = explicit "skip this branch for this target".
			// To restore the list default, use the "Use list default" button.
			if (result.length === 0) { resolve(SKIP_TEMPLATE); return; }
			resolve(result.length === 1
				? { unitType: result[0].unitType, count: result[0].count }
				: { units: result });
		});
		overlay.addEventListener('click', e => { if (e.target === overlay) { overlay.remove(); resolve(undefined); } });
	});
}

function unitOptions(selected, tribeFilter, serverType) {
	if (!tribeFilter) {
		return '<option value="">⚠ tribe unknown — click Auto-discover</option>';
	}
	const table = unitsForServer(serverType);
	const names = Object.keys(table).filter(n => table[n].tribe === tribeFilter);
	let html = '<option value="">— pick unit —</option>';
	for (const n of names) html += `<option value="${n}" ${n === selected ? 'selected' : ''}>${n}</option>`;
	return html;
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
