# WorldWatch tile finder — research and design

Date: 2026-11-17. Status: design only, nothing implemented. Target: `extensions/WorldWatch/` (1.4.0).

## 1. Summary

The tile finder should classify every field around a chosen centre. That covers villages, oases, empty valleys, Natars and WW villages. It should also filter for 9c and 15c tiles and similar spots. The sources split as follows:

| Need | `map.sql` | Other source needed |
| --- | --- | --- |
| Occupied villages: owner, alliance, population, tribe | Yes | — |
| Natar villages (and WW villages, which belong to Natars) | Yes, but the parser drops them today | — |
| Player activity (population change over time) | Yes, from stored snapshots | — |
| **Field distribution (9c, 15c, 4-4-4-6, …)** | **No**, for empty or occupied tiles | Map tile data |
| Empty valleys | No (absent rows only) | Map tile data |
| Oases: bonus type, animals, owner | No | Map tile data |
| Artifacts | No | Map tile data or treasury pages |

**`map.sql` cannot find croppers.** Its columns are `fieldId, x, y, tribe, vid, village, uid, player, aid, alliance, pop, region, capital, city, harbor, vp`. It lists villages only. It has no field type, no empty tiles and no oases.

**OasisCalc already sees the missing data but throws it away.** Its `map/position` feed carries valley tiles with their field counts. `analyzeTiles` drops every tile that is not an oasis (section 2.2). Capturing those tiles is the cheapest way to get field types. However, the feed depends on a MAIN-world `Travian.api` Proxy that the 2026-11-17 audit says to remove. Section 4 compares the options.

The recommendation is passive collection from game data the player already sees, stored by WorldWatch itself. Reusing OasisCalc's collection code is allowed; reusing its MAIN-world hook is not. Field types never change during a world, so one observation per tile is permanent. Coverage is a one-time cost per world. Only occupancy goes stale, and `map.sql` refreshes occupancy daily.

## 2. Current state

### 2.1 WorldWatch 1.4.0

| File | Relevant behaviour |
| --- | --- |
| `background.js` | `chrome.alarms` poll (default 60 min, 15–1440). Hosts are polled one after another, 3 s apart. |
| `lib/core.js` | `pollHost` fetches `https://<host>/map.sql` with `credentials: "omit"`, `cache: "no-store"` and `redirect: "error"`. It stores a snapshot only when the SHA-256 changes, and keeps the newest 30 per host. `fetchLive` is a stub for `POST /api/v1/graphql` and is unused. |
| `lib/mapsql.js` | Parses `INSERT INTO x_world` rows into a columnar snapshot (`x, y, tribe, vid, uid, aid, pop`, plus `players` and `alliances` name maps). **It drops tribe 4 (Nature) and tribe 5 (Natars).** It ignores columns 0 (`fieldId`) and 11–15. |
| `lib/db.js` | Extension-origin IndexedDB `worldwatch` v1 with stores `meta` (indexed by `host`) and `data`. |
| `lib/analysis.js` | Spawn ring, gold suspects (population diff between two snapshots), alliances, growth, CSV. |
| `own-village.js` | Isolated content script on all `*.travian.*` pages. It reads `#sidebarBoxVillageList` and stores `wwOwn[host]` in `chrome.storage.local`. |
| `map-view.js` | Canvas map: wrap-aware (401 × 401, ±200), zoom and pan, hover tooltip, village rings and markers. |
| `dashboard.*` | Tabs: Growth, Spawn ring, Gold suspects, Alliances, Map. Shared controls: world, snapshot, compare-with, own village. |

The 2026-11-17 audit (notes `worldwatch-audit.md`) passed WorldWatch with one LOW finding: the periodic cookieless `map.sql` GET. It also found that `own-village.js` and the popup accept Europe 1 (`ts1.x1.europe`). That conflicts with the Europe 1 isolation rule.

### 2.2 OasisCalc 70.7 (existing tile analysis)

Pipeline:

1. `page-bridge.js` runs in the **MAIN world**. It replaces `Travian.api` with a `Proxy`, catches `map/position` responses, and forwards them as JSON in a `CustomEvent` (`oasiscalc:map-data:v1`) on `document`.
2. `bridge.js` (isolated world) receives the event and calls `extractTileArray` (in `scanner.js`). That function walks `tiles` / `elements` / `data` / `response` and returns every object with a `position`.
3. `analyzer.js#analyzeTiles` handles each tile:
   - It normalises coordinates with wrap and calls `_markCovered` (`cv2_<host>`). This happens for **every** tile, valleys and villages included.
   - It detects the server type from `tribeId` (6, 7 or 8 mean 5- or 6-tribe servers).
   - `inspectOasisTile` (in `scanner.js`) decides whether the tile is an oasis, and returns its status (`occupied` / `empty` / `animals` / `unknown`) plus its animals. For oases, `parseOasisBonus` saves the bonus to `ob_<host>`, and animals are saved to `sc_<host>`.
   - **Any other tile returns right after `inspectOasisTile`.** Valley layouts, village owners and Natars are not stored. The `parseOasisBonus` comment notes that valley tiles carry their field split in the same `{a:rN}` tokens without `%`. A test confirms that valley tiles produce no bonus.

Tile shape (from `tests/oasiscalc-detection.test.cjs`): `{ position: {x, y}, title, text, uid?, aid?, did?, tribeId? }`.

- **Oases:** `{k.fo}` marks a free oasis and `{k.bt}` an occupied one. `{k.animals}` is followed by `.unit uNN` icons with `.value` counts. `{k.spieler}` and `{k.allianz}` mark the owner. The bonus appears as `{a:r1} {a.r1} 25%` (r1 lumber, r2 clay, r3 iron, r4 crop).
- **Valleys:** the title is `{k.vt} {k.fN}`. The text carries the field counts as `{a:rN} {a.rN} <count>`.

Reusable pieces: `extractTileArray`, the token conventions, the bidi stripping, `parseAnimalCount`, `ANIMAL_STATS` / `OASIS_BASE_DEF` in `constants.js`, `torusDelta`, and the coverage idea (exact per-field timestamps). These are pure functions. Copy them into `lib/tiles.js` with tests; do not import them across extensions.

Storage is per host in OasisCalc's own `chrome.storage.local`: `db_` (known oases), `sc_` (animals and scan time), `ob_` (bonuses as `"1:25,4:25"`) and `cv2_` (coverage). `background.js` answers `onMessageExternal` (`oasiscalc:exportOases`, `exportScan`, `listHosts`). Only the retired FarmListPro id is allowed by `externally_connectable`.

The 2026-11-17 audit lists the `Travian.api` Proxy as a MAIN-world / game-function-wrapping finding. Its fix plan removes the Proxy and the `externally_connectable` entry. `chrome.storage` is per extension, so WorldWatch cannot read `ob_<host>` directly. **The tile finder must not depend on the Proxy or on `externally_connectable`.**

## 3. Travian tile encoding

- A world is 401 × 401 fields, x and y in −200…200. Positive y is north, and distance wraps. `map.sql` `fieldId` follows `(200 − y) · 401 + (x + 201)` (to verify against a dump; derive the map size from the largest `fieldId` instead of hard-coding it).
- A valley has 18 resource fields. Its layout is 4 counts (lumber-clay-iron-crop) that sum to 18. Known layouts are 3-3-3-9, 1-1-1-15, 4-4-4-6, the 6c permutations (3-4-5-6, 4-5-3-6, 5-3-4-6, 3-5-4-6, 4-3-5-6, 5-4-3-6) and the 7c layouts (4-4-3-7, 3-4-4-7, 4-3-4-7). Some special servers may add others.
- The game also sends a type id `N` in `{k.fN}`. **No id → layout table is stated here as fact.** The design takes the layout from the `{a:rN}` counts and stores `N` only as a cross-check. A table can be built from observed (N, counts) pairs.
- Oasis kinds (11): lumber, clay, iron or crop at 25 %; any of these at 50 %; or lumber, clay or iron at 25 % plus crop at 25 %. Animals are units u31–u40. Base defence and animal stats are already modelled in OasisCalc `constants.js`.
- Village tiles: whether `map/position` or the tooltip exposes the field type of an **occupied** village is **unverified**. If it does not, an occupied village's type is known only when the tile was seen as a valley earlier, or when the user opens a page that shows it.

## 4. Data sources and detection assessment

Vector IDs follow the anti-detection-audit skill catalogue (`detection-vectors.md`). FETCH here means a network request to a Travian host.

| # | Source | Provides | Vectors | Rating | Decision |
| --- | --- | --- | --- | --- | --- |
| S1 | `map.sql`, existing alarm poll, cookieless | Villages, owners, alliances, population, tribe, Natars | FETCH (periodic, no cookies) | LOW (already accepted) | **Use.** Keep as is. Moving to a once-a-day poll at a random time is optional. |
| S2 | Map tooltip DOM on `karte.php` / `/map`, isolated content script, read on hover | Field counts for valleys; bonus, animals and owner for oases; whatever the tooltip shows for villages | DOM-01 read-only; no writes, events or requests | LOW | **Use** (Phase 2). Tooltip markup is unverified. |
| S3 | `position_details.php` DOM when the user opens it | Field distribution table, oasis bonus and animals, owner | DOM-01 read-only | LOW | **Use** (Phase 2). |
| S4 | Inline map bootstrap data or rendered tile DOM on `karte.php` (if the game puts tile data in the HTML or DOM) | Possibly every tile in the viewport | DOM-01 read-only | LOW | **Investigate** in Phase 0. If it exists, it is the best bulk source. |
| S5a | Extend OasisCalc `analyzeTiles` to keep valley layouts (its feed already carries them) | Every tile the user pans over | MAIN world, JS-01 (existing `Travian.api` Proxy); no new vector while the Proxy stays | HIGH (inherited) | **Interim only.** It is the fastest bulk path, but it extends the life of a HIGH finding. If used, OasisCalc writes a downloadable JSON export (S8), not `externally_connectable` messaging. Drop it when the Proxy goes. |
| S5b | WorldWatch reads OasisCalc data via `onMessageExternal` | Oases, coverage | Adds WorldWatch to `externally_connectable` | HIGH | **Reject.** The audit removes this permission. |
| S6 | Own content-script `POST /api/v1/map/position` or `/api/v1/map/tile-details` on a button press | Bulk tiles in a radius | FETCH with cookies, outside the game client's flow; bursts | MEDIUM per request, HIGH for a radius sweep ("automatic map scanning" is named in the rules) | **Reject.** |
| S7 | Opening `position_details.php` tabs in a loop | Same as S3 | Tab burst (TIM) | HIGH | **Reject.** |
| S8 | Manual JSON file import (an export from OasisCalc or a dashboard file picker) | Oasis bonuses, animals and (with S5a) valley layouts the user already collected | None (the user moves the file) | NONE | **Optional.** Use it to seed data without messaging. |
| S9 | Third-party sites (Gettertools, InactiveSearch) | Inactive lists | None on Travian; the user's IP goes to a third party | NONE on Travian | Out of scope. |

Vector checklist per source (PASS = vector not triggered):

| Source | STO-01 | INP-01 | INP-02 | INP-03 | JS-01 | DOM-01 | FETCH | MAIN world |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S1 `map.sql` | PASS | PASS | PASS | PASS | PASS | PASS | LOW (timer, no cookies) | PASS |
| S2 tooltip read | PASS (worker writes) | PASS | PASS | PASS | PASS | LOW (read-only) | PASS | PASS |
| S3 `position_details` read | PASS (worker writes) | PASS | PASS | PASS | PASS | LOW (read-only) | PASS | PASS |
| S4 map bootstrap/DOM read | PASS (worker writes) | PASS | PASS | PASS | PASS | LOW (read-only) | PASS | PASS |
| S5a OasisCalc valley capture | PASS | PASS (export from an extension page) | PASS | PASS | HIGH (Proxy) | PASS | PASS | HIGH (Proxy) |
| S5b `onMessageExternal` | PASS | PASS | PASS | PASS | HIGH (Proxy) | PASS | PASS | HIGH (Proxy) |
| S6 own `map/position` POST | PASS | PASS | PASS | PASS | PASS | PASS | HIGH (sweep) | PASS |
| S7 tab loop | PASS | PASS | PASS | PASS | PASS | PASS | HIGH (burst) | PASS |
| S8 file import | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS |

S5b also adds a manifest finding: the `externally_connectable` entry.

Decision for the user: S5a gives bulk coverage soon, at the cost of keeping OasisCalc's HIGH-rated Proxy. S2–S4 are clean but depend on what Phase 0 finds. The design builds S2–S4 and treats S5a + S8 as a removable bridge.

Rules for every new collection path:

1. **Read only what the player already displays.** No automatic panning, map scanning, tab opening or fetch loops.
2. **No new MAIN-world code, no `Travian.*` wrapping, no `web_accessible_resources`, no `externally_connectable`.**
3. **Content scripts never open IndexedDB or touch `localStorage`.** From a content script, both live in the game origin and game JS can enumerate them (STO-01). The content script sends `chrome.runtime.sendMessage({ type: "ww-tiles", host, tiles })`. The service worker writes to the extension-origin DB through `lib/db.js`.
4. **No DOM writes on game pages** from the collector. Tile-finder UI stays on the extension dashboard.
5. **Observe without polling.** One `MutationObserver` scoped to the tooltip container is acceptable. Prefer `mouseover` listeners in the isolated world, which add no events. No `setInterval`.
6. **Exclude Europe 1.** Any new content script gets `exclude_matches: ["https://ts1.x1.europe.travian.com/*"]`. The service worker also refuses `ww-tiles` from that host. The same fix should go into `own-village.js` and popup host validation; see section 10.

## 5. Tile database

Keep the tile layer separate from snapshots. Snapshots change daily; field types never change.

### 5.1 Storage

IndexedDB `worldwatch` v2 (extension origin). Add one store, `tiles`, with `keyPath: "host"`. One record per world:

```js
{
  host: "ts4.x1.arabics.travian.com",
  size: 401,                         // fields per side
  kind: Uint8Array(size * size),     // indexed by fieldIndex(x, y)
  oases: { [fieldIndex]: { bonus: "1:25,4:25", animals: [{ id, count }] | null,
                           ownerUid: number | 0, seenAt: ms } },
  fieldTypeId: { [fieldIndex]: N },  // raw {k.fN}, cross-check only
  seenAt: Uint32Array(size * size),  // seconds since epoch of last observation (0 = never)
  updatedAt: ms,
}
```

The v2 upgrade must branch on `event.oldVersion`. Today's `onupgradeneeded` creates `meta` and `data` unconditionally, so it would throw on an existing database.

About 160 KB for `kind` and 640 KB for `seenAt` per world. Write in batches, debounced in the service worker (about 2 s after the last message).

`kind` codes:

| Code | Meaning |
| --- | --- |
| 0 | Unknown (never observed) |
| 1–15 | Valley layout, index into a fixed `LAYOUTS` table of `[l, c, i, cr]` (for example `LAYOUTS[1] = [3,3,3,9]`, `LAYOUTS[2] = [1,1,1,15]`, then 4-4-4-6, the six 6c and the three 7c). This is our own numbering, not the game's `N`. Unrecognised counts get a new code at the end of the table. |
| 64–79 | Oasis kind. Codes are assigned in order from the observed bonus string (11 known kinds). Details in `oases`. |
| 96 | Occupied village, field type unknown |
| 128 | Not settleable or other |

Field type and occupancy are separate. A tile keeps its layout code after a village is founded on it. Occupancy is always read from the newest snapshot.

### 5.2 Snapshot changes (S1)

- `parseMapSql` keeps tribe 5. Natars go into a separate `natars` columnar block (`x, y, vid, pop, village`), so spawn-ring and gold-suspect analysis do not change. WW villages are identified by name or the `vp` column (to verify on a world with WWs). Tribe 4 (Nature) stays dropped.
- Also store `fieldId` per row, used to verify the index formula.
- Tests: extend `tests/worldwatch.test.cjs` with a Natar row, a tribe 4 row, and a `fieldId` / (x, y) consistency check. Older stored snapshots without `natars` read as empty.

### 5.3 Derived values per result row (computed in the dashboard, not stored)

- Distance from the centre and from each own village (`wwOwn[host]`), wrap-aware.
- Occupancy from the selected snapshot: `vid`, player, alliance, population and tribe, or empty.
- **Empty** means the tile was observed as a valley AND has no row in the selected snapshot. Label results "as of snapshot <time>". `map.sql` can be up to a day old.
- Activity: population change of the owner across the last N snapshots (default 3, needing ≥ 48 h of span). It reuses the gold-suspect diff. The labels are Inactive (Δ = 0), Low (Δ ≤ 2 % per day) and Active. Inactive is a guess, not a fact.
- Oasis value around a valley: the best 3 oases within 3 fields (the in-game reach of the hero's mansion is to verify). Score = sum of the crop % for croppers, or a weighted sum per resource for the selected focus. Animal strength comes from a copy of OasisCalc's `ANIMAL_STATS`.
- Neighbourhood: villages within R2 (default 7 fields), the alliances among them, and their total population.

## 6. Dashboard UI

A new **Tiles** tab in `dashboard.html`. It shares the world, snapshot and own-village selectors.

Controls (one row; labels only, no explanatory text):

| Control | Values |
| --- | --- |
| Centre (x\|y) | Prefilled from the selected own village |
| Radius | 1–200, default 25 |
| Type | All · 15c · 9c · 7c · 6c · 4-4-4-6 · Oasis · Village · Natar/WW · Unknown |
| Occupancy | Any · Empty · Occupied |
| Oasis bonus | Any · Crop · Lumber · Clay · Iron · 50 % · Mixed |
| Population | min – max |
| Alliance | Text (tag) |
| Activity | Any · Inactive · Low · Active |
| Exclude own alliance | Checkbox |

Table columns: Coordinates, Distance, Type, Crop oasis %, Nearby oases, Player, Alliance, Population, Δ pop (N snapshots), Activity, Nearest own village and distance, Seen (age of the field-type observation). Sortable by every column. CSV export uses the existing `toCsv`. The coordinate cell links to `/karte.php?x=&y=` on the game host. A click by the user opens a normal navigation; the extension makes no request.

Summary line: `Observed N of M fields in radius (P %) · snapshot <time>`. Fields with unknown type are counted, not hidden. Empty state: "No fields observed in this radius. Open the game map and move over the area."

Map tab overlay (Phase 3): a toggle **Tiles** in `controls-map`. It draws 15c and 9c markers, oasis tints by bonus, and hatching on unknown fields. Hover adds the layout to the existing tooltip. `map-view.js` already has world-to-screen transforms and a per-field index (`indexFields`). The overlay is one more draw pass.

## 7. Architecture fit

```
karte.php / position_details.php (isolated content script, read-only)
        │ chrome.runtime.sendMessage({ type: "ww-tiles", host, tiles })
        ▼
background.js ──► lib/tiles.js (parse, validate, merge) ──► lib/db.js (store "tiles")
        ▲                                                      │
   map.sql alarm (unchanged) ──► lib/mapsql.js (+ natars) ─────┤
   JSON import (S8, dashboard file picker) ───────────────────┘
                                                               ▼
                                   dashboard.js (Tiles tab) + map-view.js overlay
                                   lib/tilefinder.js (filters, scoring; pure, tested)
```

New files:

| File | Role |
| --- | --- |
| `tile-collector.js` | Content script: reads the tooltip and `position_details` DOM and posts normalised tiles. No storage, no requests, no DOM writes. |
| `lib/tiles.js` | Token and DOM parsers (`{k.vt}`, `{k.fN}`, `{a:rN}`, `{k.fo}`, `{k.bt}`, animals), layout table, merge rules. Ported from OasisCalc `scanner.js` and shared by the worker and tests. |
| `lib/tilefinder.js` | Pure query: radius, filters, joins with the snapshot, scoring, sorting. |

Merge rules: a newer observation replaces older animals and owner data. A valley layout, once set, is kept unless a conflicting layout is seen (log it, keep the newest). A batch is checked before writing: integer coordinates in range, counts summing to 18, at most 2 000 tiles per message.

Manifest changes: one content script entry with `matches` on `*/karte.php*`, `*/map*` and `*/position_details.php*` for the existing TLDs, `exclude_matches` for Europe 1, and `run_at: document_idle`. No new permissions. No new `host_permissions`, because the collector makes no requests. Version → 1.5.0 for the MVP and 1.6.0 when collection ships.

If S5a is chosen as the interim bridge: in OasisCalc `analyzeTiles`, before the `if (!observation.isOasis) return;` line, record valley tiles (`{k.vt}` title) into a new `vt_<host>` key (`fieldIndex → "l-c-i-cr"`). Add an **Export tiles** action that downloads JSON in the S8 format. Put it on an extension page (OasisCalc's popup or a DB page), not in the panel injected into the game page, so no `a.click()` runs in the game DOM. WorldWatch imports that file. No messaging between the extensions.

## 8. Gold vs free

Unverified. This was not checked in-game, to avoid account traffic during the warning period. Reported behaviour: the in-game crop finder for 9c and 15c is a Gold Club or premium feature. It lists croppers in a radius with occupancy and nearby crop oases, and it covers the whole map without the player having seen the tiles.

Without gold, the tile finder only knows tiles the player has displayed. It gains over the gold list in four ways:

- It covers every layout (7c, 6c, 4-4-4-6), not only croppers.
- It adds oasis animals, owner activity, alliance context and distances to all own villages.
- It keeps history: field types are stored permanently per world.
- It costs nothing to keep running, because no requests are made beyond `map.sql`.

The gap is coverage. Phase 0 decides how large that gap is.

## 9. Phases

| Phase | Scope | New vectors | Exit check |
| --- | --- | --- | --- |
| 0 — Verify (no code) | The user opens DevTools on a **non-Europe-1** world and records: tooltip markup for a valley, an oasis and a village; whether `karte.php` HTML or DOM holds tile data (S4); whether village tiles in `map/position` expose a field type (visible in DevTools → Network, no code needed); and the `position_details.php` distribution markup. Also check `fieldId` against the formula. Then decide whether to use S5a. | None | Notes saved with redacted samples |
| 1 — MVP (1.5.0) | `map.sql` only. Keep Natars. Tiles tab with villages, Natars/WW, radius, alliance, population, activity and own-village distances. Field-type column shows "unknown". | None | Tests pass; anti-detection audit unchanged |
| 2 — Passive collection (1.6.0) | `tile-collector.js` (S2, S3, and S4 if Phase 0 confirms it). `lib/tiles.js`, the `tiles` store, layout and oasis filters, coverage counter, JSON import (S8). Optional S5a export in OasisCalc. | DOM-01 read-only | Anti-detection audit PASS; parser tests use Phase 0 fixtures |
| 3 — Overlay and scoring | Map overlay, oasis scoring around valleys, neighbourhood stats, saved filter presets in `chrome.storage.local`. | None | Visual check on the extension dashboard |
| Later | When the OasisCalc Proxy is removed, drop S5a. OasisCalc can then take oasis data from a WorldWatch export file. | — | — |

## 10. Risks and open items

- **S4 unknown.** If the map has no readable tile data in the DOM, coverage depends on hover and `position_details` only. That is slow for wide radii. It is still the only bulk-free path with no new vector. S5a is the faster alternative at an inherited HIGH rating.
- **Occupied village field type** may be unobtainable passively. Then occupied 9c and 15c are known only from earlier sightings.
- **Token format drift.** Untranslated `{k.*}` tokens appear in the API JSON. The rendered tooltip shows translated text and icons. The DOM collector must parse class names (`r1`…`r4`, `u31`…`u40`), so the Phase 0 fixtures matter.
- **Europe 1 gap (existing):** `own-village.js` matches every `*.travian.com` host, and the popup accepts `ts1.x1.europe` as a watched world. Fix this together with the Phase 1 manifest change.
- **Map size:** some worlds may not be 401 × 401. Derive the size from `map.sql`.
- **WW identification** in `map.sql` (`vp` or name) is unverified.
- **OasisCalc host scope:** OasisCalc matches only `*.travian.com`, while WorldWatch also covers `.org`, `.net`, `.us` and `.de`. S5a data exists only for `.com` worlds.
