# Anti-detection audit — 2026-11-17

Scope: 9 active extensions · Catalogue: detection-vectors.md (last reviewed 2026-11-16)
Overall: **FAIL** — every extension fails

## Consolidated scorecard

| Extension | Version | CRIT | HIGH | MED | LOW | INFO | Passive probe | Likely warning trigger |
|---|---|---|---|---|---|---|---|---|
| automerchant | 3.1.3 | 4 | 5 | 6 | 3 | 4 | Yes | Synthetic clicks, form fills, game function wrapping |
| OasisCalc | 70.6 | 1 | 6 | 6 | 6 | 5 | Yes | Travian.api Proxy, auto-fetches on map load, 50-tab bursts |
| TravianQoL | 1.3.4 | 1 | 5 | 4 | 7 | 4 | Yes | Synthetic clicks on farm-list checkboxes, background tab bursts |
| TravianRankTracker | 5.0.28 | 1 | 3 | 1 | 0 | 2 | No | 24/7 alarm-driven statistics fetches every 30 min |
| travAlarm | 3.47 | 0 | 6 | 3 | 5 | 5 | Yes | ~90-100 game page fetches per active hour via polling loop |
| WorldWatch | 1.4.0 | 1 | 1 | 2 | 0 | 3 | No | 24/7 alarm-driven map.sql fetches (but cookieless) |
| NextSettlementCalc | 2.6.13 | 0 | 2 | 0 | 2 | 4 | No | Background stats fetch on every popup open |
| travian_night_mode | 2.6.1 | 0 | 2 | 3 | 2 | 2 | Yes | Passive fingerprints only (no automation) |
| inactiveOpenerV3 | 5.1.2 | 0 | 1 | 0 | 0 | 7 | No (on Travian) | Background tab burst of map pages from one click |

## Most likely warning causes (ranked)

These are the behaviours most likely to trigger Travian's "scripts or automated actions" warning, based on what a server-side request analyser would flag:

### 1. TravianRankTracker — 24/7 alarm-driven fetches
- Fetches `/statistics/general` and `/statistics/player/overview` every 30 min, 24/7, with no game tab open
- 48 requests/day with clock-aligned timing
- Service worker origin: `Sec-Fetch-Site: none`, no game Referer
- **Fix:** remove background fetch; collect data only from tabs user has open

### 2. travAlarm — polling loop (~90-100 fetches/hr)
- Fetches hero, warehouse, training, culture points pages on jittered timers
- `Sec-Fetch-Mode: cors` and `Sec-Fetch-Dest: empty` on URLs game loads as `navigate/document`
- MutationObserver triggers rally point fetch 300 ms after attack icon appears
- **Fix:** stop polling; read from the page DOM the user is already on

### 3. automerchant — synthetic clicks and form automation
- Clicks hero inventory tile and Transfer button with `isTrusted: false`
- Writes values into NPC trade inputs using native setter + dispatched events
- Wraps `Travian.React.Hero.openResourceTransfer` in MAIN world
- Overrides `value` accessor on game inputs
- **Fix:** remove all auto-click/auto-fill; show suggestions only

### 4. OasisCalc — Travian.api Proxy + auto-fetches + tab bursts
- Replaces `Travian.api` with a Proxy in MAIN world (detectable via `toString`)
- Auto-fetches `/statistics/general` and hero API on every map load
- "Open N" opens up to 50 hidden tabs in 17-37 seconds
- **Fix:** remove MAIN-world Proxy; make fetches button-only; cap tabs to 1-3

### 5. TravianQoL — synthetic clicks on farm-list checkboxes
- `cb.click()` sends untrusted clicks on game checkboxes (shift-click range select)
- `clearAllSelections()` runs on every click outside a list
- "Open Unread" / "Open N selected" opens all URLs at once with no delay
- **Fix:** remove programmatic clicks; throttle tab opening

### 6. inactiveOpenerV3 — background tab burst
- Opens unlimited `karte.php` tabs at 210-450 ms intervals from one click
- Each tab also runs every other extension's content scripts (amplification)
- **Fix:** cap to 5-10 tabs with 1.5-4s jittered delays

### 7. NextSettlementCalc — background fetch on popup open
- Fetches `/statistics/general` and `/village/statistics/culturepoints` from service worker
- Auto-fires on every popup open, plus up to 2 inbox pages
- Parallel request burst with no delay
- **Fix:** show cached data; fetch only on explicit Refresh click

### 8. WorldWatch — 24/7 map.sql polling
- Fetches `map.sql` every 60 min per watched world, 24/7
- Uses `credentials: "omit"` (no session cookie), so not tied to account
- Still from the player's IP with no idle/tab check
- **Fix:** reduce to once/day after world update; gate on idle + open tab

### 9. travian_night_mode — passive fingerprints only
- No automation, no game requests
- Page-detectable via `#travian-night-mode` style ID and `--nm-*` CSS variables
- Forces `body[data-theme]` to `night`, which the game could notice
- Unlikely to cause the warning alone
- **Fix:** use neutral IDs; use `insertCSS` instead of DOM node

## Detection vectors by category

### Server-side (highest risk — these are what Travian likely checks)

| Vector | Extensions affected | Description |
|---|---|---|
| Automated fetches on timers | RankTracker, travAlarm, WorldWatch | Requests from background/content scripts with no user gesture, on predictable schedules |
| Request header mismatch | RankTracker, travAlarm, NSC, WorldWatch | `Sec-Fetch-Site: none` or `cors/empty` on URLs game loads as `navigate/document` |
| Request bursts | QoL, OasisCalc, NSC, inactiveOpener | Multiple requests in milliseconds from one action |
| 24/7 activity pattern | RankTracker, WorldWatch | Requests continue with no game tab open and browser idle |
| State-changing requests | OasisCalc (newdid=), automerchant (hero transfer) | Extension changes game state without real user input |

### Client-side (page can detect the extension)

| Vector | Extensions affected | Description |
|---|---|---|
| Unique DOM identifiers | travAlarm, QoL, OasisCalc, automerchant, night_mode | Stable IDs/classes like `#_tw-w`, `#travian-todo-root`, `#_vppanel` |
| CSS variables on `:root` | travAlarm, night_mode | `--tw-*`, `--nm-*` custom properties readable via `getComputedStyle` |
| localStorage keys | travAlarm, OasisCalc, automerchant, RankTracker | `_tw*`, `_t4*`, `_rt_ri` keys visible via `Object.keys(localStorage)` |
| MAIN-world globals | automerchant, OasisCalc | `window.__npcLocksInstalled`, `Travian.api` Proxy, `__npcWrapped` |
| Synthetic events | automerchant, QoL | `isTrusted: false` clicks/input events on game controls |
| Game function wrapping | automerchant, OasisCalc | `Travian.api` and `Travian.React.Hero.openResourceTransfer` replaced |
| Game DOM mutations | QoL, OasisCalc, travAlarm, night_mode | Extension modifies game-owned elements, attributes, or row order |

## Priority fix plan

### Phase 1 — Stop the bleeding (highest impact on warning)

1. **RankTracker:** Remove background alarm fetches. Only collect stats when user has the stats page open in a tab.
2. **travAlarm:** Remove the polling loop in `content.js:146-149`. Read from on-page DOM only.
3. **automerchant:** Remove all `cb.click()`, form fills via native setters, and the MAIN-world lock/bridge scripts.

### Phase 2 — Reduce request fingerprint

4. **OasisCalc:** Remove MAIN-world `Travian.api` Proxy. Cache server type in `chrome.storage`. Make hero sync button-only.
5. **QoL:** Remove synthetic clicks on farm-list checkboxes. Throttle background tab opening (1 tab/s, cap 5).
6. **NSC:** Stop auto-fetching on popup open. Show cached data, fetch on explicit click only.
7. **inactiveOpenerV3:** Cap tabs per click to 5-10 with 1.5-4s jittered delays.

### Phase 3 — Hide from page detection

8. **All extensions:** Move localStorage keys to `chrome.storage.local`.
9. **All extensions with DOM injection:** Use closed shadow roots, neutral/random IDs.
10. **night_mode:** Use `chrome.scripting.insertCSS` instead of `<style>` node. Remove `--nm-*` from `:root`.
11. **automerchant + OasisCalc:** Remove all MAIN-world code and globals.

### Phase 4 — Cleanup

12. Remove console logs with extension names from release builds.
13. Remove Google Fonts imports from content CSS (OasisCalc, travAlarm).
14. Remove `externally_connectable` from OasisCalc (legacy FarmListPro reference).

## New vectors to add to catalogue

Found during audit, not covered by current detection-vectors.md:

1. **TRV-01:** Wrapping game-client JS functions (Travian.api, React components) — found in OasisCalc, automerchant
2. **TRV-02:** Calling game-client JS functions directly — found in automerchant
3. **TRV-03:** Ad SDK mute/viewability tampering — found in QoL (skip-ads)
4. **TRV-04:** Game pages loaded in extension iframe (`Sec-Fetch-Dest: iframe`) — found in QoL
5. **TRV-05:** Cross-extension identifier leak in injected CSS — found in night_mode
6. **TRV-06:** Hard-coded game asset version in CSS — found in night_mode
7. **TRV-07:** Cross-extension amplification (opened tabs run all extensions' content scripts) — found in inactiveOpener
8. **DOM-08 / NET-06 suggestion:** `fetch()` with `cors/empty` headers on URLs the game only loads as navigations — found in travAlarm
9. **NET-03 addition:** CSS `@import` context (triggers CSP violation reports) — found in OasisCalc

## Recommendation

Contact Travian Customer Service (support article 119) and ask which timeframe was flagged. That narrows the cause to whichever extensions were active during that window.

The most impactful immediate action is disabling the RankTracker background alarm and the travAlarm polling loop. Together they generate the most non-human request patterns visible to server-side analysis.
