// Farm targets tab: one row per farm list target, joining the details the
// farm list page records (farmlist-raid-fill) with its bag fill history and,
// for oases, the animals killed in the past hour (farmlist-oasis-kills).
(function () {
	const TARGETS_KEY = 'travianQoL.farmTargets';
	const FILL_KEY = 'travianQoL.raidFill';
	const KILLS_KEY = 'travianQoL.oasisKills';
	const SORT_KEY = 'travianQoL.farmTargets.sort';
	const COLLAPSED_KEY = 'travianQoL.farmTargets.collapsed';
	const LOW_FILL = 0.3;

	// Remembered sort; storage can be unavailable, so never required.
	function readPref(key) {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	}
	function writePref(key, value) {
		try {
			localStorage.setItem(key, value);
		} catch {
			/* not remembered */
		}
	}

	const COLUMNS = [
		{ key: 'name', label: 'Target' },
		{ key: 'type', label: 'Type' },
		{ key: 'dist', label: 'Dist', num: true },
		{ key: 'cap', label: 'Carry', num: true },
		{ key: 'lastBounty', label: 'Last', num: true },
		{ key: 'sumBounty', label: 'Sum', num: true },
		{ key: 'fill', label: 'Bag fill', num: true },
		{ key: 'raids', label: 'Raids', num: true },
		{ key: 'kills', label: 'Kills 1h', num: true },
		{ key: 'seenAt', label: 'Updated', num: true },
	];

	/** Table rows for one server, from the three stores. */
	function buildRows(targets, fills, kills, host, now = Date.now()) {
		const fill = window.TravianQoLRaidFill;
		const oasisKills = window.TravianQoLOasisKills;
		return Object.entries(targets || {})
			.filter(([id]) => id.startsWith(`${host}|`))
			.map(([id, t]) => {
				const raids = fills?.[id] || [];
				const killed = t.oasis ? oasisKills?.killsLastHour(kills?.[id], now) : null;
				return {
					id,
					...t,
					type: t.oasis ? 'Oasis' : 'Village',
					fill: fill.averageFill(raids),
					fills: raids.map((r) => r.fill),
					raids: raids.length,
					kills: killed ? killed.reduce((a, b) => a + b, 0) : null,
				};
			});
	}

	/** Rows grouped by farm list, lists in game order; each group keeps the row order. */
	function groupByList(rows) {
		const groups = new Map();
		for (const row of rows) {
			const name = row.list || 'No list';
			if (!groups.has(name)) groups.set(name, { name, index: row.listIndex ?? Infinity, rows: [], fills: [] });
			const g = groups.get(name);
			g.index = Math.min(g.index, row.listIndex ?? Infinity);
			g.rows.push(row);
			if (row.fill != null) g.fills.push(row.fill);
		}
		return [...groups.values()].sort((a, b) => a.index - b.index || a.name.localeCompare(b.name));
	}

	function sortRows(rows, { key, dir }) {
		const sign = dir === 'desc' ? -1 : 1;
		return [...rows].sort((a, b) => {
			const av = a[key];
			const bv = b[key];
			// Missing values always go last.
			if (av == null && bv == null) return 0;
			if (av == null) return 1;
			if (bv == null) return -1;
			return (typeof av === 'string' ? av.localeCompare(bv) : av - bv) * sign;
		});
	}

	const ago = (ms) => {
		const m = Math.round(ms / 60000);
		if (m < 60) return `${m}m`;
		const h = Math.round(m / 60);
		return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
	};
	const fmt = (v) => (v == null ? '–' : v.toLocaleString());

	function cell(row, key, host, now) {
		const td = document.createElement('td');
		if (key === 'name') {
			const a = document.createElement('a');
			a.textContent = row.name;
			if (row.x != null) {
				a.href = `https://${host}/karte.php?x=${row.x}&y=${row.y}`;
				a.target = '_blank';
				a.rel = 'noopener';
				const coords = document.createElement('span');
				coords.className = 'ft__coords';
				coords.textContent = `${row.x}|${row.y}`;
				td.append(a, coords);
			} else td.append(a);
			return td;
		}
		const col = COLUMNS.find((c) => c.key === key);
		if (col.num) td.className = 'ft__num';
		if (key === 'fill') {
			td.textContent = row.fill == null ? '–' : `${Math.round(row.fill * 100)}%`;
			if (row.fill != null && row.fill < LOW_FILL) td.classList.add('is-low');
			td.title = `Last: ${row.fills.slice(-10).map((f) => `${Math.round(f * 100)}%`).join(' · ')}`;
		} else if (key === 'dist') td.textContent = row.dist == null ? '–' : row.dist.toFixed(1);
		else if (key === 'seenAt') td.textContent = ago(now - row.seenAt);
		else if (key === 'kills') td.textContent = row.oasis ? fmt(row.kills ?? 0) : '–';
		else td.textContent = typeof row[key] === 'number' ? fmt(row[key]) : row[key] ?? '–';
		return td;
	}

	/** Map links of the active oasis targets in `rows`, in row order. */
	function oasisUrls(rows, host) {
		return rows
			.filter((r) => r.oasis && !r.disabled && r.x != null && r.y != null)
			.map((r) => `https://${host}/karte.php?x=${r.x}&y=${r.y}`);
	}

	/** Button that opens `urls` as background tabs, or null when there are none. */
	function openOasesButton(urls, label = 'Open oases') {
		if (!urls.length) return null;
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'btn ft__open';
		btn.textContent = `${label} (${urls.length})`;
		btn.addEventListener('click', () => {
			chrome.runtime.sendMessage({ action: 'qol_open_tabs', farmTargets: true, urls });
		});
		return btn;
	}

	async function init() {
		const root = document.getElementById('ft-root');
		const hostSelect = document.getElementById('ft-server');
		const countEl = document.getElementById('ft-count');
		const openAllEl = document.getElementById('ft-open-all');
		if (!root || !hostSelect) return;
		let sort = { key: 'fill', dir: 'asc' };
		try {
			sort = JSON.parse(readPref(SORT_KEY)) || sort;
		} catch {
			/* keep the default sort */
		}
		let collapsed = new Set();
		try {
			collapsed = new Set(JSON.parse(readPref(COLLAPSED_KEY)) || []);
		} catch {
			/* all lists open */
		}
		let data = await chrome.storage.local.get([TARGETS_KEY, FILL_KEY, KILLS_KEY]);
		const Server = window.TravianQoLServer;
		await Server.ready;

		function render() {
			const now = Date.now();
			const hosts = Server.visible([...new Set(Object.keys(data[TARGETS_KEY] || {}).map((id) => id.split('|')[0]))]
				.filter(Server.isGameHost)).sort();
			hostSelect.replaceChildren(...hosts.map((h) => new Option(h, h)));
			hostSelect.value = Server.pick(hosts);
			const host = hostSelect.value;
			const rows = sortRows(buildRows(data[TARGETS_KEY], data[FILL_KEY], data[KILLS_KEY], host, now), sort);
			countEl.textContent = rows.length ? `${rows.length} targets` : '';
			const openAll = openOasesButton(oasisUrls(groupByList(rows).flatMap((g) => g.rows), host), 'Open all oases');
			openAllEl?.replaceChildren(...(openAll ? [openAll] : []));
			if (!rows.length) {
				const empty = document.createElement('p');
				empty.className = 'ft__empty';
				empty.textContent = 'Open the Farm List page with its lists expanded to record targets.';
				root.replaceChildren(empty);
				return;
			}
			const table = document.createElement('table');
			table.className = 'ft__table';
			const head = table.createTHead().insertRow();
			for (const col of COLUMNS) {
				const th = document.createElement('th');
				const btn = document.createElement('button');
				btn.type = 'button';
				btn.textContent = col.label;
				if (sort.key === col.key) {
					th.setAttribute('aria-sort', sort.dir === 'asc' ? 'ascending' : 'descending');
					btn.textContent += sort.dir === 'asc' ? ' ▲' : ' ▼';
				}
				btn.addEventListener('click', () => {
					sort = { key: col.key, dir: sort.key === col.key && sort.dir === 'asc' ? 'desc' : 'asc' };
					writePref(SORT_KEY, JSON.stringify(sort));
					render();
				});
				if (col.num) th.className = 'ft__num';
				th.append(btn);
				head.append(th);
			}
			for (const group of groupByList(rows)) {
				const collapsedKey = `${host}|${group.name}`;
				const isCollapsed = collapsed.has(collapsedKey);
				const body = table.createTBody();
				body.className = 'ft__group';
				const headRow = body.insertRow();
				headRow.className = 'ft__group-head';
				const th = document.createElement('th');
				th.colSpan = COLUMNS.length;
				const bar = document.createElement('div');
				bar.className = 'ft__group-bar';
				const toggle = document.createElement('button');
				toggle.type = 'button';
				toggle.className = 'ft__group-toggle';
				toggle.setAttribute('aria-expanded', String(!isCollapsed));
				const avg = group.fills.length ? group.fills.reduce((a, b) => a + b, 0) / group.fills.length : null;
				const name = document.createElement('span');
				name.className = 'ft__group-name';
				name.textContent = group.name;
				const meta = document.createElement('span');
				meta.className = 'ft__group-meta';
				meta.textContent = `${group.rows.length} targets` + (avg == null ? '' : ` · ${Math.round(avg * 100)}% bag fill`);
				if (avg != null && avg < LOW_FILL) meta.classList.add('is-low');
				toggle.append(name, meta);
				toggle.addEventListener('click', () => {
					if (collapsed.has(collapsedKey)) collapsed.delete(collapsedKey);
					else collapsed.add(collapsedKey);
					writePref(COLLAPSED_KEY, JSON.stringify([...collapsed]));
					render();
				});
				bar.append(toggle);
				const openBtn = openOasesButton(oasisUrls(group.rows, host));
				if (openBtn) bar.append(openBtn);
				th.append(bar);
				headRow.append(th);
				if (isCollapsed) continue;
				for (const row of group.rows) {
					const tr = body.insertRow();
					if (row.disabled) tr.className = 'is-disabled';
					for (const col of COLUMNS) tr.append(cell(row, col.key, host, now));
				}
			}
			root.replaceChildren(table);
		}

		hostSelect.addEventListener('change', () => {
			Server.set(hostSelect.value);
			render();
		});
		Server.onChange(render);
		Server.addRemoveButton(hostSelect);
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area !== 'local') return;
			if (![TARGETS_KEY, FILL_KEY, KILLS_KEY].some((key) => changes[key])) return;
			data = { ...data };
			for (const key of [TARGETS_KEY, FILL_KEY, KILLS_KEY]) {
				if (changes[key]) data[key] = changes[key].newValue;
			}
			render();
		});
		render();
	}

	window.TravianQoLFarmTargets = { buildRows, sortRows, groupByList, oasisUrls };
	if (document.getElementById('ft-root')) init();
})();
