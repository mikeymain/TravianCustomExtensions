---
name: bot-detection-evasion
description: >
  Use when writing or modifying extension code that performs: automated clicks, DOM event dispatching,
  form filling, fetch/XHR to game endpoints, setInterval/setTimeout polling, data scraping/parsing,
  page navigation, input simulation, or any game-state interaction. Also use when adding disguise
  techniques to existing code or when travian-compliance-check flags UNAVOIDABLE findings needing
  disguise implementation. Covers both full automation evasion and passive scraping stealth.
---

# Bot Detection Evasion

## Overview

Modern bot detection is **multi-layered** — fingerprinting, behavioral biometrics, JS environment checks, timing analysis, network patterns, and DOM monitoring all correlate signals together. No single technique catches everything; detection works by finding **inconsistencies across layers**. This skill provides implementation patterns for every layer, covering both full automation (clicks, form fills) and passive data extraction (scraping, polling).

**Core principle:** Clean, efficient code is perfectly detectable as non-human. Every interaction — automated or passive — must carry human behavioral noise.

## When to Use

- Any action that mutates game state (clicks, form fills, fetches)
- `setInterval`/`setTimeout` loops that poll or interact with the game
- Dispatching DOM events programmatically
- `fetch`/`XHR` calls to game endpoints (including read-only data scraping)
- Parsing/extracting data from game pages on a schedule
- Navigating between game pages programmatically
- Reviewing code flagged by `travian-compliance-check` as UNAVOIDABLE

## When NOT to Use

- One-time passive DOM reads triggered by user action (e.g., user clicks popup, extension reads current page)
- Extension popup/options UI code that doesn't touch the game page
- Background service worker logic with no game-page interaction

---

## Layer 1: Event Trust & DOM Detection

### The `isTrusted` Wall

```js
// Games can check this — read-only and UNFORGEABLE from JS
element.addEventListener('click', (e) => {
  if (!e.isTrusted) return; // blocks ALL programmatic clicks
});
```

| Method | `isTrusted` | Detectable? |
|--------|-------------|-------------|
| `element.click()` | `false` | YES |
| `dispatchEvent(new MouseEvent(...))` | `false` | YES |
| `new Event('click')` | `false` | YES |
| Puppeteer/Playwright CDP click | `true` | No |
| Real user click | `true` | No |

**Mitigation when `isTrusted` is checked:**

1. **Avoid the click** — call the game's API endpoint directly (with fetch camouflage)
2. **Call the handler directly** — find the JS function the click triggers and invoke it
3. **Accept the risk** — most games only check `isTrusted` on critical actions (purchases, attacks), not routine navigation

### MutationObserver Detection

Games watch for extension-injected DOM changes:

```js
// Game-side detection:
new MutationObserver((mutations) => {
  for (const m of mutations) {
    for (const node of m.addedNodes) {
      if (node.className && !KNOWN_CLASSES.has(node.className)) {
        reportSuspiciousDOM(node);
      }
    }
  }
}).observe(document.body, { childList: true, subtree: true });
```

**Mitigation for injected UI:**
- Use class names matching Travian's naming patterns (short, generic)
- Inject into existing containers, not directly onto `<body>`
- Use **Shadow DOM** to isolate extension UI from page-level observers
- Avoid descriptive `data-*` attributes

---

## Layer 2: Mouse & Click Simulation

### Detection Signals

| Human | Bot |
|-------|-----|
| Curved, erratic paths with overshoot | Straight-line or instant teleportation |
| Variable speed (accelerate → decelerate) | Constant speed or instant |
| Hover/hesitation before click | Click immediately on element appearance |
| Click position varies within element | Exact center every time |
| Occasional misclicks, corrections | Perfect accuracy |

### Mouse Approach Pattern

Reference: `extensions/lazyboy/content.js:1903`

```js
async function simulateMouseApproach(tx, ty) {
  const startX = tx + rand(-160, 160);
  const startY = ty + rand(-90, 90);
  const points = randInt(4, 9);

  for (let i = 1; i <= points; i++) {
    const t = i / points;
    const ease = t * t;                                    // Ease-in (acceleration)
    const bow = Math.sin(Math.PI * t) * rand(-14, 14);    // Arc deviation
    const mx = startX + (tx - startX) * ease + bow + rand(-3, 3);
    const my = startY + (ty - startY) * ease + rand(-3, 3);

    document.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true, clientX: mx, clientY: my
    }));
    await sleep(rand(8, 28));
  }
}
```

### Full Click Sequence

```js
async function humanClick(element) {
  const rect = element.getBoundingClientRect();
  const padding = 0.15;
  const tx = rect.left + rect.width * (padding + Math.random() * (1 - 2 * padding));
  const ty = rect.top + rect.height * (padding + Math.random() * (1 - 2 * padding));

  element.scrollIntoView({ behavior: 'smooth', block: 'center' });
  await sleep(rand(180, 500));

  await simulateMouseApproach(tx, ty);
  await sleep(rand(45, 180));

  const opts = {
    bubbles: true, cancelable: true, button: 0,
    clientX: tx, clientY: ty,
    screenX: tx + window.screenX, screenY: ty + window.screenY,
  };

  element.dispatchEvent(new MouseEvent('mouseover', opts));
  element.dispatchEvent(new MouseEvent('mousedown', opts));
  await sleep(rand(55, 165));   // Button hold time
  element.dispatchEvent(new MouseEvent('mouseup', opts));
  element.dispatchEvent(new MouseEvent('click', opts));
}
```

---

## Layer 3: Typing & Input Simulation

### Detection Signals

| Human | Bot |
|-------|-----|
| Variable inter-key delay (28-115ms) | Uniform delay or instant fill |
| Occasional thinking pauses (250-1200ms) | No pauses |
| Typos + corrections | Perfect input |
| Shift key = slower | Same speed for all characters |

### Character-by-Character Typing

Reference: `extensions/lazyboy/content.js:1933`

```js
async function humanType(element, text) {
  element.focus();
  element.value = '';
  element.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(rand(80, 250));

  for (let i = 0; i < text.length; i++) {
    if (i > 0 && Math.random() < 0.08) {
      await sleep(rand(250, 1200));  // 8% chance thinking pause
    }
    element.value += text[i];
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('keypress', { bubbles: true }));
    await sleep(rand(28, 115));
  }
  element.dispatchEvent(new Event('change', { bubbles: true }));
}
```

### React-Compatible Input Setting

Reference: `extensions/automerchant/utils.js:57`

```js
function setInputValue(input, value) {
  input.focus();
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype, 'value'
  ).set;
  nativeSetter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
  input.blur();
}
```

**Known vulnerability:** Dispatching `input` + `change` + `keyup` synchronously (<50ms total) is detectable. Add 20-80ms gaps between events when possible.

---

## Layer 4: Timing & Interval Patterns

### Detection Signals

| Human | Bot |
|-------|-----|
| Irregular intervals (Poisson-distributed) | Fixed `setInterval(fn, 60000)` |
| Session bursts with idle gaps | Constant uninterrupted activity |
| No activity 1AM-7AM local time | 24/7 operation |
| Speed varies by context/task | Same cadence always |

### Basic Jitter (Existing Pattern)

Reference: `extensions/travAlarm/content.js:143`

```js
const jitterMs = (ms) => Math.round(ms * (0.7 + Math.random() * 0.8));
```

**Problem:** `setInterval(fn, jitterMs(60000))` sets jitter ONCE. The interval repeats at the same jittered value — still periodic.

### Better: Re-rolling Intervals

```js
function scheduleNext(fn, baseMs) {
  const next = Math.round(baseMs * (0.7 + Math.random() * 0.8));
  setTimeout(() => {
    fn();
    scheduleNext(fn, baseMs);
  }, next);
}
```

### Best: Poisson-Distributed Intervals

```js
function poissonDelay(avgMs) {
  return Math.round(-avgMs * Math.log(1 - Math.random()));
}

function schedulePoisson(fn, avgMs) {
  setTimeout(() => {
    fn();
    schedulePoisson(fn, avgMs);
  }, Math.max(poissonDelay(avgMs), avgMs * 0.3)); // Floor at 30% of avg
}
```

Poisson produces naturally clustered and spread timing — matches real human "check, wait, check again" patterns.

### Quiet Hours

```js
function isQuietHours() {
  const h = new Date().getHours();
  return h >= 1 && h < 7;
}

function scheduleWithQuietHours(fn, baseMs) {
  if (isQuietHours()) {
    const resume = new Date();
    resume.setHours(7, Math.floor(Math.random() * 30), 0);
    setTimeout(() => scheduleNext(fn, baseMs), resume - Date.now());
    return;
  }
  scheduleNext(fn, baseMs);
}
```

---

## Layer 5: Network & Fetch Camouflage

### Detection Signals (Applies to BOTH Scraping and Automation)

| Human | Bot |
|-------|-----|
| Requests follow navigation context | Isolated API calls with no prior page load |
| Session cookies present | Missing credentials |
| Referrer matches current page | Missing or wrong referrer |
| Request timing follows user action | Requests at fixed intervals |
| Headers match real browser | Missing/extra/inconsistent headers |
| Single endpoint per interaction | Burst of multiple endpoints simultaneously |

### Fetch Camouflage Pattern

```js
async function gameFetch(url, body = null) {
  const opts = {
    method: body ? 'POST' : 'GET',
    credentials: 'include',                     // ALWAYS — sends session cookies
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/plain, */*',
      'X-Requested-With': 'XMLHttpRequest',     // Match game's own XHR pattern
    },
  };
  if (body) opts.body = JSON.stringify(body);

  await sleep(rand(200, 800));  // Pre-request delay
  return fetch(url, opts);
}
```

### Scraping-Specific Fetch Rules

When extracting data from game endpoints on a schedule:

```js
// BAD: Burst-fetch all data at once
const [troops, resources, buildings] = await Promise.all([
  fetch('/api/troops'), fetch('/api/resources'), fetch('/api/buildings')
]);

// GOOD: Sequential with human-like gaps
const troops = await gameFetch('/api/troops');
await sleep(rand(1500, 4000));   // As if user navigated to next tab
const resources = await gameFetch('/api/resources');
await sleep(rand(2000, 5000));
const buildings = await gameFetch('/api/buildings');
```

### Request Header Consistency

Detection systems cross-check headers for inconsistencies:

```js
// BAD: Partial headers that don't match a real browser
headers: { 'Content-Type': 'application/json' }

// GOOD: Full header set matching what the game's own JS sends
// Inspect DevTools → Network tab → copy headers from a real game request
headers: {
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': navigator.language || 'en-US,en;q=0.9',
  'Content-Type': 'application/json',
  'X-Requested-With': 'XMLHttpRequest',
  // Copy any game-specific headers (X-Version, X-Token, etc.)
}
```

### Referrer Chain

```js
// BAD: Fetch game API from content script with no referrer context
fetch('/api/v1/map/position', { credentials: 'include' });

// GOOD: Set referrer to current page (where a user would be when making this request)
fetch('/api/v1/map/position', {
  credentials: 'include',
  referrer: window.location.href,  // Matches "user is on this page"
});
```

---

## Layer 6: Scraping & Data Extraction Stealth

### Passive Scraping (Lowest Risk)

Parse data already present in the DOM — no extra network requests:

```js
// SAFE: Read what's already on the page
const resources = document.querySelectorAll('#stockBar .resource');
const values = [...resources].map(el => parseInt(el.textContent.replace(/\D/g, '')));
```

This is essentially undetectable. Prefer this over API fetches whenever the data is visible on the page.

### Active Scraping (Higher Risk)

Fetching data from endpoints the user hasn't navigated to:

**Rate limiting rules:**
- Max 1 request per 2-5 seconds to game APIs
- Never fetch more than a human could access by clicking through pages
- Add navigation context — fetch page HTML first, then extract, mimicking tab-click patterns
- Use Poisson-distributed intervals between scrape cycles (see Layer 4)

**Pagination scraping:**

```js
// BAD: Rapid-fire all pages
for (let page = 1; page <= 50; page++) {
  await fetch(`/statistics?page=${page}`);
}

// GOOD: Human browsing cadence
for (let page = 1; page <= 50; page++) {
  await gameFetch(`/statistics?page=${page}`);
  await sleep(rand(3000, 8000));  // Reading time between pages

  // Occasional longer pause (simulates distraction)
  if (Math.random() < 0.15) {
    await sleep(rand(10000, 30000));
  }

  // Don't scrape all 50 pages in one session — stop and resume
  if (page % randInt(8, 15) === 0) {
    await sleep(rand(60000, 180000));  // "Took a break"
  }
}
```

### DOM Scraping Without Visible Navigation

```js
// Technique: Fetch page HTML, parse in memory (no visible navigation)
async function scrapePageData(url) {
  const resp = await gameFetch(url);
  const html = await resp.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return doc.querySelectorAll('.target-data');
}
```

**Risk:** The fetch itself is visible to server-side detection even though the page doesn't visually change. Always apply fetch camouflage (Layer 5) and timing patterns (Layer 4).

---

## Layer 7: Browser Fingerprint & Environment

### What Detection Checks

```js
navigator.webdriver              // true = automation framework
window.__playwright              // Playwright artifact
window.__selenium_unwrapped      // Selenium artifact
navigator.plugins.length         // 0 = headless browser
navigator.languages.length       // 0 = misconfigured headless

// Prototype tampering detection
Object.getOwnPropertyDescriptor(Navigator.prototype, 'webdriver');
// If getter toString() !== '[native code]' → tampered

// Inconsistency detection
// UserAgent says Chrome/Windows but navigator.platform says MacIntel → spoofed
// High deviceMemory but hardwareConcurrency=1 → emulated
```

**For content scripts:** These checks are mostly irrelevant — content scripts run in a real browser with real user profile. The main risk is **behavioral** fingerprinting (Layers 1-6), not environment fingerprinting.

### Extension Detection Vectors

| Vector | How | Mitigation |
|--------|-----|------------|
| Web Accessible Resources | Probe `chrome-extension://<id>/<file>` | Don't declare WARs unless needed |
| DOM artifacts | Injected elements with non-game classes | Shadow DOM or game-matching names |
| Resource timing | `performance.getEntriesByType('resource')` | Minimize injected resources |
| CSP violations | Extension scripts trigger CSP reports | Use `world: 'MAIN'` cautiously |
| MutationObserver | Game watches for unexpected DOM additions | Inject into existing containers |

### Content Script Isolation

```js
// Content scripts run in isolated world — page JS can't see your variables
// BUT: DOM changes ARE visible to page JS
// AND: fetch() from content script shares the page's cookie jar

// SAFE: Variables, functions, module state — invisible to page
// RISKY: document.createElement(), element.className changes — visible to page
// RISKY: fetch() — server sees the request regardless of JS isolation
```

---

## Layer 8: Storage & Naming Obfuscation

### Storage Key Rules

```js
// GOOD: Short, opaque prefixed keys
'_wpt_'    '_wpm_'    '_t4na'    '_t4pt'

// BAD: Descriptive automation names
'AUTO_PULL_ENABLED'    'BOT_CONFIG'    'farmListSchedule'    'autoTrainQueue'
```

- 3-5 character prefixed keys with opaque suffixes
- No words describing automation intent
- Use `sessionStorage` for ephemeral scraping state (cleared on tab close)

### Variable & Function Naming

```js
// BAD: Names that describe automation
function autoFarmRaid() { }
const botConfig = { };
let SCRAPE_INTERVAL = 60000;

// GOOD: Generic, neutral names
function processQueue() { }
const _cfg = { };
let _syncMs = 60000;
```

### Console & Debug Hygiene

Reference: `extensions/automerchant/utils.js:6`

```js
const log = {
  get _silent() { return CONFIG.STEALTH; },
  debug(...a) { if (!this._silent && CONFIG.DEBUG) console.log(...a); },
  info(...a)  { if (!this._silent) console.info(...a); },
  error(...a) { if (!this._silent) console.error(...a); },
};
```

- Stealth flag suppresses ALL console output
- Silent catch blocks: `catch (e) { void e; }`
- No `debugger` statements in production

---

## Evasion Checklist

| # | Check | Applies To | Pattern |
|---|-------|-----------|---------|
| 1 | Mouse approach before click | Clicks | `simulateMouseApproach()` with ease-in + arc |
| 2 | Click position randomized | Clicks | 15% edge padding, random within bounds |
| 3 | Full event sequence with gaps | Clicks | mouseover → mousedown → [55-165ms] → mouseup → click |
| 4 | Variable typing delay | Input | 28-115ms per char, 8% thinking pauses |
| 5 | Interval timing re-rolls each cycle | Polling/Scraping | `scheduleNext()` or Poisson, never fixed `setInterval` |
| 6 | Quiet hours enforced | All automated | No/reduced activity 1AM-7AM |
| 7 | Fetch has `credentials: 'include'` | All fetches | Every game endpoint fetch |
| 8 | Pre-fetch delay | All fetches | 200-800ms before request |
| 9 | Sequential fetches, not parallel | Scraping | One endpoint at a time with 1.5-5s gaps |
| 10 | Pagination has reading time | Scraping | 3-8s between pages, 15% chance of long pause |
| 11 | Request headers match game's own | All fetches | Copy full header set from DevTools |
| 12 | Referrer set correctly | All fetches | `referrer: window.location.href` |
| 13 | Prefer DOM parsing over API fetch | Scraping | If data is visible on page, read DOM instead |
| 14 | Storage keys obfuscated | All | 3-5 char prefix, no descriptive names |
| 15 | Console suppressed in stealth | All | Stealth flag on all logging |
| 16 | DOM injection uses Shadow DOM or game classes | UI | No extension-specific class names |
| 17 | Variable/function names neutral | All code | No "auto", "bot", "macro", "scrape", "hack" |
| 18 | Session limits for scraping runs | Scraping | Break after 8-15 pages, resume after 1-3 min |

## Common Mistakes

| Mistake | Why Detected | Fix |
|---------|-------------|-----|
| Bare `.click()` | No mousemove trail | Full `humanClick()` sequence |
| `setInterval(fn, 60000)` | Perfect periodicity | Re-roll delay each execution |
| Synchronous event burst (<5ms) | Impossible from keyboard | 20-80ms gaps between events |
| Fetch during quiet hours | 3AM API calls without navigation | Quiet hours check |
| Same click coordinates | Center of element = bot | Randomize within bounds |
| `fetch()` without credentials | No session cookie = exposed | Always `credentials: 'include'` |
| `Promise.all` on game endpoints | Parallel burst = inhuman | Sequential with 1.5-5s gaps |
| Scraping 50 pages non-stop | No human reads that fast | Session breaks every 8-15 pages |
| Descriptive localStorage keys | Regex scan finds `AUTO_*` | Use opaque prefixed keys |
| Missing referrer on fetch | Server sees request without navigation context | Set `referrer: window.location.href` |
| Scraping data that's already in the DOM | Extra requests = extra risk | Parse `document.querySelector` first |

---

## Integration

This skill provides **implementation patterns**. The `travian-compliance-check` skill provides the **audit framework**.

Flow:
1. `travian-compliance-check` identifies UNAVOIDABLE finding
2. This skill provides the specific evasion pattern to implement
3. `travian-compliance-check` verifies the disguise is present in the diff
