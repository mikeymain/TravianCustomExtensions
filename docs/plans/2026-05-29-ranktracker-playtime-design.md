# Travian Rank Tracker — Playtime Display (Design)

**Date:** 2026-05-29
**Extension:** `extensions/TravianRankTracker`
**Status:** Approved design — ready for implementation plan

## Goal

Show a compact running **playtime** duration in the popup header: the elapsed
time since the *first dataset* recorded for the current server
(e.g. `⏱ 4d 6h`). "Playtime" here means a running clock anchored to the first
snapshot, not active/focused session time.

## Key decision: a never-trimmed anchor

`saveToHistory` caps history at `MAX_HISTORY_LEN = 2000` and `shift()`s off the
oldest entries. At the 30-minute scrape cadence that is ~41 days, after which
`history[0].timestamp` drifts forward and no longer represents the true first
dataset. Reading `history[0]` naively would silently undercount playtime for
any server tracked longer than ~6 weeks.

Therefore the start time is **snapshotted once** into a dedicated, never-trimmed
storage key and referred to for every calculation.

## Components

### 1. Anchor capture — `utils.js` (`saveToHistory`)

- New per-server storage key: `firstSeen_{origin}` — a single timestamp (ms).
- Set **once**, inside `saveToHistory` — the single chokepoint every snapshot
  flows through (background alarm *and* popup), so the anchor is captured even
  if the user never opens the popup.
- Logic: if `firstSeen_{origin}` is absent, set it to the oldest known
  timestamp:
  - `hist[0].timestamp` when history already has entries — backfills existing
    users from their oldest retained snapshot (best available estimate).
  - otherwise `current.timestamp` — the genuine first dataset for a new server.
- Never overwritten once set.
- The `firstSeen_` key is derived from `storageKey`
  (`history_{origin}` → `firstSeen_{origin}`).

### 2. Display — `popup.html`, `popup.js`, `style.css`

- **popup.html:** add `<span id="playtime">` inside `.header-actions`, before
  `#last-update`.
- **popup.js:**
  - New pure helper `formatDuration(ms)` — compact format:
    - `≥ 1 day`  → `Xd Yh`
    - `≥ 1 hour` → `Yh Zm`
    - otherwise  → `Zm` (floored, `0m` minimum)
  - New helper `updatePlaytime(serverOrigin, history)` — reads
    `firstSeen_{origin}` (falls back to `history[0]?.timestamp` if missing),
    then sets `#playtime` to `⏱ {formatDuration(now − anchor)}`.
  - Called from the load flow where `serverOrigin` is known: after
    `loadFromStorage` on open, and after `fetchAndRender` / `scrapeActiveScreen`.
  - Computed once per render — no live ticking timer (popup is open briefly).
- **style.css:** one rule for `#playtime`, matching the muted look of
  `#last-update`.

## Data flow

```
alarm / popup scrape
  → fetchAllEndpoints → processHtmlData → saveToHistory   (sets firstSeen once)
popup open
  → read firstSeen_{origin} → updatePlaytime → header label
```

No changes to the chart, the 30-minute cadence, or the scraped endpoints.

## Error handling / edge cases

- No history / no anchor yet → hide the label (empty `#playtime`); do not
  render `0m`.
- Server switch → label reflects whichever `serverOrigin` the popup resolved,
  consistent with the rest of the (single-server) popup.
- Backup/restore → automatic. Export uses `storage.local.get(null)` (all keys);
  restore does `clear()` + `set(data)`. The `firstSeen_*` key travels along with
  no code changes.

## Testing

- `tests/test_playtime_format.mjs` — pure-function unit test for
  `formatDuration`, mirroring `tests/test_kalman_filter.mjs`. Boundaries:
  `0 → 0m`, `59m`, exactly `1h → 1h 0m`, `23h 59m`, exactly `1d → 1d 0h`,
  multi-day.
- Manual (`travian-playwright-debug`): header shows a sensible value with seeded
  history; `firstSeen` is written once and not advanced on later scrapes.
- `travian-compliance-check` runs before completion. This change adds no DOM
  automation, fetch, or timing behavior — only a storage read plus a compute —
  so it is expected to pass cleanly.

## Scope / footprint

Four code files plus one test:

| File | Change |
|------|--------|
| `utils.js` | anchor write in `saveToHistory` (~6 lines) |
| `popup.js` | `formatDuration` + `updatePlaytime` + 2–3 call sites |
| `popup.html` | one `<span id="playtime">` |
| `style.css` | one rule |
| `tests/test_playtime_format.mjs` | new unit test |

No changes to `background.js`, the chart, the manifest's permissions, or the
scrape endpoints. Bump `manifest.json` version and add a `CHANGELOG.md` entry
per project convention.
