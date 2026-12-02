const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "../extensions/NextSettlementCalc");
const context = vm.createContext({ chrome: {}, URL, console });
for (const file of ["shared.js", "data.js"])
	vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context);
const tsp = context.TSP;
const origin = "https://ts1.x1.europe.travian.com";

// Reduced from the live /statistics/general viewData on 2026-11-07.
const stats = `<script>viewData: {"serverProgression":{"timeLine":{"worldProgress":[{"id":"start","state":"achieved","value":"05.11.26","rawData":{"time":1793890800}},{"id":"serverEnd","state":"locked","value":"13.07.27","rawData":{"time":1815490800}}],"ageInDays":1}}}</script>`;

test("server start is read from the world-progress timeline", () => {
	assert.equal(tsp.extractWorldStart(stats), 1793890800000);
	assert.equal(tsp.extractWorldStart("<p>none</p>"), null);
	assert.equal(tsp.parsePage(stats, origin, 1).worldStart, 1793890800000);
});

test("mergeScan keeps the server start across scans without it", () => {
	const first = tsp.mergeScan({}, { observedAt: 1, worldStart: 1793890800000 });
	const second = tsp.mergeScan(first, { observedAt: 2, totalCp: 10 });
	assert.equal(second.worldStart, 1793890800000);
});

test("message dates parse absolute, today and yesterday labels", () => {
	const now = new Date(2026, 10, 7, 12, 0).getTime();
	assert.equal(
		tsp.parseMessageDate("05.11.26, 18:27", now),
		new Date(2026, 10, 5, 18, 27).getTime(),
	);
	assert.equal(
		tsp.parseMessageDate("today, 00:20", now),
		new Date(2026, 10, 7, 0, 20).getTime(),
	);
	assert.equal(
		tsp.parseMessageDate("yesterday, 23:10", now),
		new Date(2026, 10, 6, 23, 10).getTime(),
	);
	assert.equal(tsp.parseMessageDate("31.02.26, 10:00", now), null);
	assert.equal(tsp.parseMessageDate("", now), null);
});

test("inbox parsing returns the oldest system message and last page", () => {
	const html = `<a href="/messages/inbox?page=3">3</a><table class="index"><tbody>
	<tr><td class="send"><a>ilQuarto</a></td><td class="dat">today, 00:20</td></tr>
	<tr class="support"><td class="send">TG Support</td><td class="dat">06.11.26, 21:22</td></tr>
	<tr class="support"><td class="send">TG Support</td><td class="dat">05.11.26, 18:27</td></tr>
	</tbody></table>`;
	const result = tsp.parseInbox(html, new Date(2026, 10, 7).getTime());
	assert.equal(result.lastPage, 3);
	assert.equal(result.oldest, new Date(2026, 10, 5, 18, 27).getTime());
	assert.equal(tsp.parseInbox("<table></table>").oldest, null);
});

test("etaSeries filters by target, drops missing ETAs and downsamples", () => {
	vm.runInContext(fs.readFileSync(path.join(root, "eta-history.js"), "utf8"), context);
	const log = Array.from({ length: 300 }, (_, i) => ({
		t: 300 - i,
		target: i % 2 ? 2000 : 4000,
		eta: { parties: i === 1 ? null : 1000 + i },
	}));
	const series = tsp.etaSeries(log, 2000);
	assert.ok(series.length <= 120);
	assert.ok(series.every(([t], i) => i === 0 || t >= series[i - 1][0]));
	assert.ok(series.every(([, eta]) => Number.isFinite(eta)));
	assert.equal(tsp.etaSeries(null, 2000).length, 0);
});

test("historyPoints filters by range before downsampling; CP/d ignores the target", () => {
	vm.runInContext(fs.readFileSync(path.join(root, "eta-history.js"), "utf8"), context);
	const HOUR = 3600000,
		now = 1800000000000;
	const log = Array.from({ length: 400 }, (_, i) => ({
		t: now - (399 - i) * HOUR,
		target: i < 200 ? 4000 : 2000,
		daily: 100 + i,
		eta: { parties: now + i * HOUR, baseline: now + 2 * i * HOUR, growth: null },
	}));
	const day = tsp.historyPoints(log, { target: 2000, range: 24 * HOUR, now });
	assert.equal(day.length, 25);
	assert.equal(day[0].baseline, now + 2 * 375 * HOUR);
	assert.equal(day[0].growth, null);
	const cpd = tsp.historyPoints(log, { target: 2000, mode: "cpd", now });
	assert.equal(cpd.length, 120);
	assert.equal(cpd[0].value, 100);
	assert.equal(tsp.historyPoints(log, { target: 2000, now }).length, 120);
});

test("trendFit needs three points over six hours and returns the slope", () => {
	const HOUR = 3600000;
	const line = [0, 1, 2, 3].map((i) => ({ t: i * 3 * HOUR, value: 1000 + i * 3 * HOUR * 0.5 }));
	assert.ok(Math.abs(tsp.trendFit(line).slope - 0.5) < 1e-9);
	assert.equal(tsp.trendFit(line.slice(0, 2)), null);
	assert.equal(tsp.trendFit(line.map((p) => ({ ...p, t: p.t / 10 }))), null);
	assert.equal(tsp.nearestIndex(line, 4 * HOUR), 1);
	assert.equal(tsp.nearestIndex(line, 99 * HOUR), 3);
});

test("fitBounds keeps every value in range and widens a flat series", () => {
	const HOUR = 3600000;
	const values = [500, 300, 120, 100, 98, 97, 95, 94].map((h) => h * HOUR);
	assert.deepEqual([...tsp.fitBounds(values, 60000)], [94 * HOUR, 500 * HOUR]);
	assert.deepEqual([...tsp.fitBounds([1, 2, 3, 100], 1)], [1, 100]);
	assert.deepEqual([...tsp.fitBounds([5, 5, 5, 5, 5, 5], 1)], [4.5, 5.5]);
});

test("historyPoints starts the first target at the latest sample with CP at or below 500", () => {
	vm.runInContext(fs.readFileSync(path.join(root, "eta-history.js"), "utf8"), context);
	const HOUR = 3600000,
		now = 1800000000000;
	// CP sits at 500 for hours 2-5, then rises.
	const cps = [300, 450, 500, 500, 500, 500, 620, 700, 800, 900];
	const log = cps.map((cp, i) => ({
		t: now - (9 - i) * HOUR,
		target: 2000,
		cp,
		daily: 100,
		eta: { parties: now + 50 * HOUR },
	}));
	const points = tsp.historyPoints(log, { target: 2000, now });
	assert.equal(points[0].t, log[5].t);
	assert.equal(points.length, 5);
});

test("historyPoints stops ETA history at the sample that reached the target", () => {
	vm.runInContext(fs.readFileSync(path.join(root, "eta-history.js"), "utf8"), context);
	const HOUR = 3600000,
		now = 1800000000000;
	const log = Array.from({ length: 10 }, (_, i) => {
		const t = now - (9 - i) * HOUR;
		const reached = i >= 6;
		return {
			t,
			target: 2000,
			cp: reached ? 2001 : 1500 + i * 50,
			daily: 100,
			eta: { parties: reached ? t : now + 3 * HOUR },
		};
	});
	const points = tsp.historyPoints(log, { target: 2000, now });
	assert.equal(points.length, 7);
	assert.equal(points.at(-1).t, log[6].t);
	assert.equal(points.at(-1).reached, true);
	// 1 CP over target at 100 CP/d: crossed 14.4 minutes before the scan.
	assert.equal(points.at(-1).value, log[6].t - 864000);
	assert.ok(points.slice(0, -1).every((p) => !p.reached));
	// CP/d shares the target's window, so it ends at the crossing too.
	assert.equal(tsp.historyPoints(log, { target: 2000, mode: "cpd", now }).length, 7);
	assert.equal(tsp.historyPoints(log, { target: 2000, range: 2 * HOUR, now }).length, 0);
});

test("historyPoints splits the history per CP target", () => {
	vm.runInContext(fs.readFileSync(path.join(root, "eta-history.js"), "utf8"), context);
	const HOUR = 3600000,
		now = 1800000000000;
	// CP climbs 100 per hour; vil 2 (2000) is reached at i = 5, vil 3 (3000) at i = 15.
	// The target switched to 3000 at i = 8, after vil 2 was reached.
	const log = Array.from({ length: 20 }, (_, i) => {
		const t = now - (19 - i) * HOUR;
		return {
			t,
			obsAt: t,
			target: i < 8 ? 2000 : 3000,
			cp: 1500 + i * 100,
			daily: 2400,
			eta: { parties: now + 5 * HOUR },
		};
	});
	const vil2 = tsp.historyPoints(log, { target: 2000, now });
	assert.deepEqual(vil2.map((p) => p.t), log.slice(0, 6).map((e) => e.t));
	assert.equal(vil2.at(-1).reached, true);
	const vil3 = tsp.historyPoints(log, { target: 3000, floor: 2000, now });
	assert.deepEqual(vil3.map((p) => p.t), log.slice(8, 16).map((e) => e.t));
	assert.equal(vil3.at(-1).reached, true);
	assert.equal(vil3.at(-1).value, log[15].t);
	// A target logged before the previous threshold was reached starts at that crossing.
	const early = log.map((e) => ({ ...e, target: 3000 }));
	const vil3Early = tsp.historyPoints(early, { target: 3000, floor: 2000, now });
	assert.equal(vil3Early[0].t, log[5].t);
	// The crossing of a target never selected still ends that target's chart.
	const vil2Early = tsp.historyPoints(early, { target: 2000, now });
	assert.equal(vil2Early.length, 1);
	assert.equal(vil2Early[0].reached, true);
	const cpd = tsp.historyPoints(log, { target: 3000, floor: 2000, mode: "cpd", now });
	assert.deepEqual(cpd.map((p) => p.t), log.slice(5, 16).map((e) => e.t));
	assert.ok(cpd.every((p) => !p.reached));
});

test("historyPoints skips CP readings below the earlier peak", () => {
	vm.runInContext(fs.readFileSync(path.join(root, "eta-history.js"), "utf8"), context);
	const HOUR = 3600000,
		now = 1800000000000;
	// Six samples climb toward 8000; two in the middle misread CP far too low.
	const cps = [7000, 7100, 1150, 1200, 7300, 7400];
	const log = cps.map((cp, i) => {
		const t = now - (cps.length - i) * HOUR;
		return { t, obsAt: t, target: 8000, cp, daily: 2400, eta: { parties: now + (cp < 2000 ? 99 : 5) * HOUR } };
	});
	const points = tsp.historyPoints(log, { target: 8000, floor: 2000, now });
	assert.deepEqual(points.map((p) => p.cp), [7000, 7100, 7300, 7400]);
});
