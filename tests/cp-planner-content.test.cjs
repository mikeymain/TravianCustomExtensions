const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");
const root = path.resolve(__dirname, "../extensions/NextSettlementCalc");
async function load(html) {
	let now = 1800000000000;
	const sent = [],
		listeners = [];
	const FakeDate = class extends Date {
		static now() {
			return now;
		}
	};
	const parsed = new JSDOM(html).window.document;
	const document = {
		readyState: "complete",
		documentElement: parsed.documentElement,
		scripts: parsed.scripts,
		getElementById: (id) => parsed.getElementById(id),
		addEventListener() {},
		querySelector() {
			return null;
		},
		querySelectorAll() {
			return [];
		},
	};
	const url = "https://ts12.x1.international.travian.com";
	const chrome = {
		runtime: {
			getURL: (x) => x,
			onMessage: { addListener: (fn) => listeners.push(fn) },
			async sendMessage(msg) {
				sent.push(msg);
				return { success: true, play: false };
			},
		},
		storage: {
			local: {
				async get() {
					return {};
				},
				async set() {},
			},
		},
	};
	const context = vm.createContext({
		chrome,
		Date: FakeDate,
		URL,
		console,
		setTimeout,
		clearTimeout,
		performance: { timeOrigin: now },
		document,
		window: {
			location: { href: url, origin: url, host: new URL(url).host },
			addEventListener() {},
		},
	});
	for (const file of ["shared.js", "data.js", "content.js"])
		vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context);
	const flush = async () => {
		for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
	};
	await flush();
	return {
		sent,
		document,
		advance: (ms) => (now += ms),
		rescan: () =>
			new Promise((resolve) =>
				listeners.forEach((fn) => fn({ action: "RESCAN" }, {}, resolve)),
			),
	};
}
test("content scan captures live CP and cooldown using the same parser", async () => {
	const page = await load(
		'<table id="culture_points"><tr class="hl"><td class="vil"><a href="?newdid=1">v</a></td><td class="cps">159</td><td class="cel"><span class="timer" value="300">0:05:00</span></td></tr></table><script>{"culturalPointsOverview":{"usedSlots":1,"cpProducedForNextSlot":991,"cpProductionTotal":159}}</script>',
	);
	const scan = page.sent.find((m) => m.action === "SAVE_SCAN")?.scan;
	assert.equal(scan?.totalCp, 991);
	assert.equal(scan.villages[0].cooldownEndsAt, 1800000300000);
});
test("rescanning unchanged embedded CP does not refresh its observation timestamp", async () => {
	const page = await load(
		'<script>{"culturalPointsOverview":{"usedSlots":1,"cpProducedForNextSlot":991,"cpProductionTotal":159}}</script>',
	);
	page.advance(600000);
	const response = await page.rescan();
	const scan = page.sent.filter((m) => m.action === "SAVE_SCAN").at(-1)?.scan;
	assert.equal(scan?.observedAt, 1800000000000);
	assert.equal(response.freshCp, false);
});
test("empty content scans allow the worker to fetch a useful page", async () => {
	const page = await load("<html>Login</html>");
	const response = await page.rescan();
	assert.equal(response.success, false);
	assert.equal(page.sent.filter((m) => m.action === "SAVE_SCAN").length, 0);
});
