const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { DOMParser, parseHTML, CustomEvent } = require('linkedom');
const root = path.join(__dirname, '../extensions/OasisCalc');

function setup(html = '') {
  const { document } = parseHTML('<html><body><input id="_vpmode" value="GRID">' + html + '</body></html>');
  document.cookie = '';
  const timers = new Map();
  let timerId = 0;
  const writes = [];
  let read = async () => ({});
  const location = { hostname: 'ts6.x1.europe.travian.com', pathname: '/karte.php' };
  const context = vm.createContext({ document, DOMParser, CustomEvent, location, window: { location },
    chrome: { storage: { local: { get: (...a) => read(...a), set: async data => writes.push(data) } } },
    setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id),
    console,
  });
  for (const file of ['constants.js', 'utils.js', 'scanner.js', 'coverage.js', 'storage.js', 'analyzer.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  vm.runInContext('renderResults = () => {}; updateDBCount = () => {}; updateServerTypeBadge = () => {};', context);
  const run = code => vm.runInContext(code, context);
  return { run, document, writes, setRead: fn => { read = fn; }, flush: () => {
    const pending = [...timers.values()]; timers.clear(); pending.forEach(fn => fn());
  } };
}
const tile = (text, extra = {}) => ({ position: { x: 25, y: 56 }, title: '{k.fo}', text, ...extra });
const animals = '<table><tr><td><img class="unit u31"></td><td class="val">12</td></tr></table>';
function analyze(s, t) { s.run(`analyzeTiles(${JSON.stringify([t])})`); }

test('result lists hide unknown ages without deleting history and restore freshly scanned targets', () => {
  const s = setup();
  s.run(`resultsMap.set('25|56', {x:25,y:56,animals:[{id:31,count:12}]});
    resultsMap.set('26|56', {x:26,y:56,animals:[{id:31,count:12}],scannedAt:Date.now()-7200000});`);
  assert.equal(s.run('getSourceMap("GRID").has("25|56")'), false);
  assert.equal(s.run('getSourceMap("DB").has("25|56")'), false);
  assert.equal(s.run('getSourceMap("GRID").has("26|56")'), true);
  assert.equal(s.run('countResultsInRadius(25,56,30)'), 1);
  assert.equal(s.run('resultsMap.size'), 2);
  analyze(s, tile(animals));
  assert.equal(s.run('getSourceMap("GRID").size'), 2);
});

test('invalid and future timestamps are also hidden from targets', () => {
  const s = setup();
  s.run(`[null, 0, -1, NaN, Infinity, '123', Date.now()+60000].forEach((scannedAt,i) =>
    resultsMap.set(String(i), {x:i,y:56,animals:[{id:31,count:12}],scannedAt}));`);
  assert.equal(s.run('getSourceMap("GRID").size'), 0);
});

test('Update progress excludes unknown oases from the denominator without deleting them', () => {
  const s = setup('<input id="_vpcoords" value="25|56"><input id="_vpradius" value="50"><div id="_vpcov-fill"></div><span id="_vpcov-label"></span><div id="_vpcov-meter"></div>');
  s.run(fs.readFileSync(path.join(root, 'ui.js'), 'utf8'));
  s.document.getElementById('_vpmode').value = 'DB';
  s.run(`for (let x=0;x<34;x++) {
    knownOases.add(x+'|56');
    if (x<32) analyzeTiles([{position:{x,y:56},title:'{k.fo}',text:${JSON.stringify(animals)}}]);
  }
  resultsMap.set('32|56', {x:32,y:56,animals:[{id:31,count:12}]});
  updateCoverageDisplay();`);
  assert.equal(s.document.getElementById('_vpcov-label').textContent, '32/32 (100%) oases');
  assert.equal(s.run('getSourceMap().size'), 32);
  assert.equal(s.run('knownOases.size'), 34);
  assert.equal(s.run('resultsMap.has("32|56")'), true);
});

test('progress retains dated pending oases and confirmed empty or occupied observations', () => {
  const s = setup();
  analyze(s, tile(animals.replace('12', '0')));
  analyze(s, tile('', {position:{x:26,y:56}, title:'{k.bt}'}));
  s.run(`knownOases.add('27|56'); resultsMap.set('27|56', {x:27,y:56,animals:[{id:31,count:12}],scannedAt:Date.now()-7200000});
    knownOases.add('28|56');`);
  assert.equal(s.run('countKnownOasesInRadius(25,56,30)'), 3);
  assert.equal(s.run('countSessionOasesInRadius(25,56,30)'), 2);
  assert.equal(s.run('countKnownOasesInRadius(25,56,1)'), 2);
  s.run('knownOases.clear()');
  assert.equal(s.run('countSessionOasesInRadius(25,56,30)'), 0);
});

test('incomplete dated readings disappear from targets and both progress counts until refreshed', () => {
  const s = setup();
  analyze(s, tile(animals));
  analyze(s, tile('{k.animals} ?'));
  assert.equal(s.run('getSourceMap().size'), 0);
  assert.equal(s.run('countKnownOasesInRadius(25,56,30)'), 0);
  assert.equal(s.run('countSessionOasesInRadius(25,56,30)'), 0);
  assert.equal(s.run('resultsMap.get("25|56").animals[0].count'), 12);
  analyze(s, tile(animals));
  assert.equal(s.run('getSourceMap().size'), 1);
  assert.equal(s.run('countKnownOasesInRadius(25,56,30)'), 1);
  assert.equal(s.run('countSessionOasesInRadius(25,56,30)'), 1);
});

test('incomplete reads preserve the last known garrison and its timestamp', () => {
  const s = setup(); analyze(s, tile(animals));
  const first = s.run('resultsMap.get("25|56").scannedAt');
  analyze(s, tile('25% crop'));
  assert.equal(s.run('resultsMap.get("25|56")?.animals[0].count'), 12);
  assert.equal(s.run('resultsMap.get("25|56").scannedAt'), first);
  assert.equal(s.run('resultsMap.get("25|56").observationIncomplete'), true);
});
test('percent sign and a village name containing oasis do not identify an oasis', () => {
  const s = setup(); analyze(s, tile('Loyalty 100%', { title: 'Oasis town' }));
  assert.equal(s.run('knownOases.size'), 0);
});
test('animal parsing handles line breaks, extra classes, nested counts and bidi marks', () => {
  const s = setup(); analyze(s, tile('<table><tr><td><img class="u31 unit small"></td>\n<td class="val highlighted"><span>\u202d1,234\u202c</span></td></tr></table>'));
  assert.equal(s.run('resultsMap.get("25|56")?.animals[0].count'), 1234);
  assert.ok(s.run('resultsMap.get("25|56").scannedAt') > 0);
});
test('malformed animal rows preserve history instead of recording a partial garrison', () => {
  const s = setup(); analyze(s, tile(animals));
  analyze(s, tile(animals.replace('12', '?')));
  assert.equal(s.run('resultsMap.get("25|56")?.animals[0].count'), 12);
});
test('explicit zero animal rows clear the garrison', () => {
  const s = setup(); analyze(s, tile(animals)); analyze(s, tile(animals.replace('12', '0')));
  assert.equal(s.run('resultsMap.has("25|56")'), false);
});
test('owner profile links remove an occupied oasis even without English colon labels', () => {
  const s = setup(); analyze(s, tile(animals));
  analyze(s, tile('<a href="/profile/1509">Owner</a>'));
  assert.equal(s.run('resultsMap.has("25|56")'), false);
});
test('invalid coordinates and symbol-only entries never count as observed tiles', () => {
  const s = setup(); analyze(s, tile(animals, { position: { x: 'bad', y: 56 } }));
  analyze(s, { position: { x: 1, y: 2 }, symbols: [] });
  assert.equal(s.run('scannedKeys.size'), 0);
  assert.equal(s.run('knownOases.size'), 0);
});
test('extractor handles elements, nested tile records and empty siblings', () => {
  const s = setup();
  assert.equal(s.run(`extractTileArray(${JSON.stringify({ tiles: [], data: { elements: [null, { position: {x:25,y:56}, tile: { title:'{k.fo}', text:animals } }] } })}).length`), 1);
});
test('tribe detection parses the complete village object without reading nested foreign tribes', () => {
  const data = { village: { name: 'Long '.repeat(40), other: { tribeId: 2 }, tribeId: 3 } };
  const s = setup('<script>var data = ' + JSON.stringify(data) + ';</script>');
  assert.equal(s.run('detectTribe()'), 3);
});
test('five-tribe detection uses the same table as the regular server detection path', () => {
  const s = setup(); analyze(s, tile(animals, { tribeId: 6 }));
  assert.equal(s.run('TROOP_DATA === TROOP_DATA_REBALANCED'), true);
});
test('an occupied observation during storage loading cannot be resurrected from history', async () => {
  const s = setup(); let resolve;
  s.setRead(() => new Promise(r => { resolve = r; }));
  s.run('loadScanData()'); analyze(s, tile('', { uid: 1 }));
  resolve({ 'sc_ts6.x1.europe.travian.com': [['25|56', { x:25,y:56,animals:[{id:31,count:12}] }]] });
  await new Promise(r => setImmediate(r));
  assert.equal(s.run('resultsMap.has("25|56")'), false);
});
test('legacy results remain available but their age is explicitly unknown', async () => {
  const s = setup(); s.setRead(async () => ({ 'sc_ts6.x1.europe.travian.com': [['25|56', {x:25,y:56,animals:[{id:31,count:12}]}]] }));
  await s.run('loadScanData()'); await new Promise(r => setImmediate(r));
  assert.equal(s.run('resultsMap.size'), 1);
  assert.match(s.run('getObservationAge(resultsMap.get("25|56")).label'), /unknown/i);
});
test('startup keeps tiles already observed before the panel is created', () => {
  const s = setup(); analyze(s, tile(animals));
  s.run('applyServerTroopData = () => {}; _loadCoverage = () => {}; createUI = () => {};');
  s.run(fs.readFileSync(path.join(root, 'main.js'), 'utf8')); s.flush();
  assert.equal(s.run('resultsMap.size'), 1);
});

test('captured Travian tooltip markup keeps all four animal types', () => {
  const s = setup();
  const html = '{k.animals}<br />' + [[31,51],[33,35],[37,20],[39,11]].map(([id,n]) =>
    `<div class="inlineIcon tooltipUnit" title=""><i class="unit u${id}"></i><span class="value ">${n}</span></div><br />`).join('');
  analyze(s, tile(html));
  assert.equal(s.run('JSON.stringify(resultsMap.get("25|56").animals)'), JSON.stringify([{id:31,count:51},{id:33,count:35},{id:37,count:20},{id:39,count:11}]));
});
test('localized ownership tokens invalidate an old wild garrison', () => {
  const s = setup(); analyze(s, tile(animals));
  analyze(s, tile('{k.spieler} Owner<br />{k.allianz} Alliance'));
  assert.equal(s.run('resultsMap.has("25|56")'), false);
});

test('current Europe 6 occupied-oasis title token invalidates old animals', () => {
  const s = setup(); analyze(s, tile(animals));
  analyze(s, tile('', { title: '{k.bt}' }));
  assert.equal(s.run('resultsMap.has("25|56")'), false);
});

test('live village structure supports data-did, placeholder links and bidi coordinates', () => {
  const s = setup('<div id="sidebarBoxVillageList"><div class="listEntry village active" data-did="24916"><a href="#"><span class="name">v55</span></a><span class="coordinatesGrid"><span class="coordinateX">(\u202d25\u202c</span><span class="coordinatePipe">|</span><span class="coordinateY">\u202d56\u202c)</span></span></div></div>');
  s.run(fs.readFileSync(path.join(root, 'ui.js'), 'utf8'));
  assert.equal(s.run('getVillages()[0]?.did'), '24916');
  assert.equal(s.run('getVillages()[0]?.x'), 25);
  assert.equal(s.run('getVillages()[0]?.y'), 56);
});
test('unknown reads do not count as successfully refreshed oases', () => {
  const s = setup(); analyze(s, tile('25% crop'));
  assert.equal(s.run('sessionScannedOases.size'), 0);
});
test('coverage stores separate nearby coordinates and merges newer observations', async () => {
  const s = setup(); let resolve;
  s.setRead(() => new Promise(r => { resolve = r; })); s.run('_loadCoverage()');
  s.run('_markCovered(25,56); _markCovered(26,56)');
  resolve({'cv2_ts6.x1.europe.travian.com': [['25|56',1]]});
  await new Promise(r => setImmediate(r));
  assert.equal(s.run('_covGrid.size'), 2);
  assert.ok(s.run('_covGrid.get("25|56")') > 1);
});
test('buffered tiles obey restored Update mode instead of early default Discovery mode', () => {
  const s = setup();
  s.run(fs.readFileSync(path.join(root, 'bridge.js'), 'utf8'));
  s.run(`receiveTileData(${JSON.stringify({tiles:[tile(animals)]})})`);
  assert.equal(s.run('knownOases.size'), 0);
  s.document.getElementById('_vpmode').value = 'DB';
  s.run('updateCoverageDisplay = () => {}; flushPendingTiles()');
  assert.equal(s.run('knownOases.size'), 0);
});
test('stale and unknown ages never claim freshness', () => {
  const s = setup();
  assert.equal(s.run('getObservationAge({scannedAt: 1000}, 601000).stale'), true);
  assert.equal(s.run('getObservationAge({scannedAt: 1000}, 2000).label'), '');
  assert.equal(s.run('getObservationAge({scannedAt: 3000}, 2000).stale'), true);
});
test('village detection supports the current capital-L sidebar ID', () => {
  const s = setup('<div id="sidebarBoxVillageList"><div class="listEntry active"><a href="/dorf1.php?newdid=24916"><span class="name">v55</span></a><span class="coordinatesGrid"><span class="coordinateX">25</span><span class="coordinateY">56</span></span></div></div>');
  s.run(fs.readFileSync(path.join(root, 'ui.js'), 'utf8'));
  assert.equal(s.run('getVillages()[0]?.did'), '24916');
});
test('age labels update in place as time passes without rebuilding the result rows', () => {
  const s = setup('<span class="_vpage" data-scanned-at="1000" data-incomplete="0">Just scanned</span>');
  s.run('refreshObservationAges(2000)');
  assert.equal(s.document.querySelector('._vpage').textContent, '');
  s.run('refreshObservationAges(601000)');
  assert.equal(s.document.querySelector('._vpage').textContent, '10m old');
  assert.ok(s.document.querySelector('._vpage').classList.contains('_vphp-mid'));
});
test('page bridge retains original API callbacks and forwards map data through the receiver', () => {
  const s = setup();
  s.run(fs.readFileSync(path.join(root, 'bridge.js'), 'utf8'));
  s.run(`var calls = []; var Travian = window.Travian = {api:function(endpoint, opts) { calls.push(opts); return 42; }};`);
  s.run(fs.readFileSync(path.join(root, 'page-bridge.js'), 'utf8'));
  s.run('var callbackArgs = []; var opts = {success:function(data) { callbackArgs.push(data); return 7; }};');
  assert.equal(s.run('Travian.api("map/position", opts)'), 42);
  assert.equal(s.run('calls[0] === opts'), false);
  assert.equal(s.run(`calls[0].success(${JSON.stringify({tiles:[tile(animals)]})})`), 7);
  assert.equal(s.run('callbackArgs.length'), 1);
  assert.equal(s.run('_pendingTileBatches.length'), 1);
  s.run('updateCoverageDisplay = () => {}; flushPendingTiles()');
  assert.equal(s.run('resultsMap.get("25|56").animals[0].count'), 12);
});
test('ambiguous multi-animal rows never replace a known garrison with wrong counts', () => {
  const s = setup(); analyze(s, tile(animals));
  analyze(s, tile('<tr><td><i class="unit u31"></i><span class="val">7</span></td><td><i class="unit u32"></i><span class="val">20</span></td></tr>'));
  assert.equal(s.run('resultsMap.get("25|56").animals[0].count'), 12);
});
test('discovery merges and persists early results after asynchronous storage restoration', async () => {
  const s = setup(); analyze(s, tile(animals));
  s.setRead(async () => ({ 'sc_ts6.x1.europe.travian.com': [['26|56',{x:26,y:56,animals:[{id:32,count:9}]}]] }));
  await s.run('loadScanData()'); s.flush(); await new Promise(r => setImmediate(r));
  const stored = s.writes.find(w => w['sc_ts6.x1.europe.travian.com']);
  assert.equal(stored['sc_ts6.x1.europe.travian.com'].length, 2);
});
test('saving keeps a fresher scan another tab stored and drops oases resolved here', async () => {
  const s = setup(); analyze(s, tile(animals));
  s.setRead(async () => ({ 'sc_ts6.x1.europe.travian.com': [
    ['25|56', { x: 25, y: 56, animals: [{ id: 31, count: 99 }], scannedAt: Date.now() + 60000 }],
    ['27|56', { x: 27, y: 56, animals: [{ id: 32, count: 4 }], scannedAt: 1 }]] }));
  s.run('_scanLoaded = true; resolvedOases.add("27|56")'); s.run('saveScanData()'); s.flush();
  await new Promise(r => setImmediate(r));
  const saved = new Map(s.writes.at(-1)['sc_ts6.x1.europe.travian.com']);
  assert.equal(saved.get('25|56').animals[0].count, 99);
  assert.equal(saved.has('27|56'), false);
});
test('oasis bonuses are saved per map response, merged into storage, without a debounce', async () => {
  const s = setup();
  const key = 'ob_ts6.x1.europe.travian.com';
  // Reads see the latest write, like real storage.
  s.setRead(async () => ({ [key]: s.writes.filter(w => w[key]).at(-1)?.[key] ?? { '1|1': '2:25' } }));
  const bonusWrites = () => s.writes.filter(w => w[key]).map(w => ({ ...w[key] }));
  analyze(s, tile('{a:r1} {a.r1} ‭25%‬<br />{a:r4} {a.r4} 25%<br />{k.animals}' + animals));
  analyze(s, tile('{a:r4} {a.r4} 50%<br />{k.spieler} X', { position: { x: 26, y: 56 }, title: '{k.bt}' }));
  analyze(s, tile('{a:r1} {a.r1} 4<br />{a:r4} {a.r4} 6', { position: { x: 27, y: 56 }, title: '{k.vt} {k.f1}' }));
  // No timer flush needed: each response is written as soon as storage answers.
  await s.run('_bonusWrite');
  assert.deepEqual(bonusWrites(), [
    { '1|1': '2:25', '25|56': '1:25,4:25' },
    // Chained after the first write, so neither response drops the other's finds.
    { '1|1': '2:25', '25|56': '1:25,4:25', '26|56': '4:50' },
  ]);
  analyze(s, tile('{a:r1} {a.r1} 25%<br />{a:r4} {a.r4} 25%' + animals));
  await s.run('_bonusWrite');
  assert.equal(bonusWrites().length, 2, 'an already-saved bonus is not written again');
});

// Real Europe free-oasis tooltips (2026-11-11): an empty oasis keeps the full
// tooltip (coordinates, distance, bonus, last raid) but has no {k.animals} section.
const fullTooltip = body => '\u202d<span class="coordinates coordinatesWrapper"><span class="coordinateX">(25</span>' +
  '<span class="coordinatePipe">|</span><span class="coordinateY">56)</span></span>\u202c' +
  '<span class="tileDistance">{k.distance} [[DISTANCE]]</span><br />{a:r2} {a.r2} 25%<br />' + body +
  '{b:ri1} 10.11.26, 13:44 {b.ri1}<br />{b:bi1} 13/75';
const liveAnimals = '{k.animals}<br /><div class="inlineIcon tooltipUnit" title=""><i class="unit u31"></i><span class="value ">7</span></div><br />';
test('a full free-oasis tooltip without an animals section clears the garrison', () => {
  const s = setup(); analyze(s, tile(fullTooltip(liveAnimals)));
  assert.equal(s.run('resultsMap.get("25|56")?.animals[0].count'), 7);
  analyze(s, tile(fullTooltip('')));
  assert.equal(s.run('resultsMap.has("25|56")'), false);
  assert.equal(s.run('knownOases.has("25|56")'), true);
});
test('a tooltip with an animals header but no readable units stays unknown', () => {
  const s = setup(); analyze(s, tile(fullTooltip(liveAnimals)));
  analyze(s, tile(fullTooltip('{k.animals} ?<br />')));
  assert.equal(s.run('resultsMap.get("25|56")?.animals[0].count'), 7);
});
test('a bonus-only or empty tile without the full tooltip stays unknown', () => {
  const s = setup(); analyze(s, tile(fullTooltip(liveAnimals)));
  analyze(s, tile('{a:r2} {a.r2} 25%'));
  analyze(s, tile(''));
  assert.equal(s.run('resultsMap.get("25|56")?.animals[0].count'), 7);
});
