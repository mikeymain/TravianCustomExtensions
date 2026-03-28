"""Debug: test hero sync button on the live extension."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
EXT_DIR = BASE_DIR / "extensions" / "OasisCalc"
PROFILE_DIR = BASE_DIR / ".chrome_oasiscalc_ext_profile"
SERVER_URL = "https://cw2.x2.international.travian.com/"

console_msgs = []


def run():
    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(
            str(PROFILE_DIR),
            headless=False,
            viewport={"width": 1400, "height": 900},
            args=[
                f"--load-extension={EXT_DIR}",
                f"--disable-extensions-except={EXT_DIR}",
                "--no-first-run",
            ],
        )
        page = ctx.new_page()
        page.on("console", lambda msg: console_msgs.append(f"  [{msg.type}] {msg.text}"))

        print("Navigating to map...")
        page.goto(SERVER_URL + "karte.php", wait_until="domcontentloaded", timeout=20000)
        page.wait_for_timeout(4000)

        # Read values before sync
        for fid in ["_vpmax-hp", "_vpspeed", "_vphero-off", "_vpdmg-red"]:
            val = page.evaluate(f'document.getElementById("{fid}")?.value')
            print(f"  BEFORE {fid}: {val}")

        # Click sync
        sync_btn = page.query_selector("#_vpsync-hero")
        if sync_btn:
            print(f"\nClicking sync button (text: {sync_btn.inner_text()})...")
            sync_btn.click()
        else:
            print("ERROR: sync button not found")
            ctx.close()
            return

        # Wait for the fetch + parse
        page.wait_for_timeout(6000)

        print(f"\nButton text after: {page.query_selector('#_vpsync-hero').inner_text()}")

        # Read values after sync (use .value property, not HTML attribute)
        for fid in ["_vpmax-hp", "_vpspeed", "_vphero-off", "_vpdmg-red"]:
            val = page.evaluate(f'document.getElementById("{fid}")?.value')
            print(f"  AFTER  {fid}: {val}")

        print(f"\n=== CONSOLE MESSAGES ({len(console_msgs)}) ===")
        for m in console_msgs:
            if "OC-SYNC" in m or "error" in m.lower():
                print(m)

        ctx.close()


if __name__ == "__main__":
    run()
