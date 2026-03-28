"""Inspect Travian.Game hero state on the map page."""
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

        # Check various Travian.Game paths for hero data
        checks = [
            "typeof Travian",
            "typeof Travian.Game",
            "Object.keys(Travian.Game || {}).join(',')",
            "JSON.stringify(Travian.Game?.hero || 'no hero').slice(0,500)",
            "JSON.stringify(Travian.Game?.player || 'no player').slice(0,500)",
            "typeof Travian.Game?.Map",
            # Check inline scripts for hero bootstrap data
            "(() => { for (const s of document.querySelectorAll('script:not([src])')) { const t = s.textContent; for (const kw of ['hero', 'Health', 'speed', 'fightingStr', 'offBonus']) { const i = t.indexOf(kw); if (i !== -1 && t.length > 500) return 'script len=' + t.length + ' kw=' + kw + ' @' + i + ': ' + t.slice(i, i+100); } } return 'none'; })()",
            # Check top bar for hero health display
            "document.querySelector('#topBarHero')?.outerHTML?.slice(0,300) || 'no topBarHero'",
            "document.querySelector('.heroStatus')?.outerHTML?.slice(0,300) || 'no heroStatus'",
            # Try Travian's API
            "typeof Travian.api",
            # Look for hero data in any window property
            "(() => { const keys = Object.keys(window).filter(k => k.toLowerCase().includes('hero')); return keys.join(',') || 'none'; })()",
        ]

        for expr in checks:
            try:
                result = page.evaluate(expr)
                print(f"  {expr[:80]}...")
                print(f"    => {str(result)[:300]}")
            except Exception as e:
                print(f"  {expr[:80]}...")
                print(f"    ERROR: {e}")

        # Deep dive: dump Travian.Game keys and look for hero sub-objects
        try:
            result = page.evaluate("""
                (() => {
                    const g = Travian.Game;
                    if (!g) return 'no Travian.Game';
                    const out = {};
                    for (const k of Object.keys(g)) {
                        const v = g[k];
                        if (v && typeof v === 'object' && !Array.isArray(v)) {
                            const subkeys = Object.keys(v).slice(0, 10).join(',');
                            out[k] = typeof v + ' keys=[' + subkeys + ']';
                        } else {
                            out[k] = typeof v;
                        }
                    }
                    return JSON.stringify(out);
                })()
            """)
            print(f"\n  Travian.Game deep keys:\n    {result[:800]}")
        except Exception as e:
            print(f"\n  Travian.Game deep keys ERROR: {e}")

        ctx.close()


if __name__ == "__main__":
    run()
