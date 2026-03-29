---
name: ui-dev-preview
description: >
  Use when modifying, building, or iterating on any extension's UI — popups, content script overlays,
  or injected panels. Generates a standalone dev.html preview by capturing real data from a live
  Travian page via Playwright, enabling fast CSS/JS iteration without extension reloading.
---

# UI Dev Preview

Generate a standalone `dev.html` for fast UI iteration by capturing real page structure and data
from a live Travian server via Playwright, then building a self-contained preview file.

## When to Use

- User wants to change an extension's look, layout, or styling
- Building new UI components for an extension
- Iterating on CSS/JS and needing fast feedback loops
- User says "change the UI", "fix the styling", "make it look like...", "redesign"

## Workflow

### Phase 1: Capture Real Data via Playwright

Write and run a Playwright script using the `travian-playwright-debug` skill template.

The script must:

1. Load the target extension into a real browser
2. Log into the live Travian server
3. Navigate to the extension's target page (use Extension Lookup Table from `travian-playwright-debug`)
4. Wait for the extension to inject its UI
5. Take a reference screenshot
6. Extract data via `page.evaluate()`:

```python
# Extract everything needed to build dev.html
extracted = page.evaluate("""() => {
    // 1. Extension's injected DOM
    const root = document.querySelector('ROOT_SELECTOR');
    const extHTML = root ? root.outerHTML : '';

    // 2. Surrounding Travian page structure (parents/siblings the extension needs)
    const container = document.querySelector('PARENT_CONTAINER');
    const pageHTML = container ? container.outerHTML : document.body.innerHTML.substring(0, 5000);

    // 3. Travian page CSS classes on key elements
    const bodyClasses = document.body.className;
    const contentClasses = document.getElementById('content')?.className || '';

    // 4. Visible data values (customize per extension)
    const visibleText = root ? root.innerText : '';

    return { extHTML, pageHTML, bodyClasses, contentClasses, visibleText };
}""")
```

7. If the extension uses `chrome.storage`, extract stored data:

```python
# Via popup page or service worker
sp = context.new_page()
sp.goto(f"chrome-extension://{ext_id}/popup.html", wait_until="domcontentloaded")
sp.wait_for_timeout(2000)
stored = sp.evaluate("async () => await chrome.storage.local.get(null)")
sp.close()
```

8. Save extracted data to JSON and print it

### Phase 2: Generate `dev.html`

Build `dev.html` in the extension's folder with:

1. **Chrome API shim** (at the top, before any extension scripts):

```html
<script>
// Chrome API shim for dev.html — pre-populated with real data
window.chrome = {
  storage: {
    local: {
      _data: PASTE_EXTRACTED_STORAGE_HERE,
      get(keys, cb) {
        const result = {};
        const ks = keys === null ? Object.keys(this._data)
          : (Array.isArray(keys) ? keys : (typeof keys === 'string' ? [keys] : Object.keys(keys)));
        ks.forEach(k => { if (k in this._data) result[k] = this._data[k]; });
        if (cb) cb(result);
        return Promise.resolve(result);
      },
      set(items, cb) {
        Object.assign(this._data, items);
        if (cb) cb();
        return Promise.resolve();
      },
      remove(keys, cb) {
        (Array.isArray(keys) ? keys : [keys]).forEach(k => delete this._data[k]);
        if (cb) cb();
        return Promise.resolve();
      }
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

2. **Travian page skeleton** — paste the extracted `pageHTML` (only relevant containers)
3. **Extension's real CSS** via `<link rel="stylesheet" href="styles.css">`
4. **Extension's real JS** via `<script src="content.js"></script>` (after the page skeleton)

**For popup-based extensions:** just create a wrapper that loads `popup.html` in an iframe with the
chrome shim injected, or build a standalone page that includes the popup's CSS/JS with the shim.

### Phase 3: Iterate

1. User describes desired UI changes
2. Edit the extension's actual CSS/JS files (NOT dev.html)
3. User refreshes `dev.html` in browser to see changes instantly
4. Repeat until satisfied

### Phase 4: Final Validation

1. Reload the real extension on a live Travian page (via Playwright or manual)
2. Take a screenshot to confirm it matches the dev preview
3. Delete `dev.html` (it's gitignored, but clean up anyway)

## Key Rules

- **Edit real files, not dev.html** — dev.html references the real CSS/JS via relative paths
- **Real data, not lorem ipsum** — the Playwright capture ensures realistic values
- **dev.html is throwaway** — regenerate it if the page structure changes significantly
- **Shim goes first** — the chrome API shim must load before any extension scripts
- **Adapt per extension type:**
  - Content script overlays: mock the Travian page structure + inject via real JS
  - Popups: wrap popup.html with shim
  - CSS-only (night mode): include Travian page HTML + the style injection script

## Common Mistakes

| Mistake | Fix |
|---------|-----|
| Extension JS crashes on `chrome.storage` | Ensure shim `<script>` is before extension `<script>` |
| Styles don't match live page | Extract `bodyClasses` and `contentClasses` from live page, apply to dev.html |
| Content script doesn't find its target elements | Verify the Travian page skeleton includes the selectors the script queries |
| Dev.html shipped in commit | `**/dev.html` should be in `.gitignore` |