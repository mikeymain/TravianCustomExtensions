# Travian Night Mode

A Chrome extension that overlays a polished dark theme on every Travian: Legends page, with a single popup toggle for on/off. **Not distributed** — personal tool, included here as a portfolio sample.

## What it does

Replaces Travian's bright cream/parchment chrome with a calibrated dark palette across every game view (resources, rally point, map, hero, alliance, marketplace, statistics, reports, the Auction House, and ~50 more). The dark theme is on by default; the popup toggle persists the preference per-browser and pushes it to every open Travian tab immediately.

This is the kind of mod that makes a long Travian session not melt the player's eyes at 2am.

## How it works

### One stylesheet, injected at `document_start`

The content script runs at `document_start` — before Travian's own CSS has parsed — so the dark theme is in place before the first paint. There's no white-flash on load.

The whole theme is a single CSS string, organized into sections by target area (layout, header, sidebar, dialogs, map, hero, alliance, market, …). It's authored as a JS template literal so the sections can be commented inline and the developer reads top-to-bottom without `@import` jumps. At injection time the sections are joined into one `<style>` element with a stable id.

### Variables, not magic numbers

A `:root { --nm-… }` block at the top defines every colour used by every rule. The rest of the stylesheet only references variables. Tweaking a colour is one edit, not 200 search-and-replace operations.

```css
:root {
  --nm-base:       #1e2028;   /* page background */
  --nm-card:       #262a33;   /* elevated cards */
  --nm-input:      #1a1d24;   /* form fields */
  --nm-white:      #dcdee6;   /* primary text */
  --nm-green-txt:  #c0d8a0;   /* Travian's signature green, dimmed for dark */
  /* …14 more */
}
```

### Cooperates with Travian's own theme system

Travian's own UI has a `data-theme` attribute on `<body>` that switches between built-in palettes. The extension does two complementary things:

1. **Set `data-theme="night"`** — so any Travian rule that already responds to a "night" value picks up the right base styles for free.
2. **Re-apply `data-theme="night"` via `MutationObserver`** — because Travian re-renders parts of the UI and resets the attribute, especially around map navigation and rally-point loads. Without the observer, the theme silently degrades after a few clicks.

```js
themeObserver = new MutationObserver(() => {
    const current = document.body?.getAttribute("data-theme");
    if (current !== "night") setGameTheme("night");
});
themeObserver.observe(document.documentElement, {
    childList: true, subtree: true,
    attributes: true, attributeFilter: ["data-theme"],
});
```

This is more reliable than blanket overrides — Travian's own CSS does most of the work; we only re-tint, override the colours the built-in night theme doesn't already cover, and patch the half-dozen views where Travian's own dark mode is incomplete or inconsistent.

### Toggle round-trip

`popup.js` reads/writes `chrome.storage.local.nightMode` and broadcasts via `chrome.tabs.sendMessage` to every open Travian tab so the change is instant on all of them — no refresh needed. New tabs read the preference themselves at init.

## Files

| File | Lines | Role |
| --- | --- | --- |
| `manifest.json` | ~50 | MV3. Content script at `document_start` across 12 Travian TLDs. Only `storage` permission. |
| `content.js` | ~2275 | Theme CSS string (~95% of file) + lifecycle: init from storage, inject `<style>`, observe `data-theme`, handle popup messages. |
| `popup.html` | ~85 | A single dark-styled toggle switch. |
| `popup.js` | ~40 | Load → reflect, change → persist & broadcast. |
| `icon.png` | — | Extension icon. |

## Manifest hygiene

- MV3.
- `storage` is the only permission.
- No `scripting`, no `activeTab`. Content scripts declare their matches explicitly, and `chrome.tabs.query`/`sendMessage` work against the host_permissions list.
- 12 Travian TLDs covered (`.com`, `.de`, `.us`, `.fr`, `.it`, `.cz`, `.pl`, `.ru`, `.tr`, `.ae`, `.net`, `.co.uk`).

## Known issue

The icon PNG is 3 MB — way larger than it should be for a 48×48 / 96×96 sprite. A real release would compress it to <50 KB. Not blocking for review.

## What this demonstrates

A theme/visual-only mod that does the boring details right:

- **No flash of unstyled content** — content script runs at `document_start`.
- **Cooperates with the existing system** rather than fighting it — uses Travian's own `data-theme` attribute and only overrides what the built-in night theme misses.
- **Variables-first authoring** — adding a new section or tweaking a colour is mechanical, not archaeological.
- **Robust to re-renders** — `MutationObserver` re-asserts the theme attribute when Travian's own code resets it.
- **Zero game-state interaction** — no automation, no scraping, no fetches. Pure visual layer. Compliance-trivial.

It also demonstrates restraint: this extension does *exactly one thing* and the entire surface (excluding the CSS data) is under 100 lines of JS.
