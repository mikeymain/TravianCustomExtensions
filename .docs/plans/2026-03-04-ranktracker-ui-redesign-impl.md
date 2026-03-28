# TravianRankTracker UI Redesign — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Full visual and structural redesign of the TravianRankTracker popup — polished dark gaming UI, no-scroll layout, 2-column Current tab, sidebar legend on History tab, collapsible delta rows with a new "since last opened" delta column.

**Architecture:** Three files change: `popup.html` (restructured layout), `style.css` (full rewrite with CSS variables), `popup.js` (class-based HTML generation, new `lastOpenedData` tracking, `initDeltaToggles()`). `utils.js`, `background.js`, and `chart.js` are untouched. A module-level `lastOpenedData` variable captures the previous session's snapshot so `getDiffRow` can show changes since last open.

**Tech Stack:** Vanilla JS, CSS custom properties, Firefox MV3 extension popup (780×570px fixed).

---

## Task 1: Rewrite `popup.html`

**Files:**
- Modify: `TravianRankTracker/popup.html`

**What changes:**
- Add `pin-btn` to header (JS already handles it, just missing from HTML)
- `#view-curr`: CSS grid with two `.stat-column` divs, each with `.section-header` (title + `.delta-toggle` button) + `.stat-box`
- `#view-hist`: controls row → groups row → `.hist-body` flex container (`.legend-sidebar` + `.chart-wrap`)
- Group modal kept but moved inside `#view-hist`, class-based (no inline styles)
- All inline styles removed from HTML

**Step 1: Replace the full file**

```html
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <link rel="stylesheet" href="style.css">
    <script src="chart.js"></script>
    <script src="utils.js"></script>
</head>
<body>
    <div class="header">
        <h2>🏆 Travian Tracker</h2>
        <div class="header-right">
            <span id="last-update" class="status-text"></span>
            <button id="pin-btn" class="icon-btn" title="Pin to page">📌</button>
            <button id="btn-backup" class="icon-btn" title="Export All Data">💾</button>
            <button id="btn-restore" class="icon-btn" title="Import Data">📂</button>
            <input type="file" id="file-input" style="display:none;" accept=".json">
        </div>
    </div>

    <div class="tabs">
        <button class="tab-btn active" id="tab-curr">Current</button>
        <button class="tab-btn" id="tab-hist">History</button>
    </div>

    <div id="view-curr">
        <div class="current-grid">
            <div class="stat-column">
                <div class="section-header">
                    <span class="section-title">Weekly Top 10</span>
                    <button class="delta-toggle" id="toggle-top10" data-section="top10" title="Show/hide deltas">▾ Δ</button>
                </div>
                <div class="stat-box" id="top10-list">
                    <div class="loading">Checking...</div>
                </div>
            </div>
            <div class="stat-column">
                <div class="section-header">
                    <span class="section-title">General Rankings</span>
                    <button class="delta-toggle" id="toggle-general" data-section="general" title="Show/hide deltas">▾ Δ</button>
                </div>
                <div class="stat-box" id="stats-list">
                    <div class="loading">Loading...</div>
                </div>
            </div>
        </div>
    </div>

    <div id="view-hist" style="display:none;">
        <div class="chart-controls">
            <button class="c-btn active" data-f="all">Raw Data</button>
            <button class="c-btn" data-f="daily">Daily Peaks</button>
            <button class="c-btn" id="btn-zoom-reset" style="display:none;">Reset Zoom</button>
            <div class="spacer"></div>
            <button class="c-btn velocity-off" id="btn-velocity">Actual</button>
        </div>

        <div class="group-controls">
            <span class="group-label">Groups:</span>
            <button id="btn-group-none" class="c-btn group-btn-none">None</button>
            <div id="custom-groups-list" class="groups-list"></div>
            <button id="btn-add-group" class="icon-btn add-group-btn" title="Create Custom Group">+</button>
        </div>

        <div class="hist-body">
            <div id="chart-legend" class="legend-sidebar"></div>
            <div class="chart-wrap">
                <canvas id="rankChart"></canvas>
                <div id="compare-box" class="compare-box" style="display:none;"></div>
            </div>
        </div>

        <div id="group-modal" class="group-modal" style="display:none;">
            <div class="group-modal-title">Create Custom Group</div>
            <input type="text" id="group-name-input" class="group-modal-input" placeholder="e.g., All Ranks">
            <div id="group-items-list" class="group-modal-items"></div>
            <div class="group-modal-actions">
                <button id="btn-cancel-group" class="c-btn">Cancel</button>
                <button id="btn-save-group" class="c-btn btn-primary">Save</button>
            </div>
        </div>
    </div>

    <script src="popup.js"></script>
</body>
</html>
```

**Step 2: Commit**

```bash
git add TravianRankTracker/popup.html
git commit -m "feat(ranktracker): restructure popup.html for redesign"
```

---

## Task 2: Rewrite `style.css`

**Files:**
- Modify: `TravianRankTracker/style.css`

**What changes:**
- CSS custom properties for entire color palette
- `body` uses `display:flex; flex-direction:column` so tabs + content grow/shrink naturally — no pixel arithmetic needed
- `#view-curr` uses flex-grow, `.current-grid` is a 2-col CSS grid that fills remaining height
- `.hist-body` is a flex row: `.legend-sidebar` (fixed 115px) + `.chart-wrap` (flex:1)
- Velocity button uses `.velocity-on`/`.velocity-off` classes instead of JS inline styles
- Legend dot color uses `--dot-color` CSS custom property (set by JS via `style.setProperty`)
- `.compare-box` defined in CSS (fixed styles removed from JS)
- Group modal, group item buttons, modal item labels — all class-based

**Step 1: Replace the full file**

```css
/* ════════════════════════════════════════════════════════
   TravianRankTracker — style.css (v6.0)
   ════════════════════════════════════════════════════════ */

/* ── Design tokens ────────────────────────────────────── */
:root {
  --bg:           #2c2c2c;
  --bg-card:      #343434;
  --bg-elevated:  #3c3c3c;
  --border:       #484848;
  --border-hover: #5a5a5a;
  --accent:       #71d000;
  --accent2:      #5bc0de;
  --text:         #eaeaea;
  --text-dim:     #aaa;
  --text-muted:   #666;
  --positive:     #71d000;
  --negative:     #d9534f;
  --rank-high:    #71d000;
  --rank-mid:     #e6b800;
  --radius:       5px;
  --radius-sm:    3px;
}

/* ── Reset ────────────────────────────────────────────── */
* { box-sizing: border-box; }

/* Hide scrollbar globally except where re-enabled */
::-webkit-scrollbar { display: none; }
* { scrollbar-width: none; -ms-overflow-style: none; }

/* ── Body — flex column so content fills vertically ───── */
body {
  width: 780px;
  height: 570px;
  background: var(--bg);
  color: var(--text);
  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
  font-size: 12px;
  margin: 0;
  padding: 10px 12px 8px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* ── Header ───────────────────────────────────────────── */
.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 2px solid var(--accent);
  padding-bottom: 6px;
  margin-bottom: 8px;
  flex-shrink: 0;
}

h2 { margin: 0; font-size: 15px; color: var(--accent); letter-spacing: 0.3px; }

.header-right {
  display: flex;
  align-items: center;
  gap: 4px;
}

.status-text {
  font-size: 10px;
  color: var(--text-muted);
  margin-right: 6px;
}

.icon-btn {
  background: transparent;
  border: none;
  color: var(--text-muted);
  font-size: 14px;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: var(--radius-sm);
  transition: color 0.15s, background 0.15s;
}
.icon-btn:hover { color: var(--text); background: var(--bg-elevated); }

/* ── Tabs ─────────────────────────────────────────────── */
.tabs {
  display: flex;
  background: var(--bg-card);
  border-radius: var(--radius);
  padding: 2px;
  margin-bottom: 8px;
  flex-shrink: 0;
}

.tab-btn {
  flex: 1;
  background: transparent;
  border: none;
  color: var(--text-dim);
  padding: 5px;
  cursor: pointer;
  font-size: 12px;
  border-radius: var(--radius-sm);
  transition: all 0.15s;
}
.tab-btn.active {
  background: var(--bg-elevated);
  color: var(--text);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(0,0,0,0.3);
}

/* ── Current tab view ─────────────────────────────────── */
#view-curr {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.current-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  flex: 1;
  min-height: 0;
}

.stat-column {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 5px;
  flex-shrink: 0;
}

.section-title {
  font-size: 10px;
  color: var(--text-dim);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  font-weight: 600;
}

.delta-toggle {
  background: transparent;
  border: 1px solid var(--border);
  color: var(--text-muted);
  font-size: 9px;
  padding: 1px 6px;
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.15s;
  line-height: 1.5;
}
.delta-toggle:hover { border-color: var(--accent2); color: var(--accent2); }
.delta-toggle.active { border-color: var(--accent2); color: var(--accent2); background: rgba(91,192,222,0.12); }

.stat-box {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 6px 8px;
  flex: 1;
  overflow: hidden;
}

/* ── Stat entries ─────────────────────────────────────── */
.stat-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 3px 0;
  font-size: 12px;
}

.stat-divider {
  border-bottom: 1px solid var(--border);
  margin-bottom: 2px;
}

.label      { color: var(--text-dim); }
.stat-val-sub { font-size: 10px; opacity: 0.65; margin-left: 4px; }
.rank-high  { color: var(--rank-high); font-weight: 700; }
.rank-mid   { color: var(--rank-mid);  font-weight: 700; }
.val        { color: var(--text);       font-weight: 700; }

/* Delta row — collapses to zero height when .hidden */
.delta-row {
  font-size: 9px;
  color: var(--text-dim);
  text-align: right;
  line-height: 1.6;
  overflow: hidden;
  max-height: 40px;
  transition: max-height 0.2s ease, margin-bottom 0.2s;
  margin-bottom: 2px;
}
.delta-row.hidden {
  max-height: 0;
  margin-bottom: 0;
}

.delta-pos    { color: var(--positive); }
.delta-neg    { color: var(--negative); }
.delta-zero   { color: var(--border-hover); }
.delta-null   { color: var(--border); }
.delta-opened { font-weight: 700; margin-right: 2px; }

/* ── History tab view ─────────────────────────────────── */
#view-hist {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.chart-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
  flex-shrink: 0;
}
.spacer { flex: 1; }

.c-btn {
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text-dim);
  padding: 2px 10px;
  font-size: 11px;
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.15s;
}
.c-btn:hover { border-color: var(--border-hover); color: var(--text); }
.c-btn.active { background: var(--accent); color: #1a1a1a; font-weight: 600; border-color: var(--accent); }

#btn-zoom-reset { background: var(--negative); border-color: var(--negative); color: #fff; }
#btn-zoom-reset:hover { filter: brightness(1.1); }

/* Velocity toggle button states */
.velocity-on  { background: #ffad46 !important; border-color: #ffad46 !important; color: #1a1a1a !important; }
.velocity-off { background: var(--accent2) !important; border-color: var(--accent2) !important; color: #1a1a1a !important; }

.group-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
  min-height: 22px;
  flex-shrink: 0;
}
.group-label   { font-size: 10px; color: var(--text-muted); flex-shrink: 0; }
.group-btn-none { padding: 1px 8px; font-size: 10px; border-color: var(--negative); color: var(--negative); background: transparent; }
.group-btn-none:hover { background: rgba(217,83,79,0.1); border-color: var(--negative); }
.groups-list   { display: flex; gap: 4px; flex-wrap: wrap; flex: 1; }
.add-group-btn { color: var(--accent2); font-weight: 700; font-size: 18px; margin-left: auto; }

/* Group item buttons (in the groups row) */
.group-item-btn {
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text-dim);
  padding: 1px 6px;
  font-size: 10px;
  border-radius: 12px;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 5px;
  transition: border-color 0.15s;
}
.group-item-btn:hover { border-color: var(--border-hover); }
.group-item-del { color: var(--negative); font-weight: 700; font-size: 12px; line-height: 1; }

/* History body: sidebar legend + chart */
.hist-body {
  display: flex;
  gap: 6px;
  flex: 1;
  min-height: 0;
}

/* Sidebar legend — fixed 115px, scrollable */
.legend-sidebar {
  width: 115px;
  flex-shrink: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--border-hover) transparent;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.legend-sidebar::-webkit-scrollbar { display: block; width: 4px; }
.legend-sidebar::-webkit-scrollbar-track { background: transparent; }
.legend-sidebar::-webkit-scrollbar-thumb { background: var(--border-hover); border-radius: 2px; }

.legend-item {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 5px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 10px;
  color: var(--text-dim);
  user-select: none;
  transition: background 0.1s;
}
.legend-item:hover { background: var(--bg-elevated); }
.legend-item.inactive { opacity: 0.38; text-decoration: line-through; }

/* Legend color dot — color set via --dot-color custom property */
.legend-color {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background-color: var(--dot-color, #888);
}
.legend-color.dashed {
  background-color: transparent;
  border-radius: 0;
  border: 1px dashed var(--dot-color, #888);
}

/* Chart wrap — fills remaining width */
.chart-wrap {
  flex: 1;
  min-width: 0;
  position: relative;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 3px;
}
canvas { width: 100% !important; height: 100% !important; }

/* Compare box — fixed styles live here, JS only sets display/opacity */
.compare-box {
  position: absolute;
  top: 10px;
  left: 60px;
  pointer-events: none;
  background: rgba(26, 26, 26, 0.96);
  border: 1px solid var(--border-hover);
  padding: 12px;
  border-radius: 8px;
  z-index: 100;
  min-width: 180px;
  box-shadow: 0 8px 16px rgba(0,0,0,0.6);
  backdrop-filter: blur(2px);
  transition: opacity 0.2s ease-in-out;
}

/* Group modal */
.group-modal {
  position: absolute;
  top: 80px;
  left: 50%;
  transform: translateX(-50%);
  background: rgba(28, 28, 28, 0.97);
  backdrop-filter: blur(4px);
  border: 1px solid var(--accent2);
  padding: 15px;
  border-radius: 8px;
  z-index: 200;
  width: 220px;
  box-shadow: 0 8px 16px rgba(0,0,0,0.8);
}
.group-modal-title  { margin-bottom: 12px; font-weight: 600; color: var(--accent2); font-size: 13px; }
.group-modal-input  {
  width: 100%;
  background: var(--bg);
  color: var(--text);
  border: 1px solid var(--border);
  padding: 6px;
  border-radius: var(--radius-sm);
  margin-bottom: 12px;
  font-size: 12px;
}
.group-modal-items  {
  max-height: 160px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--accent2) transparent;
  margin-bottom: 12px;
  font-size: 11px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--text-dim);
  padding-right: 4px;
}
.group-modal-item   { display: flex; align-items: center; gap: 6px; cursor: pointer; }
.group-modal-actions { display: flex; justify-content: flex-end; gap: 8px; }
.btn-primary { background: var(--accent2); border-color: var(--accent2); color: #111; font-weight: 600; }
.btn-primary:hover { filter: brightness(1.1); }

/* ── In-page overlay widget ───────────────────────────── */
#trt-overlay {
  position: fixed;
  top: 60px;
  right: 20px;
  width: 320px;
  background: var(--bg);
  border: 1px solid var(--accent);
  border-radius: 6px;
  color: var(--text);
  font-family: 'Segoe UI', sans-serif;
  z-index: 10000;
  box-shadow: 0 4px 12px rgba(0,0,0,0.5);
  font-size: 13px;
  line-height: 1.4;
}
.trt-header {
  background: var(--bg-card);
  padding: 8px 12px;
  cursor: move;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid var(--border);
  border-radius: 6px 6px 0 0;
}
.trt-header span { font-weight: 700; color: var(--accent); font-size: 13px; }
#trt-close {
  background: transparent;
  border: none;
  color: var(--text-muted);
  font-size: 16px;
  cursor: pointer;
  padding: 0 4px;
}
#trt-close:hover { color: var(--text); }
#trt-content {
  padding: 10px;
  max-height: 400px;
  overflow-y: auto;
  scrollbar-width: none;
}

/* ── Utilities ────────────────────────────────────────── */
.loading { text-align: center; color: var(--text-muted); font-style: italic; font-size: 12px; }
.error   { color: var(--negative); font-size: 12px; text-align: center; }
```

**Step 2: Commit**

```bash
git add TravianRankTracker/style.css
git commit -m "feat(ranktracker): rewrite style.css with CSS variables and new layout"
```

---

## Task 3: `popup.js` — Module state + `lastOpenedData` tracking

**Files:**
- Modify: `TravianRankTracker/popup.js`

**What changes:**

1. Add `let lastOpenedData = null;` to module state (§0 section)
2. In DOMContentLoaded (§1), right after `serverOrigin` is confirmed, read `lastOpened_{origin}` from storage and set `lastOpenedData`
3. In `fetchAndRender` (§3), after calling `renderUI`, write the fresh data to `lastOpened_{origin}` storage
4. In `scrapeActiveScreen` (§3), after calling `renderUI`, write `mergedData` to `lastOpened_{origin}` storage

**Step 1: Add module-level variable**

In `popup.js` at line 19 (after `let isVelocityMode = false;`), add:

```js
/** Snapshot from the previous popup session — used for "since last opened" delta column. */
let lastOpenedData = null;
```

**Step 2: Load lastOpenedData in DOMContentLoaded**

Find the block that starts `const storageKey = \`history_${serverOrigin}\`;` (currently line 91) and add these two lines immediately after `storageKey` is defined:

```js
    const storageKey = `history_${serverOrigin}`;
    const lastOpenedKey = `lastOpened_${serverOrigin}`;
    const loRes = await api.storage.local.get([lastOpenedKey]);
    lastOpenedData = loRes[lastOpenedKey] || null;
```

**Step 3: Update lastOpened after `fetchAndRender` renders**

In `fetchAndRender`, locate the final two lines:
```js
    const res = await api.storage.local.get([storageKey]);
    renderUI(data, res[storageKey] || []);
```

Replace with:
```js
    const res = await api.storage.local.get([storageKey]);
    renderUI(data, res[storageKey] || []);
    await api.storage.local.set({ [`lastOpened_${serverOrigin}`]: data });
```

**Step 4: Update lastOpened after `scrapeActiveScreen` renders**

In `scrapeActiveScreen`, locate:
```js
        const res = await api.storage.local.get([storageKey]);
        renderUI(mergedData, res[storageKey] || []);
```

Replace with:
```js
        const res = await api.storage.local.get([storageKey]);
        renderUI(mergedData, res[storageKey] || []);
        await api.storage.local.set({ [`lastOpened_${serverOrigin}`]: mergedData });
```

**Step 5: Commit**

```bash
git add TravianRankTracker/popup.js
git commit -m "feat(ranktracker): add lastOpenedData tracking for since-last-opened delta"
```

---

## Task 4: `popup.js` — Refactor `renderUI` and `getDiffRow` to class-based HTML

**Files:**
- Modify: `TravianRankTracker/popup.js`

**What changes:**
- `getDiffRow` adds "Opened" as the first time reference (uses `lastOpenedData`), emits CSS classes instead of inline `style=` attributes
- Top 10 loop and `addGen` function emit `.stat-entry` / `.stat-row` / `.delta-row hidden` / `.stat-divider` class-based HTML, no inline styles

**Step 1: Replace `getDiffRow` inside `renderUI`**

Find the entire `getDiffRow` arrow function (starts at `const getDiffRow = (currRank, currVal...`) and replace it:

```js
    const getDiffRow = (currRank, currVal, keyRank, keyVal, isTop10 = false, label = '') => {
        const getOld = (histObj) => {
            if (!histObj) return { r: null, v: null, crossedReset: false };
            if (isTop10) {
                if (!histObj.top10) return { r: null, v: null, crossedReset: false };
                const item = histObj.top10.find(i => i.label === label);
                return {
                    r: item?.rank ?? null,
                    v: item ? cleanSmartNum(item.val) : null,
                    crossedReset: !!(histObj.timestamp && histObj.timestamp < resetTime),
                };
            }
            return { r: histObj[keyRank], v: histObj[keyVal], crossedReset: false };
        };

        const refs = [
            { tag: 'Opened', obj: getOld(lastOpenedData), prominent: true },
            { tag: '1h',     obj: getOld(h1) },
            { tag: '3h',     obj: getOld(h3) },
            { tag: 'D',      obj: getOld(hD) },
            { tag: 'W',      obj: getOld(hW) },
        ];

        const fmt = (curr, oldObj, isRank) => {
            const oldVal = isRank ? oldObj.r : oldObj.v;
            if (curr == null || oldVal == null) return '<span class="delta-null">—</span>';

            let diff;
            if (isTop10 && oldObj.crossedReset && !isRank) {
                const peakVal = getTop10Val(lastBeforeReset, label);
                if (peakVal != null && oldVal != null) {
                    diff = (peakVal - oldVal) + curr;
                } else {
                    return '<span class="delta-null">—</span>';
                }
            } else {
                diff = curr - oldVal;
            }

            if (diff === 0) return '<span class="delta-zero">=</span>';
            const positive = isRank ? diff < 0 : diff > 0;
            const cls = positive ? 'delta-pos' : 'delta-neg';
            return `<span class="${cls}">${diff > 0 ? '+' : ''}${diff.toLocaleString()}</span>`;
        };

        const fmtRef = ({ tag, obj, prominent }) => {
            const labelCls = prominent ? 'delta-opened' : '';
            return `<span class="${labelCls}">${tag}</span> ${fmt(currRank, obj, true)}`;
        };
        const rankParts = refs.map(fmtRef).join(' ');

        let valParts = '';
        if (currVal != null) {
            const fmtValRef = ({ tag, obj, prominent }) => {
                const labelCls = prominent ? 'delta-opened' : '';
                return `<span class="${labelCls}">${tag}</span> ${fmt(currVal, obj, false)}`;
            };
            valParts = ' &nbsp;|&nbsp; Val: ' + refs.map(fmtValRef).join(' ');
        }

        return `<div class="delta-row hidden">Rk: ${rankParts}${valParts}</div>`;
    };
```

**Step 2: Replace the Top 10 render loop**

Find the block `if (displayTop10.length > 0) { for (const item of displayTop10) {` and replace it:

```js
    if (displayTop10.length > 0) {
        for (const item of displayTop10) {
            const valClean = cleanSmartNum(item.val);
            const valDisp  = item.val ? item.val.toLocaleString() : '0';
            topHtml += `
                <div class="stat-entry">
                    <div class="stat-row">
                        <span class="label">${item.label}</span>
                        <span>
                            <span class="rank-high">#${item.rank}</span>
                            <span class="stat-val-sub">(${valDisp})</span>
                        </span>
                    </div>
                    ${getDiffRow(item.rank, valClean, null, null, true, item.label)}
                </div>
                <div class="stat-divider"></div>`;
        }
    } else {
        topHtml = '<div class="loading">No Top 10 Data</div>';
    }
```

**Step 3: Replace `addGen` lambda in the General Rankings section**

Find the `const addGen = (label, rank, points, keyRank, keyPoints) => {` arrow function and replace it:

```js
    const addGen = (label, rank, points, keyRank, keyPoints) => {
        const cls     = rank && rank <= 100 ? 'rank-mid' : 'val';
        const valDisp = points
            ? `<span class="stat-val-sub">(${points.toLocaleString()})</span>`
            : '';
        genHtml += `
            <div class="stat-entry">
                <div class="stat-row">
                    <span class="label">${label}</span>
                    <span><span class="${cls}">#${rank || '-'}</span>${valDisp}</span>
                </div>
                ${getDiffRow(rank, points, keyRank, keyPoints)}
            </div>
            <div class="stat-divider"></div>`;
    };
```

**Step 4: Commit**

```bash
git add TravianRankTracker/popup.js
git commit -m "feat(ranktracker): refactor renderUI/getDiffRow to class-based HTML, add Opened delta column"
```

---

## Task 5: `popup.js` — Add `initDeltaToggles()`

**Files:**
- Modify: `TravianRankTracker/popup.js`

**What changes:**

New function `initDeltaToggles()` reads persisted `deltasExpanded` state, applies `hidden` class to all `.delta-row` elements on load, and wires the toggle buttons to flip individual sections.

**Step 1: Add `initDeltaToggles()` after `loadFromStorage`** (insert before the `/* §4` section comment)

```js
/**
 * Wire the ▾ Δ toggle buttons in the Current tab.
 * Reads persisted state from storage; collapses delta rows by default.
 * Must be called after renderUI has populated the DOM.
 */
async function initDeltaToggles() {
    const res     = await api.storage.local.get(['deltasExpanded']);
    const expanded = res.deltasExpanded || { top10: false, general: false };

    const applyState = (section, isExpanded) => {
        const btn  = document.getElementById(`toggle-${section}`);
        const list = section === 'top10'
            ? document.getElementById('top10-list')
            : document.getElementById('stats-list');
        if (!btn || !list) return;

        list.querySelectorAll('.delta-row').forEach(row =>
            row.classList.toggle('hidden', !isExpanded)
        );
        btn.classList.toggle('active', isExpanded);
        btn.textContent = isExpanded ? '▴ Δ' : '▾ Δ';
    };

    applyState('top10',   expanded.top10);
    applyState('general', expanded.general);

    ['top10', 'general'].forEach(section => {
        document.getElementById(`toggle-${section}`)?.addEventListener('click', async () => {
            const r       = await api.storage.local.get(['deltasExpanded']);
            const current = r.deltasExpanded || { top10: false, general: false };
            current[section] = !current[section];
            await api.storage.local.set({ deltasExpanded: current });
            applyState(section, current[section]);
        });
    });
}
```

**Step 2: Call `initDeltaToggles()` after each `renderUI` call**

There are three places that call `renderUI`. Add `initDeltaToggles()` after each one:

1. In `loadFromStorage` — after `if (data.timestamp) renderUI(data, hist);`:
   ```js
   if (data.timestamp) { renderUI(data, hist); await initDeltaToggles(); }
   ```

2. In `fetchAndRender` — after `renderUI(data, res[storageKey] || []);`:
   ```js
   renderUI(data, res[storageKey] || []);
   await api.storage.local.set({ [`lastOpened_${serverOrigin}`]: data });
   await initDeltaToggles();
   ```

3. In `scrapeActiveScreen` — after `renderUI(mergedData, res[storageKey] || []);`:
   ```js
   renderUI(mergedData, res[storageKey] || []);
   await api.storage.local.set({ [`lastOpened_${serverOrigin}`]: mergedData });
   await initDeltaToggles();
   ```

**Step 3: Commit**

```bash
git add TravianRankTracker/popup.js
git commit -m "feat(ranktracker): add initDeltaToggles for collapsible delta rows"
```

---

## Task 6: `popup.js` — Remove remaining inline styles

**Files:**
- Modify: `TravianRankTracker/popup.js`

Four functions still set inline styles. Replace each with class-based equivalents.

### 6a — `updateVelocityButtonUI`

Replace the existing function:

```js
function updateVelocityButtonUI() {
    const btn = document.getElementById('btn-velocity');
    if (!btn) return;
    btn.innerText = isVelocityMode ? 'Avg / Hr' : 'Actual';
    btn.classList.toggle('velocity-on',  isVelocityMode);
    btn.classList.toggle('velocity-off', !isVelocityMode);
}
```

### 6b — `updateCompareBox`: remove the trailing `Object.assign(box.style, {...})`

Find this block (near the end of `updateCompareBox`) and delete it entirely — the styles are now in `.compare-box` CSS:

```js
    // DELETE the following block:
    Object.assign(box.style, {
        transition: 'opacity 0.2s ease-in-out',
        background: 'rgba(24, 24, 24, 0.95)',
        border: '1px solid #444',
        boxShadow: '0 8px 16px rgba(0,0,0,0.6)',
        borderRadius: '8px',
        padding: '12px',
    });
```

Keep all other logic in `updateCompareBox` unchanged.

### 6c — `initCustomLegend`: use CSS custom property for dot color

Replace the entire function:

```js
function initCustomLegend(chart) {
    const container = document.getElementById('chart-legend');
    if (!container) return;
    container.innerHTML = '';

    chart.data.datasets.forEach((ds, index) => {
        const isVisible = chart.isDatasetVisible(index);
        const div = document.createElement('div');
        div.className = `legend-item${isVisible ? '' : ' inactive'}`;

        const dot = document.createElement('span');
        dot.className = `legend-color${ds.borderDash?.length ? ' dashed' : ''}`;
        dot.style.setProperty('--dot-color', isVisible ? ds.borderColor : (ds.borderDash?.length ? '#555' : '#444'));

        const text = document.createElement('span');
        text.innerText = ds.label;

        div.appendChild(dot);
        div.appendChild(text);

        div.onclick = async () => {
            const nowVisible = chart.isDatasetVisible(index);
            chart.setDatasetVisibility(index, !nowVisible);
            chart.update('none');

            div.classList.toggle('inactive');
            dot.style.setProperty('--dot-color', !nowVisible
                ? ds.borderColor
                : (ds.borderDash?.length ? '#555' : '#444'));

            const r = await api.storage.local.get(['graphPrefs']);
            const newPrefs = r.graphPrefs || {};
            chart.data.datasets.forEach((d, i) => {
                newPrefs[d.label] = !chart.isDatasetVisible(i);
            });
            await api.storage.local.set({ graphPrefs: newPrefs });

            document.getElementById('compare-box').style.opacity = '0';
        };

        container.appendChild(div);
    });
}
```

### 6d — `initGroupManager`: replace inline style assignments with CSS classes

In the `renderGroups` function inside `initGroupManager`, replace the button and span construction:

```js
    const renderGroups = () => {
        container.innerHTML = '';
        for (const [groupName, groupLabels] of Object.entries(groups)) {
            const btn = document.createElement('button');
            btn.className = 'group-item-btn';

            const textSpan = document.createElement('span');
            textSpan.innerText = groupName;
            textSpan.onclick = async (e) => {
                e.stopPropagation();

                const anyHidden = chart.data.datasets.some(
                    (ds, i) => groupLabels.includes(ds.label) && !chart.isDatasetVisible(i),
                );

                const prR = await api.storage.local.get(['graphPrefs']);
                const newPrefs = prR.graphPrefs || {};
                chart.data.datasets.forEach((ds, i) => {
                    if (!groupLabels.includes(ds.label)) return;
                    chart.setDatasetVisibility(i, anyHidden);
                    newPrefs[ds.label] = !anyHidden;
                });
                chart.update('none');
                await api.storage.local.set({ graphPrefs: newPrefs });
                initCustomLegend(chart);
            };

            const delSpan = document.createElement('span');
            delSpan.className = 'group-item-del';
            delSpan.innerHTML = '&times;';
            delSpan.onclick = async (e) => {
                e.stopPropagation();
                delete groups[groupName];
                await api.storage.local.set({ customGroups: groups });
                renderGroups();
            };

            btn.appendChild(textSpan);
            btn.appendChild(delSpan);
            container.appendChild(btn);
        }
    };
```

In the modal item creation (inside `btn-add-group` click handler), replace the label inline style:

```js
        for (const ds of chart.data.datasets) {
            const lbl = document.createElement('label');
            lbl.className = 'group-modal-item';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.value = ds.label;
            cb.style.cursor = 'pointer';
            lbl.appendChild(cb);
            lbl.appendChild(document.createTextNode(ds.label));
            itemsList.appendChild(lbl);
        }
```

**Step 5: Commit**

```bash
git add TravianRankTracker/popup.js
git commit -m "feat(ranktracker): remove all inline styles from JS, use CSS classes"
```

---

## Task 7: Bump `manifest.json` version

**Files:**
- Modify: `TravianRankTracker/manifest.json`

**Step 1: Update version field**

Change `"version": "4.5.0"` to `"version": "6.0.0"`.

**Step 2: Commit**

```bash
git add TravianRankTracker/manifest.json
git commit -m "chore(ranktracker): bump version to 6.0.0 for UI redesign"
```

---

## Task 8: Manual verification checklist

Load the extension in Firefox (`about:debugging` → Load Temporary Add-on → select `manifest.json`).

**Current tab:**
- [ ] Popup is 780×570px, no scrollbar visible
- [ ] Two equal columns side by side — left "Weekly Top 10", right "General Rankings"
- [ ] Background is medium grey (~#2c2c2c), accent is green
- [ ] Delta rows are collapsed by default (▾ Δ button)
- [ ] Clicking ▾ Δ expands all delta rows in that section, button turns blue and shows ▴ Δ
- [ ] Expanded state persists across popup close/open
- [ ] Delta rows show "Opened" as first column in bold
- [ ] "Opened" shows `—` on first ever open (no `lastOpened_` in storage yet)
- [ ] After closing and reopening, "Opened" column shows actual diffs
- [ ] Positive rank changes (lower number) in green, negative in red
- [ ] Pin button (📌) appears in header and works

**History tab:**
- [ ] Left sidebar (115px) shows all 18 datasets as a scrollable list
- [ ] Sidebar scrolls independently; chart fills remaining width
- [ ] Clicking legend items toggles dataset visibility and persists
- [ ] Velocity toggle shows orange when active, blue when inactive (no inline styles)
- [ ] Drag-select compare box appears as overlay on chart
- [ ] Groups: create/delete groups works
- [ ] Zoom/pan works; Reset Zoom button appears when zoomed

**Both tabs:**
- [ ] Zero horizontal/vertical scrolling in either tab
- [ ] No `style="..."` attributes generated by JS (inspect DOM to verify)

---
