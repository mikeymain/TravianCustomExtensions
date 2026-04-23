import { UNITS } from '../lib/troop-data.js';

export function openEditTemplateModal(state, list) {
	return new Promise(resolve => {
		const village = state.villages[list.villageId];
		if (!village) { resolve(null); return; }
		const existing = village.troopTemplates?.[list.bucketId] || village.troopTemplates?.[list.kind] || null;
		const isMulti = list.kind === 'oasis';

		const overlay = document.createElement('div');
		overlay.className = 'modal-overlay';
		overlay.innerHTML = `
			<div class="modal">
				<h3>Troop template — ${escapeHtml(list.name)}</h3>
				<label>${isMulti ? 'Units (rainbow: multiple unit types per send)' : 'Unit'}</label>
				<div class="tpl-rows"></div>
				<div class="modal-actions">
					<button class="cancel">Cancel</button>
					<button class="primary confirm">Save</button>
				</div>
			</div>
		`;
		document.body.appendChild(overlay);
		const rowsRoot = overlay.querySelector('.tpl-rows');

		const initialRows = isMulti
			? (existing?.units?.length ? existing.units : [{ unitType: '', count: 0 }])
			: [{ unitType: existing?.unitType || '', count: existing?.count || 0 }];

		const rows = [];

		function addRow(initial) {
			const idx = rows.length;
			const row = document.createElement('div');
			row.className = 'tpl-row';
			row.style.cssText = 'display:flex; gap:8px; margin-bottom:8px;';
			row.innerHTML = `
				<select class="u">${unitOptions(initial.unitType)}</select>
				<input type="number" class="c" min="0" value="${initial.count || 0}" style="width: 80px;"/>
				${isMulti && idx > 0 ? '<button class="rm">×</button>' : ''}
			`;
			rowsRoot.appendChild(row);
			rows.push(row);
			row.querySelector('.rm')?.addEventListener('click', () => {
				row.remove();
				const i = rows.indexOf(row);
				if (i >= 0) rows.splice(i, 1);
			});
		}

		for (const r of initialRows) addRow(r);

		if (isMulti) {
			const addBtn = document.createElement('button');
			addBtn.textContent = '+ Add unit';
			addBtn.style.marginBottom = '12px';
			addBtn.addEventListener('click', () => addRow({ unitType: '', count: 0 }));
			rowsRoot.appendChild(addBtn);
		}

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
			resolve(isMulti ? { units: result } : { unitType: result[0].unitType, count: result[0].count });
		});
		overlay.addEventListener('click', e => { if (e.target === overlay) { overlay.remove(); resolve(null); } });
	});
}

function unitOptions(selected) {
	const names = Object.keys(UNITS);
	let html = '<option value="">— pick unit —</option>';
	for (const n of names) html += `<option value="${n}" ${n === selected ? 'selected' : ''}>${n} (${UNITS[n].tribe})</option>`;
	return html;
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
