const ALARM_NAME = "fetchRankStats";
const api = (typeof browser !== 'undefined') ? browser : chrome;

// --- ALARM SETUP ---

// Calculate timestamp for the next "Top of the Hour"
function getNextTopHour() {
    const now = new Date();
    const next = new Date(now);
    next.setHours(now.getHours() + 1, 0, 0, 0);
    return next.getTime();
}

api.runtime.onInstalled.addListener(() => {
    api.alarms.clear(ALARM_NAME).then(() => {
        api.alarms.create(ALARM_NAME, {
            when: getNextTopHour(),
            periodInMinutes: 60 
        });
        // Initial fetch on install/update
        performBackgroundFetch();
    });
});

api.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAME) performBackgroundFetch();
});

// --- MAIN FETCH LOGIC ---

async function performBackgroundFetch() {
    const storageRes = await api.storage.local.get(['serverUrl']);
    const serverOrigin = storageRes.serverUrl;
    
    // We cannot run if the user hasn't opened the popup at least once to set the URL
    if (!serverOrigin) return;

    const storageKey = `history_${serverOrigin}`;
    
    try {
        // 1. Fetch General Stats
        const genRes = await fetch(`${serverOrigin}/statistics/general`, { credentials: 'include' });
        if (!genRes.ok) return;
        const genText = await genRes.text();

        if (genText.includes('name="login"')) {
            console.log("Travian Rank Tracker: User not logged in.");
            return;
        }

        // 2. Process General Data
        let mergedData = await processHtmlData(genText, api, serverOrigin, storageKey, true);

        // 3. Fetch Overview (for specific Pop Rank/Value confirmation)
        try {
            const ovRes = await fetch(`${serverOrigin}/statistics/player/overview`, { credentials: 'include' });
            if (ovRes.ok) {
                const ovText = await ovRes.text();
                const ovData = parseStatsRobust(ovText);
                if (ovData.valPop) mergedData.valPop = ovData.valPop;
                if (ovData.rankPop) mergedData.rankPop = ovData.rankPop;
            }
        } catch(e) {}

        // --- NEW: Fetch Total Production ---
        try {
            const prodRes = await fetch(`${serverOrigin}/village/statistics/resources/production`, { credentials: 'include' });
            if (prodRes.ok) {
                const prodText = await prodRes.text();
                // DOMParser is supported in Firefox background scripts
                if (typeof DOMParser !== 'undefined') {
                    const doc = new DOMParser().parseFromString(prodText, 'text/html');
                    // Look for the sum row and total span
                    const totalSpan = doc.querySelector('.sum .total');
                    if (totalSpan) {
                        mergedData.valProd = cleanSmartNum(totalSpan.innerText);
                    }
                }
            }
        } catch(e) {
            console.error("Travian Rank Tracker: Prod fetch failed", e);
        }
        // --------------------------------------------------

        // 4. Fetch Top 10
        const top10Data = await fetchTop10(serverOrigin);
        if (top10Data.top10.length > 0) mergedData.top10 = top10Data.top10;
        ['rankPvp','rankPve','rankDefTop','rankRob','valRob'].forEach(k => {
            if(top10Data[k]) mergedData[k] = top10Data[k];
        });

        // 5. Save to Storage
        await saveToHistory(mergedData, api, storageKey);
        console.log("Travian Rank Tracker: Background update complete.", mergedData);

    } catch (e) {
        console.error("Travian Rank Tracker: Background fetch failed", e);
    }
}

// --- HELPER FUNCTIONS (Ported from popup.js) ---

async function processHtmlData(html, api, serverOrigin, storageKey, returnOnly = false) {
    const storageRes = await api.storage.local.get([storageKey]);
    let history = storageRes[storageKey] || [];
    const lastData = history.length > 0 ? history[history.length - 1] : { top10: [] };
    const merged = { ...lastData, timestamp: Date.now() };

    const jsonData = extractReactData(html);
    if (jsonData) {
        if (jsonData.rankPop) merged.rankPop = jsonData.rankPop;
        if (jsonData.rankProd) merged.rankProd = jsonData.rankProd; 
        if (jsonData.pointsProd) merged.pointsProd = jsonData.pointsProd;
        if (jsonData.rankCp) merged.rankCp = jsonData.rankCp;
        if (jsonData.cpProd) merged.cpProd = jsonData.cpProd;
        if (jsonData.rankDef) merged.rankDef = jsonData.rankDef;
        if (jsonData.rankOff) merged.rankOff = jsonData.rankOff;
        if (jsonData.pointsOff) merged.pointsOff = jsonData.pointsOff;
        if (jsonData.pointsDef) merged.pointsDef = jsonData.pointsDef;
    }

    const scannedData = parseStatsRobust(html);
    if (!merged.rankPop && scannedData.rankPop) merged.rankPop = scannedData.rankPop;
    if (scannedData.valPop) merged.valPop = scannedData.valPop;
    if (!merged.rankProd && scannedData.rankProd) merged.rankProd = scannedData.rankProd;
    if (!merged.rankCp && scannedData.rankCp) merged.rankCp = scannedData.rankCp;
    if (!merged.cpProd && scannedData.cpProd) merged.cpProd = scannedData.cpProd;
    if (!merged.rankDef && scannedData.rankDef) merged.rankDef = scannedData.rankDef;
    if (!merged.rankOff && scannedData.rankOff) merged.rankOff = scannedData.rankOff;
    
    if (!merged.pointsDef && scannedData.pointsDef) merged.pointsDef = scannedData.pointsDef;
    if (!merged.pointsOff && scannedData.pointsOff) merged.pointsOff = scannedData.pointsOff;

    if (scannedData.foundTop10) merged.top10 = scannedData.top10List;
    ['rankPvp','rankPve','rankDefTop','rankRob','valRob'].forEach(k => {
        if(scannedData[k]) merged[k] = scannedData[k];
    });

    return merged;
}

async function saveToHistory(current, api, storageKey) {
    if(!storageKey) return [];
    const res = await api.storage.local.get([storageKey]);
    let hist = res[storageKey] || [];
    
    // If last update was less than 10 mins ago, overwrite it. Otherwise push new.
    if(hist.length > 0 && (Date.now() - hist[hist.length-1].timestamp < 600000)) { 
        hist[hist.length-1] = current; 
    } else { 
        hist.push(current); 
    }
    
    if(hist.length > 2000) hist.shift();
    
    const saveObj = {};
    saveObj[storageKey] = hist;
    await api.storage.local.set(saveObj);
    return hist;
}

function extractReactData(html) {
    try {
        const marker = 'viewData:';
        const startIdx = html.indexOf(marker);
        if (startIdx === -1) return null;
        let currentIdx = startIdx + marker.length;
        while (currentIdx < html.length && html[currentIdx] !== '{') currentIdx++;
        let braceCount = 0, jsonEnd = -1, jsonStart = currentIdx;
        for (let i = currentIdx; i < html.length; i++) {
            if (html[i] === '{') braceCount++; else if (html[i] === '}') braceCount--;
            if (braceCount === 0) { jsonEnd = i + 1; break; }
        }
        if (jsonEnd !== -1) {
            const data = JSON.parse(html.substring(jsonStart, jsonEnd));
            const res = {};
            if (data.populationRank?.serverRank?.length) res.rankPop = data.populationRank.serverRank[data.populationRank.serverRank.length-1].rank;
            
            if (data.resourceRank?.rankDaily) {
                res.rankProd = data.resourceRank.rankDaily.server;
            } else if (data.resourceRank?.rank) {
                res.rankProd = data.resourceRank.rank.server;
            }

            if (data.resourceRank?.production?.perDay) {
                const p = data.resourceRank.production.perDay;
                res.pointsProd = (p.r1||0)+(p.r2||0)+(p.r3||0)+(p.r4||0);
            }
            if (data.culturePointsRank?.rank?.perDay) {
                res.rankCp = data.culturePointsRank.rank.perDay.serverRank;
                res.cpProd = data.culturePointsRank.rank.perDay.cpProduction;
            }
            if (data.villageStrength) {
                if (data.villageStrength.defenceRanks) res.rankDef = data.villageStrength.defenceRanks.server;
                if (data.villageStrength.defenceStrength) {
                    let sum = 0; data.villageStrength.defenceStrength.forEach(v => { sum += (v.strength || 0); });
                    res.pointsDef = Math.ceil(sum);
                }
                let maxOff = -1;
                let maxVillageId = null;
                if (data.villageStrength.offenceStrength) {
                    data.villageStrength.offenceStrength.forEach(v => { 
                        if(v.strength > maxOff) {
                            maxOff = v.strength;
                            maxVillageId = v.villageId;
                        }
                    });
                    if (maxOff > -1) res.pointsOff = Math.ceil(maxOff);
                }
                if (maxVillageId && data.villageStrength.villages && data.villageStrength.villages[maxVillageId]) {
                    const vData = data.villageStrength.villages[maxVillageId];
                    if (vData.offenceRanks) {
                        res.rankOff = vData.offenceRanks.server;
                    }
                } else if (data.villageStrength.offenceRanks) {
                    res.rankOff = data.villageStrength.offenceRanks.server;
                }
            }
            return res;
        }
    } catch(e) {}
    return null;
}

function cleanSmartNum(str) {
    if (typeof str === 'number') return str;
    if (!str) return null;
    str = str.toString().replace(/<[^>]*>/g, '').trim().toLowerCase();
    let multiplier = 1;
    if (str.includes('k')) { multiplier = 1000; str = str.replace('k', ''); }
    else if (str.includes('m')) { multiplier = 1000000; str = str.replace('m', ''); }
    if (multiplier > 1) { str = str.replace(',', '.'); return Math.round(parseFloat(str) * multiplier); }
    if (/\.\d{3}\b/.test(str)) str = str.replace(/\./g, '');
    const digits = str.replace(/[^0-9]/g, '');
    return digits ? parseInt(digits) : null;
}

function parseStatsRobust(html) {
    const res = { foundTop10: false, top10List: [] };
    // NOTE: DOMParser in Service Workers requires Chrome 105+ or Firefox 109+
    if (typeof DOMParser === 'undefined') return res; 

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const getRank = (c) => { const el = doc.querySelector(`.rankDisplay.${c}`); return el ? cleanSmartNum(el.innerText) : null; };
    res.rankPop = getRank('Population');
    res.rankProd = getRank('Production');
    res.rankCp = getRank('CPperDay');
    res.rankOff = getRank('Offensive');
    res.rankDef = getRank('Defensive');
    
    const icons = Array.from(doc.querySelectorAll('.inlineIcon i'));
    const defI = icons.find(i => i.className.includes('defence_medium') || i.className.includes('def_medium'));
    if(defI?.nextElementSibling) res.pointsDef = cleanSmartNum(defI.nextElementSibling.innerText);
    const offI = icons.find(i => i.className.includes('offence_medium') || i.className.includes('of ence_medium') || i.className.includes('off_medium'));
    if(offI?.nextElementSibling) res.pointsOff = cleanSmartNum(offI.nextElementSibling.innerText);
    
    const cpDiv = doc.querySelector('.cpProduction'); 
    if (cpDiv) res.cpProd = cleanSmartNum(cpDiv.innerText);

    const tables = doc.querySelectorAll('table');
    for (const table of tables) {
        const own = table.querySelector('tr.own') || table.querySelector('tr.hl');
        if (own) {
            const popCell = own.querySelector('.pop');
            if (popCell) {
                res.valPop = cleanSmartNum(popCell.innerText);
                res.rankPop = cleanSmartNum(own.querySelector('.ra')?.innerText);
                break; 
            }
        }
    }
    if (!res.valPop && tables[0]) {
         const own = tables[0].querySelector('tr.own') || tables[0].querySelector('tr.hl');
         if(own) {
             const v = cleanSmartNum(own.querySelector('.val.lc')?.innerText || own.querySelector('.val')?.innerText);
             if(v) res.valPop = v;
         }
    }

    const processTable = (table, label) => {
        if (!table) return null;
        const own = table.querySelector('tr.own') || table.querySelector('tr.hl');
        if (!own) return null;
        const r = cleanSmartNum(own.querySelector('.ra')?.innerText);
        const v = cleanSmartNum(own.querySelector('.val.lc')?.innerText || own.querySelector('.val')?.innerText);
        if (r) {
            res.top10List.push({ label: label, rank: r, val: v });
            return { rank: r, val: v };
        }
        return null;
    };

    if (tables.length > 0) {
        let idxPvp = 1, idxDef = 2, idxPve = 3, idxRob = 4;
        if(tables.length === 4) { idxPvp=0; idxPve=1; idxDef=2; idxRob=3; } 
        if(tables[idxPvp]) { const d=processTable(tables[idxPvp], "PvP of the week"); if(d) { res.rankPvp=d.rank; res.foundTop10=true; } }
        if(tables[idxDef]) { const d=processTable(tables[idxDef], "Defenders of the week"); if(d) { res.rankDefTop=d.rank; res.foundTop10=true; } }
        if(tables[idxPve]) { const d=processTable(tables[idxPve], "PvE of the week"); if(d) { res.rankPve=d.rank; res.foundTop10=true; } }
        if(tables[idxRob]) { const d=processTable(tables[idxRob], "Robbers of the week"); if(d) { res.rankRob=d.rank; res.valRob=d.val; res.foundTop10=true; } }
    }
    return res;
}

async function fetchTop10(serverOrigin) {
    const result = { top10: [] };
    if (typeof DOMParser === 'undefined') return result;

    try {
        const res = await fetch(`${serverOrigin}/statistics/player/top10`, { credentials: 'include' });
        if (!res.ok) return result;
        const text = await res.text();
        const doc = new DOMParser().parseFromString(text, 'text/html');
        const tables = doc.querySelectorAll('table');
        const extract = (table, label) => {
            if (!table) return null;
            const own = table.querySelector('tr.own') || table.querySelector('tr.hl');
            if (!own) return null;
            const r = cleanSmartNum(own.querySelector('.ra')?.innerText);
            const v = cleanSmartNum(own.querySelector('.val.lc')?.innerText || own.querySelector('.val')?.innerText);
            if (r) { result.top10.push({ label: label, rank: r, val: v }); return { rank: r, val: v }; }
            return null;
        };
        let idxPvp = 1, idxDef = 2, idxPve = 3, idxRob = 4;
        if(tables.length === 4) { idxPvp=0; idxPve=1; idxDef=2; idxRob=3; } 
        if (tables[idxPvp]) { const d = extract(tables[idxPvp], "PvP of the week"); if(d) result.rankPvp = d.rank; }
        if (tables[idxDef]) { const d = extract(tables[idxDef], "Defenders of the week"); if(d) result.rankDefTop = d.rank; }
        if (tables[idxPve]) { const d = extract(tables[idxPve], "PvE of the week"); if(d) result.rankPve = d.rank; }
        if (tables[idxRob]) { const d = extract(tables[idxRob], "Robbers of the week"); if(d) { result.rankRob = d.rank; result.valRob = d.val; } }
    } catch(e) {}
    return result;
}