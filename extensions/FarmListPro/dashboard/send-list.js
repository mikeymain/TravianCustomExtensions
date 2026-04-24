import { mutate } from '../lib/storage.js';
import { UNIT_T_INDEX, unitsForServer } from '../lib/troop-data.js';
import { distance } from '../lib/distance.js';

// Opens N rally-point tabs (one per target) with coords + raid eventType prefilled
// in the URL. For each tab, stashes a troop-count instruction keyed by coords that
// the content script picks up to fill the troop[tN] input. User clicks Send.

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
	if (!template) return { opened: 0, reason: 'list has no troop template configured' };

	// How many targets can we afford?
	const targets = list.targetIds
		.map(id => state.targets[id])
		.filter(Boolean);

	const maxByTroops = troopsAvailable
		? countAffordableSends(template, troopsAvailable)
		: targets.length;

	const toSend = targets.slice(0, Math.min(targets.length, maxByTroops));

	if (toSend.length === 0) {
		return { opened: 0, reason: troopsAvailable ? 'not enough troops' : 'no targets' };
	}

	// Stash instructions for each target — honor per-target overrides
	const stash = {};
	const raidIds = {};
	const perTargetTpl = {};
	for (const t of toSend) {
		const raidId = 'raid-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
		raidIds[t.id] = raidId;
		const effective = list.troopOverrides?.[t.id] || template;
		perTargetTpl[t.id] = effective;
		stash[`flp_pending_${t.id}`] = {
			raidId,
			units: normalizeTemplate(effective),
			listId: list.id,
			villageId: village.id,
		};
	}
	try { await chrome.storage.session.set(stash); } catch (e) { console.warn('session set failed', e); }
	// Mirror into local storage as a fallback path for content scripts
	await chrome.storage.local.set(stash);

	// Open tabs with 1s stagger
	const staggerMs = state.settings.staggerDelayMs || 1000;
	for (let i = 0; i < toSend.length; i++) {
		const t = toSend[i];
		const url = `${origin}/build.php?gid=16&tt=2&eventType=4&x=${t.x}&y=${t.y}&newdid=${village.id}`;
		// Delay between opens
		if (i > 0) await sleep(staggerMs);
		await chrome.tabs.create({ url, active: false });
	}

	// Record pending raids + list lastSentAt
	await mutate(st => {
		const l = st.lists[list.id];
		if (!l) return;
		l.lastSentAt = Date.now();
		const cadence = st.settings.cadences?.[l.kind === 'oasis' ? 'oasis' : 'distance'] || { min: 10, max: 20 };
		const jitterMs = (cadence.min + Math.random() * (cadence.max - cadence.min)) * 60 * 1000;
		l.nextEligibleAt = Date.now() + jitterMs;

		for (const t of toSend) {
			const raidId = raidIds[t.id];
			const d = distance(village, t, st.settings.mapSize);
			const speed = slowestSpeedInTemplate(template, st.settings.serverType) * (st.settings.serverSpeedMultiplier || 1);
			const hitAt = Date.now() + (d / speed) * 3600 * 1000;
			st.pendingRaids[raidId] = {
				raidId, targetId: t.id, villageId: village.id, listId: list.id,
				sentAt: Date.now(),
				expectedHitAt: hitAt,
				fetchAt: hitAt + jitter(st.settings.reportFetchJitterMs || [2000, 8000]),
				attempts: 0,
			};
			st.raids[raidId] = {
				id: raidId, targetId: t.id, villageId: village.id, listId: list.id,
				sentAt: Date.now(), hitAt, reportId: null,
				outcome: 'pending',
				troopsSent: perTargetTpl[t.id], troopsLost: null, loot: null, lootTotal: 0, profit: 0,
			};
		}
	});

	return { opened: toSend.length, skipped: targets.length - toSend.length, reason: null };
}

// --- helpers -----------------------------------------------------------------

async function findGameOrigin() {
	const tabs = await chrome.tabs.query({ url: '*://*.travian.com/*' });
	for (const t of tabs) { try { return new URL(t.url).origin; } catch {} }
	return null;
}

async function fetchTroopsAtVillage(origin, villageId) {
	// Injected readers are messier than a direct fetch; fetch /dorf1.php switched to sender village
	const res = await fetch(`${origin}/dorf1.php?newdid=${villageId}`, { credentials: 'include' });
	const html = await res.text();
	const troops = {};
	// Parse the "troops" block by matching: class="uN" ... <number>
	const re = /class="[^"]*\bu(\d+)[^"]*"[^>]*>[\s\S]{0,200}?>([\d,]+)</g;
	let m;
	while ((m = re.exec(html)) !== null) {
		const uid = parseInt(m[1], 10);
		const count = parseInt(m[2].replace(/[,\s]/g, ''), 10);
		if (!Number.isFinite(uid) || !Number.isFinite(count)) continue;
		troops[`u${uid}`] = count;
	}
	return troops;
}

function defaultTemplateFor(list, village) {
	// Global lists store per-village templates on the list itself.
	if (list.scope === 'global') {
		return list.troopTemplates?.[village.id] || null;
	}
	return village.troopTemplates?.[list.bucketId]
		|| village.troopTemplates?.[list.kind]
		|| null;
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

function countAffordableSends(template, troops) {
	// Simple: assume template unit's uN is present. We only know tribe-relative index,
	// so compute total count across all relevant uN buckets is out of scope here;
	// fall back to unlimited for v1 send flow.
	return Infinity;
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
