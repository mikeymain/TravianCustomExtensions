"""Debug: todolist — inspect sidebar DOM for village identifiers"""
import sys
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
EXT_DIR = BASE_DIR / "extensions" / "todolist"
PROFILE_DIR = BASE_DIR / ".chrome_todolist_profile"
SS_DIR = BASE_DIR / ".screenshots" / "todolist_sidebar"

SERVER_URL = "https://cw2.x2.international.travian.com/"

step = 0

def ss(page, name):
    global step; step += 1
    path = SS_DIR / f"{step:02d}_{name}.png"
    page.screenshot(path=str(path), full_page=True)
    print(f"  [ss] {path.name}")

def main():
    if PROFILE_DIR.exists():
        shutil.rmtree(PROFILE_DIR)
    SS_DIR.mkdir(parents=True, exist_ok=True)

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

        # Already logged in from previous profile? Go straight to dorf1
        page.goto(SERVER_URL + "dorf1.php", wait_until="domcontentloaded")
        page.wait_for_timeout(5000)

        if "login" in page.url or "dorf" not in page.url:
            from playwright.sync_api import TimeoutError as PWTimeout
            EMAIL = "miguelrocha1511@gmail.com"
            PASSWORD = "br7P5JQPB9eE2Za"
            try:
                page.locator('input[name="email"], input[name="name"], input[type="email"]').first.fill(EMAIL)
                page.locator('input[name="password"], input[type="password"]').first.fill(PASSWORD)
                page.locator('button[type="submit"], input[type="submit"]').first.click()
                page.wait_for_timeout(5000)
                page.goto(SERVER_URL + "dorf1.php", wait_until="domcontentloaded")
                page.wait_for_timeout(4000)
            except Exception as e:
                print(f"Login error: {e}")
                context.close()
                return

        print("[1] FULL SIDEBAR HTML of active entry")
        sidebar_html = page.evaluate("""() => {
            const active = document.querySelector('.villageList .listEntry.active');
            return active ? active.outerHTML : 'NOT FOUND';
        }""")
        print(f"  Active entry HTML:\n{sidebar_html[:2000]}")

        print("\n[2] ALL village entries — full outerHTML")
        all_entries = page.evaluate("""() => {
            return Array.from(document.querySelectorAll('.villageList .listEntry.village'))
                .map(el => el.outerHTML.substring(0, 600));
        }""")
        for i, html in enumerate(all_entries):
            print(f"  Entry {i}:\n{html}\n")

        print("\n[3] data-* attributes on entries")
        data_attrs = page.evaluate("""() => {
            return Array.from(document.querySelectorAll('.villageList .listEntry.village'))
                .map(el => {
                    const attrs = {};
                    for (const attr of el.attributes) attrs[attr.name] = attr.value;
                    const a = el.querySelector('a');
                    const aAttrs = {};
                    if (a) for (const attr of a.attributes) aAttrs[attr.name] = attr.value;
                    return { tag: attrs, link: aAttrs, text: el.textContent.trim().substring(0, 80) };
                });
        }""")
        for e in data_attrs:
            print(f"  tag attrs: {e['tag']}")
            print(f"  link attrs: {e['link']}")
            print(f"  text: {e['text']}")
            print()

        print("\n[4] Travian JS globals — look for village ID")
        js_globals = page.evaluate("""() => {
            const result = {};
            // Common Travian globals
            const keys = ['Travian', 'TravianDefaults', 'village', 'villageId', 'did', 'newdid',
                         'currentVillage', 'Game', 'game', 'SERVER_INFO', 'TravianGame'];
            for (const k of keys) {
                if (window[k] !== undefined) {
                    try { result[k] = JSON.stringify(window[k]).substring(0, 200); }
                    catch { result[k] = typeof window[k]; }
                }
            }
            return result;
        }""")
        print(f"  JS globals: {js_globals}")

        print("\n[5] Page HTML — search for village ID patterns")
        patterns = page.evaluate("""() => {
            const html = document.documentElement.innerHTML;
            const results = {};
            // Look for newdid in any form
            const newdidMatches = html.match(/newdid['":\\s=]+(\d+)/g);
            results.newdid_occurrences = newdidMatches ? newdidMatches.slice(0, 10) : [];
            // Look for did= patterns
            const didMatches = html.match(/['"\\s]did['":\\s=]+(\d+)/g);
            results.did_occurrences = didMatches ? didMatches.slice(0, 10) : [];
            // Look for villageId
            const vidMatches = html.match(/villageId['":\\s=]+(\d+)/g);
            results.villageId_occurrences = vidMatches ? vidMatches.slice(0, 10) : [];
            return results;
        }""")
        print(f"  newdid occurrences: {patterns['newdid_occurrences']}")
        print(f"  did occurrences: {patterns['did_occurrences']}")
        print(f"  villageId occurrences: {patterns['villageId_occurrences']}")

        ss(page, "sidebar")

        print("\n[DONE] Browser open 30s for inspection")
        page.wait_for_timeout(30000)
        context.close()

if __name__ == "__main__":
    main()
