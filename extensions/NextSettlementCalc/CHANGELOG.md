# TSP Refactoring Changelog (v1.7 → v2.0)

## Architecture: Shared Module Pattern

**Before:** 4 duplicated functions + constants across `background.js`, `content.js`, and `data.js`.  
**After:** Single `shared.js` module exposes `globalThis.TSP` namespace, loaded first in all contexts via manifest.

| File | Role | Loads shared.js via |
|------|------|---------------------|
| `background.js` | Alarm + server fetching | manifest `background.scripts` array |
| `content.js` | Page scanning + audio | manifest `content_scripts.js` array |
| `popup.js` | UI + simulation | `<script>` tag in `popup.html` |

`data.js` is **eliminated** — its constants live in `shared.js`.

---

## What Changed

### Deduplication (~200 lines removed)
- `cleanSmartNum` → renamed `parseGameNumber`, now in `shared.js` only
- `extractProgression` → `shared.js` only
- `computeRegression` / `calculateTrends` → `shared.js` only
- `CEL_CAPS`, `CP_REQUIREMENTS`, `SMALL_CEL_SECONDS`, `LARGE_CEL_SECONDS` → `shared.js` only
- Taylor series evaluation → `taylorCP()` in `shared.js`
- Newton-Raphson solver → `solveTime()` in `shared.js`

### Magic Numbers Eliminated
| Before | After |
|--------|-------|
| `86400` | `SECS_PER_DAY` |
| `3600` | `SECS_PER_HOUR` |
| `7464960000` | `DAY_SQUARED` |
| `644972544000000` | `DAY_CUBED` |

### New Utility Functions
- `toPerSecond(dailyCp, growth, jerk, snap)` — unit conversion helper
- `taylorCP(rates, dt)` — 4th-order Taylor series evaluation
- `getCelebrationDuration(type, thLevel, speed)` — clean celebration lookup
- `formatDuration(secs)` / `formatHMS(secs)` — display formatting
- `storageKey(serverUrl)` — consistent storage key generation
- `linearSlope(points)` / `finiteDifferences(points)` — decomposed regression math

### Code Quality
- Full JSDoc on all public functions
- Consistent naming (`parseGameNumber` vs `cleanSmartNum`, `fetchServerData` vs `updateServerData`)
- DOM references cached in `popup.js` (avoids repeated `getElementById` in 1Hz loop)
- Destructured imports at top of each file for clear dependency documentation
- Removed redundant code (both branches of CP display color set identical values)
- `data-idx` parsed with explicit radix (`parseInt(x, 10)`)
- Optional chaining (`existing?.townHall ?? 1`) replaces verbose ternaries

### What Didn't Change
- All calculation logic preserved exactly (Taylor series, event queue simulation, Newton-Raphson)
- All UI behavior preserved (zoom, mute, copy, server switching)
- Storage format unchanged (backward compatible with v1.7 data)
- Manifest permissions unchanged
- CSS visual appearance unchanged
