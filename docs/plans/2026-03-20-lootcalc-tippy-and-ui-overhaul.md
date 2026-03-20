# LootCalc v2.1 — Tippy Injection + Overlay UI Overhaul Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Inject unit-count needed into Tippy oasis tooltips on the map, and restyle the in-page overlay to match the Obsidian Glass dark theme used by other extensions.

**Architecture:** All changes are in two files only — `content.js` (add Tippy MutationObserver, remove inline styles) and `styles.css` (CSS variable dark theme, new `.tlw-tip-line` rule). No new files, no changes to `background.js` or `manifest.json` except version bump.

**Tech Stack:** Vanilla JS (MutationObserver, DOM), CSS custom properties, Chrome MV3 content script.

---

## Task 1: Add `.tlw-tip-line` style + CSS variable scaffold to `styles.css`

**Files:**
- Modify: `extensions/LootCalc/styles.css`

**Context:** We add CSS variables at the top of the file and the `.tlw-tip-line` rule. The Obsidian Glass variables will be used in Task 3. The tip-line rule is needed before we write the JS in Task 2.

**Step 1: Add CSS variables and `.tlw-tip-line` rule**

At the very top of `extensions/LootCalc/styles.css`, insert:

```css
/* =========================================================================
   LootCalc — Obsidian Glass Theme Variables
   ========================================================================= */

#tlw-overlay {
	--tlw-bg-base: rgb(29, 29, 32);
	--tlw-bg-surface: #18181b;
	--tlw-bg-raised: #1f1f23;
	--tlw-border: rgba(255, 255, 255, 0.06);
	--tlw-border-vis: rgba(255, 255, 255, 0.12);
	--tlw-text-primary: #f0f0f2;
	--tlw-text-secondary: #8b8b95;
	--tlw-text-tertiary: #5a5a65;
	--tlw-accent: #f5a623;
	--tlw-accent-dim: rgba(245, 166, 35, 0.12);
	--tlw-emerald: #34d399;
	--tlw-red: #f87171;
}
```

Then at the bottom of `styles.css`, append:

```css
/* TIPPY INJECTION */
.tlw-tip-line {
	margin-top: 6px;
	padding-top: 6px;
	border-top: 1px solid rgba(255, 255, 255, 0.15);
	font-size: 12px;
	font-weight: 600;
	color: #f5a623;
}
```

**Step 2: Verify file looks correct**

Open `extensions/LootCalc/styles.css` and confirm the `:root`-style block is at the top scoped to `#tlw-overlay`, and `.tlw-tip-line` is at the bottom.

**Step 3: Commit**

```bash
git add extensions/LootCalc/styles.css
git commit -m "feat(lootcalc): add CSS vars scaffold and tlw-tip-line style"
```

---

## Task 2: Add Tippy oasis tooltip injection to `content.js`

**Files:**
- Modify: `extensions/LootCalc/content.js`

**Context:** Travian renders Tippy tooltips as `<div data-tippy-root>` elements injected into `document.body`. When an oasis tooltip becomes visible, it contains a `.carry` img whose following text node holds `"3200/0"` — resources present / taken last raid. We parse the first number and append a unit count line.

The observer must watch for:
1. New `[data-tippy-root]` nodes added to the DOM
2. Style attribute changes on existing `[data-tippy-root]` nodes (visibility toggle)

**Step 1: Add the `injectTippyUnitCount` function**

After the `// 6. HELPER FUNCTIONS` section (around line 282) and before `// 7. UI OVERLAY`, insert this new section:

```js
// ==========================================
// 6b. TIPPY OASIS TOOLTIP INJECTION
// ==========================================
function injectTippyUnitCount(tippyRoot) {
	if (autoUnitCap <= 0 || !autoUnitName) return;
	if (tippyRoot.dataset.tlwTip) return;

	// Only process visible tooltips
	if (tippyRoot.style.visibility !== "visible") return;

	const content = tippyRoot.querySelector(".tippy-content");
	if (!content) return;

	// Find the carry img and extract the text node after it
	const carryImg = content.querySelector("img.carry");
	if (!carryImg) return;

	// The text node immediately after the img contains e.g. " ‭‭3200‬/‭0‬‬"
	let rawText = "";
	let node = carryImg.nextSibling;
	while (node) {
		if (node.nodeType === Node.TEXT_NODE) {
			rawText += node.textContent;
			break;
		}
		node = node.nextSibling;
	}

	// Strip Unicode directional marks and whitespace, then split on /
	const cleaned = rawText.replace(/[\u202a\u202b\u202c\u200e\u200f\u202d\u202e]/g, "").trim();
	const firstPart = cleaned.split("/")[0].replace(/[^\d]/g, "");
	const resources = parseInt(firstPart, 10);
	if (!resources || resources <= 0) return;

	const count = Math.ceil(resources / autoUnitCap);
	const line = document.createElement("div");
	line.className = "tlw-tip-line";
	line.textContent = `${count} ${autoUnitName} needed`;
	content.appendChild(line);

	tippyRoot.dataset.tlwTip = "true";
	log("Tippy injection:", count, autoUnitName, "for", resources, "res");
}

function initTippyObserver() {
	const observer = new MutationObserver((mutations) => {
		for (const mutation of mutations) {
			// New tippy roots added
			for (const node of mutation.addedNodes) {
				if (node.nodeType === Node.ELEMENT_NODE && node.hasAttribute("data-tippy-root")) {
					injectTippyUnitCount(node);
				}
			}
			// Existing tippy roots becoming visible (style attribute change)
			if (
				mutation.type === "attributes" &&
				mutation.target.hasAttribute("data-tippy-root")
			) {
				// Reset the guard so re-shown tooltips get re-evaluated
				delete mutation.target.dataset.tlwTip;
				injectTippyUnitCount(mutation.target);
			}
		}
	});

	observer.observe(document.body, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ["style"],
	});
}
```

**Step 2: Call `initTippyObserver()` from `init()`**

In the `init()` function, after `scanReportPage();` (line ~114), add:

```js
		initTippyObserver();
```

So the end of the `.then()` callback reads:
```js
		log("Initialized on", serverID);
		scanReportPage();
		initTippyObserver();
```

**Step 3: Manual smoke test**

Load the extension on a Travian map page. Hover an oasis that has a bounty line (previously raided). Confirm the tooltip shows e.g. `"54 Clubswingers needed"` in amber below the bounty line. Confirm oases with no carry line show nothing extra.

**Step 4: Commit**

```bash
git add extensions/LootCalc/content.js
git commit -m "feat(lootcalc): inject unit count into Tippy oasis tooltips"
```

---

## Task 3: Restyle `styles.css` to Obsidian Glass dark theme

**Files:**
- Modify: `extensions/LootCalc/styles.css`

**Context:** Replace every light-theme color value in the existing rules with the CSS variables added in Task 1. The structure of the rules stays the same — only color/background/border values change.

**Step 1: Replace `#tlw-overlay` rule**

Old:
```css
#tlw-overlay {
	position: fixed;
	top: 50%;
	left: 50%;
	transform: translate(-50%, -50%);
	width: 320px;
	background: #fff;
	border: 2px solid silver;
	border-radius: 8px;
	box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
	z-index: 999999;
	font-family: Arial, sans-serif;
	color: #333;
	font-size: 13px;
}
```

New (keep the CSS variable block that was added in Task 1 at the top, then the rule becomes):
```css
#tlw-overlay {
	--tlw-bg-base: rgb(29, 29, 32);
	--tlw-bg-surface: #18181b;
	--tlw-bg-raised: #1f1f23;
	--tlw-border: rgba(255, 255, 255, 0.06);
	--tlw-border-vis: rgba(255, 255, 255, 0.12);
	--tlw-text-primary: #f0f0f2;
	--tlw-text-secondary: #8b8b95;
	--tlw-text-tertiary: #5a5a65;
	--tlw-accent: #f5a623;
	--tlw-accent-dim: rgba(245, 166, 35, 0.12);
	--tlw-emerald: #34d399;
	--tlw-red: #f87171;

	position: fixed;
	top: 50%;
	left: 50%;
	transform: translate(-50%, -50%);
	width: 320px;
	background: var(--tlw-bg-base);
	border: 1px solid var(--tlw-border-vis);
	border-radius: 10px;
	box-shadow: 0 10px 40px rgba(0, 0, 0, 0.7);
	z-index: 999999;
	font-family: Arial, sans-serif;
	color: var(--tlw-text-primary);
	font-size: 13px;
}
```

**Step 2: Replace `.tlw-header` rule**

Old:
```css
.tlw-header {
	background: #71d000;
	color: white;
	padding: 10px 15px;
	font-weight: bold;
	border-radius: 6px 6px 0 0;
	display: flex;
	justify-content: space-between;
	align-items: center;
	cursor: move;
}
```

New:
```css
.tlw-header {
	background: var(--tlw-accent-dim);
	border-bottom: 1px solid var(--tlw-border-vis);
	color: var(--tlw-accent);
	padding: 10px 15px;
	font-weight: bold;
	border-radius: 9px 9px 0 0;
	display: flex;
	justify-content: space-between;
	align-items: center;
	cursor: move;
}
```

**Step 3: Replace `.tlw-btn-icon` and `.tlw-close` rules**

Old:
```css
.tlw-btn-icon {
	cursor: pointer;
	font-size: 16px;
	margin-right: 5px;
	opacity: 0.8;
}
.tlw-btn-icon:hover {
	opacity: 1;
}

.tlw-close {
	cursor: pointer;
	font-size: 18px;
	font-weight: bold;
}
.tlw-close:hover {
	color: #eee;
}
```

New:
```css
.tlw-btn-icon {
	cursor: pointer;
	font-size: 16px;
	margin-right: 5px;
	opacity: 0.7;
	color: var(--tlw-accent);
}
.tlw-btn-icon:hover {
	opacity: 1;
}

.tlw-close {
	cursor: pointer;
	font-size: 18px;
	font-weight: bold;
	color: var(--tlw-text-secondary);
}
.tlw-close:hover {
	color: var(--tlw-text-primary);
}
```

**Step 4: Replace `.tlw-body` rule**

Old:
```css
.tlw-body {
	padding: 15px;
}
```

New:
```css
.tlw-body {
	padding: 15px;
	background: var(--tlw-bg-base);
	border-radius: 0 0 9px 9px;
}
```

**Step 5: Replace `.tlw-group` input/select rules**

Old:
```css
.tlw-group input[type="number"],
.tlw-group select {
	height: auto;
	padding: 5px;
	border: 1px solid #ccc;
	border-radius: 4px;
	width: 60%;
}
```

New:
```css
.tlw-group input[type="number"],
.tlw-group select {
	height: auto;
	padding: 5px;
	border: 1px solid var(--tlw-border-vis);
	border-radius: 4px;
	width: 60%;
	background: var(--tlw-bg-raised);
	color: var(--tlw-text-primary);
}
.tlw-group input[type="number"]:focus,
.tlw-group select:focus {
	outline: none;
	border-color: var(--tlw-accent);
}
```

Also update the label color. After the `.tlw-group` block add:
```css
.tlw-group label {
	color: var(--tlw-text-secondary);
}
```

**Step 6: Replace `.tlw-units` rule**

Old:
```css
.tlw-units {
	max-height: 150px;
	overflow-y: auto;
	margin: 10px 0;
	border: 1px solid #eee;
	padding: 5px;
}
```

New:
```css
.tlw-units {
	max-height: 150px;
	overflow-y: auto;
	margin: 10px 0;
	border: 1px solid var(--tlw-border);
	padding: 5px;
	background: var(--tlw-bg-surface);
	border-radius: 4px;
}
```

**Step 7: Replace `.tlw-unit-row` rule**

Old:
```css
.tlw-unit-row {
	display: block;
	margin-bottom: 4px;
	cursor: pointer;
}
```

New:
```css
.tlw-unit-row {
	display: block;
	margin-bottom: 4px;
	cursor: pointer;
	color: var(--tlw-text-primary);
	padding: 2px 4px;
	border-radius: 3px;
}
.tlw-unit-row:hover {
	background: rgba(255, 255, 255, 0.04);
}
```

**Step 8: Replace `.tlw-table` rules**

Old:
```css
.tlw-table {
	width: 100%;
	border-collapse: collapse;
	margin-top: 5px;
}
.tlw-table th {
	text-align: left;
	border-bottom: 2px solid #eee;
	padding: 5px;
	font-size: 11px;
	color: #888;
}
.tlw-table td {
	border-bottom: 1px solid #eee;
	padding: 6px 5px;
}

.tlw-table .tlw-result-count {
	font-weight: bold;
	color: #71d000;
}

.tlw-table .tlw-mixed-row {
	background: #f0f0f0;
	border-top: 2px solid #ccc;
}

.tlw-table .tlw-mixed-count {
	font-weight: bold;
	color: #d00;
}

.tlw-table .tlw-mixed-total {
	font-size: 0.8em;
}
```

New:
```css
.tlw-table {
	width: 100%;
	border-collapse: collapse;
	margin-top: 5px;
}
.tlw-table th {
	text-align: left;
	border-bottom: 1px solid var(--tlw-border-vis);
	padding: 5px;
	font-size: 11px;
	color: var(--tlw-text-tertiary);
	text-transform: uppercase;
	letter-spacing: 0.05em;
}
.tlw-table td {
	border-bottom: 1px solid var(--tlw-border);
	padding: 6px 5px;
	color: var(--tlw-text-primary);
}

.tlw-table .tlw-result-count {
	font-weight: bold;
	color: var(--tlw-emerald);
}

.tlw-table .tlw-mixed-row {
	background: rgba(248, 113, 113, 0.06);
	border-top: 1px solid var(--tlw-border-vis);
}

.tlw-table .tlw-mixed-count {
	font-weight: bold;
	color: var(--tlw-red);
}

.tlw-table .tlw-mixed-total {
	font-size: 0.8em;
	color: var(--tlw-text-secondary);
}
```

**Step 9: Replace `.tlw-btn-save` rule**

Old:
```css
.tlw-btn-save {
	width: 100%;
	padding: 8px;
	background: #71d000;
	color: white;
	border: none;
	border-radius: 4px;
	font-weight: bold;
	cursor: pointer;
}
.tlw-btn-save:hover {
	background: #62b300;
}
```

New:
```css
.tlw-btn-save {
	width: 100%;
	padding: 8px;
	background: var(--tlw-accent);
	color: rgb(29, 29, 32);
	border: none;
	border-radius: 4px;
	font-weight: bold;
	cursor: pointer;
	transition: opacity 0.15s ease;
}
.tlw-btn-save:hover {
	opacity: 0.85;
}
```

**Step 10: Replace `.tlw-settings-title` rule and add settings view label color**

Old:
```css
.tlw-settings-title {
	font-weight: bold;
	margin-bottom: 10px;
}
```

New:
```css
.tlw-settings-title {
	font-weight: bold;
	margin-bottom: 10px;
	color: var(--tlw-text-primary);
	font-size: 12px;
	text-transform: uppercase;
	letter-spacing: 0.05em;
	color: var(--tlw-text-secondary);
}
```

**Step 11: Replace `.tlw-debug-row` rule**

Old:
```css
.tlw-debug-row {
	margin-top: 10px;
	padding: 5px;
	background: #f9f9f9;
	border: 1px dashed #ccc;
	font-size: 10px;
	color: #555;
	font-family: monospace;
	word-break: break-all;
}
```

New:
```css
.tlw-debug-row {
	margin-top: 10px;
	padding: 5px;
	background: var(--tlw-bg-surface);
	border: 1px dashed var(--tlw-border-vis);
	font-size: 10px;
	color: var(--tlw-text-secondary);
	font-family: monospace;
	word-break: break-all;
	border-radius: 4px;
}
```

**Step 12: Update `.tlw-oasis-sum` and `.tlw-report-badge` rules**

Old `.tlw-oasis-sum`:
```css
.tlw-oasis-sum {
	...
	color: #333;
	...
}
```

The `.tlw-oasis-sum` and `.tlw-report-badge` are injected into the game page (light theme), so they should keep dark text. No change needed for these — skip.

**Step 13: Replace `.tlw-empty` rule**

Old:
```css
.tlw-empty {
	color: #888;
	font-style: italic;
	text-align: center;
	padding: 10px;
}
```

New:
```css
.tlw-empty {
	color: var(--tlw-text-tertiary);
	font-style: italic;
	text-align: center;
	padding: 10px;
}
```

**Step 14: Add `hr` styling inside overlay**

Append:
```css
#tlw-overlay hr {
	border: none;
	border-top: 1px solid var(--tlw-border);
	margin: 10px 0;
}
```

**Step 15: Add checkbox color fix for dark background**

Append:
```css
#tlw-overlay input[type="checkbox"] {
	accent-color: var(--tlw-accent);
}
```

**Step 16: Commit**

```bash
git add extensions/LootCalc/styles.css
git commit -m "feat(lootcalc): restyle overlay to Obsidian Glass dark theme"
```

---

## Task 4: Remove inline styles from `content.js`

**Files:**
- Modify: `extensions/LootCalc/content.js`

**Context:** Several inline styles in `content.js` set colors and layout that must now come from CSS. The CSS classes already exist (added/updated in Task 3). We just remove the JS overrides.

**Step 1: Clean up `injectBadge()` inline styles**

In `injectBadge()` (around line 241), replace the entire block of `badge.style.*` assignments:

Old:
```js
	badge.style.color = "#333333";
	badge.style.fontSize = "13px";
	badge.style.fontFamily = "Arial, Helvetica, sans-serif";
	badge.style.fontWeight = "normal";
	badge.style.cursor = "default";
	badge.style.whiteSpace = "nowrap";
	badge.style.display = "inline-flex";
	badge.style.alignItems = "center";
```

New (keep only the transform, which is dynamic):
```js
	// Styling handled by .tlw-auto-badge in styles.css
```

The `badge.style.transform` line stays since it's set dynamically from offsetX/offsetY.

**Step 2: Clean up `debugRow` inline styles in `createOverlay()`**

Old:
```js
	debugRow.style.cssText =
		"margin-top:10px; padding:5px; background:#f9f9f9; border:1px dashed #ccc; font-size:10px; color:#555; font-family:monospace; word-break:break-all;";
```

New:
```js
	// Styling handled by .tlw-debug-row in styles.css
```

Also add the class to `debugRow`:
```js
	debugRow.id = "tlw-debug-row";
	debugRow.className = "tlw-debug-row";
```

**Step 3: Clean up `settingsView` title inline style**

Old (inside `settingsView.innerHTML`):
```js
	settingsView.innerHTML = `<div style="font-weight:bold; margin-bottom:10px;">Settings (${serverID})</div>`;
```

New:
```js
	settingsView.innerHTML = `<div class="tlw-settings-title">Settings (${serverID})</div>`;
```

**Step 4: Clean up `autoRow` inline style**

Old:
```js
	autoRow.style.justifyContent = "flex-start";
```

New — remove that line and instead set the class:
```js
	autoRow.className = "tlw-group tlw-group--start";
```

**Step 5: Clean up `debugOptionRow` inline style**

Same pattern as autoRow:

Old:
```js
	debugOptionRow.style.justifyContent = "flex-start";
```

New — remove that line:
```js
	debugOptionRow.className = "tlw-group tlw-group--start";
```

**Step 6: Clean up `posRow` inner div inline style**

Old (inside `posRow.innerHTML`):
```js
	posRow.innerHTML = `
        <label>Pos Offset (X/Y):</label>
        <div style="display:flex; gap:5px; width:60%;">
            <input type="number" id="tlw-off-x" value="${offsetX}" placeholder="X" style="width:50%">
            <input type="number" id="tlw-off-y" value="${offsetY}" placeholder="Y" style="width:50%">
        </div>
    `;
```

New:
```js
	posRow.innerHTML = `
        <label>Pos Offset (X/Y):</label>
        <div class="tlw-pos-inputs">
            <input type="number" id="tlw-off-x" value="${offsetX}" placeholder="X">
            <input type="number" id="tlw-off-y" value="${offsetY}" placeholder="Y">
        </div>
    `;
```

**Step 7: Clean up `calculate()` table inline styles**

In the `calculate()` function, the table rows use inline styles. Replace:

Old:
```js
		table.innerHTML += `<tr><td>${c.value}</td><td style="font-weight:bold;color:#71d000;">${need}</td></tr>`;
```

New:
```js
		table.innerHTML += `<tr><td>${c.value}</td><td class="tlw-result-count">${need}</td></tr>`;
```

Old mixed row:
```js
		table.innerHTML += `<tr style="background:#f0f0f0;border-top:2px solid #ccc">
                <td><strong>Mixed (1:1)</strong></td>
                <td style="font-weight:bold;color:#d00;">${mixedEach} ea <span style="font-size:0.8em">(${totalMixed})</span></td>
            </tr>`;
```

New:
```js
		table.innerHTML += `<tr class="tlw-mixed-row">
                <td><strong>Mixed (1:1)</strong></td>
                <td class="tlw-mixed-count">${mixedEach} ea <span class="tlw-mixed-total">(${totalMixed})</span></td>
            </tr>`;
```

**Step 8: Clean up `renderUnits()` heading inline style**

Old:
```js
		unitContainer.innerHTML =
			'<div style="font-weight:bold; margin-bottom:5px;">Select Units:</div>';
```

New:
```js
		unitContainer.innerHTML =
			'<div class="tlw-units-heading">Select Units:</div>';
```

Add to `styles.css` (append):
```css
.tlw-units-heading {
	font-weight: 600;
	margin-bottom: 5px;
	font-size: 11px;
	text-transform: uppercase;
	letter-spacing: 0.05em;
	color: var(--tlw-text-tertiary);
}
```

**Step 9: Commit**

```bash
git add extensions/LootCalc/content.js extensions/LootCalc/styles.css
git commit -m "refactor(lootcalc): move inline styles to CSS classes"
```

---

## Task 5: Bump manifest version

**Files:**
- Modify: `extensions/LootCalc/manifest.json`

**Step 1: Update version field**

Change `"version": "2.0"` to `"version": "2.1"`.

**Step 2: Commit**

```bash
git add extensions/LootCalc/manifest.json
git commit -m "chore(lootcalc): bump version to 2.1"
```

---

## Task 6: Run `/misc:code-cleanup`

After all implementation tasks are done, run the code-cleanup skill to review the changed files for quality and consistency.

```
/misc:code-cleanup
```

---

## Verification Checklist

- [ ] Hover an oasis on the map that has a bounty line → amber "N UnitName needed" appended to tooltip
- [ ] Hover an oasis with no carry line → no injection, no errors
- [ ] Overlay (toolbar click or right-click) renders dark background, amber header, dark inputs
- [ ] Unit checkboxes show emerald count, mixed row shows red count
- [ ] Settings view is fully dark-themed
- [ ] Debug row is dark-themed when enabled
- [ ] No inline `style=` attributes remaining in `content.js` except `badge.style.transform`
- [ ] No console errors on map pages or report pages
