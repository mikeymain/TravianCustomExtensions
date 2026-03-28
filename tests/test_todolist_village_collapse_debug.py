"""Debug: todolist — per-village collapse state not working"""
import sys
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
EXT_DIR = BASE_DIR / "extensions" / "todolist"
PROFILE_DIR = BASE_DIR / ".chrome_todolist_profile"
SS_DIR = BASE_DIR / ".screenshots" / "todolist_debug"

SERVER_URL = "https://cw2.x2.international.travian.com/"
EMAIL = "miguelrocha1511@gmail.com"
PASSWORD = "br7P5JQPB9eE2Za"

step = 0

def ss(page, name):
    global step; step += 1
    path = SS_DIR / f"{step:02d}_{name}.png"
    page.screenshot(path=str(path), full_page=True)
    print(f"  [ss] {path.name}")

def read_storage(context, ext_id):
    sp = context.new_page()
    sp.goto(f"chrome-extension://{ext_id}/popup.html", wait_until="domcontentloaded")
    sp.wait_for_timeout(1000)
    stored = sp.evaluate("async () => await chrome.storage.local.get(null)")
    sp.close()
    return stored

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
        ss(page, "after_login")
        print(f"  URL after login: {page.url}")

        # ---- GET EXTENSION ID ----
        print("\n[2] EXTENSION ID")
        page.wait_for_timeout(2000)
        workers = context.service_workers
        ext_workers = [w for w in workers if "chrome-extension://" in w.url]
        ext_id = None
        if ext_workers:
            ext_id = ext_workers[0].url.split("chrome-extension://")[1].split("/")[0]
        # fallback: get from background pages
        if not ext_id:
            for bg in context.background_pages:
                if "chrome-extension://" in bg.url:
                    ext_id = bg.url.split("chrome-extension://")[1].split("/")[0]
                    break
        # fallback: navigate to extensions page
        if not ext_id:
            ext_page = context.new_page()
            ext_page.goto("chrome://extensions/", wait_until="domcontentloaded")
            ext_page.wait_for_timeout(2000)
            ext_id = ext_page.evaluate("""() => {
                const m = document.documentElement.innerHTML.match(/chrome-extension:\\/\\/([a-z]{32})\\/popup\\.html/);
                return m ? m[1] : null;
            }""")
            ext_page.close()
        print(f"  ext_id: {ext_id}")

        # ---- CHECK WIDGET ON DORF1 ----
        print("\n[3] DORF1 — widget detection + village ID")
        page.goto(SERVER_URL + "dorf1.php", wait_until="domcontentloaded")
        page.wait_for_timeout(4000)
        ss(page, "dorf1_initial")

        widget_info = page.evaluate("""() => {
            const host = document.getElementById('travian-todo-root');
            if (!host) return { found: false };
            const shadow = host.shadowRoot;
            const title = shadow?.getElementById('village-title')?.textContent || 'N/A';
            const body = shadow?.getElementById('list-body');
            const isCollapsed = body ? body.classList.contains('hidden') : null;
            return { found: true, title, isCollapsed, display: host.style.display };
        }""")
        print(f"  Widget: {widget_info}")

        # Check URL for newdid
        url_info = page.evaluate("""() => ({
            url: location.href,
            newdid: new URLSearchParams(location.search).get('newdid'),
        })""")
        print(f"  URL info: {url_info}")

        # Check sidebar selectors
        sidebar_info = page.evaluate("""() => {
            const villageList = document.querySelector('.villageList');
            const sidebarBox = document.querySelector('#sidebarBoxVillagelist');
            const active1 = document.querySelector('.villageList .listEntry.active');
            const active2 = document.querySelector('#sidebarBoxVillagelist .active');
            const activeLink = (active1 || active2)?.querySelector('a');
            const newdidFromLink = activeLink?.href?.match(/newdid=(\\d+)/)?.[1];
            const villageName = (active1 || active2)?.querySelector('.name')?.textContent?.trim();

            // List all village entries
            const entries = Array.from(document.querySelectorAll('.villageList .listEntry, #sidebarBoxVillagelist .listEntry, #sidebarBoxVillagelist li'))
                .slice(0, 10)
                .map(el => ({
                    cls: el.className.substring(0, 60),
                    href: el.querySelector('a')?.href?.substring(0, 80) || '',
                    name: el.querySelector('.name')?.textContent?.trim() || el.textContent?.trim()?.substring(0, 30),
                }));

            return {
                hasVillageList: !!villageList,
                hasSidebarBox: !!sidebarBox,
                activeNodeFound: !!(active1 || active2),
                newdidFromLink,
                villageName,
                entries,
            };
        }""")
        print(f"  Sidebar: hasVillageList={sidebar_info['hasVillageList']}, hasSidebarBox={sidebar_info['hasSidebarBox']}")
        print(f"  Active node found: {sidebar_info['activeNodeFound']}")
        print(f"  Village from link: id={sidebar_info['newdidFromLink']}, name={sidebar_info['villageName']}")
        print(f"  Village entries ({len(sidebar_info['entries'])}):")
        for e in sidebar_info['entries']:
            print(f"    cls='{e['cls']}' href='{e['href']}' name='{e['name']}'")

        # Read storage before any collapse
        if ext_id:
            stored = read_storage(context, ext_id)
            print(f"  Storage before collapse: {stored.get('travianTodoUI', 'NOT SET')}")

        # ---- COLLAPSE VILLAGE A ----
        print("\n[4] COLLAPSE village A widget")
        collapsed = page.evaluate("""() => {
            const host = document.getElementById('travian-todo-root');
            if (!host) return 'no host';
            const shadow = host.shadowRoot;
            const btn = shadow?.getElementById('toggle-btn');
            if (!btn) return 'no toggle-btn';
            btn.click();
            const body = shadow?.getElementById('list-body');
            return body?.classList.contains('hidden') ? 'collapsed' : 'expanded';
        }""")
        print(f"  After click: {collapsed}")
        page.wait_for_timeout(1000)  # wait for async persist

        if ext_id:
            stored = read_storage(context, ext_id)
            ui_state = stored.get('travianTodoUI', {})
            print(f"  Storage after collapse: {ui_state}")
            print(f"  collapsedByVillage: {ui_state.get('collapsedByVillage', 'NOT SET')}")

        ss(page, "village_a_collapsed")

        # ---- FIND SECOND VILLAGE LINK ----
        print("\n[5] FIND second village and navigate")
        second_village = page.evaluate("""() => {
            // Try various selectors for village list entries
            const selectors = [
                '.villageList .listEntry:not(.active) a',
                '#sidebarBoxVillagelist .listEntry:not(.active) a',
                '#sidebarBoxVillagelist li:not(.active) a',
                '.villList li:not(.active) a',
            ];
            for (const sel of selectors) {
                const link = document.querySelector(sel);
                if (link && link.href) return { href: link.href, text: link.textContent?.trim()?.substring(0, 40) };
            }
            return null;
        }""")
        print(f"  Second village link: {second_village}")

        if second_village:
            second_url = second_village['href']
            print(f"  Navigating to: {second_url}")

            # Check if it's a full reload or soft nav
            nav_type = "unknown"
            prev_url = page.url

            page.goto(second_url, wait_until="domcontentloaded")
            page.wait_for_timeout(4000)

            new_url = page.url
            nav_type = "full_reload" if new_url != prev_url else "same_url"
            print(f"  Nav type: {nav_type} | new URL: {new_url}")

            ss(page, "village_b")

            widget_b = page.evaluate("""() => {
                const host = document.getElementById('travian-todo-root');
                if (!host) return { found: false };
                const shadow = host.shadowRoot;
                const title = shadow?.getElementById('village-title')?.textContent || 'N/A';
                const body = shadow?.getElementById('list-body');
                const isCollapsed = body ? body.classList.contains('hidden') : null;
                return { found: true, title, isCollapsed, display: host.style.display };
            }""")
            print(f"  Widget on village B: {widget_b}")

            url_b = page.evaluate("""() => ({
                url: location.href,
                newdid: new URLSearchParams(location.search).get('newdid'),
            })""")
            print(f"  URL on village B: {url_b}")

            if ext_id:
                stored = read_storage(context, ext_id)
                ui_state = stored.get('travianTodoUI', {})
                print(f"  Storage on village B: {ui_state}")
                print(f"  collapsedByVillage: {ui_state.get('collapsedByVillage', 'NOT SET')}")
        else:
            print("  No second village found — single village account?")
            print("  Checking all possible village selectors:")
            all_sel = page.evaluate("""() => {
                const results = {};
                const selectors = ['.villageList', '#sidebarBoxVillagelist', '.villList', '#villagelist'];
                for (const s of selectors) {
                    const el = document.querySelector(s);
                    results[s] = el ? el.innerHTML.substring(0, 300) : null;
                }
                return results;
            }""")
            for k, v in all_sel.items():
                if v:
                    print(f"  {k}: {v[:200]}")

        # ---- CONSOLE ERRORS ----
        relevant = [m for m in all_console if any(k in m.lower() for k in ["error", "failed", "uncaught", "todo"])]
        if relevant:
            print(f"\n[6] CONSOLE MESSAGES ({len(relevant)})")
            for m in relevant[:20]:
                print(f"  {m[:200]}")

        if errors:
            print(f"\nPAGE ERRORS ({len(errors)})")
            for e in errors:
                print(f"  {e}")

        print("\n[DONE] Browser open 30s for inspection")
        page.wait_for_timeout(30000)
        context.close()

if __name__ == "__main__":
    main()
