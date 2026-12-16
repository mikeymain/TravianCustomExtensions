const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../../extensions/travAlarm');
function event() {
  const listeners = [];
  return { addListener(fn) { listeners.push(fn); }, emit(...args) { return listeners.map(fn => fn(...args)); } };
}
async function worker(initial = {}, options = {}) {
  let now = options.now || new Date('2026-09-26T12:00:00Z').getTime();
  const data = structuredClone(initial), messages = [], timers = new Map();
  const NativeDate = Date;
  class Clock extends NativeDate { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } }
  let release;
  const loaded = options.cold ? new Promise(resolve => { release = resolve; }) : Promise.resolve();
  const chrome = {
    runtime: { onMessage: event(), onMessageExternal: event(), onInstalled: event(), onStartup: event(), async sendMessage(msg) { messages.push(structuredClone(msg)); } },
    storage: { local: { async get() { await loaded; return structuredClone(data); }, async set(value) { Object.assign(data, structuredClone(value)); } } },
    alarms: { onAlarm: event(), get(name, cb) { cb(timers.get(name)); }, create(name, value) { timers.set(name, value); }, async clear(name) { timers.delete(name); } },
    contextMenus: { create() {}, onClicked: event() },
    offscreen: { async createDocument() { if (options.audioGate) await options.audioGate; } }, tabs: { async sendMessage() {} },
  };
  const context = vm.createContext({ chrome, console, Date: Clock, structuredClone, setTimeout() { return 1; }, clearTimeout() {} });
  context.importScripts = (...files) => files.forEach(file => vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file }));
  vm.runInContext(fs.readFileSync(path.join(root, 'background.js'), 'utf8'), context);
  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
  const send = async msg => { chrome.runtime.onMessage.emit(msg, { tab: { id: 1 } }, () => {}); await flush(); };
  const tick = async ms => { now += ms; chrome.alarms.onAlarm.emit({ name: '_w4tick' }); await flush(); };
  if (!options.cold) await flush();
  const sendExternal = async (msg, sender = { id: 'qolextensionid' }) => {
    let reply;
    chrome.runtime.onMessageExternal.emit(msg, sender, r => { reply = r; });
    await flush();
    return reply;
  };
  return { data, messages, timers, send, sendExternal, tick, flush, release, now: () => now, context };
}
function observation(now, phase = 'detected', extra = {}) {
  const impactAt = now + 120000;
  const time = new Date(impactAt).toTimeString().slice(0, 8);
  return { name: `${phase === 'detected' ? '🚨 Attack on Home' : '⚠️ Attack Imminent: Enemy attacks Home'} @ ${time} [s1]`, customType: 'attack', delay: phase === 'detected' ? 0 : 100000, attackPhase: phase, attackScope: 's1|42|Enemy attacks Home', impactAt, dueAt: phase === 'detected' ? now : impactAt - 20000, ...extra };
}
function attackEvents(w) { return w.messages.flatMap(m => m.attackEvents || []); }
module.exports = { worker, observation, attackEvents, root };
