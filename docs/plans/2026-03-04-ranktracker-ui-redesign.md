# TravianRankTracker UI Redesign — Design Doc
**Date:** 2026-03-04
**Scope:** `TravianRankTracker/popup.html`, `style.css`, `popup.js`
**Goal:** Polished dark gaming UI, no scrolling on either tab, collapsible delta rows, sidebar legend, "since last opened" delta column.

---

## Requirements

1. **No scrolling** on either tab — all content visible at popup size
2. **Current tab**: side-by-side columns (Weekly Top 10 left | General Rankings right)
3. **Delta rows**: collapsible per-section via a toggle button; collapsed by default; state persisted to storage
4. **New delta column**: "↕ Opened" — rank/value change since the last time the popup was opened
5. **History tab**: compact scrollable sidebar legend (115px) + chart fills remaining width
6. **Visual style**: polished dark gaming UI, medium grey background (not pitch black), CSS variables throughout, zero inline styles in JS
7. **Fix**: add missing `pin-btn` to popup.html (JS already handles it)

---

## Popup Size

**780 × 570 px** (from current 700 × 525)

---

## Color Palette (CSS Variables)

```css
:root {
  --bg:           #2c2c2c;   /* main background — medium grey */
  --bg-card:      #343434;   /* card/section background */
  --bg-elevated:  #3c3c3c;   /* hover, modal, chart area */
  --border:       #484848;
  --border-hover: #5a5a5a;
  --accent:       #71d000;   /* Travian green */
  --accent2:      #5bc0de;   /* info blue */
  --text:         #eaeaea;
  --text-dim:     #aaa;
  --text-muted:   #666;
  --positive:     #71d000;
  --negative:     #d9534f;
  --rank-high:    #71d000;
  --rank-mid:     #e6b800;
}
```

---

## Current Tab Layout

```
┌─────────────────────────────────────────────────────────────────────┐
│  HEADER: 🏆 Travian Tracker      [status]  [pin] [backup] [restore] │
├─────────────────────────────────────────────────────────────────────┤
│  [ Current ]  [ History ]                                            │
├───────────────────────────┬─────────────────────────────────────────┤
│  WEEKLY TOP 10    [▾ ∆]  │  GENERAL RANKINGS            [▾ ∆]      │
│  ─────────────────────── │  ────────────────────────────────────── │
│  PvP Attacker   #3        │  Population          #42  (18,500)      │
│  [deltas row - collapsed] │  [deltas row - collapsed]               │
│  Defenders      #7        │  Prod / Day          #18  (24,200/h)   │
│  [deltas row]             │  [deltas row]                           │
│  Robbers        #12       │  Prod So Far         #31  (1.2M)       │
│  PvE            #21       │  Offensive Strength  #91  (840k)       │
│  ...                      │  Defensive Strength  #14  (1.1M)       │
│                           │  CP / Day            #55  (320)        │
│                           │  CP So Far           #22  (14,400)     │
└───────────────────────────┴─────────────────────────────────────────┘
```

- Each section header row: `<section-title>` on left + `▾ Δ` toggle button on right
- Toggle collapses/expands ALL delta rows within that section
- Toggle state stored per-section in `storage.local` as `{ deltasExpanded: { top10: bool, general: bool } }`

---

## Delta Row Design

Each stat entry has a collapsible delta row beneath it. The delta row shows changes across **5 time references**:

| Column   | Description                                          |
|----------|------------------------------------------------------|
| Opened   | Change since last popup open (`lastOpened_{origin}`) |
| 1h       | Change vs. history point ~1 hour ago                 |
| 3h       | Change vs. history point ~3 hours ago                |
| D        | Change vs. history point ~24 hours ago               |
| W        | Change vs. history point ~7 days ago                 |

"Opened" delta is the most prominent — it directly answers "what changed since I last checked?"

### "Last Opened" Storage Logic

1. **On popup load** (before fresh fetch): read `latest_{origin}` from storage, save it as `lastOpened_{origin}`.
2. **After successful new render**: write the freshly fetched `data` back into `lastOpened_{origin}` so the _next_ open compares against today's data.
3. If `lastOpened_{origin}` is absent (first ever open): "Opened" column shows `—` for all values.

---

## History Tab Layout

```
┌──────────────────────────────────────────────────────────────────────┐
│  HEADER                                                               │
├──────────────────────────────────────────────────────────────────────┤
│  [ Current ]  [ History ]                                             │
├──────────────────────────────────────────────────────────────────────┤
│  [Raw Data] [Daily Peaks] [Reset Zoom]        [Velocity]             │
│  Groups: [None] [grp1 ×] [grp2 ×]  [+]                              │
├──────────────┬───────────────────────────────────────────────────────┤
│ LEGEND       │                                                        │
│ ● Attacker   │                                                        │
│ ● Defenders  │           CHART CANVAS                                │
│ ─ Res Raided │                                                        │
│ ● PvE rank   │           (fills ~420px height)                       │
│ ● Pop Rank   │                                                        │
│ ...          │                                                        │
│ (scrollable) │                                                        │
│ 115px wide   │                                                        │
└──────────────┴───────────────────────────────────────────────────────┘
```

- Sidebar: `115px` wide, full height of chart area, `overflow-y: auto`, thin scrollbar
- Chart: fills remaining width (~640px) and full height (~420px)
- Groups row stays above the sidebar+chart split
- Compare box: absolute overlay on the chart (unchanged behavior)

---

## Code Changes

### `popup.html`
- Restructure `#view-curr` to use CSS grid with two `<section>` columns
- Each section: `<div class="section-header">` (title + delta toggle button) + `<div class="stat-box">`
- Add `<button id="pin-btn">` to the header
- Restructure `#view-hist` to use CSS flexbox: `#chart-legend` sidebar + `#chart-wrap` main area
- Move group modal inside `#view-hist`
- Remove all inline styles from HTML

### `style.css`
- Full rewrite using CSS custom properties
- New classes: `.section-header`, `.stat-entry`, `.delta-row`, `.delta-row.collapsed`, `.stat-val-sub`
- `.legend-sidebar`: `width: 115px; overflow-y: auto; flex-shrink: 0`
- `.chart-wrap`: `flex: 1; min-width: 0; height: 420px`
- `.velocity-on` / `.velocity-off` classes for button state (eliminates JS inline style assignment)
- `.delta-toggle` button styling

### `popup.js`
- **`renderUI`**: emit `<div class="stat-entry">` + `<div class="delta-row">` HTML using CSS classes only; no inline style attrs
- **`getDiffRow`**: add "Opened" column as first entry using `lastOpenedData` closure variable; emit class-based HTML
- **Init block**: save `latest_` snapshot as `lastOpened_` before fetch; update `lastOpened_` after successful render
- **`updateVelocityButtonUI`**: replace `btn.style.*` with `btn.classList.toggle('velocity-on', isVelocityMode)`
- **Delta toggle wiring**: `initDeltaToggles()` function — reads `deltasExpanded` from storage, sets initial state, wires click handlers
- **`initCustomLegend`**: remove inline `dot.style.*` assignments; use CSS data attribute `data-color` + CSS `var()` or a `style` tag with `--dot-color` custom property per item
- **`initGroupManager`**: remove all `Object.assign(el.style, ...)` calls; use CSS classes
- **`updateCompareBox`**: move all `Object.assign(box.style, ...)` to a CSS class `.compare-box` pre-defined in style.css

---

## Files NOT Changed
- `utils.js` — data layer untouched
- `background.js` — untouched
- `chart.js` — untouched
- `manifest.json` — version bump to 6.0.0
