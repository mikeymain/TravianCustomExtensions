const ALARM_NAME = "fetchRankStats";
const api = (typeof browser !== 'undefined') ? browser : chrome;

// Calculate the timestamp for the next "Top of the Hour"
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
        performBackgroundFetch();
    });
});

api.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAME) performBackgroundFetch();
});

async function performBackgroundFetch() {
    const storage = await api.storage.local.get(['serverUrl']);
    const serverUrl = storage.serverUrl;
    
    if (!serverUrl) return;

    const storageKey = `history_${serverUrl}`;
    const storageRes = await api.storage.local.get([storageKey]);
    let history = storageRes[storageKey] || [];
    
    const lastEntry = history.length > 0 ? history[history.length - 1] : { top10: [] };
    const current = { ...lastEntry, timestamp: Date.now() };

    let foundAny = false;

    const cleanNum = (str) => {
        if (typeof str === 'number') return str;
        if (!str) return null;
        str = str.replace(/<[^>]*>/g, '').trim().toLowerCase();
        let mult = 1;
        if (str.includes('k')) { multiplier = 1000; str = str.replace('k', ''); }
        else if (str.includes('m')) { multiplier = 1000000; str = str.replace('m', ''); }
        if (mult > 1) { str = str.replace(',', '.'); return Math.round(parseFloat(str) * mult); }
        if (/\.\d{3}\b/.test(str)) str = str.replace(/\./g, '');
        const digits = str.replace(/[^0-9]/g, '');
        return digits ? parseInt(digits) : null;
    };

    const extractReactData = (html) => {
        try {
            const marker = 'viewData:';
            const startIdx = html.indexOf(marker);
            if (startIdx === -1) return null;
            let currentIdx = startIdx + marker.length;
            while (currentIdx < html.length && html[currentIdx] !== '{') currentIdx++;
            let braceCount = 0, jsonEnd = -1, jsonStart = currentIdx;
            
            for (let i = currentIdx; i < html.length; i++) {
                if (html[i] === '{') braceCount++;
                else if (html[i] === '}') braceCount--;
                if (braceCount === 0) { jsonEnd = i + 1; break; }
            }

            if (jsonEnd !== -1) {
                const data = JSON.parse(html.substring(jsonStart, jsonEnd));
                const res = {};
                if (data.populationRank?.serverRank?.length) res.rankPop = data.populationRank.serverRank.at(-1).rank;
                if (data.resourceRank?.rank) res.rankProd = data.resourceRank.rank.server;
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
                    if (data.villageStrength.offenceRanks) res.rankOff = data.villageStrength.offenceRanks.server;
                    if (data.villageStrength.offenceStrength && Array.isArray(data.villageStrength.offenceStrength)) {
                        let max = 0; data.villageStrength.offenceStrength.forEach(v => { if(v.strength>max) max=v.strength; });
                        res.pointsOff = Math.ceil(max);
                    }
                    if (data.villageStrength.defenceStrength && Array.isArray(data.villageStrength.defenceStrength)) {
                        let sum = 0; data.villageStrength.defenceStrength.forEach(v => { sum += (v.strength || 0); });
                        res.pointsDef = Math.ceil(sum);
                    }
                }
                return res;
            }
        } catch(e) {}
        return null;
    };

    try {
        const topRes = await fetch(`${serverUrl}/statistics/player/top10`, { credentials: 'include' });
        if(topRes.ok) {
            const topText = await topRes.text();
            const doc = new DOMParser().parseFromString(topText, 'text/html');
            const tables = doc.querySelectorAll('table');
            const extract = (table) => {
                if(!table) return null;
                const own = table.querySelector('tr.own');
                if(!own) return null;
                const r = cleanNum(own.querySelector('.ra')?.innerText);
                const v = cleanNum(own.querySelector('.val.lc')?.innerText || own.querySelector('.val')?.innerText);
                return { rank: r, val: v };
            };
            let idxPvp = 1, idxDef = 2, idxPve = 3, idxRob = 4;
            if (tables.length === 4) { idxPvp=0; idxPve=1; idxDef=2; idxRob=3; } 
            if(tables[idxPvp]) { const d=extract(tables[idxPvp]); if(d) { current.rankPvp=d.rank; foundAny=true; } }
            if(tables[idxDef]) { const d=extract(tables[idxDef]); if(d) { current.rankDefTop=d.rank; foundAny=true; } }
            if(tables[idxPve]) { const d=extract(tables[idxPve]); if(d) { current.rankPve=d.rank; foundAny=true; } }
            if(tables[idxRob]) { const d=extract(tables[idxRob]); if(d) { current.rankRob=d.rank; current.valRob=d.val; foundAny=true; } }
        }
    } catch(e) {}

    try {
        const genRes = await fetch(`${serverUrl}/statistics/general`, { credentials: 'include' });
        if(genRes.ok) {
            const genText = await genRes.text();
            const json = extractReactData(genText);
            if (json) {
                if(json.rankPop) { current.rankPop=json.rankPop; foundAny=true; }
                if(json.rankProd) current.rankProd=json.rankProd;
                if(json.pointsProd) current.pointsProd=json.pointsProd;
                if(json.rankCp) current.rankCp=json.rankCp;
                if(json.cpProd) current.cpProd=json.cpProd;
                if(json.rankDef) current.rankDef=json.rankDef;
                if(json.rankOff) current.rankOff=json.rankOff;
                if(json.pointsOff) current.pointsOff=json.pointsOff;
                if(json.pointsDef) current.pointsDef=json.pointsDef;
            }
            const doc = new DOMParser().parseFromString(genText, 'text/html');
            const scan = (c) => { const el=doc.querySelector(`.rankDisplay.${c}`); return el?cleanNum(el.innerText):null; };
            if(!current.rankPop) current.rankPop=scan('Population');
            if(!current.rankProd) current.rankProd=scan('Production');
            if(!current.rankCp) current.rankCp=scan('CPperDay');
            if(!current.rankDef) current.rankDef=scan('Defensive');
            if(!current.rankOff) current.rankOff=scan('Offensive');
            
            const icons = Array.from(doc.querySelectorAll('.inlineIcon i'));
            if(!current.pointsDef) {
                const dI = icons.find(i=>i.className.includes('defence_medium'));
                if(dI?.nextElementSibling) current.pointsDef=cleanNum(dI.nextElementSibling.innerText);
            }
            if(!current.pointsOff) {
                const oI = icons.find(i=>i.className.includes('offence_medium')||i.className.includes('of ence_medium'));
                if(oI?.nextElementSibling) current.pointsOff=cleanNum(oI.nextElementSibling.innerText);
            }
            if(!current.cpProd) {
                const cp = doc.querySelector('.cpProduction');
                if(cp) current.cpProd=cleanNum(cp.innerText);
            }
        }
    } catch(e) {}

    try {
        const ovRes = await fetch(`${serverUrl}/statistics/player/overview`, { credentials: 'include' });
        if(ovRes.ok) {
            const ovText = await ovRes.text();
            const doc = new DOMParser().parseFromString(ovText, 'text/html');
            const tables = doc.querySelectorAll('table');
            
            // --- UPDATED POPULATION LOGIC FOR BACKGROUND ---
            // Look for the table with the .pop cell
            for (const table of tables) {
                const own = table.querySelector('tr.own');
                if (own) {
                    const popCell = own.querySelector('.pop');
                    if (popCell) {
                        const val = cleanNum(popCell.innerText);
                        const rank = cleanNum(own.querySelector('.ra')?.innerText);
                        if(val) current.valPop = val;
                        if(rank) current.rankPop = rank;
                        foundAny = true;
                        break;
                    }
                }
            }
        }
    } catch(e) {}

    if (foundAny) {
        history.push(current);
        if (history.length > 2000) history.shift();
        
        const saveObj = {};
        saveObj[storageKey] = history;
        api.storage.local.set(saveObj);
    }
}