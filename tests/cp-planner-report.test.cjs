const { test } = require("node:test");
const assert = require("node:assert/strict");
const { report, reachedAt } = require("../scripts/cp-forecast-report.cjs");
const HOUR = 3600000,
	at = 1800000000000;
// 240 CP/day from 1000 CP: the 2000 CP target is reached after 100 h.
const sample = (h, extra = {}) => ({
	t: at + h * HOUR,
	reason: "scan",
	obsAt: at + h * HOUR,
	cp: 1000 + 10 * h,
	daily: 240,
	target: 2000,
	eta: { parties: at + 96 * HOUR, baseline: at + 100 * HOUR, growth: null },
	...extra,
});
const villages = (th) => [{ id: "1", cp: 240, th, sc: true, lc: false, cd: 0 }];
test("arrival is interpolated between the observations around the target", () => {
	const entries = [sample(0), sample(99.5), sample(100.5)];
	assert.equal(reachedAt(entries, 2000), at + 100 * HOUR);
	assert.equal(reachedAt([sample(0)], 2000), null);
});
test("report shows forecast bias by horizon and settings effects", () => {
	const text = report({
		server: "https://x",
		entries: [
			sample(0, { villages: villages(1) }),
			sample(1, {
				reason: "settings",
				villages: villages(2),
				eta: { parties: at + 95 * HOUR, baseline: at + 100 * HOUR },
			}),
			sample(98),
			sample(100.5),
		],
	});
	assert.match(text, /reached ≈ .*/);
	assert.match(text, /3-7d\s+2\s+-4\.5h \/ 4\.5h\s+\+0\.0h \/ 0\.0h/);
	assert.match(text, /<6h\s+1\s+-4\.0h \/ 4\.0h/);
	assert.match(text, /ETA\s+-1\.0h\s+1 TH 1→2/);
});
test("settings effects name cooldown changes", () => {
	const cooldown = (cd) => [{ id: "1", cp: 240, th: 1, sc: true, lc: false, cd }];
	const text = report({
		entries: [
			sample(0, { villages: cooldown(at + HOUR) }),
			sample(1, { reason: "settings", villages: cooldown(at + 25 * HOUR) }),
		],
	});
	assert.match(text, /1 cooldown 2027-01-15 09:00→2027-01-16 09:00/);
});
test("unreached targets report how far the ETA drifted", () => {
	const text = report({
		entries: [
			sample(0),
			sample(24, { eta: { parties: at + 120 * HOUR } }),
		],
	});
	assert.match(text, /not reached yet/);
	assert.match(text, /parties .*drift \+24\.0h per day/);
});
