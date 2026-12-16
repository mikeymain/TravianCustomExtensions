const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '../extensions/OasisCalc');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const ids = (src, name) => {
  const m = src.match(new RegExp(`${name}\\s*=\\s*\\[([\\s\\S]*?)\\]`));
  assert.ok(m, `${name} not found`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
};

test('every panel input that saves settings on edit is also restored on load', () => {
  const saved = new Set(ids(read('storage.js'), 'const SETTING_FIELDS'));
  const edited = ids(read('ui.js'), 'const settingIds');
  assert.deepEqual(edited.filter((id) => !saved.has(id)), []);
});
