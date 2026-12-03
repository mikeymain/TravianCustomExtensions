// Oasis history tab: every oasis raid report the farmlist-oasis-kills feature
// has read, with animals killed per species, in total and per oasis. Bag fill
// comes from the farm list record of the same report (farmlist-raid-fill).
(function () {
	const TARGETS_KEY = 'travianQoL.farmTargets';
	const FILL_KEY = 'travianQoL.raidFill';
	const KILLS_KEY = 'travianQoL.oasisKills';
	const RAIDS_SHOWN = 200;

	const sumKills = (raids) =>
		raids.reduce((sum, r) => sum.map((v, i) => v + (r.n[i] || 0)), Array(10).fill(0));
	const total = (n) => n.reduce((a, b) => a + b, 0);

	/** "Rat 3 · Spider 2" for the species with kills, or "0". */
	function breakdown(n) {
		const names = window.TravianQoLOasisKills.NATURE_NAMES;
		return n.map((v, i) => (v ? `${names[i]} ${v.toLocaleString()}` : null)).filter(Boolean).join(' · ') || '0';
	}

	/**
	 * History for one server: totals over all oases and one entry per oasis
	 * with its raids newest first, most recently raided oasis first.
	 */
	function buildHistory(kills, fills, targets, host) {
		const fillCore = window.TravianQoLRaidFill;
		const oases = Object.entries(kills || {})
			.filter(([id, e]) => id.startsWith(`${host}|`) && e?.kills?.length)
			.map(([id, e]) => {
				const t = targets?.[id] || {};
				const fillByKey = new Map((fills?.[id] || []).map((r) => [r.key, r.fill]));
				const raids = e.kills
					.map((k) => ({ id: k.id || null, t: k.t, n: k.n, total: total(k.n), fill: fillByKey.get(k.id) ?? null }))
					.sort((a, b) => b.t - a.t);
				const n = sumKills(raids);
				return {
					id,
					name: t.name || 'Oasis',
					x: t.x ?? e.x ?? null,
					y: t.y ?? e.y ?? null,
					list: t.list || null,
					raids,
					n,
					total: total(n),
					fill: fillCore.averageFill(fills?.[id] || []),
					lastAt: raids[0].t,
				};
			})
			.sort((a, b) => b.lastAt - a.lastAt);
		const n = sumKills(oases.map((o) => ({ n: o.n })));
		return { raids: oases.reduce((s, o) => s + o.raids.length, 0), n, total: total(n), oases };
	}

	const pct = (v) => (v == null ? '–' : `${Math.round(v * 100)}%`);
	const when = (ts) => new Date(ts).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

	function td(text, cls) {
		const el = document.createElement('td');
		el.textContent = text;
		if (cls) el.className = cls;
		return el;
	}

	function oasisCell(o, host) {
		const cell = document.createElement('td');
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'oh__toggle';
		btn.textContent = o.name;
		cell.append(btn);
		if (o.x != null) {
			const a = document.createElement('a');
			a.className = 'ft__coords';
			a.href = `https://${host}/karte.php?x=${o.x}&y=${o.y}`;
			a.target = '_blank';
			a.rel = 'noopener';
			a.textContent = `${o.x}|${o.y}`;
			cell.append(a);
		}
		return { cell, btn };
	}

	function raidRows(o) {
		return o.raids.slice(0, RAIDS_SHOWN).map((r) => {
			const tr = document.createElement('tr');
			tr.className = 'oh__raid';
			tr.append(td(when(r.t)), td(''), td(''), td(r.total.toLocaleString(), 'ft__num'), td(breakdown(r.n)), td(pct(r.fill), 'ft__num'), td(''));
			return tr;
		});
	}

	function render(root, history, host, open) {
		const totals = document.createElement('div');
		totals.className = 'oh__totals';
		const head = document.createElement('strong');
		head.textContent = `${history.raids.toLocaleString()} raids · ${history.total.toLocaleString()} animals`;
		const species = document.createElement('span');
		species.textContent = breakdown(history.n);
		totals.append(head, species);

		const table = document.createElement('table');
		table.className = 'ft__table oh__table';
		const headRow = table.createTHead().insertRow();
		for (const [label, num] of [['Oasis'], ['List'], ['Raids', 1], ['Animals', 1], ['Species'], ['Bag fill', 1], ['Last raid']]) {
			const th = document.createElement('th');
			th.textContent = label;
			if (num) th.className = 'ft__num';
			headRow.append(th);
		}
		for (const o of history.oases) {
			const body = table.createTBody();
			const tr = body.insertRow();
			const { cell, btn } = oasisCell(o, host);
			const isOpen = open.has(o.id);
			btn.setAttribute('aria-expanded', String(isOpen));
			btn.addEventListener('click', () => {
				if (open.has(o.id)) open.delete(o.id);
				else open.add(o.id);
				const expanded = open.has(o.id);
				btn.setAttribute('aria-expanded', String(expanded));
				body.querySelectorAll('.oh__raid').forEach((r) => r.remove());
				if (expanded) body.append(...raidRows(o));
			});
			tr.append(
				cell,
				td(o.list || '–'),
				td(o.raids.length.toLocaleString(), 'ft__num'),
				td(o.total.toLocaleString(), 'ft__num'),
				td(breakdown(o.n)),
				td(pct(o.fill), 'ft__num'),
				td(when(o.lastAt)),
			);
			if (isOpen) body.append(...raidRows(o));
		}
		root.replaceChildren(totals, table);
	}

	async function init() {
		const root = document.getElementById('oh-root');
		const hostSelect = document.getElementById('oh-server');
		const countEl = document.getElementById('oh-count');
		if (!root || !hostSelect) return;
		const Server = window.TravianQoLServer;
		let data = await chrome.storage.local.get([TARGETS_KEY, FILL_KEY, KILLS_KEY]);
		await Server.ready;
		const open = new Set();

		function draw() {
			const hosts = Server.visible([...new Set(Object.keys(data[KILLS_KEY] || {}).map((id) => id.split('|')[0]))]
				.filter(Server.isGameHost)).sort();
			hostSelect.replaceChildren(...hosts.map((h) => new Option(h, h)));
			hostSelect.value = Server.pick(hosts);
			const host = hostSelect.value;
			const history = buildHistory(data[KILLS_KEY], data[FILL_KEY], data[TARGETS_KEY], host);
			countEl.textContent = history.oases.length ? `${history.oases.length} oases` : '';
			if (!history.oases.length) {
				const empty = document.createElement('p');
				empty.className = 'ft__empty';
				empty.textContent = 'Raid oases from the Farm List page to record their reports.';
				root.replaceChildren(empty);
				return;
			}
			render(root, history, host, open);
		}

		hostSelect.addEventListener('change', () => {
			Server.set(hostSelect.value);
			draw();
		});
		Server.onChange(draw);
		Server.addRemoveButton(hostSelect);
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area !== 'local' || ![TARGETS_KEY, FILL_KEY, KILLS_KEY].some((key) => changes[key])) return;
			data = { ...data };
			for (const key of [TARGETS_KEY, FILL_KEY, KILLS_KEY]) {
				if (changes[key]) data[key] = changes[key].newValue;
			}
			draw();
		});
		draw();
	}

	window.TravianQoLOasisHistory = { buildHistory, breakdown };
	if (document.getElementById('oh-root')) init();
})();
