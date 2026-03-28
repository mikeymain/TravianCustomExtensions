"""Deep inspection of Travian map container instance, DataStore, and Updater.

Finds the live map container via DOM → JS object mapping, then inspects
its dataStore and updater sub-objects.
"""
import sys
import json
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = Path("g:/coding/TravianCustomExtensions")
PROFILE_DIR = BASE_DIR / ".chrome_oasiscalc_profile"
SS_DIR = BASE_DIR / ".screenshots" / "oasiscalc_map_inspect"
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
    if page.url and "/dorf" in page.url:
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

    with sync_playwright() as pw:
        context = pw.chromium.launch_persistent_context(
            str(PROFILE_DIR),
            headless=False,
            viewport={"width": 1400, "height": 900},
            locale="en-US",
            args=["--no-first-run", "--disable-blink-features=AutomationControlled"],
        )
        page = context.new_page()

        if not login(page):
            print("LOGIN FAILED")
            context.close()
            return

        # Navigate to map and wait for it to fully load
        print("=== Navigating to map ===")
        safe_goto(page, SERVER_URL + "karte.php", wait=6000)

        # Deep inspection of live map objects
        print("\n=== DEEP MAP INSTANCE INSPECTION ===")
        result = page.evaluate("""() => {
            const out = {};

            // 1. Check Travian.Game.Map._map (may be set after render)
            try {
                const _m = Travian.Game.Map._map;
                out['_map'] = _m ? {
                    type: typeof _m,
                    classType: _m.classType || 'none',
                    keys: Object.getOwnPropertyNames(_m).sort().slice(0, 80)
                } : 'null';
            } catch(e) { out['_map_error'] = e.message; }

            // 2. Check Travian.Game.Map.Containers (may hold the live container)
            try {
                const c = Travian.Game.Map.Containers;
                out['Containers'] = c ? {
                    type: typeof c,
                    keys: c ? Object.getOwnPropertyNames(c).sort().slice(0, 30) : []
                } : 'null';
            } catch(e) { out['Containers_error'] = e.message; }

            // 3. Find the map container via DOM - look at #mapContainer's JS data
            try {
                const mapEl = document.getElementById('mapContainer');
                if (mapEl) {
                    // Check jQuery data
                    const jqData = jQuery && jQuery.data ? jQuery.data(mapEl) : null;
                    if (jqData) {
                        out['mapContainer_jqData_keys'] = Object.keys(jqData);
                    }
                    // Check expando properties
                    const expandos = [];
                    for (const key of Object.getOwnPropertyNames(mapEl)) {
                        if (!key.startsWith('__') && key !== 'innerHTML' && key !== 'outerHTML') {
                            expandos.push(key);
                        }
                    }
                    out['mapContainer_expandos'] = expandos.slice(0, 20);
                }
            } catch(e) { out['mapContainer_error'] = e.message; }

            // 4. Search for the live map container instance by checking all Travian.Game.Map properties
            //    that are actual instances (not constructors)
            try {
                const mapNS = Travian.Game.Map;
                for (const key of Object.getOwnPropertyNames(mapNS)) {
                    const val = mapNS[key];
                    if (!val || typeof val === 'function' || typeof val !== 'object') continue;
                    if (key === 'mapIds' || key === 'Tips' || key === 'Options') continue;

                    // Check if this object has dataStore or updater
                    const ownKeys = Object.getOwnPropertyNames(val);
                    const hasDS = ownKeys.some(k => k.toLowerCase().includes('datastore') || k.toLowerCase().includes('data'));
                    const hasUpd = ownKeys.some(k => k.toLowerCase().includes('updater') || k.toLowerCase().includes('update'));

                    if (hasDS || hasUpd || ownKeys.length > 20) {
                        out['instance_' + key] = {
                            classType: val.classType || 'none',
                            keyCount: ownKeys.length,
                            keys: ownKeys.sort().slice(0, 50),
                            hasDataStore: hasDS,
                            hasUpdater: hasUpd
                        };
                    }
                }
            } catch(e) { out['instance_search_error'] = e.message; }

            // 5. Try to find the map container through the Containers collection
            try {
                const containers = Travian.Game.Map.Containers;
                if (containers) {
                    for (const key of Object.getOwnPropertyNames(containers)) {
                        const inst = containers[key];
                        if (!inst || typeof inst !== 'object') continue;
                        const ik = Object.getOwnPropertyNames(inst);
                        out['Containers.' + key] = {
                            classType: inst.classType || 'none',
                            keyCount: ik.length,
                            keys: ik.sort().slice(0, 50),
                        };

                        // Deep inspect dataStore if found
                        if (inst.dataStore) {
                            const ds = inst.dataStore;
                            const dsk = Object.getOwnPropertyNames(ds);
                            out['Containers.' + key + '.dataStore'] = {
                                classType: ds.classType || 'none',
                                keys: dsk.sort().slice(0, 30),
                            };
                            if (ds.data) {
                                const dataKeys = Object.keys(ds.data);
                                out['Containers.' + key + '.dataStore.data'] = {
                                    keyCount: dataKeys.length,
                                    sampleKeys: dataKeys.slice(0, 10),
                                };
                                if (dataKeys.length > 0) {
                                    const first = ds.data[dataKeys[0]];
                                    out['Containers.' + key + '.dataStore.data.sample'] = JSON.stringify(first).substring(0, 1000);
                                }
                            }
                        }

                        // Deep inspect updater if found
                        if (inst.updater) {
                            const upd = inst.updater;
                            const uk = Object.getOwnPropertyNames(upd);
                            out['Containers.' + key + '.updater'] = {
                                classType: upd.classType || 'none',
                                keys: uk.sort().slice(0, 30),
                            };
                            // Check for callback methods
                            const fns = {};
                            for (const fk of uk) {
                                if (typeof upd[fk] === 'function') {
                                    fns[fk] = upd[fk].toString().substring(0, 400);
                                }
                            }
                            out['Containers.' + key + '.updater.functions'] = fns;

                            if (upd.lastRequestPosition) {
                                out['Containers.' + key + '.updater.lastReqPos'] = upd.lastRequestPosition;
                            }
                        }
                    }
                }
            } catch(e) { out['containers_deep_error'] = e.message; }

            // 6. Alternative: Find map by walking window objects looking for dataStore property
            try {
                const mapEl = document.getElementById('mapContainer');
                if (mapEl && mapEl.__vue__) {
                    out['vue_instance'] = 'found';
                }
                // Check common patterns
                if (window.MapContainer) out['window.MapContainer'] = typeof window.MapContainer;
                if (window.mapHandler) out['window.mapHandler'] = typeof window.mapHandler;

                // Check Travian.api for map-related endpoints
                if (Travian.api) {
                    out['Travian.api_keys'] = Object.keys(Travian.api).slice(0, 20);
                    if (typeof Travian.api === 'function') {
                        out['Travian.api'] = Travian.api.toString().substring(0, 500);
                    }
                }

                // Check Travian.graphQL
                if (Travian.graphQL) {
                    out['Travian.graphQL_type'] = typeof Travian.graphQL;
                    if (typeof Travian.graphQL === 'object') {
                        out['Travian.graphQL_keys'] = Object.keys(Travian.graphQL).slice(0, 20);
                    }
                }
            } catch(e) { out['alt_search_error'] = e.message; }

            // 7. CRITICAL: Look at the Travian.api function — this is likely how all API calls are made
            try {
                out['Travian.api_toString'] = Travian.api.toString().substring(0, 800);
            } catch(e) {}

            return out;
        }""")

        # Save and print
        out_path = SS_DIR / "deep_map_inspection.json"
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(result, f, indent=2, default=str)

        print(f"\nSaved to {out_path}")
        for k, v in result.items():
            val_str = json.dumps(v, default=str) if isinstance(v, (dict, list)) else str(v)
            print(f"\n{k}:")
            print(f"  {val_str[:500]}")

        # Now pan the map and check what changes in DataStore
        print("\n\n=== Waiting 30s for you to pan... ===")
        page.wait_for_timeout(30000)

        # Re-check DataStore after panning
        print("\n=== POST-PAN DataStore check ===")
        post_pan = page.evaluate("""() => {
            const out = {};

            // Re-check Containers for data
            try {
                const containers = Travian.Game.Map.Containers;
                if (containers) {
                    for (const key of Object.getOwnPropertyNames(containers)) {
                        const inst = containers[key];
                        if (!inst || typeof inst !== 'object') continue;
                        if (inst.dataStore && inst.dataStore.data) {
                            const dataKeys = Object.keys(inst.dataStore.data);
                            out['Containers.' + key + '.dataStore.data_count'] = dataKeys.length;
                            if (dataKeys.length > 0) {
                                // Sample the first 3 data entries
                                for (let i = 0; i < Math.min(3, dataKeys.length); i++) {
                                    const dk = dataKeys[i];
                                    out['Containers.' + key + '.dataStore.data[' + dk + ']'] =
                                        JSON.stringify(inst.dataStore.data[dk]).substring(0, 1000);
                                }
                            }
                        }

                        // Check blocks property (tile blocks)
                        if (inst.blocks) {
                            const bk = Object.keys(inst.blocks);
                            out['Containers.' + key + '.blocks_count'] = bk.length;
                            if (bk.length > 0) {
                                const block = inst.blocks[bk[0]];
                                out['Containers.' + key + '.blocks.sample_keys'] = Object.keys(block || {}).slice(0, 20);
                                if (block && block.data) {
                                    out['Containers.' + key + '.blocks.sample.data'] = JSON.stringify(block.data).substring(0, 500);
                                }
                            }
                        }
                    }
                }
            } catch(e) { out['error'] = e.message; }

            return out;
        }""")

        for k, v in post_pan.items():
            val_str = json.dumps(v, default=str) if isinstance(v, (dict, list)) else str(v)
            print(f"  {k}: {val_str[:400]}")

        page.wait_for_timeout(2000)
        context.close()


if __name__ == "__main__":
    run()
