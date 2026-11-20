// Run with: node extensions/FarmListPro/test/test-list-model.mjs
import { bucketForDistance } from '../lib/distance.js';
import { migrateSplitListsToBranches, ensureBranchList } from '../lib/storage.js';
import { SKIP_TEMPLATE } from '../lib/branch.js';

let pass = 0;
let fail = 0;

function eq(actual, expected, label) {
	const ok = JSON.stringify(actual) === JSON.stringify(expected);
	if (ok) { pass++; console.log(`  ✓ ${label}`); }
	else {
		fail++;
		console.log(`  ✗ ${label}\n      expected: ${JSON.stringify(expected)}\n      actual:   ${JSON.stringify(actual)}`);
	}
}
function ok(cond, label) { eq(!!cond, true, label); }

function testBuckets() {
	console.log('bucketForDistance — formula 0-7, 7-15, then +5:');
	eq(bucketForDistance(0).id,    'b-0-7',   '0 → b-0-7');
	eq(bucketForDistance(6.9).id,  'b-0-7',   '6.9 → b-0-7');
	eq(bucketForDistance(7).id,    'b-7-15',  '7 → b-7-15');
	eq(bucketForDistance(14.9).id, 'b-7-15',  '14.9 → b-7-15');
	eq(bucketForDistance(15).id,   'b-15-20', '15 → b-15-20');
	eq(bucketForDistance(19.9).id, 'b-15-20', '19.9 → b-15-20');
	eq(bucketForDistance(20).id,   'b-20-25', '20 → b-20-25');
	eq(bucketForDistance(47).id,   'b-45-50', '47 → b-45-50');
	eq(bucketForDistance(200).id,  'b-200-205', '200 → b-200-205 (no ceiling)');
	eq(bucketForDistance(15),      { id: 'b-15-20', min: 15, max: 20 }, '15 → full bucket object');
}

function testEnsureBranchList() {
	console.log('ensureBranchList — lazy + idempotent:');
	const st = { lists: {} };
	const a = ensureBranchList(st, { villageId: 'v1', kind: 'distance', bucketId: 'b-0-7', branch: 'infantry' });
	const b = ensureBranchList(st, { villageId: 'v1', kind: 'distance', bucketId: 'b-0-7', branch: 'infantry' });
	eq(Object.keys(st.lists).length, 1, 'second call does not create a duplicate');
	ok(a === b, 'returns the same list object');
	eq(a.id, 'list-v1-distance-b-0-7-infantry', 'deterministic id');
	eq(a.branch, 'infantry', 'branch set');
	eq(a.name, '0-7', 'distance list name is the range');
	const oa = ensureBranchList(st, { villageId: 'v1', kind: 'oasis', branch: 'cavalry' });
	eq(oa.id, 'list-v1-oasis-Oasis-cavalry', 'oasis list id');
	eq(oa.name, 'Oasis', 'oasis list name');
}

function makeFixture() {
	// v1 at (0,0). Target 3|4 is distance 5 from v1 → old bucket b-0-5, new b-0-7.
	return {
		meta: { schemaVersion: 1 },
		settings: { mapSize: 200 },
		villages: {
			v1: {
				id: 'v1', x: 0, y: 0,
				distanceBuckets: [{ id: 'b-0-5', min: 0, max: 5 }],
				troopTemplates: {
					'b-0-5': {
						infantry: { unitType: 'phalanx', count: 10 },
						cavalry: { unitType: 'haeduan', count: 5 },
					},
					oasis: {
						infantry: { unitType: 'phalanx', count: 3 },
						cavalry: null,
					},
				},
			},
		},
		targets: {
			'3|4': { id: '3|4', x: 3, y: 4, type: 'village' },
			'1|1': { id: '1|1', x: 1, y: 1, type: 'oasis' },
		},
		lists: {
			'list-v1-distance-b-0-5': {
				id: 'list-v1-distance-b-0-5', scope: 'village', villageId: 'v1',
				kind: 'distance', bucketId: 'b-0-5', name: '0-5',
				targetIds: ['3|4'], disabledTargetIds: ['3|4'],
				troopOverrides: { '3|4': { infantry: { unitType: 'phalanx', count: 99 }, cavalry: SKIP_TEMPLATE } },
				rampageEnabled: true, minIntervalMinutes: 10, maxIntervalMinutes: 20,
			},
			'list-v1-oasis-Oasis': {
				id: 'list-v1-oasis-Oasis', scope: 'village', villageId: 'v1',
				kind: 'oasis', bucketId: null, name: 'Oasis',
				targetIds: ['1|1'], disabledTargetIds: [], troopOverrides: {},
				rampageEnabled: true, minIntervalMinutes: 5, maxIntervalMinutes: 10,
			},
		},
		raids: {
			r1: { id: 'r1', listId: 'list-v1-distance-b-0-5', targetId: '3|4', villageId: 'v1', branch: 'cavalry' },
			r2: { id: 'r2', listId: 'list-v1-distance-b-0-5', targetId: '3|4', villageId: 'v1', branch: null },
		},
		pendingRaids: {},
		reports: {
			rep1: { reportId: 'rep1', listId: 'list-v1-distance-b-0-5', targetId: '3|4', raidId: 'r1' },
		},
	};
}

function testMigration() {
	console.log('migrateSplitListsToBranches:');
	const st = makeFixture();
	migrateSplitListsToBranches(st);

	const infD = 'list-v1-distance-b-0-7-infantry';
	const cavD = 'list-v1-distance-b-0-7-cavalry';
	const infO = 'list-v1-oasis-Oasis-infantry';
	const cavO = 'list-v1-oasis-Oasis-cavalry';

	ok(!st.lists['list-v1-distance-b-0-5'], 'old split distance list deleted');
	ok(!st.lists['list-v1-oasis-Oasis'], 'old split oasis list deleted');
	ok(st.lists[infD] && st.lists[cavD], 'distance list re-bucketed into b-0-7 inf+cav');
	ok(st.lists[infO] && st.lists[cavO], 'oasis list split into inf+cav');

	eq(st.lists[infD].targetIds, ['3|4'], 'inf distance targetIds copied');
	eq(st.lists[cavD].targetIds, ['3|4'], 'cav distance targetIds copied');
	eq(st.lists[infD].disabledTargetIds, ['3|4'], 'disabledTargetIds copied to inf');
	eq(st.lists[cavD].disabledTargetIds, ['3|4'], 'disabledTargetIds copied to cav');

	eq(st.lists[infD].template, { unitType: 'phalanx', count: 10 }, 'inf distance template');
	eq(st.lists[cavD].template, { unitType: 'haeduan', count: 5 }, 'cav distance template');
	eq(st.lists[infO].template, { unitType: 'phalanx', count: 3 }, 'inf oasis template');
	eq(st.lists[cavO].template, null, 'cav oasis template null (was null)');

	eq(st.lists[infD].troopOverrides['3|4'], { unitType: 'phalanx', count: 99 }, 'inf override routed');
	eq(st.lists[cavD].troopOverrides['3|4'], { skip: true }, 'cav SKIP override routed');

	eq(st.raids.r1.listId, cavD, 'cavalry raid re-pointed to cav list');
	eq(st.raids.r2.listId, infD, 'branchless raid re-pointed to inf list');
	eq(st.reports.rep1.listId, cavD, 'report re-pointed via linked raid branch');

	ok(!st.villages.v1.distanceBuckets, 'village.distanceBuckets stripped');
	ok(!st.villages.v1.troopTemplates, 'village.troopTemplates stripped');
	eq(st.meta.schemaVersion, 3, 'schemaVersion bumped to 3');

	// Idempotent: a second run changes nothing.
	const snapshot = JSON.stringify(st);
	migrateSplitListsToBranches(st);
	eq(JSON.stringify(st), snapshot, 'second run is a no-op (idempotent)');
}

testBuckets();
testEnsureBranchList();
testMigration();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
