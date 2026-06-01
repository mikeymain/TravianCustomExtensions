# Travian CP Predictor (NextSettlementCalc)

A Chrome extension for Travian: Legends that predicts **when** the player will hit each village-settlement culture-point threshold, using a Kalman filter over scraped CP data and an event-driven simulation of in-progress celebrations. **Not distributed** — personal tool, included here as a portfolio sample.

## The problem

Settling a new village requires accumulating a specific amount of culture points (CP). The required threshold scales sharply (village 4 needs 20k CP, village 10 needs 319k, village 20 needs 1.4M…), and CP production isn't a flat number — it's a noisy time series driven by:

- Baseline daily production from each owned village.
- Small/large celebrations from the town hall, which add bursts of CP every ~24h.
- Town hall level (changes celebration duration).
- New villages coming online mid-progression.

The in-game UI shows "current CP" but never answers the actual question: *when, in real time, will I hit my next settlement target?* Players solve this by hand or in spreadsheets.

## What this extension does

A popup that, for each tracked server, shows:

- **Countdown** to the next settlement target (e.g. "3d 14h 22m").
- **Estimated calendar date/time** of settlement (locale-formatted, click to copy).
- **Progress bar** and live CP value, updated at 1 Hz.
- **Total daily production**.
- **Per-village controls** — town hall level, small/large celebration toggles — which feed back into the prediction.
- **Alarm** (browser notification + audio) when the target is reached. Snoozable.

## Architecture

Three execution contexts share a single utility module, attached to `globalThis.TSP` so it works without ES module imports in any context.

| File | Context | Responsibilities |
| --- | --- | --- |
| `shared.js` | All | Constants (CP thresholds per server speed, celebration duration tables, time conversions); `parseGameNumber` for noisy DOM/JSON values; the `KalmanFilter` class itself; quadratic solver for `distance = v·t + ½·a·t²`; formatters |
| `content.js` | Page | Scans current page DOM for CP values, daily production, and village list. Registers the server. Plays/pauses alarm audio on background message. |
| `background.js` | Service worker | Scheduled fetch (every 5 min via `chrome.alarms`) of `/village/statistics/culturepoints` and `/statistics/general` for every tracked server. Tries open tabs first (full session cookies), falls back to direct fetch. Maintains alarm state. |
| `popup.js` | Popup | Hydrates state from storage, renders village controls, runs the 1 Hz simulation loop, persists user toggles. |

## The interesting bit: Kalman filter for CP estimation

A naive approach to "when will I hit X CP?" is `time = (target - current) / daily_rate`. This fails for three reasons:

1. **Scraped values are noisy.** Travian rounds, the DOM updates lag the actual server state, and our scrape can land on a tick boundary. Two consecutive measurements can disagree by ±10 CP.
2. **Production rate changes** when buildings finish or new villages come online — and the player doesn't tell the extension when this happens.
3. **Linear extrapolation ignores acceleration.** A player upgrading culture-producing buildings has positive `a`; we need to project that forward.

The extension models the player's progression as a 3-state Kalman filter:

```
state    = [ cp,  v,  a ]              // current CP, velocity (CP/sec), acceleration (CP/sec²)
predict  : cp' = cp + v·dt + ½·a·dt²
            v' = v + a·dt
            a' = a
observe  : [ cp, v ]                   // measured total CP and daily-rate/86400
```

Each scrape produces a measurement; the filter blends it with the current state weighted by their respective uncertainties. The process-noise tuning treats CP measurement as accurate (R_cp = 1.0 CP²) but production rate as somewhat noisy (R_v ≈ (1 CP/day)²), and gives acceleration high prior uncertainty so the filter adapts when the player upgrades buildings.

State is persisted to `chrome.storage.local` between popup opens and survives service-worker suspension.

## The simulation loop

Once the filter gives us `[cp, v, a]`, the popup runs an event-driven simulation at 1 Hz:

1. Predict the filter forward to "now".
2. Build a priority queue of upcoming celebration completion events (per village, based on TH level and small/large mode).
3. Advance simulation time event-by-event. Between events, integrate passive production using the quadratic `passive = v·dt + ½·a·dt²`.
4. At each event, apply the celebration reward (`min(daily_rate, large_cap)` for large, `min(village_prod, small_cap)` for small) and re-queue the next instance.
5. As soon as `simulated_cp >= target`, solve the quadratic `½·a·t² + v·t - distance = 0` for the exact moment of crossing.

Iteration cap is 5000 events — generous enough for the longest endgame settlements without risking a hang on a degenerate input.

## Defensive parsing

CP values appear in three places on Travian's pages, each with different formatting and reliability:

1. DOM elements: `.cpProduction span`, `#stockBar .culturePoints .value`, `.expansion-tab .cp-value`
2. Embedded JSON: `"soFar": { "cpProduction": N }`
3. Embedded JSON: `"cpProducedForNextSlot": N`

The scraper collects every candidate, parses each through `parseGameNumber` (which handles Travian's locale-specific separators, `1.2k` / `1.5M` shorthand, and zero-width Unicode characters), filters out NaN/zero, and takes the **maximum**. This is robust against any one source being stale or unparseable.

For the village table, regex matches `tr.hover` and `tr.hl` rows. The background script can't use `DOMParser` (unavailable in MV3 service workers), so the same parsing happens via regex against the raw HTML there too.

## Manifest hygiene

- MV3.
- Permissions: `storage`, `notifications`, `alarms` — all required, all justified above.
- Host permissions and content-script matches: 12 Travian TLDs (`.com`, `.de`, `.us`, `.fr`, `.it`, `.cz`, `.pl`, `.ru`, `.tr`, `.ae`, `.net`, `.co.uk`).
- `web_accessible_resources`: only `alarm.mp3`, only to the same 12 origins.

## What this demonstrates

A small in-game UX gap solved with code that has more depth than it strictly needs to. The Kalman filter, the event-queue simulation, the multi-source parsing, and the cross-context shared module are the kinds of choices a developer makes when they care about getting the *right* answer, not just an answer. The total surface area is ~1.5k lines of vanilla JS across three execution contexts; it persists state correctly across service-worker suspensions and tracks multiple servers in parallel.
