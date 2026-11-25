const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'extensions', 'TravianRankTracker', 'background.js'), 'utf8');

function load(scheme = 'chrome-extension:') {
  const listeners = [], sent = [];
  const chrome = { runtime: {
    id: 'self',
    getURL: () => `${scheme}//self/`,
    onMessage: { addListener: fn => listeners.push(fn) },
    sendMessage: async (...args) => { sent.push(args); },
  } };
  vm.runInNewContext(src, { chrome });
  return { emit: (msg, sender) => listeners.forEach(fn => fn(msg, sender)), sent };
}

const msg = { type: 'RT_RAID_INCOME', origin: 'https://ts1.x1.example.travian.com', perHour: 800, updatedAt: 1 };

test('forwards raid income from its own content script to TravAlarm', () => {
  const bg = load();
  bg.emit(msg, { id: 'self', tab: { id: 3 } });
  assert.deepEqual(JSON.parse(JSON.stringify(bg.sent)), [['ebkjalailcfpfhddfnlapiadnllnncch', { type: 'RAID_INCOME', origin: msg.origin, perHour: 800, updatedAt: 1 }]]);
});

test('uses the Firefox TravAlarm ID on Firefox', () => {
  const bg = load('moz-extension:');
  bg.emit(msg, { id: 'self', tab: { id: 3 } });
  assert.equal(bg.sent[0][0], 'travalarm@travian-extensions.mikeymain');
});

test('ignores other senders and message types', () => {
  const bg = load();
  bg.emit(msg, { id: 'other', tab: { id: 3 } });
  bg.emit(msg, { id: 'self' });
  bg.emit({ ...msg, type: 'X' }, { id: 'self', tab: { id: 3 } });
  assert.equal(bg.sent.length, 0);
});
