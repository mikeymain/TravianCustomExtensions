// Run as a Brave DevTools Snippet on the signed-in game world.
(() => {
  "use strict";
  if (window.oasisStudy) return;
  const key = "travian.oasisStudy.v1";
  const state = JSON.parse(localStorage.getItem(key) || '{"samples":[],"reports":{}}');
  const save = () => localStorage.setItem(key, JSON.stringify(state));
  const names = ["rat", "spider", "snake", "bat", "wild boar", "wolf", "bear", "crocodile", "tiger", "elephant"];
  const clean = text => (text || "").replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/−/g, "-").trim();
  const coords = el => clean(el?.textContent).match(/(-?\d+)\s*\|\s*(-?\d+)/)?.slice(1).map(Number).join("|");
  const html = source => new DOMParser().parseFromString(source, "text/html");
  const number = value => {
    const text = clean(value);
    return /^\d+$/.test(text) ? Number(text) : null;
  };
  const active = new Map();

  function targets(list) {
    if (!Array.isArray(list) || !list.length || !list.every(p => Array.isArray(p) &&
        p.length === 2 && p.every(Number.isSafeInteger))) throw Error("Supply coordinates as [[x,y], ...].");
    return [...new Set(list.map(p => p.join("|")))];
  }

  async function request(path, signal, options) {
    const response = await fetch(path, { cache: "no-store", ...options,
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
    if (!response.ok || response.redirected) throw Error("Unexpected response " + response.status + " for " + path);
    return response;
  }

  async function repeat(job, every, minutes, work) {
    if (active.has(job)) throw Error(job + " is already running");
    if (!Number.isFinite(minutes) || minutes < 0) throw Error("Invalid duration");
    const control = new AbortController();
    active.set(job, control);
    try {
      const start = Date.now();
      for (let tick = 0; tick * every <= minutes * 60000; tick++) {
        const delay = start + tick * every - Date.now();
        if (delay > 0) await new Promise(resolve => {
          const done = () => { clearTimeout(id); control.signal.removeEventListener("abort", done); resolve(); };
          const id = setTimeout(done, delay);
          control.signal.addEventListener("abort", done, { once: true });
        });
        if (control.signal.aborted || Date.now() > start + minutes * 60000 + every) break;
        try { await work(control.signal, start); }
        catch (error) { if (!control.signal.aborted) console.warn(job, error.message); }
        if (control.signal.aborted) break;
        tick = Math.max(tick, Math.floor((Date.now() - start) / every));
      }
    } finally { active.delete(job); }
  }

  function garrison(doc, tile) {
    const title = doc.querySelector("h1, .titleInHeader");
    if (!title || coords(title) !== tile || !/\bunoccupied oasis\b/i.test(title.textContent)) throw Error("Unconfirmed free oasis");
    const table = doc.querySelector("#troop_info");
    if (!table) throw Error("Missing animal table");
    const animals = {};
    for (const row of table.querySelectorAll("tr")) {
      const icon = row.querySelector(".unit");
      if (!icon) continue;
      const id = [...icon.classList].find(c => /^u\d+$/.test(c));
      const name = names[Number(id?.slice(1)) - 31];
      const count = number(row.querySelector(".val, .value")?.textContent);
      if (!name || count === null || name in animals) throw Error("Unknown animal row");
      animals[name] = count;
    }
    if (!Object.keys(animals).length && !/\b(?:no (?:troops|animals)|none)\b/i.test(table.textContent)) throw Error("Unconfirmed empty table");
    return animals;
  }

  function watch(list, minutes = 15) {
    const tiles = targets(list);
    return repeat("tiles", 60000, minutes, async (signal, run) => {
      for (const tile of tiles) {
        if (signal.aborted) return;
        const [x, y] = tile.split("|").map(Number);
        const sample = { run, tile, requested: Date.now() };
        try {
          const response = await request("/api/v1/map/tile-details", signal, { method: "POST",
            headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
            body: JSON.stringify({ x, y }) });
          sample.serverUTC = response.headers.get("Date");
          const doc = html((await response.json()).html);
          sample.animals = garrison(doc, tile);
          sample.resources = ["wood","clay","iron","crop"].filter((_, i) =>
            doc.querySelector("#distribution .r" + (i+1)));
        } catch (error) { sample.error = error.message; }
        sample.received = Date.now();
        state.samples.push(sample);
        save();
        if (sample.error) console.warn(tile, sample.error);
      }
    });
  }

  function units(role, marker) {
    const table = role?.querySelector("table");
    const icons = [...(table?.querySelectorAll(".uniticon .unit") || [])];
    const row = table?.querySelector("." + marker)?.closest("tr");
    const cells = [...(row?.querySelectorAll("td.unit") || [])];
    if (!icons.length || cells.length !== icons.length) return null;
    const counts = {};
    for (const [i, icon] of icons.entries()) {
      const unit = [...icon.classList].find(c => /^u(?:\d+|hero)$/.test(c));
      const n = number(cells[i].textContent);
      if (!unit || n === null || unit in counts) return null;
      counts[unit] = n;
    }
    return counts;
  }

  function report(doc, id, tiles) {
    const root = doc.querySelector("#reportWrapper");
    if (!root) throw Error("Report unavailable: " + id);
    const defender = root.querySelector(".role.defender");
    const tile = coords(root.querySelector(".subject .coordinatesWrapper")) || coords(defender?.querySelector(".troopHeadline")) || coords(root.querySelector(".subject"));
    if (!tiles.includes(tile)) return null;
    const attacker = root.querySelector(".role.attacker");
    const time = clean(root.querySelector(".time .text")?.textContent);
    const m = time.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4}),\s*(\d\d):(\d\d):(\d\d)$/);
    const arrival = m ? Date.UTC(m[3].length === 2 ? 2000 + Number(m[3]) : +m[3], +m[2]-1, +m[1], +m[4], +m[5], +m[6]) : null;
    return { id, tile, time, arrival, sent: units(attacker, "troopCount_small"),
      losses: units(attacker, "troopDead_small"), defending: units(defender, "troopCount_small"),
      killed: units(defender, "troopDead_small") };
  }

  function reports(list, minutes = 77) {
    const tiles = targets(list);
    const seen = new Set(Object.keys(state.reports));
    return repeat("reports", 420000, minutes, async signal => {
      const inbox = html(await (await request("/report/offensive", signal)).text());
      const ids = new Set();
      for (const link of inbox.querySelectorAll("a[href]")) {
        const url = new URL(link.getAttribute("href"), location.origin);
        const raw = url.searchParams.get("reportId") || (/^\/report\/?$/.test(url.pathname) && url.searchParams.get("id"));
        const id = raw && raw.match(/^(\d+)(?:\||$)/)?.[1];
        if (id) ids.add(id);
      }
      if (!ids.size) console.warn("No report links found on the offensive inbox page");
      for (const id of ids) {
        if (signal.aborted) return;
        if (seen.has(id)) continue;
        let record;
        try { record = report(html(await (await request("/report?id=" + id, signal)).text()), id, tiles); }
        catch (error) { if (!signal.aborted) console.warn("Report", id, error.message); continue; }
        if (record) { state.reports[id] = record; save(); }
        seen.add(id);
      }
    });
  }

  const only = (counts, wanted) => counts && Object.keys(wanted).every(k => counts[k] === wanted[k]) &&
    Object.keys(counts).every(k => counts[k] === (wanted[k] || 0));
  function summary(list) {
    const tiles = list ? targets(list) : null;
    const windows = [], trials = [], previous = new Map(), arrivals = new Map();
    const maxima = {}, eligible = [], pairs = [], lastGain = new Map();
    for (const sample of state.samples) {
      if (tiles && !tiles.includes(sample.tile)) continue;
      const k = sample.run + "/" + sample.tile;
      const before = previous.get(k);
      previous.set(k, sample);
      const interrupted = !before?.animals || !sample.animals || names.some(name =>
        (sample.animals[name] || 0) < (before.animals[name] || 0));
      if (interrupted) {
        names.forEach(name => lastGain.delete(k + "/" + name));
        continue;
      }
      for (const animal of names) {
        const gain = (sample.animals[animal] || 0) - (before.animals[animal] || 0);
        if (gain <= 0) continue;
        const event = { tile: sample.tile, animal, gain, fromUTC: before.serverUTC, toUTC: sample.serverUTC };
        const prev = lastGain.get(k + "/" + animal);
        const times = [prev?.fromUTC, prev?.toUTC, event.fromUTC, event.toUTC].map(Date.parse);
        if (gain === 1 && prev?.gain === 1 && times.every(Number.isFinite) &&
            times[0] <= times[1] && times[1] <= times[2] && times[2] <= times[3]) {
          event.intervalSeconds = [(times[2]-times[1])/1000, (times[3]-times[0])/1000];
          const expected = { rat:300, spider:360 }[animal];
          if (expected) event.compatible = event.intervalSeconds[0] <= expected && expected <= event.intervalSeconds[1];
        }
        windows.push(event);
        lastGain.set(k + "/" + animal, event);
      }
    }
    for (const r of Object.values(state.reports).sort((a,b) => a.arrival - b.arrival)) {
      if (tiles && !tiles.includes(r.tile)) continue;
      const last = arrivals.get(r.tile);
      if (r.arrival !== null) arrivals.set(r.tile, r);
      if (only(r.sent, {u24:1}) && (only(r.defending, {u32:3}) || !r.defending))
        trials.push({ id:r.id, tile:r.tile, time:r.time, ...r.conditions, confirmedThreeSpiders: !!r.defending,
          ttSurvived: r.losses?.u24 == null ? null : r.losses.u24 === 0 });
      if (!only(r.sent, {u24:1,u26:1}) || !r.killed || !("u31" in r.killed)) continue;
      const gap = r.arrival != null && last ? (r.arrival-last.arrival)/1000 : null;
      const cleared = last?.defending && last.killed && "u31" in last.defending &&
        Object.entries(last.defending).every(([k,n]) => last.killed[k] === n);
      pairs.push({ id:r.id, tile:r.tile, gapSeconds:gap, previousClear:!!cleared });
      if (gap !== 420 || !cleared) continue;
      eligible.push(r);
      names.forEach((name,i) => { maxima[name] = Math.max(maxima[name] || 0, r.killed["u"+(31+i)] || 0); });
    }
    return { windows, pairs, trials, eligibleReports:eligible.length, maxima,
      threeOrMoreSpiderKills:eligible.filter(r => r.killed.u32 >= 3).length };
  }
  function annotate(id, smithy, allianceBonus) {
    const r = state.reports[id];
    if (!r || !only(r.sent, {u24:1})) throw Error("Choose a collected single-TT report");
    if (!Number.isInteger(smithy) || smithy < 0 || smithy > 20 ||
        !Number.isFinite(allianceBonus) || allianceBonus < 0) throw Error("Supply smithy level and bonus percent");
    r.conditions = { smithy, allianceBonus };
    save();
  }
  window.oasisStudy = { watch, reports, summary, annotate, stop: () => active.forEach(c => c.abort()),
    export: () => JSON.stringify({ world:location.host, ...state, summary:summary() }, null, 2) };
  console.info("oasisStudy ready. Use watch(), reports(), summary(), stop(), or export() on oasisStudy.");
})();

