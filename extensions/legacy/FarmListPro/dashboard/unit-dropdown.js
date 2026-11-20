// Custom dropdown for unit picking — renders unit icons + names, falls
// back gracefully when the tribe is unknown. Shape mirrors a <select>:
//   const dd = createUnitDropdown({ tribe, serverType, value, onChange });
//   row.appendChild(dd.el);
//   dd.value;          // get current value
//   dd.value = 'phalanx'; // set programmatically

import { iconHtmlFor } from '../lib/unit-icons.js';
import { unitsForServer, unitDisplayName } from '../lib/troop-data.js';

export function createUnitDropdown({ tribe, serverType, value = '', onChange }) {
	const wrap = document.createElement('div');
	wrap.className = 'flp-unit-dd';
	wrap.tabIndex = 0;

	const trigger = document.createElement('div');
	trigger.className = 'flp-unit-dd-trigger';
	wrap.appendChild(trigger);

	const menu = document.createElement('div');
	menu.className = 'flp-unit-dd-menu';
	wrap.appendChild(menu);

	const allUnits = unitsForServer(serverType);
	const choices = tribe
		? Object.keys(allUnits).filter(n => allUnits[n].tribe === tribe)
		: [];

	function renderTrigger(val) {
		if (!tribe) {
			trigger.innerHTML = `<span class="flp-unit-dd-warn">⚠ tribe unknown — Auto-discover</span><span class="flp-unit-dd-caret">▾</span>`;
			return;
		}
		if (!val) {
			trigger.innerHTML = `<span class="flp-unit-dd-placeholder">— pick unit —</span><span class="flp-unit-dd-caret">▾</span>`;
			return;
		}
		trigger.innerHTML = `${iconHtmlFor(val)} <span class="flp-unit-dd-label">${unitDisplayName(val)}</span><span class="flp-unit-dd-caret">▾</span>`;
	}

	function renderMenu() {
		menu.innerHTML = '';
		if (!tribe) return;
		for (const name of choices) {
			const item = document.createElement('div');
			item.className = 'flp-unit-dd-item';
			if (name === currentValue) item.classList.add('selected');
			item.innerHTML = `${iconHtmlFor(name)} <span>${unitDisplayName(name)}</span>`;
			item.addEventListener('click', e => {
				e.stopPropagation();
				setValue(name);
				close();
			});
			menu.appendChild(item);
		}
	}

	let currentValue = value;
	function setValue(v) {
		currentValue = v;
		renderTrigger(v);
		renderMenu();
		onChange?.(v);
	}
	function open() {
		if (!tribe) return;
		document.querySelectorAll('.flp-unit-dd.open').forEach(d => d.classList.remove('open'));
		wrap.classList.add('open');
		// Position menu (fixed-position so it can escape table overflow)
		const r = trigger.getBoundingClientRect();
		menu.style.top = `${r.bottom + 2}px`;
		menu.style.left = `${r.left}px`;
		menu.style.minWidth = `${r.width}px`;
	}
	function close() { wrap.classList.remove('open'); }
	function toggle() { wrap.classList.contains('open') ? close() : open(); }

	trigger.addEventListener('click', e => { e.stopPropagation(); toggle(); });
	document.addEventListener('click', e => {
		if (!wrap.contains(e.target)) close();
	}, { capture: true });

	renderTrigger(currentValue);
	renderMenu();

	return {
		el: wrap,
		get value() { return currentValue; },
		set value(v) { setValue(v); },
	};
}
