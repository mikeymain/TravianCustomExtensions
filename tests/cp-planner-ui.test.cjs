const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const root = path.resolve(__dirname, "../extensions/NextSettlementCalc");
const url = "https://ts12.x1.international.travian.com";
const other = "https://ts1.x3.europe.travian.com";
const key = (server) => `tsp_data_${server}`;
const at = 1800000000000;
async function popup(initial = {}, options = {}) {
	const dom = new JSDOM(
		fs.readFileSync(path.join(root, "popup.html"), "utf8"),
		{ url: "https://preview.test", runScripts: "outside-only" },
	);
	const w = dom.window,
		errors = [],
		listeners = [],
		ticks = [];
	let now = at,
		delayedServer = null,
		delayed = [];
	const data = {
		tsp_servers: [url],
		[key(url)]: {
			totalCp: 1000,
			lastUpdate: at - 3600000,
			actualDailyCp: 159,
			speed: 1,
			villages: [
				{
					id: "1",
					name: "v1",
					townHall: 10,
					cpProduction: 159,
					smallCel: true,
					timerSeconds: 7200,
					cooldownEndsAt: at + 3600000,
				},
			],
		},
		...structuredClone(initial),
	};
	const flush = async () => {
		for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
	};
	w.addEventListener("error", (event) => errors.push(event.error));
	w.CSS = { supports: () => true };
	w.Date.now = () => now;
	w.setInterval = (fn) => {
		ticks.push(fn);
		return ticks.length;
	};
	w.clearInterval = () => {};
	w.navigator.clipboard = { writeText: async () => {} };
	const storage = {
		async get(keys) {
			const result = structuredClone(
				Object.fromEntries(
					(Array.isArray(keys) ? keys : [keys])
						.filter((k) => k in data)
						.map((k) => [k, data[k]]),
				),
			);
			if (
				delayedServer &&
				Array.isArray(keys) &&
				keys.includes(key(delayedServer))
			)
				return new Promise((resolve) => delayed.push(() => resolve(result)));
			return result;
		},
		async set(items) {
			const changes = {};
			for (const [k, value] of Object.entries(items)) {
				changes[k] = { newValue: structuredClone(value), oldValue: data[k] };
				data[k] = structuredClone(value);
			}
			listeners.forEach((fn) => fn(changes, "local"));
		},
	};
	w.chrome = {
		storage: {
			local: storage,
			onChanged: { addListener: (fn) => listeners.push(fn) },
		},
		tabs: { query: async () => [{ url: url + "/dorf1.php" }] },
		runtime: {
			async sendMessage(msg) {
				if (options.fail === msg.action)
					return { success: false, error: "worker unavailable" };
				if (msg.action === "SELECT_SERVER")
					await storage.set({ tsp_last_viewed: msg.url });
				if (msg.action === "SET_TARGET")
					await storage.set({ [`tsp_target_cp_${msg.url}`]: msg.target });
				if (msg.action === "SET_MUTED")
					await storage.set({ tsp_is_muted: msg.muted });
				if (msg.action === "UPDATE_VILLAGE")
					await storage.set({
						[key(msg.url)]: w.TSP.updateVillage(
							data[key(msg.url)],
							msg.id,
							msg.updates,
						),
					});
				return { success: true };
			},
		},
	};
	for (const file of ["shared.js", "data.js", "eta-history.js", "popup.js"])
		w.eval(fs.readFileSync(path.join(root, file), "utf8"));
	await flush();
	return {
		w,
		data,
		errors,
		flush,
		ticks,
		close: () => w.close(),
		tick: (ms) => {
			now += ms;
			ticks.forEach((fn) => fn());
		},
		delay: (server) => {
			delayedServer = server;
		},
		release: () => {
			delayedServer = null;
			delayed.splice(0).forEach((fn) => fn());
		},
	};
}
test("a failed server selection still starts the popup clock", async (t) => {
	const p = await popup({}, { fail: "SELECT_SERVER" });
	t.after(p.close);
	assert.equal(p.ticks.length, 1);
	assert.match(p.w.document.body.textContent, /worker unavailable/);
});
test("popup persists the automatically chosen server", async (t) => {
	const p = await popup();
	t.after(p.close);
	assert.equal(p.data.tsp_last_viewed, url);
	assert.equal(p.errors.length, 0);
});
test("village names render literally rather than as markup", async (t) => {
	const p = await popup({
		[key(url)]: {
			totalCp: 100,
			lastUpdate: at,
			actualDailyCp: 20,
			villages: [
				{
					id: "1",
					name: '<b id="injected">West</b>',
					cpProduction: 20,
					townHall: 1,
				},
			],
		},
	});
	t.after(p.close);
	assert.equal(p.w.document.querySelector("#injected"), null);
	assert.ok(
		p.w.document
			.querySelector(".v-name")
			.textContent.includes('<b id="injected">West</b>'),
	);
});
test("a reached saved target remains selected", async (t) => {
	const p = await popup({
		[`tsp_target_cp_${url}`]: 2000,
		[key(url)]: {
			totalCp: 2100,
			lastUpdate: at,
			actualDailyCp: 0,
			villages: [],
		},
	});
	t.after(p.close);
	assert.equal(p.w.document.querySelector("#targetSlot").value, "2000");
	assert.equal(p.data[`tsp_target_cp_${url}`], 2000);
});
test("editing village settings clamps input without changing snapshot times", async (t) => {
	const p = await popup();
	t.after(p.close);
	const input = p.w.document.querySelector(".th-input");
	input.value = "-5";
	input.dispatchEvent(new p.w.Event("change", { bubbles: true }));
	await p.flush();
	assert.equal(p.data[key(url)].lastUpdate, at - 3600000);
	assert.equal(p.data[key(url)].villages[0].townHall, 1);
	assert.equal(p.data[key(url)].villages[0].cooldownEndsAt, at + 3600000);
});
test("cooldown badges update with the live countdown", async (t) => {
	const p = await popup();
	t.after(p.close);
	const before = p.w.document.querySelector(".timer-tag").textContent;
	p.tick(120000);
	assert.notEqual(p.w.document.querySelector(".timer-tag").textContent, before);
});
test("a focused large party queues after the planned small one", async (t) => {
	const p = await popup();
	t.after(p.close);
	const large = p.w.document.querySelector(".lc-check");
	large.focus();
	large.click();
	await p.flush();
	const doc = p.w.document;
	assert.equal(doc.querySelector(".lc-check").checked, true);
	assert.equal(doc.querySelector(".sc-check").checked, true);
	assert.match(doc.querySelector(".timer-tag").textContent, /^Small: .* · Large: /);
});
test("raising a focused TH control to 10 immediately enables large parties", async (t) => {
	const p = await popup({
		[key(url)]: {
			totalCp: 100,
			lastUpdate: at,
			actualDailyCp: 100,
			villages: [{ id: "1", name: "v", townHall: 9, cpProduction: 100 }],
		},
	});
	t.after(p.close);
	const plus = p.w.document.querySelector(".th-inc");
	plus.focus();
	plus.click();
	await p.flush();
	assert.equal(p.w.document.querySelector(".lc-check").disabled, false);
});
test("exporting the forecast log downloads the stored samples", async (t) => {
	const entries = [{ t: at, reason: "scan", cp: 1000, eta: { parties: at } }];
	const p = await popup({ [`tsp_log_${url}`]: entries });
	t.after(p.close);
	let blob = null,
		download = null;
	p.w.URL.createObjectURL = (value) => {
		blob = value;
		return "blob:log";
	};
	p.w.URL.revokeObjectURL = () => {};
	p.w.HTMLAnchorElement.prototype.click = function () {
		download = this.download;
	};
	p.w.document.querySelector("#exportLog").click();
	await p.flush();
	const file = JSON.parse(await blob.text());
	assert.equal(file.kind, "tsp-forecast-log");
	assert.equal(file.server, url);
	assert.equal(file.entries.length, 1);
	assert.equal(file.current.totalCp, 1000);
	assert.match(download, /^cp-forecast-ts12\.x1\.international\.travian\.com-/);
	assert.equal(
		p.w.document.querySelector("#targetDate").textContent,
		"Exported 1 entries",
	);
});
test("totals show time from account and server start to the settle moment", async (t) => {
	const base = {
		totalCp: 1000,
		lastUpdate: at,
		actualDailyCp: 1000,
		speed: 1,
		villages: [],
	};
	const hidden = await popup({ [key(url)]: base });
	t.after(hidden.close);
	assert.equal(hidden.w.document.querySelector("#totalRow").hidden, true);
	const p = await popup({
		[key(url)]: {
			...base,
			accountStart: at - 86400000,
			worldStart: at - 2 * 86400000,
		},
	});
	t.after(p.close);
	const doc = p.w.document;
	assert.equal(doc.querySelector("#totalRow").hidden, false);
	assert.match(doc.querySelector("#totalAccount").textContent, /^\d+h \d+m$/);
	const hours = (id) => Number(doc.querySelector(id).textContent.split("h")[0]);
	assert.equal(hours("#totalServer") - hours("#totalAccount"), 24);
	assert.equal(doc.querySelector("#serverSelect"), null);
});
test("a reached target shows the time it took to reach it", async (t) => {
	const hour = 3600000;
	const p = await popup({
		[key(url)]: {
			totalCp: 3000,
			lastUpdate: at,
			actualDailyCp: 480,
			speed: 1,
			villages: [],
			accountStart: at - 100 * hour,
			worldStart: at - 124 * hour,
		},
		[`tsp_target_cp_${url}`]: 2000,
		[`tsp_log_${url}`]: [
			{ t: at - 10 * hour, cp: 1900, daily: 480, target: 2000 },
			{ t: at - 5 * hour, cp: 2050, daily: 480, target: 2000 },
		],
	});
	t.after(p.close);
	const doc = p.w.document;
	// 2000 CP crossed 2.5 h before the 2050 CP sample.
	assert.equal(doc.querySelector("#totalAccount").textContent, "92h 30m");
	assert.equal(doc.querySelector("#totalServer").textContent, "116h 30m");
	const select = doc.querySelector("#targetSlot");
	select.value = "8000";
	select.dispatchEvent(new p.w.Event("change"));
	// 5000 CP at 480 CP/d: 250 h ahead. Targets after the first read in days.
	assert.equal(doc.querySelector("#totalAccount").textContent, "14d 14h 0m");
});
test("ETA history toggles a chart of logged ETAs for the selected target", async (t) => {
	const log = [0, 1, 2].map((i) => ({
		t: at - (2 - i) * 3600000,
		target: 2000,
		eta: { parties: at + 86400000 - i * 3600000 },
	}));
	log.push({ t: at, target: 4000, eta: { parties: at + 9e8 } });
	const p = await popup({
		[`tsp_target_cp_${url}`]: 2000,
		[`tsp_log_${url}`]: log,
	});
	t.after(p.close);
	const doc = p.w.document;
	assert.equal(doc.querySelector("#etaHistory").hidden, true);
	doc.querySelector("#etaHistoryToggle").click();
	await p.flush();
	assert.equal(doc.querySelector("#etaHistory").hidden, false);
	assert.equal(doc.querySelector("#etaHistoryToggle").getAttribute("aria-pressed"), "true");
	assert.equal(doc.querySelectorAll("#etaChart circle").length, 3);
	assert.equal(doc.querySelector("#etaChange").textContent, "−0d 2h 0m");
	assert.equal(doc.querySelector("#etaEmpty").hidden, true);
});
test("ETA chart range, series, overlay and hover controls", async (t) => {
	const HOUR = 3600000;
	const log = Array.from({ length: 10 }, (_, i) => ({
		t: at - (9 - i) * 12 * HOUR,
		target: 2000,
		cp: 1000 + i,
		daily: 150 + i,
		model: i < 5 ? "2.5.0" : "2.6.0",
		eta: { parties: at + 9e7 - i * HOUR, baseline: at + 1e8, growth: null },
	}));
	const p = await popup({
		[`tsp_target_cp_${url}`]: 2000,
		[`tsp_log_${url}`]: log,
		tsp_eta_history_open: true,
	});
	t.after(p.close);
	const doc = p.w.document;
	const dots = () => doc.querySelectorAll("#etaChart circle").length;
	assert.equal(dots(), 10);
	assert.equal(doc.querySelectorAll("#etaChart .eta-marker").length, 1);
	assert.match(doc.querySelector("#etaTrend").textContent, /^Trend −0d 2h 0m\/d$/);
	doc.querySelector('[data-range="24h"]').click();
	await p.flush();
	assert.equal(dots(), 3);
	assert.equal(p.data.tsp_eta_chart.range, "24h");
	doc.querySelector('[data-range="all"]').click();
	const baseline = doc.querySelector('[data-overlay="baseline"]');
	assert.equal(baseline.hidden, false);
	assert.equal(doc.querySelector('[data-overlay="growth"]').hidden, true);
	baseline.click();
	await p.flush();
	assert.equal(doc.querySelectorAll("#etaChart .eta-overlay-line.baseline").length, 1);
	doc.querySelector('[data-mode="cpd"]').click();
	await p.flush();
	assert.equal(baseline.hidden, true);
	assert.match(doc.querySelector("#etaMax").textContent, /CP\/d$/);
	assert.equal(doc.querySelector("#etaChange").textContent, "+9 CP/d");
	const chart = doc.querySelector("#etaChart");
	chart.getBoundingClientRect = () => ({ left: 0, width: 340, top: 0, height: 96 });
	const pointer = (type, clientX) => {
		const event = new p.w.MouseEvent(type, { clientX, bubbles: true });
		chart.dispatchEvent(event);
	};
	pointer("pointermove", 4);
	assert.equal(doc.querySelector("#etaTip").hidden, false);
	assert.match(doc.querySelector("#etaTip").textContent, /CP\/d150$/);
	const crosshairX = (clientX) => {
		pointer("pointermove", clientX);
		return Number(doc.querySelector("#etaChart .eta-crosshair").getAttribute("x1"));
	};
	assert.ok(crosshairX(101) > crosshairX(100), "crosshair follows the cursor between samples");
	pointer("pointerdown", 4);
	pointer("pointermove", 336);
	pointer("pointerup", 336);
	assert.match(doc.querySelector("#etaChange").textContent, /^\+9 CP\/d · 4d 12h 0m$/);
	pointer("pointerleave", 336);
	assert.equal(doc.querySelector("#etaTip").hidden, true);
	assert.deepEqual(p.errors, []);
});
test("ETA chart wheel zoom narrows the view and resets on double-click", async (t) => {
	const HOUR = 3600000;
	const log = Array.from({ length: 40 }, (_, i) => ({
		t: at - (39 - i) * HOUR,
		target: 2000,
		daily: 150,
		eta: { parties: at + 9e7 - i * HOUR },
	}));
	const p = await popup({
		[`tsp_target_cp_${url}`]: 2000,
		[`tsp_log_${url}`]: log,
		tsp_eta_history_open: true,
	});
	t.after(p.close);
	const doc = p.w.document;
	const chart = doc.querySelector("#etaChart");
	chart.getBoundingClientRect = () => ({ left: 0, width: 340, top: 0, height: 96 });
	const dots = () => chart.querySelectorAll("circle").length;
	assert.equal(dots(), 40);
	assert.equal(doc.querySelector("#etaZoomReset").hidden, true);
	for (let i = 0; i < 3; i++)
		chart.dispatchEvent(new p.w.WheelEvent("wheel", { clientX: 170, deltaY: -100, cancelable: true }));
	assert.ok(dots() < 40 && dots() >= 2);
	assert.equal(doc.querySelector("#etaZoomReset").hidden, false);
	chart.dispatchEvent(new p.w.WheelEvent("wheel", { clientX: 170, deltaY: 100, shiftKey: true, cancelable: true }));
	assert.ok(dots() >= 2);
	chart.dispatchEvent(new p.w.MouseEvent("dblclick", { bubbles: true }));
	assert.equal(dots(), 40);
	assert.equal(doc.querySelector("#etaZoomReset").hidden, true);
	assert.equal(doc.querySelector("#etaPopout").hidden, false);
	assert.deepEqual(p.errors, []);
});
test("ETA chart 48h range keeps only the last two days", async (t) => {
	const HOUR = 3600000;
	const log = Array.from({ length: 72 }, (_, i) => ({
		t: at - (71 - i) * HOUR,
		target: 2000,
		eta: { parties: at + 9e7 - i * HOUR },
	}));
	const p = await popup({
		[`tsp_target_cp_${url}`]: 2000,
		[`tsp_log_${url}`]: log,
		tsp_eta_history_open: true,
	});
	t.after(p.close);
	const doc = p.w.document;
	doc.querySelector('[data-range="48h"]').click();
	await p.flush();
	assert.equal(doc.querySelectorAll("#etaChart circle").length, 49);
	assert.equal(p.data.tsp_eta_chart.range, "48h");
});
