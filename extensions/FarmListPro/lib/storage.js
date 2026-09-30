import { UNITS } from './troop-data.js';
import { distance, bucketForDistance } from './distance.js';
import { BRANCHES } from './branch.js';

// Single top-level key holds the profile container:
//   { schema: 2, activeProfile: <host>, profiles: { <host>: <stateObj> } }
// Each profile is the full state tree (villages/targets/lists/reports/...).
// Profiles are keyed by URL.host so distinct Travian servers (different
// game worlds) don't share state.
const ROOT_KEY = 'flp_state_v1';
const SCHEMA = 2;
const LEGACY_PROFILE_HOST = '__legacy__';

// Per-profile state schema version, tracked in state.meta.schemaVersion.
// Bumped to 3 when distance/oasis lists were split into single-branch lists.
const STATE_SCHEMA = 3;

// Default OasisCalc extension ID for the bridge, so the per-village Oasis lists
// can pull oasis coords without the user pasting an ID. Overridable in Settings.
const DEFAULT_OASISCALC_ID = 'fkgpfadmhiihddkgobopkbameglcebcm';

// Default inactive Opener (InactiveSearch) extension ID — the sender allowed to
// push collected village coords into FarmList Pro. Overridable in Settings.
const DEFAULT_INACTIVEOPENER_ID = 'lhffjehbblmbdlnjhmljneglpdboaggd';

function defaultSettings() {
	const unitCosts = {};
	for (const [name, u] of Object.entries(UNITS)) unitCosts[name] = u.cost;
	return {
		staggerDelayMs: 1000,
		reportFetchJitterMs: [2000, 8000],
		reportFetchMaxRetries: 3,
		bigHitThreshold: 5000,
		crannyRatioThreshold: 0.9,
		// When false, the background inbox poll is skipped (no auto report
		// scanning). Toggled from the Settings page. Manual "Fetch all" still works.
		reportScanningEnabled: true,
		cadences: {
			distance: { min: 10, max: 20 },
			oasis:    { min: 5,  max: 10 },
		},
		bridge: {
			inactiveOpenerV3Id: DEFAULT_INACTIVEOPENER_ID,
			oasisCalcId: DEFAULT_OASISCALC_ID,
		},
		unitCosts,
		serverSpeedMultiplier: 1,
		mapSize: 200, // radius; updated from /api/v1/map/config when available
		serverType: null, // '3-tribe' | '5-tribe' | '6-tribe' — detected on first dashboard load
	};
}

function emptyState() {
	return {
		villages:     {},
		targets:      {},
		lists:        {},
		raids:        {},
		pendingRaids: {},
		reports:      {},
		settings:     defaultSettings(),
		meta: {
			schemaVersion: 1,
			lastSeenReportId: null,
			bpReleasedTodayBadge: [],
		},
	};
}

function makeContainer() {
	return { schema: SCHEMA, activeProfile: null, profiles: {} };
}

function isContainer(obj) {
	return obj && typeof obj === 'object' && obj.schema >= 2 && obj.profiles && typeof obj.profiles === 'object';
}

function healState(s) {
	const blank = emptyState();
	for (const k of Object.keys(blank)) if (s[k] == null) s[k] = blank[k];
	for (const k of Object.keys(blank.settings)) {
		if (s.settings[k] == null) s.settings[k] = blank.settings[k];
	}
	// Always refresh unitCosts from the current UNITS table so newly-added
	// units (rams, catas, etc.) become available without wiping state.
	s.settings.unitCosts = blank.settings.unitCosts;
	// Backfill the default OasisCalc bridge ID for profiles created before it
	// shipped (only when the user hasn't set one of their own).
	s.settings.bridge = s.settings.bridge || {};
	if (!s.settings.bridge.oasisCalcId) s.settings.bridge.oasisCalcId = DEFAULT_OASISCALC_ID;
	if (!s.settings.bridge.inactiveOpenerV3Id) s.settings.bridge.inactiveOpenerV3Id = DEFAULT_INACTIVEOPENER_ID;
	// One-shot, idempotent migration to the single-branch list model. Runs in
	// the load path (not just on dashboard open) so the background service
	// worker also sees migrated state. Guarded by schemaVersion — a no-op once
	// it has run.
	migrateSplitListsToBranches(s);
	return s;
}

async function readContainer() {
	const res = await chrome.storage.local.get(ROOT_KEY);
	return res[ROOT_KEY] || null;
}

async function writeContainer(c) {
	await chrome.storage.local.set({ [ROOT_KEY]: c });
}

// Resolve / migrate the storage container. Idempotent. If a legacy flat-state
// object is found, wraps it as a profile under hostHint (or LEGACY_PROFILE_HOST
// when no hint is available). Always returns a valid container.
async function ensureContainer(hostHint = null) {
	const existing = await readContainer();
	if (isContainer(existing)) return existing;
	const c = makeContainer();
	if (existing && typeof existing === 'object') {
		const host = hostHint || LEGACY_PROFILE_HOST;
		c.profiles[host] = existing;
		c.activeProfile = host;
	}
	await writeContainer(c);
	return c;
}

export async function loadState(host = null) {
	const c = await ensureContainer(host);
	const target = host || c.activeProfile;
	if (target && c.profiles[target]) return healState(c.profiles[target]);
	if (target) {
		// New profile slot — create and persist.
		const fresh = emptyState();
		c.profiles[target] = fresh;
		if (!c.activeProfile) c.activeProfile = target;
		await writeContainer(c);
		return fresh;
	}
	// No active profile and no host — return ephemeral state. saveState() with
	// no host in this state would throw; callers are expected to pass a host.
	return emptyState();
}

export async function saveState(state, host = null) {
	const c = await ensureContainer(host);
	const target = host || c.activeProfile;
	if (!target) throw new Error('saveState: no active profile and no host given');
	c.profiles[target] = state;
	if (!c.activeProfile) c.activeProfile = target;
	await writeContainer(c);
}

// Mutation helper: read, mutate via fn, write, return result of fn.
// Serialized per-host so concurrent callers can't read-modify-write each other's
// updates (e.g., split-list "Send Inf" + "Send Cav" clicked back-to-back would
// race the second loadState against the first's pending saveState, losing one
// branch's raid records).
const _mutateQueues = new Map();
export async function mutate(fn, host = null) {
	const key = host || '__active__';
	const prev = _mutateQueues.get(key) || Promise.resolve();
	const next = prev.then(async () => {
		const state = await loadState(host);
		const result = await fn(state);
		await saveState(state, host);
		return result;
	});
	// Keep the chain alive even if this link rejects, so later callers aren't
	// blocked forever. We don't swallow the error for the awaiting caller.
	_mutateQueues.set(key, next.catch(() => {}));
	return next;
}

export async function getActiveHost() {
	const c = await ensureContainer();
	return c.activeProfile;
}

export async function setActiveHost(host) {
	const c = await ensureContainer();
	if (!c.profiles[host]) c.profiles[host] = emptyState();
	c.activeProfile = host;
	await writeContainer(c);
}

export async function listProfiles() {
	const c = await ensureContainer();
	return Object.entries(c.profiles).map(([host, st]) => ({
		host,
		active: host === c.activeProfile,
		villageCount: Object.keys(st.villages || {}).length,
		targetCount: Object.keys(st.targets || {}).length,
		reportCount: Object.keys(st.reports || {}).length,
	}));
}

export async function deleteProfile(host) {
	const c = await ensureContainer();
	delete c.profiles[host];
	if (c.activeProfile === host) c.activeProfile = Object.keys(c.profiles)[0] || null;
	await writeContainer(c);
}

export async function renameProfile(oldHost, newHost) {
	if (oldHost === newHost) return;
	const c = await ensureContainer();
	if (!c.profiles[oldHost]) return;
	c.profiles[newHost] = c.profiles[oldHost];
	delete c.profiles[oldHost];
	if (c.activeProfile === oldHost) c.activeProfile = newHost;
	await writeContainer(c);
}

export async function resetActiveProfile() {
	const c = await ensureContainer();
	if (!c.activeProfile) return;
	c.profiles[c.activeProfile] = emptyState();
	await writeContainer(c);
}

export async function clearAllProfiles() {
	await writeContainer(makeContainer());
}

export async function getBytesInUse() {
	return await chrome.storage.local.getBytesInUse(ROOT_KEY);
}

export async function getQuotaBytes() {
	return chrome.storage.local.QUOTA_BYTES || 10 * 1024 * 1024;
}

// --- Entity builders ---------------------------------------------------------


export function makeVillage({ id, name, x, y, isScouter = false, tribe = null }) {
	return {
		id,
		name,
		x, y,
		isScouter,
		tribe,
		// Per-branch default troop template. Distance/oasis lists inherit it
		// unless they set their own `list.template` override.
		branchTemplates: { infantry: null, cavalry: null },
	};
}

export function makeTarget({ x, y, type = 'village', name = null, sourceUrl = null }) {
	return {
		id: `${x}|${y}`,
		x, y,
		type,
		name,
		tribe: null,
		population: null,
		populationHistory: [],
		tags: [],
		wallLevel: null,
		bpEndsAt: null,
		sourceUrl,
		addedAt: Date.now(),
		notes: '',
	};
}

export function makeList({
	villageId,
	kind,
	name,
	bucketId = null,
	scope = 'village',
	branch = null,
	template = null,
}) {
	const rampageEnabled = kind === 'distance' || kind === 'oasis' || kind === 'natar';
	const cadence = kind === 'oasis'
		? { min: 5, max: 10 }
		: { min: 10, max: 20 };
	const branchSuffix = branch ? `-${branch}` : '';
	return {
		id: `list-${villageId || 'global'}-${kind}-${bucketId || name.replace(/\s+/g,'_')}${branchSuffix}`,
		scope,
		villageId: scope === 'global' ? null : villageId,
		kind,
		name,
		bucketId,
		branch,
		template,
		targetIds: [],
		disabledTargetIds: [],
		troopOverrides: {},
		lastSentAt: null,
		rampageEnabled,
		minIntervalMinutes: cadence.min,
		maxIntervalMinutes: cadence.max,
		nextEligibleAt: 0,
	};
}

// Display name for a distance/oasis branch list. Distance: the bucket range
// "lo-hi"; oasis: "Oasis". The branch (Inf/Cav) is conveyed by the sidebar
// group, not the list name.
function branchListName(kind, bucketId) {
	if (kind === 'oasis') return 'Oasis';
	if (kind === 'natar') return 'Natars';
	const m = /^b-(\d+)-(\d+)$/.exec(bucketId || '');
	return m ? `${m[1]}-${m[2]}` : (bucketId || 'distance');
}

// Get-or-create a single-branch distance/oasis list. Distance/oasis lists are
// created lazily — one exists exactly when a target has routed into it.
export function ensureBranchList(state, { villageId, kind, bucketId = null, branch }) {
	const probe = makeList({
		villageId, kind, bucketId, branch,
		name: branchListName(kind, bucketId),
	});
	if (!state.lists[probe.id]) state.lists[probe.id] = probe;
	return state.lists[probe.id];
}

function ensureGlobalList(state, kind, name) {
	const existing = Object.values(state.lists).find(l => l.scope === 'global' && l.kind === kind);
	if (existing) return existing;
	const l = makeList({ villageId: null, scope: 'global', kind, name });
	l.rampageEnabled = false;
	state.lists[l.id] = l;
	return l;
}

export function ensureGlobalBpList(state) {
	return ensureGlobalList(state, 'beginnersProtection', "Beginner's protection");
}

export function ensureGlobalLists(state) {
	ensureGlobalBpList(state);
	ensureGlobalList(state, 'scout', 'Scout');
	ensureGlobalList(state, 'failedScout', 'Failed scout');
	ensureGlobalList(state, 'wall', 'Wall');
	ensureGlobalList(state, 'defended', 'Defended');
	ensureGlobalList(state, 'cranny', 'Cranny');
	ensureGlobalList(state, 'bigHit', 'Big hit');
	ensureGlobalList(state, 'banned', 'Banned');
}

// Migration: move village-scoped wall/defended/cranny/bigHit lists into globals.
const GLOBAL_MIGRATE_KINDS = ['wall', 'defended', 'cranny', 'bigHit'];
export function migrateSpecialsToGlobal(state) {
	const globals = {};
	for (const kind of GLOBAL_MIGRATE_KINDS) {
		const name = { wall: 'Wall', defended: 'Defended', cranny: 'Cranny', bigHit: 'Big hit' }[kind];
		globals[kind] = ensureGlobalList(state, kind, name);
	}
	for (const [id, l] of Object.entries(state.lists)) {
		if (l.scope !== 'village' || !GLOBAL_MIGRATE_KINDS.includes(l.kind)) continue;
		const g = globals[l.kind];
		const merged = new Set([...g.targetIds, ...l.targetIds]);
		g.targetIds = [...merged];
		delete state.lists[id];
	}
}

// Migrate existing per-village scout / failedScout lists into the new global ones.
// Preserves targetIds by merging into the global list; removes the village-scoped lists.
export function migrateScoutListsToGlobal(state) {
	const globalScout = ensureGlobalList(state, 'scout', 'Scout');
	const globalFailed = ensureGlobalList(state, 'failedScout', 'Failed scout');
	const merge = new Set(globalScout.targetIds);
	const mergeFailed = new Set(globalFailed.targetIds);
	for (const [id, l] of Object.entries(state.lists)) {
		if (l.scope === 'village' && l.kind === 'scout') {
			for (const tid of l.targetIds) merge.add(tid);
			delete state.lists[id];
		} else if (l.scope === 'village' && l.kind === 'failedScout') {
			for (const tid of l.targetIds) mergeFailed.add(tid);
			delete state.lists[id];
		}
	}
	globalScout.targetIds = [...merge];
	globalFailed.targetIds = [...mergeFailed];
}

// Read one branch out of an OLD split-template slot ({ infantry, cavalry }).
// Legacy single-template slots ({unitType,count} | {units:[...]}) count as
// infantry. SKIP_TEMPLATE stored on a branch passes straight through.
function readOldBranch(slot, branch) {
	if (!slot) return null;
	if (slot.unitType || Array.isArray(slot.units)) return branch === 'infantry' ? slot : null;
	return slot[branch] || null;
}

// The single-branch distance/oasis list a target belongs to for a given sender
// village + branch. Creates the list lazily. Oasis is keyed by target.type.
export function listForTarget(state, village, target, branch, mapSize) {
	if (target.type === 'oasis') {
		return ensureBranchList(state, { villageId: village.id, kind: 'oasis', branch });
	}
	if (target.type === 'natar') {
		return ensureBranchList(state, { villageId: village.id, kind: 'natar', branch });
	}
	const bucketId = bucketForDistance(distance(village, target, mapSize)).id;
	return ensureBranchList(state, { villageId: village.id, kind: 'distance', bucketId, branch });
}

// Route a target into the per-village lists it belongs to (both branches),
// across every village — the same placement a freshly-added target gets.
// Scouter villages take it into the global Scout list instead of a distance
// bucket. Used when a target graduates out of a global holding list (e.g. its
// beginner's protection ends) and should re-enter normal rotation.
export function routeTargetIntoLists(state, target, mapSize) {
	const globalScout = Object.values(state.lists).find(
		l => l.scope === 'global' && l.kind === 'scout'
	);
	let addedToScout = false;
	for (const village of Object.values(state.villages)) {
		if (village.isScouter) {
			if (globalScout && !addedToScout && !globalScout.targetIds.includes(target.id)) {
				globalScout.targetIds.push(target.id);
				addedToScout = true;
			}
			continue;
		}
		for (const branch of BRANCHES) {
			const list = listForTarget(state, village, target, branch, mapSize);
			if (!list.targetIds.includes(target.id)) list.targetIds.push(target.id);
		}
	}
}

// One-shot migration to the single-branch list model (state schema 3).
//
// Each old village-scoped distance/oasis "split" list (which held both an
// infantry and a cavalry troop-template branch) is replaced by single-branch
// lists. Targets are re-bucketed through the current distance formula, so a
// target that was in old bucket "5-10" may now land in new bucket "7-15".
// Per-list templates / per-target overrides are split by branch; raid /
// pendingRaid / report history is re-pointed to the new branch list that
// owns each record's target. Idempotent — guarded by schemaVersion.
export function migrateSplitListsToBranches(state) {
	if (!state.meta) state.meta = {};
	if ((state.meta.schemaVersion || 1) >= STATE_SCHEMA) return;

	const mapSize = state.settings?.mapSize || 200;

	// Collect the old split lists before deleting any, so history re-pointing
	// can tell which records used to belong to a split list.
	const oldSplitListIds = new Set();
	for (const [id, L] of Object.entries(state.lists)) {
		if (L.scope === 'village' && !L.branch && (L.kind === 'distance' || L.kind === 'oasis')) {
			oldSplitListIds.add(id);
		}
	}

	for (const id of oldSplitListIds) {
		const L = state.lists[id];
		const village = state.villages[L.villageId];
		if (!village) { delete state.lists[id]; continue; }

		const oldSlot = village.troopTemplates?.[L.bucketId || L.kind] || null;
		const disabled = new Set(L.disabledTargetIds || []);

		for (const branch of BRANCHES) {
			const tpl = readOldBranch(oldSlot, branch);
			for (const tid of L.targetIds) {
				const target = state.targets[tid];
				if (!target) continue;
				const nl = listForTarget(state, village, target, branch, mapSize);
				if (!nl.targetIds.includes(tid)) nl.targetIds.push(tid);
				if (disabled.has(tid) && !nl.disabledTargetIds.includes(tid)) {
					nl.disabledTargetIds.push(tid);
				}
				if (tpl && nl.template == null) nl.template = tpl;
				const ov = readOldBranch(L.troopOverrides?.[tid], branch);
				if (ov) nl.troopOverrides[tid] = ov;
				nl.rampageEnabled = L.rampageEnabled;
				nl.minIntervalMinutes = L.minIntervalMinutes;
				nl.maxIntervalMinutes = L.maxIntervalMinutes;
			}
		}
		delete state.lists[id];
	}

	// Re-point history records that pointed at an old split list.
	// raids/pendingRaids carry `villageId` + `branch`; reports carry neither
	// reliably (they have `attackerVillageId` and a linked raid), so callers
	// pass hints sourced from the linked raid.
	const relink = (rec, hint = {}) => {
		if (!oldSplitListIds.has(rec.listId)) return;
		const target = state.targets[rec.targetId];
		const village = state.villages[rec.villageId || hint.villageId || rec.attackerVillageId];
		const branch = rec.branch || hint.branch || 'infantry';
		if (!target || !village) { rec.listId = null; return; }
		rec.listId = listForTarget(state, village, target, branch, mapSize).id;
	};
	for (const r of Object.values(state.raids || {})) relink(r);
	for (const r of Object.values(state.pendingRaids || {})) relink(r);
	for (const r of Object.values(state.reports || {})) {
		const raid = r.raidId ? state.raids?.[r.raidId] : null;
		relink(r, { branch: raid?.branch, villageId: raid?.villageId });
	}

	// Old per-village storage is now redundant — templates live on lists,
	// buckets are a formula.
	for (const v of Object.values(state.villages || {})) {
		delete v.distanceBuckets;
		delete v.troopTemplates;
	}

	state.meta.schemaVersion = STATE_SCHEMA;
}
