# Common Failure Patterns — Travian Extensions

Known failure patterns gathered from this project's history. The extension-debugger agent reads this before every investigation.

---

## Chrome MV3 Message Passing

`return Promise.resolve(value)` inside `onMessage` listeners does NOT work in Chrome — the message channel closes immediately and the caller gets `undefined`.

**Fix**: Always use `sendResponse(value); return true;` instead.

**Why**: Chrome MV3 service workers require either synchronous `sendResponse()` or `return true` to keep the channel open. Firefox accepts `return Promise.resolve()` but Chrome ignores it.

**Pattern tag**: `message-passing-failure`

---

## Browser Global Undefined in Chrome

`browser` global is undefined in Chrome content scripts, popup scripts, and background scripts.

**Fix**: Every JS file that uses `browser.*` needs the shim at the top:
```js
const browser = globalThis.browser ?? chrome; // eslint-disable-line no-undef
```

For IIFE-wrapped files, put the shim inside the IIFE. For files that load after a first file in the same `content_scripts` array, only the first file needs it (they share scope).

**Pattern tag**: `injection-failure`

---

## MV3 Service Worker Restrictions

MV3 service workers cannot use:
- `new Audio()` — delegate audio to content scripts via `PLAY_SOUND`/`STOP_SOUND` messages
- `setInterval` for persistent loops — use `chrome.alarms` instead
- `DOMParser` — not available in SW context

**Pattern tag**: `service-worker-death`

---

## Multiple Background Scripts (Firefox-only)

`"scripts": ["a.js", "b.js"]` in manifest background is Firefox-only MV3 syntax. Chrome requires `"service_worker": "entry.js"`.

**Fix**: Use `importScripts("a.js")` at the top of the entry file to load dependencies.

**Pattern tag**: `injection-failure`

---

## Service Worker State Resets on Wake

Service worker in-memory state (global variables, closures) resets on every wake cycle.

**Fix**: Always restore state from `chrome.storage` before running logic that depends on it. Move any immediate function calls to run inside the `.then()` of the storage load, not after it.

**Pattern tag**: `service-worker-death`

---

## Travian URL Gotchas

- `/nachrichten.php` returns 404 — use `/messages` instead
- Pages load content dynamically after DOM ready — DOM selectors may fail if checked too early
- React-rendered components require `Object.getOwnPropertyDescriptor` tricks for input simulation

**Pattern tag**: `selector-breakage`

---

## Storage Key Collisions

Multiple extensions in this project use `chrome.storage.local`. If two extensions store data under the same key name, they silently overwrite each other.

**What to check**: Search all extensions for storage key names when debugging unexpected data resets.

**Pattern tag**: `storage-corruption`

---

## Content Script Timing

Content scripts injected at `document_idle` (default) may miss dynamically loaded elements. Content scripts at `document_start` run before DOM exists.

**Common fix**: Use `MutationObserver` or a `waitForElement()` pattern to handle dynamic content reliably.

**Pattern tag**: `timing-race`