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
