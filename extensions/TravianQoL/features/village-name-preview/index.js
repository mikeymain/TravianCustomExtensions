// Village name list.
// Gives the rally point's village field a native browser dropdown of your
// villages (from the sidebar list), like the browser's own X/Y suggestions.
// The dropdown shows full names, so long or decorative names are readable.
//
// Compliance note: only adds a <datalist> and the field's `list` attribute
// while the field has focus. Reads the stored sidebar list; no fetches, no
// timers, no synthetic input. The browser fills the field on the user's pick.
(function () {
	const FIELD_SELECTOR = 'input[name="villagename"], input[name="dname"], input.text.village';
	const COORD_SELECTOR = 'input[name="x"], input[name$="[x]"], #xCoordInput, input.coordinateX';
	const LABEL_RE = /village/i;
	const LIST_ID = '_qol-vnl';
	const VILLAGES_KEY = 'travianQoL.villages';

	let list = null;
	let field = null;
	let villages = [];

	// The field's markup differs between game versions, so match it by name,
	// by sitting in the same box as the X/Y inputs, or by a "Village" label.
	function isVillageField(el) {
		if (!(el instanceof HTMLInputElement)) return false;
		if (el.type && el.type !== 'text' && el.type !== 'search') return false;
		if (el.matches(COORD_SELECTOR) || /^(y|.*\[y\])$/.test(el.name)) return false;
		if (el.matches(FIELD_SELECTOR)) return true;
		const label = (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`))
			|| el.closest('label')
			|| el.previousElementSibling;
		if (label && LABEL_RE.test(label.textContent || '')) return true;
		const group = el.parentElement?.parentElement;
		return !!(group && group.querySelector(COORD_SELECTOR));
	}

	const toInt = (text) => parseInt((text || '').replace(/[‪-‮‎‏]/g, '').replace(/[−‒–]/g, '-').replace(/[^\d-]/g, ''), 10);

	// The village you are in is the sidebar entry marked active.
	function activeVillage() {
		const entry = document.querySelector('#sidebarBoxVillagelist .listEntry.active, .villageList .listEntry.active');
		if (!entry) return null;
		const name = ((entry.querySelector('.name') || entry).innerText || '').trim().split('\n')[0].trim();
		const x = toInt(entry.querySelector('.coordinateX')?.innerText);
		const y = toInt(entry.querySelector('.coordinateY')?.innerText);
		return { name, x, y };
	}

	function isActive(v, active) {
		if (!active) return false;
		if (Number.isFinite(active.x) && Number.isFinite(active.y)) return v.x === active.x && v.y === active.y;
		return v.name === active.name;
	}

	function fillList() {
		if (!list) return;
		const active = activeVillage();
		list.replaceChildren(...villages.filter((v) => !isActive(v, active)).map((v) => {
			const option = document.createElement('option');
			option.value = v.name;
			option.label = `(${v.x}|${v.y})`;
			return option;
		}));
	}

	function ensureList() {
		if (list) return list;
		list = document.createElement('datalist');
		list.id = LIST_ID;
		document.body.appendChild(list);
		fillList();
		return list;
	}

	function loadVillages() {
		chrome.storage.local.get(VILLAGES_KEY, (res) => {
			villages = res[VILLAGES_KEY]?.list || [];
			fillList();
		});
	}

	function onStorage(changes, area) {
		if (area === 'local' && changes[VILLAGES_KEY]) {
			villages = changes[VILLAGES_KEY].newValue?.list || [];
			fillList();
		}
	}

	function onFocusIn(e) {
		if (!isVillageField(e.target)) return;
		field = e.target;
		ensureList();
		fillList();
		field.setAttribute('list', LIST_ID);
	}

	function onFocusOut(e) {
		if (e.target !== field) return;
		field.removeAttribute('list');
		field = null;
	}

	window.TravianQoL.register({
		id: 'village-name-preview',
		label: 'Village name list',
		description: 'The rally point village field gets a dropdown of your villages with full names.',
		init() {
			loadVillages();
			chrome.storage.onChanged.addListener(onStorage);
			document.addEventListener('focusin', onFocusIn);
			document.addEventListener('focusout', onFocusOut);
		},
		destroy() {
			chrome.storage.onChanged.removeListener(onStorage);
			document.removeEventListener('focusin', onFocusIn);
			document.removeEventListener('focusout', onFocusOut);
			field?.removeAttribute('list');
			list?.remove();
			list = null;
			field = null;
		},
	});
})();
