# Travian QoL: Auction House feature (contract)

Feature id `auction-house`, label `Auction house`, options group `hero`.
Folder: `extensions/TravianQoL/features/auction-house/`.
Pages (SPA, React, URL changes without reload): `/auctions/buy` (grouped or list), `/auctions/sell`, `/auctions/overview`. `/hero/auction` redirects to `/auctions/buy`.

## Hard rules

- Passive only. Read the DOM the user already has open. No `fetch`, no XHR, no clicks, no paging, no auto-bid, no timers that reload or poll the game. Timers are allowed only to debounce our own DOM work.
- Do not store other players' names. Store only `self` vs `other` for the bidder.
- Immutable updates: reducers return new objects and never mutate their input.
- UI copy: labels and values only. No taglines and no explanations.
- Plain browser JS (no modules, no build). Each file is an IIFE that sets one global. Files load in this order: `core.js`, `store.js`, `stats.js`, `index.js`. `globalThis.X = ...` must also work under Node `vm` (the tests load files with `vm.runInContext`, with `globalThis` set to the context).
- Each file stays under 400 lines. No `console.log`.

## Markup (see tests/helpers/auction-fixtures.cjs)

- Container: `#auctions`. Each list: `.auctionListWrapper table`.
- Row `tr`: class `default` (live) or `finished`.
- `td.heroItemImage .heroItem` classes: `tier1|tier2|tier3|consumable`, slot (`bag`, `inventory`, `rightHand`, `leftHand`, `body`, `shoes`, `helmet`, `horse`). The inner `.item` has class `itemNNN`, the item type id.
- `td.itemInformation`: `strong` = localized name. Quantity `(xN)` is text after `strong`, inside the same span. Default 1.
- List rows (Buy list, Your bids): `.valueWrapper > span` (first span) = current price; `.highestBidderBadge` has class `self` or `none`, or is absent (no bids yet).
- `td.bidCount` "22 Bids": the number. `td.finishedAt` holds either `.timerReact` "HH:MM:SS" (hours may be over 24) or the text "Finished". On Sold rows it holds a date "07.12, 18:45" (DD.MM, HH:MM).
- `td.maximumBid input[name=bidAmount]` placeholder = minimum next bid.
- Group rows: `td.auctionsCount` "169 Auctions", `td.nextFinishAt .timerReact`, `td.nextPrice .valueWrapper` text = price. No quantity.
- Sold rows: `td.payout .valueWrapper span` = payout.
- View detection uses the table headers: `th.auctionsCount` means group; `th.maximumBid` means list (on the Overview page this is the "Your bids" table); `th.payout` means sold.

## core.js -> `globalThis.TravianQoLAuction`

```
parseDuration(text) -> seconds | null        // "01:12:05" -> 4325; "26:00:00" -> 93600; "D:HH:MM:SS" also accepted
parseSoldDate(text, now) -> ms | null        // "07.12, 18:45" local time; year of `now`, minus 1 if the result is > now + 1 day
parseQty(text) -> int >= 1                   // finds "(x10)" anywhere; default 1
num(text) -> int | null                      // digits only ("1.556" -> 1556); null if no digits
rowType(tr) -> "item106" | null
rowSlot(tr) -> { tier: "tier1"|"tier2"|"tier3"|"consumable"|null, slot: string|null }
parseListRow(tr, now) -> {
  type, name, qty, price, unit,              // unit = Math.round(price / qty)
  bids, bidder: "self"|"other"|null,
  finished: bool, endsAt: ms|null,           // endsAt = now + seconds*1000 when a timer is shown
  nextBid: int|null, tier, slot
} | null                                     // null when type or price is missing
parseGroupRow(tr, now) -> { type, name, meta, count, nextEndsAt, nextPrice, tier, slot } | null
parseSoldRow(tr, now) -> { type, name, qty, bids, payout, at } | null
tableKind(table) -> "group"|"list"|"sold"|null
readPage(root, path, now) -> {
  view: "buy-group"|"buy-list"|"overview"|null,
  list: ListRow[], groups: GroupRow[], mine: ListRow[], sold: SoldRow[]
}
// On /auctions/buy: list -> list, group -> groups. On /auctions/overview: the list table -> mine, sold -> sold.
// root may be null -> { view: null, list: [], groups: [], mine: [], sold: [] }
auctionKey(row) -> `${type}|${qty}|${Math.round(endsAt / 60000)}`   // live rows only; null if no endsAt
```

## store.js -> `globalThis.TravianQoLAuctionStore`

Storage: `chrome.storage.local` key `travianQoL.auctions`, value `{ [host]: State }`. The reducer works on one State. store.js reads `globalThis.TravianQoLAuction.auctionKey` (core.js loads first).

```
State = {
  v: 1,
  lastViewAt: 0,
  names: { [type]: name },
  live:  { [key]: { type, qty, price, unit, bids, endsAt, firstAt, lastAt, self: bool } },
  sales: [ { type, qty, unit, price, bids, at, src: "final"|"late"|"row" } ],     // final prices
  supply: [ { type, count, nextPrice, at } ],                                      // group snapshots
  views: { "d-h": minutes },               // d = getDay() 0-6, h = getHours(); minutes the auction pages were watched
  mine:  { [key]: { type, name, qty, state: "leading"|"outbid"|"won"|"lost", price, endsAt, firstAt, lastAt, history: [[at, state, price]] } },
  sold:  { [`${type}|${qty}|${at}`]: { type, name, qty, bids, payout, at } }
}
empty() -> State
ingest(state, page, now) -> State          // page = core.readPage() result; state may be undefined/null -> treated as empty()
prune(state, now) -> State
```

`ingest` rules:
1. Names: `names[type] = name` for every row seen.
2. Views: only when page.view is not null, `views["d-h"] += 1` for the local hour of `now`, at most once per minute: skip when `now - lastViewAt < 60000`; set lastViewAt = now when counted.
3. Live list rows (not finished, with endsAt): upsert `live[auctionKey]`. Keep `firstAt`, update price/unit/bids/lastAt/self. Keys match within +-1 minute: look for key, key-1 and key+1 for the same type and qty and reuse the found key.
4. Finished list rows (buy list): the final price. Match the open live entry with the same type and qty, `endsAt` within [now - 15 min, now + 5 s], and price <= the row price; take the closest endsAt. If found: push a sale `src:"final"` with `at = endsAt` and delete the live entry. If not found: push `src:"row"` with `at = now`, unless a sale with the same type, qty, price and bids exists with `at` within the last 30 minutes (finished rows stay visible across re-renders).
5. Expiry: every live entry with `endsAt < now - 120000` is removed. If its `lastAt >= endsAt - 120000` (seen in its last 2 minutes), first push a sale `src:"late"` with its last price and `at = endsAt`.
6. Groups: push `{type, count, nextPrice, at: now}` unless the same type already has a supply entry within the last 10 minutes.
7. Mine (Overview "Your bids" rows):
   - live row: state = `bidder === "self" ? "leading" : "outbid"`. Key = auctionKey(row), with the same +-1 minute matching as rule 3.
   - finished row: state = self -> "won", else "lost". Key: find an existing `mine` entry with the same type and qty, not yet won/lost, with `endsAt <= now + 5 s`, closest endsAt. If none, key = `${type}|${qty}|f${price}|${bids}` (stable across re-renders).
   - Append `[now, state, price]` to history only when state or price changed. Cap history at 20 (keep newest).
   - Also: buy-list live rows with bidder "self" upsert `mine` as "leading" (same keying).
8. Sold rows: upsert by their key.
9. Always return `prune(result, now)`.

`prune` limits: sales older than 60 days dropped; at most 300 sales per type (keep newest); supply older than 30 days dropped, max 4000 total (keep newest); live max 1500 (drop oldest lastAt); mine: won/lost with lastAt older than 30 days dropped, max 300 (keep newest lastAt); sold older than 90 days dropped.

## stats.js -> `globalThis.TravianQoLAuctionStats`

```
quantile(sortedNums, q) -> number | null       // linear interpolation; null for []
summary(state, type, now, days = 7) -> { n, median, p25, p75, mean, min, max, last, trend } | null
   // unit prices from sales of `type` with at in (now - days, now]; null when n === 0. last = unit of newest sale.
   // trend = median of the last 24h / median of the rest of the window - 1; null if either side has < 3 sales
verdict(unit, summ) -> { label: "low"|"fair"|"high", pct } | null
   // null when !summ or summ.n < 5. pct = unit / median - 1.
   // low if unit <= p25, high if unit >= p75, else fair
hourGrid(state, type | null, now, days = 28) -> cells[7][24] (index [getDay()][getHours()]) of {
   sales, priceIndex, bids, supply, views
}
   // sales: count of sales in the bucket (bucket = local getDay/getHours of `at`), window (now - days, now]
   // priceIndex: median over the bucket's sales of (sale.unit / median unit of that sale's type over the window); null if no sales
   // bids: mean bids of the bucket's sales; null if none
   // supply: mean group count of `type` in the bucket (type null: per snapshot minute, sum counts across types, then mean); null if none
   // views: state.views["d-h"] || 0
bestTimes(grid, minSales = 3) -> { buy: [{d, h, priceIndex}], sell: [{d, h, priceIndex}] }
   // the 3 lowest (buy, ascending) and 3 highest (sell, descending) priceIndex cells with sales >= minSales
myBids(state, now) -> {
   active: Mine[], done: Mine[],                    // each Mine includes its key; active = leading|outbid sorted by endsAt asc; done sorted by lastAt desc
   won, lost, spent,                                // spent = sum of won prices
   vsMarket                                         // mean of (won unit / 7-day median of that type - 1) over won bids that have a summary; null if none. won unit = price / qty
}
itemsSeen(state, now) -> [{ type, name, n, median }] sorted by name   // types with sales or supply in the last 30 days; n/median from summary(.., 30) (0/null if none)
```

## index.js + styles.css (UI)

- `TravianQoL.register({ id: 'auction-house', label: 'Auction house', description: 'Price history, timing and bid tracking on the hero auction pages.', init, destroy })`.
- init: watch SPA navigation by observing `document.body` (childList, subtree); act only when `location.pathname.startsWith('/auctions')` and `#auctions` exists. Debounce 400 ms. Ignore mutation records whose target is inside our own nodes (class prefix `tqol-ah`).
- On each run: `page = core.readPage(document.querySelector('#auctions'), location.pathname, Date.now())`; load state for `location.host` (cache it in memory after the first read); `state = store.ingest(state, page, now)`; save at most every 5 s (trailing save on destroy and on `pagehide`). Read-modify-write the whole `travianQoL.auctions` object so other hosts survive.
- Inline badges (`span.tqol-ah-badge`, appended once per row into `td.itemInformation`; re-append if React removes them):
  - List rows: `"{unit}/u"` only when qty > 1, then a verdict chip like `"-18%"` (classes `tqol-ah-low|fair|high`; green/grey/red). Chip `title` = `"Median {median}/u"`.
  - Group rows: `"Median {median}/u"` when a summary exists.
  - Rows where bidder is self: chip `Leading`. List rows whose matched key in `mine` has state outbid: chip `Outbid`.
- Panel `div.tqol-ah-panel`, inserted once after the last `.auctionListWrapper` in `#auctions` (re-insert if removed). Three tab buttons: `Prices`, `Activity`, `My bids`; selected tab kept in `localStorage['tqol-ah-tab']`. Re-render panel contents only when state changed.
  - Prices: table Item, Sales, Median/u, Range (p25-p75), 24h, Last. Uses `itemsSeen` + `summary`.
  - Activity: item `<select>` ("All items" + itemsSeen) and a 7x24 heatmap, weekday rows starting Monday, hour columns 0-23. Cell colour from priceIndex (<1 green, >1 red, null blank). Cell title: sales, bids, supply, views. Below: `Buy: Tue 03h, ...` and `Sell: ...` from bestTimes. Weekday names via `Intl.DateTimeFormat(undefined, { weekday: 'short' })`.
  - My bids: totals line `Won {won} · Lost {lost} · Spent {spent} · vs market {pct}`, then table Item, Qty, State, Price, Ends/Ended.
- Build DOM with createElement/textContent only (no innerHTML with data).
- destroy: disconnect the observer, remove all `.tqol-ah-*` nodes, flush the save.
- CSS `features/auction-house/styles.css`: everything scoped under `.tqol-ah-`. Compact, inherits game font. Works on the dark auction panel; text contrast meets WCAG AA.
