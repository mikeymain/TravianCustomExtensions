"""Debug: travAlarm — fill all alarm categories and verify height distribution"""
import sys
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
EXT_DIR = BASE_DIR / "extensions" / "travAlarm"
PROFILE_DIR = BASE_DIR / ".chrome_travalarm_profile"
SS_DIR = BASE_DIR / ".screenshots" / "travalarm_heights"

SERVER_URL = "https://alpler.x3.turkey.travian.com/"
EMAIL = "miguelrocha1511@gmail.com"
PASSWORD = "br7P5JQPB9eE2Za"

step = 0

def ss(page, name):
    global step; step += 1
    path = SS_DIR / f"{step:02d}_{name}.png"
    page.screenshot(path=str(path), full_page=True)
    print(f"  [ss] {path.name}")

def ss_widget(page, name):
    global step; step += 1
    path = SS_DIR / f"{step:02d}_{name}.png"
    widget = page.locator("#_tw-w")
    if widget.count() > 0:
        widget.first.screenshot(path=str(path))
        print(f"  [ss] {path.name} (widget)")
    else:
        print(f"  [ss] Widget not found, full page")
        page.screenshot(path=str(path), full_page=True)

def safe_goto(page, url, wait=3000):
    try:
        page.goto(url, wait_until="domcontentloaded", timeout=15000)
        page.wait_for_timeout(wait)
        return True
    except Exception as e:
        print(f"    Nav error: {str(e)[:80]}")
        return False

def read_sections(page):
    try:
        return page.evaluate("""() => {
            const w = document.getElementById('_tw-w');
            if (!w) return { found: false, sections: [] };
            const sections = w.querySelectorAll('.tw-section');
            const data = [];
            sections.forEach(s => {
                const body = s.querySelector('.tw-section-body');
                const cards = body ? body.querySelectorAll('.tw-alarm').length : 0;
                data.push({
                    type: s.dataset.type,
                    collapsed: s.classList.contains('is-collapsed'),
                    cards,
                    maxH: body ? body.style.maxHeight : '',
                    actualH: Math.round(body ? body.getBoundingClientRect().height : 0),
                    scrollH: Math.round(body ? body.scrollHeight : 0),
                });
            });
            return { widgetHeight: Math.round(w.getBoundingClientRect().height), sections: data };
        }""")
    except:
        return { "found": False, "sections": [] }

def print_sections(info, label=""):
    if label: print(f"  {label}")
    print(f"  Widget height: {info.get('widgetHeight', '?')}px | {len(info.get('sections',[]))} sections")
    for s in info.get('sections', []):
        state = "collapsed" if s['collapsed'] else "EXPANDED"
        scrolling = " SCROLL" if s['scrollH'] > s['actualH'] + 2 else ""
        print(f"    {s['type']:12s} | {state:9s} | {s['cards']:2d} cards | maxH={s['maxH'] or 'none':>8s} | actual={s['actualH']:3d}px | scroll={s['scrollH']:3d}px{scrolling}")

def toggle_sections(page, expand_all=False, collapse_all=False, expand_type=None):
    try:
        page.evaluate("""(opts) => {
            document.querySelectorAll('.tw-section').forEach(s => {
                const isCollapsed = s.classList.contains('is-collapsed');
                let click = false;
                if (opts.collapse_all && !isCollapsed) click = true;
                if (opts.expand_all && isCollapsed) click = true;
                if (opts.expand_type === s.dataset.type && isCollapsed) click = true;
                if (click) {
                    const h = s.querySelector('.tw-section-header');
                    if (h) h.dispatchEvent(new MouseEvent('click', { bubbles: false }));
                }
            });
        }""", {"expand_all": expand_all, "collapse_all": collapse_all, "expand_type": expand_type})
        page.wait_for_timeout(500)
    except:
        pass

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

        # ---- VILLAGE LIST ----
        print("\n[2] VILLAGE LIST")
        # Click the village list to expand it, then scrape entries
        page.evaluate("""() => {
            // Try clicking the village list header to expand dropdown
            const header = document.querySelector('.villageList .groupsHeader');
            if (header) header.click();
        }""")
        page.wait_for_timeout(1000)

        # Scrape village entries from the expanded list
        villages = page.evaluate("""() => {
            const seen = new Set();
            const list = [];
            // Look for village entries with data-did or village links
            document.querySelectorAll('.villageList .listEntry, .villageList li').forEach(el => {
                const did = el.getAttribute('data-did') || el.dataset?.did;
                const link = el.querySelector('a');
                let resolvedDid = did;
                if (!resolvedDid && link) {
                    const m = link.href.match(/newdid=(\\d+)/);
                    if (m) resolvedDid = m[1];
                }
                if (!resolvedDid) return;
                if (seen.has(resolvedDid)) return;
                seen.add(resolvedDid);
                const nameEl = el.querySelector('.name');
                const name = nameEl ? nameEl.textContent.trim() : resolvedDid;
                list.push({ did: resolvedDid, name });
            });
            // Fallback: try all a[href*=newdid]
            if (list.length === 0) {
                document.querySelectorAll('a[href*="newdid"]').forEach(a => {
                    const m = a.href.match(/newdid=(\\d+)/);
                    if (!m) return;
                    if (seen.has(m[1])) return;
                    seen.add(m[1]);
                    list.push({ did: m[1], name: a.textContent.trim().substring(0, 20) || m[1] });
                });
            }
            // Last fallback: known village IDs for this account
            if (list.length <= 1) {
                const known = [
                    { did: '48529', name: 'etyou' },
                    { did: '46005', name: 'vadia' },
                    { did: '45998', name: 'porcaa' },
                    { did: '45916', name: 'spaert' },
                ];
                known.forEach(v => {
                    if (!seen.has(v.did)) { seen.add(v.did); list.push(v); }
                });
            }
            return list;
        }""")
        print(f"\n  Unique villages: {len(villages)}")
        for v in villages:
            print(f"    {v['name']} (did={v['did']})")

        # ---- VISIT EACH VILLAGE ----
        print("\n[3] SCANNING ALL VILLAGES")
        SCAN_SLOTS = {19: "Barracks", 20: "Stable", 21: "Workshop", 29: "Town Hall", 39: "Rally Point"}

        for i, v in enumerate(villages):
            did = v['did']
            name = v['name']
            print(f"\n  --- Village {i+1}/{len(villages)}: {name} (did={did}) ---")

            # dorf1
            if not safe_goto(page, f"{SERVER_URL}dorf1.php?newdid={did}"):
                continue
            # Verify we actually switched
            current = page.evaluate("() => document.querySelector('.villageList .active .name')?.textContent?.trim() || '?'")
            print(f"    dorf1 OK (active: {current})")

            # dorf2
            if not safe_goto(page, f"{SERVER_URL}dorf2.php?newdid={did}"):
                continue
            print(f"    dorf2 OK")

            # Training/celebration/rally buildings
            for slot, expected in SCAN_SLOTS.items():
                if not safe_goto(page, f"{SERVER_URL}build.php?newdid={did}&id={slot}", wait=2000):
                    continue
                bname = page.evaluate("""() => {
                    return document.querySelector('.titleInHeader')?.textContent?.trim() ||
                           document.querySelector('.contentNavi .active')?.textContent?.trim() || '?';
                }""")
                print(f"    slot {slot} ({expected}): {bname}")

            # Widget status
            info = read_sections(page)
            cats = [s['type'] for s in info.get('sections', [])]
            total = sum(s['cards'] for s in info.get('sections', []))
            print(f"    >> {total} alarms, {len(cats)} categories: {', '.join(cats)}")

        # ---- FINAL CHECKS ----
        print("\n[4] FINAL WIDGET")
        safe_goto(page, f"{SERVER_URL}dorf1.php", wait=5000)
        info = read_sections(page)
        print_sections(info, "Auto state")
        ss_widget(page, "final_auto")

        print("\n[5] ALL EXPANDED")
        toggle_sections(page, expand_all=True)
        info = read_sections(page)
        print_sections(info)
        ss_widget(page, "all_expanded")

        print("\n[6] SINGLE BIGGEST")
        toggle_sections(page, collapse_all=True)
        page.wait_for_timeout(300)
        info = read_sections(page)
        if info.get('sections'):
            biggest = max(info['sections'], key=lambda s: s['cards'])
            toggle_sections(page, expand_type=biggest['type'])
            info = read_sections(page)
            print_sections(info, f"Only '{biggest['type']}'")
            ss_widget(page, f"single_{biggest['type']}")

        print("\n[7] TWO SECTIONS")
        toggle_sections(page, collapse_all=True)
        page.wait_for_timeout(300)
        sorted_s = sorted(info.get('sections', []), key=lambda s: s['cards'], reverse=True)
        if len(sorted_s) >= 2:
            toggle_sections(page, expand_type=sorted_s[0]['type'])
            toggle_sections(page, expand_type=sorted_s[1]['type'])
            info = read_sections(page)
            print_sections(info, f"'{sorted_s[0]['type']}' + '{sorted_s[1]['type']}'")
            ss_widget(page, "two_expanded")

        print("\n[8] ALL EXPANDED FINAL")
        toggle_sections(page, expand_all=True)
        page.wait_for_timeout(500)
        info = read_sections(page)
        print_sections(info)
        ss_widget(page, "final_all_expanded")
        ss(page, "final_full_page")

        if errors:
            print(f"\n{'='*60}\nERRORS ({len(errors)})\n{'='*60}")
            for e in errors[:20]:
                print(f"  {e[:150]}")

        print("\n[DONE] Browser open 30s")
        page.wait_for_timeout(30000)
        context.close()

if __name__ == "__main__":
    main()
