"""Quick check: did Travian.api get wrapped and did extension catch any tiles?"""
import sys, json
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
EXT_DIR = BASE_DIR / "extensions" / "OasisCalc"
PROFILE_DIR = BASE_DIR / ".chrome_oasiscalc_ext_profile"
SERVER_URL = "https://cw2.x2.international.travian.com/"

console_msgs = []
oasis_count = 0

def run():
    global oasis_count
    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(
            str(PROFILE_DIR), headless=False,
            viewport={"width": 1400, "height": 900},
            args=[f"--load-extension={EXT_DIR}",
                  f"--disable-extensions-except={EXT_DIR}",
                  "--no-first-run"],
        )
        page = ctx.new_page()

        def on_console(msg):
            console_msgs.append(f"[{msg.type}] {msg.text}")
            if any(k in msg.text for k in ["OC", "oasis", "wrap", "error", "CSP", "Refused"]):
                print(f"  [console] {msg.text[:200]}")

        def on_response(resp):
            global oasis_count
            if "api/v1/map/position" in resp.url:
                try:
                    body = resp.json()
                    tiles = None
                    def find_tiles(o):
                        if isinstance(o, list) and o and isinstance(o[0], dict) and "position" in o[0]:
                            return o
                        if isinstance(o, dict):
                            for k in ["tiles","data","response"]:
                                r = find_tiles(o.get(k)) if k in o else None
                                if r: return r
                        return None
                    tiles = find_tiles(body)
                    if tiles:
                        oa = [t for t in tiles if "{k.fo}" in str(t.get("title",""))]
                        oasis_count += len(oa)
                        print(f"  [net] {len(tiles)} tiles, {len(oa)} oases (running total: {oasis_count})")
                except: pass

        page.on("console", on_console)
        page.on("response", on_response)

        print("Navigating to map...")
        page.goto(SERVER_URL + "karte.php", wait_until="domcontentloaded", timeout=20000)
        page.wait_for_timeout(8000)  # wait for map to fully load + extension init
        print("Pan the map for 20 seconds...")
        page.wait_for_timeout(20000)

        # Check wrap status
        result = page.evaluate("""() => ({
            isWrapped: !!(window.Travian && window.Travian.api && window.Travian.api._ocWrapped),
            ocKeysSet: !!(window.__ocTd),
            ocTd: window.__ocTd || 'NOT SET',
            status: (document.getElementById('_vpstatus') || {}).textContent || 'no panel',
            coverage: (document.getElementById('_vpcoverage') || {}).textContent || 'no coverage el',
        })""")

        print(f"\n=== WRAP STATUS ===")
        for k, v in result.items():
            print(f"  {k}: {v}")

        print(f"\n=== NETWORK: {oasis_count} total oasis tiles seen ===")
        print(f"\nAll console messages:")
        for m in console_msgs:
            print(f"  {m[:200]}")

        page.wait_for_timeout(2000)
        ctx.close()

if __name__ == "__main__":
    run()
