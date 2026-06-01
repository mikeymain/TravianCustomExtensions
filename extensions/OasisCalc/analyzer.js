/**
 * analyzer.js — Tile processing and result rendering
 */

function getSourceMap(_scanMode) {
  return resultsMap;
}

function analyzeTiles(tiles, cX, cY, radius) {
  let dbUpdated = false;
  // Update mode: only refresh animal data for oases already in the DB.
  // Discovery mode: add every newly-seen oasis to the DB.
  const scanMode = document.getElementById("_vpmode")?.value || "GRID";
  const updateOnly = scanMode === "DB";

  // Deferred server type detection: if still unknown, check scanned tiles
  // for players with tribeId > 3 (map API includes tribe data per tile)
  if (!detectedServerType) {
    for (const tile of tiles) {
      const tid = tile.tribeId || tile.tribe;
      if (tid && parseInt(tid) > 3) {
        detectedServerType = parseInt(tid) >= 8 ? "6-tribe" : "5-tribe";
        TROOP_DATA =
          detectedServerType === "6-tribe"
            ? TROOP_DATA_REBALANCED
            : TROOP_DATA_ORIGINAL;
        updateServerTypeBadge();
        debug(
          "DETECT",
          `Server type detected from scan: ${detectedServerType}`,
        );
        break;
      }
    }
  }

  tiles.forEach((tile) => {
    if (!tile.position) return;
    let rawX = parseInt(tile.position.x);
    let rawY = parseInt(tile.position.y);

    let normX = rawX,
      normY = rawY;
    const limit = Math.floor(MAP_SIZE / 2);
    while (normX > limit) normX -= MAP_SIZE;
    while (normX < -limit) normX += MAP_SIZE;
    while (normY > limit) normY -= MAP_SIZE;
    while (normY < -limit) normY += MAP_SIZE;

    const key = `${normX}|${normY}`;

    // Mark this tile's viewport block as covered (passive + gap-fill)
    _markCovered(normX, normY);

    const isNew = !scannedKeys.has(key);
    if (isNew) scannedKeys.add(key);

    if (isNew && cX !== undefined && cX !== null) {
      const dx = torusDelta(normX, cX);
      const dy = torusDelta(normY, cY);
      if (dx * dx + dy * dy <= radius * radius) {
        stats.validScanned++;
      }
    }

    const text = tile.text || tile.t || "";
    const title = tile.title || "";
    const isOasis =
      title.includes("{k.fo}") ||
      text.toLowerCase().includes("oasis") ||
      text.includes("%");

    if (!isOasis && !text.match(/u\d+.*val/)) return;

    // In Update mode, skip oases that aren't already in the DB — the user
    // only wants to refresh animal data for previously-discovered oases.
    if (updateOnly && !knownOases.has(key)) return;

    sessionScannedOases.add(key);
    if (!knownOases.has(key)) {
      knownOases.add(key);
      dbUpdated = true;
    }

    if (
      (tile.uid && tile.uid > 0) ||
      text.includes("Player:") ||
      text.includes("Alliance:")
    ) {
      // Authoritative: oasis is no longer wild. Drop stale animal history
      // so the Results tab does not display old counts for an oasis a player
      // has settled. Distinct from the empty-animal branch below (NOT
      // authoritative — see learnings.md 2026-04-21).
      resultsMap.delete(key);
      return;
    }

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

    if (unitsFound.length === 0) {
      // Oasis confirmed but currently shows no animals — prune only the live
      // session map. Do NOT delete from storedResultsMap: a single empty read
      // is not authoritative evidence that history should be wiped, and tile
      // batches during page load often lack unit data for non-viewport tiles.
      // Wiping history here was the root cause of the DB-reset bug.
      resultsMap.delete(key);
      return;
    }

    resultsMap.set(key, { x: normX, y: normY, animals: unitsFound });
  });

  if (dbUpdated) saveDatabase();
  saveScanData();
  _debouncedRender();
}

let _renderTimer = 0;
function _debouncedRender() {
  clearTimeout(_renderTimer);
  _renderTimer = setTimeout(renderResults, 50);
}

function calculateMetrics(oasis, s) {
  const dx = torusDelta(oasis.x, s.cx);
  const dy = torusDelta(oasis.y, s.cy);
  const dist = Math.sqrt(dx * dx + dy * dy);

  let totalDef = 0;
  oasis.animals.forEach((u) => (totalDef += ANIMAL_STATS[u.id].def * u.count));

  const finalDef = totalDef + OASIS_BASE_DEF;
  const heroOff = Math.max(1, s.heroOff);
  const isHeroStronger = heroOff > finalDef;
  const ratio = isHeroStronger ? finalDef / heroOff : heroOff / finalDef;
  const L = Math.pow(ratio, 1.5);
  const NKP = isHeroStronger ? 1 / (1 + L) : L / (1 + L);

  let realizedRes = 0,
    realizedXP = 0;
  oasis.animals.forEach((u) => {
    const stats = ANIMAL_STATS[u.id];
    const killed = Math.round(u.count * NKP);
    realizedRes += stats.res * killed;
    realizedXP += stats.xp * killed;
  });

  let hpLoss = isHeroStronger ? (100 * L) / (1 + L) : 100 * (1 - L / (1 + L));
  hpLoss = Math.max(0, Math.min(100, hpLoss - s.dmgRed));

  let timeHours = 0;
  if (dist <= 20) timeHours = dist / s.speed;
  else timeHours = 20 / s.speed + (dist - 20) / (s.speed * (1 + 0.1 * s.tsLvl));

  const oneWayMinutes = Math.max(1, Math.round(timeHours * 60));

  const mapTier = parseInt(document.getElementById("_vphero-map")?.value) || 0;
  const mapReturnBonus = [0, 0.3, 0.4, 0.5][mapTier] ?? 0;
  const returnMinutes = Math.round(timeHours * 60 * (1 - mapReturnBonus));
  const roundTripMinutes = Math.max(1, oneWayMinutes + returnMinutes);
  const rpm = realizedRes / roundTripMinutes;

  // Resources per HP point spent
  const resPerHp = hpLoss > 1 ? Math.round(realizedRes / hpLoss) : realizedRes;

  // Risk-adjusted RPM scoring
  const risk = getRiskThresholds(s.riskLevel);
  const safetyMul =
    hpLoss > 1 ? 1 / (1 + Math.pow(hpLoss / risk.hp, RISK_STEEPNESS)) : 1.0;
  const safeRpm = rpm * safetyMul;
  const rawScore = Math.pow(safeRpm, 0.8) * Math.pow(realizedXP + 1, 0.2);

  return {
    dist: dist.toFixed(1),
    res: realizedRes,
    rpm: rpm,
    xp: realizedXP,
    hp: hpLoss.toFixed(0),
    time: (timeHours * 60).toFixed(1),
    resPerHp: resPerHp,
    rawScore: rawScore,
    score: 0,
  };
}

const _serverSpeed = (() => {
  const speedMatch = window.location.hostname.match(/\.x(\d+)\./);
  const rawSpeed = speedMatch ? parseInt(speedMatch[1]) : 1;
  // Travian Troop Speed Logic:
  // 1x -> 1x, 2-5x -> 2x, 10x -> 4x
  if (rawSpeed >= 2 && rawSpeed <= 5) return 2;
  if (rawSpeed == 10) return 4;
  return rawSpeed;
})();

function detectServerSpeed() {
  return _serverSpeed;
}

function calculateTroopMetrics(
  oasis,
  troopUnits,
  cx,
  cy,
  tsLvl,
  hero,
  riskLevel,
) {
  const serverSpeed = detectServerSpeed();

  const dx = torusDelta(oasis.x, cx);
  const dy = torusDelta(oasis.y, cy);
  const dist = Math.sqrt(dx * dx + dy * dy);

  let totalAtk = 0;
  troopUnits.forEach(({ unit, count, smithyLvl }) => {
    const effectiveAtk = unit.atk * (1 + 0.015 * (smithyLvl || 0));
    totalAtk += effectiveAtk * count;
  });

  if (hero) totalAtk += hero.off;

  if (totalAtk === 0) return null;

  let totalDef = 0;
  oasis.animals.forEach((u) => {
    totalDef += ANIMAL_STATS[u.id].def * u.count;
  });
  const oasisDef = totalDef + OASIS_BASE_DEF;

  const stronger = totalAtk > oasisDef;
  const ratio = stronger ? oasisDef / totalAtk : totalAtk / oasisDef;
  const L = Math.pow(ratio, 1.5);
  const NKP = stronger ? 1 / (1 + L) : L / (1 + L);
  const troopLossFrac = stronger ? L / (1 + L) : 1 / (1 + L);

  let oasisRes = 0;
  let oasisXP = 0;
  oasis.animals.forEach((u) => {
    const killed = Math.round(u.count * NKP);
    oasisRes += ANIMAL_STATS[u.id].res * killed;
    oasisXP += ANIMAL_STATS[u.id].xp * killed;
  });

  let troopLossRes = 0;
  let troopLossCount = 0;
  troopUnits.forEach(({ unit, count }) => {
    const lost = Math.round(count * troopLossFrac);
    troopLossRes += lost * TROOP_UNIT_COST(unit.cost);
    troopLossCount += lost;
  });

  let heroHpLoss = null;
  if (hero) {
    heroHpLoss = Math.max(
      0,
      Math.min(100, Math.round(troopLossFrac * 100 - (hero.dmgRed || 0))),
    );
  }

  const netRes = oasisRes - troopLossRes;

  const speeds = troopUnits
    .filter(({ count }) => count > 0)
    .map(({ unit }) => unit.spd * serverSpeed);
  if (hero) speeds.push(hero.speed);
  const marchSpd = speeds.length > 0 ? Math.min(...speeds) : 1;

  let timeHours = 0;
  if (dist <= 20) timeHours = dist / marchSpd;
  else timeHours = 20 / marchSpd + (dist - 20) / (marchSpd * (1 + 0.1 * tsLvl));

  const oneWayMinutes = Math.max(1, Math.round(timeHours * 60));
  const roundTripMinutes = Math.max(1, oneWayMinutes * 2);
  const rpm = netRes / roundTripMinutes;

  // Net profit per resource lost in troops
  const resPerLoss = troopLossRes > 0 ? netRes / troopLossRes : netRes;

  // Risk-adjusted RPM scoring
  const risk = getRiskThresholds(riskLevel);
  let rawScore;
  if (netRes <= 0) {
    rawScore = 0;
  } else {
    const lossRatio = oasisRes > 0 ? troopLossRes / oasisRes : 1;
    const troopSafetyMul =
      1 / (1 + Math.pow(lossRatio / risk.loss, RISK_STEEPNESS));
    let heroHpMul = 1.0;
    if (heroHpLoss != null && heroHpLoss > 1) {
      heroHpMul = 1 / (1 + Math.pow(heroHpLoss / risk.hp, RISK_STEEPNESS));
    }
    rawScore = rpm * troopSafetyMul * heroHpMul;
  }

  return {
    dist: dist.toFixed(1),
    oasisRes,
    oasisXP,
    troopLossRes,
    troopLossCount,
    heroHpLoss,
    netRes,
    rpm,
    resPerLoss,
    time: (timeHours * 60).toFixed(1),
    rawScore: rawScore,
    score: 0,
  };
}

function getScoreClass(score) {
  if (score >= 100) return "_vpscore-great";
  if (score >= 60) return "_vpscore-good";
  if (score >= 30) return "_vpscore-mid";
  return "_vpscore-low";
}

function renderResults() {
  const activeTab =
    document.querySelector("._vptab.active")?.dataset.tab || "hero";
  if (activeTab === "troops") {
    renderTroopTab();
  } else {
    renderHeroTab();
  }
}

function getSelectedVillageDid() {
  const sel = document.getElementById("_vpvillage-select");
  if (!sel) return "";
  const opt = sel.options[sel.selectedIndex];
  return (opt && opt.dataset.did) || "";
}

// Shared radius check for key-based sets ("x|y" strings)
function _countKeysInRadius(set, cx, cy, radius) {
  const r2 = radius * radius;
  let count = 0;
  set.forEach((key) => {
    const sep = key.indexOf("|");
    const dx = torusDelta(+key.substring(0, sep), cx);
    const dy = torusDelta(+key.substring(sep + 1), cy);
    if (dx * dx + dy * dy <= r2) count++;
  });
  return count;
}

function countKnownOasesInRadius(cx, cy, radius) {
  return _countKeysInRadius(knownOases, cx, cy, radius);
}

function countSessionOasesInRadius(cx, cy, radius) {
  return _countKeysInRadius(sessionScannedOases, cx, cy, radius);
}

function countScannedTilesInRadius(cx, cy, radius) {
  return _countKeysInRadius(scannedKeys, cx, cy, radius);
}

// Cache total tiles per radius — deterministic for a given radius
const _totalTilesCache = new Map();
function countTotalTilesInRadius(radius) {
  if (_totalTilesCache.has(radius)) return _totalTilesCache.get(radius);
  const r2 = radius * radius;
  let count = 0;
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      if (dx * dx + dy * dy <= r2) count++;
    }
  }
  _totalTilesCache.set(radius, count);
  return count;
}

function countResultsInRadius(cx, cy, radius) {
  const r2 = radius * radius;
  let count = 0;
  resultsMap.forEach((o) => {
    const dx = torusDelta(o.x, cx);
    const dy = torusDelta(o.y, cy);
    if (dx * dx + dy * dy <= r2) count++;
  });
  return count;
}

function renderHeroTab() {
  const { cx, cy } = getCoords();
  const settings = {
    cx,
    cy,
    radius: parseInt(document.getElementById("_vpradius").value) || 25,
    heroOff: parseInt(document.getElementById("_vphero-off").value) || 1000,
    dmgRed: parseInt(document.getElementById("_vpdmg-red").value) || 0,
    maxHp: parseInt(document.getElementById("_vpmax-hp").value) || 100,
    tsLvl: parseInt(document.getElementById("_vpts-lvl").value) || 0,
    speed: parseInt(document.getElementById("_vpspeed").value) || 7,
    riskLevel: parseInt(document.getElementById("_vprisk")?.value) || 3,
  };

  const sortMode = document.getElementById("_vpsort-order").value || "score";
  const scanMode = document.getElementById("_vpmode")?.value || "GRID";
  skippedOases = [];

  const source = getSourceMap(scanMode);
  const list = [];
  source.forEach((o) => {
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
      case "dist":
        return parseFloat(a.dist) - parseFloat(b.dist);
      case "res":
        return b.res - a.res;
      case "rpm":
        return b.rpm - a.rpm;
      case "reshp":
        return b.resPerHp - a.resPerHp;
      case "combined":
      default:
        return b.rawScore - a.rawScore;
    }
  });

  const container = document.getElementById("_vpresults-container");
  const knownInRadius = countKnownOasesInRadius(
    settings.cx,
    settings.cy,
    settings.radius,
  );

  const animalsInRadius = countResultsInRadius(
    settings.cx,
    settings.cy,
    settings.radius,
  );

  if (list.length === 0) {
    if (knownInRadius === 0) {
      container.innerHTML =
        '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No oases found yet...</div>';
    } else {
      container.innerHTML = `<div class="_vpcount-line">${escapeHTML(String(animalsInRadius))} oases with animals</div>`;
    }
    return;
  }

  const halfMap = (MAP_SIZE - 1) / 2;
  const villageDid = getSelectedVillageDid();
  let html = `<div class="_vpcount-line">${escapeHTML(String(animalsInRadius))} oases with animals</div>`;
  list.slice(0, 20).forEach((o, i) => {
    const hpCls = hpClass(parseInt(o.hp));
    const scoreClass = getScoreClass(o.rawScore);
    const targetMapId = (-o.y + halfMap) * MAP_SIZE + (o.x + halfMap) + 1;
    const didParam = villageDid ? `&newdid=${villageDid}` : "";
    html += `
            <div class="_vpresult-row">
                <div class="_vprank">#${i + 1}</div>
                <div class="_vpresult-info">
                    <div class="_vpresult-main">
                        <i class="resources_small"></i>${escapeHTML(o.res.toLocaleString())}&#x20;res
                        <span class="_vpresult-rpm">⚡${escapeHTML(o.rpm.toFixed(0))}/m</span>
                    </div>
                    <div class="_vpresult-meta-hero">
                        <span>📏${escapeHTML(o.dist)}</span>
                        <span>⏳${escapeHTML(o.time)}m</span>
                        <span class="${hpCls}">💔-${escapeHTML(o.hp)}%</span>
                        <span>💔${escapeHTML(String(o.resPerHp))}/hp</span>
                        <span class="_vpresult-xp">⭐${escapeHTML(String(o.xp))}xp</span>
                        <span class="${scoreClass}">🏆${escapeHTML(String(o.rawScore.toFixed(0)))}</span>
                    </div>
                </div>
                <a href="/karte.php?x=${o.x}&y=${o.y}" class="_vpresult-link _vpmap-go">(${o.x}|${o.y})</a>
                <a href="/build.php?gid=16&tt=2&eventType=4&targetMapId=${targetMapId}${didParam}" class="_vpresult-link _vprally-go" target="_blank">Go</a>
            </div>`;
  });

  container.innerHTML = html;

  const rk = rallyKey();
  container.querySelectorAll("._vprally-go").forEach((a) => {
    a.addEventListener("click", () => {
      sessionStorage.setItem(
        rk,
        JSON.stringify({ hero: true, ts: Date.now() }),
      );
    });
  });
}

const SMITHY_ATTACK_BONUS = 0.015; // Attack bonus per smithy level (1.5%)

function calculateOptimalTroopCount(
  oasis,
  unit,
  smithyLvl,
  _cx,
  _cy,
  _tsLvl,
  hero,
  riskLevel,
  maxTroopsCap,
) {
  const effectiveAtk = unit.atk * (1 + SMITHY_ATTACK_BONUS * smithyLvl);
  if (effectiveAtk <= 0) return 1;

  const heroOff = hero ? hero.off : 0;
  const totalRawDef = oasis.animals.reduce(
    (sum, a) => sum + ANIMAL_STATS[a.id].def * a.count,
    0,
  );
  const oasisDef = totalRawDef + OASIS_BASE_DEF;

  const unitCost = unit.cost.reduce((s, v) => s + v, 0);

  // netResAt(c): net resources at count c.
  const netResAt = (c) => {
    const L = Math.pow(oasisDef / (c * effectiveAtk + heroOff), 1.5);
    const NKP = 1 / (1 + L);
    let oR = 0;
    oasis.animals.forEach(
      (a) => (oR += ANIMAL_STATS[a.id].res * Math.round(a.count * NKP)),
    );
    return oR - Math.round((c * L) / (1 + L)) * unitCost;
  };

  // countForLossFrac(t): troops needed so troopLossFrac < t.
  // troopLossFrac < t  →  L < t/(1-t)  →  atk > def × ((1-t)/t)^(2/3)
  const countForLossFrac = (t) =>
    Math.max(
      1,
      Math.ceil(
        (oasisDef * Math.pow((1 - t) / t, 2 / 3) - heroOff) / effectiveAtk,
      ),
    );

  // Loss-frac targets per risk level — produce consistent proportional behaviour
  // across all oases regardless of integer rounding.
  // Safe=0.0003 (~1 lost), Cautious=0.005 (~3 lost), Balanced=0.012 (~4 lost),
  // Aggressive=0.023 (~5 lost), Reckless=min troops for net≥0.
  const LOSS_FRAC_BY_RISK = [0, 0.0007, 0.008, 0.017, 0.026, null];
  let count;

  if (riskLevel === 5) {
    // Reckless: fewest troops for net ≥ 0.
    const hi = Math.ceil((oasisDef * 20) / effectiveAtk);
    if (netResAt(hi) < 0) {
      count = hi;
    } else {
      let lo = 1;
      let rhi = hi;
      while (lo < rhi) {
        const mid = Math.floor((lo + rhi) / 2);
        if (netResAt(mid) >= 0) rhi = mid;
        else lo = mid + 1;
      }
      count = lo;
    }
  } else {
    count = countForLossFrac(LOSS_FRAC_BY_RISK[riskLevel]);
  }

  return maxTroopsCap > 0 ? Math.min(count, maxTroopsCap) : count;
}

function renderTroopTabPreview(
  container,
  tribe,
  cx,
  cy,
  radius,
  tsLvl,
  sortMode,
  riskLevel,
) {
  if (resultsMap.size === 0) {
    container.innerHTML =
      '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No oases found yet...</div>';
    return;
  }

  // Pick the unit selected in the preview dropdown (default: fastest)
  const previewSel = document.getElementById("_vppreview-unit");
  const previewVal = previewSel ? previewSel.value : "fastest";
  const previewUnit =
    previewVal === "fastest"
      ? tribe.units.reduce((best, u) => (u.spd > best.spd ? u : best))
      : tribe.units.find((u) => u.id === previewVal) || tribe.units[0];

  const smithyEl = document.getElementById(`_vpsmithy-${previewUnit.id}`);
  const previewSmithyLvl = smithyEl ? parseInt(smithyEl.value) || 0 : 0;

  // Troop slot in the rally point form: troop[t1]–troop[t10] maps to
  // the unit's position within its tribe (global ID → 1-based within-tribe slot)
  const troopSlot = ((parseInt(previewUnit.id.substring(1)) - 1) % 10) + 1;

  const hero = getHeroForTroops();
  const maxHp = parseInt(document.getElementById("_vpmax-hp").value) || 100;
  const maxTroopsCap =
    parseInt(document.getElementById("_vpmax-troops")?.value) || 0;
  const scanMode = document.getElementById("_vpmode")?.value || "GRID";

  const source = getSourceMap(scanMode);
  const list = [];
  source.forEach((oasis) => {
    const targetCount = calculateOptimalTroopCount(
      oasis,
      previewUnit,
      previewSmithyLvl,
      cx,
      cy,
      tsLvl,
      hero,
      riskLevel,
      maxTroopsCap,
    );

    const metrics = calculateTroopMetrics(
      oasis,
      [{ unit: previewUnit, count: targetCount, smithyLvl: previewSmithyLvl }],
      cx,
      cy,
      tsLvl,
      hero,
      riskLevel,
    );

    // Filter out invalid or out-of-range oases
    if (!metrics) return;
    if (parseFloat(metrics.dist) > radius) return;
    if (hero && metrics.heroHpLoss > maxHp) return;

    list.push({ ...oasis, ...metrics, minCount: targetCount });
  });

  list.sort((a, b) => {
    switch (sortMode) {
      case "dist":
        return parseFloat(a.dist) - parseFloat(b.dist);
      case "res":
        return b.netRes - a.netRes;
      case "rpm":
        return b.rpm - a.rpm;
      case "reshp":
        return b.resPerLoss - a.resPerLoss;
      case "combined":
      default:
        return b.rawScore - a.rawScore;
    }
  });

  const topList = list.slice(0, 20);
  const knownInRadiusTroop = countKnownOasesInRadius(cx, cy, radius);
  const animalsInRadiusTroop = countResultsInRadius(cx, cy, radius);

  if (topList.length === 0) {
    if (knownInRadiusTroop === 0) {
      container.innerHTML =
        '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No oases found yet...</div>';
    } else {
      container.innerHTML = `<div class="_vpcount-line">${escapeHTML(String(animalsInRadiusTroop))} oases with animals</div>`;
    }
    return;
  }

  let html = `<div class="_vpcount-line">${escapeHTML(String(animalsInRadiusTroop))} oases with animals</div>`;

  const rk = rallyKey();
  const halfMap = (MAP_SIZE - 1) / 2;
  const villageDid = getSelectedVillageDid();

  topList.forEach((o, i) => {
    const targetMapId = (-o.y + halfMap) * MAP_SIZE + (o.x + halfMap) + 1;
    const didParam = villageDid ? `&newdid=${villageDid}` : "";
    const rallyUrl = `/build.php?gid=16&tt=2&eventType=4&targetMapId=${targetMapId}${didParam}`;
    const netClass =
      o.netRes >= 0 ? "_vpresult-positive" : "_vpresult-negative";
    const netSign = o.netRes >= 0 ? "+" : "";
    const scoreClass = getScoreClass(o.rawScore);

    html += `
            <div class="_vpresult-row">
                <div class="_vprank">#${i + 1}</div>
                <div class="_vpresult-info">
                    <div class="_vpresult-main">
                        <span class="${netClass}"><i class="resources_small"></i> ${netSign}${escapeHTML(o.netRes.toLocaleString())}&#x20;net</span>
                        <span class="_vpresult-rpm">⚡${escapeHTML(o.rpm.toFixed(0))}/m</span>
                    </div>
                    <div class="_vpresult-meta-preview">
                        <span>📏${escapeHTML(o.dist)}</span>
                        <span>⏳${escapeHTML(o.time)}m</span>
                        <span style="color:#60a5fa;">🗡️${escapeHTML(String(o.minCount))} ${escapeHTML(previewUnit.name)}s</span>
                        ${o.troopLossCount > 0 ? `<span class="_vpresult-negative">💀${escapeHTML(String(o.troopLossCount))}</span>` : ""}
                        ${hero ? `<span class="_vpresult-xp">⭐${escapeHTML(String(o.oasisXP))}xp</span>` : ""}
                        ${o.heroHpLoss != null ? `<span class="${hpClass(o.heroHpLoss)}">💔-${escapeHTML(String(o.heroHpLoss))}%</span>` : ""}
                        <span class="${scoreClass}">🏆${escapeHTML(String(o.rawScore.toFixed(0)))}</span>
                    </div>
                </div>
                <a href="/karte.php?x=${o.x}&y=${o.y}" class="_vpresult-link _vpmap-go">(${o.x}|${o.y})</a>
                <a href="${rallyUrl}"
                   class="_vpresult-link _vprally-go"
                   target="_blank"
                   data-slot="${troopSlot}"
                   data-count="${o.minCount}">Go</a>
            </div>`;
  });

  container.innerHTML = html;

  container.querySelectorAll("._vprally-go").forEach((a) => {
    a.addEventListener("click", () => {
      sessionStorage.setItem(
        rk,
        JSON.stringify({
          troops: { [a.dataset.slot]: a.dataset.count },
          ts: Date.now(),
        }),
      );
    });
  });
}

function getHeroForTroops() {
  const checked = document.getElementById("_vptroop-hero")?.checked;
  if (!checked) return null;
  return {
    off: parseInt(document.getElementById("_vphero-off").value) || 0,
    dmgRed: parseInt(document.getElementById("_vpdmg-red").value) || 0,
    speed: parseInt(document.getElementById("_vpspeed").value) || 7,
  };
}

function renderTroopTab() {
  const container = document.getElementById("_vpresults-container");
  const tribeId = detectTribe();

  if (!tribeId || !TROOP_DATA[tribeId]) {
    container.innerHTML =
      '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">Tribe not detected</div>';
    return;
  }

  const tribe = TROOP_DATA[tribeId];

  const { cx, cy } = getCoords();
  const radius = parseInt(document.getElementById("_vpradius").value) || 25;
  const tsLvl = parseInt(document.getElementById("_vpts-lvl").value) || 0;
  const sortMode = document.getElementById("_vpsort-order").value || "rpm";
  const hero = getHeroForTroops();

  const troopUnits = [];
  tribe.units.forEach((unit) => {
    const el = document.getElementById(`_vptroop-${unit.id}`);
    const smithyEl = document.getElementById(`_vpsmithy-${unit.id}`);
    const count = el ? parseInt(el.value) || 0 : 0;
    const smithyLvl = smithyEl ? parseInt(smithyEl.value) || 0 : 0;
    if (count > 0) troopUnits.push({ unit, count, smithyLvl });
  });

  const riskLevel = parseInt(document.getElementById("_vprisk")?.value) || 3;

  if (troopUnits.length === 0) {
    renderTroopTabPreview(
      container,
      tribe,
      cx,
      cy,
      radius,
      tsLvl,
      sortMode,
      riskLevel,
    );
    return;
  }

  const maxHp = parseInt(document.getElementById("_vpmax-hp").value) || 100;
  const scanMode = document.getElementById("_vpmode")?.value || "GRID";

  const source = getSourceMap(scanMode);
  const list = [];
  source.forEach((o) => {
    const m = calculateTroopMetrics(
      o,
      troopUnits,
      cx,
      cy,
      tsLvl,
      hero,
      riskLevel,
    );
    if (!m) return;
    if (parseFloat(m.dist) > radius) return;
    if (hero && m.heroHpLoss > maxHp) return;
    list.push({ ...o, ...m });
  });

  list.sort((a, b) => {
    if (sortMode !== "dist") {
      if (a.netRes < 0 && b.netRes >= 0) return 1;
      if (b.netRes < 0 && a.netRes >= 0) return -1;
    }
    switch (sortMode) {
      case "dist":
        return parseFloat(a.dist) - parseFloat(b.dist);
      case "res":
        return b.netRes - a.netRes;
      case "rpm":
        return b.rpm - a.rpm;
      case "reshp":
        return b.resPerLoss - a.resPerLoss;
      case "combined":
      default:
        return b.rawScore - a.rawScore;
    }
  });

  if (list.length === 0 && resultsMap.size > 0) {
    container.innerHTML = `<div style="padding:10px;text-align:center;color:#fb923c;font-size:10px;">No oases in radius. Found ${escapeHTML(String(resultsMap.size))} total.</div>`;
    return;
  }
  if (list.length === 0) {
    container.innerHTML =
      '<div style="padding:10px;text-align:center;color:#555;font-size:10px;">No oases found yet...</div>';
    return;
  }

  const halfMap = (MAP_SIZE - 1) / 2;
  const villageDid = getSelectedVillageDid();
  let html = "";
  list.slice(0, 20).forEach((o, i) => {
    const netClass =
      o.netRes >= 0 ? "_vpresult-positive" : "_vpresult-negative";
    const netSign = o.netRes >= 0 ? "+" : "";
    const scoreClass = getScoreClass(o.rawScore);
    const targetMapId = (-o.y + halfMap) * MAP_SIZE + (o.x + halfMap) + 1;
    const didParam = villageDid ? `&newdid=${villageDid}` : "";

    html += `
            <div class="_vpresult-row">
                <div class="_vprank">#${i + 1}</div>
                <div class="_vpresult-info">
                    <div class="_vpresult-main">
                        <span class="${netClass}"><i class="resources_small"></i> ${netSign}${escapeHTML(o.netRes.toLocaleString())}&#x20;net</span>
                        <span class="_vpresult-rpm">⚡${escapeHTML(o.rpm.toFixed(0))}/m</span>
                    </div>
                    <div class="_vpresult-meta-village">
                        <span>📏${escapeHTML(o.dist)}</span>
                        <span>⏳${escapeHTML(o.time)}m</span>
                        <span class="_vpresult-negative">💀-${escapeHTML(o.troopLossRes.toLocaleString())} (${escapeHTML(String(o.troopLossCount))})</span>
                        ${hero ? `<span class="_vpresult-xp">⭐${escapeHTML(String(o.oasisXP))}xp</span>` : ""}
                        ${o.heroHpLoss != null ? `<span class="${hpClass(o.heroHpLoss)}">💔-${escapeHTML(String(o.heroHpLoss))}%</span>` : ""}
                        <span class="${scoreClass}">🏆${escapeHTML(String(o.rawScore.toFixed(0)))}</span>
                    </div>
                </div>
                <a href="/karte.php?x=${o.x}&y=${o.y}" class="_vpresult-link _vpmap-go">(${o.x}|${o.y})</a>
                <a href="/build.php?gid=16&tt=2&eventType=4&targetMapId=${targetMapId}${didParam}" class="_vpresult-link _vprally-go" target="_blank">Go</a>
            </div>`;
  });

  container.innerHTML = html;

  const rk = rallyKey();
  const troops = {};
  troopUnits.forEach(({ unit, count }) => {
    const slot = ((parseInt(unit.id.substring(1)) - 1) % 10) + 1;
    troops[slot] = count;
  });
  const isHeroEnabled = document.getElementById("_vptroop-hero")?.checked;

  container.querySelectorAll("._vprally-go").forEach((a) => {
    a.addEventListener("click", () => {
      const payload = {
        troops,
        ts: Date.now(),
      };
      if (isHeroEnabled) {
        payload.hero = true;
      }
      sessionStorage.setItem(rk, JSON.stringify(payload));
    });
  });
}
