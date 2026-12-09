/**
 * analyzer.js — Tile processing and result rendering
 */

function analyzeTiles(tiles) {
  let dbUpdated = false;
  const newBonuses = {};
  // Update mode: only refresh animal data for oases already in the DB.
  // Discovery mode: add every newly-seen oasis to the DB.
  const scanMode = document.getElementById("_vpmode")?.value || "GRID";
  const updateOnly = scanMode === "DB";

  // Deferred server type detection: if still unknown, check scanned tiles
  // for players with tribeId > 3 (map API includes tribe data per tile)
  if (!detectedServerType) {
    for (const tile of tiles) {
      const tid = tile?.tribeId || tile?.tribe;
      if ([6, 7, 8].includes(Number(tid))) {
        detectedServerType = parseInt(tid) >= 8 ? "6-tribe" : "5-tribe";
        TROOP_DATA = TROOP_DATA_REBALANCED;
        updateServerTypeBadge();
        break;
      }
    }
  }

  // try/finally: a tile that throws must not skip saving and rendering the
  // tiles already processed (they are already counted as covered).
  try {
  tiles.forEach((tile) => {
    if (!tile?.position || !("text" in tile || "t" in tile || "title" in tile)) return;
    if (tile.position.x === null || tile.position.y === null ||
        String(tile.position.x).trim() === "" || String(tile.position.y).trim() === "") return;
    let rawX = Number(tile.position.x);
    let rawY = Number(tile.position.y);
    if (!Number.isSafeInteger(rawX) || !Number.isSafeInteger(rawY)) return;

    let normX = rawX,
      normY = rawY;
    const limit = Math.floor(MAP_SIZE / 2);
    normX = ((normX + limit) % MAP_SIZE + MAP_SIZE) % MAP_SIZE - limit;
    normY = ((normY + limit) % MAP_SIZE + MAP_SIZE) % MAP_SIZE - limit;

    const key = `${normX}|${normY}`;

    // Record this exact observed coordinate, independent of zoom.
    _markCovered(normX, normY);

    if (!scannedKeys.has(key)) scannedKeys.add(key);

    const observation = inspectOasisTile(tile);
    if (!observation.isOasis) return;

    // Recorded for every oasis seen, in either mode — farmlist.js labels
    // farm-list targets from these.
    const bonus = parseOasisBonus(tile);
    if (bonus && oasisBonuses.get(key) !== bonus) {
      oasisBonuses.set(key, bonus);
      newBonuses[key] = bonus;
    }

    // In Update mode, skip oases that aren't already in the DB — the user
    // only wants to refresh animal data for previously-discovered oases.
    if (updateOnly && !knownOases.has(key)) return;

    if (!knownOases.has(key)) {
      knownOases.add(key);
      dbUpdated = true;
    }

    if (observation.status === "occupied" || observation.status === "empty") {
      resolvedOases.add(key);
      sessionScannedOases.add(key);
      resultsMap.delete(key);
      return;
    }
    if (observation.status === "unknown") {
      const previous = resultsMap.get(key);
      if (previous) previous.observationIncomplete = true;
      return;
    }
    resolvedOases.add(key);
    sessionScannedOases.add(key);
    resultsMap.set(key, { x: normX, y: normY, animals: observation.animals, scannedAt: Date.now() });
  });
  } finally {
    if (dbUpdated) saveDatabase();
    if (Object.keys(newBonuses).length) saveOasisBonuses(newBonuses);
    saveScanData();
    _debouncedRender();
  }
}

let _renderTimer = 0;
function _debouncedRender() {
  clearTimeout(_renderTimer);
  _renderTimer = setTimeout(renderResults, 50);
}

// Hero counts as cavalry only when a horse is equipped (synced from the hero
// screen; defaults to mounted, matching the old single-def behaviour).
function heroIsMounted() {
  return document.getElementById("_vphero-mounted")?.value !== "0";
}

function calculateMetrics(oasis, s) {
  const dx = torusDelta(oasis.x, s.cx);
  const dy = torusDelta(oasis.y, s.cy);
  const dist = Math.sqrt(dx * dx + dy * dy);

  // The escort unit fights beside the hero: its attack adds to the total and
  // its type shifts the infantry/cavalry split the animals defend against.
  const attack = teamAttack(s.escort ?? [], { off: s.heroOff, mounted: heroIsMounted() });

  // The hero marches at the pace of the slowest member, including the escort.
  const timeHours = teamMarchHours(s.escort ?? [], { speed: s.speed, mounted: heroIsMounted() }, dist, s.tsLvl);

  // Fight the animals expected at arrival: those scanned plus what spawns
  // between the scan and the hero arriving (same forecast as the troops tab).
  // Rewards stay on the scanned animals, so the estimate does not count loot
  // that may not be there.
  // Worst case drives score, sorting and the HP filter; "now" is the same raid
  // against only the animals seen at the scan, shown as the other end of a range.
  const arrival = arrivalAnimals(oasis, timeHours * 60, attack.cavShare);
  const worst = heroFight(arrival.animals, oasis.animals, attack, s.dmgRed);
  const now = arrival.reserve ? heroFight(oasis.animals, oasis.animals, attack, s.dmgRed) : worst;
  const { res: realizedRes, xp: realizedXP, hpLoss } = worst;

  const oneWayMinutes = Math.max(1, Math.round(timeHours * 60));

  const mapTier = parseInt(document.getElementById("_vphero-map")?.value) || 0;
  const mapReturnBonus = [0, 0.3, 0.4, 0.5][mapTier] ?? 0;
  const returnMinutes = Math.round(timeHours * 60 * (1 - mapReturnBonus));
  const roundTripMinutes = Math.max(1, oneWayMinutes + returnMinutes);
  const rpm = realizedRes / roundTripMinutes;

  // Resources per HP point spent
  const resPerHp = resPerHpOf(worst);

  // Risk-adjusted RPM scoring
  const { hp: riskHp } = getRiskThresholds(s.riskLevel);
  const safetyMul =
    hpLoss > 1 ? 1 / (1 + Math.pow(hpLoss / riskHp, RISK_STEEPNESS)) : 1.0;
  const safeRpm = rpm * safetyMul;
  const rawScore = Math.pow(safeRpm, 0.8) * Math.pow(realizedXP + 1, 0.2);

  return {
    dist: dist.toFixed(1),
    res: realizedRes,
    rpm: rpm,
    xp: realizedXP,
    hp: hpLoss.toFixed(0),
    time: (timeHours * 60).toFixed(1),
    spawnReserve: arrival.reserve,
    spawnSpecies: arrival.species,
    resPerHp: resPerHp,
    now: { res: now.res, xp: now.xp, hp: now.hpLoss.toFixed(0), resPerHp: resPerHpOf(now) },
    rawScore: rawScore,
    score: 0,
  };
}

// One hero raid: the hero (and escort) fight `fightAnimals`; loot and XP come
// from the share of `rewardAnimals` killed, so expected spawns raise the defence
// without adding loot that may not be there.
function heroFight(fightAnimals, rewardAnimals, attack, dmgRed) {
  const def = oasisDefense(fightAnimals, attack.cavShare);
  const off = Math.max(1, attack.total);
  const isHeroStronger = off > def;
  const L = Math.pow(isHeroStronger ? def / off : off / def, 1.5);
  const killFrac = isHeroStronger ? 1 / (1 + L) : L / (1 + L);
  let res = 0, xp = 0;
  rewardAnimals.forEach(({ id, count }) => {
    const killed = Math.round(count * killFrac);
    res += ANIMAL_STATS[id].res * killed;
    xp += ANIMAL_STATS[id].xp * killed;
  });
  const rawLoss = isHeroStronger ? (100 * L) / (1 + L) : 100 * (1 - L / (1 + L));
  return { res, xp, hpLoss: Math.max(0, Math.min(100, rawLoss - dmgRed)) };
}

function resPerHpOf({ res, hpLoss }) {
  return hpLoss > 1 ? Math.round(res / hpLoss) : res;
}

// "a" when both ends match, else "low–high"; `fmt` formats each number.
function rangeText(a, b, fmt = String) {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  return lo === hi ? fmt(lo) : `${fmt(lo)}–${fmt(hi)}`;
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

function troopAttack(unit, level) {
  const upkeep = { u5: 3, u6: 4, u16: 3, u26: 3, u56: 3, u66: 3, u76: 3 }[unit.id] || (unit.cav ? 2 : 1);
  return unit.atk + (unit.atk + 300 * upkeep / 7) * (1.007 ** Math.min(20, Math.max(0, level || 0)) - 1);
}

function marchHours(dist, speed, tsLvl) {
  return (Math.min(20, dist) + Math.max(0, dist - 20) / (1 + 0.1 * tsLvl)) / speed;
}

// Raid result: the winner loses x/(1+x) of each unit type, x = (def/att)^1.5.
// Kills and losses round separately for each animal stack and unit type.
function teamAttack(troopUnits, hero) {
  let infAtk = 0,
    cavAtk = 0;
  troopUnits.forEach(({ unit, count, smithyLvl }) => {
    const atk = troopAttack(unit, smithyLvl) * count;
    if (unit.cav) cavAtk += atk;
    else infAtk += atk;
  });
  if (hero) {
    if (hero.mounted) cavAtk += hero.off;
    else infAtk += hero.off;
  }
  const total = infAtk + cavAtk;
  return { total, cavShare: total > 0 ? cavAtk / total : 0 };
}

function raidExchange(totalAtk, def) {
  const won = totalAtk > def;
  const x = Math.pow(won ? def / totalAtk : totalAtk / def, 1.5);
  return { won, killFrac: won ? 1 / (1 + x) : x / (1 + x), lossFrac: won ? x / (1 + x) : 1 / (1 + x) };
}

function heroRaidLoss(hero, lossFrac) {
  return hero ? Math.max(0, Math.min(100, Math.round(lossFrac * 100 - (hero.dmgRed || 0)))) : null;
}

function raidOutcome(animals, troopUnits, hero, rewardAnimals = animals) {
  const { total: totalAtk, cavShare } = teamAttack(troopUnits, hero);
  if (!(totalAtk > 0)) return null;
  const def = oasisDefense(animals, cavShare);
  const { won, killFrac, lossFrac } = raidExchange(totalAtk, def);
  let remaining = 0,
    res = 0,
    xp = 0;
  animals.forEach(({ count }) => {
    remaining += count - Math.round(count * killFrac);
  });
  rewardAnimals.forEach(({ id, count }) => {
    const killed = Math.round(count * killFrac);
    res += ANIMAL_STATS[id].res * killed;
    xp += ANIMAL_STATS[id].xp * killed;
  });
  const losses = troopUnits.map(({ count }) => Math.round(count * lossFrac));
  let lostRes = 0;
  troopUnits.forEach(({ unit }, i) => (lostRes += losses[i] * TROOP_UNIT_COST(unit.cost)));
  const heroHpLoss = heroRaidLoss(hero, lossFrac);
  return {
    won,
    defense: def,
    remaining,
    res,
    xp,
    losses,
    lostRes,
    lostCount: losses.reduce((a, b) => a + b, 0),
    heroHpLoss,
  };
}

// Huns tribe bonus: a mounted hero leading an all-cavalry army gives the hero
// and every unit +3 fields/hour, scaled by server speed. A hero alone or any
// infantry in the army gets nothing.
const HUNS_TRIBE_ID = 7;
const HUNS_MOUNTED_SPEED_BONUS = 3;
let _ownTribeId = null;
function hunsSpeedBonus(units, hero) {
  if (!hero?.mounted || units.length === 0 || !units.every((u) => u.cav)) return 0;
  _ownTribeId ??= detectTribe();
  return _ownTribeId === HUNS_TRIBE_ID ? HUNS_MOUNTED_SPEED_BONUS * _serverSpeed : 0;
}

function teamMarchHours(troopUnits, hero, dist, tsLvl) {
  const units = troopUnits.filter(({ count }) => count > 0).map(({ unit }) => unit);
  const bonus = hunsSpeedBonus(units, hero);
  const speeds = units.map((unit) => unit.spd * _serverSpeed + bonus);
  if (hero) speeds.push(hero.speed + bonus);
  return marchHours(dist, speeds.length > 0 ? Math.min(...speeds) : 1, tsLvl);
}

function calculateTroopMetrics(
  oasis,
  troopUnits,
  cx,
  cy,
  tsLvl,
  hero,
  forecast,
) {
  const dist = Math.hypot(torusDelta(oasis.x, cx), torusDelta(oasis.y, cy));
  const timeHours = teamMarchHours(troopUnits, hero, dist, tsLvl);
  const arrival = forecast || arrivalAnimals(oasis, timeHours * 60, teamAttack(troopUnits, hero).cavShare);
  const outcome = raidOutcome(arrival.animals, troopUnits, hero, oasis.animals);
  if (!outcome) return null;
  const {
    res: oasisRes,
    xp: oasisXP,
    lostRes: troopLossRes,
    lostCount: troopLossCount,
    remaining,
    heroHpLoss,
  } = outcome;

  const netRes = oasisRes - troopLossRes;

  const oneWayMinutes = Math.max(1, Math.round(timeHours * 60));
  const mapTier = hero ? parseInt(document.getElementById("_vphero-map")?.value) || 0 : 0;
  const mapReturnBonus = [0, 0.3, 0.4, 0.5][mapTier] ?? 0;
  const returnMinutes = Math.round(timeHours * 60 * (1 - mapReturnBonus));
  const roundTripMinutes = Math.max(1, oneWayMinutes + returnMinutes);
  const rpm = netRes / roundTripMinutes;

  // Net profit per resource lost in troops
  const resPerLoss = troopLossRes > 0 ? netRes / troopLossRes : netRes;

  const lossRate = troopLossCount / troopUnits.reduce((sum, unit) => sum + unit.count, 0);
  const heroHpMul = heroHpLoss > 1 ? 1 / (1 + (heroHpLoss / 35) ** RISK_STEEPNESS) : 1;
  const rawScore = Math.max(0, rpm) * heroHpMul;

  return {
    dist: dist.toFixed(1),
    oasisRes,
    oasisXP,
    troopLossRes,
    troopLossCount,
    lossRate,
    defense: outcome.defense,
    forecast: arrival,
    remaining,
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
  // Score tiers drive both the badge color and the row's 3px left-border rail.
  if (score >= 130) return "_vpscore-great";
  if (score >= 90) return "_vpscore-good";
  if (score >= 60) return "_vpscore-mid";
  return "_vpscore-low";
}

// Garrison chips for the detail drawer (from each oasis's `animals`)
function _garrisonChips(animals) {
  if (!animals || !animals.length) return '<span class="_vpchip">—</span>';
  return animals
    .map(
      (a) =>
        `<span class="_vpchip"><b>${escapeHTML(String(a.count))}</b> ${escapeHTML(ANIMAL_STATS[a.id]?.name || String(a.id))}</span>`,
    )
    .join("");
}

// Shared result-row shell. `meta` and `stats` are pre-built HTML strings; the
// detail drawer markup is always emitted and revealed by CSS only in detail mode.
function _resultRowHTML(p) {
  return `
            <div class="_vpresult-row ${p.scoreClass}">
                <div class="_vpresult-line">
                    <div class="_vpresult-body">
                        <div class="_vpresult-primary">
                            <span class="_vpresult-value">${p.value}</span>
                            <span class="_vpresult-unit">${p.unit}</span>
                        </div>
                        <div class="_vpresult-meta">${p.meta}</div>
                    </div>
                    <span class="_vpscore-badge" title="Hero XP" aria-label="${p.score} hero XP">${p.score}</span>
                    ${p.rallyHref ? `<a href="${p.rallyHref}" class="_vpresult-link _vprally-go" target="_blank"${p.rallyAttrs || ""}>${p.rallyLabel}</a>` : `<span class="_vphp-mid">${p.rallyLabel}</span>`}
                </div>
                <div class="_vpresult-drawer">
                    <div class="_vpdrawer-chips">${p.chips}</div>
                    <div class="_vpdrawer-stats">${p.stats}</div>
                </div>
            </div>`;
}

// Coord (map-go) link + rpm/dist/time + a tab-specific safety field
function _metaHTML(o, safetyHTML) {
  const age = getObservationAge(o);
  return (
    `<a href="${location.pathname.includes("karte") ? "/karte.php" : "/map"}?x=${o.x}&y=${o.y}" class="_vpresult-link _vpmap-go">(${o.x}|${o.y})</a>` +
    `<span class="_vpmeta-rpm">${escapeHTML(o.rpm.toFixed(0))}/m</span>` +
    `<span class="_vpmeta-dist">${escapeHTML(o.dist)}◇</span>` +
    `<span class="_vpmeta-time">${escapeHTML(o.time)}m</span>` +
    safetyHTML +
    `<span class="_vpage ${age.stale ? "_vphp-mid" : "_vphp-ok"}" data-scanned-at="${Number(o.scannedAt) || 0}" data-incomplete="${o.observationIncomplete ? 1 : 0}" title="${o.observationIncomplete ? "Latest read was incomplete; showing last known animals" : "Animal counts can change; check the target before sending"}">${escapeHTML(age.label)}</span>`
  );
}

function _countLineHTML(targets, shown) {
  return `<div class="_vpcount-line"><span class="_vpcount-targets">${escapeHTML(String(targets))} targets in range</span><span class="_vpcount-avail">${escapeHTML(String(shown))} available</span></div>`;
}

function getSourceMap(_scanMode) {
  const now = Date.now();
  // Hide unknown-age and incomplete readings; retain their saved history.
  return new Map([...resultsMap].filter(([, o]) =>
    !o.observationIncomplete && Number.isFinite(o.scannedAt) && o.scannedAt > 0 && o.scannedAt <= now,
  ));
}

function TROOP_UNIT_COST(cost) {
  return cost.reduce((s, v) => s + v, 0);
}

function renderResults() {
  if (!document.getElementById("_vpresults-container")) return;
  updateHeroSummary();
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
  const datedResults = getSourceMap();
  // Unknown-age history is hidden from progress as well as target lists.
  // Confirmed empty/occupied oases still count as successful updates.
  const eligible = new Set([...knownOases].filter(key =>
    datedResults.has(key) || (sessionScannedOases.has(key) && !resultsMap.get(key)?.observationIncomplete),
  ));
  return _countKeysInRadius(eligible, cx, cy, radius);
}

function countSessionOasesInRadius(cx, cy, radius) {
  const eligible = new Set([...sessionScannedOases].filter(key =>
    knownOases.has(key) && !resultsMap.get(key)?.observationIncomplete,
  ));
  return _countKeysInRadius(eligible, cx, cy, radius);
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
  getSourceMap().forEach((o) => {
    const dx = torusDelta(o.x, cx);
    const dy = torusDelta(o.y, cy);
    if (dx * dx + dy * dy <= r2) count++;
  });
  return count;
}

// Targets at or below the band's maximum HP loss rank first, by score
function compareHeroScore(a, b, [, maxHp]) {
  const inBand = ({ hp }) => Number(hp) <= maxHp;
  return Number(inBand(b)) - Number(inBand(a)) || b.rawScore - a.rawScore;
}

function renderHeroTab() {
  const { cx, cy } = getCoords();
  const settings = {
    cx,
    cy,
    radius: parseInt(document.getElementById("_vpradius").value) || 25,
    heroOff: parseInt(document.getElementById("_vphero-off").value) || 1000,
    dmgRed: parseInt(document.getElementById("_vpdmg-red").value) || 0,
    maxHp:
      (parseInt(document.getElementById("_vpmax-hp").value) || 100) -
      HERO_HP_BUFFER,
    tsLvl: parseInt(document.getElementById("_vpts-lvl").value) || 0,
    speed: parseInt(document.getElementById("_vpspeed").value) || 7,
    escort: escortTeam(),
    riskLevel: parseInt(document.getElementById("_vprisk")?.value) || 3,
  };

  const sortMode = document.getElementById("_vpsort-order").value || "score";
  const scanMode = document.getElementById("_vpmode")?.value || "GRID";
  const { hpBand } = getRiskThresholds(settings.riskLevel);

  const source = getSourceMap(scanMode);
  const list = [];
  source.forEach((o) => {
    const m = calculateMetrics(o, settings);
    const inRadius = parseFloat(m.dist) <= settings.radius;
    const validHp = parseInt(m.hp) <= settings.maxHp;
    if (inRadius && validHp) {
      list.push({ ...o, ...m });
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
        return compareHeroScore(a, b, hpBand);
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
        '<div class="_vpresults-empty">No oases found yet…</div>';
    } else {
      container.innerHTML = _countLineHTML(animalsInRadius, 0);
    }
    return;
  }

  const halfMap = (MAP_SIZE - 1) / 2;
  const villageDid = getSelectedVillageDid();
  const topList = list.slice(0, 20);
  let html = _countLineHTML(animalsInRadius, topList.length);
  topList.forEach((o) => {
    const hpCls = hpClass(parseInt(o.hp));
    const scoreClass = getScoreClass(o.rawScore);
    const targetMapId = (-o.y + halfMap) * MAP_SIZE + (o.x + halfMap) + 1;
    const didParam = villageDid ? `&newdid=${villageDid}` : "";
    const spawn = o.spawnReserve
      ? `<span title="Expected to spawn before the hero arrives">+${escapeHTML(String(o.spawnReserve))} ${escapeHTML(ANIMAL_STATS[o.spawnSpecies].name.toLowerCase())}</span>`
      : "";
    // Ranges run between the animals seen now and the worst case with spawns.
    const rangeTitle = o.spawnReserve ? ' title="Now – with expected spawns"' : "";
    const meta = _metaHTML(
      o,
      `<span class="${hpCls}"${rangeTitle}>−${escapeHTML(rangeText(Number(o.now.hp), Number(o.hp)))}% hp</span>${spawn}`,
    );
    const stats =
      `<span>score <b class="_vpresult-xp">${escapeHTML(String(o.rawScore.toFixed(0)))}</b></span>` +
      `<span${rangeTitle}>xp <b class="_vpresult-xp">${escapeHTML(rangeText(o.now.xp, o.xp))}</b></span>` +
      `<span${rangeTitle}>res/hp <b style="color:#cfd3d8">${escapeHTML(rangeText(o.now.resPerHp, o.resPerHp))}</b></span>`;
    html += _resultRowHTML({
      scoreClass,
      value: `+${escapeHTML(rangeText(o.now.res, o.res, (n) => n.toLocaleString()))}`,
      unit: "res",
      meta,
      score: escapeHTML(String(o.xp)),
      rallyHref: `/build.php?gid=16&tt=2&eventType=4&targetMapId=${targetMapId}${didParam}`,
      rallyLabel: "Send",
      chips: _garrisonChips(o.animals),
      stats,
    });
  });

  container.innerHTML = html;

  container.querySelectorAll("._vprally-go").forEach((a) => {
    a.addEventListener("click", () => {
      const payload = { hero: true, ts: Date.now() };
      const troops = getEscortTroops();
      if (Object.keys(troops).length) payload.troops = troops;
      stashRallyPayload(a.href, payload);
    });
  });
}

// The unit "add 1 unit" sends with the hero, or null when the toggle is off.
function getEscortUnit() {
  if (!document.getElementById("_vpescort-enabled")?.checked) return null;
  const tribeId = detectTribe();
  const choice = document.getElementById("_vpescort-unit")?.value;
  const defaultIds = { 1: "u5", 2: "u11", 3: "u24", 6: "u55", 7: "u64", 8: "u75" };
  const id = choice && choice !== "default" ? choice : defaultIds[tribeId];
  return TROOP_DATA[tribeId]?.units.find((u) => u.id === id) ?? null;
}

// The escort as a one-unit team, with its smithy level, or [] when off.
function escortTeam() {
  const unit = getEscortUnit();
  if (!unit) return [];
  const smithyLvl = parseInt(document.getElementById(`_vpsmithy-${unit.id}`)?.value) || 0;
  return [{ unit, count: 1, smithyLvl }];
}

// Attack of the escort unit including its smithy upgrade, 0 when off.
function escortAttack() {
  const [member] = escortTeam();
  return member ? Math.round(troopAttack(member.unit, member.smithyLvl)) : 0;
}

function getEscortTroops(troops = {}) {
  const unit = getEscortUnit();
  if (unit) {
    const slot = ((parseInt(unit.id.substring(1)) - 1) % 10) + 1;
    troops[slot] = (parseInt(troops[slot]) || 0) + 1;
  }
  return troops;
}

// Without a known batch phase, compare one continuing observed species at a time.
function arrivalAnimals(oasis, tripMinutes, cavShare) {
  const scannedAt = Number(oasis.scannedAt);
  const ageMinutes = scannedAt > 0 ? Math.max(0, Date.now() - scannedAt) / 60000 : 0;
  const minutes = Math.min(MAX_SCAN_FORECAST_MINUTES, ageMinutes) + Math.max(0, tripMinutes);
  let reserve = 0, species = null, mostDefense = 0;
  for (const { id } of oasis.animals) {
    const extra = Math.ceil(minutes / ANIMAL_SPAWN_MINUTES[id]);
    const { defI, defC } = ANIMAL_STATS[id];
    const addedDefense = extra * (defI * (1 - cavShare) + defC * cavShare);
    if (addedDefense > mostDefense) {
      mostDefense = addedDefense;
      reserve = extra;
      species = id;
    }
  }
  return {
    animals: reserve ? oasis.animals.map((a) =>
      a.id === species ? { ...a, count: a.count + reserve } : a) : oasis.animals,
    reserve,
    species,
  };
}

const MAX_TEAM_SCALE = 1 << 20;
const LOSS_FREE_SEARCH_LIMIT = 50;

function teamSizing(oasis, troopUnits, hero, risk, dist, tsLvl, maxHp, maxScale = MAX_TEAM_SCALE, objective) {
  const team = troopUnits.filter(({ count }) => count > 0);
  const attack = teamAttack(team, null);
  if (!team.length || !oasis.animals?.length || attack.total <= 0) return null;

  const teamSize = team.reduce((sum, { count }) => sum + count, 0);
  const trip = teamMarchHours(team, hero, dist, tsLvl) * 60;
  const arrival = arrivalAnimals(oasis, trip, teamAttack(team, hero).cavShare);
  const limit = Math.min(MAX_TEAM_SCALE, maxScale);
  const infDefense = oasisDefense(arrival.animals, 0);
  const cavDefense = oasisDefense(arrival.animals, 1);
  const largestStack = Math.max(...arrival.animals.map(({ count }) => count));
  const costs = team.map(({ unit }) => TROOP_UNIT_COST(unit.cost));
  const outcomeAt = (scale) => {
    const troopAttack = attack.total * scale;
    const total = troopAttack + (hero?.off || 0);
    const cavShare = (troopAttack * attack.cavShare + (hero?.mounted ? hero.off : 0)) / total;
    const { won, killFrac, lossFrac } = raidExchange(total, infDefense + (cavDefense - infDefense) * cavShare);
    // If the largest stack rounds to a full clear, every smaller stack does too.
    const cleared = won && Math.round(largestStack * killFrac) === largestStack;
    return { cleared, lossFrac };
  };

  // Find the risk-independent clear size. Whole-unit losses are checked separately
  // because the actual loss percentage can jump when a casualty rounds up.
  let lo = 1, hi = 1;
  while (!outcomeAt(hi).cleared) {
    if (hi >= limit) return { scale: null, arrival, reserve: arrival.reserve };
    hi = Math.min(limit, hi * 2);
  }
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (outcomeAt(mid).cleared) hi = mid;
    else lo = mid + 1;
  }
  const maxRisk = 0.07 + 0.13 * Math.min(1, 20 / (lo * teamSize));
  const lossCap = 0.025 + (maxRisk - 0.025) * risk.fraction;
  const gross = oasis.animals.reduce((sum, { id, count }) => sum + ANIMAL_STATS[id].res * count, 0);
  let best = null;
  let bestProfit = 0;
  for (let scale = lo; scale <= limit; scale++) {
    const sent = scale * teamSize;
    const { cleared, lossFrac } = outcomeAt(scale);
    if (!cleared || (hero && maxHp != null && heroRaidLoss(hero, lossFrac) > maxHp)) continue;
    let lostCount = 0, lostRes = 0;
    for (const [i, entry] of team.entries()) {
      const lost = Math.round(entry.count * scale * lossFrac);
      lostCount += lost;
      lostRes += lost * costs[i];
    }
    const lossRate = lostCount / sent;
    if (lossRate > lossCap) continue;
    const candidate = { scale, arrival, reserve: arrival.reserve, lossCap, lossRate, lostCount };
    if (!objective || (!lostCount && sent <= LOSS_FREE_SEARCH_LIMIT)) return candidate;

    // Compare net resources per troop. Never bloat a raid to chase zero losses
    // above 50; keep the next casualty threshold when it comes first.
    if (!lostCount) return best || candidate;
    const profit = (gross - lostRes) / (objective === "total" ? 1 : sent);
    if (!best || profit > bestProfit) {
      best = candidate;
      bestProfit = Math.max(0, profit);
    }
    if (sent >= LOSS_FREE_SEARCH_LIMIT &&
        (lostCount === 1 || (objective === "perTroop" && gross / (sent + teamSize) <= bestProfit))) break;
  }
  return best || { scale: null, arrival, reserve: arrival.reserve, lossCap };
}

function minimumScale(oasis, troopUnits, hero, risk, dist, tsLvl, maxHp) {
  return teamSizing(oasis, troopUnits, hero, risk, dist, tsLvl, maxHp);
}

function calculateOptimalTroopCount(oasis, unit, smithyLvl, cx, cy, tsLvl, hero, riskLevel, maxHp, maxCount) {
  const dist = Math.hypot(torusDelta(oasis.x, cx), torusDelta(oasis.y, cy));
  const fit = teamSizing(oasis, [{ unit, count: 1, smithyLvl }], hero, getRiskThresholds(riskLevel),
    dist, tsLvl, maxHp, maxCount > 0 ? maxCount : MAX_TEAM_SCALE, maxCount > 0 ? "total" : "perTroop");
  return { ...fit, count: fit?.scale ?? null, reserve: fit?.reserve ?? 0 };
}

function troopEstimateHTML(result) {
  const loss = (result.lossRate * 100).toFixed(1);
  const cap = result.lossCap == null ? "" : " · Limit " + (result.lossCap * 100).toFixed(1) + "%";
  const forecast = result.forecast;
  const spawn = forecast.reserve
    ? " · +" + forecast.reserve + " " + ANIMAL_STATS[forecast.species].name.toLowerCase()
    : "";
  const lossClass = result.troopLossCount ? ' class="_vpresult-negative"' : "";
  return '<span' + lossClass + ' title="' + escapeHTML("Estimated troop losses" + cap) + '">' +
    escapeHTML(result.troopLossCount + " lost (" + loss + "%)") + '</span>' +
    '<span title="Estimated defence at arrival">' + escapeHTML(Math.round(result.defense) + " def" + spawn) + '</span>';
}

// Unit chosen under Troops > Unit; "fastest" (or a disabled choice) falls back
// to the fastest enabled unit that has attack. Null when none is enabled.
function selectedTroopUnit(tribe) {
  const enabled = tribe.units.filter((u) => u.atk > 0 && !disabledUnits.has(u.id));
  if (!enabled.length) return null;
  const choice = document.getElementById("_vppreview-unit")?.value || "fastest";
  return (
    enabled.find((u) => u.id === choice) ||
    enabled.reduce((best, u) => (u.spd > best.spd ? u : best))
  );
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
  if (getSourceMap().size === 0) {
    container.innerHTML =
      '<div class="_vpresults-empty">No oases found yet…</div>';
    return;
  }

  // Pick the unit selected in the preview dropdown (default: fastest).
  // Disabled units are excluded from the pool; a disabled explicit selection
  // falls back to the fastest enabled unit.
  const enabledUnits = tribe.units.filter((u) => !disabledUnits.has(u.id));
  if (enabledUnits.length === 0) {
    container.innerHTML =
      '<div class="_vpresults-empty">All units disabled — click a unit icon to re-enable.</div>';
    return;
  }
  const previewUnit = selectedTroopUnit(tribe);
  if (!previewUnit) {
    container.innerHTML =
      '<div class="_vpresults-empty">All units disabled — click a unit icon to re-enable.</div>';
    return;
  }

  const smithyEl = document.getElementById(`_vpsmithy-${previewUnit.id}`);
  const previewSmithyLvl = smithyEl ? parseInt(smithyEl.value) || 0 : 0;

  // Troop slot in the rally point form: troop[t1]–troop[t10] maps to
  // the unit's position within its tribe (global ID → 1-based within-tribe slot)
  const troopSlot = ((parseInt(previewUnit.id.substring(1)) - 1) % 10) + 1;

  const hero = getHeroForTroops();
  const maxHp =
    (parseInt(document.getElementById("_vpmax-hp").value) || 100) -
    HERO_HP_BUFFER;
  const maxTroopsCap =
    parseInt(document.getElementById("_vpmax-troops")?.value) || 0;
  const scanMode = document.getElementById("_vpmode")?.value || "GRID";

  const source = getSourceMap(scanMode);
  const list = [];
  source.forEach((oasis) => {
    if (Math.hypot(torusDelta(oasis.x, cx), torusDelta(oasis.y, cy)) > radius) return;
    const plan = calculateOptimalTroopCount(
      oasis, previewUnit, previewSmithyLvl, cx, cy, tsLvl, hero, riskLevel, maxHp, maxTroopsCap,
    );
    if (plan.count == null) return;
    const metrics = calculateTroopMetrics(
      oasis, [{ unit: previewUnit, count: plan.count, smithyLvl: previewSmithyLvl }],
      cx, cy, tsLvl, hero, plan.arrival,
    );
    list.push({ ...oasis, ...metrics, minCount: plan.count, lossCap: plan.lossCap });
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

  const topList = list.slice(0, 20);
  const knownInRadiusTroop = countKnownOasesInRadius(cx, cy, radius);
  const animalsInRadiusTroop = countResultsInRadius(cx, cy, radius);

  if (topList.length === 0) {
    if (knownInRadiusTroop === 0) {
      container.innerHTML =
        '<div class="_vpresults-empty">No oases found yet…</div>';
    } else {
      container.innerHTML = _countLineHTML(animalsInRadiusTroop, 0);
    }
    return;
  }

  let html = _countLineHTML(animalsInRadiusTroop, topList.length);

  const halfMap = (MAP_SIZE - 1) / 2;
  const villageDid = getSelectedVillageDid();

  topList.forEach((o) => {
    const targetMapId = (-o.y + halfMap) * MAP_SIZE + (o.x + halfMap) + 1;
    const didParam = villageDid ? `&newdid=${villageDid}` : "";
    const rallyUrl = `/build.php?gid=16&tt=2&eventType=4&targetMapId=${targetMapId}${didParam}`;
    const netSign = o.netRes >= 0 ? "+" : "";
    const scoreClass = getScoreClass(o.rawScore);

    const lossHTML = troopEstimateHTML(o);
    const safety =
      o.heroHpLoss != null
        ? `<span class="${hpClass(o.heroHpLoss)}">−${escapeHTML(String(o.heroHpLoss))}% hp</span>` +
          lossHTML
        : lossHTML;
    const meta = _metaHTML(o, safety);
    const stats =
      `<span>score <b class="_vpresult-xp">${escapeHTML(String(o.rawScore.toFixed(0)))}</b></span>` +
      `<span>xp <b class="_vpresult-xp">${escapeHTML(String(o.oasisXP))}</b></span>` +
      `<span>res/loss <b style="color:#cfd3d8">${escapeHTML(String(Math.round(o.resPerLoss)))}</b></span>`;

    html += _resultRowHTML({
      scoreClass,
      value: `${netSign}${escapeHTML(o.netRes.toLocaleString())}`,
      unit: "net",
      meta,
      score: escapeHTML(String(o.oasisXP)),
      rallyHref: rallyUrl,
      rallyAttrs: ` data-slot="${troopSlot}" data-count="${o.minCount}"`,
      rallyLabel: `Send ${escapeHTML(String(o.minCount))}`,
      chips: _garrisonChips(o.animals),
      stats,
    });
  });

  container.innerHTML = html;

  container.querySelectorAll("._vprally-go").forEach((a) => {
    a.addEventListener("click", () => {
      stashRallyPayload(a.href, {
        troops: { [a.dataset.slot]: a.dataset.count },
        hero: !!hero,
        ts: Date.now(),
      });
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
    mounted: heroIsMounted(),
  };
}

function renderTroopTab() {
  const container = document.getElementById("_vpresults-container");
  const tribeId = detectTribe();

  if (!tribeId || !TROOP_DATA[tribeId]) {
    container.innerHTML =
      '<div class="_vpresults-empty">Tribe not detected</div>';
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
    if (count > 0 && !disabledUnits.has(unit.id))
      troopUnits.push({ unit, count, smithyLvl });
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

  const maxHp =
    (parseInt(document.getElementById("_vpmax-hp").value) || 100) -
    HERO_HP_BUFFER;
  const scanMode = document.getElementById("_vpmode")?.value || "GRID";

  const source = getSourceMap(scanMode);
  const risk = getRiskThresholds(riskLevel);
  const list = [];
  source.forEach((o) => {
    const dist = Math.hypot(torusDelta(o.x, cx), torusDelta(o.y, cy));
    if (dist > radius) return;
    const fit = minimumScale(o, troopUnits, hero, risk, dist, tsLvl, maxHp);
    const m = calculateTroopMetrics(o, troopUnits, cx, cy, tsLvl, hero, fit?.arrival);
    if (!m) return;
    if (hero && m.heroHpLoss > maxHp) return;
    list.push({ ...o, ...m, scale: fit?.scale ?? null, lossCap: fit?.lossCap });
  });

  list.sort((a, b) => {
    if (sortMode !== "dist") {
      const fitsA = a.scale === 1;
      const fitsB = b.scale === 1;
      if (fitsA !== fitsB) return fitsA ? -1 : 1;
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

  if (list.length === 0 && source.size > 0) {
    container.innerHTML = `<div class="_vpresults-empty">No oases in radius. Found ${escapeHTML(String(source.size))} total.</div>`;
    return;
  }
  if (list.length === 0) {
    container.innerHTML =
      '<div class="_vpresults-empty">No oases found yet…</div>';
    return;
  }

  const halfMap = (MAP_SIZE - 1) / 2;
  const villageDid = getSelectedVillageDid();
  const topList = list.slice(0, 20);
  const animalsInRadius = countResultsInRadius(cx, cy, radius);
  let html = _countLineHTML(animalsInRadius, topList.length);
  topList.forEach((o) => {
    const netSign = o.netRes >= 0 ? "+" : "";
    const scoreClass = getScoreClass(o.rawScore);
    const targetMapId = (-o.y + halfMap) * MAP_SIZE + (o.x + halfMap) + 1;
    const didParam = villageDid ? `&newdid=${villageDid}` : "";

    const lossHTML = troopEstimateHTML(o);
    const safety =
      o.heroHpLoss != null
        ? `<span class="${hpClass(o.heroHpLoss)}">−${escapeHTML(String(o.heroHpLoss))}% hp</span>` +
          lossHTML
        : lossHTML;
    const fitHTML =
      o.scale === 1
        ? '<span class="_vphp-ok">Clears</span>'
        : `<span class="_vphp-high" title="Copies of this team needed to clear at this risk level">${o.remaining ? escapeHTML(String(o.remaining)) + " left · " : ""}${o.scale ? "×" + escapeHTML(String(o.scale)) : "Can't clear"}</span>`;
    const meta = _metaHTML(o, safety + fitHTML);
    const stats =
      `<span>score <b class="_vpresult-xp">${escapeHTML(String(o.rawScore.toFixed(0)))}</b></span>` +
      `<span>xp <b class="_vpresult-xp">${escapeHTML(String(o.oasisXP))}</b></span>` +
      `<span>res/loss <b style="color:#cfd3d8">${escapeHTML(String(Math.round(o.resPerLoss)))}</b></span>`;

    html += _resultRowHTML({
      scoreClass,
      value: `${netSign}${escapeHTML(o.netRes.toLocaleString())}`,
      unit: "net",
      meta,
      score: escapeHTML(String(o.oasisXP)),
      rallyHref: `/build.php?gid=16&tt=2&eventType=4&targetMapId=${targetMapId}${didParam}`,
      rallyLabel: "Send",
      chips: _garrisonChips(o.animals),
      stats,
    });
  });

  container.innerHTML = html;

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
      stashRallyPayload(a.href, payload);
    });
  });
}
