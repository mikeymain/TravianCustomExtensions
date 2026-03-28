# OasisCalc Session-Only Results Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace stale cross-session scan data with session-only results, and show "Showing X of Y oases in radius" so the user knows how much of their known oasis database has been freshly scanned.

**Architecture:** Revert the previous scan-age feature commits, stop loading `resultsMap` from storage on init (so the list is always fresh), and prepend a count line to both result renderers. `knownOases` (the oasis coordinate database) still persists across sessions and provides the "Y" total.

**Tech Stack:** Vanilla JS, Chrome MV3 extension.

---

### Task 1: Revert the scan age feature commits

**Files:**
- No direct file edits — git revert only

**Step 1: Revert the 5 commits in order (newest first)**

```bash
cd g:/coding/TravianCustomExtensions
git revert --no-commit bcdb760 977ed89 2554dcb 5aa3979 de7ca8b
git commit -m "revert(oasiscalc): remove scan age color-coding feature"
```

**Step 2: Verify the revert is clean**

```bash
git show HEAD --stat
```

Expected: changes to `constants.js` and `analyzer.js` only, removing `sessionOases`, `scannedAt`, `getAgeIndicator`, and the age badge spans.

Also verify `constants.js` Global State block no longer has `sessionOases`:

```bash
grep "sessionOases" extensions/OasisCalc/constants.js
```

Expected: no output.

```bash
grep "getAgeIndicator\|scannedAt\|sessionOases" extensions/OasisCalc/analyzer.js
```

Expected: no output.

---

### Task 2: Stop loading scan data on init

**Files:**
- Modify: `extensions/OasisCalc/ui.js:541`

**Step 1: Remove the `loadScanData()` call**

Find these two lines in `createUI()` (~line 540):

```js
  loadDatabase();
  loadScanData();
```

Remove only `loadScanData()`, leaving:

```js
  loadDatabase();
```

**Step 2: Verify**

Read the surrounding lines to confirm `loadScanData()` is gone and `loadDatabase()` is still present.

**Step 3: Commit**

```bash
git add extensions/OasisCalc/ui.js
git commit -m "feat(oasiscalc): clear resultsMap on session start — show only fresh scans"
```

---

### Task 3: Add helper to count known oases in radius

**Files:**
- Modify: `extensions/OasisCalc/analyzer.js` — add helper before `renderHeroTab`

**Step 1: Insert helper function**

Find `function renderHeroTab()` in `analyzer.js` (~line 342). Insert this function immediately before it:

```js
function countKnownOasesInRadius(cx, cy, radius) {
  const half = MAP_SIZE / 2;
  let count = 0;
  knownOases.forEach((key) => {
    const [ox, oy] = key.split("|").map(Number);
    let dx = Math.abs(ox - cx);
    let dy = Math.abs(oy - cy);
    if (dx > half) dx = MAP_SIZE - dx;
    if (dy > half) dy = MAP_SIZE - dy;
    if (Math.sqrt(dx * dx + dy * dy) <= radius) count++;
  });
  return count;
}

```

**Step 2: Verify**

Read the lines around the insertion to confirm placement and no syntax errors.

**Step 3: Commit**

```bash
git add extensions/OasisCalc/analyzer.js
git commit -m "feat(oasiscalc): add countKnownOasesInRadius helper"
```

---

### Task 4: Add "Showing X of Y" line to `renderHeroTab`

**Files:**
- Modify: `extensions/OasisCalc/analyzer.js` — `renderHeroTab` result rendering block (~lines 396–409)

**Step 1: Replace the empty-state and result rendering block**

Find this block in `renderHeroTab` (~line 396):

```js
  const container = document.getElementById("_vpresults-container");
  if (list.length === 0 && resultsMap.size > 0) {
    container.innerHTML = `<div style="padding:10px;text-align:center;color:#fb923c;font-size:10px;">Hidden by filters (HP/Radius)<br>Total found: ${escapeHTML(String(resultsMap.size))}</div>`;
    return;
  }
  if (list.length === 0) {
    container.innerHTML =
      '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No oases found yet...</div>';
    return;
  }

  const halfMap = (MAP_SIZE - 1) / 2;
  const villageDid = getSelectedVillageDid();
  let html = "";
```

Replace with:

```js
  const container = document.getElementById("_vpresults-container");
  const knownInRadius = countKnownOasesInRadius(settings.cx, settings.cy, settings.radius);

  if (list.length === 0) {
    if (knownInRadius === 0) {
      container.innerHTML =
        '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No oases found yet...</div>';
    } else {
      container.innerHTML = `<div class="_vpcount-line">Showing 0 of ${escapeHTML(String(knownInRadius))} oases in radius — pan the map to scan</div>`;
    }
    return;
  }

  const halfMap = (MAP_SIZE - 1) / 2;
  const villageDid = getSelectedVillageDid();
  let html = `<div class="_vpcount-line">Showing ${escapeHTML(String(list.length))} of ${escapeHTML(String(knownInRadius))} oases in radius</div>`;
```

**Step 2: Verify**

Read the modified block to confirm:
- The old "Hidden by filters" branch is gone (no longer needed — `resultsMap` is session-only so all filtered oases were scanned this session)
- The count line is the first thing in `html` when results exist
- The `knownInRadius === 0` path shows the original "No oases found yet..." message

**Step 3: Commit**

```bash
git add extensions/OasisCalc/analyzer.js
git commit -m "feat(oasiscalc): show 'Showing X of Y' count line in hero tab"
```

---

### Task 5: Add "Showing X of Y" line to `renderTroopTabPreview`

**Files:**
- Modify: `extensions/OasisCalc/analyzer.js` — `renderTroopTabPreview` result rendering block (~lines 714–719)

**Step 1: Replace the empty-state block and initialise html with count line**

Find this block in `renderTroopTabPreview` (~line 712):

```js
  const topList = list.slice(0, 20);

  if (topList.length === 0) {
    container.innerHTML =
      '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No high-value oases in range</div>';
    return;
  }

  let html = "";
```

Replace with:

```js
  const topList = list.slice(0, 20);
  const knownInRadiusTroop = countKnownOasesInRadius(cx, cy, radius);

  if (topList.length === 0) {
    if (knownInRadiusTroop === 0) {
      container.innerHTML =
        '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No oases found yet...</div>';
    } else {
      container.innerHTML = `<div class="_vpcount-line">Showing 0 of ${escapeHTML(String(knownInRadiusTroop))} oases in radius — pan the map to scan</div>`;
    }
    return;
  }

  let html = `<div class="_vpcount-line">Showing ${escapeHTML(String(topList.length))} of ${escapeHTML(String(knownInRadiusTroop))} oases in radius</div>`;
```

Note: `renderTroopTabPreview` receives `cx`, `cy`, `radius` as parameters — use those directly (not `settings.cx` etc.).

**Step 2: Verify**

Read the modified block to confirm the count line is the first thing in `html` and the empty-state messages are correct.

**Step 3: Commit**

```bash
git add extensions/OasisCalc/analyzer.js
git commit -m "feat(oasiscalc): show 'Showing X of Y' count line in troop tab"
```

---

### Task 6: Add CSS for `._vpcount-line`

**Files:**
- Modify: `extensions/OasisCalc/oasis_finder.css` — append at end of file

**Step 1: Append the style**

Add at the end of `oasis_finder.css`:

```css
._vpcount-line {
  font-size: 10px;
  color: #888;
  padding: 4px 8px 2px;
}
```

**Step 2: Verify**

Read the last few lines of `oasis_finder.css` to confirm the rule was added.

**Step 3: Commit**

```bash
git add extensions/OasisCalc/oasis_finder.css
git commit -m "feat(oasiscalc): style _vpcount-line for oasis count display"
```

---

### Task 7: Run compliance check

Invoke `travian-compliance-check` on changed files: `ui.js`, `analyzer.js`, `oasis_finder.css`.

Expected: PASS — no new fetch calls, clicks, intervals, or game state mutations. All changes are in-memory computation and display rendering.
