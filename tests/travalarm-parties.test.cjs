const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const vm = require('node:vm');
const { root } = require('./helpers/travalarm-worker.cjs');

function harness(cls, body, alarms = []) {
  const dom = new JSDOM(`<div id="build" class="${cls}">${body}</div>`, {
    url: 'https://s1.travian.com/build.php?id=31&gid=24',
    runScripts: 'outside-only',
  });
  const w = dom.window, messages = [];
  w.chrome = { runtime: { sendMessage: async m => { messages.push(m); } } };
  const ctx = dom.getInternalVMContext();
  vm.runInContext(fs.readFileSync(path.join(root, 'state.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'scanners.js'), 'utf8'), ctx);
  vm.runInContext(`currentAlarms = ${JSON.stringify(alarms)};`, ctx);
  return { w, ctx, messages, close() { w.close(); } };
}

const row = seconds => `<tr><td class="desc">Small celebration</td><td class="dur"><span class="timer" counting="down" value="${seconds}"></span></td><td class="fin">13:33</td></tr>`;
const queue = (...secs) => `<table class="under_progress"><tbody>${secs.map(row).join('')}</tbody></table>`;
// The Town Hall also has a hidden timer outside the party table.
const hidden = '<span class="hide"><span class="timer" counting="down" value="23502"></span></span>';

test('town hall emits the total and each party end', () => {
  const h = harness('gid24 level1', hidden + queue(4400, 90801));
  try {
    const before = Date.now();
    h.w.scanTownHall('misery');
    const b = h.messages.find(m => m.type === 'REFRESH_ALARMS').buildings[0];
    assert.match(b.name, /^🎉 Celebrations Ends In \| misery /);
    assert.equal(b.customType, 'culture');
    assert.equal(b.delay, 90801000);
    assert.equal(b.partyEnds.length, 2);
    assert.ok(b.partyEnds[0] - before >= 4400000 && b.partyEnds[0] - before < 4401000);
    assert.equal(b.partyEnds[1] - b.partyEnds[0], (90801 - 4400) * 1000);
  } finally { h.close(); }
});

test('town hall without a party drops the village future alarm', () => {
  const h = harness('gid24 level1', hidden);
  try {
    const name = vm.runInContext('`🎉 Celebrations Ends In | misery ${serverTag}`', h.ctx);
    vm.runInContext(`currentAlarms = [{ id: 'a1', name: ${JSON.stringify(name)}, scheduledTime: Date.now() + 3600000 }];`, h.ctx);
    h.w.scanTownHall('misery');
    assert.deepEqual(h.messages.map(m => m.type), ['DELETE_ALARM']);
  } finally { h.close(); }
});

test('other buildings are ignored', () => {
  const h = harness('gid22 level10', queue(300));
  try {
    h.w.scanTownHall('misery');
    assert.equal(h.messages.length, 0);
  } finally { h.close(); }
});

function partyHelpers() {
  const src = fs.readFileSync(path.join(root, 'ui.js'), 'utf8');
  const start = src.indexOf('const PARTY_END_TOLERANCE_MS');
  const end = src.indexOf('function updatePartyLine');
  const ctx = vm.createContext({});
  vm.runInContext(src.slice(start, end), ctx);
  return ctx;
}

test('pending party ends drop finished parties', () => {
  const { pendingPartyEnds } = partyHelpers();
  const now = 1000000;
  const a = { scheduledTime: now + 90000000, partyEnds: [now - 5000, now + 4000000, now + 90000000] };
  assert.deepEqual([...pendingPartyEnds(a, now)], [now + 4000000, now + 90000000]);
});

test('party ends are ignored once the alarm end moved', () => {
  const { pendingPartyEnds } = partyHelpers();
  const now = 1000000;
  const a = { scheduledTime: now + 200000000, partyEnds: [now + 4000000, now + 90000000] };
  assert.equal(pendingPartyEnds(a, now).length, 0);
  assert.equal(pendingPartyEnds({ scheduledTime: now }, now).length, 0);
});
