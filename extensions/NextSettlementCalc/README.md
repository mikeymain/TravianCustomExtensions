# Next Settlement Calc (NextSettlementCalc)

Chrome Manifest V3 extension for forecasting when an account will have enough culture points for a selected village slot. Version 2.3.2.

## Forecasts

The main estimate uses the latest measured cumulative CP and daily production. Between observations it estimates passive production at that measured rate:

`current CP = measured CP + daily production × elapsed seconds / 86400`

Elapsed time counts from when the measured value first appeared. The game can publish CP late: a small account once read 167 CP for 11 hours, then 170. Repeating an unchanged value therefore does not restart the projection.

With no celebration plans, the remaining time is `(target − current CP) / daily production` days. For example, the live snapshot used during verification had 991 CP, 159 CP/day and a 2,000 CP target: approximately 6 days, 8 hours and 18 minutes, matching the game's displayed baseline.

Each village can queue a small party, a large party, or both. When both are selected, Small starts first and Large waits until Small finishes; the two then repeat as a cycle within that village. Villages run their queues independently. An observed cooldown delays the first queued start; without one, the first party starts now. CP is awarded at the start, not at the end. Already active parties have already paid their reward; their cooldowns never produce a second observed reward. The forecast assumes enough resources and that the player starts each queued party when available. It does not start parties in the game.

When a cooldown ends before the next village reading, the next party is assumed to have started when it ended, not when the forecast runs. If that start precedes the latest CP measurement, the measurement already includes the reward. A timer longer than any single celebration means a party is queued behind the running one; that party pays when the running one ends. Both rules depend on correct town hall levels.

The main estimate also continues production growth the planner has measured itself: the change in daily CP over the last three days, once readings span at least 12 hours. It never grows faster than the game's production-history slope. The popup shows the baseline without future parties alongside the plan. A separate **If building growth continues** estimate continues the full production-history slope. Both growth projections are capped at 2.5 times current production. This history scenario is optimistic and is not part of current CP or the main estimate. Unscheduled building upgrades, artwork, tasks, equipment, missed parties and special-world bonuses can change the actual date. The planner updates its baseline on the next successful reading. Village town hall levels must be set to the actual levels.

The forecast sums repeating future rewards and searches for the first target crossing. It has no 5,000-event cutoff and does not walk every past cooldown. Elapsed hypothetical parties are never added to current CP or used to trigger alarms.

### Standard-world celebration rules

| Speed | Cooldown divisor | Small cap | Large cap |
| ----- | ---------------- | --------- | --------- |
| x1    | 1                | 500       | 2,000     |
| x2    | 1                | 500       | 2,000     |
| x3    | 2                | 250       | 1,000     |
| x5    | 2                | 250       | 1,000     |
| x10   | 4                | 125       | 500       |

Small rewards use that village's daily CP; large rewards use the account's daily CP, subject to the caps. Large parties require town hall level 10.

Sources checked September 2026: [Celebrations and Town Hall](https://support.travian.com/en/articles/82-celebrations-and-town-hall), [Game Versions and Speed](https://support.travian.com/en/articles/20-game-versions-and-speed). Special-world and alliance bonuses are not modeled.

## Components

| File            | Responsibility                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------------- |
| `shared.js`     | CP thresholds, celebration rules, number/JSON parsing, production trend and prediction math           |
| `data.js`       | One page parser and immutable snapshot/settings merge functions, shared by all contexts               |
| `content.js`    | Reads the current page, preserves the observation time of unchanged embedded JSON, relays alarm audio |
| `background.js` | Serializes all server-data edits, fetches CP pages, handles persistent alarms and refresh schedules   |
| `popup.js`      | Renders data, sends narrow setting edits, protects against late reads after switching servers         |

`globalThis.TSP` exposes the shared functions without requiring ES modules. No build step or runtime dependencies are required for the extension.

## Data and refresh behavior

The parser reads exact embedded `culturalPointsOverview` or `culturePointsRank` measurements and scopes village parsing to `table#culture_points`. It preserves real zero values, decodes village names and uses village IDs to retain settings across renames. Names render as text in the popup.

The worker owns all updates to per-server snapshots. Page scans and popup edits are messages, so a refresh cannot overwrite a simultaneous setting edit. Measured CP timestamps and absolute cooldown deadlines are independent. A timer-only scan or a town hall edit cannot reset CP's clock. Older observations cannot replace newer measurements.

Existing `tsp_data_*` and target keys are retained. Legacy relative timers remain readable until a fresh village overview replaces them with absolute deadlines.

Every five minutes the worker requests a rescan from matching open tabs and falls back to the two CP/statistics pages when no fresh CP measurement is available. Opening the popup also refreshes tracked servers; the refresh button updates the selected server. Concurrent fetches for a server are deduplicated, requests time out, and login/empty pages are treated as failures. A worker wake does not itself fetch or reset the refresh schedule. Failed refreshes preserve saved data and show a message.

## Alarms

The alarm follows the selected server and target. Initial selection is saved automatically, including single-server installations. The target remains selected after it is reached. Alarm checks use observed CP plus passive extrapolation, never planned rewards or hypothetical growth.

Notifications and dismissal state survive worker suspension. Clicking or closing the notification dismisses that target until it is selected again. Muting stops current sound immediately. Audio plays in one matching game tab; if browser autoplay blocks it, a subsequent user gesture retries while the alarm is active. With no matching game tab, the desktop notification is still available.

## Forecast log

To measure and tune the model, the worker stores forecast samples in `tsp_log_<server>`. A sample is recorded for a fresh CP measurement (at most one every 30 minutes, plus the first measurement at or above the target), for each village edit (stepper clicks within two minutes merge into one sample) and for each target change. Each sample holds the observed CP and timestamp, the production inputs, the history and measured growth (`accelPerDay`, `measuredAccelPerDay`), the target, and absolute ETAs for three scenarios. `parties` is the main forecast. `baseline` is the main forecast without future celebrations. `growth` assumes the history trend continues. Village settings are stored only when they change. The log keeps the newest 3000 samples, roughly two months.

The ⤓ button in the popup downloads the selected server's log as JSON. To summarize it:

```sh
node scripts/cp-forecast-report.cjs cp-forecast-<server>-<date>.json
```

For reached targets, the report shows the forecast error (bias and mean absolute error, in hours) grouped by how far ahead the forecast was made. For targets not yet reached, it shows how much each ETA drifted per day; a good forecast stays put. It also lists each settings change, including cooldown changes, with the ETA shift it caused.

## Development and verification

From the repository root, using Node.js 24 or newer:

```sh
npm --prefix tests ci
npm --prefix tests run test:cp-planner
```

The tests exercise production files, including parser fixtures derived from a live game page, prediction math, concurrent worker updates, worker restarts and the popup DOM. Chrome APIs are substituted in tests; no game requests or real notifications are sent by the test suite.

`node tests/test_kalman_filter.mjs` remains a compatibility entry point for the predictor tests. The extension no longer uses a Kalman filter.

For an offline browser preview:

```sh
node tests/create-cp-preview.cjs
python -m http.server 8765 --bind 127.0.0.1 --directory extensions/NextSettlementCalc
```

Open `http://127.0.0.1:8765/dev.html`. This ignored development page combines the real popup, scripts and styles with local sample data; its controls do not affect saved game data.
