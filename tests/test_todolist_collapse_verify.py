"""Verify: todolist — per-village collapse now uses data-did correctly"""
import sys
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
EXT_DIR = BASE_DIR / "extensions" / "todolist"
PROFILE_DIR = BASE_DIR / ".chrome_todolist_profile"
SS_DIR = BASE_DIR / ".screenshots" / "todolist_verify"

SERVER_URL = "https://cw2.x2.international.travian.com/"
EMAIL = "miguelrocha1511@gmail.com"
PASSWORD = "br7P5JQPB9eE2Za"

step = 0
def ss(page, name):
    global step; step += 1
    path = SS_DIR / f"{step:02d}_{name}.png"
    page.screenshot(path=str(path), full_page=True)
    print(f"  [ss] {path.name}")

def get_widget_state(page):
    return page.evaluate("""() => {
        const host = document.getElementById('travian-todo-root');
        if (!host) return { found: false };
        const shadow = host.shadowRoot;
        const title = shadow?.getElementById('village-title')?.textContent || 'N/A';
        const body = shadow?.getElementById('list-body');
        return { found: true, title, isCollapsed: body?.classList.contains('hidden') };
    }""")

def get_active_village(page):
    return page.evaluate("""() => {
        const node = document.querySelector('.villageList .listEntry.active');
        return { did: node?.dataset?.did, name: node?.querySelector('.name')?.textContent?.trim() };
    }""")

def click_village(page, did):
    """Click a non-active village entry by data-did."""
    page.evaluate(f"""() => {{
        const entry = document.querySelector('.villageList .listEntry.village[data-did="{did}"]:not(.active)');
        const link = entry?.querySelector('a');
        if (link) link.click();
    }}""")
    page.wait_for_timeout(2000)

def get_ext_id(context):
    for w in context.service_workers:
        if "chrome-extension://" in w.url:
            return w.url.split("chrome-extension://")[1].split("/")[0]
    for bg in context.background_pages:
        if "chrome-extension://" in bg.url:
            return bg.url.split("chrome-extension://")[1].split("/")[0]
    return None

def read_storage(context, ext_id):
    sp = context.new_page()
    sp.goto(f"chrome-extension://{ext_id}/popup.html", wait_until="domcontentloaded")
    sp.wait_for_timeout(500)
    stored = sp.evaluate("async () => await chrome.storage.local.get(null)")
    sp.close()
    return stored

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

        # Login
        page.goto(SERVER_URL + "dorf1.php", wait_until="domcontentloaded")
        page.wait_for_timeout(3000)
        if "dorf" not in page.url:
            page.locator('input[name="email"], input[name="name"], input[type="email"]').first.fill(EMAIL)
            page.locator('input[name="password"], input[type="password"]').first.fill(PASSWORD)
            page.locator('button[type="submit"], input[type="submit"]').first.click()
            page.wait_for_timeout(5000)
            page.goto(SERVER_URL + "dorf1.php", wait_until="domcontentloaded")
            page.wait_for_timeout(3000)

        ext_id = get_ext_id(context)
        print(f"ext_id: {ext_id}")

        # Step 1: Village A state
        print("\n[1] Village A initial state")
        village_a = get_active_village(page)
        widget_a = get_widget_state(page)
        print(f"  Village A: {village_a}")
        print(f"  Widget: title={widget_a['title']}, collapsed={widget_a['isCollapsed']}")
        ss(page, "village_a_initial")

        # Step 2: Get village B did
        all_villages = page.evaluate("""() =>
            Array.from(document.querySelectorAll('.villageList .listEntry.village'))
                .map(el => ({ did: el.dataset.did, name: el.querySelector('.name')?.textContent?.trim(), active: el.classList.contains('active') }))
        """)
        print(f"\n  All villages: {all_villages}")
        other_villages = [v for v in all_villages if not v['active']]
        if not other_villages:
            print("  Only one village — cannot test per-village collapse")
            context.close()
            return
        village_b_did = other_villages[0]['did']
        print(f"  Will use village B: {other_villages[0]}")

        # Step 3: Collapse village A
        print("\n[2] Collapse village A")
        page.evaluate("""() => {
            const shadow = document.getElementById('travian-todo-root')?.shadowRoot;
            shadow?.getElementById('toggle-btn')?.click();
        }""")
        page.wait_for_timeout(1000)
        widget_a2 = get_widget_state(page)
        print(f"  After collapse: {widget_a2}")
        ss(page, "village_a_collapsed")

        if ext_id:
            stored = read_storage(context, ext_id)
            print(f"  Storage: {stored.get('travianTodoUI', {})}")

        # Step 4: Switch to village B
        print(f"\n[3] Switch to village B (did={village_b_did})")
        click_village(page, village_b_did)
        village_now = get_active_village(page)
        widget_b = get_widget_state(page)
        print(f"  Active village now: {village_now}")
        print(f"  Widget B: title={widget_b['title']}, collapsed={widget_b['isCollapsed']}")
        ss(page, "village_b")

        # Step 5: Check — village B should NOT be collapsed
        if widget_b['isCollapsed']:
            print("\n  ❌ FAIL: Village B is collapsed — bug still present")
        else:
            print("\n  ✅ PASS: Village B is expanded (independent from A)")

        # Step 6: Collapse village B too
        print("\n[4] Collapse village B independently")
        page.evaluate("""() => {
            const shadow = document.getElementById('travian-todo-root')?.shadowRoot;
            shadow?.getElementById('toggle-btn')?.click();
        }""")
        page.wait_for_timeout(1000)
        widget_b2 = get_widget_state(page)
        print(f"  Village B now: collapsed={widget_b2['isCollapsed']}")

        if ext_id:
            stored = read_storage(context, ext_id)
            ui = stored.get('travianTodoUI', {})
            print(f"  collapsedByVillage: {ui.get('collapsedByVillage', 'NOT SET')}")

        # Step 7: Switch back to village A — should still be collapsed
        print(f"\n[5] Switch back to village A (did={village_a['did']})")
        click_village(page, village_a['did'])
        page.wait_for_timeout(1500)
        village_back = get_active_village(page)
        widget_a3 = get_widget_state(page)
        print(f"  Active village: {village_back}")
        print(f"  Widget A: title={widget_a3['title']}, collapsed={widget_a3['isCollapsed']}")
        ss(page, "village_a_restored")

        if widget_a3['isCollapsed']:
            print("  ✅ PASS: Village A is still collapsed after returning")
        else:
            print("  ❌ FAIL: Village A lost its collapsed state")

        print("\n[DONE] Browser open 20s for inspection")
        page.wait_for_timeout(20000)
        context.close()

if __name__ == "__main__":
    main()
