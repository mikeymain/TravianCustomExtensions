// Hero auction rows from the live Europe 8 pages (2026-12-08), player and
// alliance names replaced. SVG icons replaced with <i></i>.
const BID_FORM = (v, disabled = false) =>
  `<form class="formV2 bidInput" title=""><label class="input amount"><input inputmode="numeric" placeholder="${v}" class="" ${disabled ? 'disabled="" ' : ''}type="text" value="${disabled ? '-' : v}" name="bidAmount"></label><button class="textButtonV2 buttonFramed rectangle withText gold" type="button"><div><i></i></div></button></form>`;

const LIST_HEAD = '<thead><tr><th class="item itemInformation openContextMenu" colspan="2"><div class="cellWrapper"><span>Item</span></div></th><th class="item bidCount sortable" colspan="1"><div class="cellWrapper"><span>Bids</span></div></th><th class="item finishedAt sortable" colspan="1"><div class="cellWrapper"><span>Finish</span></div></th><th class="item maximumBid" colspan="1"><div class="cellWrapper"><span>Maximum bid</span></div></th></tr></thead>';
const GROUP_HEAD = '<thead><tr><th class="item itemInformation sortable" colspan="2"><div class="cellWrapper"><span>Item</span></div></th><th class="item auctionsCount sortable" colspan="1"><div class="cellWrapper"><span>Current auctions</span></div></th><th class="item nextFinishAt sortable" colspan="1"><div class="cellWrapper"><span>Next finish</span></div></th><th class="item nextPrice sortable" colspan="1"><div class="cellWrapper"><span>Next price</span></div></th></tr></thead>';
const SOLD_HEAD = '<thead><tr><th class="item itemInformation sortable" colspan="2"><div class="cellWrapper"><span>Item</span></div></th><th class="item bidCount sortable" colspan="1"><div class="cellWrapper"><span>Bids</span></div></th><th class="item finishedAt sortable" colspan="1"><div class="cellWrapper"><span>Finish</span></div></th><th class="item payout sortable" colspan="1"><div class="cellWrapper"><span>Payout</span></div></th></tr></thead>';

const listRow = ({ cls = 'default', slotCls, item, name, qty, price, badge = 'none', bidder = 'Player1 (Ally)', bids, finish, next, disabled = false }) =>
  `<tr class="${cls}"><td class="heroItemImage heroV2"><div class="${slotCls}"><i></i><div class="item ${item} neutral"></div></div></td><td class="itemInformation"><span><strong>${name}</strong>${qty ? ` (x${qty})` : ''}</span><br><span class="valueWrapper"><i></i><span>${price}</span><span class="highestBidderBadge ${badge}">${badge === 'self' ? 'You' : bidder}</span></span></td><td class="bidCount">${bids} Bids</td><td class="finishedAt">${finish}</td><td class="maximumBid">${BID_FORM(next, disabled)}</td></tr>`;

const timer = (t) => `<span class="timerReact">${t}</span>`;

// Buy tab, grouped switch off.
const BUY_LIST_ROWS = [
  listRow({ cls: 'finished', slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item106', name: 'Ointment', qty: 10, price: 4558, bids: 9, finish: 'Finished', next: 4559, disabled: true }),
  listRow({ slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item106', name: 'Ointment', qty: 10, price: 1556, bids: 4, finish: timer('00:00:02'), next: 1557 }),
  listRow({ slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item114', name: 'Cage', qty: 5, price: 1800, bids: 10, finish: timer('00:02:29'), next: 1801 }),
  listRow({ slotCls: 'heroItem tier1 neutral rightHand heroItemV1', item: 'item43', name: 'Light Lance of the Haeduan', price: 7201, bids: 22, finish: timer('00:00:08'), next: 7202 }),
  listRow({ slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item114', name: 'Cage', qty: 5, price: 900, badge: 'self', bids: 3, finish: timer('01:12:05'), next: 901 }),
];

// Buy tab, grouped switch on.
const groupRow = ({ slotCls, item, name, meta, count, next, price }) =>
  `<tr class="default"><td class="heroItemImage heroV2"><div class="${slotCls}"><i></i><div class="item ${item} neutral"></div></div></td><td class="itemInformation"><span><strong>${name}</strong></span><br><span class="itemMeta">${meta}</span></td><td class="auctionsCount">${count} Auctions</td><td class="nextFinishAt"><span class="timerReact">${next}</span></td><td class="nextPrice"><div class="valueWrapper"><i></i>${price}</div></td></tr>`;
const BUY_GROUP_ROWS = [
  groupRow({ slotCls: 'heroItem tier1 neutral body heroItemV1', item: 'item82', name: 'Armor of Regeneration', meta: 'Tier 1 / Armor', count: 5, next: '09:09:44', price: 9000 }),
  groupRow({ slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item114', name: 'Cage', meta: 'Consumable', count: 169, next: '00:00:38', price: 1001 }),
  groupRow({ slotCls: 'heroItem consumable neutral inventory heroItemV1', item: 'item110', name: 'Book of Wisdom', meta: 'Consumable', count: 73, next: '00:00:56', price: 4750 }),
];

// Auction overview tab: "Your bids" table, then "Sold items" table.
const BIDS_ROWS = [
  listRow({ cls: 'finished', slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item106', name: 'Ointment', qty: 10, price: 4001, bids: 7, finish: 'Finished', next: 4002, disabled: true }),
  listRow({ cls: 'finished', slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item106', name: 'Ointment', qty: 5, price: 2223, badge: 'self', bids: 3, finish: 'Finished', next: 2224, disabled: true }),
  listRow({ slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item114', name: 'Cage', qty: 5, price: 900, badge: 'self', bids: 3, finish: timer('01:12:05'), next: 901 }),
  listRow({ slotCls: 'heroItem consumable neutral bag heroItemV1', item: 'item114', name: 'Cage', qty: 5, price: 1250, bids: 6, finish: timer('00:40:00'), next: 1251 }),
];
const SOLD_ROWS = [
  '<tr class="finished"><td class="heroItemImage heroV2"><div class="heroItem tier1 neutral shoes heroItemV1"><i></i><div class="item item94 neutral"></div></div></td><td class="itemInformation"><span><strong>Boots of Regeneration</strong></span><br><span class="itemMeta">Tier 1 / Boots</span></td><td class="bidCount">6 Bids</td><td class="finishedAt">07.12, 18:45</td><td class="payout feeHint"><div class="valueWrapper"><i></i><span>10889</span></div></td></tr>',
];

const table = (head, rows) => `<table class="itemType detailed entriesClickable">${head}<tbody>${rows.join('')}</tbody></table>`;
const wrap = (inner) => `<div id="auctions" class="contentV2"><div class="contentNavi subNavi tabFavorWrapper"><a class="tabItem">Buy</a><a class="tabItem">Sell</a><a class="tabItem">Auction overview</a></div>${inner}</div>`;

const BUY_LIST_PAGE = wrap(`<div class="groupAndControls"></div><div class="auctionListWrapper"><div class="itemListWrapper">${table(LIST_HEAD, BUY_LIST_ROWS)}</div></div><div class="pagination"></div>`);
const BUY_GROUP_PAGE = wrap(`<div class="groupAndControls"></div><div class="auctionListWrapper"></div><div class="itemTypeListWrapper">${table(GROUP_HEAD, BUY_GROUP_ROWS)}</div><div class="pagination"></div>`);
const OVERVIEW_PAGE = wrap(`<div class="auctionsOverviewContainer"><h4>Your bids</h4><div class="bidListWrapper">${table(LIST_HEAD, BIDS_ROWS)}</div><h4>Sold items</h4><div class="soldListWrapper">${table(SOLD_HEAD, SOLD_ROWS)}</div></div>`);

module.exports = { BUY_LIST_PAGE, BUY_GROUP_PAGE, OVERVIEW_PAGE, BUY_LIST_ROWS, BUY_GROUP_ROWS, BIDS_ROWS, SOLD_ROWS, listRow, groupRow, timer };
