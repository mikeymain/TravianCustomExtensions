"""Debug OasisCalc passive tile interception.

Loads the extension, navigates to the map page, then:
1. Checks if Travian.api was successfully wrapped
2. Captures console messages from the extension
3. Manually triggers a pan and checks if _EVT_TD fires
4. Dumps a raw tile sample to see what oasis tiles look like
"""
import sys
import json
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
EXT_DIR = BASE_DIR / "extensions" / "OasisCalc"
PROFILE_DIR = BASE_DIR / ".chrome_oasiscalc_ext_profile"
SS_DIR = BASE_DIR / ".screenshots" / "oasiscalc_debug"
SERVER_URL = "https://cw2.x2.international.travian.com/"
EMAIL = "miguelrocha1511@gmail.com"
PASSWORD = "br7P5JQPB9eE2Za"


def safe_goto(page, url, wait=3000):
    try:
        page.goto(url, wait_until="domcontentloaded", timeout=15000)
        page.wait_for_timeout(wait)
    except Exception as e:
        print(f"  [warn] goto {url}: {e}")
        page.wait_for_timeout(wait)


def login(page):
    safe_goto(page, SERVER_URL)
    if "/dorf" in page.url:
        print("  Already logged in!")
        return True
    try:
        name_input = page.locator('input[name="name"]')
        if name_input.count() > 0:
            name_input.fill(EMAIL)
            page.locator('input[name="password"]').fill(PASSWORD)
            page.locator('button[type="submit"]').click()
            page.wait_for_timeout(4000)
            return True
    except Exception as e:
        print(f"  Login error: {e}")
    return False


def run():
    SS_DIR.mkdir(parents=True, exist_ok=True)
    console_msgs = []
    network_responses = []

    with sync_playwright() as pw:
        # Load extension
        context = pw.chromium.launch_persistent_context(
            str(PROFILE_DIR),
            headless=False,
            viewport={"width": 1400, "height": 900},
            args=[
                f"--load-extension={EXT_DIR}",
                f"--disable-extensions-except={EXT_DIR}",
                "--no-first-run",
                "--disable-blink-features=AutomationControlled",
            ],
        )
        page = context.new_page()

        # Capture console messages
        def on_console(msg):
            text = msg.text
            console_msgs.append(f"[{msg.type}] {text}")
            if any(k in text.lower() for k in ["oasis", "tile", "cover", "intercept", "wrap", "evttd", "_et", "map", "error", "fail"]):
                print(f"  [console] {text[:200]}")

        page.on("console", on_console)

        # Capture network
        def on_response(resp):
            if "api/v1/map/position" in resp.url:
                try:
                    body = resp.json()
                    tiles = None
                    if isinstance(body, dict):
                        for k in ["tiles", "data", "response"]:
                            if k in body and isinstance(body[k], list):
                                tiles = body[k]
                                break
                            elif k in body and isinstance(body[k], dict):
                                for k2 in ["tiles", "data", "response"]:
                                    if k2 in body[k] and isinstance(body[k][k2], list):
                                        tiles = body[k][k2]
                                        break
                    if tiles:
                        oasis_tiles = [t for t in tiles if "{k.fo}" in str(t.get("title", ""))]
                        network_responses.append({
                            "url": resp.url,
                            "tile_count": len(tiles),
                            "oasis_count": len(oasis_tiles),
                            "oasis_samples": oasis_tiles[:2],
                            "non_oasis_sample": next((t for t in tiles if "{k.fo}" not in str(t.get("title", ""))), None),
                        })
                        print(f"  [net] map/position → {len(tiles)} tiles, {len(oasis_tiles)} oases")
                        if oasis_tiles:
                            print(f"    oasis sample: {json.dumps(oasis_tiles[0], default=str)[:400]}")
                except Exception as e:
                    print(f"  [net] parse error: {e}")

        page.on("response", on_response)

        if not login(page):
            print("LOGIN FAILED")
            context.close()
            return

        print("\n=== Navigating to map ===")
        safe_goto(page, SERVER_URL + "karte.php", wait=6000)
        page.screenshot(path=str(SS_DIR / "01_map_loaded.png"))

        # Wait for map to fully load (extra buffer for redirect/login)
        page.wait_for_timeout(3000)

        # Check if the extension panel is present
        try:
            panel = page.locator("#_vppanel")
            print(f"\nExtension panel present: {panel.count() > 0}")
        except Exception as e:
            print(f"\n  Panel check failed: {e}")

        # Check if Travian.api was wrapped (run in page context)
        print("\n=== Checking Travian.api wrapper ===")
        try:
            api_check = page.evaluate("""() => {
                try {
                    const src = Travian.api.toString();
                    return {
                        length: src.length,
                        snippet: src.substring(0, 300),
                        isWrapped: !!Travian.api._ocWrapped,
                        ocKeysSet: !!(window.__ocTd && window.__ocEi && window.__ocEo),
                        ocTd: window.__ocTd || 'not set',
                    };
                } catch(e) {
                    return { error: e.message };
                }
            }""")
            print(f"  Travian.api check: {json.dumps(api_check, default=str)[:500]}")
        except Exception as e:
            print(f"  api_check failed: {e}")

        # Check if the extension's event channels are defined
        print("\n=== Checking extension event channels ===")
        ext_check = page.evaluate("""() => {
            // Check for _vppanel (extension UI)
            const panel = document.getElementById('_vppanel');
            // Check window for any _et* variables (they're in content script scope, not page scope)
            return {
                panelFound: !!panel,
                panelHTML: panel ? panel.outerHTML.substring(0, 200) : null,
            };
        }""")
        print(f"  {json.dumps(ext_check, default=str)}")

        # Manually fire a map pan and watch for 20 seconds
        print("\n=== Waiting 30s — please pan the map ===")
        print("  Watching for oasis tiles in network responses...")
        page.wait_for_timeout(30000)

        # After panning, check what the extension captured
        print("\n=== Extension state after panning ===")
        ext_state = page.evaluate("""() => {
            // Access content script globals via the extension panel
            // Content script globals aren't accessible from page context,
            // but we can check DOM state
            const status = document.getElementById('_vpstatus');
            const coverage = document.getElementById('_vpcoverage');
            const results = document.getElementById('_vpresults-container');
            return {
                status: status ? status.textContent : 'not found',
                coverage: coverage ? coverage.textContent : 'not found',
                resultsHTML: results ? results.innerHTML.substring(0, 500) : 'not found',
            };
        }""")
        print(f"  Status: {ext_state.get('status')}")
        print(f"  Coverage: {ext_state.get('coverage')}")
        print(f"  Results: {ext_state.get('resultsHTML', '')[:300]}")

        page.screenshot(path=str(SS_DIR / "02_after_pan.png"))

        # Save results
        results = {
            "network_responses": network_responses,
            "console_msgs": console_msgs,
        }
        out = SS_DIR / "debug_results.json"
        with open(out, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2, default=str)

        print(f"\n=== Summary ===")
        print(f"  Network responses captured: {len(network_responses)}")
        total_oases = sum(r["oasis_count"] for r in network_responses)
        print(f"  Total oasis tiles seen in network: {total_oases}")
        print(f"  Console messages: {len(console_msgs)}")
        print(f"  Results saved to {out}")

        print("\nPress Ctrl+C or wait 5s to close.")
        page.wait_for_timeout(5000)
        context.close()


if __name__ == "__main__":
    run()
