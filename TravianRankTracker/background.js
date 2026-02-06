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
    
    // Default current object
    const current = { 
        timestamp: Date.now(),
        rankPop: 0, valPop: 0,     // Overview Pop
        rankAtt: 0, valAtt: 0,     // Overview Attack
        rankDef: 0, valDef: 0,     // Overview Def
        rankProd: 0                // Production
    };

    let foundAny = false;

    // --- 1. Fetch Overview (Standard HTML) ---
    // Good for pop and pop rank
    try {
        const ovRes = await fetch(`${serverUrl}/statistics/player/overview`, { credentials: 'include' });
        if(ovRes.ok) {
            const text = await ovRes.text();
            const doc = new DOMParser().parseFromString(text, 'text/html');
            const row = doc.querySelector('tr.own');
            if (row) {
                const clean = (s) => s ? parseInt(s.replace(/\D/g, ''), 10) : 0;
                current.rankPop = clean(row.querySelector('.ra')?.innerText);
                current.valPop = clean(row.querySelector('.pop')?.innerText);
                foundAny = true;
            }
        }
    } catch(e) { console.error("Overview Fetch Error", e); }

    // --- 2. Fetch JSON Data for Production Rank (The React Part) ---
    try {
        const statRes = await fetch(`${serverUrl}/statistics`, { credentials: 'include' });
        if (statRes.ok) {
            const text = await statRes.text();
            // Regex to grab the JSON payload Travian uses
            const jsonMatch = text.match(/viewData:\s*(\{.*\}),\s*\[/);
            
            if (jsonMatch && jsonMatch[1]) {
                const jsonData = JSON.parse(jsonMatch[1]);
                
                // *** FIX: Use rankDaily ***
                if (jsonData.resourceRank && jsonData.resourceRank.rankDaily) {
                    current.rankProd = jsonData.resourceRank.rankDaily.server;
                    foundAny = true;
                } else if (jsonData.resourceRank && jsonData.resourceRank.rank) {
                    // Fallback
                    current.rankProd = jsonData.resourceRank.rank.server;
                    foundAny = true;
                }
            }
        }
    } catch(e) { console.error("JSON Fetch Error", e); }

    if (foundAny) {
        history.push(current);
        if (history.length > 2000) history.shift();
        
        const saveObj = {};
        saveObj[storageKey] = history;
        api.storage.local.set(saveObj);
    }
}