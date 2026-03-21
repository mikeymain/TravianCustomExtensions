# NextSettlementCalc: Kalman Filter Prediction Redesign

**Date**: 2026-03-21
**Status**: Approved
**Goal**: Replace the 4th-order Taylor series prediction model with a self-correcting Kalman filter to improve accuracy across all game stages.

## Problem

The current prediction model fits a 4th-order polynomial (Taylor series with velocity, acceleration, jerk, snap) to ~28 days of daily CP history from `/statistics/general`. This fails because:

- CP production changes in **discrete steps** (building upgrades, new villages, celebrations), not smooth curves
- Polynomial drift amplifies errors over time
- Needs 4-14+ non-zero data points before jerk/snap are trustworthy — unreliable early game
- Newton-Raphson solver on 4th-order polynomial can diverge or oscillate
- Recent anomalies (big celebration day) pollute the regression for weeks

## Solution: Kalman Filter + Celebration Simulation

### State Model

State vector:
```
x = [ cp, v, a ]
```
- `cp` — current total culture points
- `v` — CP production rate (CP/second)
- `a` — acceleration (CP/second², captures building upgrades & new villages)

State transition (constant-acceleration kinematic model):
```
cp' = cp + v·dt + ½·a·dt²
v'  = v + a·dt
a'  = a
```

Measurement vector (from each scrape):
```
z = [ totalCp, dailyCp/86400 ]
```

### Filter Lifecycle

**Initialization** (first scrape or no prior state):
- `cp` = scraped `totalCp`
- `v` = scraped `dailyCp / 86400`
- `a` = 0
- High initial covariance on `a`, low on `cp` and `v`

**Predict step** (every 1s in popup, every 60s in background):
- Project state forward using transition model
- Grow uncertainty via process noise Q

**Update step** (every 5 min when fresh data arrives):
- Compare predicted vs scraped `cp` and `v`
- Kalman gain corrects state — self-adjusting within 1-2 update cycles after production changes

**Storage**: Full filter state (`x` vector, `P` covariance matrix 3×3) in `chrome.storage.local` per server origin.

### Process Noise Tuning

| State | Noise | Rationale |
|-------|-------|-----------|
| `cp` | `0.1` CP²/s | Well-modeled by production + celebrations |
| `v` | `(0.5/86400)²` | Changes every few days (building completes) |
| `a` | `(0.1/86400²)²` | Least certain — changes unpredictably |

Scaled by `dt` in prediction step. Exposed as constants for easy tuning.

### Celebration Simulation (Retained)

Kept from current implementation, layered on top of filter prediction:

**Unchanged:**
- Town Hall level duration tables (levels 1-20, small & large)
- Small celebration reward: `min(village_cp_prod, 500 × speed)`
- Large celebration reward: `min(current_daily_cp, 2000 × speed)`
- Repeating event queue sorted by time
- Server speed detection from hostname

**Changed:**
- Simulation fed by filter's `[v, a]` instead of Taylor polynomial derivatives
- Celebration CP rewards added as discrete jumps (no distributed acceleration estimate)
- Velocity at event time: `v + a·t_event`
- Quadratic solve for "time to target" instead of Newton-Raphson on 4th-order polynomial

### Projection Loop (Target Date Calculation)

1. Start from Kalman filter's current state `[cp, v, a]`
2. Build celebration event queue from village timers
3. Step through events chronologically:
   - Between events: `cp += v·dt + ½·a·dt²`, `v += a·dt`
   - At event: add celebration reward to `cp`
   - Check if target reached — quadratic formula for exact time
4. If no events remain, solve remaining distance with quadratic

### Edge Cases

1. **New account / no history** — Initialize with first scrape, high covariance. Converges after 3-4 measurements (~15-20 min).
2. **Long gap** (browser closed hours/days) — Large dt grows uncertainty. Next measurement heavily weighted, effectively resets. Correct behavior.
3. **Negative velocity** — Clamp `v` to `max(v, base_rate)`. Negative CP production impossible.
4. **Celebration between scrapes** — CP jump appears in next measurement. Filter adjusts `v` upward slightly, self-corrects at following update.

## What Gets Deleted

- `calculateTrends()` — 28-day window / finite difference / jerk / snap analysis
- `taylorCP()` / `taylorStep()` — 4th-order polynomial evaluation
- `solveTime()` — Newton-Raphson solver
- All jerk (`j`) and snap (`s`) state throughout codebase

## What Gets Added

- `KalmanFilter` class in `shared.js` — ~80-100 lines (predict, update, serialize/deserialize)
- `solveQuadratic()` utility — ~10 lines
- Tuning constants object

## What Stays

- All data collection / scraping logic (content.js, background.js fetch)
- Celebration event queue and TH duration tables
- Village timer extraction
- Popup UI, alarm system, storage keys
- Server speed detection

## Net Effect

Replace ~200 lines of trend analysis + Taylor + Newton-Raphson with ~110 lines of Kalman filter + quadratic solver. Simpler, more maintainable, self-correcting.
