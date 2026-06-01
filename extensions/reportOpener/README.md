# Travian Report Opener

A small QoL Chrome extension for Travian: Legends. **Not distributed** — personal tool, included here as a portfolio sample.

## The gap

After a round of raids, players sit on a list of unread reports and want to skim them. Travian's report list has an **Archive** button but no way to open every unread report at once. Clearing 30 raids = 30 clicks, one tab at a time, with the list re-rendering after each.

## The fix

Inject a single button next to **Archive**:

> **[ Open Unread ]**

Click it → every unread report on the current page opens in a background tab. Player sweeps through them in order.

## How it's built

Three files, ~60 lines of JavaScript total.

| File | What it does |
| --- | --- |
| `manifest.json` | MV3. Declares `tabs` permission only — no `host_permissions` needed, since `chrome.tabs.create({url})` doesn't require them. Content script targets `/report*` across the common Travian TLDs (`.com`, `.de`, `.us`, `.fr`, `.it`, `.cz`, `.pl`, `.ru`, `.tr`, `.ae`, `.net`). |
| `content.js` | Injects the button via a debounced `MutationObserver`, because Travian rerenders the report list on filter/page changes and naive one-shot injection drops the button. Finds unread rows via `.messageStatusUnread`, picks the non-`build.php` link per row (filtering out the village-build links Travian also renders inside report rows), dedupes, and posts the URL list to the background worker. |
| `background.js` | Tiny message listener — calls `chrome.tabs.create({ active: false })` per URL. |

## Why this is included in the portfolio

A small example of the same pattern as Travian's recent hero-inventory transfer improvement (Legends patch, 2026-05-16): a UX gap with a low-cost client-side fix that compounds over a session. It also demonstrates restraint — no permissions, no automation, no game-state interaction beyond reading the DOM the player is already looking at.
