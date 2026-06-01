# Travian Overview Plus (OmniView)

A small QoL Chrome extension for Travian: Legends. **Not distributed** — personal tool, included here as a portfolio sample.

## The gap

The village statistics pages — `/village/statistics/resources` and `/village/statistics/production` — list every village's individual resource values in columns. There's no per-village "grand total" column. To answer the simple question *"which village has the most resources right now?"* the player either mentally sums four numbers per row, or copies them into a spreadsheet.

## The fix

Inject a right-aligned grand total inside the name cell of every row:

```
Capital        1,205,418
Outpost-N        612,309
Outpost-S        388,127
```

That's it. Read-only, no inputs, no actions — the player still clicks every village themselves.

## How it's built

Single content script, ~120 lines.

### The interesting bit: catching in-place text updates

Travian doesn't replace the resource cells when values change — it mutates the **text nodes inside the existing cells**. A naive `MutationObserver` configured with `{ childList: true, subtree: true }` misses those updates entirely, because no nodes are being added or removed.

The fix is to add `characterData: true`, which fires on text-node value changes:

```js
observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,  // catches Travian's in-place value updates
});
```

A debounce (150ms) batches the burst of four near-simultaneous cell updates (one per resource) into a single recalculation.

### Defensive parsing

The rows we want share their `<tr>` parent with several other table varieties (header rows, separator rows, the production-page "Sum" footer). Rather than depend on a brittle CSS-class selector that Travian could rename, the script defends in layers:

1. URL final-path-segment check (`resources` or `production` only — avoids false positives like `/statistics/resources/warehouse`).
2. Column-count check (≥5 columns).
3. Numeric content check on each of the 4 resource columns.
4. Skip the production page's existing "Sum" footer to avoid double-totaling.

### Locale-aware formatting

`rowSum.toLocaleString()` produces thousands separators in the player's browser locale, so the injected total matches the rest of the page (US: `1,234,567`; German: `1.234.567`) without any explicit locale config.

## Manifest hygiene

- MV3.
- Zero permissions. Content scripts declared with explicit matches don't need `activeTab` or `host_permissions`.
- Matches all 11 common Travian TLDs (`.com`, `.de`, `.us`, `.fr`, `.it`, `.cz`, `.pl`, `.ru`, `.tr`, `.ae`, `.net`).

## Why this is included in the portfolio

A self-contained example of three things at once: spotting a real player pain point, picking the lightest possible intervention (purely visual, zero game-state changes), and writing the kind of defensive DOM code Travian's own client developers write every day. The `characterData` observer note in particular is the type of detail that distinguishes someone who's *worked with* MutationObserver from someone who's just read the MDN page.
