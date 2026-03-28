"""Debug: gettertoolssearch — custom filters not filtering results"""
import sys
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
EXT_DIR = BASE_DIR / "extensions" / "gettertoolssearch"
PROFILE_DIR = BASE_DIR / ".chrome_gettertoolssearch_profile"
SS_DIR = BASE_DIR / ".screenshots" / "gettertoolssearch_debug"

# GetterTools search inactives page — already has results
GETTERTOOLS_URL = "https://www.gettertools.com/ts2.x1.europe.travian.com.8/42-Search-inactives"

step = 0

def ss(page, name):
    global step; step += 1
    path = SS_DIR / f"{step:02d}_{name}.png"
    page.screenshot(path=str(path), full_page=False)
    print(f"  [ss] {path.name}")

def main():
    if PROFILE_DIR.exists():
        shutil.rmtree(PROFILE_DIR)
    if SS_DIR.exists():
        shutil.rmtree(SS_DIR)
    SS_DIR.mkdir(parents=True, exist_ok=True)

    errors = []
    all_console = []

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
        page.on("console", lambda m: (
            errors.append(f"CONSOLE_ERR: {m.text}") if m.type == "error" else None,
            all_console.append(f"[{m.type}] {m.text}")
        ))

        # ---- NAVIGATE TO GETTERTOOLS ----
        print("[1] NAVIGATE TO GETTERTOOLS")
        page.goto(GETTERTOOLS_URL, wait_until="domcontentloaded")
        page.wait_for_timeout(3000)
        # Dismiss cookie banner via JS so it doesn't block interaction
        page.evaluate("""() => {
            const consent = document.querySelector('.cookieConsent, #cookieConsent, [class*="cookie"]');
            if (consent) consent.style.display = 'none';
        }""")
        # Submit the search form to get results
        page.evaluate("""() => {
            const btn = document.querySelector('button[type="submit"].stylebuttonbig, form[action="#result"] button[type="submit"]');
            if (btn) btn.click();
        }""")
        page.wait_for_timeout(6000)  # wait for results to load
        print(f"  URL: {page.url}")
        ss(page, "gettertools_loaded")

        # ---- CHECK IF FORM EXISTS (injection guard) ----
        print("\n[2] CHECK FORM + INJECTION GUARD")
        form_check = page.evaluate("""() => ({
            formExists: !!document.querySelector('form[action="#result"]'),
            injectedMarker: !!document.getElementById('gt-ext-filters-injected'),
            applyBtn: !!document.getElementById('gt-ext-apply-filters'),
            minRangeInput: !!document.getElementById('gt-ext-min-range'),
            allianceInput: !!document.getElementById('gt-ext-alliance'),
            maxPop1dInput: !!document.getElementById('gt-ext-max-pop-1d'),
            coordsInput: !!document.getElementById('gt-ext-coords'),
        })""")
        print(f"  Form exists: {form_check['formExists']}")
        print(f"  Injected marker: {form_check['injectedMarker']}")
        print(f"  Apply button: {form_check['applyBtn']}")
        print(f"  Min range input: {form_check['minRangeInput']}")
        print(f"  Alliance input: {form_check['allianceInput']}")
        print(f"  Max pop 1d input: {form_check['maxPop1dInput']}")
        print(f"  Coords input: {form_check['coordsInput']}")
        ss(page, "form_check")

        # Results already loaded via URL — skip form submission
        print("\n[3] RESULTS ALREADY LOADED (skipping form submit)")

        # ---- INSPECT RESULTS TABLE STRUCTURE ----
        print("\n[4] RESULTS TABLE STRUCTURE")
        table_info = page.evaluate("""() => {
            const result = document.getElementById('result');
            const tables = result ? Array.from(result.querySelectorAll('table')) : [];
            const table = document.querySelector('table.orangeTable') ||
                          document.querySelector('table.sorttable') ||
                          document.querySelector('#result table') ||
                          tables[0];

            // Also dump all table classes on the page for diagnosis
            const allTables = Array.from(document.querySelectorAll('table')).map(t => ({
                cls: t.className,
                id: t.id,
                rows: t.querySelectorAll('tr').length,
                parentId: t.parentElement?.id || t.parentElement?.className?.substring(0,30) || '',
            }));

            if (!table) return {
                found: false,
                resultHtml: result ? result.innerHTML.substring(0, 800) : 'no #result',
                allTableClasses: allTables,
            };

            const allRows = table.querySelectorAll('tr');
            const firstRow = allRows[0];
            const secondRow = allRows[1];
            const thirdRow = allRows[2];

            function rowInfo(row) {
                if (!row) return null;
                return {
                    className: row.className,
                    hasTh: !!row.querySelector('th'),
                    hasTd: !!row.querySelector('td'),
                    tdClasses: Array.from(row.querySelectorAll('td')).map(td => td.className || '(no class)'),
                    text: row.innerText?.substring(0, 120) || ''
                };
            }

            return {
                found: true,
                tableClass: table.className,
                totalRows: allRows.length,
                row0: rowInfo(firstRow),
                row1: rowInfo(secondRow),
                row2: rowInfo(thirdRow),
            };
        }""")

        if not table_info.get('found'):
            print("  NO RESULTS TABLE FOUND")
            print(f"  #result HTML: {table_info.get('resultHtml', 'N/A')[:500]}")
            print(f"  All tables on page:")
            for t in table_info.get('allTableClasses', []):
                print(f"    class='{t['cls']}' id='{t['id']}' rows={t['rows']} parent='{t['parentId']}')")
        else:
            print(f"  Table class: {table_info['tableClass']}")
            print(f"  Total rows: {table_info['totalRows']}")
            for key in ['row0', 'row1', 'row2']:
                row = table_info.get(key)
                if row:
                    print(f"  {key}: class='{row['className']}' hasTh={row['hasTh']} hasTd={row['hasTd']}")
                    print(f"    td classes: {row['tdClasses']}")
                    print(f"    text: {row['text'][:80]}")

        # ---- CHECK FILTER INJECTION AFTER RESULTS ----
        print("\n[5] FILTER INJECTION AFTER RESULTS")
        injection_after = page.evaluate("""() => ({
            formExists: !!document.querySelector('form[action="#result"]'),
            injectedMarker: !!document.getElementById('gt-ext-filters-injected'),
            applyBtn: !!document.getElementById('gt-ext-apply-filters'),
            minRangeInput: !!document.getElementById('gt-ext-min-range'),
            allianceInput: !!document.getElementById('gt-ext-alliance'),
            maxPop1dInput: !!document.getElementById('gt-ext-max-pop-1d'),
            resultSection: !!document.getElementById('result'),
        })""")
        for k, v in injection_after.items():
            print(f"  {k}: {v}")

        ss(page, "after_results")

        # ---- CHECK dataRows FILTERING LOGIC ----
        print("\n[6] SIMULATE dataRows FILTER LOGIC")
        datarows_check = page.evaluate("""() => {
            const resultTable = document.querySelector('table.orangeTable') ||
                                document.querySelector('table.sorttable') ||
                                document.querySelector('#result table');
            if (!resultTable) return { error: 'no table' };

            const allRows = resultTable.querySelectorAll('tr');
            const dataRows = Array.from(allRows).filter(r =>
                !r.classList.contains('head') &&
                r.querySelector('td') &&
                !r.querySelector('th')
            );

            // Inspect first 3 data rows for alliance/diff/koord cells
            const rowDetails = dataRows.slice(0, 3).map(row => ({
                className: row.className,
                tallyCells: Array.from(row.querySelectorAll('td.tally')).map(td => td.innerText?.trim()),
                diffCells: Array.from(row.querySelectorAll('td.diff')).map(td => td.innerText?.trim()),
                koordSpan: row.querySelector('span.koord')?.innerText?.trim() || null,
                allTdClasses: Array.from(row.querySelectorAll('td')).map(td => td.className || '(no class)'),
            }));

            return {
                totalRows: allRows.length,
                dataRowsCount: dataRows.length,
                rowDetails,
            };
        }""")

        if 'error' in datarows_check:
            print(f"  Error: {datarows_check['error']}")
        else:
            print(f"  Total tr count: {datarows_check['totalRows']}")
            print(f"  Data rows (after filter): {datarows_check['dataRowsCount']}")
            for i, row in enumerate(datarows_check.get('rowDetails', [])):
                print(f"\n  Data row {i}:")
                print(f"    className: {row['className']}")
                print(f"    td.tally cells: {row['tallyCells']}")
                print(f"    td.diff cells: {row['diffCells']}")
                print(f"    span.koord: {row['koordSpan']}")
                print(f"    all td classes: {row['allTdClasses']}")

        # ---- TEST ALLIANCE FILTER MANUALLY ----
        print("\n[7] TEST ALLIANCE FILTER MANUALLY")
        if injection_after.get('allianceInput') and injection_after.get('applyBtn'):
            # Put something in alliance filter and click Apply
            page.evaluate("""() => {
                const el = document.getElementById('gt-ext-alliance');
                if (el) el.value = 'TEST_ALLIANCE_XYZ_NEVER_EXISTS';
                const modeEl = document.getElementById('gt-ext-alliance-mode');
                if (modeEl) modeEl.value = 'include';
            }""")

            before_hidden = page.evaluate("""() => {
                const table = document.querySelector('table.orangeTable') ||
                              document.querySelector('table.sorttable') ||
                              document.querySelector('#result table');
                if (!table) return -1;
                return Array.from(table.querySelectorAll('tr')).filter(r => r.style.display === 'none').length;
            }""")
            print(f"  Rows hidden BEFORE apply: {before_hidden}")

            page.evaluate("() => document.getElementById('gt-ext-apply-filters')?.click()")
            page.wait_for_timeout(500)

            after_hidden = page.evaluate("""() => {
                const table = document.querySelector('table.orangeTable') ||
                              document.querySelector('table.sorttable') ||
                              document.querySelector('#result table');
                if (!table) return -1;
                return Array.from(table.querySelectorAll('tr')).filter(r => r.style.display === 'none').length;
            }""")
            print(f"  Rows hidden AFTER apply (include 'TEST_ALLIANCE_XYZ_NEVER_EXISTS'): {after_hidden}")

            status_text = page.evaluate("() => document.getElementById('gt-ext-filter-status')?.innerText || '(no status)'")
            print(f"  Filter status text: {status_text}")

            ss(page, "after_alliance_filter")
        else:
            print("  SKIPPED — apply button or alliance input not found in DOM")

        # ---- TEST MIN RANGE FILTER ----
        print("\n[8] TEST MIN RANGE FILTER")
        if injection_after.get('minRangeInput') and injection_after.get('applyBtn'):
            page.evaluate("""() => {
                // Reset alliance filter first
                const el = document.getElementById('gt-ext-alliance');
                if (el) el.value = '';
                const modeEl = document.getElementById('gt-ext-alliance-mode');
                if (modeEl) modeEl.value = 'exclude';
                // Set huge min range so everything should be hidden
                const minRange = document.getElementById('gt-ext-min-range');
                if (minRange) minRange.value = '99999';
            }""")

            page.evaluate("() => document.getElementById('gt-ext-apply-filters')?.click()")
            page.wait_for_timeout(500)

            after_range_hidden = page.evaluate("""() => {
                const table = document.querySelector('table.orangeTable') ||
                              document.querySelector('table.sorttable') ||
                              document.querySelector('#result table');
                if (!table) return -1;
                return Array.from(table.querySelectorAll('tr')).filter(r => r.style.display === 'none').length;
            }""")
            print(f"  Rows hidden with min range=99999: {after_range_hidden}")
            status_text = page.evaluate("() => document.getElementById('gt-ext-filter-status')?.innerText || '(no status)'")
            print(f"  Filter status text: {status_text}")

            # Check if span.koord exists at all
            koord_count = page.evaluate("""() => document.querySelectorAll('span.koord').length""")
            print(f"  span.koord count in page: {koord_count}")

            ss(page, "after_range_filter")

        # ---- CHECK xyX / xyY inputs ----
        print("\n[9] CHECK COORDINATE INPUTS")
        coord_info = page.evaluate("""() => ({
            xyX: document.getElementById('xyX')?.value ?? null,
            xyY: document.getElementById('xyY')?.value ?? null,
            gtExtCoords: document.getElementById('gt-ext-coords')?.value ?? null,
        })""")
        print(f"  xyX value: {coord_info['xyX']}")
        print(f"  xyY value: {coord_info['xyY']}")
        print(f"  gt-ext-coords value: {coord_info['gtExtCoords']}")

        ss(page, "final_state")

        # ---- ERRORS ----
        if errors:
            print(f"\n{'='*60}\nERRORS ({len(errors)})\n{'='*60}")
            for e in errors[:20]:
                print(f"  {e}")

        print("\n[DONE] Browser open 30s for inspection")
        page.wait_for_timeout(30000)
        context.close()

if __name__ == "__main__":
    main()
