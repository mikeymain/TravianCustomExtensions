// Troops needed tab: for each farm list recorded on the Farm List page, the
// troops needed to start it every N minutes. Each slot's round trip runs at its
// slowest unit; a slot needs one copy of its troops per interval the trip spans.
(function () {
	const SLOTS_KEY = 'travianQoL.farmSlots';
	const SETTINGS_KEY = 'travianQoL.troopsNeeded';
	const DEFAULT_INTERVAL_MIN = 10;
	const UNIT_SHEET = { 1: 'roman', 2: 'teuton', 3: 'gaul', 6: 'egyptian', 7: 'hun', 8: 'spartan' };

	const clampInt = (value, min, max, fallback) => {
		const n = parseInt(value, 10);
		return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
	};

	function el(tag, cls, text) {
		const node = document.createElement(tag);
		if (cls) node.className = cls;
		if (text != null) node.textContent = text;
		return node;
	}

	/** Recorded lists of one server, in the game's order: [{ listId, name, slots }]. */
	function listsFor(slots, host) {
		const lists = new Map();
		for (const [id, s] of Object.entries(slots || {})) {
			if (!id.startsWith(`${host}|`) || !s?.listId) continue;
			if (!lists.has(s.listId)) lists.set(s.listId, { listId: s.listId, name: s.list || `List ${s.listId}`, village: s.village || null, index: s.listIndex ?? 999, slots: [] });
			lists.get(s.listId).slots.push(s);
		}
		return [...lists.values()].sort((a, b) => a.index - b.index || a.name.localeCompare(b.name));
	}

	function numberField(label, value, min, max, onChange) {
		const wrap = el('label', 'tn__field');
		const input = el('input', 'tn__input');
		input.type = 'number';
		input.min = String(min);
		input.max = String(max);
		input.value = String(value);
		input.addEventListener('change', () => onChange(input.value));
		wrap.append(el('span', null, label), input);
		return wrap;
	}

	function unitChip({ tribe, t, count }) {
		const core = window.TravianQoLTroopsNeeded;
		const name = core.UNIT_NAMES[tribe]?.[t - 1] || `t${t}`;
		const chip = el('span', 'tn__unit');
		const ico = el('span', 'unit-ico');
		ico.setAttribute('aria-hidden', 'true');
		ico.style.backgroundImage = `url(units/${UNIT_SHEET[tribe]}_small.png)`;
		ico.style.backgroundPosition = `0 -${(t - 1) * 16}px`;
		chip.append(ico, el('span', 'tn__unit-name', name), el('b', 'tn__unit-count', count.toLocaleString()));
		return chip;
	}

	function listSwitch(name, on, onChange) {
		const input = el('input', 'switch');
		input.type = 'checkbox';
		input.checked = on;
		input.setAttribute('aria-label', `Use ${name}`);
		input.addEventListener('change', () => onChange(input.checked));
		return input;
	}

	function offRow(list, setOn) {
		const row = el('section', 'tn__list tn__list--off');
		const head = el('header', 'tn__head');
		head.append(listSwitch(list.name, false, setOn), el('h2', 'tn__name', list.name));
		row.append(head);
		return row;
	}

	/** Sums unit counts across lists: [{ tribe, t, count }] sorted by tribe then unit. */
	function totalUnits(unitLists) {
		const sum = new Map();
		for (const units of unitLists) {
			for (const { tribe, t, count } of units) {
				const id = `${tribe}|${t}`;
				sum.set(id, { tribe, t, count: (sum.get(id)?.count || 0) + count });
			}
		}
		return [...sum.values()].sort((a, b) => a.tribe - b.tribe || a.t - b.t);
	}

	/** Switched-on lists grouped by sending village, in list order: [{ village, count, units, entries }]. */
	function villageTotals(onLists) {
		const groups = new Map();
		for (const entry of onLists) {
			const key = entry.list.village || '';
			if (!groups.has(key)) groups.set(key, { village: entry.list.village || null, entries: [] });
			groups.get(key).entries.push(entry);
		}
		return [...groups.values()].map(({ village, entries }) => ({
			village,
			count: entries.length,
			units: totalUnits(entries.map((entry) => entry.needs.units)),
			entries,
		}));
	}

	function render(root, lists, host, settings, save) {
		const core = window.TravianQoLTroopsNeeded;
		const troopSpeed = core.serverTroopSpeed(host);
		const tsLevel = settings.ts[host] ?? 0;
		const setOff = (key) => (on) => {
			const off = { ...settings.off };
			if (on) delete off[key];
			else off[key] = true;
			save({ off });
		};
		const isOff = (list) => !!settings.off[`${host}|${list.listId}`];
		const onLists = lists.filter((list) => !isOff(list)).map((list) => {
			const key = `${host}|${list.listId}`;
			const intervalMin = settings.intervals[key] ?? DEFAULT_INTERVAL_MIN;
			return { list, key, intervalMin, needs: core.listNeeds(list.slots, { intervalMin, troopSpeed, tsLevel }) };
		});
		const cardOf = new Map(onLists.map((entry) => [entry, listCard(entry)]));
		function listCard({ list, key, intervalMin, needs }) {
			const card = el('section', 'tn__list');
			const head = el('header', 'tn__head');
			head.append(
				listSwitch(list.name, true, setOff(key)),
				el('h2', 'tn__name', list.name),
				el('span', 'tn__meta', `${needs.slots} slots · longest round trip ${core.fmtDuration(needs.longest)}`),
				numberField('Every (min)', intervalMin, 1, 1440, (v) => save({ intervals: { ...settings.intervals, [key]: clampInt(v, 1, 1440, DEFAULT_INTERVAL_MIN) } })),
			);
			const units = el('div', 'tn__units');
			units.append(...needs.units.map(unitChip));
			if (!needs.units.length) units.append(el('span', 'tn__meta', 'No enabled slots with known troops.'));
			card.append(head, units);
			if (needs.skipped) card.append(el('p', 'tn__warn', `${needs.skipped} slot${needs.skipped === 1 ? '' : 's'} not counted: unknown troops or distance.`));
			return card;
		}
		const offLists = lists.filter(isOff);
		const rest = [];
		if (offLists.length) {
			const details = el('details', 'tn__off');
			details.append(el('summary', 'tn__meta', `Off (${offLists.length})`), ...offLists.map((list) => offRow(list, setOff(`${host}|${list.listId}`))));
			rest.push(details);
		}
		const groups = villageTotals(onLists).map(({ village, count, units, entries }) => {
			const group = el('div', 'tn__group');
			const total = el('section', 'tn__list tn__list--total');
			const top = el('header', 'tn__head');
			top.append(el('h2', 'tn__name', village ? `Total · ${village}` : 'Total'), el('span', 'tn__meta', `${count} list${count === 1 ? '' : 's'}`));
			const row = el('div', 'tn__units');
			row.append(...units.map(unitChip));
			if (!units.length) row.append(el('span', 'tn__meta', 'No enabled slots with known troops.'));
			total.append(top, row);
			group.append(total, ...entries.map((entry) => cardOf.get(entry)));
			return group;
		});
		root.replaceChildren(...groups, ...rest);
	}

	async function init() {
		const root = document.getElementById('tn-root');
		const hostSelect = document.getElementById('tn-server');
		const tsWrap = document.getElementById('tn-ts');
		if (!root || !hostSelect || !tsWrap) return;
		const Server = window.TravianQoLServer;
		let data = await chrome.storage.local.get([SLOTS_KEY, SETTINGS_KEY]);
		await Server.ready;
		const settingsOf = () => ({ intervals: {}, ts: {}, off: {}, ...(data[SETTINGS_KEY] || {}) });
		const save = (patch) => chrome.storage.local.set({ [SETTINGS_KEY]: { ...settingsOf(), ...patch } });

		function draw() {
			const hosts = Server.list();
			hostSelect.replaceChildren(...hosts.map((h) => new Option(h, h)));
			hostSelect.value = Server.pick(hosts);
			const host = hostSelect.value;
			const settings = settingsOf();
			tsWrap.replaceChildren(numberField('Tournament Square', settings.ts[host] ?? 0, 0, 20, (v) => save({ ts: { ...settings.ts, [host]: clampInt(v, 0, 20, 0) } })));
			const lists = listsFor(data[SLOTS_KEY], host);
			if (!lists.length) {
				root.replaceChildren(el('p', 'ft__empty', 'Open the Farm List page and expand each list to record its slots.'));
				return;
			}
			render(root, lists, host, settings, save);
		}

		hostSelect.addEventListener('change', () => {
			Server.set(hostSelect.value);
			draw();
		});
		Server.onChange(draw);
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area !== 'local' || !(changes[SLOTS_KEY] || changes[SETTINGS_KEY])) return;
			data = { ...data };
			for (const key of [SLOTS_KEY, SETTINGS_KEY]) if (changes[key]) data[key] = changes[key].newValue;
			draw();
		});
		draw();
	}

	window.TravianQoLTroopsNeededTab = { listsFor, totalUnits, villageTotals };
	if (document.getElementById('tn-root')) init();
})();
