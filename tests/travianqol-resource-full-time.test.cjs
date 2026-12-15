// Stock-bar tooltip countdown with trade routes: the label follows the net
// production direction. Markup is a reduced copy of the dorf1 stock bar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'TravianQoL');
const FILES = ['lib/registry.js', 'features/trade-route-production/core.js', 'features/resource-full-time/index.js'];
const HOST = 'ts1.x1.europe.travian.com';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Crop: game net production 174, stock 450, granary 7800. Route sends crop in.
function harness(cropPerDay, tooltipLine) {
	const dom = new JSDOM(`<html><body>
		<div class="villageList"><div class="listEntry active" data-did="200"></div></div>
		<div id="stockBar">
			<div class="granary"><div class="capacity"><div class="value">7,800</div></div></div>
			<a class="stockBarButton" id="crop"><div class="value" id="l4">450</div></a>
		</div>
		<table id="production"><tbody>
			<tr><td class="num">175</td></tr><tr><td class="num">270</td></tr>
			<tr><td class="num">175</td></tr><tr><td class="num">174</td></tr>
		</tbody></table>
		<div id="tippy-1"><div class="tippy-content"><div>Crop</div>${tooltipLine}</div></div>
	</body></html>`, { url: `https://${HOST}/dorf1.php`, runScripts: 'outside-only', pretendToBeVisual: true });
	const w = dom.window;
	const routes = { 100: { targets: { 200: { perDay: [0, 0, 0, cropPerDay] } } } };
	const local = { [`travianQoL.tradeRoutes.${HOST}`]: routes };
	w.chrome = {
		storage: {
			sync: { get: (k, cb) => cb({}) },
			local: { get: (k, cb) => cb({ [k]: local[k] }) },
			onChanged: { addListener() {}, removeListener() {} },
		},
		runtime: {},
	};
	for (const f of FILES) w.eval(fs.readFileSync(path.join(dir, f), 'utf8'));
	w.TravianQoLTradeRoutes.apply(routes);
	w.TravianQoL.features.find((f) => f.id === 'resource-full-time').init();
	return w;
}

async function open(w) {
	w.document.getElementById('crop').setAttribute('aria-describedby', 'tippy-1');
	await wait(50);
	return w.document.querySelector('.tippy-content').textContent;
}

test('positive net crop turns "Empty in" into "Full in" with time to full', async () => {
	// 174 + 189 = 363/h; (7800 - 450) / 363 h = 20:14:52.
	const w = harness(189 * 24, '<div class="red">Empty in: <span class="timer">20:14:53</span></div>');
	const text = await open(w);
	assert.match(text, /Full in: 20:14:5\d \(at /);
	assert.doesNotMatch(text, /Empty in/);
	assert.ok(w.document.querySelector('.tippy-content .red'), 'game red styling kept');
});

test('label and duration in one text node', async () => {
	const w = harness(189 * 24, '<div class="red">Empty in: 20:14:53</div>');
	assert.match(await open(w), /Full in: 20:14:5\d \(at /);
});

test('negative net crop keeps "Empty in"', async () => {
	// 174 - 200 = -26/h; 450 / 26 h = 17:18:28.
	const w = harness(-200 * 24, '<div>Full in: <span>42:14:00</span></div>');
	assert.match(await open(w), /Empty in: 17:18:2\d \(at /);
});
