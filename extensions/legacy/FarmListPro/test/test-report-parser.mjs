// Run with: node extensions/FarmListPro/test/test-report-parser.mjs
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseReport } from '../lib/report-parser.js';
import { classify } from '../lib/report-classifier.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIX = join(__dirname, 'fixtures');

let pass = 0;
let fail = 0;

function eq(actual, expected, label) {
	const ok = JSON.stringify(actual) === JSON.stringify(expected);
	if (ok) {
		pass++;
		console.log(`  ✓ ${label}`);
	} else {
		fail++;
		console.log(`  ✗ ${label}\n      expected: ${JSON.stringify(expected)}\n      actual:   ${JSON.stringify(actual)}`);
	}
}

async function loadFixture(name) {
	return readFile(join(FIX, name), 'utf8');
}

async function testHit() {
	console.log('report-hit-13108458 (clean hit, lootHalf, no losses):');
	const html = await loadFixture('report-hit-13108458.html');
	const p = parseReport(html);
	const c = classify(p);
	eq(p.reportId, '13108458', 'reportId');
	eq(p.subject, 'donna raids 9v5L1A`s village', 'subject');
	eq(p.kind, 'raid', 'parsed.kind');
	eq(p.verb, 'raids', 'verb');
	eq(p.lootIcon, 'lootHalf', 'lootIcon');
	eq(p.lossesIcon, 'attack', 'lossesIcon');
	eq(p.hasSkull, false, 'hasSkull');
	eq(p.attackerVillageId, 68396, 'attackerVillageId');
	eq(p.defenderVillageId, 71599, 'defenderVillageId');
	eq(p.bounty.res, [18, 18, 18, 5], 'bounty.res');
	eq(p.bounty.sum, 59, 'bounty.sum');
	eq(p.bounty.capacity, 75, 'bounty.capacity');
	eq(p.attackerCount, { 24: 1 }, 'attackerCount {TT:1}');
	eq(p.attackerDead, {}, 'attackerDead empty');
	eq(c.kind, 'hit', 'classified hit');
}

async function testScoutSuccess() {
	console.log('report-scoutSuccess-5559682 (scout returned alive):');
	const html = await loadFixture('report-scoutSuccess-5559682.html');
	const p = parseReport(html);
	const c = classify(p);
	eq(p.reportId, '5559682', 'reportId');
	eq(p.subject, 'von scouts [?]', 'subject');
	eq(p.kind, 'scout', 'parsed.kind');
	eq(p.verb, 'scouts', 'verb');
	eq(p.attackerDeadSum, 0, 'attackerDeadSum=0');
	eq(p.attackerCount, { 23: 1 }, 'attackerCount {Pathfinder:1}');
	eq(p.scoutResources?.res, [1633, 1651, 1464, 1653], 'scout.res');
	eq(p.scoutResources?.crannyCapacity, 0, 'scout.crannyCapacity');
	eq(p.scoutResources?.totalCarry, 6401, 'scout.totalCarry');
	eq(p.defenderVillageId, null, 'defenderVillageId null (deleted player)');
	eq(c.kind, 'scoutSuccess', 'classified scoutSuccess');
	eq(c.crannyProtected, false, 'crannyProtected=false');
}

async function testFailedScout() {
	console.log('report-failedScout-18462077 (scout died):');
	const html = await loadFixture('report-failedScout-18462077.html');
	const p = parseReport(html);
	const c = classify(p);
	eq(p.reportId, '18462077', 'reportId');
	eq(p.subject, 'von scouts KET-1', 'subject');
	eq(p.kind, 'scout', 'parsed.kind');
	eq(p.attackerDead, { 23: 1 }, 'attackerDead {Pathfinder:1}');
	eq(p.defenderVillageId, 71601, 'defenderVillageId');
	eq(p.hasSkull, true, 'hasSkull');
	eq(p.lossesIcon, 'attackLost', 'lossesIcon');
	eq(c.kind, 'failedScout', 'classified failedScout');
}

async function testDefended() {
	console.log('report-defended-13155959 (full wipe):');
	const html = await loadFixture('report-defended-13155959.html');
	const p = parseReport(html);
	const c = classify(p);
	eq(p.reportId, '13155959', 'reportId');
	eq(p.subject, 'donna raids fallagirare`s village', 'subject');
	eq(p.kind, 'raid', 'parsed.kind');
	eq(p.bounty.sum, 0, 'bounty.sum=0');
	eq(p.bounty.capacity, 0, 'bounty.capacity=0');
	eq(p.attackerCount, { 24: 1 }, 'attackerCount {TT:1}');
	eq(p.attackerDead, { 24: 1 }, 'attackerDead {TT:1} full wipe');
	eq(p.defenderVillageId, 63196, 'defenderVillageId');
	eq(p.hasSkull, true, 'hasSkull');
	eq(c.kind, 'defended', 'classified defended');
}

async function testPartialLoss() {
	console.log('report-partialLoss-9166348 (CRITICAL: partial-loss is still a hit):');
	const html = await loadFixture('report-partialLoss-9166348.html');
	const p = parseReport(html);
	const c = classify(p);
	eq(p.reportId, '9166348', 'reportId');
	eq(p.subject, 'von raids Natars 19|47', 'subject');
	eq(p.kind, 'raid', 'parsed.kind');
	eq(p.lossesIcon, 'attackLost', 'lossesIcon=attackLost');
	eq(p.lootIcon, 'lootHalf', 'lootIcon=lootHalf');
	eq(p.bounty.res, [0, 0, 0, 307], 'bounty.res');
	eq(p.bounty.sum, 307, 'bounty.sum=307');
	eq(p.bounty.capacity, 525, 'bounty.capacity=525');
	eq(p.attackerCount, { 24: 8 }, 'attackerCount {TT:8}');
	eq(p.attackerDead, { 24: 1 }, 'attackerDead {TT:1}');
	eq(p.defenderVillageId, 61573, 'defenderVillageId');
	eq(c.kind, 'hit', 'classified hit (NOT defended despite attackLost icon)');
}

(async () => {
	await testHit();
	await testScoutSuccess();
	await testFailedScout();
	await testDefended();
	await testPartialLoss();
	console.log(`\n${pass} passed, ${fail} failed`);
	process.exit(fail ? 1 : 0);
})();
