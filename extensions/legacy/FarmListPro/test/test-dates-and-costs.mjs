// Run with: node extensions/FarmListPro/test/test-dates-and-costs.mjs
import { parseTravianDate } from '../lib/tile-details.js';
import { estimateResourcesLostFromUnits, unitCostSumByUid } from '../lib/troop-data.js';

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

console.log('parseTravianDate — beginner\'s protection "until" text:');
eq(parseTravianDate('29.04.26, 04:51'), new Date(2026, 3, 29, 4, 51).getTime(), 'DD.MM.YY, HH:MM');
eq(parseTravianDate('20.10.26'), new Date(2026, 9, 20).getTime(), 'date only → midnight');
eq(parseTravianDate('20/10/2026 14:03'), new Date(2026, 9, 20, 14, 3).getTime(), 'slashes and 4-digit year');
eq(parseTravianDate('soon'), null, 'unparseable → null (caller decides the fallback)');

console.log('estimateResourcesLostFromUnits — dead troops keyed by unit id:');
const perUnit = unitCostSumByUid('1', '3-tribe');
eq(perUnit > 0, true, 'unit id 1 has a cost');
eq(estimateResourcesLostFromUnits({ 1: 3 }, '3-tribe'), 3 * perUnit, 'losses are counted, not 0');
eq(estimateResourcesLostFromUnits({ hero: 1 }, '3-tribe'), 0, 'hero is not priced');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
