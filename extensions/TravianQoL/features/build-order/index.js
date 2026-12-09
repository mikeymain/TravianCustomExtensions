// Build order.
// On the resources view (dorf1), marks the resource field with the best
// payback as the next upgrade: only that one field glows. While the account
// has one village, the starting guide (guide-4p.js) drives the glow instead:
// the field or village on the resources view, the building in the village centre. The step list and
// the per-village production bonus live in the QoL settings "Build order"
// tab; this script saves each village's field levels there and re-ranks when
// the bonus changes.
// Ranking: features/build-order/core.js.
//
// Compliance note: read-only DOM change plus extension storage. No clicks,
// no network calls.
(function () {
	if (window.TravianQoL.features.some((feature) => feature.id === 'build-order')) return;
	const PLAN_DEPTH = 20; // steps planned so queued fields can be skipped
	// Per-host { villageId: [wood, clay, iron, crop] bonus % }.
	const BONUS_PREFIX = 'travianQoL.buildOrder.';
	// Per-host { villageId: { name, fields: [{slot, gid, level}], updatedAt } }.
	const FIELDS_PREFIX = 'travianQoL.buildFields.';
	// Per-host { villageId: true } for villages simulated to level 20.
	const MAX20_PREFIX = 'travianQoL.buildMax20.';
	// Per-host { villageId: [starting guide step ids ticked by hand] }.
	const GUIDE_PREFIX = 'travianQoL.buildGuide.';
	const LAYOUT_KEY = 'travianQoL.buildGuideLayout';
	// Per-host { villageId: setup } and per-host Plus flag, written by the settings tab.
	const SETUP_PREFIX = 'travianQoL.buildOasis.';
	const GOLD_PREFIX = 'travianQoL.buildGold.';
	const VILLAGE_ENTRY = ':is(.villageList, #sidebarBoxVillageList, #sidebarBoxVillagelist) .listEntry:not(.group)';
	const SLOT_SELECTOR = '#villageContent .buildingSlot:not(.top)';
	const SLOT_HINT_ID = 'tqol-bo-slot-hint';
	const TRAINING_COUNT = 'tqol-guide-training-count';
	// Match the built-in Loot Calculator defaults by unit ID.
	const FARM_UNITS = [5, 11, 24, 56, 64, 71];
	const STYLE_ID = 'tqol-bo-style';
	const ORDER_ATTR = 'tqolBo';
	const CSS = `
#resourceFieldContainer a:not(.resourceField)[data-tqol-bo="1"] {
	border-radius: 50%;
}
#resourceFieldContainer a.resourceField[data-tqol-bo="1"] .labelLayer,
#resourceFieldContainer a:not(.resourceField)[data-tqol-bo="1"] {
	box-shadow: 0 0 0 2px #ffd75e, 0 0 12px 5px rgba(255, 200, 40, .9);
}
#resourceFieldContainer svg.villageCenter:has(> path[data-tqol-bo="1"]) {
	overflow: visible;
}
#resourceFieldContainer svg.villageCenter > path[data-tqol-bo="1"] {
	stroke: #ffd75e;
	stroke-width: 2px;
	stroke-linejoin: round;
	vector-effect: non-scaling-stroke;
}
#resourceFieldContainer svg.villageCenter > path[data-tqol-bo="1"] {
	filter: drop-shadow(0 0 4px #ffd75e) drop-shadow(0 0 8px rgba(255, 200, 40, .85));
}
#villageContent .buildingSlot[data-tqol-bo="1"] {
	filter: drop-shadow(0 0 2px #412700) drop-shadow(0 0 4px #ffe176) drop-shadow(0 0 9px #ffb400);
}
#villageContent .buildingSlot[data-gid="0"][data-tqol-bo="1"] .buildingShape,
#villageContent .buildingSlot[data-gid="0"][data-tqol-bo="1"] .buildingShape path {
	visibility: visible;
	opacity: 1;
}
#villageContent .buildingSlot[data-gid="0"][data-tqol-bo="1"] .buildingShape path {
	fill: rgba(255, 215, 94, .5);
	stroke: #ffe176;
	stroke-width: 4;
}
[id^="contract_building"][data-tqol-bo="1"] {
	position: relative;
	box-shadow: 0 0 6px 1px rgba(255, 180, 0, .6);
}
/* Drawn above the card's children: an inset shadow on the card itself is hidden
   behind the cost box background, so the frame stopped halfway down.
   The overlay sits just outside the card so it does not cover the title text. */
[id^="contract_building"][data-tqol-bo="1"]::after {
	content: '';
	position: absolute;
	inset: -2px;
	pointer-events: none;
	box-shadow: inset 0 0 0 2px #ffe176;
}
#tqol-bo-slot-hint {
	margin-block: 10px;
	padding: 4px 8px;
	width: fit-content;
	background: #ffe8a2;
	color: #412700;
	font-weight: bold;
}
`;

	let observer = null;
	let storageListener = null;
	let bonuses = [0, 0, 0, 0];
	let forceMax = false; // per-village "Simulate to level 20" toggle
	let lastSnapshot = '';
	// Starting guide: ticks by hand and the part of the village snapshot the
	// other view saved (field levels for the village centre, building levels
	// for the resources view).
	let guideManual = new Set();
	let farmProgress = {};
	let storedFields = null;
	let storedSlots = null;
	let storedLayout = {};
	let storedBuildings = null;
	let setupRaw = null;
	let goldFlag;
	let referenceLayout = {};
	let guideReady = false;
	let cpRequest = null;
	let cpReading = null;

	const isResourcesPage = () => /^\/(dorf1\.php|resources)$/.test(location.pathname);
	const isVillagePage = () => /^\/(dorf2\.php|village)$/.test(location.pathname);
	const isSlotPage = () => /^\/(build\.php|building|slot)$/.test(location.pathname);
	const isOwnTroopsPage = () => location.pathname === '/village/statistics/troops/own';
	// Buildings the planner uses: boosts 5-9, main building 15, Hero's Mansion 37.
	const TRACKED_GIDS = [5, 6, 7, 8, 9, 15, 37];
	const bonusKey = () => BONUS_PREFIX + location.host;
	const fieldsKey = () => FIELDS_PREFIX + location.host;

	function activeVillage() {
		return document.querySelector(VILLAGE_ENTRY + '.active');
	}
	function villageId() {
		return activeVillage()?.dataset?.did || 'default';
	}
	/** Villages in the sidebar list (0 if it is not shown). */
	function villageCount() {
		const ids = new Set();
		for (const el of document.querySelectorAll(VILLAGE_ENTRY + '[data-did]')) ids.add(el.dataset.did);
		return ids.size;
	}
	// The starting guide drives the highlights until the second village is settled.
	const guideOn = () => !!window.TravianQoLGuide4P && villageCount() === 1;
	function villageName() {
		const el = activeVillage();
		const name = el?.querySelector('.name')?.textContent || el?.textContent || '';
		return name.replace(/[‪-‮‎‏⁦-⁩]/g, '').replace(/\s+/g, ' ').trim() || 'Village';
	}

	// Coordinate text from a .coordinateX/.coordinateY span: "(‭−‭6‬‬" -> -6.
	function coordOf(el) {
		const text = (el?.textContent || '').replace(/[()\s؜‎‏‪-‮⁦-⁩]/g, '').replace(/[−‒–]/g, '-');
		return /^-?\d+$/.test(text) ? Number(text) : NaN;
	}

	/** { x, y } of the active village from the sidebar, or {} if not shown. */
	function villageCoords() {
		const el = activeVillage();
		const x = coordOf(el?.querySelector('.coordinateX'));
		const y = coordOf(el?.querySelector('.coordinateY'));
		return Number.isSafeInteger(x) && Number.isSafeInteger(y) ? { x, y } : {};
	}

	/** Resource fields with their effective level (queued upgrades counted). */
	function readFields() {
		const out = [];
		for (const a of document.querySelectorAll('#resourceFieldContainer a.resourceField')) {
			const cls = a.className;
			const slot = Number(cls.match(/\bbuildingSlot(\d+)\b/)?.[1]);
			const gid = Number(cls.match(/\bgid(\d)\b/)?.[1]);
			const level = Number(cls.match(/\blevel(\d+)\b/)?.[1]);
			if (!slot || !gid || !Number.isFinite(level)) continue;
			out.push({ el: a, slot, gid, level: level + (a.classList.contains('underConstruction') ? 1 : 0) });
		}
		return rankClockwise(out);
	}

	const CLUSTER_LINK = 0.28; // complete-linkage distance, as a share of the field container width
	const centre = (rect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
	// Clockwise from 12 o'clock, 0..2π.
	const angleOf = (p, o) => (Math.atan2(p.x - o.x, o.y - p.y) + 2 * Math.PI) % (2 * Math.PI);
	const mean = (pts) => ({ x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length });

	/** Groups nearby fields (complete linkage) into clusters. */
	function clusterFields(items, limit) {
		let groups = items.map((item) => [item]);
		for (;;) {
			let best = null;
			for (let i = 0; i < groups.length; i++) {
				for (let j = i + 1; j < groups.length; j++) {
					const far = Math.max(...groups[i].flatMap((a) => groups[j].map((b) => Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y))));
					if (far <= limit && (!best || far < best.far)) best = { i, j, far };
				}
			}
			if (!best) return groups;
			groups = groups.filter((_, k) => k !== best.i && k !== best.j).concat([groups[best.i].concat(groups[best.j])]);
		}
	}

	/** Adds `rank`: clusters clockwise around the village, fields clockwise inside each cluster. */
	function rankClockwise(fields) {
		const box = document.getElementById('resourceFieldContainer')?.getBoundingClientRect();
		if (!box?.width || fields.length < 2) return fields;
		const items = fields.map((field) => ({ field, p: centre(field.el.getBoundingClientRect()) }));
		const middle = centre(box);
		let rank = 0;
		const clusters = clusterFields(items, box.width * CLUSTER_LINK)
			.map((group) => ({ group, c: mean(group.map((item) => item.p)) }))
			.sort((a, b) => angleOf(a.c, middle) - angleOf(b.c, middle));
		for (const { group, c } of clusters) {
			group.sort((a, b) => angleOf(a.p, c) - angleOf(b.p, c));
			for (const item of group) item.field.rank = rank++;
		}
		return fields;
	}

	function injectStyle() {
		if (document.getElementById(STYLE_ID)) return;
		const style = document.createElement('style');
		style.id = STYLE_ID;
		style.textContent = CSS;
		document.head.appendChild(style);
	}

	// Village snapshot for the settings tab, merged so the resources view
	// (fields) and the village centre (buildings) each keep the other's part.
	// Written only when it changes.
	function readPopulation() {
		const side = document.querySelector('#sidebarBoxActiveVillage') || document.querySelector('#sidebarAfterContent');
		const match = side?.textContent.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').match(/Population\s*:\s*([0-9]+(?:[,.][0-9]{3})*)/i);
		return match ? Number(match[1].replace(/[,.]/g, '')) : null;
	}

	async function readGuideCp(refresh) {
		if (!window.fetch || !activeVillage()?.dataset.did) return;
		const id = villageId();
		const request = new AbortController();
		cpRequest = request;
		try {
			const response = await fetch('/village/statistics/culturepoints', { signal: request.signal });
			if (!response.ok) return;
			const page = new DOMParser().parseFromString(await response.text(), 'text/html');
			const rows = [...page.querySelectorAll('#culture_points tr')];
			const row = rows.find(r => {
				const link = r.querySelector('td.vil a[href]');
				return link && new URL(link.getAttribute('href'), location.href).searchParams.get('newdid') === id;
			});
			const value = row?.querySelector('td.cps')?.textContent.replace(/[\s.,'’\u202a-\u202e\u2066-\u2069]/g, '');
			if (!/^\d+$/.test(value || '') || request.signal.aborted || villageId() !== id) return;
			cpReading = { id, value: Number(value) };
			refresh();
		} catch { /* Keep the last observed rate if the overview is unavailable. */ }
	}

	function saveSnapshot(part) {
		const id = villageId();
		const count = villageCount();
		const population = readPopulation();
		const entry = { ...(population != null ? { population } : {}), ...(cpReading?.id === id ? { cpPerDay: cpReading.value } : {}), name: villageName(), ...villageCoords(), ...(count ? { count } : {}), ...part };
		const sig = id + JSON.stringify(entry);
		if (sig === lastSnapshot) return;
		lastSnapshot = sig;
		const key = fieldsKey();
		chrome.storage.local.get(key, (res) => {
			const all = res[key] || {};
			const stamp = part.fields ? { updatedAt: Date.now() } : { buildingsAt: Date.now() };
			chrome.storage.local.set({ [key]: { ...all, [id]: { ...(all[id] || {}), ...entry, ...stamp } } });
		});
	}

	/** Levels of the tracked buildings, queued upgrades counted; 0 if absent. */
	function readBuildings() {
		const out = Object.fromEntries(TRACKED_GIDS.map((g) => [g, 0]));
		for (const slot of document.querySelectorAll('#villageContent .buildingSlot[data-gid]')) {
			const gid = Number(slot.dataset.gid);
			if (!(gid in out)) continue;
			const a = slot.querySelector('a[data-level]');
			const level = Number(a?.dataset.level) + (a?.classList.contains('underConstruction') ? 1 : 0);
			if (Number.isFinite(level)) out[gid] = Math.max(out[gid], level);
		}
		return out;
	}

	// Buildings the starting guide checks: main building, warehouse, granary, smithy, rally
	// point, marketplace, embassy, barracks, stable, workshop, academy, cranny,
	// town hall, residence and the tribe walls.
	const GUIDE_GIDS = new Set([10, 11, 13, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 31, 32, 33, 42, 43]);

	/** Levels of every guide building by gid (one entry per slot), queued upgrades counted. */
	function readSlots(buildings) {
		const out = {};
		for (const { gid, level } of buildings) {
			if (GUIDE_GIDS.has(gid)) (out[gid] ||= []).push(level);
		}
		return out;
	}

	function scanVillage() {
		const buildings = readBuildingEls();
		const slots = readSlots(buildings);
		if (buildings.length) {
			const layout = Object.fromEntries(buildings.filter((b) => b.slot).map(({ slot, gid, level, building }) => [slot, { gid, level, building }]));
			saveSnapshot({ buildings: readBuildings(), slots, layout });
		}
		renderVillage(buildings, slots);
	}

	/** Village slots with their effective level, including any upgrade in progress. */
	function readBuildingEls() {
		const out = [];
		for (const el of document.querySelectorAll(SLOT_SELECTOR)) {
			const gid = Number(el.dataset.gid ?? el.className.match(/\bg(\d+)\b/)?.[1]);
			const slot = Number(el.dataset.aid ?? el.className.match(/\ba(\d+)\b/)?.[1]) || 0;
			const a = el.querySelector('a[data-level]');
			const building = !!el.querySelector('.underConstruction') || el.classList.contains('underConstruction');
			const level = gid === 0 ? 0 : Number(a?.dataset.level) + Number(building);
			if (Number.isInteger(gid) && Number.isFinite(level)) out.push({ gid, slot, level, building, el });
		}
		return out;
	}

	/** { step, item } for the next starting guide step the game can show, or null. */
	function guideTarget(fields, slots) {
		const guide = window.TravianQoLGuide4P;
		const step = guide.nextStep(fields, slots, guideManual, farmProgress);
		const visit = guide.visitBuilding(step, farmProgress);
		const item = visit ? { k: 'visit', g: visit } : step && guide.firstUnmet(step, fields, slots);
		return item ? { step, item } : null;
	}

	function pickBuildingSlot(item, buildings) {
		const gids = [].concat(item.g);
		const matching = buildings.filter((b) => gids.includes(b.gid));
		const guide = window.TravianQoLGuide4P;
		const tiered = { ...item, to: guide.tierLevel(item, matching.map((b) => b.level)) };
		// Prefer an idle building; otherwise show the one already upgrading, as fields do.
		const existing = guide.pickBuilding(tiered, matching.filter((b) => !b.building))
			|| guide.pickBuilding(tiered, matching);
		if (existing || matching.length >= item.n) return existing;
		const empty = buildings.filter((b) => b.gid === 0 && !b.building);
		const fixed = gids.length > 1 ? 40 : { 15: 26, 16: 39 }[item.g];
		if (fixed) return empty.find((b) => b.slot === fixed);
		const ordinary = empty.filter((b) => b.slot >= 19 && b.slot <= 38 && b.slot !== 26);
		return ordinary.find((b) => gids.includes(referenceLayout[b.slot]))
			|| ordinary.find((b) => !referenceLayout[b.slot])
			|| ordinary[0];
	}

	function markTargets(...targets) {
		for (const marked of document.querySelectorAll('[data-tqol-bo]')) {
			if (!targets.includes(marked)) delete marked.dataset[ORDER_ATTR];
		}
		for (const el of targets) {
			if (!el) continue;
			injectStyle();
			if (el.dataset[ORDER_ATTR] !== '1') el.dataset[ORDER_ATTR] = '1';
		}
	}

	function renderVillage(buildings, slots) {
		if (!guideOn()) return markTargets(plannedBuildingEl(buildings));
		const target = guideOn() && storedFields ? guideTarget(storedFields, slots) : null;
		if (target?.item.k === 'visit') {
			return markTargets(buildings.find((b) => b.gid === target.item.g)?.el);
		}
		const next = target?.item.k === 'b' && pickBuildingSlot(target.item, buildings);
		const wallTop = next?.slot === 40 && document.querySelector('#villageContent .buildingSlot.a40.top');
		markTargets(next?.el, wallTop);
	}

	const unitId = (icon) => Number(icon?.getAttribute('class')?.match(/\bu(\d+)\b/)?.[1]) || 0;
	const farmTrainer = (unit) => unit % 10 === 1 ? 19 : 20;

	function recordFarmProgress(unit, trained) {
		const trainer = farmTrainer(unit);
		const changes = {};
		if (!farmProgress.farmResearch) changes.farmResearch = true;
		if (farmProgress.farmTrainer !== trainer) changes.farmTrainer = trainer;
		if (trained && !farmProgress.farmTraining) changes.farmTraining = true;
		if (!Object.keys(changes).length) return;
		Object.assign(farmProgress, changes);
		saveSnapshot(farmProgress);
	}

	function readAcademyResearch() {
		const academy = document.querySelector('#build.gid22');
		// The current and future lists together include the units still locked.
		if (!academy?.querySelector('.build_details.researches') || !academy.querySelector('#researchFuture.researches')) return;
		const locked = [...academy.querySelectorAll('.research .title img.unit')].map(unitId);
		const tribe = Math.ceil(locked.find(Boolean) / 10);
		const farm = FARM_UNITS.find((unit) => Math.ceil(unit / 10) === tribe);
		if (!farm || locked.includes(farm)) return;
		if (academy.querySelector('table:is(.under_progress, .underProgress) .u' + farm)) return;
		recordFarmProgress(farm, false);
	}

	function readOwnTroops() {
		if (!guideOn()) return;
		const table = document.querySelector('#content table#troops');
		const row = [...table?.tBodies[0]?.rows || []].find((r) => {
			const link = r.querySelector('.villageName a[href]');
			return link && new URL(link.href).searchParams.get('newdid') === villageId();
		});
		if (!row) return;
		const columns = [...table.tHead?.rows[0]?.cells || []];
		const index = columns.findIndex((cell) => FARM_UNITS.includes(unitId(cell.querySelector('img.unit'))));
		const total = row.cells[index]?.textContent.replace(/[\s.,'’\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
		const count = window.TravianQoLGuide4P.STEPS.find((s) => s.training === 'farm').count;
		if (/^\d+$/.test(total || '') && Number(total) >= count) recordFarmProgress(unitId(columns[index].querySelector('img.unit')), true);
	}

	function renderTraining() {
		const build = document.querySelector('#build:is(.gid19, .gid20, .gid25, .gid26, .gid35)');
		const labels = new Set(document.querySelectorAll('.' + TRAINING_COUNT));
		if (build && guideOn()) {
			const targets = window.TravianQoLGuide4P.STEPS.filter(s => s.training && !guideManual.has(s.id));
			const durations = new Set([...build.querySelectorAll('.duration, .clock')].map(el =>
				el.closest('.duration') || el.parentElement));
			for (const duration of durations) {
				if (!/\d+:\d{2}(?::\d{2})?/.test(duration.textContent)) continue;
				const card = trainingCard(duration, build);
				if (!card) continue;
				const { unit, present } = card;
				const kind = FARM_UNITS.includes(unit) ? 'farm' : unit % 10 === 0 ? 'settler' : null;
				if (kind === 'farm' && build.matches('.gid19, .gid20')) {
					const count = window.TravianQoLGuide4P.STEPS.find((s) => s.training === 'farm').count;
					recordFarmProgress(unit, present >= count);
				}
				const target = targets.find(s => s.training === kind);
				if (!target) continue;
				let queued = 0;
				for (const desc of build.querySelectorAll('table.under_progress tbody .desc')) {
					if (!desc.querySelector('.u' + unit)) continue;
					const count = desc.textContent.replace(BIDI, '').trim().match(/^\d+(?:[,.\s’']\d{3})*/)?.[0];
					queued += Number(count?.replace(/\D/g, '')) || 0;
				}
				const remaining = kind === 'farm' && farmProgress.farmTraining ? 0 : Math.max(0, target.count - present - queued);
				// Keep the label out of the timer box: Travian lays the clock out at a fixed width,
				// so text appended there draws over the countdown.
				const anchor = duration.closest('.action.troop').querySelector('.furtherInfo') || duration;
				const label = anchor.parentElement.querySelector('.' + TRAINING_COUNT) || document.createElement('span');
				if (label.previousElementSibling !== anchor) {
					label.className = TRAINING_COUNT;
					anchor.after(label);
				}
				label.title = 'Starting guide · ' + target.label;
				const text = ' · ' + remaining + ' left';
				if (label.textContent !== text) label.textContent = text;
				labels.delete(label);
			}
		}
		labels.forEach(label => label.remove());
	}

	function trainingCard(duration, build) {
		const card = duration.closest('.action.troop');
		if (!card || !build.contains(card)) return null;
		// Form input names may use the troop's position within its tribe.
		const unit = unitId(card.querySelector('.title .unit') || card.querySelector('.unit'));
		const info = card.querySelector('.furtherInfo');
		const digits = info
			? info.textContent.replace(BIDI, '').match(/\d+(?:[,.\s’']\d{3})*/)?.[0]
			: card.textContent.replace(BIDI, '').match(/\bpresent\s*(\d+(?:[,.\s’']\d{3})*)\s*\)/i)?.[1];
		return unit && digits != null ? { unit, present: Number(digits.replace(/\D/g, '')) } : null;
	}

	function renderSlot() {
		if (guideOn()) readAcademyResearch();
		renderTraining();
		const oldHint = document.getElementById(SLOT_HINT_ID);
		const slot = Number(new URLSearchParams(location.search).get('id'));
		const target = guideOn() && storedFields && storedSlots ? guideTarget(storedFields, storedSlots) : null;
		if (target?.item.k === 'visit') {
			const building = document.querySelector('#build.gid' + target.item.g);
			markTargets();
			if (building) showSlotHint(oldHint, building, target.step);
			else oldHint?.remove();
			return;
		}
		const buildings = Object.entries(storedLayout).map(([slot, b]) => ({ ...b, slot: Number(slot) }));
		const next = target?.item.k === 'b' && pickBuildingSlot(target.item, buildings);
		if (!next || next.slot !== slot) {
			oldHint?.remove();
			markTargets();
			return;
		}
		const card = [].concat(target.item.g).map((gid) => document.getElementById('contract_building' + gid)).find(Boolean);
		const firstCard = document.querySelector('[id^="contract_building"]');
		markTargets(card);
		if (!firstCard) {
			oldHint?.remove();
			return;
		}
		showSlotHint(oldHint, firstCard, target.step);
	}

	function showSlotHint(oldHint, anchor, step) {
		const hint = oldHint || document.createElement('p');
		const label = 'Starting guide · ' + step.label;
		if (!oldHint) hint.id = SLOT_HINT_ID;
		if (hint.textContent !== label) hint.textContent = label;
		if (hint.nextElementSibling !== anchor) anchor.before(hint);
		injectStyle();
	}

	function render() {
		if (!isResourcesPage()) return;
		const fields = readFields();
		if (!fields.length) return;
		// Wait for the guide ticks before showing a glow.
		if (!guideReady) return;
		// `building`: an upgrade to `level` is in the queue (shown in the settings tab).
		saveSnapshot({ fields: fields.map(({ el, slot, gid, level }) => ({ slot, gid, level, ...(el.classList.contains('underConstruction') ? { building: true } : {}) })) });
		const useGuide = guideOn();
		const target = useGuide ? guideTarget(fields, storedSlots) : null;
		// Plan deep enough to skip fields that already have an upgrade queued:
		// the glow goes to the first step on a field that is not being built.
		const building = new Set(fields.filter((f) => f.el.classList.contains('underConstruction')).map((f) => f.slot));
		let next = null;
		let village = null;
		const villageCentre = () => document.querySelector('#resourceFieldContainer svg.villageCenter > path')
			|| document.querySelector('#resourceFieldContainer a:is(.village, .villageCenter, [href="/village"], [href^="/dorf2.php"])');
		if (useGuide) {
			// Show the guide's next field even while the previous step is building.
			const candidates = target?.item.n === 'all' ? fields.filter((f) => !building.has(f.slot)) : fields;
			next = target?.item.k === 'f' ? window.TravianQoLGuide4P.pickField(target.step, target.item, candidates) : null;
			if (target?.item.k === 'b' || target?.item.k === 'visit') village = villageCentre();
		} else {
			const step = nextPlanned(fields, building);
			// A building or Hero's Mansion step is built in the village centre.
			if (step?.kind === 'field') next = step;
			else if (step) village = villageCentre();
		}
		markTargets(fields.find((f) => f.slot === next?.slot)?.el || village);
	}

	/**
	 * First planned step that still needs starting: fields with an upgrade
	 * queued are skipped. Plans buildings and oases once the village centre
	 * has been seen; until then, fields only.
	 */
	function nextPlanned(fields, queued) {
		const planner = window.TravianQoLBuildOrder;
		const setup = planner.normalizeSetup(setupRaw, goldFlag);
		const steps = storedBuildings
			? planner.plan(fields, planner.ownBonus(setup), PLAN_DEPTH, planner.planExtra(storedBuildings, setup), forceMax)
			: planner.plan(fields, bonuses, PLAN_DEPTH, undefined, forceMax);
		return steps.find((s) => s.kind !== 'field' || !queued.has(s.slot)) || null;
	}

	/** Village-centre slot for the next planned building step, or null. */
	function plannedBuildingEl(buildings) {
		if (!storedFields) return null;
		const queued = new Set(storedFields.filter((f) => f.building).map((f) => f.slot));
		const step = nextPlanned(storedFields, queued);
		if (!step || step.kind === 'field') return null;
		const gid = step.kind === 'oasis' ? window.TravianQoLBuildOrder.MANSION.gid : step.gid;
		return pickBuildingSlot({ k: 'b', g: gid, n: 1, to: step.to }, buildings)?.el || null;
	}

	function observeBuildChanges(container, update) {
		const trackTroopCounts = isSlotPage() || isOwnTroopsPage();
		observer = new MutationObserver((changes) => {
			// Timer text changes do not affect the target or the available build slots.
			if (changes.some((change) => change.type === 'attributes' ||
				(trackTroopCounts && (change.target.nodeType === Node.ELEMENT_NODE ? change.target : change.target.parentElement)
					?.closest('#build .furtherInfo, #content table#troops td')) ||
				[...change.addedNodes, ...change.removedNodes].some((node) => node.nodeType === Node.ELEMENT_NODE))) {
				update();
			}
		});
		observer.observe(container, { childList: true, subtree: true, characterData: trackTroopCounts, attributes: true, attributeFilter: ['class', 'data-did', 'data-level', 'id'] });
	}

	function applyBonuses(all) {
		const saved = all?.[villageId()];
		bonuses = Array.isArray(saved) && saved.length === 4 ? saved.map((v) => Number(v) || 0) : [0, 0, 0, 0];
	}

	/** Loads the guide state and village snapshot. */
	function guideKeys() {
		return [GUIDE_PREFIX + location.host, fieldsKey(), LAYOUT_KEY, SETUP_PREFIX + location.host, GOLD_PREFIX + location.host];
	}

	function applyGuideSnapshot(snap) {
		storedFields = snap?.fields || null;
		storedSlots = snap?.slots || null;
		storedBuildings = snap?.buildings || null;
		storedLayout = snap?.layout || {};
		farmProgress = { ...(snap?.farmResearch && { farmResearch: true }), ...(snap?.farmTraining && { farmTraining: true }),
			...(snap?.farmTrainer && { farmTrainer: snap.farmTrainer }) };
	}

	function loadGuideState(done, preloaded) {
		const guideKey = GUIDE_PREFIX + location.host;
		const snapKey = fieldsKey();
		const apply = (res) => {
			guideManual = new Set(res?.[guideKey]?.[villageId()] || []);
			applyGuideSnapshot(res?.[snapKey]?.[villageId()]);
			referenceLayout = res?.[LAYOUT_KEY] || {};
			setupRaw = res?.[SETUP_PREFIX + location.host]?.[villageId()] || null;
			goldFlag = res?.[GOLD_PREFIX + location.host];
			guideReady = true;
			done();
		};
		if (preloaded) apply(preloaded);
		else chrome.storage.local.get(guideKeys(), apply);
	}

	// Guide ticks edited in the settings tab, or the other view saved its part.
	function watchGuideState(onChange) {
		const guideKey = GUIDE_PREFIX + location.host;
		const snapKey = fieldsKey();
		return (changes, area) => {
			if (area !== 'local' || !(changes[guideKey] || changes[snapKey] || changes[LAYOUT_KEY] || changes[SETUP_PREFIX + location.host] || changes[GOLD_PREFIX + location.host])) return;
			if (changes[guideKey]) guideManual = new Set(changes[guideKey].newValue?.[villageId()] || []);
			if (changes[LAYOUT_KEY]) referenceLayout = changes[LAYOUT_KEY].newValue || {};
			if (changes[SETUP_PREFIX + location.host]) setupRaw = changes[SETUP_PREFIX + location.host].newValue?.[villageId()] || null;
			if (changes[GOLD_PREFIX + location.host]) goldFlag = changes[GOLD_PREFIX + location.host].newValue;
			if (changes[snapKey]) {
				applyGuideSnapshot(changes[snapKey].newValue?.[villageId()]);
			}
			onChange();
		};
	}

	function start(preloaded) {
		const key = bonusKey();
		const maxKey = MAX20_PREFIX + location.host;
		loadGuideState(render, preloaded);
		readGuideCp(render);
		chrome.storage.local.get(maxKey, (res) => {
			forceMax = !!res?.[maxKey]?.[villageId()];
			render();
		});
		chrome.storage.local.get(key, (res) => {
			applyBonuses(res[key]);
			render();
		});
		observeBuildChanges(document.getElementById('content') || document.body, render);
		// Bonus edited in the settings tab: re-rank the highlighted fields.
		const onGuide = watchGuideState(render);
		storageListener = (changes, area) => {
			if (area !== 'local') return;
			onGuide(changes, area);
			if (changes[maxKey]) forceMax = !!changes[maxKey].newValue?.[villageId()];
			if (changes[key]) applyBonuses(changes[key].newValue);
			if (changes[key] || changes[maxKey]) render();
		};
		chrome.storage.onChanged?.addListener(storageListener);
	}

	function startVillage(preloaded) {
		const update = () => {
			if (!guideReady) return;
			if (isVillagePage()) {
				document.getElementById(SLOT_HINT_ID)?.remove();
				scanVillage();
			} else if (isSlotPage()) renderSlot();
			else if (isOwnTroopsPage()) readOwnTroops();
		};
		loadGuideState(update, preloaded);
		if (isVillagePage()) readGuideCp(update);
		storageListener = watchGuideState(update);
		chrome.storage.onChanged?.addListener(storageListener);
		// Construction dialogs can mount alongside the main content.
		observeBuildChanges(isSlotPage() ? document.body : document.getElementById('content') || document.body, update);
	}

	// --- Map: tiles seen in tooltips and tile details --------------------
	// Per-host { "x|y": 0 | { b: bonus % [wood, clay, iron, crop], o: occupied } }.
	// The Build order tab reads it to rank the oases in annex range.
	const TILES_PREFIX = 'travianQoL.mapTiles.';
	const TILE_SELECTOR = '#tileDetails, .tippy-box[data-state="visible"]';
	const TILE_SAVE_MS = 500;
	const isMapPage = () => /^\/(karte\.php|map|position_details\.php)$/.test(location.pathname);
	let tileBuffer = {};
	let tileTimer = null;

	/** Bonus % per resource from "<i class="r4"></i> Crop 25%" pairs. */
	function readBonus(box, details) {
		const bonus = [0, 0, 0, 0];
		const icons = details ? box.querySelectorAll('#distribution tr .ico i') : box.querySelectorAll('.text i');
		for (const icon of icons) {
			const r = Number(icon.className.match(/\br([1-4])\b/)?.[1]);
			if (!r) continue;
			const text = details ? icon.closest('tr')?.querySelector('.val')?.textContent : icon.nextSibling?.textContent;
			const pct = Number((text || '').replace(/[‎‏‪-‮⁦-⁩]/g, '').match(/(\d+)\s*%/)?.[1]);
			if (pct) bonus[r - 1] += pct;
		}
		return bonus;
	}

	/** [key, value] for a tooltip or tile details box, or null if unreadable. */
	function readTile(box) {
		const details = box.id === 'tileDetails';
		const pair = box.querySelector('.coordinatesWrapper');
		const x = coordOf(pair?.querySelector('.coordinateX'));
		const y = coordOf(pair?.querySelector('.coordinateY'));
		if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return null;
		const bonus = readBonus(box, details);
		const title = (box.querySelector(details ? 'h1' : '.title')?.textContent || '').trim();
		if (!bonus.some(Boolean)) return /oasis/i.test(title) ? null : [`${x}|${y}`, 0];
		const occupied = /^occupied\b/i.test(title) || (details && !!box.querySelector('#village_info'));
		return [`${x}|${y}`, { b: bonus, o: occupied }];
	}

	function saveTiles() {
		const batch = tileBuffer;
		tileBuffer = {};
		const key = TILES_PREFIX + location.host;
		chrome.storage.local.get(key, (res) => {
			const all = res[key] || {};
			const changed = Object.entries(batch).filter(([k, v]) => JSON.stringify(all[k]) !== JSON.stringify(v));
			if (changed.length) chrome.storage.local.set({ [key]: { ...all, ...Object.fromEntries(changed) } });
		});
	}

	function inspectTile(box) {
		const tile = readTile(box);
		if (!tile) return;
		tileBuffer[tile[0]] = tile[1];
		clearTimeout(tileTimer);
		tileTimer = setTimeout(saveTiles, TILE_SAVE_MS);
	}

	// --- Map: whole map/position responses from OasisCalc ------------------
	// OasisCalc (same author) wraps Travian.api in the page and re-sends each
	// map/position response as this document event, detail = JSON string.
	// Listening from the isolated world adds no page-visible code; without
	// OasisCalc only the tooltip reader above records tiles.
	const MAP_FEED_EVENT = 'oasiscalc:map-data:v1';
	const MAP_SIZE = 401;
	const BIDI = /[‎‏‪-‮⁦-⁩]/g;
	let mapFeedListener = null;
	const wrapCoord = (n) => (((n + 200) % MAP_SIZE) + MAP_SIZE) % MAP_SIZE - 200;

	/** Tile objects ({ position, text | t | title }) anywhere in a response. */
	function feedTiles(obj) {
		const out = [];
		const seen = new Set();
		(function visit(value, depth) {
			if (!value || typeof value !== 'object' || depth > 12 || seen.has(value)) return;
			seen.add(value);
			if (Array.isArray(value)) { value.forEach((v) => visit(v, depth + 1)); return; }
			if (value.position && ('text' in value || 't' in value || 'title' in value)) { out.push(value); return; }
			if (value.position && value.tile && typeof value.tile === 'object') { visit({ ...value.tile, position: value.position }, depth + 1); return; }
			for (const k of ['tiles', 'elements', 'data', 'response']) visit(value[k], depth + 1);
		})(obj, 0);
		return out;
	}

	/**
	 * [key, value] for a map/position tile, or null if unreadable.
	 * Oasis bonus tokens: "{a:r1} {a.r1} 25%" (r1 lumber .. r4 crop); valleys
	 * use the same tokens without "%". {k.fo} free oasis, {k.bt} occupied.
	 */
	function feedTile(tile) {
		const x = Number(tile.position?.x);
		const y = Number(tile.position?.y);
		if (tile.position?.x == null || tile.position?.y == null || !Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return null;
		const text = String(typeof tile.text === 'string' ? tile.text : typeof tile.t === 'string' ? tile.t : '').replace(BIDI, '');
		const title = typeof tile.title === 'string' ? tile.title : '';
		const key = `${wrapCoord(x)}|${wrapCoord(y)}`;
		const isOasis = /\{k\.(?:fo|bt)\}/.test(title + text) || /^(?:unoccupied|occupied) oasis\b/i.test(title.trim());
		if (!isOasis) return [key, 0];
		const bonus = [0, 0, 0, 0];
		for (const m of text.matchAll(/\{a:r([1-4])\}[^%<]*?(\d+)\s*%/g)) bonus[m[1] - 1] += Number(m[2]);
		if (!bonus.some(Boolean)) return null;
		const occupied = /\{k\.bt\}/.test(title + text) || Number(tile.uid) > 0
			|| /\{k\.(?:spieler|allianz)\}/.test(text) || /^occupied oasis\b/i.test(title.trim());
		return [key, { b: bonus, o: occupied }];
	}

	function onMapFeed(e) {
		if (typeof e.detail !== 'string') return;
		let data;
		try { data = JSON.parse(e.detail); } catch { return; }
		let added = false;
		for (const tile of feedTiles(data)) {
			const entry = feedTile(tile);
			if (!entry) continue;
			tileBuffer[entry[0]] = entry[1];
			added = true;
		}
		if (!added) return;
		clearTimeout(tileTimer);
		tileTimer = setTimeout(saveTiles, TILE_SAVE_MS);
	}

	function startMap() {
		mapFeedListener = onMapFeed;
		document.addEventListener(MAP_FEED_EVENT, mapFeedListener);
		document.querySelectorAll(TILE_SELECTOR).forEach(inspectTile);
		observer = new MutationObserver((records) => {
			for (const record of records) {
				const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
				const box = target?.closest(TILE_SELECTOR);
				if (box) inspectTile(box);
				for (const node of record.addedNodes) {
					if (node.nodeType !== 1) continue;
					if (node.matches(TILE_SELECTOR)) inspectTile(node);
					node.querySelectorAll(TILE_SELECTOR).forEach(inspectTile);
				}
			}
		});
		observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-state'] });
	}

	// The settings popup asks the active tab which village it shows.
	let messageListener = null;

	window.TravianQoL.register({
		id: 'build-order',
		label: 'Build order',
		description: 'Highlights the resource field with the best payback and numbers the next upgrades. Steps, oases and boost buildings are in the Build order tab.',
		isHighlightPage: () => isResourcesPage() || isVillagePage() || isSlotPage(),
		hasActiveVillage: () => !!activeVillage()?.dataset.did,
		guideKeys,
		init(preloaded) {
			messageListener = (request, sender, sendResponse) => {
				if (request?.type !== 'TQOL_ACTIVE_VILLAGE') return false;
				sendResponse({ did: activeVillage()?.dataset?.did || null });
				return false;
			};
			chrome.runtime?.onMessage?.addListener(messageListener);
			const run = isResourcesPage() ? start : isVillagePage() || isSlotPage() || isOwnTroopsPage() ? startVillage : isMapPage() ? startMap : null;
			if (!run) return;
			if (preloaded) run(preloaded);
			else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => run(), { once: true });
			else run();
		},
		destroy() {
			if (messageListener) chrome.runtime?.onMessage?.removeListener(messageListener);
			messageListener = null;
			observer?.disconnect();
			observer = null;
			if (storageListener) chrome.storage.onChanged?.removeListener(storageListener);
			storageListener = null;
			if (mapFeedListener) document.removeEventListener(MAP_FEED_EVENT, mapFeedListener);
			mapFeedListener = null;
			if (tileTimer) saveTiles();
			clearTimeout(tileTimer);
			tileTimer = null;
			lastSnapshot = '';
			guideReady = false;
			cpRequest?.abort();
			cpReading = null;
			document.getElementById(STYLE_ID)?.remove();
			document.getElementById(SLOT_HINT_ID)?.remove();
			document.querySelectorAll('.' + TRAINING_COUNT).forEach(el => el.remove());
			document.querySelectorAll('[data-tqol-bo]').forEach((el) => delete el.dataset[ORDER_ATTR]);
		},
	});
})();
