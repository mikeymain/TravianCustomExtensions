# OasisCalc Scan Age Indicator Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Show a color-coded age badge (green/yellow/red) on each oasis result card indicating how recently that oasis was scanned.

**Architecture:** Add a `scannedAt` timestamp to each `resultsMap` entry when tiles are processed, track a session-only `sessionOases` Set for "scanned this session" detection, then render a `🕐 Xm/Xh/Xd` badge in both result card renderers using inline color styling.

**Tech Stack:** Vanilla JS, Chrome MV3 extension, `browser.storage.local` for persistence.

---

### Task 1: Add `sessionOases` to global state

**Files:**
- Modify: `extensions/OasisCalc/constants.js` (bottom of file, Global State section ~line 408)

**Step 1: Add the session Set**

In [constants.js](extensions/OasisCalc/constants.js), find the Global State block at the bottom:

```js
// Global State
let resultsMap = new Map();
let knownOases = new Set();
let scannedKeys = new Set();
let skippedOases = [];
```

Add `sessionOases` after `scannedKeys`:

```js
// Global State
let resultsMap = new Map();
let knownOases = new Set();
let scannedKeys = new Set();
let sessionOases = new Set(); // oasis keys confirmed this browser session
let skippedOases = [];
```

**Step 2: Verify no syntax errors**

Open the map page in Chrome with the extension loaded. Check the DevTools console for any JS errors. Expected: no errors.

**Step 3: Commit**

```bash
git add extensions/OasisCalc/constants.js
git commit -m "feat(oasiscalc): add sessionOases set to global state"
```

---

### Task 2: Stamp `scannedAt` and populate `sessionOases` in `analyzeTiles`

**Files:**
- Modify: `extensions/OasisCalc/analyzer.js` lines 60–89

**Step 1: Update the oasis processing block**

Find this block in `analyzeTiles()` (~line 60):

```js
    if (!knownOases.has(key)) {
      knownOases.add(key);
      dbUpdated = true;
    }

    if (
      (tile.uid && tile.uid > 0) ||
      text.includes("Player:") ||
      text.includes("Alliance:")
    )
      return;

    const unitsFound = [];
    let match;

    // Reusing centralized regex to prevent memory thrashing
    UNIT_REGEX.lastIndex = 0;
    while ((match = UNIT_REGEX.exec(text)) !== null) {
      const uId = parseInt(match[1]);
      const count = parseInt(match[2]);
      if (ANIMAL_STATS[uId]) {
        unitsFound.push({ id: uId, count: count });
      }
    }

    resultsMap.set(key, { x: normX, y: normY, animals: unitsFound });
```

Replace with:

```js
    if (!knownOases.has(key)) {
      knownOases.add(key);
      dbUpdated = true;
    }

    sessionOases.add(key);

    if (
      (tile.uid && tile.uid > 0) ||
      text.includes("Player:") ||
      text.includes("Alliance:")
    )
      return;

    const unitsFound = [];
    let match;

    // Reusing centralized regex to prevent memory thrashing
    UNIT_REGEX.lastIndex = 0;
    while ((match = UNIT_REGEX.exec(text)) !== null) {
      const uId = parseInt(match[1]);
      const count = parseInt(match[2]);
      if (ANIMAL_STATS[uId]) {
        unitsFound.push({ id: uId, count: count });
      }
    }

    resultsMap.set(key, { x: normX, y: normY, animals: unitsFound, scannedAt: Date.now() });
```

**Step 2: Verify**

Pan the map. Open DevTools console and run:
```js
// Should show a recent timestamp for any scanned oasis key
[...resultsMap.entries()].slice(0,3).map(([k,v]) => [k, v.scannedAt])
```
Expected: array of `[key, timestamp_number]` tuples.

Also verify `sessionOases` is populated:
```js
sessionOases.size
```
Expected: a number > 0 after panning.

**Step 3: Commit**

```bash
git add extensions/OasisCalc/analyzer.js
git commit -m "feat(oasiscalc): stamp scannedAt and track sessionOases in analyzeTiles"
```

---

### Task 3: Add `getAgeIndicator` helper function

**Files:**
- Modify: `extensions/OasisCalc/analyzer.js` — add after `analyzeTiles()` function (after line 90)

**Step 1: Insert the helper**

After the closing `}` of `analyzeTiles()` and before `function calculateMetrics(`, insert:

```js
function getAgeIndicator(key, scannedAt) {
  if (sessionOases.has(key)) return { label: "Now", color: "#4ade80" };
  if (!scannedAt) return { label: "?", color: "#f87171" };
  const mins = Math.round((Date.now() - scannedAt) / 60000);
  if (mins < 60) return { label: `${mins}m`, color: "#facc15" };
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return { label: `${hrs}h`, color: "#facc15" };
  const days = Math.round(hrs / 24);
  return { label: `${days}d`, color: "#f87171" };
}

```

**Step 2: Verify no syntax errors**

Check DevTools console after reloading the extension. Expected: no errors.

**Step 3: Commit**

```bash
git add extensions/OasisCalc/analyzer.js
git commit -m "feat(oasiscalc): add getAgeIndicator helper for scan age color coding"
```

---

### Task 4: Render age badge in `renderHeroTab`

**Files:**
- Modify: `extensions/OasisCalc/analyzer.js` — `renderHeroTab` function (~line 402–420)

**Step 1: Locate the meta row in renderHeroTab**

Find this section inside the `list.slice(0, 20).forEach((o, i) => {` loop (~line 402):

```js
    const scoreClass = getScoreClass(o.rawScore);
    const targetMapId = (-o.y + halfMap) * MAP_SIZE + (o.x + halfMap) + 1;
    const didParam = villageDid ? `&newdid=${villageDid}` : "";
    html += `
            <div class="_vpresult-row">
                <div class="_vprank">#${i + 1}</div>
                <div class="_vpresult-info">
                    <div class="_vpresult-main">
                        <i class="resources_small"></i>${escapeHTML(o.res.toLocaleString())}&#x20;res
                        <span class="_vpresult-rpm">⚡${escapeHTML(o.rpm.toFixed(0))}/m</span>
                    </div>
                    <div class="_vpresult-meta-hero">
                        <span>📏${escapeHTML(o.dist)}</span>
                        <span>⏳${escapeHTML(o.time)}m</span>
                        <span class="${hpClass}">💔-${escapeHTML(o.hp)}%</span>
                        <span>💔${escapeHTML(String(o.resPerHp))}/hp</span>
                        <span class="_vpresult-xp">⭐${escapeHTML(String(o.xp))}xp</span>
                        <span class="${scoreClass}">🏆${escapeHTML(String(o.rawScore.toFixed(0)))}</span>
                    </div>
                </div>
                <a href="/build.php?gid=16&tt=2&eventType=4&targetMapId=${targetMapId}${didParam}" class="_vpresult-link _vprally-go" target="_blank">Go</a>
            </div>`;
```

Replace with (adds `const oKey` and `const age` before html, injects badge as last span in meta row):

```js
    const scoreClass = getScoreClass(o.rawScore);
    const targetMapId = (-o.y + halfMap) * MAP_SIZE + (o.x + halfMap) + 1;
    const didParam = villageDid ? `&newdid=${villageDid}` : "";
    const oKey = `${o.x}|${o.y}`;
    const age = getAgeIndicator(oKey, o.scannedAt);
    html += `
            <div class="_vpresult-row">
                <div class="_vprank">#${i + 1}</div>
                <div class="_vpresult-info">
                    <div class="_vpresult-main">
                        <i class="resources_small"></i>${escapeHTML(o.res.toLocaleString())}&#x20;res
                        <span class="_vpresult-rpm">⚡${escapeHTML(o.rpm.toFixed(0))}/m</span>
                    </div>
                    <div class="_vpresult-meta-hero">
                        <span>📏${escapeHTML(o.dist)}</span>
                        <span>⏳${escapeHTML(o.time)}m</span>
                        <span class="${hpClass}">💔-${escapeHTML(o.hp)}%</span>
                        <span>💔${escapeHTML(String(o.resPerHp))}/hp</span>
                        <span class="_vpresult-xp">⭐${escapeHTML(String(o.xp))}xp</span>
                        <span class="${scoreClass}">🏆${escapeHTML(String(o.rawScore.toFixed(0)))}</span>
                        <span style="color:${age.color}">🕐${escapeHTML(age.label)}</span>
                    </div>
                </div>
                <a href="/build.php?gid=16&tt=2&eventType=4&targetMapId=${targetMapId}${didParam}" class="_vpresult-link _vprally-go" target="_blank">Go</a>
            </div>`;
```

**Step 2: Verify visually**

Reload extension, open map, scan some tiles. Result cards should show a colored `🕐 Now` badge for freshly scanned oases. Reload the page (new session) — previously scanned oases loaded from storage should show yellow or red depending on how old `scannedAt` is.

**Step 3: Commit**

```bash
git add extensions/OasisCalc/analyzer.js
git commit -m "feat(oasiscalc): show scan age badge in hero tab result cards"
```

---

### Task 5: Render age badge in `renderTroopTabPreview`

**Files:**
- Modify: `extensions/OasisCalc/analyzer.js` — `renderTroopTabPreview` function (~line 705–737)

**Step 1: Locate the meta row in renderTroopTabPreview**

Find this section inside the `topList.forEach((o, i) => {` loop (~line 705):

```js
    html += `
            <div class="_vpresult-row">
                <div class="_vprank">#${i + 1}</div>
                <div class="_vpresult-info">
                    <div class="_vpresult-main">
                        <span class="${netClass}"><i class="resources_small"></i> ${netSign}${escapeHTML(o.netRes.toLocaleString())}&#x20;net</span>
                        <span class="_vpresult-rpm">⚡${escapeHTML(o.rpm.toFixed(0))}/m</span>
                    </div>
                    <div class="_vpresult-meta-preview">
                        <span>📏${escapeHTML(o.dist)}</span>
                        <span>⏳${escapeHTML(o.time)}m</span>
                        <span style="color:#60a5fa;">🗡️${escapeHTML(String(o.minCount))} ${escapeHTML(previewUnit.name)}s</span>
                        ${o.troopLossCount > 0 ? `<span class="_vpresult-negative">💀${escapeHTML(String(o.troopLossCount))}</span>` : ""}
                        ${hero ? `<span class="_vpresult-xp">⭐${escapeHTML(String(o.oasisXP))}xp</span>` : ""}
                        ${o.heroHpLoss != null ? `<span class="${o.heroHpLoss > 50 ? "_vphp-high" : o.heroHpLoss > 25 ? "_vphp-mid" : "_vphp-low"}">💔-${escapeHTML(String(o.heroHpLoss))}%</span>` : ""}
                        <span class="${scoreClass}">🏆${escapeHTML(String(o.rawScore.toFixed(0)))}</span>
                    </div>
                </div>
                <a href="${rallyUrl}"
                   class="_vpresult-link _vprally-go"
                   target="_blank"
                   data-slot="${troopSlot}"
                   data-count="${o.minCount}">Go</a>
            </div>`;
```

Replace with (add `const tKey` and `const tAge` before the `html +=`, inject badge as last span in meta row):

```js
    const tKey = `${o.x}|${o.y}`;
    const tAge = getAgeIndicator(tKey, o.scannedAt);
    html += `
            <div class="_vpresult-row">
                <div class="_vprank">#${i + 1}</div>
                <div class="_vpresult-info">
                    <div class="_vpresult-main">
                        <span class="${netClass}"><i class="resources_small"></i> ${netSign}${escapeHTML(o.netRes.toLocaleString())}&#x20;net</span>
                        <span class="_vpresult-rpm">⚡${escapeHTML(o.rpm.toFixed(0))}/m</span>
                    </div>
                    <div class="_vpresult-meta-preview">
                        <span>📏${escapeHTML(o.dist)}</span>
                        <span>⏳${escapeHTML(o.time)}m</span>
                        <span style="color:#60a5fa;">🗡️${escapeHTML(String(o.minCount))} ${escapeHTML(previewUnit.name)}s</span>
                        ${o.troopLossCount > 0 ? `<span class="_vpresult-negative">💀${escapeHTML(String(o.troopLossCount))}</span>` : ""}
                        ${hero ? `<span class="_vpresult-xp">⭐${escapeHTML(String(o.oasisXP))}xp</span>` : ""}
                        ${o.heroHpLoss != null ? `<span class="${o.heroHpLoss > 50 ? "_vphp-high" : o.heroHpLoss > 25 ? "_vphp-mid" : "_vphp-low"}">💔-${escapeHTML(String(o.heroHpLoss))}%</span>` : ""}
                        <span class="${scoreClass}">🏆${escapeHTML(String(o.rawScore.toFixed(0)))}</span>
                        <span style="color:${tAge.color}">🕐${escapeHTML(tAge.label)}</span>
                    </div>
                </div>
                <a href="${rallyUrl}"
                   class="_vpresult-link _vprally-go"
                   target="_blank"
                   data-slot="${troopSlot}"
                   data-count="${o.minCount}">Go</a>
            </div>`;
```

**Step 2: Verify visually**

Switch to the Troops tab in the OasisCalc panel. Result cards should show the same `🕐` age badge as the Hero tab.

**Step 3: Commit**

```bash
git add extensions/OasisCalc/analyzer.js
git commit -m "feat(oasiscalc): show scan age badge in troop tab result cards"
```

---

### Task 6: Run compliance check

**Step 1: Run travian-compliance-check skill**

Invoke: `travian-compliance-check` on the changed files (`constants.js`, `analyzer.js`).

Expected: no new violations introduced. The changes only add timestamp tracking and DOM string rendering — no new fetch calls, clicks, or game API interactions.

**Step 2: Commit if clean**

If the compliance check passes with no new findings, the feature is complete.
