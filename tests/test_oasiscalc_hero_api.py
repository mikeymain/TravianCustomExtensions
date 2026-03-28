"""Inspect Travian.Game.Hero and check for hero API endpoints."""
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
        page.goto(SERVER_URL + "karte.php", wait_until="domcontentloaded", timeout=20000)
        page.wait_for_timeout(4000)

        checks = [
            "typeof Travian.Game.Hero",
            "Object.keys(Travian.Game.Hero || {}).join(',')",
            "JSON.stringify(Object.getOwnPropertyNames(Travian.Game.Hero || {}).slice(0,30))",
            # If it's a class/constructor, check prototype
            "typeof Travian.Game.Hero === 'function' ? Object.getOwnPropertyNames(Travian.Game.Hero.prototype).slice(0,20).join(',') : 'not a function'",
            # Look for hero data in the Layout or other Game objects
            "typeof Travian.Game.Layout.heroData",
            "JSON.stringify(Travian.Game.Layout.heroData || 'none').slice(0,500)",
            # Check if there's hero data bootstrapped anywhere
            "(() => { const g = Travian.Game; for (const k of Object.keys(g)) { const v = g[k]; if (v && typeof v === 'object' && JSON.stringify(v).includes('health')) return k + ': ' + JSON.stringify(v).slice(0,300); } return 'none with health'; })()",
            # Look at the top bar hero SVG for health percentage
            "document.querySelector('#topBarHero svg.health path')?.getAttribute('d')?.slice(0,100) || 'no path'",
            "document.querySelector('#topBarHero .health')?.innerHTML?.slice(0,500) || 'no health svg'",
        ]

        for expr in checks:
            try:
                result = page.evaluate(expr)
                print(f"  {expr[:80]}")
                print(f"    => {str(result)[:400]}")
            except Exception as e:
                print(f"  {expr[:80]}")
                print(f"    ERROR: {e}")

        # Now intercept network when navigating to hero page to find the API call
        api_responses = []
        def on_response(resp):
            url = resp.url
            if "api" in url and "hero" in url.lower():
                try:
                    body = resp.json()
                    api_responses.append({"url": url, "body": str(body)[:500]})
                except:
                    api_responses.append({"url": url, "body": "(not json)"})
            elif "hero" in url and "api" not in url:
                api_responses.append({"url": url, "body": "(html page)"})

        page.on("response", on_response)
        print("\n  Navigating to /hero to capture API calls...")
        page.goto(SERVER_URL + "hero", wait_until="domcontentloaded", timeout=20000)
        page.wait_for_timeout(3000)

        # Click on attributes tab if visible
        attrs_tab = page.query_selector("a[href*='attributes'], [data-tab='attributes']")
        if attrs_tab:
            print(f"  Found attributes tab: {attrs_tab.get_attribute('href')}")
            attrs_tab.click()
            page.wait_for_timeout(2000)

        print(f"\n  API responses captured: {len(api_responses)}")
        for r in api_responses:
            print(f"    URL: {r['url'][:100]}")
            print(f"    Body: {r['body'][:400]}")

        ctx.close()


if __name__ == "__main__":
    run()
