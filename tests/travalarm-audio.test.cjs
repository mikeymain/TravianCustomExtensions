const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { root } = require('./helpers/travalarm-worker.cjs');
function audioHarness() {
  let now = 100000, listener, seq = 0;
  const timers = new Map(), audio = [];
  class Sound {
    constructor(url) { this.url = url; this.paused = true; this.plays = 0; audio.push(this); }
    play() { this.paused = false; this.plays++; return Promise.resolve(); }
    pause() { this.paused = true; }
    end() { this.paused = true; this.onended?.(); }
  }
  const context = vm.createContext({ Audio: Sound, console, location: { pathname: '/offscreen.html' },
    Date: { now: () => now },
    setTimeout(fn, ms) { const id = ++seq; timers.set(id, { fn, due: now + ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    chrome: { runtime: { getURL: x => x, async sendMessage() {}, onMessage: { addListener(fn) { listener = fn; } } } },
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'offscreen.js'), 'utf8'), context);
  const send = (events = [], active = ['a'], normal = false) => listener({ type: 'SYNC_SOUND', attackEvents: events, activeAttackIds: active, normal, volume: 80 });
  const advance = ms => { now += ms; for (const [id, t] of [...timers]) if (t.due <= now) { timers.delete(id); t.fn(); } };
  return { audio, send, advance, event: (id = 'a') => ({ id, expiresAt: now + 20000 }) };
}
test('attack plays once despite syncs and never repeats when clip ends', () => {
  const h = audioHarness(), a = h.event();
  h.send([a]); h.send([a]);
  assert.equal(h.audio[0]?.plays, 1);
  h.audio[0].end(); h.advance(10000); h.send([a]);
  assert.equal(h.audio[0].plays, 1);
});
test('dismissal stops playing and queued attacks', () => {
  const h = audioHarness(); h.send([h.event()]);
  h.send([h.event('b')], ['a', 'b']); h.send([], []);
  assert.ok(h.audio[0]?.paused); h.advance(10000);
  assert.equal(h.audio[0].plays, 1);
});
test('impact expires audio even without another worker message', () => {
  const h = audioHarness(); h.send([h.event()]); h.advance(20000);
  assert.ok(h.audio[0]?.paused);
});
test('attack preempts normal sound and normal resumes afterwards', () => {
  const h = audioHarness(); h.send([], [], true);
  const normal = h.audio.find(a => a.url === 'alarm.mp3');
  assert.equal(normal?.plays, 1);
  h.send([h.event()], ['a'], true);
  assert.ok(normal.paused);
  h.audio.find(a => a.url === 'attack.mp3').end();
  assert.equal(normal.plays, 2);
});
test('simultaneous attacks share one cue; a subsequent wave queues one cue', () => {
  const h = audioHarness();
  h.send([h.event(), h.event('b')], ['a', 'b']);
  h.send([h.event('c')], ['a', 'b', 'c']);
  assert.equal(h.audio[0]?.plays, 1);
  h.audio[0].end(); assert.equal(h.audio[0].plays, 2);
  h.audio[0].end(); h.advance(5000); assert.equal(h.audio[0].plays, 2);
});
