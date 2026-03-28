"""Test hero attributes API endpoint."""
import sys
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
PROFILE_DIR = BASE_DIR / ".chrome_oasiscalc_ext_profile"
SERVER_URL = "https://cw2.x2.international.travian.com/"


def run():
    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(
            str(PROFILE_DIR),
            headless=False,
            viewport={"width": 1400, "height": 900},
            args=["--no-first-run"],
        )
        page = ctx.new_page()
        page.goto(SERVER_URL + "karte.php", wait_until="domcontentloaded", timeout=20000)
        page.wait_for_timeout(3000)

        # Try fetching the attributes API directly from browser context
        result = page.evaluate("""
            (async () => {
                try {
                    const res = await fetch('/api/v1/hero/v2/screen/attributes', {
                        credentials: 'include',
                        headers: { 'Accept': 'application/json' }
                    });
                    const data = await res.json();
                    return { status: res.status, data: data };
                } catch (e) {
                    return { error: e.message };
                }
            })()
        """)

        print("=== /api/v1/hero/v2/screen/attributes ===")
        print(json.dumps(result, indent=2, default=str)[:2000])

        ctx.close()


if __name__ == "__main__":
    run()
