const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const vm = require('node:vm');
const { root } = require('./helpers/travalarm-worker.cjs');

function harness(cls, body) {
  const dom = new JSDOM(`<div id="build" class="${cls}">${body}</div>`, {
    url: 'https://s1.travian.com/build.php?id=27&gid=22',
    runScripts: 'outside-only',
  });
  const w = dom.window, messages = [];
  w.chrome = { runtime: { sendMessage: async m => { messages.push(m); } } };
  const ctx = dom.getInternalVMContext();
  vm.runInContext(fs.readFileSync(path.join(root, 'state.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'scanners.js'), 'utf8'), ctx);
  return { w, messages, close() { w.close(); } };
}

const queue = seconds => `<table class="under_progress"><tbody><tr><td class="desc">Swordsman</td><td class="dur"><span class="timer" counting="down" value="${seconds}"></span></td></tr></tbody></table>`;
// Resource-shortage timer on the same page must not be read as the research queue.
const blocked = '<div class="upgradeBlocked"><span class="timer" counting="down" value="8159"></span></div>';

test('academy queue emits a research alarm from the longest timer', () => {
  const h = harness('gid22 level10', blocked + queue(600) + queue(1800));
  try {
    h.w.scanResearch('v1');
    const b = h.messages.find(m => m.type === 'REFRESH_ALARMS').buildings[0];
    assert.match(b.name, /^🎓 Academy: Swordsman \(v1\)/);
    assert.equal(b.delay, 1800000);
    assert.equal(b.customType, 'research');
  } finally { h.close(); }
});

test('smithy queue emits an upgrade alarm', () => {
  const h = harness('gid13 level3', queue(300));
  try {
    h.w.scanResearch('v1');
    assert.match(h.messages[0].buildings[0].name, /^🎓 Smithy: Swordsman \(v1\)/);
  } finally { h.close(); }
});

test('no queue sends no alarm and ignores the resource timer', () => {
  const h = harness('gid22 level10', blocked);
  try {
    h.w.scanResearch('v1');
    assert.equal(h.messages.filter(m => m.type === 'REFRESH_ALARMS').length, 0);
  } finally { h.close(); }
});

test('other buildings are ignored', () => {
  const h = harness('gid19 level5', queue(300));
  try {
    h.w.scanResearch('v1');
    assert.equal(h.messages.length, 0);
  } finally { h.close(); }
});

const smithyRow = (unit, level, seconds) => `<table class="under_progress"><tbody><tr><td class="desc"><img class="unit u1" alt="${unit}">${unit} <span class="level">Level ${level}</span></td><td class="dur"><span class="timer" counting="down" value="${seconds}"></span></td></tr></tbody></table>`;

test('smithy alarm names each unit and its target level', () => {
  const h = harness('gid13 level10', smithyRow('Legionnaire', 4, 300) + smithyRow('Praetorian', 2, 900));
  try {
    h.w.scanResearch('v1');
    const b = h.messages.find(m => m.type === 'REFRESH_ALARMS').buildings[0];
    assert.match(b.name, /^🎓 Smithy: Legionnaire lvl 4, Praetorian lvl 2 \(v1\)/);
    assert.equal(b.delay, 900000);
  } finally { h.close(); }
});

test('academy alarm names the unit without a level', () => {
  const h = harness('gid22 level10', smithyRow('Imperian', 1, 600).replace(/<span class="level">.*?<\/span>/, ''));
  try {
    h.w.scanResearch('v1');
    assert.match(h.messages[0].buildings[0].name, /^🎓 Academy: Imperian \(v1\)/);
  } finally { h.close(); }
});
