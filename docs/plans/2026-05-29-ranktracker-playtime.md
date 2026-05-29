# Travian Rank Tracker — Playtime Header Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Show a compact running "playtime" duration in the Travian Rank Tracker popup header — elapsed time since the first recorded snapshot for the current server (e.g. `⏱ 4d 6h`).

**Architecture:** A never-trimmed `firstSeen_{origin}` timestamp is written once in `saveToHistory` (the single save chokepoint shared by the background alarm and the popup). The popup reads that anchor and renders a formatted duration into a header `<span>`. A pure `formatDuration(ms)` helper lives in `utils.js` (DOM-free, unit-testable); the DOM-touching `updatePlaytime` lives in `popup.js`.

**Tech Stack:** Vanilla JS Chrome MV3 extension. `chrome.storage.local`. Node-based `.mjs` unit tests run with `node tests/<file>.mjs` (self-contained `test()` runner using `node:assert/strict`, loads extension code via `readFileSync`+`eval`).

**Compliance gate:** This change reads storage and computes a duration — no DOM automation, no fetch, no timers against the game. The `travian-compliance-check` skill still MUST run before the final commit (Task 6).

**Design doc:** `docs/plans/2026-05-29-ranktracker-playtime-design.md`

---

### Task 1: `formatDuration(ms)` pure helper (TDD)

**Files:**
- Create: `tests/test_playtime_format.mjs`
- Modify: `extensions/TravianRankTracker/utils.js` (add helper in §1 NUMBER / STRING HELPERS region, after `cleanSmartNum`, ~line 58)

**Step 1: Write the failing test**

Create `tests/test_playtime_format.mjs`:

```js
/**
 * Unit tests for formatDuration (Travian Rank Tracker playtime).
 * Run with: node tests/test_playtime_format.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// utils.js defines globals and degrades without DOM/chrome — safe to eval here.
globalThis.chrome = { storage: {}, runtime: {} };
const utilsCode = readFileSync(
	"extensions/TravianRankTracker/utils.js",
	"utf8",
);
eval(utilsCode);

let passed = 0;
let failed = 0;
function test(name, fn) {
	try {
		fn();
		passed++;
		console.log(`  ✓ ${name}`);
	} catch (e) {
		failed++;
		console.log(`  ✗ ${name}`);
		console.log(`    ${e.message}`);
	}
}

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

console.log("\nformatDuration:");

test("zero → 0m", () => assert.equal(formatDuration(0), "0m"));
test("sub-minute floors to 0m", () =>
	assert.equal(formatDuration(59 * 1000), "0m"));
test("59 minutes", () => assert.equal(formatDuration(59 * MIN), "59m"));
test("exactly 1 hour → 1h 0m", () =>
	assert.equal(formatDuration(HOUR), "1h 0m"));
test("6h 12m", () =>
	assert.equal(formatDuration(6 * HOUR + 12 * MIN), "6h 12m"));
test("23h 59m", () =>
	assert.equal(formatDuration(23 * HOUR + 59 * MIN), "23h 59m"));
test("exactly 1 day → 1d 0h", () => assert.equal(formatDuration(DAY), "1d 0h"));
test("4d 6h", () =>
	assert.equal(formatDuration(4 * DAY + 6 * HOUR + 30 * MIN), "4d 6h"));
test("negative clamps to 0m", () => assert.equal(formatDuration(-5000), "0m"));

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
```

**Step 2: Run test to verify it fails**

Run: `node tests/test_playtime_format.mjs`
Expected: FAIL — `formatDuration is not defined` (every test errors).

**Step 3: Write minimal implementation**

In `extensions/TravianRankTracker/utils.js`, after `cleanSmartNum` (~line 58), add:

```js
/**
 * Format an elapsed-time duration (ms) into a compact human label.
 *   >= 1 day  -> "Xd Yh"
 *   >= 1 hour -> "Yh Zm"
 *   else      -> "Zm"   (floored, never negative)
 *
 * @param {number} ms - Elapsed milliseconds.
 * @returns {string}
 */
function formatDuration(ms) {
	if (!(ms > 0)) return "0m";
	const totalMin = Math.floor(ms / 60000);
	const days = Math.floor(totalMin / 1440);
	const hours = Math.floor((totalMin % 1440) / 60);
	const mins = totalMin % 60;
	if (days > 0) return `${days}d ${hours}h`;
	if (hours > 0) return `${hours}h ${mins}m`;
	return `${mins}m`;
}
```

**Step 4: Run test to verify it passes**

Run: `node tests/test_playtime_format.mjs`
Expected: PASS — `10 tests: 10 passed, 0 failed`.

**Step 5: Commit**

```bash
git add tests/test_playtime_format.mjs extensions/TravianRankTracker/utils.js
git commit -m "feat(TravianRankTracker): add formatDuration helper for playtime"
```

---

### Task 2: Write the `firstSeen_{origin}` anchor in `saveToHistory` (TDD)

**Files:**
- Modify: `extensions/TravianRankTracker/utils.js:393-411` (`saveToHistory`)
- Modify: `tests/test_playtime_format.mjs` (append anchor tests + mock api)

**Step 1: Write the failing tests**

Append to `tests/test_playtime_format.mjs`, before the summary block:

```js
// --- saveToHistory firstSeen anchor ------------------------------------

function makeApi(initial = {}) {
	const store = { ...initial };
	const norm = (keys) => (Array.isArray(keys) ? keys : [keys]);
	return {
		__store: store,
		storage: {
			local: {
				async get(keys) {
					const out = {};
					for (const k of norm(keys)) if (k in store) out[k] = store[k];
					return out;
				},
				async set(obj) {
					Object.assign(store, obj);
				},
			},
		},
	};
}

const KEY = "history_https://ts1.travian.com";
const FS = "firstSeen_https://ts1.travian.com";

console.log("\nsaveToHistory firstSeen anchor:");

test("new server: anchor = first snapshot timestamp", async () => {
	const api = makeApi();
	await saveToHistory({ timestamp: 1000 }, api, KEY);
	assert.equal(api.__store[FS], 1000);
});

test("existing history: anchor backfills from oldest entry", async () => {
	const api = makeApi({
		[KEY]: [{ timestamp: 500 }, { timestamp: 99999 }],
	});
	// new save far in the future (outside dedup window)
	await saveToHistory({ timestamp: 5_000_000 }, api, KEY);
	assert.equal(api.__store[FS], 500);
});

test("anchor is set once and never advanced", async () => {
	const api = makeApi({ [FS]: 1000, [KEY]: [{ timestamp: 1000 }] });
	await saveToHistory({ timestamp: 9_000_000 }, api, KEY);
	assert.equal(api.__store[FS], 1000);
});
```

Because some tests are now `async`, replace the `test()` runner and summary with an async-aware version. Change the `test` function body to handle promises and make the run sequential. Replace the existing `test()` definition with:

```js
const _queue = [];
function test(name, fn) {
	_queue.push({ name, fn });
}

async function runAll() {
	for (const { name, fn } of _queue) {
		try {
			await fn();
			passed++;
			console.log(`  ✓ ${name}`);
		} catch (e) {
			failed++;
			console.log(`  ✗ ${name}`);
			console.log(`    ${e.message}`);
		}
	}
	console.log(
		`\n${passed + failed} tests: ${passed} passed, ${failed} failed\n`,
	);
	process.exit(failed > 0 ? 1 : 0);
}
```

And replace the final summary/`process.exit` lines with a single call:

```js
runAll();
```

> Note: `console.log` section headers (`"\nformatDuration:"` etc.) now print before their tests run rather than interleaved. That is cosmetic and acceptable.

**Step 2: Run tests to verify the new ones fail**

Run: `node tests/test_playtime_format.mjs`
Expected: the 3 anchor tests FAIL (`firstSeen` undefined), the 10 format tests still PASS.

**Step 3: Write minimal implementation**

In `extensions/TravianRankTracker/utils.js`, modify `saveToHistory` (currently lines 393-411). Add the anchor write just before the final `set`/return. The full updated function:

```js
async function saveToHistory(current, api, storageKey) {
	if (!storageKey) return [];

	const res = await api.storage.local.get([storageKey]);
	const hist = res[storageKey] || [];

	const lastTs = hist.length > 0 ? hist[hist.length - 1].timestamp : 0;
	if (hist.length > 0 && Date.now() - lastTs < DEDUP_WINDOW_MS) {
		hist[hist.length - 1] = current; // overwrite recent entry
	} else {
		hist.push(current);
	}

	// Trim oldest entries to stay within cap
	while (hist.length > MAX_HISTORY_LEN) hist.shift();

	// Playtime anchor: snapshot the start time ONCE into a never-trimmed key.
	// Derive `firstSeen_{origin}` from the `history_{origin}` storage key.
	const firstSeenKey = `firstSeen_${storageKey.slice("history_".length)}`;
	const fsRes = await api.storage.local.get([firstSeenKey]);
	if (fsRes[firstSeenKey] == null) {
		// Prefer the oldest retained snapshot (backfills pre-existing users);
		// fall back to the current snapshot for a brand-new server.
		const anchor = hist.length > 0 ? hist[0].timestamp : current.timestamp;
		await api.storage.local.set({ [firstSeenKey]: anchor });
	}

	await api.storage.local.set({ [storageKey]: hist });
	return hist;
}
```

> `storageKey.slice("history_".length)` is safe: every caller (background.js, popup.js) uses `history_${origin}`.

**Step 4: Run tests to verify all pass**

Run: `node tests/test_playtime_format.mjs`
Expected: PASS — `13 tests: 13 passed, 0 failed`.

**Step 5: Commit**

```bash
git add tests/test_playtime_format.mjs extensions/TravianRankTracker/utils.js
git commit -m "feat(TravianRankTracker): set firstSeen playtime anchor once in saveToHistory"
```

---

### Task 3: Header span + `updatePlaytime` + styling + wiring

No automated test (DOM/popup glue). Verified manually in Task 5.

**Files:**
- Modify: `extensions/TravianRankTracker/popup.html:12-13` (header-actions)
- Modify: `extensions/TravianRankTracker/popup.js` (add `updatePlaytime`; wire 2 call sites)
- Modify: `extensions/TravianRankTracker/style.css` (one rule)

**Step 1: Add the header span**

In `popup.html`, inside `<div class="header-actions">`, add `#playtime` immediately before `#last-update` (line 13):

```html
			<div class="header-actions">
				<span id="playtime" title="Time since tracking started"></span>
				<div id="last-update"></div>
```

**Step 2: Add the `updatePlaytime` helper**

In `popup.js`, in the `§3 DATA FETCHING` region, right after `setUpdateStatus` (ends ~line 188), add:

```js
/**
 * Render the playtime label: elapsed time since the first recorded snapshot
 * for `serverOrigin`. Reads the never-trimmed `firstSeen_{origin}` anchor,
 * falling back to the oldest retained history entry. Hidden when unknown.
 */
async function updatePlaytime(serverOrigin) {
	const el = document.getElementById("playtime");
	if (!el || !serverOrigin) return;

	const firstSeenKey = `firstSeen_${serverOrigin}`;
	const histKey = `history_${serverOrigin}`;
	const res = await api.storage.local.get([firstSeenKey, histKey]);

	let anchor = res[firstSeenKey];
	if (anchor == null) {
		const hist = res[histKey] || [];
		anchor = hist.length > 0 ? hist[0].timestamp : null;
	}

	if (anchor == null) {
		el.textContent = "";
		return;
	}
	el.textContent = `⏱ ${formatDuration(Date.now() - anchor)}`;
}
```

**Step 3: Wire the call sites**

The popup is open only briefly, so compute once from cached data on open, plus once after the first-ever fetch creates the anchor.

3a. At the end of `loadFromStorage(storageKey, serverOrigin)` (function starts ~line 259), add before its closing brace:

```js
	await updatePlaytime(serverOrigin);
```

3b. In the `DOMContentLoaded` handler, after the fresh-fetch block (the `if (isTravianTab && tab.url.includes("/statistics")) { … } else { … }` ending ~line 110), add:

```js
	await updatePlaytime(serverOrigin);
```

**Step 4: Style the label**

In `style.css`, add a rule matching the muted header look. Place it near the `#last-update` rule (search for `#last-update`):

```css
#playtime {
	font-size: 11px;
	color: #9aa;
	opacity: 0.85;
	white-space: nowrap;
}
```

> If the existing `#last-update` rule uses different muted values, match those instead so the two read as a pair.

**Step 5: Commit**

```bash
git add extensions/TravianRankTracker/popup.html extensions/TravianRankTracker/popup.js extensions/TravianRankTracker/style.css
git commit -m "feat(TravianRankTracker): show playtime in popup header"
```

---

### Task 4: Version bump + changelog

**Files:**
- Modify: `extensions/TravianRankTracker/manifest.json:3` (`version`)
- Modify: `extensions/TravianRankTracker/CHANGELOG.md` (prepend entry)

**Step 1: Bump the version**

In `manifest.json`, change `"version": "4.5.0"` → `"version": "4.6.0"`.

**Step 2: Add a changelog entry**

Prepend to `CHANGELOG.md`:

```markdown
# v4.6.0 — Playtime

- **New:** Header now shows playtime — elapsed time since the first recorded
  snapshot for the current server (e.g. `⏱ 4d 6h`).
- Anchored to a never-trimmed `firstSeen_{origin}` key written once in
  `saveToHistory`, so it stays correct past the ~41-day history cap.

---

```

**Step 3: Commit**

```bash
git add extensions/TravianRankTracker/manifest.json extensions/TravianRankTracker/CHANGELOG.md
git commit -m "chore(TravianRankTracker): bump to 4.6.0 for playtime"
```

---

### Task 5: Manual verification (travian-playwright-debug)

**REQUIRED SUB-SKILL:** Use `travian-playwright-debug` to load the extension against a live (or seeded) Travian session.

**Checks:**
1. Seed `chrome.storage.local` with `history_{origin}` containing entries spanning a few days, and **no** `firstSeen_{origin}`. Open the popup → header shows `⏱ Xd Yh` consistent with the oldest history timestamp (backfill path).
2. Trigger a scrape (popup refresh) → confirm `firstSeen_{origin}` is now persisted and equals the oldest snapshot timestamp; trigger another scrape → confirm the value does **not** change (set-once).
3. Clear all storage, open popup once (first-ever) → label is empty (no `0m` flash) until a snapshot exists; reopen → shows `⏱ 0m`/small value.
4. Screenshot the header for the record.

No commit (verification only). If a defect is found, fix under the relevant earlier task and re-run its tests.

---

### Task 6: Compliance gate + wrap-up

**Step 1:** Run the `travian-compliance-check` skill over the changed `.js` files (`utils.js`, `popup.js`). Expected: no prohibited automated actions introduced (storage read + compute only).

**Step 2:** Run the unit suite one final time:

Run: `node tests/test_playtime_format.mjs`
Expected: PASS — `13 tests: 13 passed, 0 failed`.

**Step 3:** Confirm the working tree for the four extension files + test is committed and `git status` is clean for this feature's paths.

---

## Summary of changes

| File | Change |
|------|--------|
| `extensions/TravianRankTracker/utils.js` | `formatDuration` helper; `firstSeen` anchor in `saveToHistory` |
| `extensions/TravianRankTracker/popup.js` | `updatePlaytime` + 2 call sites |
| `extensions/TravianRankTracker/popup.html` | `<span id="playtime">` in header |
| `extensions/TravianRankTracker/style.css` | `#playtime` rule |
| `extensions/TravianRankTracker/manifest.json` | version 4.5.0 → 4.6.0 |
| `extensions/TravianRankTracker/CHANGELOG.md` | v4.6.0 entry |
| `tests/test_playtime_format.mjs` | new unit tests (format + anchor) |

DRY · YAGNI · TDD · frequent commits.
