const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const script = fs.readFileSync(path.join(__dirname, '../extensions/OasisCalc/report-types.js'), 'utf8');
const host = 'ts8.x1.europe.travian.com';
const wait = ms => new Promise(r => setTimeout(r, ms));
const row = (id, type) => `<tr><td><img class="iReport iReport${type} " alt=""></td><td><a href="/report?id=${id}|ab12">r</a></td></tr>`;

function harness(stored, rows) {
  const dom = new JSDOM(`<html><body><div id="content"><table><tbody>${rows}</tbody></table></div></body></html>`,
    { url: `https://${host}/report`, runScripts: 'outside-only' });
  const local = { ...stored };
  let sets = 0;
  dom.window.chrome = { storage: { local: {
    get: async keys => Object.fromEntries(keys.filter(k => k in local).map(k => [k, local[k]])),
    set: v => { sets++; Object.assign(local, v); },
  } } };
  dom.window.eval(script);
  return { dom, local, sets: () => sets };
}

test('spy report types in the report list are stored by report id; other reports are not', async () => {
  const h = harness({ [`rt_${host}`]: { 5: 15 } }, row(100, 16) + row(101, 17) + row(102, 15) + row(103, 1) + row(104, 8));
  try {
    await wait(20);
    assert.deepEqual({ ...h.local[`rt_${host}`] }, { 5: 15, 100: 16, 101: 17, 102: 15 });
  } finally { h.dom.window.close(); }
});

test('nothing is written when every listed spy type is already stored', async () => {
  const h = harness({ [`rt_${host}`]: { 100: 16 } }, row(100, 16) + row(103, 1));
  try {
    await wait(20);
    assert.equal(h.sets(), 0);
  } finally { h.dom.window.close(); }
});
