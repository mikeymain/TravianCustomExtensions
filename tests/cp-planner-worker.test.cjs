const { test } = require("node:test");
const assert = require("node:assert/strict");
const { worker } = require("./helpers/cp-worker.cjs");
const url = "https://ts12.x1.international.travian.com";
const key = `tsp_data_${url}`,
	targetKey = `tsp_target_cp_${url}`;
test("fresh single-server installs acquire an alarm server", async () => {
	const w = await worker({
		tsp_servers: [url],
		[key]: { totalCp: 2100, lastUpdate: Date.now(), actualDailyCp: 0 },
		[targetKey]: 2000,
	});
	assert.equal(w.data.tsp_last_viewed, url);
	assert.equal(w.notifications.size, 1);
});
test("clicking the notification dismisses it across worker restarts", async () => {
	const w = await worker({
		tsp_servers: [url],
		tsp_last_viewed: url,
		[key]: { totalCp: 2100, lastUpdate: Date.now() },
		[targetKey]: 2000,
	});
	w.chrome.notifications.onClicked.emit("tsp-alarm-notif");
	await w.flush();
	assert.equal(w.notifications.size, 0);
	const restarted = await worker(w.data);
	assert.equal(restarted.notifications.size, 0);
});
test("muting immediately stops the running alarm", async () => {
	const w = await worker(
		{
			tsp_servers: [url],
			tsp_last_viewed: url,
			[key]: { totalCp: 2100, lastUpdate: Date.now() },
			[targetKey]: 2000,
		},
		{ tabs: [{ id: 1, url }] },
	);
	assert.equal(w.offscreen.playing, true);
	await w.chrome.storage.local.set({ tsp_is_muted: true });
	await w.flush();
	assert.equal(w.notifications.size, 0);
	assert.equal(w.offscreen.open, false);
});
test("a reached target sounds the alarm with no game tab open", async () => {
	const w = await worker({
		tsp_servers: [url],
		tsp_last_viewed: url,
		[key]: { totalCp: 2100, lastUpdate: Date.now() },
		[targetKey]: 2000,
	});
	assert.equal(w.notifications.size, 1);
	assert.equal(w.offscreen.playing, true);
	assert.deepEqual([...w.offscreen.created[0].reasons], ["AUDIO_PLAYBACK"]);
	assert.ok(!w.messages.some((m) => m.action === "PLAY_ALARM" && !m.runtime));
});
test("dismissing stops the sound and a worker restart does not restart it", async () => {
	const w = await worker({
		tsp_servers: [url],
		tsp_last_viewed: url,
		[key]: { totalCp: 2100, lastUpdate: Date.now() },
		[targetKey]: 2000,
	});
	w.chrome.notifications.onClicked.emit("tsp-alarm-notif");
	await w.flush();
	assert.equal(w.offscreen.open, false);
	const restarted = await worker(w.data);
	assert.equal(restarted.offscreen.open, false);
});
test("a stray alarm sound is stopped once the target is no longer ready", async () => {
	const w = await worker({
		tsp_servers: [url],
		tsp_last_viewed: url,
		[key]: { totalCp: 100, lastUpdate: Date.now() },
		[targetKey]: 2000,
	});
	// e.g. an earlier closeDocument() failed after the alarm was cleared.
	w.offscreen.open = w.offscreen.playing = true;
	w.chrome.alarms.onAlarm.emit({ name: "checkCP" });
	await w.flush();
	assert.equal(w.offscreen.open, false);
});
test("a worker restart resumes the sound of an undismissed alarm", async () => {
	const first = await worker({
		tsp_servers: [url],
		tsp_last_viewed: url,
		[key]: { totalCp: 2100, lastUpdate: Date.now() },
		[targetKey]: 2000,
	});
	// A browser restart closes the offscreen document but keeps storage.
	const restarted = await worker(first.data);
	assert.equal(restarted.notifications.size, 0);
	assert.equal(restarted.offscreen.playing, true);
});
test("worker wake preserves the CP check, drops the old fetch schedule and does not fetch", async () => {
	let fetches = 0;
	const alarms = new Map([
		["checkCP", { when: 111 }],
		["autoFetchCP", { when: 222 }],
	]);
	const w = await worker(
		{ tsp_servers: [url] },
		{
			alarms,
			fetch: async () => {
				fetches++;
				return { ok: false };
			},
		},
	);
	assert.equal(alarms.get("checkCP").when, 111);
	assert.equal(alarms.has("autoFetchCP"), false);
	// An old alarm already queued when the extension updates must not fetch either.
	w.chrome.alarms.onAlarm.emit({ name: "autoFetchCP" });
	await w.flush();
	assert.equal(fetches, 0);
});
test("concurrent scans and edits retain both fresh readings and user settings", async () => {
	const w = await worker({
		tsp_servers: [url],
		[key]: {
			totalCp: 100,
			lastUpdate: 1,
			villages: [{ id: "1", name: "v", townHall: 1, smallCel: false }],
		},
	});
	await Promise.all([
		w.send(
			{
				action: "SAVE_SCAN",
				url,
				scan: {
					hasData: true,
					totalCp: 200,
					observedAt: 100,
					timerObservedAt: 100,
					villages: [
						{ id: "1", name: "v", cpProduction: 20, cooldownEndsAt: 0 },
					],
				},
			},
			{ id: "test", url: url + "/dorf1.php" },
		),
		w.send({
			action: "UPDATE_VILLAGE",
			url,
			id: "1",
			updates: { townHall: 12, largeCel: true },
		}),
	]);
	await w.flush();
	assert.equal(w.data[key].totalCp, 200);
	assert.equal(w.data[key].villages[0].townHall, 12);
	assert.equal(w.data[key].villages[0].largeCel, true);
});
test("scans, village edits and target changes are written to the forecast log", async () => {
	const logKey = `tsp_log_${url}`;
	const w = await worker({
		tsp_servers: [url],
		tsp_last_viewed: url,
		[targetKey]: 2000,
		[key]: {
			totalCp: 1000,
			lastUpdate: Date.now(),
			actualDailyCp: 240,
			villages: [{ id: "1", name: "v", townHall: 1, smallCel: true }],
		},
	});
	await w.send({
		action: "SAVE_SCAN",
		url,
		scan: { hasData: true, totalCp: 1001, observedAt: Date.now() + 1 },
	});
	await w.send({
		action: "UPDATE_VILLAGE",
		url,
		id: "1",
		updates: { townHall: 2 },
	});
	await w.send({ action: "SET_TARGET", url, target: 8000 });
	await w.flush();
	const log = w.data[logKey];
	assert.deepEqual(
		log.map((e) => e.reason),
		["scan", "settings", "target"],
	);
	assert.equal(log[1].villages[0].th, 2);
	assert.equal(log[2].target, 8000);
	assert.ok(log.every((e) => Number.isFinite(e.eta.parties)));
});
test("a failed forecast-log write does not fail the scan it records", async () => {
	const w = await worker({
		tsp_servers: [url],
		[key]: { totalCp: 1000, lastUpdate: 1, actualDailyCp: 240 },
	});
	const set = w.chrome.storage.local.set;
	w.chrome.storage.local.set = async (items) => {
		if (Object.keys(items).some((k) => k.startsWith("tsp_log_")))
			throw new Error("QUOTA_BYTES quota exceeded");
		return set(items);
	};
	const result = await w.send({
		action: "SAVE_SCAN",
		url,
		scan: { hasData: true, totalCp: 1500, observedAt: 100 },
	});
	assert.equal(result.success, true);
	assert.equal(w.data[key].totalCp, 1500);
});
test("a badge failure does not leave a refresh permanently pending", async () => {
	let fetches = 0;
	const w = await worker(
		{ tsp_servers: [url], [key]: { totalCp: 1, lastUpdate: 1 } },
		{
			fetch: async () => {
				fetches++;
				return { ok: false };
			},
		},
	);
	w.chrome.action.setBadgeText = async () => {
		throw new Error("No tab with id");
	};
	await w.send({ action: "FORCE_FETCH", url });
	await w.send({ action: "FORCE_FETCH", url });
	assert.equal(fetches, 4);
});
test("login HTML is reported as refresh failure without overwriting data", async () => {
	const w = await worker(
		{ tsp_servers: [url], [key]: { totalCp: 123, lastUpdate: 100 } },
		{
			fetch: async () => ({
				ok: true,
				url: url + "/login.php",
				text: async () => "<html>Login</html>",
			}),
		},
	);
	const result = await w.send({ action: "FORCE_FETCH", url });
	assert.equal(result.success, false);
	assert.equal(w.data[key].totalCp, 123);
	assert.equal(w.data[key].lastUpdate, 100);
});
test("planned celebrations never trigger a ready alarm", async () => {
	const w = await worker({
		tsp_servers: [url],
		tsp_last_viewed: url,
		[targetKey]: 2000,
		[key]: {
			totalCp: 1900,
			lastUpdate: Date.now(),
			actualDailyCp: 0,
			villages: [
				{ smallCel: true, townHall: 1, cpProduction: 200, timerSeconds: 1 },
			],
		},
	});
	assert.equal(w.notifications.size, 0);
});
