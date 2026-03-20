# LootCalc v2.1 — Tippy Tooltip Injection + Overlay UI Overhaul

## Overview

Two independent improvements to the LootCalc extension:
1. Inject unit count needed into the Tippy oasis tooltip on the map
2. Restyle the in-page overlay calculator to match the Obsidian Glass dark theme used by other extensions

---

## Feature 1: Tippy Tooltip Unit Injection

### Goal
When the user hovers an oasis on the Travian map, the existing Tippy tooltip shows oasis info including a carry line like `3200/0` (resources present / taken last raid). Append a unit count line showing how many of the user's default unit are needed to carry all resources present.

### Data Source
The carry line is rendered as:
```html
<img class="carry half" src="/img/x.gif" alt="Bounty"> 3200/0
```
The **first number** is resources present in the oasis. Parse this from the text node following the `.carry` img element.

### Logic
- Extract first number from the carry text node (split on `/`, take index 0, strip non-digits)
- If `autoUnitCap > 0` and resources > 0: `count = Math.ceil(resources / autoUnitCap)`
- Append `<div class="tlw-tip-line">{count} {autoUnitName} needed</div>` to `.tippy-content`
- Skip if: no carry line, auto unit not configured, already injected (guard with `data-tlw-tip` flag on the tippy root)

### Observer Strategy
- `MutationObserver` on `document.body` watching for `[data-tippy-root]` additions and attribute mutations (`style`, `data-state`)
- Check `visibility: visible` on the root style before processing
- Runs on all Travian pages (map tooltips appear on any page that loads the map widget)

### Styling
`.tlw-tip-line` in `styles.css` — inherits Tippy's font, small padding-top separator, no background change so it blends naturally into the existing tooltip theme.

---

## Feature 2: Overlay UI — Obsidian Glass Restyle

### Goal
Replace the current light (white/green) overlay theme with the dark Obsidian Glass theme consistent with NextSettlementCalc and travAlarm.

### Design Tokens

| Token | Value | Usage |
|---|---|---|
| `--tlw-bg-base` | `rgb(29,29,32)` | Overlay background |
| `--tlw-bg-surface` | `#18181b` | Units list, table rows |
| `--tlw-bg-raised` | `#1f1f23` | Inputs, selects |
| `--tlw-border` | `rgba(255,255,255,0.06)` | All borders |
| `--tlw-border-vis` | `rgba(255,255,255,0.12)` | Focus/hover borders |
| `--tlw-text-primary` | `#f0f0f2` | Main text |
| `--tlw-text-secondary` | `#8b8b95` | Labels, secondary |
| `--tlw-text-tertiary` | `#5a5a65` | Placeholders, hints |
| `--tlw-accent` | `#f5a623` | Header, buttons, highlights |
| `--tlw-accent-dim` | `rgba(245,166,35,0.12)` | Header background tint |
| `--tlw-emerald` | `#34d399` | Result counts (positive) |
| `--tlw-red` | `#f87171` | Mixed row counts |

### Structural Changes
- All remaining inline styles in `content.js` moved to `styles.css` CSS classes
- Header: amber accent bar (matches other extensions' amber brand color)
- Body: dark background, dark inputs/selects with subtle borders
- Units list: dark surface with hover highlight
- Result table: dark rows, emerald for unit counts, red for mixed
- Settings view: consistent dark treatment, same input/select styling
- Overlay width stays 320px
- Box shadow updated: `0 10px 40px rgba(0,0,0,0.7)`

### Inline Style Removals (content.js)
These inline styles get replaced with CSS classes:
- `badge.style.*` in `injectBadge()` → `.tlw-auto-badge` class (already in CSS, just remove JS overrides)
- `debugRow.style.cssText` → `.tlw-debug-row` class (already in CSS)
- `settingsView.innerHTML` font-weight/margin → `.tlw-settings-title` class
- `autoRow.style.justifyContent` → use existing `.tlw-group--start`
- `posRow` inner div inline styles → `.tlw-pos-inputs` class (already in CSS)
- Table inline `style="font-weight:bold;color:#71d000;"` → `.tlw-result-count` class (already in CSS)
- Mixed row inline styles → `.tlw-mixed-row`, `.tlw-mixed-count`, `.tlw-mixed-total` classes (already in CSS)

---

## Files Changed

| File | Change |
|---|---|
| `extensions/LootCalc/content.js` | Add Tippy observer + injection logic; remove inline styles |
| `extensions/LootCalc/styles.css` | Obsidian Glass theme via CSS vars; add `.tlw-tip-line` |

## Files Unchanged
- `background.js` — no changes needed
- `manifest.json` — no changes needed (already matches all Travian domains)

---

## Version
Bump `manifest.json` version from `2.0` → `2.1`
