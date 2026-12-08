const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const F = require('./helpers/auction-fixtures.cjs');

const CORE = path.join(__dirname, '..', 'extensions', 'TravianQoL', 'features', 'auction-house', 'core.js');
const NOW = new Date(2026, 11, 8, 12, 0, 0).getTime();
const DEC_7_1845 = new Date(2026, 11, 7, 18, 45).getTime();

function loadCore() {
  const ctx = {};
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(CORE, 'utf8'), ctx, { filename: CORE });
  return ctx.TravianQoLAuction;
}

// Objects made inside the vm context have another prototype, so compare as plain JSON.
const plain = (value) => JSON.parse(JSON.stringify(value));

function rowsFrom(rowHtml) {
  const doc = new JSDOM(`<!doctype html><table><tbody>${rowHtml.join('')}</tbody></table>`).window.document;
  return Array.from(doc.querySelectorAll('tbody tr'));
}

function pageFrom(html) {
  return new JSDOM(`<!doctype html><body>${html}</body>`).window.document;
}

test('parseDuration reads H:M:S, hours over 24 and D:H:M:S', () => {
  const C = loadCore();
  assert.equal(C.parseDuration('01:12:05'), 4325);
  assert.equal(C.parseDuration('26:00:00'), 93600);
  assert.equal(C.parseDuration('1:02:03:04'), 93784);
  assert.equal(C.parseDuration('00:00:02'), 2);
});

test('parseDuration returns null for junk', () => {
  const C = loadCore();
  for (const value of ['', 'Finished', 'junk', '12:05', '01:75:00', '1:24:00:00', null]) {
    assert.equal(C.parseDuration(value), null, String(value));
  }
});

test('parseQty finds (xN) and defaults to 1', () => {
  const C = loadCore();
  assert.equal(C.parseQty('Ointment (x10)'), 10);
  assert.equal(C.parseQty('(x5)'), 5);
  assert.equal(C.parseQty('Ointment'), 1);
  assert.equal(C.parseQty(null), 1);
});

test('num keeps digits only and returns null without digits', () => {
  const C = loadCore();
  assert.equal(C.num('1.556'), 1556);
  assert.equal(C.num('22 Bids'), 22);
  assert.equal(C.num('169 Auctions'), 169);
  assert.equal(C.num('Finished'), null);
  assert.equal(C.num(''), null);
  assert.equal(C.num(null), null);
});

test('parseSoldDate uses the year of now', () => {
  const C = loadCore();
  assert.equal(C.parseSoldDate('07.12, 18:45', NOW), DEC_7_1845);
});

test('parseSoldDate moves to the previous year when the date is over a day ahead', () => {
  const C = loadCore();
  const jan2 = new Date(2027, 0, 2, 9, 0).getTime();
  assert.equal(C.parseSoldDate('07.12, 18:45', jan2), DEC_7_1845);
});

test('parseSoldDate returns null for junk', () => {
  const C = loadCore();
  assert.equal(C.parseSoldDate('Finished', NOW), null);
  assert.equal(C.parseSoldDate('45.12, 18:45', NOW), null);
  assert.equal(C.parseSoldDate('07.12, 25:00', NOW), null);
});

test('rowType and rowSlot read the item id, tier and slot', () => {
  const C = loadCore();
  const [consumable, , , lance] = rowsFrom(F.BUY_LIST_ROWS);
  assert.equal(C.rowType(consumable), 'item106');
  assert.deepEqual(plain(C.rowSlot(consumable)), { tier: 'consumable', slot: 'bag' });
  assert.equal(C.rowType(lance), 'item43');
  assert.deepEqual(plain(C.rowSlot(lance)), { tier: 'tier1', slot: 'rightHand' });
});

test('parseListRow reads every buy list row', () => {
  const C = loadCore();
  const rows = rowsFrom(F.BUY_LIST_ROWS).map((tr) => C.parseListRow(tr, NOW));
  assert.equal(rows.length, 5);
  assert.ok(rows.every(Boolean));
  const [finished, ointment, cage, lance, own] = rows;

  assert.equal(finished.finished, true);
  assert.equal(finished.endsAt, null);
  assert.equal(finished.qty, 10);
  assert.equal(finished.price, 4558);
  assert.equal(finished.bids, 9);
  assert.equal(finished.nextBid, 4559);

  assert.equal(ointment.type, 'item106');
  assert.equal(ointment.name, 'Ointment');
  assert.equal(ointment.qty, 10);
  assert.equal(ointment.unit, 156);
  assert.equal(ointment.finished, false);
  assert.equal(ointment.endsAt, NOW + 2000);
  assert.equal(ointment.bidder, 'other');
  assert.equal(ointment.nextBid, 1557);
  assert.equal(ointment.tier, 'consumable');
  assert.equal(ointment.slot, 'bag');

  assert.equal(cage.unit, 360);
  assert.equal(cage.endsAt, NOW + 149000);

  assert.equal(lance.type, 'item43');
  assert.equal(lance.name, 'Light Lance of the Haeduan');
  assert.equal(lance.qty, 1);
  assert.equal(lance.unit, 7201);
  assert.equal(lance.bids, 22);
  assert.equal(lance.tier, 'tier1');
  assert.equal(lance.slot, 'rightHand');

  assert.equal(own.bidder, 'self');
  assert.equal(own.endsAt, NOW + 4325000);
  assert.equal(own.unit, 180);
  assert.equal(own.nextBid, 901);
});

test('parseListRow bidder is null when the badge is absent', () => {
  const C = loadCore();
  const html = F.listRow({ slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item106', name: 'Ointment', qty: 10, price: 100, bids: 1, finish: 'Finished', next: 101 })
    .replace(/<span class="highestBidderBadge[^"]*">.*?<\/span>/, '');
  const [tr] = rowsFrom([html]);
  assert.equal(C.parseListRow(tr, NOW).bidder, null);
});

test('parseListRow marks a row finished from its text even without the class', () => {
  const C = loadCore();
  const [tr] = rowsFrom([F.listRow({ slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item106', name: 'Ointment', qty: 10, price: 100, bids: 1, finish: 'Finished', next: 101 })]);
  const row = C.parseListRow(tr, NOW);
  assert.equal(row.finished, true);
  assert.equal(row.endsAt, null);
});

test('parseListRow returns null without a type or a price', () => {
  const C = loadCore();
  const [noPrice] = rowsFrom([F.listRow({ slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item106', name: 'Ointment', qty: 10, price: '', bids: 1, finish: timerText('00:00:02'), next: 1 })]);
  const [noType] = rowsFrom([F.listRow({ slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'bogus', name: 'Ointment', qty: 10, price: 100, bids: 1, finish: timerText('00:00:02'), next: 101 })]);
  assert.equal(C.parseListRow(noPrice, NOW), null);
  assert.equal(C.parseListRow(noType, NOW), null);
});

test('parseGroupRow reads every buy group row', () => {
  const C = loadCore();
  const rows = rowsFrom(F.BUY_GROUP_ROWS).map((tr) => C.parseGroupRow(tr, NOW));
  assert.equal(rows.length, 3);
  const [armor, cage, book] = rows;

  assert.equal(armor.type, 'item82');
  assert.equal(armor.name, 'Armor of Regeneration');
  assert.equal(armor.meta, 'Tier 1 / Armor');
  assert.equal(armor.count, 5);
  assert.equal(armor.nextEndsAt, NOW + 32984000);
  assert.equal(armor.nextPrice, 9000);
  assert.equal(armor.tier, 'tier1');
  assert.equal(armor.slot, 'body');

  assert.equal(cage.type, 'item114');
  assert.equal(cage.count, 169);
  assert.equal(cage.nextEndsAt, NOW + 38000);
  assert.equal(cage.nextPrice, 1001);
  assert.equal(cage.tier, 'consumable');
  assert.equal(cage.slot, 'bag');

  assert.equal(book.type, 'item110');
  assert.equal(book.count, 73);
  assert.equal(book.nextPrice, 4750);
  assert.equal(book.slot, 'inventory');
});

test('parseSoldRow reads the sold row', () => {
  const C = loadCore();
  const [tr] = rowsFrom(F.SOLD_ROWS);
  const sold = C.parseSoldRow(tr, NOW);
  assert.equal(sold.type, 'item94');
  assert.equal(sold.name, 'Boots of Regeneration');
  assert.equal(sold.qty, 1);
  assert.equal(sold.bids, 6);
  assert.equal(sold.payout, 10889);
  assert.equal(sold.at, DEC_7_1845);
});

test('tableKind reads the table headers', () => {
  const C = loadCore();
  assert.equal(C.tableKind(pageFrom(F.BUY_LIST_PAGE).querySelector('table')), 'list');
  assert.equal(C.tableKind(pageFrom(F.BUY_GROUP_PAGE).querySelector('table')), 'group');
  const overview = pageFrom(F.OVERVIEW_PAGE).querySelectorAll('table');
  assert.equal(C.tableKind(overview[0]), 'list');
  assert.equal(C.tableKind(overview[1]), 'sold');
  assert.equal(C.tableKind(pageFrom('<table><tr><td>x</td></tr></table>').querySelector('table')), null);
  assert.equal(C.tableKind(null), null);
});

test('readPage on /auctions/buy with the list view', () => {
  const C = loadCore();
  const root = pageFrom(F.BUY_LIST_PAGE).querySelector('#auctions');
  const page = C.readPage(root, '/auctions/buy', NOW);
  assert.equal(page.view, 'buy-list');
  assert.equal(page.list.length, 5);
  assert.equal(page.groups.length, 0);
  assert.equal(page.mine.length, 0);
  assert.equal(page.sold.length, 0);
});

test('readPage on /auctions/buy with the group view', () => {
  const C = loadCore();
  const root = pageFrom(F.BUY_GROUP_PAGE).querySelector('#auctions');
  const page = C.readPage(root, '/auctions/buy', NOW);
  assert.equal(page.view, 'buy-group');
  assert.equal(page.groups.length, 3);
  assert.equal(page.list.length, 0);
});

test('readPage on /auctions/overview fills mine and sold', () => {
  const C = loadCore();
  const root = pageFrom(F.OVERVIEW_PAGE).querySelector('#auctions');
  const page = C.readPage(root, '/auctions/overview', NOW);
  assert.equal(page.view, 'overview');
  assert.equal(page.mine.length, 4);
  assert.equal(page.sold.length, 1);
  assert.equal(page.list.length, 0);
  assert.equal(page.groups.length, 0);
  assert.equal(page.mine[1].bidder, 'self');
  assert.equal(page.mine[1].finished, true);
  assert.equal(page.sold[0].payout, 10889);
});

test('readPage has no view on other paths and for a null root', () => {
  const C = loadCore();
  const root = pageFrom(F.OVERVIEW_PAGE).querySelector('#auctions');
  assert.equal(C.readPage(root, '/auctions/sell', NOW).view, null);
  assert.deepEqual(plain(C.readPage(null, '/auctions/buy', NOW)), { view: null, list: [], groups: [], mine: [], sold: [] });
});

test('auctionKey keys live rows and rejects finished rows', () => {
  const C = loadCore();
  const [finished, ointment] = rowsFrom(F.BUY_LIST_ROWS).map((tr) => C.parseListRow(tr, NOW));
  assert.equal(C.auctionKey(ointment), `item106|10|${Math.round((NOW + 2000) / 60000)}`);
  assert.equal(C.auctionKey(finished), null);
  assert.equal(C.auctionKey({ type: 'item1', qty: 1, endsAt: null, finished: false }), null);
});

function timerText(value) {
  return F.timer(value);
}

test('a live row whose timer does not parse stays live, with no end time', () => {
  const A = loadCore();
  const html = F.listRow({ slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item114', name: 'Cage', qty: 5, price: 900, bids: 3, finish: F.timer(''), next: 901 });
  const row = A.parseListRow(rowsFrom([html])[0], 1000);
  assert.equal(row.finished, false);
  assert.equal(row.endsAt, null);
  assert.equal(A.auctionKey(row), null);
});

test('a row with the finished class has no end time even if a timer is present', () => {
  const A = loadCore();
  const html = F.listRow({ cls: 'finished', slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item114', name: 'Cage', qty: 5, price: 900, bids: 3, finish: F.timer('00:00:00'), next: 901 });
  const row = A.parseListRow(rowsFrom([html])[0], 1000);
  assert.equal(row.finished, true);
  assert.equal(row.endsAt, null);
});
