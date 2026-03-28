"""Inspect Travian.Game.Map object structure and capture map API responses.

Launches headed browser, logs in, navigates to map page.
You pan the map manually — the script captures:
1. Full Travian.Game.Map object tree (keys, types, nested objects)
2. All POST /api/v1/map/position request/response payloads
3. Any observable callbacks or event handlers on the map object

Results are printed to console and saved to .screenshots/oasiscalc_map_inspect/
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
OUTPUT_DIR = SS_DIR  # reuse for JSON dumps

SERVER_URL = "https://cw2.x2.international.travian.com/"
EMAIL = "miguelrocha1511@gmail.com"
PASSWORD = "br7P5JQPB9eE2Za"

step = 0
captured_responses = []
map_dump = None


def ss(page, name):
    global step
    step += 1
    path = SS_DIR / f"{step:02d}_{name}.png"
    page.screenshot(path=str(path), full_page=True)
    print(f"  [ss] {path.name}")


def safe_goto(page, url, wait=3000):
    try:
        page.goto(url, wait_until="domcontentloaded", timeout=15000)
        page.wait_for_timeout(wait)
    except Exception as e:
        print(f"  [warn] goto {url}: {e}")
        page.wait_for_timeout(wait)


def login(page):
    print("\n=== LOGIN ===")
    safe_goto(page, SERVER_URL)
    ss(page, "landing")

    # Check if already logged in
    if page.url and "/dorf" in page.url:
        print("  Already logged in!")
        return True

    # Try login
    try:
        name_input = page.locator('input[name="name"]')
        if name_input.count() > 0:
            name_input.fill(EMAIL)
            page.locator('input[name="password"]').fill(PASSWORD)
            page.locator('button[type="submit"]').click()
            page.wait_for_timeout(4000)
            ss(page, "after_login")
            print(f"  Logged in, now at: {page.url}")
            return True
    except Exception as e:
        print(f"  Login error: {e}")

    return False


def dump_map_object(page):
    """Evaluate Travian.Game.Map in page context and dump its full structure."""
    print("\n=== DUMPING Travian.Game.Map STRUCTURE ===")

    result = page.evaluate("""() => {
        function inspectObj(obj, depth, maxDepth, path) {
            if (depth > maxDepth || !obj) return null;
            if (typeof obj !== 'object' && typeof obj !== 'function') return typeof obj;

            const result = {};
            try {
                const keys = Object.getOwnPropertyNames(obj);
                for (const key of keys) {
                    try {
                        const val = obj[key];
                        const type = typeof val;
                        const currentPath = path + '.' + key;

                        if (type === 'function') {
                            // Get function signature (first 200 chars of toString)
                            let sig = '';
                            try { sig = val.toString().substring(0, 200); } catch(e) {}
                            result[key] = { type: 'function', signature: sig };
                        } else if (type === 'object' && val !== null) {
                            if (Array.isArray(val)) {
                                result[key] = {
                                    type: 'array',
                                    length: val.length,
                                    sample: val.length > 0 ? JSON.stringify(val[0]).substring(0, 300) : null
                                };
                            } else if (val instanceof HTMLElement) {
                                result[key] = { type: 'HTMLElement', tag: val.tagName, id: val.id };
                            } else {
                                result[key] = {
                                    type: 'object',
                                    keys: Object.getOwnPropertyNames(val).slice(0, 50),
                                    children: inspectObj(val, depth + 1, maxDepth, currentPath)
                                };
                            }
                        } else {
                            result[key] = { type: type, value: val === null ? null : String(val).substring(0, 200) };
                        }
                    } catch(e) {
                        result[key] = { type: 'error', message: e.message };
                    }
                }
            } catch(e) {
                return { error: e.message };
            }
            return result;
        }

        // Check what exists
        const paths = {};
        try { paths['Travian'] = typeof window.Travian; } catch(e) { paths['Travian'] = 'error: ' + e.message; }
        try { paths['Travian.Game'] = typeof window.Travian?.Game; } catch(e) { paths['Travian.Game'] = 'error'; }
        try { paths['Travian.Game.Map'] = typeof window.Travian?.Game?.Map; } catch(e) { paths['Travian.Game.Map'] = 'error'; }
        try { paths['Travian.Game.Map keys'] = Object.getOwnPropertyNames(window.Travian.Game.Map).sort(); } catch(e) { paths['Travian.Game.Map keys'] = 'error: ' + e.message; }

        // Deep inspect Map object (3 levels deep)
        let mapInspect = null;
        try {
            mapInspect = inspectObj(window.Travian.Game.Map, 0, 3, 'Map');
        } catch(e) {
            mapInspect = { error: e.message };
        }

        // Also check for other interesting game objects
        const extras = {};
        try { extras['Travian.Game keys'] = Object.getOwnPropertyNames(window.Travian.Game).sort(); } catch(e) {}
        try { extras['Travian keys'] = Object.getOwnPropertyNames(window.Travian).sort(); } catch(e) {}

        // Check for map-related objects on Travian.Game
        try {
            for (const key of Object.getOwnPropertyNames(window.Travian.Game)) {
                const val = window.Travian.Game[key];
                if (val && typeof val === 'object' && !Array.isArray(val)) {
                    const subkeys = Object.getOwnPropertyNames(val);
                    if (subkeys.some(k => /tile|map|cell|position|oasis|loader/i.test(k))) {
                        extras['Travian.Game.' + key + ' (map-related)'] = subkeys.sort();
                    }
                }
            }
        } catch(e) {}

        return { paths, mapInspect, extras };
    }""")

    return result


def setup_response_capture(page):
    """Set up network interception to capture map API responses."""
    print("\n=== SETTING UP NETWORK CAPTURE ===")

    def handle_response(response):
        url = response.url
        if "api/v1/map" in url or "map/position" in url:
            try:
                body = response.json()
                entry = {
                    "url": url,
                    "status": response.status,
                    "body_keys": list(body.keys()) if isinstance(body, dict) else type(body).__name__,
                }

                # Extract tile sample
                tiles = None
                if isinstance(body, dict):
                    for key in ['tiles', 'data', 'response']:
                        if key in body:
                            candidate = body[key]
                            if isinstance(candidate, list):
                                tiles = candidate
                                break
                            elif isinstance(candidate, dict):
                                for k2 in ['tiles', 'data', 'response']:
                                    if k2 in candidate and isinstance(candidate[k2], list):
                                        tiles = candidate[k2]
                                        break
                            if tiles:
                                break

                if tiles and len(tiles) > 0:
                    entry["tile_count"] = len(tiles)
                    entry["tile_sample"] = tiles[0]  # First tile as sample
                    entry["tile_keys"] = list(tiles[0].keys()) if isinstance(tiles[0], dict) else "not_dict"
                    # Also grab a few more for variety
                    if len(tiles) > 50:
                        entry["tile_sample_mid"] = tiles[50]
                    if len(tiles) > 100:
                        entry["tile_sample_100"] = tiles[100]

                captured_responses.append(entry)
                print(f"\n  [CAPTURED] Map API response: {len(tiles) if tiles else '?'} tiles")
                if tiles and len(tiles) > 0:
                    print(f"    Tile keys: {list(tiles[0].keys()) if isinstance(tiles[0], dict) else tiles[0]}")
            except Exception as e:
                print(f"  [warn] Failed to parse map response: {e}")

    page.on("response", handle_response)
    print("  Network capture active — waiting for map pans...")


def setup_map_event_listener(page):
    """Inject a listener in page context to observe map events and data flow."""
    print("\n=== INJECTING MAP EVENT OBSERVER ===")

    page.evaluate("""() => {
        window.__mapObserverLog = [];

        // Try to find and wrap any update/render/load callbacks on the map
        try {
            const m = window.Travian.Game.Map;

            // Log all function calls on the map object
            const trackedMethods = [];
            for (const key of Object.getOwnPropertyNames(m)) {
                if (typeof m[key] === 'function' && !['constructor', 'toString', 'valueOf'].includes(key)) {
                    trackedMethods.push(key);
                }
            }

            // Wrap each method to log calls
            for (const methodName of trackedMethods) {
                const orig = m[methodName];
                m[methodName] = function() {
                    const entry = {
                        method: methodName,
                        args: Array.from(arguments).map(a => {
                            if (a === null || a === undefined) return String(a);
                            if (typeof a === 'object') {
                                try {
                                    const s = JSON.stringify(a);
                                    return s.length > 500 ? s.substring(0, 500) + '...' : s;
                                } catch(e) { return '{...}'; }
                            }
                            return String(a);
                        }),
                        timestamp: Date.now()
                    };
                    window.__mapObserverLog.push(entry);
                    if (window.__mapObserverLog.length > 200) {
                        window.__mapObserverLog = window.__mapObserverLog.slice(-100);
                    }
                    return orig.apply(this, arguments);
                };
            }

            console.log('[MapObserver] Wrapped ' + trackedMethods.length + ' methods: ' + trackedMethods.join(', '));

            // Also watch sub-objects (loader, updater, etc.)
            for (const subKey of Object.getOwnPropertyNames(m)) {
                const sub = m[subKey];
                if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
                    for (const fnKey of Object.getOwnPropertyNames(sub)) {
                        if (typeof sub[fnKey] === 'function' && !['constructor','toString','valueOf'].includes(fnKey)) {
                            const origFn = sub[fnKey];
                            const fullName = subKey + '.' + fnKey;
                            sub[fnKey] = function() {
                                window.__mapObserverLog.push({
                                    method: fullName,
                                    args: Array.from(arguments).map(a => {
                                        if (typeof a === 'object' && a !== null) {
                                            try {
                                                const s = JSON.stringify(a);
                                                return s.length > 500 ? s.substring(0,500) + '...' : s;
                                            } catch(e) { return '{...}'; }
                                        }
                                        return String(a);
                                    }),
                                    timestamp: Date.now()
                                });
                                return origFn.apply(this, arguments);
                            };
                        }
                    }
                }
            }
        } catch(e) {
            console.log('[MapObserver] Setup error: ' + e.message);
            window.__mapObserverLog.push({ error: e.message });
        }
    }""")
    print("  Map method observer injected — pan the map to see which methods fire.")


def collect_observer_log(page):
    """Pull the accumulated method call log from page context."""
    try:
        log = page.evaluate("() => window.__mapObserverLog || []")
        return log
    except:
        return []


def run():
    if SS_DIR.exists():
        shutil.rmtree(SS_DIR)
    SS_DIR.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as pw:
        context = pw.chromium.launch_persistent_context(
            str(PROFILE_DIR),
            headless=False,
            viewport={"width": 1400, "height": 900},
            locale="en-US",
            args=[
                "--no-first-run",
                "--disable-blink-features=AutomationControlled",
            ],
        )
        page = context.new_page()

        if not login(page):
            print("LOGIN FAILED")
            context.close()
            return

        # Navigate to map
        print("\n=== NAVIGATING TO MAP ===")
        safe_goto(page, SERVER_URL + "karte.php", wait=5000)
        ss(page, "map_page")

        # Dump Map object structure
        global map_dump
        map_dump = dump_map_object(page)

        # Save dump
        dump_path = OUTPUT_DIR / "map_object_dump.json"
        with open(dump_path, "w", encoding="utf-8") as f:
            json.dump(map_dump, f, indent=2, default=str)
        print(f"\n  Map object dump saved to: {dump_path}")

        # Print summary
        print("\n=== MAP OBJECT SUMMARY ===")
        paths = map_dump.get("paths", {})
        for k, v in paths.items():
            print(f"  {k}: {v}")

        extras = map_dump.get("extras", {})
        for k, v in extras.items():
            print(f"  {k}: {v}")

        # Set up network capture
        setup_response_capture(page)

        # Set up method observer
        setup_map_event_listener(page)

        # Wait for user to pan the map — use a timed loop since input() doesn't work in this terminal
        print("\n" + "=" * 60)
        print("  READY! Pan the map to capture tile responses.")
        print("  The script will wait 60 seconds for you to pan around.")
        print("  Captured responses will print as they arrive.")
        print("=" * 60)

        # Wait 60 seconds, printing status every 10s
        for i in range(6):
            page.wait_for_timeout(10000)
            print(f"  ... {(i+1)*10}s elapsed, {len(captured_responses)} responses captured")

        # Collect method call log
        observer_log = collect_observer_log(page)

        # Deep inspection of live map instances (DataStore, Updater, etc.)
        print("\n=== POST-PAN: DEEP MAP INSTANCE INSPECTION ===")
        post_pan = page.evaluate("""() => {
            const result = {};

            // Find the live map container instance — it's registered via Travian.Game.Map.register()
            // Check mapIds for registered map instances
            try {
                const mapIds = Travian.Game.Map.mapIds;
                result.mapIds = {};
                for (const id of Object.keys(mapIds)) {
                    const inst = mapIds[id];
                    result.mapIds[id] = {
                        classType: inst.classType || 'unknown',
                        keys: Object.getOwnPropertyNames(inst).slice(0, 60)
                    };
                }
            } catch(e) { result.mapIds_error = e.message; }

            // Find the actual map container DOM and its JS instance
            try {
                const mapEl = document.getElementById('mapContainer') || document.querySelector('.mapContainer');
                result.mapDomExists = !!mapEl;
                if (mapEl) result.mapDomId = mapEl.id;
            } catch(e) {}

            // Traverse registered map instances to find DataStore and Updater instances
            try {
                const mapIds = Travian.Game.Map.mapIds;
                for (const id of Object.keys(mapIds)) {
                    const inst = mapIds[id];
                    // Walk all properties looking for DataStore and Updater instances
                    for (const key of Object.getOwnPropertyNames(inst)) {
                        try {
                            const val = inst[key];
                            if (!val || typeof val !== 'object') continue;
                            const ct = val.classType || '';

                            if (ct.includes('DataStore') || key.toLowerCase().includes('data')) {
                                result['instance_' + id + '.' + key] = {
                                    classType: ct,
                                    keys: Object.getOwnPropertyNames(val).slice(0, 50),
                                };
                                // If it has a .data property, inspect it
                                if (val.data && typeof val.data === 'object') {
                                    const dataKeys = Object.keys(val.data);
                                    result['instance_' + id + '.' + key + '.data'] = {
                                        keyCount: dataKeys.length,
                                        sampleKeys: dataKeys.slice(0, 20),
                                    };
                                    // Sample one tile entry
                                    if (dataKeys.length > 0) {
                                        const firstKey = dataKeys[0];
                                        const firstVal = val.data[firstKey];
                                        result['instance_' + id + '.' + key + '.data.sample'] = {
                                            key: firstKey,
                                            value: JSON.stringify(firstVal).substring(0, 1000)
                                        };
                                    }
                                }
                                // Check for get/getAll methods
                                if (typeof val.get === 'function') {
                                    result['instance_' + id + '.' + key + '.get_sig'] = val.get.toString().substring(0, 300);
                                }
                                if (typeof val.getAll === 'function') {
                                    result['instance_' + id + '.' + key + '.getAll_sig'] = val.getAll.toString().substring(0, 300);
                                }
                            }

                            if (ct.includes('Updater') || key.toLowerCase().includes('updat')) {
                                result['instance_' + id + '.' + key] = {
                                    classType: ct,
                                    keys: Object.getOwnPropertyNames(val).slice(0, 50),
                                };
                                // Check for callback properties
                                for (const uk of Object.getOwnPropertyNames(val)) {
                                    const uv = val[uk];
                                    if (typeof uv === 'function') {
                                        result['instance_' + id + '.' + key + '.' + uk + '_sig'] = uv.toString().substring(0, 300);
                                    }
                                }
                                // Check lastRequestPosition
                                if (val.lastRequestPosition) {
                                    result['instance_' + id + '.' + key + '.lastReqPos'] = val.lastRequestPosition;
                                }
                            }

                            // Also look for any 'cells', 'tiles', 'blocks' data
                            if (key === 'cells' || key === 'tiles' || key === 'blocks') {
                                if (Array.isArray(val)) {
                                    result['instance_' + id + '.' + key] = {
                                        type: 'array', length: val.length,
                                        sample: val.length > 0 ? JSON.stringify(val[0]).substring(0, 500) : null
                                    };
                                } else if (typeof val === 'object') {
                                    const vk = Object.keys(val);
                                    result['instance_' + id + '.' + key] = {
                                        type: 'object', keyCount: vk.length,
                                        sampleKeys: vk.slice(0, 10),
                                        sampleValue: vk.length > 0 ? JSON.stringify(val[vk[0]]).substring(0, 500) : null
                                    };
                                }
                            }
                        } catch(e) {}
                    }
                }
            } catch(e) { result.instance_walk_error = e.message; }

            // Also check Travian.Variables for map-related state
            try {
                result['Travian.Variables.Map'] = {
                    keys: Object.keys(Travian.Variables.Map),
                };
                if (Travian.Variables.Map.Size) {
                    result['Travian.Variables.Map.Size'] = Travian.Variables.Map.Size;
                }
            } catch(e) {}

            return result;
        }""")

        ss(page, "after_panning")

        # Save all results
        results = {
            "map_dump_initial": map_dump,
            "captured_responses": captured_responses,
            "observer_log": observer_log,
            "post_pan_state": post_pan,
        }

        results_path = OUTPUT_DIR / "full_inspection_results.json"
        with open(results_path, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2, default=str)

        print(f"\n=== RESULTS SAVED ===")
        print(f"  Full results: {results_path}")
        print(f"  Map dump: {dump_path}")

        print(f"\n=== CAPTURED RESPONSES: {len(captured_responses)} ===")
        for i, resp in enumerate(captured_responses):
            print(f"\n  Response #{i+1}:")
            print(f"    URL: {resp.get('url', '?')}")
            print(f"    Tiles: {resp.get('tile_count', '?')}")
            if resp.get("tile_keys"):
                print(f"    Tile keys: {resp['tile_keys']}")
            if resp.get("tile_sample"):
                sample = json.dumps(resp["tile_sample"], indent=2, default=str)
                print(f"    Sample tile:\n{sample[:1000]}")

        print(f"\n=== METHOD CALL LOG: {len(observer_log)} calls ===")
        # Group by method name
        method_counts = {}
        for entry in observer_log:
            method = entry.get("method", "?")
            method_counts[method] = method_counts.get(method, 0) + 1
        for method, count in sorted(method_counts.items(), key=lambda x: -x[1]):
            print(f"    {method}: {count} calls")

        # Show first few calls with args
        print("\n  First 20 method calls:")
        for entry in observer_log[:20]:
            args_str = ", ".join(str(a)[:80] for a in entry.get("args", []))
            print(f"    {entry.get('method', '?')}({args_str})")

        print(f"\n=== POST-PAN DATA STORES ===")
        for k, v in post_pan.items():
            print(f"    {k}: {json.dumps(v, default=str)[:200]}")

        print("\n\nDone! Check the JSON files for full details.")
        page.wait_for_timeout(3000)

        context.close()


if __name__ == "__main__":
    run()
