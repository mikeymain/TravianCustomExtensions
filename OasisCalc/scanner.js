/**
 * scanner.js — Core scan engine: grid/DB targeting, map navigation, tile fetching
 */

// ==========================================
// 5. SMART MOVE & HELPER
// ==========================================
function calculateTotalExpectedTiles(cx, cy, radius) {
    let count = 0;
    for (let x = -radius; x <= radius; x++) {
        for (let y = -radius; y <= radius; y++) {
            if (Math.sqrt(x*x + y*y) <= radius) {
                count++;
            }
        }
    }
    return count;
}

async function safeMoveTo(x, y) {
    let attempts = 0;
    while (attempts < 10) {
        mapState = 'UNKNOWN';
        let forceReset = (attempts > 3);
        window.postMessage({ type: 'OH_CMD', action: 'move', x: x, y: y, force: forceReset }, '*');

        let ackWait = 0;
        while (mapState === 'UNKNOWN' && ackWait < 20) {
            await sleep(50);
            ackWait++;
        }

        if (mapState === 'OK') return true;
        await sleep(500);
        attempts++;
    }
    return false;
}

// ==========================================
// 6. SCANNER ENGINE
// ==========================================
async function startScan() {
    if (!requestBlueprint) {
        alert("Please move the map first.");
        return;
    }

    saveSettings();

    const centerVal = document.getElementById('oh-coords').value.split('|').map(Number);
    const cX = centerVal[0] || 0;
    const cY = centerVal[1] || 0;
    const mode = document.getElementById('oh-mode').value;

    await safeMoveTo(cX, cY);
    await sleep(1000);

    if ('wakeLock' in navigator) {
        try { screenLock = await navigator.wakeLock.request('screen'); } catch (e) {}
    }

    isScanning = true;
    resultsMap.clear();
    scannedKeys.clear();
    failedBlocks = [];
    skippedOases = [];

    const radius = parseInt(document.getElementById('oh-radius').value) || 20;

    stats = {
        tilesChecked: 0,
        skippedBlocks: 0,
        ghostBlocks: 0,
        totalExpected: calculateTotalExpectedTiles(cX, cY, radius),
        validScanned: 0
    };

    document.getElementById('oh-results-container').innerHTML = '';
    document.getElementById('oh-start-btn').style.display = 'none';
    document.getElementById('oh-stop-btn').style.display = 'block';
    updateStatusText();

    const settings = { radius: radius, center: [cX, cY] };
    let targets = [];

    if (mode === 'DB') {
        log(`Mode: DB Update (${knownOases.size} items)`);
        if (knownOases.size === 0) {
            alert("Database is empty!");
            stopScan();
            return;
        }

        let filteredCount = 0;
        knownOases.forEach(key => {
            const [ox, oy] = key.split('|').map(Number);
            let dx = Math.abs(ox - cX);
            let dy = Math.abs(oy - cY);
            if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
            if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
            const dist = Math.sqrt(dx*dx + dy*dy);

            if (dist <= settings.radius) {
                targets.push({ x: ox, y: oy });
                filteredCount++;
            }
        });

        if(targets.length === 0) {
            log("No DB entries within radius.");
            stopScan();
            return;
        }
        log(`Scanning ${filteredCount} known locations...`);

    } else {
        log(`Mode: GRID Discovery (R=${settings.radius})`);
        const blockSize = 20;
        const startX = Math.floor((cX - settings.radius) / blockSize) * blockSize;
        const endX = Math.ceil((cX + settings.radius) / blockSize) * blockSize;
        const startY = Math.floor((cY - settings.radius) / blockSize) * blockSize;
        const endY = Math.ceil((cY + settings.radius) / blockSize) * blockSize;

        for (let x = startX; x <= endX; x += blockSize) {
            for (let y = startY; y <= endY; y += blockSize) {
                let bCx = x + 10;
                let bCy = y + 10;
                let dx = Math.abs(bCx - cX);
                let dy = Math.abs(bCy - cY);
                if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
                if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;

                if (Math.sqrt(dx*dx + dy*dy) <= settings.radius + 20) {
                    targets.push({ x, y });
                }
            }
        }
    }

    targets.sort((a, b) => {
        const distA = Math.sqrt(Math.pow(a.x - cX, 2) + Math.pow(a.y - cY, 2));
        const distB = Math.sqrt(Math.pow(b.x - cX, 2) + Math.pow(b.y - cY, 2));
        return distA - distB;
    });

    const totalPasses = (mode === 'GRID') ? 3 : 1;

    const workerBlob = new Blob([`setInterval(() => postMessage('tick'), 1000);`], { type: 'application/javascript' });
    tickerWorker = new Worker(URL.createObjectURL(workerBlob));
    tickerWorker.onmessage = () => {};

    for (let pass = 1; pass <= totalPasses; pass++) {
        if (!isScanning) break;
        if (totalPasses > 1) {
            log(`>>> PASS ${pass} / ${totalPasses} <<<`);
        }

        for (const t of targets) {
            if (!isScanning) break;

            let x2 = mode === 'DB' ? t.x : t.x + 19;
            let y2 = mode === 'DB' ? t.y : t.y + 19;

            const moved = await safeMoveTo(t.x, t.y);

            if (moved) {
                await sleep(1000);
                try {
                    await processBlock(t.x, x2, t.y, y2, cX, cY, settings.radius);
                } catch (e) { console.error(e); }
            } else {
                log(`Skipped ${t.x}|${t.y} (Frozen)`);
                failedBlocks.push({x: t.x, y: t.y});
            }

            renderResults();
        }
        if (pass < totalPasses) await sleep(2000);
    }

    stopScan();
}

async function processBlock(x0, x1, y0, y1, cX, cY, radius) {
    let attempts = 0;
    const maxRetries = 3;

    while (attempts < maxRetries && isScanning) {
        attempts++;
        try {
            const data = await fetchMapData(x0, x1, y0, y1);

            if (data && data.length > 0) {
                let entityCount = 0;
                data.forEach(t => {
                    const text = t.text || t.t || "";
                    if (t.uid || text.includes("Player") || text.includes("oasis") || text.includes("%")) {
                        entityCount++;
                    }
                });

                if (entityCount === 0) {
                    stats.ghostBlocks++;
                    throw new Error("Ghost");
                }

                stats.tilesChecked += data.length;
                analyzeTiles(data, cX, cY, radius);
                updateStatusText();
                return true;
            }
            throw new Error("Empty");
        } catch (e) {
            if (e.message.includes("Ghost")) {
                await sleep(5000);
            } else {
                await sleep(200);
            }
        }
    }
    stats.skippedBlocks++;
    failedBlocks.push({x: x0, y: y0});
    updateStatusText();
    return false;
}

async function fetchMapData(x0, x1, y0, y1) {
    const bp = requestBlueprint;
    let payload = JSON.parse(bp.bodySample);

    if (payload.data && payload.data[0]) {
        const template = payload.data[0];
        payload.data = [];
        const newBlock = structuredClone(template); // Replaced JSON parse duplication
        if (newBlock.position) {
            newBlock.position.x0 = x0;
            newBlock.position.x1 = x1;
            newBlock.position.y0 = y0;
            newBlock.position.y1 = y1;
        }
        payload.data.push(newBlock);
    }

    const freshUrl = `${bp.url}${bp.url.includes('?') ? '&' : '?'}_ts=${Date.now()}`;
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), 8000);

    try {
        const res = await fetch(freshUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
            body: JSON.stringify(payload),
            credentials: 'include',
            signal: controller.signal
        });
        clearTimeout(id);
        const json = await res.json();
        return extractTileArray(json);
    } catch (err) {
        clearTimeout(id);
        throw err;
    }
}

function extractTileArray(obj) {
    if (!obj) return [];
    if (Array.isArray(obj) && obj.length > 0 && obj[0].position) return obj;
    if (typeof obj === 'object') {
        if (obj.tiles) return extractTileArray(obj.tiles);
        if (obj.data) return extractTileArray(obj.data);
        if (obj.response) return extractTileArray(obj.response);
    }
    return [];
}

function stopScan() {
    isScanning = false;
    if (screenLock) screenLock.release();
    if (tickerWorker) { tickerWorker.terminate(); tickerWorker = null; }
    document.getElementById('oh-start-btn').style.display = 'block';
    document.getElementById('oh-stop-btn').style.display = 'none';
    const msg = stats.skippedBlocks > 0 ? `Scan Done. Found ${resultsMap.size}. ⚠️ Skipped ${stats.skippedBlocks}.` : `Scan Done. Found ${resultsMap.size} oases.`;
    document.getElementById('oh-status').innerText = msg;
    saveScanData();
}

function updateStatusText() {
    const ghost = stats.ghostBlocks > 0 ? ` 👻${stats.ghostBlocks}` : '';
    const skipped = stats.skippedBlocks > 0 ? ` ⚠️${stats.skippedBlocks}` : '';
    let pct = 0;
    if (stats.totalExpected > 0) {
        pct = Math.round((stats.validScanned / stats.totalExpected) * 100);
    }
    document.getElementById('oh-status').innerText = `Progress: ${stats.validScanned} / ${stats.totalExpected} (${pct}%) | Found: ${resultsMap.size}${ghost}${skipped}`;
}
