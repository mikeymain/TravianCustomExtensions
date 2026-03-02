/**
 * analyzer.js — Tile analysis, metrics calculation, grading, and result rendering
 */

// ==========================================
// 7. ANALYSIS LOGIC
// ==========================================

function analyzeTiles(tiles, cX, cY, radius) {
    let dbUpdated = false;

    tiles.forEach(tile => {
        if (!tile.position) return;
        let rawX = parseInt(tile.position.x);
        let rawY = parseInt(tile.position.y);

        let normX = rawX, normY = rawY;
        const limit = Math.floor(MAP_SIZE / 2);
        while (normX > limit) normX -= MAP_SIZE;
        while (normX < -limit) normX += MAP_SIZE;
        while (normY > limit) normY -= MAP_SIZE;
        while (normY < -limit) normY += MAP_SIZE;

        const key = `${normX}|${normY}`;

        const isNew = !scannedKeys.has(key);
        if (isNew) scannedKeys.add(key);

        if (isNew && cX !== undefined && cX !== null) {
            let dx = Math.abs(normX - cX);
            let dy = Math.abs(normY - cY);
            if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
            if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
            if (Math.sqrt(dx*dx + dy*dy) <= radius) {
                stats.validScanned++;
            }
        }

        const text = tile.text || tile.t || "";
        const title = tile.title || "";
        const isOasis = title.includes("{k.fo}") || text.toLowerCase().includes("oasis") || text.includes("%");

        if (!isOasis && !text.match(/u\d+.*val/)) return;

        if (!knownOases.has(key)) {
            knownOases.add(key);
            dbUpdated = true;
        }

        if ((tile.uid && tile.uid > 0) || text.includes("Player:") || text.includes("Alliance:")) return;

        const unitsFound = [];
        let match;

        // Reusing centralized regex to prevent memory thrashing
        UNIT_REGEX.lastIndex = 0;
        while ((match = UNIT_REGEX.exec(text)) !== null) {
            const uId = parseInt(match[1]);
            const count = parseInt(match[2]);
            if (ANIMAL_STATS[uId]) {
                unitsFound.push({ id: uId, count: count });
            }
        }

        if(unitsFound.length === 0) return;

        resultsMap.set(key, { x: normX, y: normY, animals: unitsFound });
    });

    if (dbUpdated) saveDatabase();
    if (resultsMap.size % 20 === 0) saveScanData();
}

function calculateMetrics(oasis, s) {
    let dx = Math.abs(oasis.x - s.cx);
    let dy = Math.abs(oasis.y - s.cy);
    if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
    if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
    const dist = Math.sqrt(dx*dx + dy*dy);

    let totalDef = 0;
    oasis.animals.forEach(u => totalDef += (ANIMAL_STATS[u.id].def * u.count));

    const finalDef = totalDef + OASIS_BASE_DEF;
    const heroOff = Math.max(1, s.heroOff);
    const isHeroStronger = heroOff > finalDef;
    const ratio = isHeroStronger ? (finalDef / heroOff) : (heroOff / finalDef);
    const L = Math.pow(ratio, 1.5);
    const NKP = isHeroStronger ? (1 / (1 + L)) : (L / (1 + L));

    let realizedRes = 0, realizedXP = 0;
    oasis.animals.forEach(u => {
        const stats = ANIMAL_STATS[u.id];
        const killed = Math.round(u.count * NKP);
        realizedRes += (stats.res * killed);
        realizedXP += (stats.xp * killed);
    });

    let hpLoss = isHeroStronger ? (100 * L / (1 + L)) : (100 * (1 - (L / (1 + L))));
    hpLoss = Math.max(0, Math.min(100, hpLoss - s.dmgRed));

    let timeHours = 0;
    if (dist <= 20) timeHours = dist / s.speed;
    else timeHours = (20 / s.speed) + ((dist - 20) / (s.speed * (1 + 0.1 * s.tsLvl)));

    const oneWayMinutes = Math.max(1, Math.round(timeHours * 60));

    const roundTripMinutes = Math.max(1, Math.round(timeHours * 60) * 2);
    const rpm = realizedRes / roundTripMinutes;

    const hpPenalty = 1 + Math.pow(hpLoss / 100, 2);
    const finalScore = realizedRes / (roundTripMinutes * hpPenalty);

    return {
        dist: dist.toFixed(1),
        res: realizedRes,
        rpm: rpm,
        xp: realizedXP,
        hp: hpLoss.toFixed(0),
        time: (timeHours*60).toFixed(1),
        score: finalScore,
        grade: ''
    };
}

function calculateTroopMetrics(oasis, troopUnits, cx, cy, tsLvl) {
    let dx = Math.abs(oasis.x - cx);
    let dy = Math.abs(oasis.y - cy);
    if (dx > MAP_SIZE / 2) dx = MAP_SIZE - dx;
    if (dy > MAP_SIZE / 2) dy = MAP_SIZE - dy;
    const dist = Math.sqrt(dx * dx + dy * dy);

    let totalAtk = 0;
    troopUnits.forEach(({ unit, count, smithyLvl }) => {
        const effectiveAtk = unit.atk * (1 + 0.015 * (smithyLvl || 0));
        totalAtk += effectiveAtk * count;
    });

    if (totalAtk === 0) return null;

    let totalDef = 0;
    oasis.animals.forEach(u => { totalDef += ANIMAL_STATS[u.id].def * u.count; });
    const oasisDef = totalDef + OASIS_BASE_DEF;

    const stronger = totalAtk > oasisDef;
    const ratio = stronger ? (oasisDef / totalAtk) : (totalAtk / oasisDef);
    const L = Math.pow(ratio, 1.5);
    const NKP = stronger ? (1 / (1 + L)) : (L / (1 + L));
    const troopLossFrac = stronger ? (L / (1 + L)) : (1 / (1 + L));

    let oasisRes = 0;
    oasis.animals.forEach(u => {
        const killed = Math.round(u.count * NKP);
        oasisRes += ANIMAL_STATS[u.id].res * killed;
    });

    let troopLossRes = 0;
    troopUnits.forEach(({ unit, count }) => {
        const lost = Math.round(count * troopLossFrac);
        troopLossRes += lost * TROOP_UNIT_COST(unit.cost);
    });

    const netRes = oasisRes - troopLossRes;

    const speeds = troopUnits.filter(({ count }) => count > 0).map(({ unit }) => unit.spd);
    const marchSpd = speeds.length > 0 ? Math.min(...speeds) : 1;

    let timeHours = 0;
    if (dist <= 20) timeHours = dist / marchSpd;
    else timeHours = (20 / marchSpd) + ((dist - 20) / (marchSpd * (1 + 0.1 * tsLvl)));

    const oneWayMinutes = Math.max(1, Math.round(timeHours * 60));
    const rpm = netRes / oneWayMinutes;

    return {
        dist: dist.toFixed(1),
        oasisRes,
        troopLossRes,
        netRes,
        rpm,
        time: (timeHours * 60).toFixed(1),
        score: rpm,
        grade: ''
    };
}

function assignGrades(list) {
    if (list.length === 0) return;
    const scores = list.map(o => o.score).sort((a, b) => b - a);
    const top25 = scores[Math.floor(scores.length * 0.25)] ?? scores[0];
    const top50 = scores[Math.floor(scores.length * 0.50)] ?? scores[0];
    const top75 = scores[Math.floor(scores.length * 0.75)] ?? scores[0];

    list.forEach(o => {
        if (o.score >= top25) o.grade = 'S';
        else if (o.score >= top50) o.grade = 'A';
        else if (o.score >= top75) o.grade = 'B';
        else o.grade = 'C';
    });
}

function renderResults() {
    const activeTab = document.querySelector('.oh-tab.active')?.dataset.tab || 'hero';
    if (activeTab === 'troops') {
        renderTroopTab();
    } else {
        renderHeroTab();
    }
}

function renderHeroTab() {
    const centerVal = document.getElementById('oh-coords').value.split('|').map(Number);
    const settings = {
        cx: centerVal[0] || 0,
        cy: centerVal[1] || 0,
        radius: parseInt(document.getElementById('oh-radius').value) || 25,
        heroOff: parseInt(document.getElementById('oh-hero-off').value) || 1000,
        dmgRed: parseInt(document.getElementById('oh-dmg-red').value) || 0,
        maxHp: parseInt(document.getElementById('oh-max-hp').value) || 100,
        tsLvl: parseInt(document.getElementById('oh-ts-lvl').value) || 0,
        speed: parseInt(document.getElementById('oh-speed').value) || 7
    };

    const sortMode = document.getElementById('oh-sort-order').value || 'rpm';
    skippedOases = [];

    const list = [];
    resultsMap.forEach(o => {
        const m = calculateMetrics(o, settings);
        const inRadius = parseFloat(m.dist) <= settings.radius;
        const validHp = parseInt(m.hp) <= settings.maxHp;
        if (inRadius && validHp) {
            list.push({ ...o, ...m });
        } else {
            const reason = !inRadius
                ? `Dist ${m.dist} > ${settings.radius}`
                : `HP -${m.hp}% > ${settings.maxHp}%`;
            skippedOases.push({ x: o.x, y: o.y, reason });
        }
    });

    list.sort((a, b) => {
        switch (sortMode) {
            case 'dist':  return parseFloat(a.dist) - parseFloat(b.dist);
            case 'res':   return b.res - a.res;
            case 'score': return b.score - a.score;
            case 'rpm':
            default:      return b.rpm - a.rpm;
        }
    });

    assignGrades(list);

    const container = document.getElementById('oh-results-container');
    if (list.length === 0 && resultsMap.size > 0) {
        container.innerHTML = `<div style="padding:10px;text-align:center;color:#fb923c;font-size:10px;">Hidden by filters (HP/Radius)<br>Total found: ${escapeHTML(String(resultsMap.size))}</div>`;
        return;
    }
    if (list.length === 0) {
        container.innerHTML = '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No oases found yet...</div>';
        return;
    }

    const halfMap = (MAP_SIZE - 1) / 2;
    let html = '';
    list.slice(0, 20).forEach((o, i) => {
        const hpNum = parseInt(o.hp);
        let hpClass = 'oh-hp-ok';
        if (hpNum > 50) hpClass = 'oh-hp-high';
        else if (hpNum > 25) hpClass = 'oh-hp-mid';
        else if (hpNum > 10) hpClass = 'oh-hp-low';

        const g = o.grade.toLowerCase();
        const targetMapId = (-o.y + halfMap) * MAP_SIZE + (o.x + halfMap) + 1;
        html += `
            <div class="oh-result-row oh-grade-${g}">
                <div class="oh-rank">#${i + 1}</div>
                <div class="oh-result-info">
                    <div class="oh-result-main">
                        ${escapeHTML(o.res.toLocaleString())}&#x20;res
                        <span class="oh-result-rpm">⚡${escapeHTML(o.rpm.toFixed(0))}/m</span>
                        <span class="oh-grade-badge">${escapeHTML(o.grade)}</span>
                    </div>
                    <div class="oh-result-meta">
                        <span>📏${escapeHTML(o.dist)}</span>
                        <span>⏳${escapeHTML(o.time)}m</span>
                        <span class="${hpClass}">💔-${escapeHTML(o.hp)}%</span>
                        <span>🎓${escapeHTML(o.xp)}xp</span>
                    </div>
                </div>
                <a href="/build.php?gid=16&tt=2&eventType=4&targetMapId=${targetMapId}" class="oh-result-link oh-rally-go" target="_blank">Go</a>
            </div>`;
    });

    container.innerHTML = html;

    const RALLY_KEY = 'OH_RALLY_PREFILL_' + location.hostname;
    container.querySelectorAll('.oh-rally-go').forEach(a => {
        a.addEventListener('click', () => {
            localStorage.setItem(RALLY_KEY, JSON.stringify({ hero: true, ts: Date.now() }));
        });
    });
}

// Minimum attack multiplier needed for ≤10% troop loss:
// troopLossFrac = L/(1+L) ≤ 0.10  →  L ≤ 1/9  →  (def/atk)^1.5 ≤ 1/9
// → def/atk ≤ 9^(-2/3) ≈ 0.2321  →  atk ≥ def * 4.31
const MIN_LOSS_ATK_MULTIPLIER = 4.31;

// Safety factor applied on top of current oasis defense to account for
// animals that may respawn while troops are marching (Travian respawn fills
// up to the oasis cap, so a 20% buffer covers most partial-refill cases).
const SPAWN_SAFETY_FACTOR = 1.2;

function renderTroopTabPreview(container, tribe, cx, cy, radius, tsLvl, sortMode) {
    if (resultsMap.size === 0) {
        container.innerHTML = '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No oases found yet...</div>';
        return;
    }

    // Pick the unit selected in the preview dropdown (default: fastest)
    const previewSel = document.getElementById('oh-preview-unit');
    const previewVal = previewSel ? previewSel.value : 'fastest';
    const previewUnit = previewVal === 'fastest'
        ? tribe.units.reduce((best, u) => u.spd > best.spd ? u : best)
        : tribe.units.find(u => u.id === previewVal) || tribe.units[0];

    const smithyEl = document.getElementById(`oh-smithy-${previewUnit.id}`);
    const previewSmithyLvl = smithyEl ? (parseInt(smithyEl.value) || 0) : 0;
    const previewEffectiveAtk = previewUnit.atk * (1 + 0.015 * previewSmithyLvl);

    // Troop slot in the rally point form: troop[t1]–troop[t10] maps to
    // the unit's position within its tribe (global ID → 1-based within-tribe slot)
    const troopSlot = ((parseInt(previewUnit.id.substring(1)) - 1) % 10) + 1;

    const list = [];
    resultsMap.forEach(o => {
        let totalDef = 0;
        o.animals.forEach(u => { totalDef += ANIMAL_STATS[u.id].def * u.count; });
        const oasisDef = totalDef + OASIS_BASE_DEF;
        const minCount = Math.ceil(oasisDef * SPAWN_SAFETY_FACTOR * MIN_LOSS_ATK_MULTIPLIER / previewEffectiveAtk);

        const m = calculateTroopMetrics(o, [{ unit: previewUnit, count: minCount, smithyLvl: previewSmithyLvl }], cx, cy, tsLvl);
        if (!m) return;
        if (parseFloat(m.dist) <= radius) {
            list.push({ ...o, ...m, minCount });
        }
    });

    list.sort((a, b) => {
        switch (sortMode) {
            case 'dist':  return parseFloat(a.dist) - parseFloat(b.dist);
            case 'res':   return b.netRes - a.netRes;
            case 'score':
            case 'rpm':
            default:      return b.rpm - a.rpm;
        }
    });
    assignGrades(list);

    const topList = list.slice(0, 20);

    if (topList.length === 0) {
        container.innerHTML = '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No high-value oases in range</div>';
        return;
    }

    let html = `<div style="padding:4px 4px 6px;font-size:9px;color:#555;border-bottom:1px solid #1a1a1a;margin-bottom:2px;">
        Preview — min ${escapeHTML(previewUnit.name)}s to clear (≤10% loss, +20% spawn buffer)
    </div>`;

    const RALLY_KEY = 'OH_RALLY_PREFILL_' + location.hostname;
    const halfMap = (MAP_SIZE - 1) / 2; // 200 — distance from origin to map edge

    topList.forEach((o, i) => {
        const g = o.grade.toLowerCase();
        // Travian row-major cell ID: row 0 is at the top (y=+200), so y is negated.
        // Formula: (-y+200)*401 + (x+200) + 1
        const targetMapId = (-o.y + halfMap) * MAP_SIZE + (o.x + halfMap) + 1;
        const rallyUrl = `/build.php?gid=16&tt=2&eventType=4&targetMapId=${targetMapId}`;

        html += `
            <div class="oh-result-row oh-grade-${g}">
                <div class="oh-rank">#${i + 1}</div>
                <div class="oh-result-info">
                    <div class="oh-result-main">
                        <span class="oh-result-positive">+${escapeHTML(o.netRes.toLocaleString())}&#x20;net</span>
                        <span class="oh-result-rpm">⚡${escapeHTML(o.rpm.toFixed(0))}/m</span>
                        <span class="oh-grade-badge">${escapeHTML(o.grade)}</span>
                    </div>
                    <div class="oh-result-meta">
                        <span>📏${escapeHTML(o.dist)}</span>
                        <span>⏳${escapeHTML(o.time)}m</span>
                        <span style="color:#60a5fa;">🗡️${escapeHTML(String(o.minCount))} ${escapeHTML(previewUnit.name)}s</span>
                    </div>
                </div>
                <a href="${rallyUrl}"
                   class="oh-result-link oh-rally-go"
                   target="_blank"
                   data-slot="${troopSlot}"
                   data-count="${o.minCount}">Go</a>
            </div>`;
    });

    container.innerHTML = html;

    container.querySelectorAll('.oh-rally-go').forEach(a => {
        a.addEventListener('click', () => {
            localStorage.setItem(RALLY_KEY, JSON.stringify({
                troops: { [a.dataset.slot]: a.dataset.count },
                ts: Date.now()
            }));
        });
    });
}

function renderTroopTab() {
    const container = document.getElementById('oh-results-container');
    const tribeId = detectTribe();

    if (!tribeId || !TROOP_DATA[tribeId]) {
        container.innerHTML = '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">Tribe not detected</div>';
        return;
    }

    const tribe = TROOP_DATA[tribeId];

    const centerVal = document.getElementById('oh-coords').value.split('|').map(Number);
    const cx = centerVal[0] || 0;
    const cy = centerVal[1] || 0;
    const radius = parseInt(document.getElementById('oh-radius').value) || 25;
    const tsLvl = parseInt(document.getElementById('oh-ts-lvl').value) || 0;
    const sortMode = document.getElementById('oh-sort-order').value || 'rpm';

    const troopUnits = [];
    tribe.units.forEach(unit => {
        const el = document.getElementById(`oh-troop-${unit.id}`);
        const smithyEl = document.getElementById(`oh-smithy-${unit.id}`);
        const count = el ? (parseInt(el.value) || 0) : 0;
        const smithyLvl = smithyEl ? (parseInt(smithyEl.value) || 0) : 0;
        if (count > 0) troopUnits.push({ unit, count, smithyLvl });
    });

    if (troopUnits.length === 0) {
        renderTroopTabPreview(container, tribe, cx, cy, radius, tsLvl, sortMode);
        return;
    }

    const list = [];
    resultsMap.forEach(o => {
        const m = calculateTroopMetrics(o, troopUnits, cx, cy, tsLvl);
        if (!m) return;
        if (parseFloat(m.dist) <= radius) {
            list.push({ ...o, ...m });
        }
    });

    list.sort((a, b) => {
        if (a.netRes < 0 && b.netRes >= 0) return 1;
        if (b.netRes < 0 && a.netRes >= 0) return -1;
        switch (sortMode) {
            case 'dist':  return parseFloat(a.dist) - parseFloat(b.dist);
            case 'res':   return b.netRes - a.netRes;
            case 'score':
            case 'rpm':
            default:      return b.rpm - a.rpm;
        }
    });

    assignGrades(list.filter(o => o.netRes >= 0));
    list.filter(o => o.netRes < 0).forEach(o => { o.grade = 'C'; });

    if (list.length === 0 && resultsMap.size > 0) {
        container.innerHTML = `<div style="padding:10px;text-align:center;color:#fb923c;font-size:10px;">No oases in radius. Found ${escapeHTML(String(resultsMap.size))} total.</div>`;
        return;
    }
    if (list.length === 0) {
        container.innerHTML = '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No oases found yet...</div>';
        return;
    }

    const halfMap = (MAP_SIZE - 1) / 2;
    let html = '';
    list.slice(0, 20).forEach((o, i) => {
        const g = o.grade.toLowerCase();
        const netClass = o.netRes >= 0 ? 'oh-result-positive' : 'oh-result-negative';
        const netSign = o.netRes >= 0 ? '+' : '';
        const targetMapId = (-o.y + halfMap) * MAP_SIZE + (o.x + halfMap) + 1;

        html += `
            <div class="oh-result-row oh-grade-${g}">
                <div class="oh-rank">#${i + 1}</div>
                <div class="oh-result-info">
                    <div class="oh-result-main">
                        <span class="${netClass}">${netSign}${escapeHTML(o.netRes.toLocaleString())}&#x20;net</span>
                        <span class="oh-result-rpm">⚡${escapeHTML(o.rpm.toFixed(0))}/m</span>
                        <span class="oh-grade-badge">${escapeHTML(o.grade)}</span>
                    </div>
                    <div class="oh-result-meta">
                        <span>📏${escapeHTML(o.dist)}</span>
                        <span>⏳${escapeHTML(o.time)}m</span>
                        <span class="oh-result-negative">💀-${escapeHTML(o.troopLossRes.toLocaleString())}</span>
                    </div>
                </div>
                <a href="/build.php?gid=16&tt=2&eventType=4&targetMapId=${targetMapId}" class="oh-result-link oh-rally-go" target="_blank">Go</a>
            </div>`;
    });

    container.innerHTML = html;

    const RALLY_KEY = 'OH_RALLY_PREFILL_' + location.hostname;
    const troops = {};
    troopUnits.forEach(({ unit, count }) => {
        const slot = ((parseInt(unit.id.substring(1)) - 1) % 10) + 1;
        troops[slot] = count;
    });
    container.querySelectorAll('.oh-rally-go').forEach(a => {
        a.addEventListener('click', () => {
            localStorage.setItem(RALLY_KEY, JSON.stringify({ troops, ts: Date.now() }));
        });
    });
}
