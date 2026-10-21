const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const dir = path.join(__dirname, '..', 'extensions', 'FarmListRequirements');
const wait = ms => new Promise(r => setTimeout(r, ms));

function popup({ villageTroops, villages }) {
  const html = fs.readFileSync(path.join(dir, 'popup.html'), 'utf8').replace(/<script[^>]*><\/script>/g, '');
  const dom = new JSDOM(html, { url: 'chrome-extension://x/popup.html', runScripts: 'outside-only' });
  const w = dom.window;
  const alerts = [];
  w.alert = m => alerts.push(m);
  w.chrome = {
    storage: { local: { get: async () => ({ villageTroops }), set: async () => {} } },
    tabs: { query: async () => [{ id: 1, url: 'https://ts1.x1.europe.travian.com/build.php?gid=16&tt=99' }] },
    scripting: { executeScript: async () => [{ result: { villages } }] },
  };
  vm.runInContext(fs.readFileSync(path.join(dir, 'popup.js'), 'utf8'), dom.getInternalVMContext());
  const click = id => w.document.getElementById(id).click();
  const results = () => w.document.getElementById('village-results-container').textContent;
  return { w, ctx: dom.getInternalVMContext(), alerts, click, results, close: () => w.close() };
}

const villages = { Home: { targets: [{ rtt: 3600, units: { '1-2': 10 } }], maxRttSeconds: 3600 } };

test('a scanned village with none of a unit is short, not given the fallback pool', async () => {
  const h = popup({ villageTroops: { Home: { '1-1': 500 } }, villages });
  try {
    h.w.document.getElementById('avail-troops').value = '10000';
    h.click('calc-interval-btn');
    await wait(30);
    assert.match(h.results(), /Need more .* just for 1 wave/);
  } finally { h.close(); }
});

test('a negative or non-numeric interval is rejected', async () => {
  const h = popup({ villageTroops: {}, villages });
  try {
    h.w.document.getElementById('i-mins').value = '-5';
    h.w.document.getElementById('i-secs').value = '0';
    h.click('calc-troops-btn');
    await wait(30);
    assert.deepEqual(h.alerts, ['Please enter a valid interval.']);
  } finally { h.close(); }
});

test('a scan where every village has 0 troops clears the old cached counts', async () => {
  const dom = new JSDOM(`<html><body><table><thead><tr><th>Village</th><th class="unit"><img class="unit u1"></th></tr></thead>
    <tbody><tr><td class="villageName">Home</td><td>0</td></tr></tbody></table></body></html>`,
  { url: 'https://ts1.x1.europe.travian.com/village/statistics/troops', runScripts: 'outside-only' });
  const saved = [];
  dom.window.chrome = { storage: { local: {
    get: async () => ({ villageTroops: { Home: { '1-1': 500 } } }),
    set: async o => saved.push(JSON.parse(JSON.stringify(o))),
  } } };
  vm.runInContext(fs.readFileSync(path.join(dir, 'scanner.js'), 'utf8'), dom.getInternalVMContext());
  await wait(20);
  assert.deepEqual(saved, [{ villageTroops: { Home: {} } }]);
  dom.window.close();
});

test('troops with an unrecognised unit icon are left out and reported', async () => {
  const slot = `<table><tr class="slot"><td><input type="checkbox" name="selectOne"></td>
    <td class="distance"><span>5</span></td><td class="troops"><div>
      <span><i class="unit_small tribe1 t1"></i><span class="value">10</span></span>
      <span><i class="unit_small heroIcon"></i><span class="value">1</span></span>
    </div></td></tr></table>`;
  const h = popup({ villageTroops: {}, villages });
  try {
    h.w.document.body.insertAdjacentHTML('beforeend', slot);
    const res = JSON.parse(JSON.stringify(vm.runInContext('readConvoyData(1, 0)', h.ctx)));
    assert.equal(res.skippedUnits, 1);
    const units = Object.values(res.villages)[0].targets[0].units;
    assert.deepEqual(units, { '1-1': 10 });
  } finally { h.close(); }
});
