import { UNITS } from './troop-data.js';

// Single top-level key holds the entire state object. Simpler than
// per-entity keys for read/write atomicity; we'll split if size grows.
const ROOT_KEY = 'flp_state_v1';

const DEFAULT_BUCKETS = [
	{ id: 'b-0-5',   min: 0,  max: 5  },
	{ id: 'b-5-10',  min: 5,  max: 10 },
	{ id: 'b-10-15', min: 10, max: 15 },
	{ id: 'b-15-20', min: 15, max: 20 },
	{ id: 'b-20+',   min: 20, max: Infinity },
];

function defaultSettings() {
	const unitCosts = {};
	for (const [name, u] of Object.entries(UNITS)) unitCosts[name] = u.cost;
	return {
		staggerDelayMs: 1000,
		reportFetchJitterMs: [2000, 8000],
		reportFetchMaxRetries: 3,
		bigHitThreshold: 5000,
		crannyRatioThreshold: 0.9,
		cadences: {
			distance: { min: 10, max: 20 },
			oasis:    { min: 5,  max: 10 },
		},
		bridge: {
			inactiveOpenerV3Id: null,
			oasisCalcId: null,
		},
		unitCosts,
		serverSpeedMultiplier: 1,
		mapSize: 200, // radius; updated from /api/v1/map/config when available
	};
}

function emptyState() {
	return {
		villages:     {},
		targets:      {},
		lists:        {},
		raids:        {},
		pendingRaids: {},
		settings:     defaultSettings(),
		meta: {
			schemaVersion: 1,
			lastSeenReportId: null,
			bpReleasedTodayBadge: [],
		},
	};
}

export async function loadState() {
	const res = await chrome.storage.local.get(ROOT_KEY);
	if (!res[ROOT_KEY]) {
		const fresh = emptyState();
		await chrome.storage.local.set({ [ROOT_KEY]: fresh });
		return fresh;
	}
	// Heal missing sections (forward-compat)
	const s = res[ROOT_KEY];
	const blank = emptyState();
	for (const k of Object.keys(blank)) if (s[k] == null) s[k] = blank[k];
	for (const k of Object.keys(blank.settings)) {
		if (s.settings[k] == null) s.settings[k] = blank.settings[k];
	}
	return s;
}

export async function saveState(state) {
	await chrome.storage.local.set({ [ROOT_KEY]: state });
}

// Mutation helper: read, mutate via fn, write, return result of fn.
export async function mutate(fn) {
	const state = await loadState();
	const result = await fn(state);
	await saveState(state);
	return result;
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
		distanceBuckets: DEFAULT_BUCKETS.map(b => ({ ...b })),
		troopTemplates: {},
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
}) {
	const rampageEnabled = kind === 'distance' || kind === 'oasis';
	const cadence = kind === 'oasis'
		? { min: 5, max: 10 }
		: { min: 10, max: 20 };
	return {
		id: `list-${villageId || 'global'}-${kind}-${bucketId || name.replace(/\s+/g,'_')}`,
		scope,
		villageId: scope === 'global' ? null : villageId,
		kind,
		name,
		bucketId,
		targetIds: [],
		troopOverrides: {},
		lastSentAt: null,
		rampageEnabled,
		minIntervalMinutes: cadence.min,
		maxIntervalMinutes: cadence.max,
		nextEligibleAt: 0,
	};
}

// When a village is created, seed its default lists: one per distance bucket
// + oasis + all specials. BP list is created once globally.
export function seedVillageLists(state, village) {
	for (const bucket of village.distanceBuckets) {
		const l = makeList({
			villageId: village.id,
			kind: 'distance',
			name: bucket.max === Infinity ? `${bucket.min}+` : `${bucket.min}-${bucket.max}`,
			bucketId: bucket.id,
		});
		state.lists[l.id] = l;
	}
	const specialKinds = [
		['oasis',       'Oasis'],
		['scout',       'Scout'],
		['wall',        'Wall'],
		['defended',    'Defended'],
		['failedScout', 'Failed scout'],
		['cranny',      'Cranny'],
		['bigHit',      'Big hit'],
	];
	for (const [kind, name] of specialKinds) {
		const l = makeList({ villageId: village.id, kind, name });
		state.lists[l.id] = l;
	}
}

export function ensureGlobalBpList(state) {
	const existing = Object.values(state.lists).find(l => l.scope === 'global' && l.kind === 'beginnersProtection');
	if (existing) return existing;
	const l = makeList({
		villageId: null,
		scope: 'global',
		kind: 'beginnersProtection',
		name: "Beginner's protection",
	});
	l.rampageEnabled = false;
	state.lists[l.id] = l;
	return l;
}

export const ROOT_KEY_EXPORT = ROOT_KEY;
