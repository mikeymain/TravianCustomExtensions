---
name: dev-preview
description: >
  Use when modifying, debugging, or testing any extension's UI or behavior. Generates a standalone
  dev.html by capturing real data from a live Travian page via Playwright, pre-populated with
  realistic data so every UI state is visible. Covers: UI iteration, bug reproduction, edge-case
  testing, before/after comparison, and offline development.
---

# Dev Preview

Generate a standalone `dev.html` for any extension — pre-populated with real data from a live
Travian server so every UI element, list, result, and state is visible and testable without
reloading the extension or logging into the game.

## When to Use

- **UI iteration** — changing look, layout, styling, or building new components
- **Bug reproduction** — recreating a reported bug with specific data/state
- **Edge-case testing** — empty lists, huge numbers, corrupted storage, error states
- **Before/after comparison** — capture before a change, compare after
- **Offline development** — work without needing the live server

## CRITICAL RULE: Always Populate With Realistic Data

Every `dev.html` MUST show the extension in a fully populated, realistic state. Never leave lists
empty, results sections showing "No data", or inputs at defaults. The whole point is to see exactly
how things look with real data.

**What to populate:**
- Result lists with 10-20 entries showing varied data (high/low values, edge cases)
- Input fields with realistic non-default values
- Dropdowns with real options selected
- Storage data with realistic saved state
- Badges, counters, and status indicators in active states
- All tabs/sections populated (not just the default tab)

**How to populate:**
1. Capture real data from the live server via Playwright (primary method)
2. Inject additional fake data in the dev override script to fill any gaps
3. Set input values, check checkboxes, select dropdown options programmatically
4. Call the extension's own render functions after injecting data

## Workflow

### Phase 1: Capture Real Data via Playwright

Write and run a Playwright script using the `travian-playwright-debug` skill template.

The script must:

1. Load the target extension into a real browser
2. Log into the live Travian server
3. Navigate to the extension's target page (use Extension Lookup Table from `travian-playwright-debug`)
4. Wait for the extension to inject its UI
5. Take a reference screenshot
6. Extract via `page.evaluate()`:
   - Extension's injected DOM subtree (outerHTML of root element)
   - Surrounding Travian page structure (parent containers the extension queries)
   - Body/content CSS classes
   - Visible data values
   - Any inline `<script>` data the extension parses (tribe detection, game config, etc.)
7. Extract `chrome.storage` / `localStorage` data if the extension uses it
8. Save extracted data to JSON and print it

### Phase 2: Generate `dev.html`

Build `dev.html` in the extension's folder with this structure (order matters):

1. **Chrome API shim** — must load first, before any extension scripts:

```html
<script>
window.chrome = {
  storage: {
    local: {
      _data: { /* PRE-POPULATED with real or realistic storage data */ },
      get(keys, cb) {
        const result = {};
        const ks = keys === null ? Object.keys(this._data)
          : (Array.isArray(keys) ? keys : (typeof keys === 'string' ? [keys] : Object.keys(keys)));
        ks.forEach(k => { if (k in this._data) result[k] = this._data[k]; });
        if (cb) cb(result);
        return Promise.resolve(result);
      },
      set(items, cb) { Object.assign(this._data, items); if (cb) cb(); return Promise.resolve(); },
      remove(keys, cb) { (Array.isArray(keys) ? keys : [keys]).forEach(k => delete this._data[k]); if (cb) cb(); return Promise.resolve(); }
    },
    onChanged: { addListener() {} }
  },
  runtime: {
    sendMessage(msg, cb) { if (cb) cb({}); return Promise.resolve({}); },
    onMessage: { addListener() {}, removeListener() {} },
    getURL(path) { return path; },
    id: 'dev-preview-shim'
  },
  tabs: {
    query(opts, cb) { if (cb) cb([{ id: 1, url: location.href }]); return Promise.resolve([{ id: 1 }]); },
    sendMessage(id, msg, cb) { if (cb) cb({}); }
  }
};
window.browser = window.chrome;
</script>
```

2. **Mock Travian inline data** — fake `<script>` blocks that the extension text-searches for
   (e.g., tribe detection parses `"village": { "tribeId": N }` from inline scripts)

3. **Mock Travian page structure** — only the containers the extension queries
   (sidebar village list, navigation, content div, etc.)

4. **Extension's real CSS** via `<link rel="stylesheet" href="...">`

5. **Extension's real JS** via `<script src="..."></script>` (in manifest order)

6. **Dev override script** — at the bottom, after all extension scripts:
   - Trigger initialization if the extension checks pathname (e.g., `karte.php`)
   - Inject fake data into the extension's data structures (Maps, arrays, etc.)
   - Set input values, check checkboxes, select dropdowns with realistic values
   - Call the extension's render functions to display the injected data
   - Update counters, badges, and status indicators

### Phase 3: Use the dev.html

**For UI iteration:**
1. Edit the extension's actual CSS/JS files (NOT dev.html)
2. Refresh `dev.html` in browser to see changes instantly
3. Repeat until satisfied

**For bug reproduction:**
1. Modify the dev override script to reproduce the exact state that causes the bug
2. Observe the bug in dev.html
3. Fix the extension code, refresh to verify

**For edge-case testing:**
1. Modify injected data to test edge cases:
   - Empty arrays/maps — "no results" states
   - Massive numbers — overflow/layout issues
   - Missing/null values — error handling
   - Special characters — XSS/encoding issues
2. Refresh to see each case

**For before/after comparison:**
1. Take a Playwright screenshot of dev.html before changes
2. Make changes to extension CSS/JS
3. Take another screenshot, compare

### Phase 4: Final Validation

1. Reload the real extension on a live Travian page via Playwright
2. Take a screenshot to confirm it matches the dev preview
3. Delete dev.html (it's gitignored)

## Adapting Per Extension Type

| Type | Example | Approach |
|------|---------|----------|
| Content script overlay | OasisCalc, TodoList | Mock page structure + load real JS + inject data |
| Popup HTML | NextSettlementCalc, FarmListReq | Load popup CSS/JS with shim, or iframe popup.html |
| CSS-only injection | Night Mode | Include Travian page HTML + style injection script |
| Background + content | TravAlarm, Automerchant | Mock message passing between shim and content script |

## Common Mistakes

| Mistake | Fix |
|---------|-----|
| Extension JS crashes on `chrome.storage` | Ensure shim `<script>` is before extension `<script>` |
| "Tribe not detected" / data parsing fails | Add mock `<script>` with inline data the extension text-searches |
| Results list empty | Inject data into the extension's data structures AND call its render function |
| Only default tab populated | Set values for ALL tabs, trigger renders for each |
| Inputs at defaults | Programmatically set values after UI creation |
| Content script checks pathname | Add init trigger in dev override script |
| Dev.html shipped in commit | `**/dev.html` is in `.gitignore` |
