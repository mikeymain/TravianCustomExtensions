---
name: travian-playwright-debug
description: >
  Use when debugging any Travian Chrome extension with Playwright. Triggers on: content script
  not injecting, popup showing wrong/empty data, chrome.storage inspection needed, service worker
  errors, DOM selectors not matching, timer oscillation or "Never" display, visual verification
  via screenshots, or when user says "debug", "test live", "check on the server", "run it in the
  browser", "take a screenshot", or "what's going on with [extension]". Covers all 15 extensions
  in this project.
---

# Travian Playwright Debug

Reference for writing self-contained Playwright debugging scripts that load a Travian Chrome
extension into a real browser, log into a live server, and capture what the extension sees.
Each script is a throwaway diagnostic — not a reusable framework.

## Script Template

Every debug script follows this skeleton. Add investigation blocks from the Pattern Library below.

```python
"""Debug: [EXTENSION] — [ISSUE DESCRIPTION]"""
import sys
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
EXT_DIR = BASE_DIR / "extensions" / "[EXTENSION_FOLDER]"
PROFILE_DIR = BASE_DIR / ".chrome_[ext_name]_profile"
SS_DIR = BASE_DIR / ".screenshots" / "[ext_name]_debug"

SERVER_URL = "https://ts30.x3.arabics.travian.com/"
EMAIL = "miguelrocha1511@gmail.com"
PASSWORD = "br7P5JQPB9eE2Za"

step = 0

def ss(page, name):
    global step; step += 1
    path = SS_DIR / f"{step:02d}_{name}.png"
    page.screenshot(path=str(path), full_page=True)
    print(f"  [ss] {path.name}")

def main():
    if PROFILE_DIR.exists():
        shutil.rmtree(PROFILE_DIR)
    if SS_DIR.exists():
        shutil.rmtree(SS_DIR)
    SS_DIR.mkdir(parents=True, exist_ok=True)

    errors = []

    with sync_playwright() as p:
        context = p.chromium.launch_persistent_context(
            user_data_dir=str(PROFILE_DIR),
            headless=False,
            args=[
                f"--load-extension={EXT_DIR}",
                f"--disable-extensions-except={EXT_DIR}",
                "--no-sandbox",
                "--start-maximized",
            ],
            ignore_https_errors=True,
            no_viewport=True,
        )
        # Optional: use real Chrome for pixel-perfect screenshots
        # Add: executable_path=r"C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"
        # Note: real Chrome blocks --load-extension without Developer Mode enabled

        page = context.pages[0] if context.pages else context.new_page()
        page.on("pageerror", lambda e: errors.append(f"PAGE_ERROR: {e}"))
        page.on("console", lambda m: errors.append(f"CONSOLE_ERR: {m.text}") if m.type == "error" else None)

        # ---- LOGIN ----
        print("[1] LOGIN")
        page.goto(SERVER_URL, wait_until="domcontentloaded")
        page.wait_for_timeout(3000)
        if "dorf" not in page.url:
            try:
                page.locator('input[name="email"], input[name="name"], input[type="email"]').first.fill(EMAIL)
                page.locator('input[name="password"], input[type="password"]').first.fill(PASSWORD)
                page.locator('button[type="submit"], input[type="submit"]').first.click()
                page.wait_for_timeout(5000)
            except Exception as e:
                print(f"  Login error: {e}")
        ss(page, "login")
        print(f"  URL: {page.url}")

        # ---- INVESTIGATION BLOCKS HERE ----
        # (pick from Pattern Library below)

        # ---- ERRORS ----
        if errors:
            print(f"\n{'='*60}\nERRORS ({len(errors)})\n{'='*60}")
            for e in errors:
                print(f"  {e}")

        print("\n[DONE] Browser open 30s for inspection")
        page.wait_for_timeout(30000)
        context.close()

if __name__ == "__main__":
    main()
```

## Pattern Library

### Get Extension ID

Required before accessing popup or chrome.storage.

```python
print("\n[N] EXTENSION ID")
page.wait_for_timeout(2000)
workers = context.service_workers
ext_workers = [w for w in workers if "chrome-extension://" in w.url]
ext_id = None
if ext_workers:
    ext_id = ext_workers[0].url.split("chrome-extension://")[1].split("/")[0]
print(f"  ext_id: {ext_id}")
if not ext_id:
    print("  FATAL: No service worker found")
```

### Check Content Script Injection

Navigate to the extension's target page and look for the root DOM element.

```python
print("\n[N] CONTENT SCRIPT INJECTION")
page.goto(SERVER_URL + "TARGET_PAGE", wait_until="domcontentloaded")
page.wait_for_timeout(4000)
injected = page.evaluate("""() => {
    const el = document.getElementById('ROOT_ELEMENT_ID');
    return el ? { found: true, visible: el.offsetParent !== null,
                  html: el.innerHTML.substring(0, 300) } : { found: false };
}""")
print(f"  Result: {injected}")
ss(page, "injection")
```

### Read Chrome Storage (via Popup Page)

Must open `popup.html` in a new page — `chrome.storage` is only accessible from
extension-origin pages.

```python
print("\n[N] CHROME STORAGE")
sp = context.new_page()
sp.goto(f"chrome-extension://{ext_id}/popup.html", wait_until="domcontentloaded")
sp.wait_for_timeout(2000)
stored = sp.evaluate("async () => await chrome.storage.local.get(null)")
sp.close()
for k, v in stored.items():
    print(f"  {k}: {str(v)[:200]}")
```

### Read localStorage (Extensions Without Service Worker)

For extensions that use `localStorage` (automerchant, etc.):

```python
print("\n[N] LOCAL STORAGE")
ls = page.evaluate("""() => {
    const result = {};
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        result[k] = localStorage.getItem(k)?.substring(0, 200);
    }
    return result;
}""")
for k, v in ls.items():
    print(f"  {k}: {v}")
```

### Inspect Popup Page

```python
print("\n[N] POPUP")
popup = context.new_page()
popup.on("pageerror", lambda e: errors.append(f"POPUP_ERR: {e}"))
popup.goto(f"chrome-extension://{ext_id}/popup.html", wait_until="domcontentloaded")
popup.wait_for_timeout(3000)
ss(popup, "popup")
state = popup.evaluate("""() => ({
    title: document.title,
    body: document.body?.innerText?.substring(0, 500) || '',
    elements: document.querySelectorAll('*').length,
})""")
print(f"  State: {state}")
popup.close()
```

### DOM Selector Inspection

When selectors might not match the live Travian DOM:

```python
print("\n[N] DOM SELECTORS")
page.goto(SERVER_URL + "TARGET_PAGE", wait_until="domcontentloaded")
page.wait_for_timeout(3000)
dom = page.evaluate("""() => {
    const checks = {
        'SELECTOR_1': document.querySelectorAll('SELECTOR_1').length,
        'SELECTOR_2': document.querySelectorAll('SELECTOR_2').length,
    };
    const parent = document.querySelector('PARENT_SELECTOR');
    const children = parent ? Array.from(parent.children).map(c => ({
        tag: c.tagName, cls: c.className?.substring(0, 60) || '',
        text: c.textContent?.trim()?.substring(0, 40) || ''
    })) : [];
    return { checks, children };
}""")
print(f"  Selectors: {dom['checks']}")
for c in dom.get('children', []):
    print(f"    <{c['tag']}> cls='{c['cls']}' text='{c['text']}'")
```

### Extract Page JSON Data

Travian embeds data as inline JSON. Common patterns:

```python
print("\n[N] PAGE DATA")
data = page.evaluate("""() => {
    const html = document.documentElement.outerHTML;
    const get = (re) => { const m = html.match(re); return m ? m[1] : null; };
    return {
        cpProducedForNextSlot: get(/"cpProducedForNextSlot":\s*(\d+)/),
        dailyCp: get(/"perDay":\s*\{[^}]*?"cpProduction":\s*(\d+)/),
        totalCp: get(/"soFar":\s*\{[^}]*?"cpProduction":\s*(\d+)/),
        hasProgression: !!html.match(/"progression"\s*:\s*\{\s*"perDay"/),
        speed: (() => { const m = location.host.match(/\.x(\d+)\./); return m ? m[1] : '1'; })(),
    };
}""")
for k, v in data.items():
    print(f"  {k}: {v}")
```

### Timer Stability Test

Take rapid readings to detect oscillation:

```python
import re

print("\n[N] TIMER STABILITY")
readings = []
for i in range(15):
    val = popup.evaluate("""() => ({
        time: document.getElementById('timeRemaining')?.textContent?.trim(),
        cp: document.getElementById('cpDisplay')?.textContent?.trim(),
    })""")
    readings.append(val)
    popup.wait_for_timeout(1000)

for i, r in enumerate(readings):
    print(f"  {i:2d}s: {r['time']:>20s} | cp={r['cp']}")

# Analyze
def to_min(s):
    m = re.match(r'(\d+)d\s+(\d+)h\s+(\d+)m', s)
    return int(m.group(1))*1440 + int(m.group(2))*60 + int(m.group(3)) if m else None

mins = [to_min(r['time']) for r in readings if r['time'] not in ('Never','Ready!',None)]
mins = [m for m in mins if m is not None]
if len(mins) >= 2:
    deltas = [mins[i+1]-mins[i] for i in range(len(mins)-1)]
    print(f"  Deltas: {deltas}")
    print(f"  Stable: {not any(d > 2 for d in deltas) and not any(d < -5 for d in deltas)}")
```

### Service Worker Health

```python
print("\n[N] SERVICE WORKER HEALTH")
workers = context.service_workers
if not workers:
    print("  No service workers registered")
for w in workers:
    print(f"  URL: {w.url}")
    try:
        result = w.evaluate("typeof chrome !== 'undefined' ? 'chrome_ok' : 'no_chrome'")
        print(f"  Chrome API: {result}")
    except Exception as e:
        print(f"  Evaluate error: {e}")
```

### Console Error Capture (Dedicated)

```python
all_console = []
page.on("console", lambda m: all_console.append(f"[{m.type}] {m.text}"))
# ... do stuff ...
relevant = [m for m in all_console if any(k in m.lower() for k in ["error","failed","uncaught"])]
print(f"  Relevant console messages: {len(relevant)}")
for m in relevant:
    print(f"    {m[:150]}")
```

## Extension Lookup Table

| Extension | Folder | Root Element | Storage | SW? | Popup? | Key Pages |
|-----------|--------|-------------|---------|-----|--------|-----------|
| TravAlarm | `travAlarm` | `#_tw-w` | `chrome.storage.local`, `localStorage` (`_wpt_*`, `_wpm_*`) | Yes | Yes | All pages |
| Automerchant | `automerchant` | `#_rh-ui` (NPC dialog) | `localStorage` (`_t4na`, `_t4pt`) | No | No | All pages, triggers on NPC/marketplace |
| OasisCalc | `OasisCalc` | `#_o-panel` | `browser.storage.local` (`_od_*`, `_os_*`, `_oc_*`) | No | No | `/karte.php`, `/build.php` (rally) |
| NextSettlementCalc | `NextSettlementCalc` | None (popup-only) | `chrome.storage.local` (`tsp_data_*`, `tsp_servers`, `tsp_last_viewed`) | Yes | Yes | All pages (content scrapes CP) |
| RankTracker | `TravianRankTracker` | None (popup-only) | `chrome.storage.local` (`history_*`, `latest_*`, `serverUrl`) | Yes | Yes | Background fetches `/statistiken.php` |
| Night Mode | `travian_night_mode` | None (injects `<style>`) | `chrome.storage` | No | Yes | All pages |
| LootCalc | `LootCalc` | Injected panel | `chrome.storage` | Yes | No | All pages |
| Lazyboy | `lazyboy` | Recorder UI | `chrome.storage.local` | Yes | Yes | All URLs |
| InactiveOpener | `inactiveOpenerV3` | None | `chrome.storage` | Yes | No | `inactivesearch.it/*`, `/karte.php` |
| OmniView | `OmniView` | Injected totals row | None (activeTab) | No | No | `/village/statistics/*` |
| TodoList | `todolist` | Todo panel | `chrome.storage` | No | No | `/dorf*` |
| Report Opener | `report opener` | None | None | Yes | No | `/report*` |
| Farm List Req. | `Farm List Requirements` | Popup panel | `chrome.storage` | No | Yes | All pages |

## Server Credentials

| Server | URL |
|--------|-----|
| Primary (Arabic x3) | `https://ts30.x3.arabics.travian.com/` |
| Europe (x1) | `https://ts1.x1.europe.travian.com/` |
| Turkey (x3) | `https://alpler.x3.turkey.travian.com/` |

**Email:** `miguelrocha1511@gmail.com`
**Password:** `br7P5JQPB9eE2Za`

Use whichever server the user specifies. Default to the primary if not specified.

## Key Travian Pages

| Path | Description | Active Extensions |
|------|-------------|-------------------|
| `/dorf1.php` | Resource fields | travAlarm, automerchant, night_mode, todolist |
| `/dorf2.php` | Village center | travAlarm, automerchant, night_mode, todolist |
| `/build.php?id=X` | Building (X=slot) | travAlarm, automerchant, OasisCalc (rally) |
| `/karte.php` | Map | OasisCalc, inactiveOpener, travAlarm |
| `/village/statistics/culturepoints` | CP stats | NextSettlementCalc, travAlarm |
| `/village/statistics/overview` | Village overview | OmniView |
| `/statistics/general` | Server rankings + CP graph data | NextSettlementCalc, RankTracker |
| `/messages` | Messages (NOT `nachrichten.php`) | night_mode |
| `/hero` | Hero page | automerchant (hero inventory) |
| `/build.php?id=28` | Marketplace | automerchant (NPC dialog) |
| `/build.php?id=39` | Rally Point | travAlarm (attacks), OasisCalc (prefill) |

## Chrome MV3 Gotchas

1. **`browser` is undefined** — Chrome doesn't have `browser.*`. Extensions need: `const api = globalThis.browser ?? chrome;`. Console error: `ReferenceError: browser is not defined`.

2. **`onMessage` + `return Promise`** — Does NOT work in Chrome MV3. Must use `sendResponse(value); return true;`. Symptom: message handlers return `undefined`.

3. **Service worker state resets** — In-memory variables vanish when SW sleeps. If behavior is intermittent, check state is restored from `chrome.storage` before use.

4. **No `Audio()` in service workers** — Sound must be played via content script relay. If alarms don't sound, check the PLAY_ALARM/STOP_ALARM message chain.

5. **`importScripts` required** — Chrome MV3 allows only one `service_worker` entry. Multiple files need `importScripts("dep.js")` at the top of the entry file.

6. **`display: flex` on `<input>` breaks native spinners** — Setting `display: flex` on `<input type="number">` corrupts the internal shadow DOM layout of the browser's native up/down spinner arrows, causing their click zones to swap (clicking up triggers down). Fix: remove `display: flex` from input elements; use the parent container for flex layout instead.

## Debugging Decision Tree

```
Bug reported for extension X
|
+- Extension not injecting?
|  -> Navigate to target page, check for root element (see lookup table)
|  -> Missing? Check manifest content_scripts.matches, check console errors
|
+- Popup shows wrong/empty data?
|  -> Read chrome.storage -> is content script writing data?
|  -> Read popup DOM -> is popup.js rendering stored data?
|
+- Storage empty or stale?
|  -> Navigate to data-source page, wait 4s, re-read storage
|  -> Check content script's selectors against live DOM
|
+- Timer wrong (Never / oscillating)?
|  -> Check stored velocity/growth/jerk/snap values
|  -> Run timer stability test (15 readings)
|  -> Check if negative jerk is driving velocity negative
|
+- Service worker error?
|  -> Check context.service_workers list
|  -> Evaluate in worker context, look for ReferenceError
|
+- Works sometimes, fails other times?
|  -> Likely SW state reset -> check storage restoration
```

## Conventions

- **Profile dir:** `.chrome_{ext_name}_profile` (under project root, gitignored)
- **Screenshot dir:** `.screenshots/{ext_name}_debug/` (under project root)
- **Script file:** `tests/test_{ext_name}_debug.py`
- **Screenshot naming:** `{NN}_{label}.png` (e.g., `01_login.png`, `02_popup.png`)
- **Clean profile** at script start (`shutil.rmtree`) for reproducible results
- **Keep browser open** 30s at the end for manual inspection
