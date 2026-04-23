import { UNITS } from '../lib/troop-data.js';

export function openEditTemplateModal(state, list) {
	return new Promise(resolve => {
		const village = state.villages[list.villageId];
		if (!village) { resolve(null); return; }
		const existing = village.troopTemplates?.[list.bucketId] || village.troopTemplates?.[list.kind] || null;
		const tribe = village.tribe || null;

		const overlay = document.createElement('div');
		overlay.className = 'modal-overlay';
		overlay.innerHTML = `
			<div class="modal">
				<h3>Troop template — ${escapeHtml(list.name)}</h3>
				<div class="tpl-subtitle" style="color:var(--text-tertiary); font-size:11px; margin-bottom:10px;">
					${tribe ? `Sender: ${escapeHtml(village.name)} (${tribe})` : escapeHtml(village.name)}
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

		// Normalize existing into array-of-rows form
		let initialRows;
		if (existing?.units?.length) initialRows = existing.units.map(u => ({ unitType: u.unitType, count: u.count }));
		else if (existing?.unitType) initialRows = [{ unitType: existing.unitType, count: existing.count }];
		else initialRows = [{ unitType: '', count: 0 }];

		const rows = [];

		function addRow(initial) {
			const row = document.createElement('div');
			row.className = 'tpl-row';
			row.style.cssText = 'display:flex; gap:8px; margin-bottom:8px; align-items:center;';
			row.innerHTML = `
				<select class="u" style="flex:1;">${unitOptions(initial.unitType, tribe)}</select>
				<input type="number" class="c" min="0" value="${initial.count || 0}" style="width: 80px;"/>
				<button class="rm" title="Remove unit">×</button>
			`;
			rowsRoot.appendChild(row);
			rows.push(row);
			row.querySelector('.rm').addEventListener('click', () => {
				if (rows.length <= 1) return;
				row.remove();
				const i = rows.indexOf(row);
				if (i >= 0) rows.splice(i, 1);
			});
		}

		for (const r of initialRows) addRow(r);

		const addBtn = document.createElement('button');
		addBtn.textContent = '+ Add unit';
		addBtn.style.marginBottom = '12px';
		addBtn.addEventListener('click', () => addRow({ unitType: '', count: 0 }));
		rowsRoot.appendChild(addBtn);

		overlay.querySelector('.cancel').addEventListener('click', () => { overlay.remove(); resolve(null); });
		overlay.querySelector('.confirm').addEventListener('click', () => {
			const result = rows
				.map(r => ({
					unitType: r.querySelector('.u').value,
					count: parseInt(r.querySelector('.c').value, 10) || 0,
				}))
				.filter(r => r.unitType && r.count > 0);
			overlay.remove();
			if (result.length === 0) { resolve(null); return; }
			// Always save as multi-unit shape for consistency, but collapse to single form when only one
			resolve(result.length === 1
				? { unitType: result[0].unitType, count: result[0].count }
				: { units: result });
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
					Override this target's troops. Leave empty rows to use the list template.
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
		if (initial?.units?.length) initialRows = initial.units.map(u => ({ unitType: u.unitType, count: u.count }));
		else if (initial?.unitType) initialRows = [{ unitType: initial.unitType, count: initial.count }];
		else initialRows = [{ unitType: '', count: 0 }];

		const rows = [];
		function addRow(initial) {
			const row = document.createElement('div');
			row.className = 'tpl-row';
			row.style.cssText = 'display:flex; gap:8px; margin-bottom:8px; align-items:center;';
			row.innerHTML = `
				<select class="u" style="flex:1;">${unitOptions(initial.unitType, tribe)}</select>
				<input type="number" class="c" min="0" value="${initial.count || 0}" style="width: 80px;"/>
				<button class="rm" title="Remove unit">×</button>
			`;
			rowsRoot.appendChild(row);
			rows.push(row);
			row.querySelector('.rm').addEventListener('click', () => {
				if (rows.length <= 1) return;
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
					unitType: r.querySelector('.u').value,
					count: parseInt(r.querySelector('.c').value, 10) || 0,
				}))
				.filter(r => r.unitType && r.count > 0);
			overlay.remove();
			if (result.length === 0) { resolve(null); return; } // empty = clear
			resolve(result.length === 1
				? { unitType: result[0].unitType, count: result[0].count }
				: { units: result });
		});
		overlay.addEventListener('click', e => { if (e.target === overlay) { overlay.remove(); resolve(undefined); } });
	});
}

function unitOptions(selected, tribeFilter) {
	const names = Object.keys(UNITS).filter(n => !tribeFilter || UNITS[n].tribe === tribeFilter);
	let html = '<option value="">— pick unit —</option>';
	for (const n of names) html += `<option value="${n}" ${n === selected ? 'selected' : ''}>${n}</option>`;
	return html;
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
