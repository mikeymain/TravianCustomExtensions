import { mutate } from '../lib/storage.js';
import { UNIT_T_INDEX, UNIT_DISPLAY_NAMES, unitsForServer } from '../lib/troop-data.js';
import { distance } from '../lib/distance.js';
import { isSkipTemplate } from '../lib/branch.js';

// Opens N rally-point tabs (one per target) with coords + raid eventType prefilled
// in the URL. For each tab, stashes a troop-count instruction keyed by coords that
// the content script picks up to fill the troop[tN] input. User clicks Send.

// Pre-filled rally-point URL — gid=16 (rally), tt=2 (raid), eventType=4 (raid).
// `newdid` switches the active village so the troops come from the right place.
function rallyPointUrl(origin, target, village) {
	return `${origin}/build.php?gid=16&tt=2&eventType=4&x=${target.x}&y=${target.y}&newdid=${village.id}`;
}

function newRaidId() {
	return 'raid-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
}

// Resolve the troop template to use for one target — a per-target override
// wins; otherwise the supplied list-level fallback. SKIP_TEMPLATE override is
// passed through so callers can drop the send.
function resolveTemplate(list, target, fallback) {
	const override = list.troopOverrides?.[target.id];
	if (isSkipTemplate(override)) return override;
	return override || fallback;
}

// Build a stash entry the content script will pick up to pre-fill the rally
// point's troop[tN] inputs. Caller wires it into chrome.storage under
// `flp_pending_${target.id}`.
function buildStashEntry(raidId, target, template, list, village) {
	return {
		raidId,
		units: normalizeTemplate(template),
		listId: list.id,
		villageId: village.id,
	};
}

// Write the pendingRaid + raid records for one target. Caller owns the
// surrounding mutate() — this just mutates `st` in place.
function recordRaid(st, raidId, target, template, list, village) {
	const branch = list.branch || null;
	const d = distance(village, target, st.settings.mapSize);
	const speed = slowestSpeedInTemplate(template, st.settings.serverType) * (st.settings.serverSpeedMultiplier || 1);
	const hitAt = Date.now() + (d / speed) * 3600 * 1000;
	st.pendingRaids[raidId] = {
		raidId, targetId: target.id, villageId: village.id, listId: list.id,
		sentAt: Date.now(),
		expectedHitAt: hitAt,
		fetchAt: hitAt + jitter(st.settings.reportFetchJitterMs || [2000, 8000]),
		attempts: 0,
		branch: branch || null,
	};
	st.raids[raidId] = {
		id: raidId, targetId: target.id, villageId: village.id, listId: list.id,
		sentAt: Date.now(), hitAt, reportId: null,
		outcome: 'pending',
		troopsSent: template, troopsLost: null, loot: null, lootTotal: 0, profit: 0,
		branch: branch || null,
	};
}

export async function sendList(app, list) {
	const { state } = app;
	const village = state.villages[list.villageId];
	if (!village) return { opened: 0, reason: 'village missing' };

	// Determine sender-origin from any Travian tab
	const origin = await findGameOrigin();
	if (!origin) return { opened: 0, reason: 'No Travian tab open — open the game first' };

	// Fetch live troop counts at sender village to budget
	let troopsAvailable = null;
	try {
		troopsAvailable = await fetchTroopsAtVillage(origin, village.id);
	} catch { /* non-fatal; proceed without budget check */ }

	const template = defaultTemplateFor(list, village);
	if (!template) {
		return { opened: 0, reason: 'list has no troop template configured' };
	}

	// How many targets can we afford? Skip user-disabled targets and any
	// target whose per-target override is SKIP_TEMPLATE.
	const disabled = new Set(list.disabledTargetIds || []);
	const targets = list.targetIds
		.filter(id => !disabled.has(id))
		.map(id => state.targets[id])
		.filter(Boolean)
		.filter(t => !isSkipTemplate(resolveTemplate(list, t, template)));

	const maxByTroops = troopsAvailable
		? countAffordableSends(template, troopsAvailable)
		: targets.length;

	// Open one tab beyond what current troops afford — reinforcements may land
	// while the earlier tabs are being sent, covering the extra (still-prefilled) target.
	const toSend = targets.slice(0, Math.min(targets.length, maxByTroops + 1));

	if (toSend.length === 0) {
		return { opened: 0, reason: troopsAvailable ? 'not enough troops' : 'no targets' };
	}

	// Stash instructions for each target — honor per-target overrides
	const stash = {};
	const perTarget = toSend.map(t => {
		const raidId = newRaidId();
		const effective = resolveTemplate(list, t, template);
		stash[`flp_pending_${t.id}`] = buildStashEntry(raidId, t, effective, list, village);
		return { target: t, raidId, template: effective };
	});
	try { await chrome.storage.session.set(stash); } catch (e) { console.warn('session set failed', e); }
	// Mirror into local storage as a fallback path for content scripts
	await chrome.storage.local.set(stash);

	// Open tabs with 1s stagger
	const staggerMs = state.settings.staggerDelayMs || 1000;
	for (let i = 0; i < perTarget.length; i++) {
		if (i > 0) await sleep(staggerMs);
		await chrome.tabs.create({ url: rallyPointUrl(origin, perTarget[i].target, village), active: false });
	}

	// Record pending raids + list lastSentAt
	await mutate(st => {
		const l = st.lists[list.id];
		if (!l) return;
		l.lastSentAt = Date.now();
		const cadence = st.settings.cadences?.[l.kind === 'oasis' ? 'oasis' : 'distance'] || { min: 10, max: 20 };
		const jitterMs = (cadence.min + Math.random() * (cadence.max - cadence.min)) * 60 * 1000;
		l.nextEligibleAt = Date.now() + jitterMs;
		for (const p of perTarget) recordRaid(st, p.raidId, p.target, p.template, list, village);
	});

	return { opened: toSend.length, skipped: targets.length - toSend.length, reason: null };
}

// Send a single target from a list. Same stash + raid bookkeeping as sendList()
// but without the staggered loop. Returns { ok, reason? }.
export async function sendTarget(app, list, target) {
	const { state } = app;
	const village = state.villages[list.villageId];
	if (!village) return { ok: false, reason: 'village missing' };
	if (!target) return { ok: false, reason: 'target missing' };

	const origin = await findGameOrigin();
	if (!origin) return { ok: false, reason: 'No Travian tab open — open the game first' };

	const template = resolveTemplate(list, target, defaultTemplateFor(list, village));
	if (isSkipTemplate(template)) return { ok: false, reason: 'target set to skip' };
	if (!template) return { ok: false, reason: 'no troop template configured' };

	const raidId = newRaidId();
	const stash = {
		[`flp_pending_${target.id}`]: buildStashEntry(raidId, target, template, list, village),
	};
	try { await chrome.storage.session.set(stash); } catch (e) { console.warn('session set failed', e); }
	await chrome.storage.local.set(stash);

	await chrome.tabs.create({ url: rallyPointUrl(origin, target, village), active: false });

	await mutate(st => {
		const l = st.lists[list.id];
		if (!l) return;
		l.lastSentAt = Date.now();
		recordRaid(st, raidId, target, template, list, village);
	});

	return { ok: true };
}

// --- helpers -----------------------------------------------------------------

async function findGameOrigin() {
	const tabs = await chrome.tabs.query({ url: '*://*.travian.com/*' });
	for (const t of tabs) { try { return new URL(t.url).origin; } catch {} }
	return null;
}

// Fetches the troops support page (/village/statistics/troops/support) and
// returns the troops stationed in the village identified by `villageId` as a
// map keyed by internal unitType ('mercenary', 'haeduan', …). The page lists
// one `table.vil_troops` per village; we pick the one whose header link's
// newdid matches. Row 1 holds `<img class="unit uN" alt="DisplayName">` icons,
// row 2 holds the counts in the same column order.
export async function fetchTroopsAtVillage(origin, villageId) {
	const res = await fetch(`${origin}/village/statistics/troops/support`, { credentials: 'include' });
	const html = await res.text();
	const doc = new DOMParser().parseFromString(html, 'text/html');
	const tables = [...doc.querySelectorAll('table.vil_troops')];
	const wantId = String(villageId);
	const table = tables.find(t => {
		const href = t.querySelector('th a')?.getAttribute('href') || '';
		return new URLSearchParams(href.split('?')[1] || '').get('newdid') === wantId;
	}) || (tables.length === 1 ? tables[0] : null);
	if (!table) return {};

	const rows = [...table.rows];
	const iconRow = rows.find(r => r.querySelector('img.unit'));
	if (!iconRow) return {};
	const iconRowIdx = rows.indexOf(iconRow);
	const countRow = rows[iconRowIdx + 1];
	if (!countRow) return {};

	const displayToType = displayNameToUnitType();
	const troops = {};
	const iconCells = [...iconRow.cells];
	const countCells = [...countRow.cells];
	for (let i = 0; i < iconCells.length; i++) {
		const alt = iconCells[i].querySelector('img.unit')?.getAttribute('alt')?.trim();
		if (!alt) continue;
		const raw = countCells[i]?.textContent.replace(/[^\d]/g, '') || '0';
		const count = parseInt(raw, 10);
		if (!Number.isFinite(count)) continue;
		const unitType = displayToType[alt];
		if (unitType) troops[unitType] = (troops[unitType] || 0) + count;
	}
	return troops;
}

let _displayToTypeCache = null;
function displayNameToUnitType() {
	if (_displayToTypeCache) return _displayToTypeCache;
	const map = {};
	for (const [type, display] of Object.entries(UNIT_DISPLAY_NAMES)) {
		// Travian shows the same display name for tribe-disambiguated keys
		// (e.g. 'Ram' for ram / ramTeuton / ramGaul). On the sender village
		// only one tribe's units can exist, so the last one written wins is
		// fine — but prefer the canonical key when there's a collision.
		if (!map[display] || type.length < map[display].length) map[display] = type;
	}
	_displayToTypeCache = map;
	return map;
}

function defaultTemplateFor(list, village) {
	// Global lists store per-village templates on the list itself.
	if (list.scope === 'global') {
		return list.troopTemplates?.[village.id] || null;
	}
	// Village distance/oasis lists: a per-list template overrides the
	// branch-category default stored on the village.
	return list.template || village.branchTemplates?.[list.branch] || null;
}

function normalizeTemplate(template) {
	if (Array.isArray(template?.units)) {
		return template.units.map(u => ({ ...u, tIndex: UNIT_T_INDEX[u.unitType] }));
	}
	if (template?.unitType) {
		return [{ unitType: template.unitType, count: template.count, tIndex: UNIT_T_INDEX[template.unitType] }];
	}
	return [];
}

// Given a per-target cost (template — either a normalized {unitType,count}[]
// or the {units:[...]} / {unitType,count} shapes used elsewhere) and a troops
// dict keyed by unitType, return how many full sends are affordable.
function countAffordableSends(template, troops) {
	const units = templateToCostList(template);
	if (units.length === 0) return Infinity;
	let min = Infinity;
	for (const u of units) {
		if (!u.count || u.count <= 0) continue;
		const have = troops?.[u.unitType] || 0;
		const can = Math.floor(have / u.count);
		if (can < min) min = can;
	}
	return Number.isFinite(min) ? min : 0;
}

function templateToCostList(template) {
	if (!template) return [];
	if (Array.isArray(template)) return template;
	if (Array.isArray(template.units)) return template.units;
	if (template.unitType) return [{ unitType: template.unitType, count: template.count }];
	return [];
}

function slowestSpeedInTemplate(template, serverType) {
	const table = unitsForServer(serverType);
	const units = Array.isArray(template?.units) ? template.units : [template];
	let slowest = Infinity;
	for (const u of units) {
		const s = table[u.unitType]?.speed;
		if (s && s < slowest) slowest = s;
	}
	return slowest === Infinity ? 6 : slowest;
}

function jitter([min, max]) { return min + Math.random() * (max - min); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
