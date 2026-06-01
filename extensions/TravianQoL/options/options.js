// Options page: renders one toggle per registered feature, plus a separate
// "Loot Calculator" tab that edits LootCalc's per-server settings.
//
// We do NOT call feature.init() here — the options page is not a Travian tab,
// so feature init would have nothing useful to do. We only read/write the
// enabled-map; the content script applies it on each Travian page. Same
// rationale for loot-calc: this page just edits chrome.storage.local values,
// and the in-page loot-calc feature picks them up on next load.
(function () {
	const KEY = window.TravianQoL.STORAGE_KEY;

	// ---- Tabs (rail items) ----
	// Keep aria-selected in sync with the visual is-active state so screen
	// readers and assistive tech announce the active tab correctly.
	const tabs = document.querySelectorAll('.rail__item[data-tab]');
	const panels = document.querySelectorAll('.panel');
	function activateTab(tab) {
		tabs.forEach((t) => {
			const active = t === tab;
			t.classList.toggle('is-active', active);
			t.setAttribute('aria-selected', active ? 'true' : 'false');
			t.setAttribute('tabindex', active ? '0' : '-1');
		});
		panels.forEach((p) => p.classList.toggle('is-active', p.id === `tab-${tab.dataset.tab}`));
	}
	tabs.forEach((tab) => {
		tab.addEventListener('click', () => activateTab(tab));
		// Arrow-key navigation between tabs — standard WAI-ARIA tablist pattern.
		tab.addEventListener('keydown', (e) => {
			const list = [...tabs];
			const i = list.indexOf(tab);
			if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
				e.preventDefault();
				const next = list[(i + 1) % list.length];
				next.focus(); activateTab(next);
			} else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
				e.preventDefault();
				const prev = list[(i - 1 + list.length) % list.length];
				prev.focus(); activateTab(prev);
			} else if (e.key === 'Home') {
				e.preventDefault();
				list[0].focus(); activateTab(list[0]);
			} else if (e.key === 'End') {
				e.preventDefault();
				list[list.length - 1].focus(); activateTab(list[list.length - 1]);
			}
		});
	});

	// Live "saved" indicator — call flashSaved() after any change that has
	// already been persisted, so the user sees the rail footer briefly
	// acknowledge the write.
	const saveStatus = document.getElementById('save-status');
	let saveFlashTimer = null;
	function flashSaved() {
		if (!saveStatus) return;
		saveStatus.classList.add('is-saving');
		saveStatus.querySelector('span:last-child').textContent = 'saved · just now';
		clearTimeout(saveFlashTimer);
		saveFlashTimer = setTimeout(() => {
			saveStatus.classList.remove('is-saving');
			saveStatus.querySelector('span:last-child').textContent = 'autosaved';
		}, 1600);
	}

	// ---- Features tab ----
	const featuresRoot = document.getElementById('features');
	const featureCountEl = document.getElementById('feature-active-count');
	function updateFeatureCount(enabled) {
		const total = window.TravianQoL.features.length;
		const active = window.TravianQoL.features.filter((f) => enabled[f.id] !== false).length;
		if (featureCountEl) featureCountEl.textContent = `${active}/${total}`;
	}
	function renderFeatures(enabled) {
		featuresRoot.innerHTML = '';
		updateFeatureCount(enabled);
		for (const feature of window.TravianQoL.features) {
			const row = document.createElement('label');
			row.className = 'feature';
			// Description moves to native tooltip in the compact popup
			// layout so the row fits on a single line. Screen readers
			// also read this on focus.
			if (feature.description) row.title = feature.description;
			const cb = document.createElement('input');
			cb.type = 'checkbox';
			cb.checked = enabled[feature.id] !== false;
			cb.addEventListener('change', () => {
				enabled[feature.id] = cb.checked;
				chrome.storage.sync.set({ [KEY]: enabled }, flashSaved);
				updateFeatureCount(enabled);
			});
			const meta = document.createElement('div');
			meta.className = 'meta';
			const label = document.createElement('div');
			label.className = 'label';
			const labelText = document.createElement('span');
			labelText.textContent = feature.label || feature.id;
			label.appendChild(labelText);
			// A small scope tag next to the label. "Hot" means destroy() can
			// tear the feature down live; "Page" means it needs a page reload
			// to apply. Derived from whether the module exposes destroy().
			const tag = document.createElement('span');
			const isHot = typeof feature.destroy === 'function';
			tag.className = 'tag ' + (isHot ? 'tag--hot' : 'tag--page');
			tag.textContent = isHot ? 'Hot-toggle' : 'On refresh';
			label.appendChild(tag);
			const desc = document.createElement('div');
			desc.className = 'desc';
			desc.textContent = feature.description || '';
			meta.append(label, desc);
			row.append(cb, meta);
			featuresRoot.append(row);
		}
	}
	chrome.storage.sync.get([KEY], (res) => {
		renderFeatures(res[KEY] || {});
	});

	// ---- Loot Calculator tab ----
	// Per-server keys look like `tlw_<setting>_<hostname>`. We discover every
	// hostname we've ever stored anything for and present them in a dropdown.
	// If none exist yet, the tab shows a friendly empty state.
	const LC_SETTING_KEYS = ['auto_unit', 'auto_enabled', 'tribe', 'debug', 'offset_x', 'offset_y'];
	const DEFAULT_OFFSET_X = 3;
	const DEFAULT_OFFSET_Y = 0;

	const BASE_TRIBES = {
		Romans: ['Legionnaire', 'Praetorian', 'Imperian', 'Equites Imperatoris', 'Equites Caesaris'],
		Teutons: ['Clubswinger', 'Axeman', 'Paladin', 'Teutonic Knight'],
		Gauls: ['Phalanx', 'Swordsman', 'Theutates Thunder', 'Druidrider', 'Haeduan'],
		Egyptians: ['Slave Militia', 'Ash Warden', 'Khopesh Warrior', 'Anhur Guard', 'Resheph Chariot'],
		Huns: ['Mercenary', 'Bowman', 'Steppe Rider', 'Marksman', 'Marauder'],
		Spartans: ['Hoplite', 'Shieldsman', 'Twinsteel Therion', 'Elpida Rider', 'Corinthian Crusher'],
	};

	const serverSelect = document.getElementById('lc-server');
	const settingsRoot = document.getElementById('lc-settings');

	function lcKey(setting, server) {
		return `tlw_${setting}_${server}`;
	}

	function discoverServers() {
		return new Promise((resolve) => {
			chrome.storage.local.get(null, (all) => {
				const servers = new Set();
				for (const k of Object.keys(all)) {
					// Match tlw_<setting>_<server> where <setting> is one of our known keys.
					for (const s of LC_SETTING_KEYS) {
						const prefix = `tlw_${s}_`;
						if (k.startsWith(prefix)) {
							servers.add(k.slice(prefix.length));
							break;
						}
					}
				}
				resolve([...servers].sort());
			});
		});
	}

	function renderEmpty() {
		settingsRoot.innerHTML = '<div class="lc-empty">No loot calculator settings saved yet. Open the calculator on a Travian page (right-click a resource amount → "Calculate Troops Needed") to create defaults for that server.</div>';
	}

	async function renderServerSettings(server) {
		const keys = LC_SETTING_KEYS.map((s) => lcKey(s, server));
		const res = await chrome.storage.local.get(keys);
		const autoUnit = res[lcKey('auto_unit', server)] || '';
		const autoEnabled = res[lcKey('auto_enabled', server)] ?? true;
		const tribe = res[lcKey('tribe', server)] || 'Teutons';
		const debug = res[lcKey('debug', server)] ?? false;
		const offX = res[lcKey('offset_x', server)] ?? DEFAULT_OFFSET_X;
		const offY = res[lcKey('offset_y', server)] ?? DEFAULT_OFFSET_Y;

		settingsRoot.innerHTML = '';

		// Bind label→input via `for`/`id` so screen readers announce the
		// label when the select gains focus.
		const tribeRow = document.createElement('div');
		tribeRow.className = 'lc-row';
		const tribeLbl = document.createElement('label');
		tribeLbl.htmlFor = 'lc-tribe';
		tribeLbl.textContent = 'Tribe';
		tribeRow.appendChild(tribeLbl);
		const tribeSel = document.createElement('select');
		tribeSel.id = 'lc-tribe';
		for (const t of Object.keys(BASE_TRIBES)) {
			const opt = document.createElement('option');
			opt.value = t;
			opt.textContent = t;
			if (t === tribe) opt.selected = true;
			tribeSel.appendChild(opt);
		}
		tribeRow.appendChild(tribeSel);

		const unitRow = document.createElement('div');
		unitRow.className = 'lc-row';
		const unitLbl = document.createElement('label');
		unitLbl.htmlFor = 'lc-unit';
		unitLbl.textContent = 'Default Unit';
		unitRow.appendChild(unitLbl);
		const unitSel = document.createElement('select');
		unitSel.id = 'lc-unit';
		function fillUnits(forTribe) {
			unitSel.innerHTML = '';
			const blank = document.createElement('option');
			blank.value = '';
			blank.textContent = '(none)';
			unitSel.appendChild(blank);
			for (const u of BASE_TRIBES[forTribe] || []) {
				const opt = document.createElement('option');
				opt.value = u;
				opt.textContent = u;
				if (u === autoUnit) opt.selected = true;
				unitSel.appendChild(opt);
			}
		}
		fillUnits(tribe);
		unitRow.appendChild(unitSel);

		const autoRow = document.createElement('label');
		autoRow.className = 'lc-row lc-row--check';
		const autoChk = document.createElement('input');
		autoChk.type = 'checkbox';
		autoChk.checked = !!autoEnabled;
		autoRow.append(autoChk, document.createTextNode(' Show unit badges on report pages'));

		const debugRow = document.createElement('label');
		debugRow.className = 'lc-row lc-row--check';
		const debugChk = document.createElement('input');
		debugChk.type = 'checkbox';
		debugChk.checked = !!debug;
		debugRow.append(debugChk, document.createTextNode(' Enable debug logging'));

		const offRow = document.createElement('div');
		offRow.className = 'lc-row';
		const offLbl = document.createElement('label');
		offLbl.htmlFor = 'lc-offx';
		offLbl.textContent = 'Badge offset (X / Y)';
		offRow.appendChild(offLbl);
		const offXInput = document.createElement('input');
		offXInput.type = 'number';
		offXInput.id = 'lc-offx';
		offXInput.value = offX;
		offXInput.className = 'lc-num';
		offXInput.setAttribute('aria-label', 'Badge X offset');
		const offYInput = document.createElement('input');
		offYInput.type = 'number';
		offYInput.value = offY;
		offYInput.className = 'lc-num';
		offYInput.setAttribute('aria-label', 'Badge Y offset');
		offRow.append(offXInput, offYInput);

		settingsRoot.append(tribeRow, unitRow, autoRow, debugRow, offRow);

		// Persist on change. We write each setting individually so partial
		// edits are immediately visible to the in-page feature.
		tribeSel.onchange = () => {
			chrome.storage.local.set({ [lcKey('tribe', server)]: tribeSel.value }, flashSaved);
			fillUnits(tribeSel.value);
		};
		unitSel.onchange = () => chrome.storage.local.set({ [lcKey('auto_unit', server)]: unitSel.value }, flashSaved);
		autoChk.onchange = () => chrome.storage.local.set({ [lcKey('auto_enabled', server)]: autoChk.checked }, flashSaved);
		debugChk.onchange = () => chrome.storage.local.set({ [lcKey('debug', server)]: debugChk.checked }, flashSaved);
		offXInput.oninput = () => {
			const v = parseInt(offXInput.value, 10);
			if (Number.isFinite(v)) chrome.storage.local.set({ [lcKey('offset_x', server)]: v }, flashSaved);
		};
		offYInput.oninput = () => {
			const v = parseInt(offYInput.value, 10);
			if (Number.isFinite(v)) chrome.storage.local.set({ [lcKey('offset_y', server)]: v }, flashSaved);
		};
	}

	// ---- Skip Ads tab ----
	const SA_DEFAULTS = {
		'skipAds.debug': false,
		'skipAds.minPlaytime': 0.4,
		'skipAds.videoLookupPollRate': 50,
		'skipAds.videoSkipPollRate': 300,
	};
	const saRoot = document.getElementById('sa-settings');

	function renderSkipAds(values) {
		saRoot.innerHTML = '';

		function addNumberRow(key, label, step) {
			const row = document.createElement('div');
			row.className = 'lc-row';
			const inputId = `sa-${key.replace(/[^a-z0-9]+/gi, '-')}`;
			const lbl = document.createElement('label');
			lbl.htmlFor = inputId;
			lbl.textContent = label;
			const inp = document.createElement('input');
			inp.type = 'number';
			inp.id = inputId;
			inp.className = 'lc-num';
			inp.value = values[key];
			if (step) inp.step = step;
			inp.oninput = () => {
				const v = parseFloat(inp.value);
				if (Number.isFinite(v)) chrome.storage.local.set({ [key]: v }, flashSaved);
			};
			row.append(lbl, inp);
			saRoot.appendChild(row);
		}

		const debugRow = document.createElement('label');
		debugRow.className = 'lc-row lc-row--check';
		const debugChk = document.createElement('input');
		debugChk.type = 'checkbox';
		debugChk.checked = !!values['skipAds.debug'];
		debugChk.onchange = () => chrome.storage.local.set({ 'skipAds.debug': debugChk.checked }, flashSaved);
		debugRow.append(debugChk, document.createTextNode(' Enable debug logging'));
		saRoot.appendChild(debugRow);

		addNumberRow('skipAds.minPlaytime', 'Min playtime (s)', '0.1');
		addNumberRow('skipAds.videoLookupPollRate', 'Video lookup poll (ms)', '5');
		addNumberRow('skipAds.videoSkipPollRate', 'Video skip poll (ms)', '5');

		const reset = document.createElement('button');
		reset.textContent = 'Reset to defaults';
		reset.className = 'lc-reset';
		reset.onclick = () => {
			chrome.storage.local.set(SA_DEFAULTS, () => {
				renderSkipAds(SA_DEFAULTS);
				flashSaved();
			});
		};
		saRoot.appendChild(reset);
	}

	chrome.storage.local.get(Object.keys(SA_DEFAULTS), (res) => {
		const merged = { ...SA_DEFAULTS, ...res };
		renderSkipAds(merged);
	});

	// "Open calculator" — finds an open Travian tab, focuses it, and sends
	// the same OPEN_CALCULATOR message the right-click menu would. Saves the
	// user from hunting for a resource value to right-click.
	const TRAVIAN_HOSTS = [
		'*://*.travian.com/*', '*://*.travian.de/*', '*://*.travian.co.uk/*',
		'*://*.travian.us/*', '*://*.travian.net/*', '*://*.travian.fr/*',
		'*://*.travian.it/*', '*://*.travian.cz/*', '*://*.travian.pl/*',
		'*://*.travian.ru/*', '*://*.travian.tr/*', '*://*.travian.ae/*',
	];
	const openBtn = document.getElementById('lc-open');
	if (openBtn) {
		// Cache the button's idle inner HTML so we can swap to a loading /
		// error state and restore exactly without recreating SVG by hand.
		const openBtnIdle = openBtn.innerHTML;
		let openBtnTimer = null;

		function setOpenBtnState(state, label) {
			clearTimeout(openBtnTimer);
			openBtn.classList.toggle('is-loading', state === 'loading');
			openBtn.classList.toggle('is-error', state === 'error');
			if (state === 'idle') {
				openBtn.innerHTML = openBtnIdle;
				openBtn.removeAttribute('aria-busy');
				openBtn.removeAttribute('aria-disabled');
			} else {
				openBtn.textContent = label;
				if (state === 'loading') openBtn.setAttribute('aria-busy', 'true');
				if (state === 'error') openBtn.setAttribute('aria-disabled', 'true');
			}
		}

		openBtn.addEventListener('click', () => {
			if (openBtn.classList.contains('is-loading')) return;
			setOpenBtnState('loading', 'Opening…');
			chrome.tabs.query({ url: TRAVIAN_HOSTS }, (tabs) => {
				if (!tabs || tabs.length === 0) {
					setOpenBtnState('error', 'No Travian tab open');
					openBtnTimer = setTimeout(() => setOpenBtnState('idle'), 1800);
					return;
				}
				// Active tab wins if any match; otherwise the first one.
				const tab = tabs.find((t) => t.active) || tabs[0];

				// Fire the message synchronously — using the callback form so
				// the runtime swallows any "no response" error instead of
				// reporting it as a failed send. The message is dispatched as
				// soon as sendMessage is called; the callback only signals
				// that no response came back, which is fine for fire-and-forget.
				chrome.tabs.sendMessage(
					tab.id,
					{ type: 'OPEN_CALCULATOR', selection: '0' },
					() => { void chrome.runtime.lastError; },
				);

				// Then focus the tab + its window so the user sees the overlay.
				chrome.tabs.update(tab.id, { active: true });
				if (tab.windowId != null) {
					chrome.windows.update(tab.windowId, { focused: true });
				}
				openBtnTimer = setTimeout(() => setOpenBtnState('idle'), 400);
			});
		});
	}

	async function initLootCalcTab() {
		const servers = await discoverServers();
		serverSelect.innerHTML = '';
		// (We used to populate a "servers" stat pill here; that pill was
		// removed from the panel head, so this just renders the dropdown.)
		if (servers.length === 0) {
			const opt = document.createElement('option');
			opt.textContent = '(no servers yet)';
			opt.disabled = true;
			serverSelect.appendChild(opt);
			renderEmpty();
			return;
		}
		for (const s of servers) {
			const opt = document.createElement('option');
			opt.value = s;
			opt.textContent = s;
			serverSelect.appendChild(opt);
		}
		serverSelect.onchange = () => renderServerSettings(serverSelect.value);
		renderServerSettings(servers[0]);
	}
	initLootCalcTab();

	// =====================================================================
	// Counter-attack tab
	// =====================================================================
	// Mirrors inactivesearch.it/tools/counter-attack-calculator: take an
	// incoming attack's arrival time + the attacker's slowest unit + both
	// villages' coords, compute (a) when their army returns home, and
	// (b) when you must launch a counter to land at that same moment.
	(function initCounterAttackTab() {
		const root = document.getElementById('tab-counter');
		if (!root) return;

		// Canonical Travian unit speeds (fields/hour) by tribe, including
		// the slow late-game units that usually pace an attack (rams, catas,
		// chiefs, settlers). Grouped in the dropdown by tribe.
		const UNITS = {
			Romans: [
				['Legionnaire', 6], ['Praetorian', 5], ['Imperian', 7],
				['Equites Legati', 16], ['Equites Imperatoris', 14], ['Equites Caesaris', 10],
				['Battering Ram', 4], ['Fire Catapult', 3], ['Senator', 4], ['Settler', 5],
			],
			Teutons: [
				['Clubswinger', 7], ['Spearman', 7], ['Axeman', 6], ['Scout', 9],
				['Paladin', 10], ['Teutonic Knight', 9],
				['Ram', 4], ['Catapult', 3], ['Chief', 4], ['Settler', 5],
			],
			Gauls: [
				['Phalanx', 7], ['Swordsman', 6], ['Pathfinder', 17],
				['Theutates Thunder', 19], ['Druidrider', 16], ['Haeduan', 13],
				['Ram', 4], ['Trebuchet', 3], ['Chieftain', 5], ['Settler', 5],
			],
			Egyptians: [
				['Slave Militia', 7], ['Ash Warden', 6], ['Khopesh Warrior', 7],
				['Sopdu Explorer', 16], ['Anhur Guard', 15], ['Resheph Chariot', 10],
				['Ram', 4], ['Stone Catapult', 3], ['Nomarch', 4], ['Settler', 5],
			],
			Huns: [
				['Mercenary', 6], ['Bowman', 6], ['Spotter', 19],
				['Steppe Rider', 16], ['Marksman', 14], ['Marauder', 13],
				['Ram', 4], ['Catapult', 3], ['Logades', 5], ['Settler', 5],
			],
			Spartans: [
				['Hoplite', 7], ['Sentinel', 9], ['Shieldsman', 7],
				['Twinsteel Therion', 6], ['Elpida Rider', 16], ['Corinthian Crusher', 13],
				['Ram', 4], ['Ballista', 3], ['Ephor', 5], ['Settler', 5],
			],
		};

		function populateUnitSelect(sel) {
			sel.innerHTML = '';
			for (const tribe of Object.keys(UNITS)) {
				const g = document.createElement('optgroup');
				g.label = tribe;
				for (const [name, speed] of UNITS[tribe]) {
					const o = document.createElement('option');
					o.value = String(speed);
					o.textContent = `${name} — ${speed} f/h`;
					g.appendChild(o);
				}
				sel.appendChild(g);
			}
		}
		function populateTsSelect(sel) {
			sel.innerHTML = '';
			for (let i = 0; i <= 20; i++) {
				const o = document.createElement('option');
				o.value = String(i);
				o.textContent = i === 0 ? '—' : String(i);
				sel.appendChild(o);
			}
		}

		root.querySelectorAll('select[data-att="speed"], select[data-int="speed"]').forEach(populateUnitSelect);
		root.querySelectorAll('select[data-att="ts"], select[data-int="ts"]').forEach(populateTsSelect);

		// Village picker for the interceptor — populated from the village
		// snapshot the content script writes to chrome.storage.local on
		// every Travian page load. Stays hidden until a snapshot exists.
		const intCoordsEl = root.querySelector('[data-int="coords"]');
		const villagePicker = document.getElementById('ca-int-village');
		// The picker now lives in its own grid cell — hide the whole
		// field (the wrapping <label>) when there's no snapshot, not just
		// the <select>, so the column gap collapses cleanly.
		const villageField = villagePicker.closest('.ca__field');
		function loadVillages(snapshot) {
			const list = snapshot?.list || [];
			if (!list.length) { villageField.hidden = true; return; }
			villagePicker.innerHTML = '';
			const placeholder = document.createElement('option');
			placeholder.value = '';
			placeholder.textContent = `— pick (${list.length}) —`;
			villagePicker.appendChild(placeholder);
			for (const v of list) {
				const o = document.createElement('option');
				o.value = `(${v.x}|${v.y})`;
				o.textContent = `${v.name} (${v.x}|${v.y})`;
				villagePicker.appendChild(o);
			}
			villageField.hidden = false;
		}
		villagePicker.addEventListener('change', () => {
			if (!villagePicker.value) return;
			intCoordsEl.value = villagePicker.value;
			intCoordsEl.dispatchEvent(new Event('input', { bubbles: true }));
			villagePicker.selectedIndex = 0;
		});
		chrome.storage.local.get(['travianQoL.villages'], (res) => loadVillages(res['travianQoL.villages']));
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area === 'local' && changes['travianQoL.villages']) {
				loadVillages(changes['travianQoL.villages'].newValue);
			}
		});

		// Sensible defaults: slowest units on each side default to ram/cata.
		root.querySelector('select[data-att="speed"]').value = '4';
		root.querySelector('select[data-int="speed"]').value = '4';

		// Pre-fill arrival time with "now + 30 min" so the user has a
		// concrete starting point.
		const arrivalEl = document.getElementById('ca-arrival');
		(function () {
			const t = new Date(Date.now() + 30 * 60 * 1000);
			const pad = (n) => String(n).padStart(2, '0');
			arrivalEl.value = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}T${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
		})();

		// Persist inputs across sessions. Arrival time is intentionally
		// excluded — it auto-prefills to now+30m, which beats restoring a
		// stale timestamp from a previous session.
		const STORAGE_KEY = 'travianQoL.counterAttack.inputs';
		const PERSIST_IDS = ['ca-target', 'ca-server-speed', 'ca-map'];
		const PERSIST_DATA = [
			['att', 'coords'], ['att', 'speed'], ['att', 'ts'], ['att', 'boots'], ['att', 'art'],
			['int', 'coords'], ['int', 'speed'], ['int', 'ts'], ['int', 'boots'], ['int', 'art'],
		];
		function snapshotInputs() {
			const data = {};
			for (const id of PERSIST_IDS) {
				const el = document.getElementById(id);
				if (el) data[id] = el.value;
			}
			for (const [side, key] of PERSIST_DATA) {
				const el = root.querySelector(`[data-${side}="${key}"]`);
				if (el) data[`${side}.${key}`] = el.value;
			}
			return data;
		}
		function restoreInputs(data) {
			if (!data) return;
			for (const id of PERSIST_IDS) {
				if (data[id] != null) {
					const el = document.getElementById(id);
					if (el) el.value = data[id];
				}
			}
			for (const [side, key] of PERSIST_DATA) {
				const v = data[`${side}.${key}`];
				if (v == null) continue;
				const el = root.querySelector(`[data-${side}="${key}"]`);
				if (el) el.value = v;
			}
		}
		let saveTimer = null;
		function scheduleSave() {
			clearTimeout(saveTimer);
			saveTimer = setTimeout(() => {
				chrome.storage.local.set({ [STORAGE_KEY]: snapshotInputs() });
			}, 250);
		}
		chrome.storage.local.get([STORAGE_KEY], (res) => {
			restoreInputs(res[STORAGE_KEY]);
			recompute();
		});

		// --- math ---
		function parseCoords(str) {
			if (!str) return null;
			const m = String(str).match(/-?\d+/g);
			if (!m || m.length < 2) return null;
			return { x: parseInt(m[0], 10), y: parseInt(m[1], 10) };
		}
		function torusDistance(a, b, mapSize) {
			// Map is square with coords in [-S/2 .. +S/2]; wrap-around uses
			// `mapSize` (200/400/800) as the perimeter.
			const dx = Math.min(Math.abs(a.x - b.x), mapSize - Math.abs(a.x - b.x));
			const dy = Math.min(Math.abs(a.y - b.y), mapSize - Math.abs(a.y - b.y));
			return Math.sqrt(dx * dx + dy * dy);
		}
		function travelSeconds(dist, baseSpeed, serverSpeed, artefact, bootsMult, tsLevel) {
			// fields/hour after all multipliers
			const speed = baseSpeed * serverSpeed * artefact * bootsMult;
			if (!Number.isFinite(speed) || speed <= 0) return Infinity;
			if (dist <= 20) return (dist / speed) * 3600;
			// TS only boosts the portion beyond 20 fields; +20% per level.
			const tsBonus = 1 + 0.2 * tsLevel;
			const beyond = dist - 20;
			return (20 / speed + beyond / (speed * tsBonus)) * 3600;
		}
		function fmtDuration(sec) {
			if (!Number.isFinite(sec) || sec < 0) return '—';
			sec = Math.round(sec);
			const h = Math.floor(sec / 3600);
			const m = Math.floor((sec % 3600) / 60);
			const s = sec % 60;
			const pad = (n) => String(n).padStart(2, '0');
			return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
		}
		function fmtTime(d) {
			if (!(d instanceof Date) || isNaN(d)) return '—';
			const pad = (n) => String(n).padStart(2, '0');
			const same = (a, b) =>
				a.getFullYear() === b.getFullYear() &&
				a.getMonth() === b.getMonth() &&
				a.getDate() === b.getDate();
			const today = new Date();
			const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
			const stamp = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
			if (same(d, today)) return stamp;
			if (same(d, tomorrow)) return `tomorrow ${stamp}`;
			return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${stamp}`;
		}

		const outEl = document.getElementById('ca-out');
		function read(side, key) {
			const el = root.querySelector(`[data-${side}="${key}"]`);
			return el ? el.value : '';
		}

		// Last computed plan; consumed by the countdown tick so we can refresh
		// the "launch in / too late" banner once per second without redoing
		// the trig on every frame.
		let plan = null;

		function escapeHtml(s) {
			return String(s).replace(/[&<>"']/g, (c) => ({
				'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
			}[c]));
		}

		// Place events on a normalized 0..1 axis. Two stages:
		//   1. Merge events that share the same second — counter and the
		//      attacker's return-to-home moment, for instance, are exactly
		//      simultaneous by construction, so they should share one dot
		//      and one stacked label cluster.
		//   2. Labels that would visually collide (within COLLIDE of the
		//      previous neighbour) flip to a staggered second row; we
		//      ping-pong the row so 3+ tight clusters don't all stack.
		function buildTimeline(events) {
			const merged = [];
			for (const e of events) {
				const last = merged[merged.length - 1];
				if (last && Math.abs(last.t.getTime() - e.t.getTime()) < 1000) {
					last.labels.push(e.label);
					// Promote the visual `kind` if a more prominent event
					// folds in (counter > others).
					if (e.kind === 'counter' || e.kind === 'hit-us') last.kind = e.kind;
				} else {
					merged.push({ t: e.t, kind: e.kind, labels: [e.label] });
				}
			}

			const times = merged.map((e) => e.t.getTime());
			const min = Math.min(...times), max = Math.max(...times);
			const span = Math.max(max - min, 1);
			const PAD = 0.06;
			const COLLIDE = 0.13;

			const positioned = merged.map((e) => ({
				...e,
				p: PAD + ((e.t.getTime() - min) / span) * (1 - 2 * PAD),
				row: 0,
			}));
			// Multi-row stagger: pick the lowest row not used by any recent
			// neighbour within COLLIDE. Allows up to 3 rows for tight 3+
			// clusters (counter / now / arrival in fast scenarios).
			for (let i = 0; i < positioned.length; i++) {
				const used = new Set();
				for (let j = i - 1; j >= 0 && positioned[i].p - positioned[j].p < COLLIDE; j--) {
					used.add(positioned[j].row);
				}
				let row = 0;
				while (used.has(row)) row++;
				positioned[i].row = Math.min(row, 2);
			}

			const marks = positioned.map((e) => {
				const labelHtml = e.labels.map((l) => `<span>${escapeHtml(l)}</span>`).join('');
				return `
					<div class="ca__tl-mark" data-kind="${e.kind}" data-row="${e.row}" style="--p:${e.p}">
						<span class="ca__tl-time">${escapeHtml(fmtTime(e.t))}</span>
						<span class="ca__tl-dot"></span>
						<span class="ca__tl-label">${labelHtml}</span>
					</div>`;
			}).join('');
			return `
				<div class="ca__timeline">
					${marks}
				</div>`;
		}

		function statusFor(launchAt) {
			// No counter target → neutral banner.
			if (!launchAt) {
				return { cls: '', label: 'Waiting', value: '—', sub: 'Add interceptor coords to plan a counter.' };
			}
			const ms = launchAt.getTime() - Date.now();
			if (ms <= -1000) {
				return { cls: 'ca__status--bad', label: 'Too late', value: 'MISSED', sub: `Should have launched ${fmtDuration(-ms / 1000)} ago.` };
			}
			if (ms <= 10_000) {
				return { cls: 'ca__status--bad', label: 'Launch now', value: 'NOW', sub: 'Send the counter immediately.' };
			}
			if (ms <= 10 * 60 * 1000) {
				return { cls: 'ca__status--warn', label: 'Launch in', value: fmtDuration(ms / 1000), sub: `at ${fmtTime(launchAt)}` };
			}
			return { cls: 'ca__status--ok', label: 'Launch in', value: fmtDuration(ms / 1000), sub: `at ${fmtTime(launchAt)}` };
		}

		// Re-render just the banner — cheap; runs once per second.
		function renderStatus(launchAt) {
			const s = statusFor(launchAt);
			const node = outEl.querySelector('.ca__status');
			if (!node) return;
			node.className = `ca__status ${s.cls}`.trim();
			node.querySelector('.ca__status-label').textContent = s.label;
			node.querySelector('.ca__countdown').textContent = s.value;
			node.querySelector('.ca__countdown-sub').textContent = s.sub;
		}

		function recompute() {
			const target = parseCoords(document.getElementById('ca-target').value);
			const att = parseCoords(read('att', 'coords'));
			const inter = parseCoords(read('int', 'coords'));
			const arrival = arrivalEl.value ? new Date(arrivalEl.value) : null;
			const serverSpeed = parseFloat(document.getElementById('ca-server-speed').value) || 1;
			const mapSize = parseInt(document.getElementById('ca-map').value, 10) || 400;

			const aSpeed = parseFloat(read('att', 'speed')) || 0;
			const aTs = parseInt(read('att', 'ts'), 10) || 0;
			const aBoots = parseFloat(read('att', 'boots')) || 1;
			const aArt = parseFloat(read('att', 'art')) || 1;

			const iSpeed = parseFloat(read('int', 'speed')) || 0;
			const iTs = parseInt(read('int', 'ts'), 10) || 0;
			const iBoots = parseFloat(read('int', 'boots')) || 1;
			const iArt = parseFloat(read('int', 'art')) || 1;

			const errs = [];
			if (!target) errs.push('target coords');
			if (!att) errs.push('attacker coords');
			if (!arrival || isNaN(arrival)) errs.push('arrival time');
			if (errs.length) {
				outEl.className = 'ca__out';
				outEl.innerHTML = `<div class="ca__hint">Fill ${errs.join(', ')} to calculate.</div>`;
				plan = null;
				return;
			}

			// 1) Distance + travel times for the incoming attack.
			const distAtt = torusDistance(target, att, mapSize);
			const tAtt = travelSeconds(distAtt, aSpeed, serverSpeed, aArt, aBoots, aTs);
			const depart = new Date(arrival.getTime() - tAtt * 1000);
			const returns = new Date(arrival.getTime() + tAtt * 1000);

			// 2) Counter — must land on the attacker's village the moment
			//    their army gets back home.
			let distInt = 0, tInt = 0, counterDepart = null;
			if (inter && iSpeed > 0) {
				distInt = torusDistance(att, inter, mapSize);
				tInt = travelSeconds(distInt, iSpeed, serverSpeed, iArt, iBoots, iTs);
				counterDepart = new Date(returns.getTime() - tInt * 1000);
			}

			plan = { counterDepart };

			// Timeline events. Arrival is user input — the interesting
			// calculated moment is `returns`, when the attacker's army gets
			// back home using its own troop speed. Counter must land there.
			const events = [];
			if (counterDepart) events.push({ t: counterDepart, kind: 'counter', label: 'Counter' });
			events.push({ t: arrival, kind: 'hit-us',  label: 'Attacker hits us' });
			events.push({ t: returns, kind: 'return',  label: 'Attacker returns' });
			events.sort((a, b) => a.t - b.t);

			const counterRow = counterDepart
				? `<div class="ca__out-row ca__out-row--hl">
						<span class="ca__out-key">Counter launch</span>
						<span class="ca__out-val">${fmtTime(counterDepart)}</span>
						<span class="ca__out-sub">travel ${fmtDuration(tInt)} · ${distInt.toFixed(1)} f</span>
					</div>`
				: '';

			outEl.className = 'ca__out ca__out--rich';
			outEl.innerHTML = `
				<div class="ca__status">
					<span class="ca__status-label"></span>
					<span class="ca__countdown"></span>
					<span class="ca__countdown-sub"></span>
					${counterDepart ? `<button type="button" class="ca__copy" data-copy="${escapeHtml(fmtTime(counterDepart))}" title="Copy launch time">Copy</button>` : ''}
				</div>
				${buildTimeline(events)}
				<div class="ca__out-rows">
					<div class="ca__out-row">
						<span class="ca__out-key">Att. distance</span>
						<span class="ca__out-val">${distAtt.toFixed(1)} fields</span>
						<span class="ca__out-sub">one-way ${fmtDuration(tAtt)}</span>
					</div>
					<div class="ca__out-row">
						<span class="ca__out-key">Att. departed</span>
						<span class="ca__out-val">${fmtTime(depart)}</span>
					</div>
					<div class="ca__out-row">
						<span class="ca__out-key">Returns at</span>
						<span class="ca__out-val">${fmtTime(returns)}</span>
					</div>
					${counterRow}
				</div>`;

			renderStatus(counterDepart);
		}

		// Wire up live recompute on any change/input within the panel.
		root.addEventListener('input', () => { recompute(); scheduleSave(); });
		root.addEventListener('change', () => { recompute(); scheduleSave(); });
		// Click delegation for the copy button (re-rendered on every recompute).
		root.addEventListener('click', (ev) => {
			const btn = ev.target.closest('.ca__copy');
			if (!btn) return;
			const text = btn.getAttribute('data-copy') || '';
			navigator.clipboard.writeText(text).then(() => {
				btn.classList.add('is-copied');
				btn.textContent = 'Copied';
				setTimeout(() => { btn.classList.remove('is-copied'); btn.textContent = 'Copy'; }, 1200);
			}).catch(() => {});
		});
		// 1-Hz countdown refresh — cheap, only touches the banner. Tracked
		// so we can drop it on page unload (cleanliness, not necessity).
		const tickId = setInterval(() => { if (plan) renderStatus(plan.counterDepart); }, 1000);
		window.addEventListener('beforeunload', () => clearInterval(tickId), { once: true });
		recompute();
		// Note: chrome.storage.local.get above will call recompute() again
		// once the persisted snapshot loads. The synchronous call here keeps
		// the "fill X to calculate" hint visible during that brief window.
	})();
})();
