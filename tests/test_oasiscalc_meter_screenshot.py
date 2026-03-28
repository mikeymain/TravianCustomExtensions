"""Take a screenshot of the OasisCalc panel with the coverage meter."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
EXT_DIR = BASE_DIR / "extensions" / "OasisCalc"
PROFILE_DIR = BASE_DIR / ".chrome_oasiscalc_ext_profile"
SERVER_URL = "https://cw2.x2.international.travian.com/"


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
        page.on("console", lambda m: print(f"  [console] {m.text}") if "OC-" in m.text or "error" in m.text.lower() else None)

        page.goto(SERVER_URL + "karte.php", wait_until="domcontentloaded", timeout=20000)
        page.wait_for_timeout(5000)

        # Check meter element
        meter = page.query_selector("#_vpcov-meter")
        fill = page.query_selector("#_vpcov-fill")
        label = page.query_selector("#_vpcov-label")
        print(f"Meter exists: {meter is not None}")
        print(f"Fill exists: {fill is not None}")
        print(f"Label text: {label.inner_text() if label else 'MISSING'}")
        if fill:
            style = fill.get_attribute("style")
            print(f"Fill style: {style}")

        # Pan the map to get some tiles
        print("\nPanning map...")
        for dx in range(-300, 301, 200):
            page.mouse.move(700, 450)
            page.mouse.down()
            page.mouse.move(700 + dx, 450, steps=5)
            page.mouse.up()
            page.wait_for_timeout(800)

        page.wait_for_timeout(2000)

        # Check meter after panning
        label = page.query_selector("#_vpcov-label")
        fill = page.query_selector("#_vpcov-fill")
        print(f"\nAfter panning:")
        print(f"Label text: {label.inner_text() if label else 'MISSING'}")
        if fill:
            style = fill.get_attribute("style")
            print(f"Fill style: {style}")

        # Screenshot
        page.screenshot(path="g:/tmp/oasiscalc_meter.png", full_page=False)
        print("\nScreenshot saved to g:/tmp/oasiscalc_meter.png")

        ctx.close()


if __name__ == "__main__":
    run()
