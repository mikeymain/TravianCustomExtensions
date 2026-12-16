// NPC split.
// In the NPC merchant dialog, a small panel picks a target (unit, building
// level, a resource ratio or a mix of units) and fills the four "desired" boxes so
// the warehouse total buys as many whole targets as possible. Math lives in
// core.js, cost tables in data.js.
//
// Compliance note: writes input values with the native setter and dispatches
// input/change so the game refreshes its own Sum/Rest. No clicks on game
// controls, no submit, no network calls. chrome.storage keeps only the last seen
// tribe per server (unseen by the page). The panel carries no
// extension class, id or attribute; it is tracked in this closure and removed
// on destroy or when the dialog closes. Lock buttons added by other scripts
// next to the inputs are never touched.
(function () {
	const SCAN_DELAY_MS = 150;
	const FALLBACK_MAX_LEVEL = 20;
	const RES_NAMES = ['Wood', 'Clay', 'Iron', 'Crop'];
	const LEFTOVER = [['ratio', 'Ratio'], ['keep', 'Keep'], ['wood', 'Wood'], ['clay', 'Clay'], ['iron', 'Iron'], ['crop', 'Crop']];

	const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

	let panel = null;
	// Re-applies the toggle state and alignment of the current panel.
	let toggleApply = null;
	let toggleEl = null;
	let readout = null;
	let observer = null;
	let timer = null;
	let expanded = false;
	const state = { type: 'unit', tribe: null, unit: 0, building: 0, level: 1, ratio: [0, 0, 0, 0], mix: [], leftover: 'ratio' };

	const toInt = (v) => {
		const n = Math.floor(Number(v));
		return Number.isFinite(n) ? n : 0;
	};
	const digits = (text) => Number(String(text ?? '').replace(/[^\d]/g, '')) || 0;
	const data = () => window.TravianQoLNpcData;
	const core = () => window.TravianQoLNpcSplit;

	// --- page reads ---

	const currentStock = () => [...document.querySelectorAll('#npc td.all')].slice(0, 4).map((c) => digits(c.textContent));

	function capacity() {
		const wh = document.querySelector('#stockBar .warehouse .capacity .value');
		const gr = document.querySelector('#stockBar .granary .capacity .value');
		if (!wh || !gr) return undefined;
		const w = digits(wh.textContent);
		const g = digits(gr.textContent);
		return w && g ? [w, w, w, g] : undefined;
	}

	// Majority of uN unit classes on any element (same rule as loot-calc and automerchant).
	function tribeFromPage() {
		const D = data();
		const names = Array.isArray(D.TRIBES) ? D.TRIBES : Object.keys(D.UNITS);
		const bases = D.TRIBE_BASE || {};
		const counts = new Map();
		for (const node of document.querySelectorAll('[class^="u"], [class*=" u"]')) {
			const id = Number((node.getAttribute('class') || '').match(/\bu(\d{1,2})\b/)?.[1]);
			if (!id) continue;
			const tribe = names.find((t) => Number.isFinite(bases[t]) && id >= bases[t] && id < bases[t] + 10);
			if (tribe && D.UNITS[tribe]) counts.set(tribe, (counts.get(tribe) || 0) + 1);
		}
		let best = null;
		for (const [tribe, n] of counts) if (!best || n > counts.get(best)) best = tribe;
		return best;
	}

	// Last tribe seen on this server, for pages without unit icons (the NPC screen).
	const TRIBE_KEY = `travianQoL.npcSplit.tribe.${location.host}`;
	let savedTribe = null;
	const storage = () => (typeof chrome !== 'undefined' && chrome.storage?.local) || null;
	const resolveTribe = () => tribeFromPage() || savedTribe || tribeNames()[0];

	function loadTribe() {
		const local = storage();
		if (!local) return;
		local.get(TRIBE_KEY, (result) => {
			savedTribe = result?.[TRIBE_KEY] || null;
			const seen = tribeFromPage();
			if (seen && seen !== savedTribe) {
				local.set({ [TRIBE_KEY]: seen });
				savedTribe = seen;
			}
			if (panel && state.tribe !== resolveTribe()) {
				removePanel();
				sync();
			}
		});
	}

	// --- model ---

	const title = (s) => s.charAt(0).toUpperCase() + s.slice(1);
	const tribeNames = () => Object.keys(data().UNITS);
	const unitsOf = (tribe) => data().UNITS[tribe] || [];

	function mixItems() {
		return state.mix.map((row) => {
			const [tribe, idx] = row.key.split('|');
			const unit = unitsOf(tribe)[Number(idx)];
			return unit ? { cost: unit.cost, count: row.count } : null;
		}).filter(Boolean);
	}

	// -> { cost, name } or null while the selection is incomplete.
	function target() {
		const D = data();
		if (state.type === 'unit') {
			const unit = unitsOf(state.tribe)[state.unit];
			return unit ? { cost: unit.cost, name: unit.name } : null;
		}
		if (state.type === 'building') {
			const b = D.BUILDINGS[state.building];
			return b ? { cost: core().buildingCost(b, state.level), name: `${b.name} ${state.level}` } : null;
		}
		const items = mixItems().filter((i) => i.count > 0);
		return items.length ? { cost: core().mixCost(items), name: 'mix' } : null;
	}

	// -> { line, left, fill } for the readout and Fill, or null.
	function compute() {
		const current = currentStock();
		const pool = current.reduce((a, b) => a + b, 0);
		if (state.type === 'ratio') {
			const fill = core().ratioSplit({ pool, ratio: state.ratio, capacity: capacity() });
			return fill ? { line: `Ratio ${state.ratio.join(':')}`, left: '', fill } : null;
		}
		const t = target();
		if (!t || !t.cost.some((c) => c > 0)) return null;
		const r = core().split({ pool, cost: t.cost, mode: state.leftover, current, capacity: capacity() });
		return r ? { line: `${r.count} × ${t.name}`, left: `Leftover: ${r.leftover.toLocaleString()}`, fill: r.fill } : null;
	}

	// --- DOM helpers ---

	// Inline styles reset what game CSS sets on inputs (block display, full width, floats).
	const CTRL = 'display:inline-block;float:none;box-sizing:border-box;height:26px;margin:0;padding:0 6px;font-size:12px;line-height:24px;vertical-align:middle;';
	const ROW = 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0;float:none;';
	// Dark fields that match the dialog; !important beats game and dark-mode rules.
	const FIELD = 'background:#1f2227 !important;color:#e8e8e8 !important;border:1px solid #5a5f68 !important;border-radius:3px;';
	const PICK = `${CTRL}${FIELD}width:auto;min-width:84px;max-width:220px;`;

	function el(tag, css, props) {
		const node = document.createElement(tag);
		if (css) node.style.cssText = css;
		if (props) Object.assign(node, props);
		return node;
	}

	const option = (value, text) => el('option', FIELD, { value, textContent: text });

	function select(options, value, onChange, label) {
		const node = el('select', PICK);
		node.setAttribute('aria-label', label);
		for (const [v, text] of options) node.append(option(String(v), text));
		node.value = String(value);
		node.addEventListener('change', () => onChange(node.value));
		return node;
	}

	function numberInput(value, min, max, onChange, label) {
		const node = el('input', `${CTRL}${FIELD}width:72px;`, { type: 'number', value: String(value) });
		node.min = String(min);
		if (max != null) node.max = String(max);
		node.setAttribute('aria-label', label);
		node.addEventListener('input', () => onChange(node));
		// Show the clamped value once editing ends.
		node.addEventListener('change', () => { node.value = String(onChange(node)); });
		return node;
	}

	function allUnitOptionGroups() {
		return tribeNames().map((tribe) => {
			const group = el('optgroup');
			group.label = title(tribe);
			unitsOf(tribe).forEach((u, i) => group.append(option(`${tribe}|${i}`, u.name)));
			return group;
		});
	}

	// --- controls per type ---

	const maxLevel = () => data().BUILDINGS[state.building]?.maxLevel || FALLBACK_MAX_LEVEL;
	const targetValue = () => (state.type === 'unit' || state.type === 'building'
		? `${state.type}:${state.type === 'unit' ? state.unit : state.building}`
		: state.type);

	// Same tribe as the unit list: hide other tribes' walls and special buildings.
	function buildingAllowed(tribe) {
		const map = data().TRIBE_BUILDINGS || {};
		const tribeOnly = new Set(Object.values(map).flat());
		const own = new Set(map[tribe] || []);
		return (gid) => !tribeOnly.has(gid) || own.has(gid);
	}

	// One picker: own tribe's units, then buildings, Ratio and Mix.
	function targetSelect(box) {
		const node = el('select', `${PICK}min-width:170px;`);
		node.setAttribute('aria-label', 'Target');
		const units = el('optgroup', FIELD);
		units.label = title(state.tribe);
		unitsOf(state.tribe).forEach((u, i) => units.append(option(`unit:${i}`, u.name)));
		const buildings = el('optgroup', FIELD);
		buildings.label = 'Buildings';
		const own = buildingAllowed(state.tribe);
		data().BUILDINGS.forEach((b, i) => { if (own(b.gid)) buildings.append(option(`building:${i}`, b.name)); });
		node.append(units, buildings, option('ratio', 'Ratio'), option('mix', 'Mix'));
		node.value = targetValue();
		node.addEventListener('change', () => {
			const [type, index] = node.value.split(':');
			state.type = type;
			if (type === 'unit') state.unit = Number(index);
			if (type === 'building') {
				state.building = Number(index);
				state.level = Math.min(state.level, maxLevel());
			}
			if (type === 'mix' && !state.mix.length) state.mix.push({ key: `${state.tribe}|0`, count: 1 });
			renderControls(box);
			refresh();
		});
		return node;
	}

	function buildingControls(box) {
		box.append(numberInput(state.level, 1, maxLevel(), (node) => {
			state.level = Math.min(maxLevel(), Math.max(1, toInt(node.value) || 1));
			refresh();
			return state.level;
		}, 'Level'));
	}

	function ratioControls(box) {
		state.ratio.forEach((value, i) => {
			const node = numberInput(value, 0, null, (input) => {
				const n = Number(input.value);
				state.ratio[i] = Number.isFinite(n) && n > 0 ? n : 0;
				refresh();
				return state.ratio[i];
			}, RES_NAMES[i]);
			node.step = 'any';
			const cell = el('span', 'display:inline-flex;align-items:center;gap:4px;');
			cell.append(el('i', '', { className: `r${i + 1}` }), node);
			box.append(cell);
		});
	}

	function mixControls(box) {
		state.mix.forEach((row, index) => {
			const line = el('div', `${ROW}width:100%;`);
			const sel = el('select', PICK);
			sel.setAttribute('aria-label', 'Unit');
			allUnitOptionGroups().forEach((g) => sel.append(g));
			sel.value = row.key;
			sel.addEventListener('change', () => { row.key = sel.value; refresh(); });
			const count = numberInput(row.count, 0, null, (node) => {
				row.count = Math.max(0, toInt(node.value));
				refresh();
				return row.count;
			}, 'Count');
			const remove = el('button', `${CTRL}${FIELD}width:26px;padding:0;cursor:pointer;`, { type: 'button', textContent: '−' });
			remove.setAttribute('aria-label', 'Remove');
			remove.addEventListener('click', () => {
				state.mix.splice(index, 1);
				renderControls(box);
				refresh();
			});
			line.append(sel, count, remove);
			box.append(line);
		});
		const add = el('button', `${CTRL}${FIELD}width:26px;padding:0;cursor:pointer;`, { type: 'button', textContent: '+' });
		add.setAttribute('aria-label', 'Add');
		add.addEventListener('click', () => {
			state.mix.push({ key: `${state.tribe}|0`, count: 1 });
			renderControls(box);
			refresh();
		});
		box.append(add);
	}

	const CONTROLS = { unit: () => {}, building: buildingControls, ratio: ratioControls, mix: mixControls };

	function renderControls(box) {
		box.textContent = '';
		CONTROLS[state.type](box);
		box.style.display = box.childNodes.length ? 'flex' : 'none';
	}

	// --- readout / fill ---

	function setText(node, text) {
		if (node.textContent !== text) node.textContent = text;
	}

	function refresh() {
		if (!readout) return;
		const out = compute();
		setText(readout.line, out ? out.line : '—');
		setText(readout.left, out ? out.left : '');
		readout.fill.disabled = !out;
		readout.fill.style.opacity = out ? '' : '0.5';
		readout.mode.disabled = state.type === 'ratio';
		readout.mode.parentNode.style.visibility = state.type === 'ratio' ? 'hidden' : '';
	}

	function writeInput(input, value) {
		nativeValue.set.call(input, String(value));
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new Event('change', { bubbles: true }));
	}

	function fill() {
		const out = compute();
		const inputs = [0, 1, 2, 3].map((i) => document.querySelector(`#npc input[name="desired${i}"]`));
		if (!out || inputs.some((x) => !x)) return;
		inputs.forEach((input, i) => writeInput(input, out.fill[i]));
		refresh();
	}

	// --- panel ---

	// Collapsed by default; the toggle keeps its state while the page stays open.
	function buildPanel() {
		const wrap = el('div', 'box-sizing:border-box;width:100%;clear:both;float:none;margin:8px 0 0;text-align:left;font-size:12px;');
		const body = buildBody();
		const toggle = el('button', `${CTRL}${FIELD}padding:0 10px;cursor:pointer;`, { type: 'button' });
		const apply = () => {
			body.style.display = expanded ? 'flex' : 'none';
			toggle.textContent = expanded ? 'NPC split ▾' : 'NPC split ▸';
			toggle.setAttribute('aria-expanded', String(expanded));
			alignToggle(wrap, toggle);
		};
		toggle.addEventListener('click', () => {
			expanded = !expanded;
			apply();
			if (expanded) refresh();
		});
		wrap.append(toggle, body);
		toggleApply = apply;
		toggleEl = toggle;
		return wrap;
	}

	/** The game's gold "Distribute remaining resources" button near the panel, or null. */
	function distributeButton(wrap) {
		let root = wrap.parentElement;
		for (let depth = 0; root && depth < 4; depth++, root = root.parentElement) {
			const buttons = [...root.querySelectorAll('button')].filter((b) => !wrap.contains(b));
			const btn = buttons.find((b) => /distribute/i.test(b.textContent || '')) || buttons.find((b) => b.classList.contains('gold'));
			if (btn) return btn;
		}
		return null;
	}

	// Collapsed, the toggle sits on the gold Distribute button's row, floated
	// left (no measuring: the dialog may still be animating). Expanded, it is
	// back above the panel body.
	function alignToggle(wrap, toggle) {
		const btn = expanded || !wrap.isConnected ? null : distributeButton(wrap);
		if (btn) {
			if (toggle.nextElementSibling !== btn) btn.before(toggle);
			toggle.style.float = 'left';
			wrap.style.margin = '0';
		} else {
			if (toggle.parentNode !== wrap) wrap.prepend(toggle);
			toggle.style.float = 'none';
			wrap.style.margin = '8px 0 0';
		}
	}

	function buildBody() {
		const root = el('div', 'display:flex;flex-direction:column;gap:8px;box-sizing:border-box;width:100%;margin:6px 0 0;padding:8px 10px;border:1px solid rgba(128,128,128,.45);border-radius:4px;');
		// Enter in a panel field must not submit the game's NPC form.
		root.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
		const top = el('div', ROW);
		const box = el('div', ROW);
		top.append(targetSelect(box));
		const mode = select(LEFTOVER, state.leftover, (v) => { state.leftover = v; refresh(); }, 'Leftover');
		const modeLabel = el('label', 'display:inline-flex;align-items:center;gap:6px;margin:0 0 0 auto;', { textContent: 'Leftover' });
		modeLabel.append(mode);
		top.append(modeLabel);
		const line = el('b');
		const left = el('span', 'opacity:.8;');
		const button = el('button', `${CTRL}margin-left:auto;padding:0 22px;font-weight:bold;cursor:pointer;color:#2b1f00 !important;background:linear-gradient(#fbe78a,#e3b93a) !important;border:1px solid #a8862a !important;border-radius:4px;`, { type: 'button', textContent: 'Fill' });
		button.addEventListener('click', fill);
		const bottom = el('div', ROW);
		bottom.append(line, left, button);
		root.append(top, box, bottom);
		readout = { line, left, fill: button, mode };
		renderControls(box);
		return root;
	}

	function removePanel() {
		panel?.remove();
		toggleEl?.remove();
		panel = null;
		toggleApply = null;
		toggleEl = null;
		readout = null;
	}

	function sync() {
		const npc = document.getElementById('npc');
		if (!npc) return removePanel();
		// #npc is the dialog's <table>: the panel sits right after it, never inside.
		if (panel?.isConnected && panel.previousElementSibling === npc) {
			toggleApply?.();
			return refresh();
		}
		removePanel();
		if (!data() || !core() || !npc.querySelector('input[name="desired0"]')) return;
		state.tribe = resolveTribe();
		panel = buildPanel();
		npc.after(panel);
		toggleApply();
		refresh();
	}

	function schedule(records) {
		if (panel && records.every((r) => panel.contains(r.target) || toggleEl?.contains(r.target) || (r.addedNodes.length + r.removedNodes.length > 0 && [...r.addedNodes, ...r.removedNodes].every((n) => n === toggleEl)))) return;
		if (timer) return;
		timer = setTimeout(() => {
			timer = null;
			sync();
		}, SCAN_DELAY_MS);
	}

	window.TravianQoL.register({
		id: 'npc-split',
		label: 'NPC split',
		description: 'In the NPC merchant dialog, fills the desired boxes so your stock buys whole units, buildings or a mix.',
		init() {
			loadTribe();
			sync();
			observer = new MutationObserver(schedule);
			observer.observe(document.body, { childList: true, subtree: true, characterData: true });
		},
		destroy() {
			observer?.disconnect();
			observer = null;
			clearTimeout(timer);
			timer = null;
			removePanel();
			state.tribe = null;
			state.mix = [];
		},
	});
})();
