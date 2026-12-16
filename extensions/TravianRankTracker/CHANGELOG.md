# Rank Tracker changelog

## Rank Tracker 5.1.30 — 2026-12-16

- Prod so Far → Bounty: the 1h, 3h, 1d and 7d columns now average over exactly the last 1h, 3h, 24h and 7 days. They no longer use the nearest saved snapshot, which could make two columns show the same rate. With less history than the column, it averages the history there is.

## Rank Tracker 5.1.29 — 2026-12-16

- Prod so Far → Bounty keeps its total, but its 1h, 3h, 1d and 7d columns now show the average raid income per hour over that period (for example "1,000/h") instead of the bounty gained.

## Rank Tracker 5.1.28 — 2026-12-03

- Weekly data tooltip uses dd/mm dates.

## Rank Tracker 5.1.27 — 2026-12-03

- Wider rank tiers: Diamond is top 3% (was 2%), Emerald top 6% (was 3%), Platinum top 9% (was 6%).

## Rank Tracker 5.1.26 — 2026-12-02

- Header keeps only the Playtime chip. Hovering it shows how long after the server start you joined.

## Rank Tracker 5.1.25 — 2026-12-02

- Drag-to-compare edges snap to the same point as the hover dot, so they line up on series with gaps.

## Rank Tracker 5.1.24 — 2026-12-01

- 1d and 7d changes use the oldest saved point until history covers the full window, so early in a server they show the full change recorded so far.

## Rank Tracker 5.1.23 — 2026-11-28

- Playtime checks your active Travian tab’s Beginner’s Protection countdown on popup open and corrects a stale start after a respawn when the timing is unambiguous.

## Rank Tracker 5.1.22 — 2026-11-25

- Graph toolbar restyled: all controls are 28px tall, Filters is an outline button, and Time Interval and Average Over are labelled pills that fill the row.

## Rank Tracker 5.1.21 — 2026-11-25

- Graph toolbar uses two rows: Absolute / Per hour sits on the Filters row, and Time Interval and Average Over share one row.

## Rank Tracker 5.1.20 — 2026-11-25

- Saved group chips centre their name; the × delete button shows on hover or focus.

## Rank Tracker 5.1.19 — 2026-11-25

- Rank Tracker no longer sends raid income to TravAlarm. TravAlarm 3.68 and later work out FNPC from returning raids and incoming merchants instead. The cached raid income summaries are deleted on update.

## Rank Tracker 5.1.18 — 2026-11-25

- Removed raid income from the game's Production per hour table and stock bar tooltips (added in 5.1.17). Raid income still reaches TravAlarm for FNPC.

## Rank Tracker 5.1.17 — 2026-11-24

- Adds raid income to the game's production figures: the Production per hour table on the resources page, and the Production and Full in / Empty in lines in the stock bar tooltips. Raid income per hour is split evenly over the four resources and is ignored when the latest statistics sample is over 24 hours old.

## Rank Tracker 5.1.16 — 2026-11-24

- Sends the raid income per hour to TravAlarm for its FNPC time, through extension messaging only. Nothing is written to the game page.

## Rank Tracker 5.1.15 — 2026-11-24

- Graph tooltips show at most one decimal, so an average rank of 605.7 no longer reads as 605,727.
- Moves Absolute / Per hour next to Time Interval, removing the empty gap in the Graph toolbar.

## Rank Tracker 5.1.14 — 2026-11-22

- Adds Average rank under Graph → Filters → Overview, using the same calculation as Now.
- Renames the graph controls to Filters, Time Interval, and Average Over, and clarifies the Fields and Raiding labels. Saved metric selections and groups retain their existing references.

## Rank Tracker 5.1.13 — 2026-11-21

- Moves Choose metrics to the top of Graph and clarifies the Show last and Group points controls.
- Starts Graph with the Ranks group, which includes general ranks plus weekly PvE and Robbers.

## Rank Tracker 5.1.12 — 2026-11-21

- Makes the background script compatible with both service workers and background pages.

## Rank Tracker 5.1.11 — 2026-11-21

- Aligns graph time controls on the left and puts Metrics, saved groups, and Scale on the right above the chart.

## Rank Tracker 5.1.10 — 2026-11-21

- Gives the chart the full popup width, puts Window and Interval controls above it, and opens all metric categories from one button.

## Rank Tracker 5.1.9 — 2026-11-20

- Graph metric categories expand one at a time so the picker fits without scrolling.

## Rank Tracker 5.1.8 — 2026-11-20

- History → Production now plots **Fields + raiding**, **Raids**, and **Raids (no animals)** in resources per hour. Each uses the same trailing hour as Now. Only the combined line includes field production.

## Rank Tracker 5.1.5 — 2026-11-19

- Now: the average rank no longer shows the change since the last open; 1h, 3h, 1d and 7d remain.

## Rank Tracker 5.1.4 — 2026-11-19

- Graph: Military adds Offensive Strength Rank and Defensive Strength Rank.
- The metric list runs the full height beside the toolbar, so every metric fits without a scroll bar.

## Rank Tracker 5.1.3 — 2026-11-19

- Graph: metric list rows are 1px shorter so all metrics fit without a scroll bar.

## Rank Tracker 5.1.2 — 2026-11-19

- Graph: "Daily peaks" is replaced by interval averages: Raw, 1h, 3h, 6h, 12h, 24h, 48h, 72h and 1w. Each point is the mean of the snapshots in that interval.
- Per hour with an interval shows the average gain per hour inside each interval, without extra smoothing. Raw keeps the 3-hour raid window.
- A stored "Daily peaks" choice opens as 24h.

## Rank Tracker 5.1.1 — 2026-11-17

- Removed the Open column from the Now table.

## Rank Tracker 5.0.39 — 2026-11-17

- Graph: "Reset zoom" moved into the chart so zooming no longer wraps the toolbar and adds scrollbars to the metric list.

## Rank Tracker 5.0.38 — 2026-11-17

- Graph, Per hour: raid and PvE lines plot resources per hour (trailing 3-hour average) instead of the 3-hour total.
- Graph: with no rank line shown, the value axis moves to the left Y axis and the empty rank axis is hidden.
- Graph: value axis ticks under 100k show one decimal (8.5k) so narrow ranges no longer repeat labels.

## Rank Tracker 5.0.37 — 2026-11-12

- Renamed the hourly breakdown row to "Raids (no animals)" to match "Raids".

## Rank Tracker 5.0.36 — 2026-11-12

- Now: added "Raiding (no animals)" under the collapsible Prod / Hour row, with a trailing 3-hour hourly rate and change columns. Animal rewards are excluded at 160 resources per kill.

## Rank Tracker 5.0.35 — 2026-11-12

- Raid income shared with TravAlarm (FNPC time) now uses the trailing 3-hour rate, matching the popup's "Raids" row, instead of the whole-history average.

## Rank Tracker 5.0.34 — 2026-11-12

- Opening the popup within 30 seconds of the last refresh shows the stored data and skips the update (was 10 seconds).

## Rank Tracker 5.0.33 — 2026-11-12

- Fix graph clipping: constrain the view to the popup width and wrap toolbar controls when needed.
- Drag comparisons show the time-weighted average plotted value across the selected range, alongside the change and rate.
- Now: renamed "With raiding" to "Fields + raiding".
- Removed the "Avg/h with animals" and "Avg/h without animals" graph metrics.

## Rank Tracker 5.0.32 — 2026-11-11

- Status shows the refresh from before the popup opened, with the time since (for example `Last refresh 14:02 · 35m ago`).

## Rank Tracker 5.0.31 — 2026-11-11

- Opening the popup within 10 seconds of the last refresh shows the stored data and skips the update.

## Rank Tracker 5.0.30 — 2026-11-11

- Graph: quick range buttons 3h, 6h, 12h, 24h, 48h, 72h and 1w crop to the latest points; click the active one again to show all.
- Graph: smoother lines; Per hour values use a 5-point moving average.

## Rank Tracker 5.0.29 — 2026-11-11

- Graph: selectable average raiding per hour with and without animals, calculated from the trailing 3 hours. Available in both graph modes; observed weekly resets are handled.

## Rank Tracker 5.0.28 — 2026-11-11

- Now: average rank uses all seven General ranks (Population, Prod / Hour, Prod So Far, CP / Day, CP So Far, Offensive and Defensive Strength) plus weekly PvE and Robbers. Weekly Attack and Defense do not count.
- Its 1H, 3H, 1D and 7D changes compare only the ranks both snapshots hold, since background snapshots do not store weekly ranks.

## Rank Tracker 5.0.27 — 2026-11-11

- Reverts 5.0.26: the rank column is back to the 5.0.25 position.

## Rank Tracker 5.0.26 — 2026-11-11

- Now: the rank column sits another 30 pixels further right; values stay in place.

## Rank Tracker 5.0.25 — 2026-11-11

- Now: the rank column sits 30 pixels further right; values stay in place.

## Rank Tracker 5.0.24 — 2026-11-11

- Reverts 5.0.23: the popup is 800 pixels wide again.

## Rank Tracker 5.0.23 — 2026-11-11

- Now: the popup is 760 pixels wide (was 800), at any zoom.

## Rank Tracker 5.0.22 — 2026-11-11

- Fix: popup scrollbars came from the popup zoom (Ctrl+wheel) making the page larger than 800×600. The body size is now divided by the zoom so the zoomed popup stays 800×600. Reverts the 5.0.21 change that shrank the popup to almost nothing.

## Rank Tracker 5.0.21 — 2026-11-11

- Fix: the popup no longer shows page scrollbars or cuts off the 7D column when Chrome gives it slightly less than 800×600 (zoom or display scaling). The layout shrinks to the window instead.

## Rank Tracker 5.0.20 — 2026-11-10

- Now: Prod / Hour is gross field production per hour (statistics production per day ÷ 24), the figure the production rank uses, before crop upkeep. The production page is no longer fetched. Older snapshots that stored the net page total are read from their production per day, so changes and the graph stay consistent.

## Rank Tracker 5.0.19 — 2026-11-10

- Now: Prod / Hour shows production per hour again, with its changes. Its collapsible rows are "With raiding" (production plus raid income per hour, trailing 3 hours ÷ 3) and "Raids".

## Rank Tracker 5.0.18 — 2026-11-10

- Fix: Prod / Hour Fields jumped by about 250/h between refreshes. Background refreshes stored the statistics daily production ÷ 24, popup refreshes the production page total. Both now store the production page total (parsed without DOMParser). Older history keeps the mixed values, so changes against snapshots taken before 5.0.18 can still be off.

## Rank Tracker 5.0.17 — 2026-11-10

- Now: the Raids part of Prod / Hour is the hourly average over the past 3 hours again (bounty gained in the trailing 3 hours ÷ 3).

## Rank Tracker 5.0.16 — 2026-11-10

- Now: the Raids part of Prod / Hour is the hourly average over the past 2 hours (bounty gained in the trailing 2 hours ÷ 2), was 3 hours.

## Rank Tracker 5.0.15 — 2026-11-10

- Now: Prod / Hour is collapsible; Fields and Raids are breakdown rows with their own changes, like the other breakdowns.

## Rank Tracker 5.0.14 — 2026-11-10

- Now: the PvE animal resources breakdown moves under Robbers, below Raiding, renamed "Animals". PvE is no longer collapsible. A saved open PvE row opens Robbers.

## Rank Tracker 5.0.13 — 2026-11-10

- Now: Prod / Hour shows production per hour plus raid income per hour (bounty gained in the trailing 3 hours ÷ 3), with "Fields … · Raids …" beneath. Its changes use the same sum; the rank stays the production rank.
- Replaces the 5.0.12 "Raided total" (cumulative bounty) under Prod / Hour.

## Rank Tracker 5.0.12 — 2026-11-10

- Now: average rank uses Population, Prod / Hour and CP / Day ranks only; attack and defense ranks no longer count.
- Now: PvE and Robbers are collapsible again, with Resources and Raiding as breakdown rows (reverts the 5.0.11 sub-line layout).
- History: drag-compare lists every visible metric. Series with missing samples at the selection edges (weekly ranks and population are not saved by background collection) use the nearest value inside the selection; unchanged metrics show 0.
- History: in Per hour mode, raid and PvE counters plot the total gained in the trailing 3 hours, interpolated from saved history, instead of per-sample rates.

## Rank Tracker 5.0.11 — 2026-11-07

- Now: PvE and Robbers are no longer collapsible. Their extra values show beneath the main value as "Resources: …" and "Raiding: …". Only Prod So Far keeps its breakdown.

## Rank Tracker 5.0.10 — 2026-11-07

- Now: when an expanded breakdown would push rows out of view, the table switches to denser rows so every metric stays visible.

## Rank Tracker 5.0.9 — 2026-11-07

- The 1h, 3h, D and W changes no longer show "-" after time with no saved points (browser closed or asleep). A snapshot for the missed time is simulated from the saved points either side of it. Weekly counters that reset in the gap are left out.

## Rank Tracker 5.0.8 — 2026-11-07

- Hovering the Server chip shows how long after the server start you joined.

## Rank Tracker 5.0.7 — 2026-11-07

- Header adds a "Server: …" chip with the time since the server started, read from the statistics page.

## Rank Tracker 5.0.6 — 2026-11-07

- Header chips read "Total players: …" and "Playtime: …"; breakdown labels drop the colon.
- "Avg rank" label is 2px smaller.
- Collapsible rows no longer show a box on hover; the row highlight stays.
- The metrics table fills the panel: rows share spare height when breakdowns are collapsed and the table scrolls when they do not fit.

## Rank Tracker 5.0.5 — 2026-11-07

- Header: History tab renamed to Graph; playtime chip reads "Playtime …"; brand text and server chip removed.

## Rank Tracker 5.0.4 — 2026-11-07

- Robbers breakdown shows Raiding only; the PvE part is removed.
- Clicking anywhere on a collapsible row expands or collapses it.
- Breakdown labels end with a colon: "Raiding:".

## Rank Tracker 5.0.3 — 2026-11-07

- PvE, Robbers and Prod So Far rows are collapsible. Expanded rows show a breakdown with its own change columns:
  PvE → Resources; Robbers → Raiding (excluding PvE) and PvE; Prod So Far → Fields and Bounty.
- Expanded rows are remembered between popup opens.

## Rank Tracker 5.0.2 — 2026-11-07

- Robbers shows total raided on top and raiding excluding PvE below, labelled "raiding".
- Prod So Far puts the label before the number: "fields 17,419".

## Rank Tracker 5.0.1 — 2026-11-07

- Prod So Far shows total production on top and field production (total minus bounty) below.

## Rank Tracker 5.0.0 — 2026-11-07

New popup, rebuilt from scratch. Data collection, history, storage and backups are unchanged; saved data, metric visibility and groups carry over.

- One 800 × 600 screen per view with no scrolling. The Now and History tabs sit in the top bar next to the server, player count, playtime and update status.
- Now: the average rank is shown on a flip-digit board with its tier, percentile and Open, 1h, 3h, 1d and 7d changes. All weekly and general rankings are in one table with rank and value changes in each column. The Weekly header shows when weekly data was observed.
- History: metrics are listed by section (Weekly, Raids, Population, Production, Culture, Military) in a sidebar beside the chart. **Raw / Daily peaks** and **Absolute / Per hour** are segmented controls. **Save group** stores the visible metrics under a name; **Clear** hides all.
- The comparison box, tooltips and chart colours were redrawn. Export, import and rank tier buttons use icons, and the tier list is built from the tier thresholds.
- New icon.

## Rank Tracker 4.8.5 — 2026-10-21

- The 1h, 3h, D and W changes now show "-" when no saved point lies within half that window, instead of comparing against the current value or a much older point.
- Background updates no longer record the last known population as a new reading, so the population graph has gaps instead of flat lines between popup openings.

## Rank Tracker 4.8.4 — 2026-10-20

- Restoring a backup now asks first when it would delete saved data that isn't in the backup, such as another server's history. Cancel keeps everything as it was.
- Removed the unused `cookies` permission and the web-accessible `chart.js` entry; the popup still loads the chart locally.

## Rank Tracker 4.8.3 — 2026-10-20

- An unreadable production total no longer overwrites Prod / Hour with an empty value; the value from the statistics data is kept.
- Statistics read from the page are stored only when they are numbers, so unexpected page text can't end up in history or the popup.
- A failed backup download now shows "Error: Backup failed" instead of failing silently.

## Rank Tracker 4.8.2 — 2026-10-05

- Preserve reset boundaries when opening the popup; save direct page observations to history.
- Separate fresh weekly observations from cached background values; rates skip missing observations.
- Serialize snapshot/restore writes; reject older completed fetches and pin each popup to its server.
- Validate backups before writing, retain existing storage if the write fails, sort imported history, and discard derived income caches. Restore is available before login or network collection.
- Fix accidental filter handlers, repeated group handlers, stale chart loads, invalid zoom ranges, and excessive interpolation across history gaps.
- Reject unrelated statistics tables as population/weekly data, prefer fresh fields over cached values, handle JSON string braces and signed numbers, and reject pages without usable statistics.
- Correct raid-income averages across missing values and resets; publish the observation timestamp rather than the current page-load time.
- Refresh hourly production from parsed daily production, display zero general values, correct rank-tier help, and avoid caching a false playtime anchor when the oldest inbox page fails.

## Rank Tracker 4.8.1 — 2026-10-05

- Fixed reset-related negative value changes in Current comparisons (including since last open) and History tooltip, selection, and velocity calculations.
- Detect counter drops from observations instead of relying on local Monday midnight; bridge multiple observed resets and skip missing samples. Daily bounty resets are handled in History.
- Preserve pre-reset history within the deduplication window and keep valid zero raid values instead of replacing them with legacy values.
- Existing history is handled on display; no data reset is required. Unobserved gains cannot be reconstructed.

## v4.8.0 — Playtime anchored to game start

- Playtime timer now starts from the received-time of the first Travian system
  message ("TG Support") in the inbox — i.e. when the account actually started
  on the server — instead of the first tracker snapshot.
- New `fetchGameStart()` in utils.js: fetches `/messages/inbox` (last page when
  paginated), takes the oldest `tr.support` row, parses its `td.dat` label
  ("today, 17:09" / "yesterday, …" / "dd.mm.yy, …") via `parseTravianDate()`.
- Fetched at most once per server; stored in a `gameStart_{origin}` key.
  Falls back to the old `firstSeen_{origin}` anchor, then oldest history entry.

---

## v4.7.0 — Rebalanced Rank Tiers

- Reworked `RANK_TIERS` so the elite tiers are genuinely rare and the middle is
  no longer a free ride. Old curve gave diamond to the entire top 10% and gold
  all the way down to the 40th percentile.
- **Denominator changed to active accounts.** Percentiles now divide by
  `villageStrength.totalPlayers` (players with ≥1 village, ~14.6k) instead of
  `activatedPlayers` (every avatar ever created, ~18.4k, incl. dead accounts).
  Falls back to the old avatars count if the field is missing.
- New percentile cutoffs (as a fraction of active accounts):
  immortal 0.45% · ascended 0.9% · diamond 2% · emerald 3% · platinum 6%
  · gold 14% · silver 20% · bronze 30% · iron rest.
- Net effect: a rank in the top ~12% of active players reads as **gold**, and
  iron covers the bottom ~70%.

---

## v4.6.0 — Playtime

- **New:** Header now shows playtime — elapsed time since the first recorded
  snapshot for the current server (e.g. `⏱ 4d 6h`).
- Anchored to a never-trimmed `firstSeen_{origin}` key written once in
  `saveToHistory`, so it stays correct past the ~41-day history cap.

---

## 🐛 Bug Fix: Data Gap During Sleep

### Root Cause
Two compounding issues caused the 3am→wake gap on the graph:

1. **Missing `onStartup` listener** — The periodic alarm was only registered inside
   `runtime.onInstalled`, which fires on install/update but **not** on browser restart.
   If Firefox restarted overnight, the alarm was never recreated, and background
   fetching silently stopped forever.

2. **Silent session-expiry discard** — When the Travian session cookie expired
   (inevitable overnight), `fetchForServer` detected the login page
   (`name="login"`) and executed a bare `return` — no logging, no diagnostic
   marker, nothing saved.  Every subsequent 30-minute alarm tick hit the same
   wall and discarded the result, producing the blank stretch on the graph.

### Fixes Applied
- Added `runtime.onStartup` — alarm is now guaranteed on every browser launch.
- Added `ensureAlarm()` — called on install, startup, AND on every alarm tick
  (belt-and-suspenders) to recover from any browser-level alarm loss.
- Every fetch now writes a diagnostic status to storage
  (`lastFetchStatus_{origin}`) so the popup can tell the user "Session expired —
  please log in" instead of silently showing stale data.

---

## 🔧 Refactoring Summary

### utils.js
- **New `fetchAllEndpoints()`** — single entry-point for the full 4-endpoint
  server scrape (general → overview → production → top10).  This eliminates
  the copy-paste between `background.js:fetchForServer` and `popup.js:fetchData`
  that previously existed.
- **New `mergeFields()` helper** — replaces the repetitive per-key if-null
  checks with a clean loop.
- **Extracted constants** — `DEDUP_WINDOW_MS`, `MAX_HISTORY_LEN`, `WEEKLY_KEYS`
  are now named and documented.
- **JSDoc comments** on every public function.
- **Table-index extraction** deduplicated — the "PvP / Defenders / PvE / Robbers"
  slot mapping was copy-pasted 3 times; now expressed once as a data-driven loop.

### background.js
- **`ensureAlarm()`** — idempotent; safe to call repeatedly, only creates
  alarm if missing.
- **`runtime.onStartup`** — ensures alarm survives browser restarts.
- **Removed all fetch logic** — delegates entirely to `fetchAllEndpoints()`.
- **Reduced from ~100 LOC to ~118 LOC** despite adding features (docs take space).

### popup.js
- **`fetchAndRender()`** replaces the old `fetchData()`** — wraps the shared
  `fetchAllEndpoints()` and maps status codes to user-facing error messages.
- **`DATASETS_CONFIG` array** — the 14-dataset chart configuration is now a
  declarative data structure instead of 14 inline object literals.
- **`aggregateDaily()` / `interpolateGaps()`** — the 60-line inline blocks
  in `loadGraph()` are now standalone, testable functions.
- **`initChartZoom()`** — the 70-line wheel listener is extracted into its
  own function with clearer variable names.
- **`setUpdateStatus()`** — small helper to avoid the repeated
  `document.getElementById('last-update')` pattern.
- **Section headers** with §-numbered JSDoc blocks for navigability.
- **Removed redundant `api` re-declarations** — the popup now declares `api`
  once at module scope.

### Unchanged files
- `popup.html`, `style.css`, `chart.js`, `icon128.png` — no changes.
- `manifest.json` — version bumped to 5.0.0, formatting cleaned up.
