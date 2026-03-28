"""Debug: dump exact tile text from oasis tiles to see what UNIT_REGEX sees."""
import sys
import json
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
EXT_DIR = BASE_DIR / "extensions" / "OasisCalc"
PROFILE_DIR = BASE_DIR / ".chrome_oasiscalc_ext_profile"
SERVER_URL = "https://cw2.x2.international.travian.com/"

UNIT_REGEX = re.compile(r'u(\d+)["\'].*?class=["\']val(?:ue)?\s*["\']>(\d+)', re.DOTALL)

oasis_texts = []


def find_tiles(o):
    if isinstance(o, list) and o and isinstance(o[0], dict) and "position" in o[0]:
        return o
    if isinstance(o, dict):
        for k in ["tiles", "data", "response"]:
            if k in o:
                r = find_tiles(o[k])
                if r:
                    return r
    return None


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

        def on_response(resp):
            if "api/v1/map/position" in resp.url:
                try:
                    body = resp.json()
                    tiles = find_tiles(body)
                    if not tiles:
                        return
                    for t in tiles:
                        title = t.get("title", "")
                        text = t.get("text", t.get("t", ""))
                        if "{k.fo}" in title:
                            oasis_texts.append({"title": title, "text": text, "pos": t.get("position")})
                except Exception as e:
                    print(f"  [net] parse error: {e}")

        page.on("response", on_response)

        print("Navigating to map...")
        page.goto(SERVER_URL + "karte.php", wait_until="domcontentloaded", timeout=20000)
        print("Waiting 25s — pan the map to load oasis tiles...")
        page.wait_for_timeout(25000)

        print(f"\n=== OASIS TILE ANALYSIS ({len(oasis_texts)} oasis tiles captured) ===")
        for i, ot in enumerate(oasis_texts[:5]):
            text = ot["text"]
            print(f"\n--- Oasis {i+1} at {ot['pos']} ---")
            print(f"  title: {repr(ot['title'])}")
            print(f"  text (raw repr): {repr(text[:500])}")
            print(f"  text (printed):  {text[:500]}")

            # Test UNIT_REGEX against raw text
            matches = UNIT_REGEX.findall(text)
            print(f"  UNIT_REGEX matches: {matches}")

            # Test simpler pattern
            simple = re.findall(r'u(\d+)', text)
            print(f"  unit ids found (simple): {simple}")

            val_simple = re.findall(r'(\d+)\s*<', text)
            print(f"  values before <: {val_simple}")

        print(f"\nTotal oasis tiles: {len(oasis_texts)}")
        ctx.close()


if __name__ == "__main__":
    run()
