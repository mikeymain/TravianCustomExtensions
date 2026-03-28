"""Debug: LootCalc — Tippy oasis tooltip unit count injection not appearing"""
import sys
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
EXT_DIR = BASE_DIR / "extensions" / "LootCalc"
PROFILE_DIR = BASE_DIR / ".chrome_lootcalc_profile"
SS_DIR = BASE_DIR / ".screenshots" / "lootcalc_tippy_debug"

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

        page = context.pages[0] if context.pages else context.new_page()
        page.on("pageerror", lambda e: errors.append(f"PAGE_ERROR: {e}"))

        all_console = []
        page.on("console", lambda m: all_console.append(f"[{m.type}] {m.text}"))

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

        # ---- EXTENSION ID ----
        print("\n[2] EXTENSION ID")
        page.wait_for_timeout(2000)
        workers = context.service_workers
        ext_workers = [w for w in workers if "chrome-extension://" in w.url]
        ext_id = None
        if ext_workers:
            ext_id = ext_workers[0].url.split("chrome-extension://")[1].split("/")[0]
        print(f"  ext_id: {ext_id}")
        if not ext_id:
            print("  WARNING: No service worker found — ext may not be loaded")

        # ---- CHROME STORAGE ----
        print("\n[3] CHROME STORAGE (auto unit settings)")
        if ext_id:
            sp = context.new_page()
            sp.goto(f"chrome-extension://{ext_id}/popup.html", wait_until="domcontentloaded")
            sp.wait_for_timeout(2000)
            stored = sp.evaluate("async () => await chrome.storage.local.get(null)")
            sp.close()
            if stored:
                for k, v in stored.items():
                    print(f"  {k}: {str(v)[:200]}")
            else:
                print("  EMPTY — no settings saved yet! User must open overlay and set a default unit.")
        else:
            print("  SKIPPED (no ext_id)")

        # ---- NAVIGATE TO MAP ----
        print("\n[4] NAVIGATE TO MAP (karte.php)")
        page.goto(SERVER_URL + "karte.php", wait_until="domcontentloaded")
        page.wait_for_timeout(5000)
        ss(page, "map")
        print(f"  URL: {page.url}")

        # ---- CHECK CONTENT SCRIPT LOADED ----
        print("\n[5] CONTENT SCRIPT CHECK")
        cs_check = page.evaluate("""() => {
            return {
                // Check if our global variables are available (set by content.js)
                hasAutoUnitName: typeof autoUnitName !== 'undefined',
                hasAutoUnitCap: typeof autoUnitCap !== 'undefined',
                // Can't access module scope vars directly, but we can check for our injected elements
                overlayExists: !!document.getElementById('tlw-overlay'),
                tlwStyleExists: !!document.querySelector('link[href*="styles.css"], style'),
            };
        }""")
        print(f"  {cs_check}")
        # Note: content script vars are in module scope, not window — check another way
        print("  (Note: content.js vars are module-scoped, not on window)")

        # ---- LOOK FOR EXISTING TIPPY ROOTS ----
        print("\n[6] TIPPY ROOTS ON PAGE")
        tippy_check = page.evaluate("""() => {
            const roots = document.querySelectorAll('[data-tippy-root]');
            return {
                count: roots.length,
                roots: Array.from(roots).slice(0, 3).map(r => ({
                    visible: r.style.visibility,
                    hasTlwTip: !!r.dataset.tlwTip,
                    hasCarryImg: !!r.querySelector('img.carry'),
                    hasTlwTipLine: !!r.querySelector('.tlw-tip-line'),
                    innerHTML: r.innerHTML.substring(0, 300),
                }))
            };
        }""")
        print(f"  Tippy roots found: {tippy_check['count']}")
        for i, r in enumerate(tippy_check.get('roots', [])):
            print(f"  Root {i}: visible={r['visible']}, tlwTip={r['hasTlwTip']}, carry={r['hasCarryImg']}, tlwLine={r['hasTlwTipLine']}")
            print(f"    HTML: {r['innerHTML'][:200]}")

        # ---- HOVER AN OASIS ----
        print("\n[7] HOVER OASIS — looking for oasis tiles on map")
        page.wait_for_timeout(2000)

        # Try to find an oasis tile on the map to hover
        oasis_found = page.evaluate("""() => {
            // Travian map uses <area> tags or <div> with title containing "Oasis"
            const areas = Array.from(document.querySelectorAll('area, [data-did]')).slice(0, 20);
            return areas.map(a => ({
                tag: a.tagName,
                title: (a.title || a.dataset.did || '').substring(0, 80),
                href: (a.href || '').substring(0, 80),
            }));
        }""")
        print(f"  Map elements found: {len(oasis_found)}")
        for el in oasis_found[:5]:
            print(f"    {el}")

        # Try hovering the center of the map canvas to trigger tooltip
        try:
            map_canvas = page.locator('#mapContainer, #map, canvas, #heromap').first
            if map_canvas.is_visible():
                bb = map_canvas.bounding_box()
                if bb:
                    cx, cy = bb['x'] + bb['width']/2, bb['y'] + bb['height']/2
                    print(f"  Hovering map center at ({cx:.0f}, {cy:.0f})")
                    page.mouse.move(cx, cy)
                    page.wait_for_timeout(2000)
                    ss(page, "map_hover_center")
        except Exception as e:
            print(f"  Could not hover map: {e}")

        # Check for tippy roots after hover
        print("\n[8] TIPPY ROOTS AFTER HOVER")
        tippy_after = page.evaluate("""() => {
            const roots = document.querySelectorAll('[data-tippy-root]');
            return {
                count: roots.length,
                visible: Array.from(roots).filter(r => r.style.visibility === 'visible').length,
                withCarry: Array.from(roots).filter(r => !!r.querySelector('img.carry')).length,
                withTlwLine: Array.from(roots).filter(r => !!r.querySelector('.tlw-tip-line')).length,
                rootDetails: Array.from(roots).slice(0, 5).map(r => ({
                    vis: r.style.visibility,
                    hasTlwTip: !!r.dataset.tlwTip,
                    hasCarry: !!r.querySelector('img.carry'),
                    hasTlwLine: !!r.querySelector('.tlw-tip-line'),
                    textContent: r.textContent?.trim()?.substring(0, 150) || '',
                    innerHTML: r.innerHTML?.substring(0, 400) || '',
                }))
            };
        }""")
        print(f"  Tippy roots: {tippy_after['count']}, visible: {tippy_after['visible']}, with carry: {tippy_after['withCarry']}, with tlw-tip-line: {tippy_after['withTlwLine']}")
        for i, r in enumerate(tippy_after.get('rootDetails', [])):
            print(f"  Root {i}: vis={r['vis']}, tlwTip={r['hasTlwTip']}, carry={r['hasCarry']}, tlwLine={r['hasTlwLine']}")
            print(f"    Text: {r['textContent']}")
            if r['innerHTML']:
                print(f"    HTML: {r['innerHTML'][:300]}")

        # ---- INJECT TEST PROBE ----
        # Directly test the parsing logic with a fake tippy root
        print("\n[9] PARSING PROBE — inject fake tippy root and test manually")
        probe_result = page.evaluate("""() => {
            // Check if injectTippyUnitCount is accessible
            // (it's module-scoped so we can't call it directly)
            // Instead, check what storage has and simulate the parsing
            return new Promise(resolve => {
                chrome.storage.local.get(null, (stored) => {
                    const serverID = window.location.hostname;
                    const autoUnit = stored['tlw_auto_unit_' + serverID];
                    const autoEnabled = stored['tlw_auto_enabled_' + serverID];
                    const tribe = stored['tlw_tribe_' + serverID];

                    // Check existing tippy roots
                    const roots = document.querySelectorAll('[data-tippy-root]');
                    const carryImgs = document.querySelectorAll('img.carry');

                    resolve({
                        serverID,
                        autoUnit,
                        autoEnabled,
                        tribe,
                        tippyRoots: roots.length,
                        carryImgs: carryImgs.length,
                        storageKeys: Object.keys(stored).filter(k => k.startsWith('tlw_')),
                        allStorage: JSON.stringify(stored).substring(0, 500),
                    });
                });
            });
        }""")
        print(f"  serverID: {probe_result.get('serverID')}")
        print(f"  autoUnit from storage: {probe_result.get('autoUnit')} (None = not set!)")
        print(f"  autoEnabled: {probe_result.get('autoEnabled')}")
        print(f"  tribe: {probe_result.get('tribe')}")
        print(f"  tippyRoots on page: {probe_result.get('tippyRoots')}")
        print(f"  img.carry on page: {probe_result.get('carryImgs')}")
        print(f"  tlw_ storage keys: {probe_result.get('storageKeys')}")
        print(f"  all storage: {probe_result.get('allStorage')}")

        # ---- SCREENSHOT OF MAP WITH TOOLTIP IF POSSIBLE ----
        ss(page, "map_final")

        # ---- CONSOLE ERRORS ----
        relevant = [m for m in all_console if any(k in m.lower() for k in ["error", "failed", "uncaught", "tlw", "loot", "tippy"])]
        print(f"\n[10] RELEVANT CONSOLE MESSAGES ({len(relevant)} of {len(all_console)})")
        for m in relevant[:20]:
            print(f"  {m[:200]}")
        if not relevant:
            print("  (none)")

        # ---- ERRORS ----
        if errors:
            print(f"\n{'='*60}\nPAGE ERRORS ({len(errors)})\n{'='*60}")
            for e in errors:
                print(f"  {e}")

        print("\n[DONE] Browser open 60s — hover an oasis tile to see if tooltip appears")
        print("       Watch for [TLW Debug] messages in console if debug mode is on")
        page.wait_for_timeout(60000)
        context.close()

if __name__ == "__main__":
    main()
