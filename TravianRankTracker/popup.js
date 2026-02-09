document.addEventListener('DOMContentLoaded', async () => {
    setupTabs();
    
    const api = (typeof browser !== 'undefined') ? browser : chrome;
    
    // --- PIN FEATURE ---
    const pinBtn = document.getElementById('pin-btn');
    if (pinBtn) {
        pinBtn.addEventListener('click', async () => {
            const tabs = await api.tabs.query({ active: true, currentWindow: true });
            if (tabs[0] && tabs[0].id) {
                try {
                    await api.tabs.sendMessage(tabs[0].id, { action: "TOGGLE_OVERLAY" });
                    window.close(); 
                } catch (e) {
                    // Ignore error if not on Travian tab
                }
            }
        });
    }

    // --- SMART INITIALIZATION ---
    const storageRes = await api.storage.local.get(['serverUrl']);
    let serverOrigin = storageRes.serverUrl;
    
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    let isTravianTab = false;

    if (tab && tab.url && (tab.url.includes("travian.") || tab.url.includes("travian-"))) {
        try {
            const urlObj = new URL(tab.url);
            if (!urlObj.host.startsWith('forum') && !urlObj.host.startsWith('lobby')) {
                serverOrigin = urlObj.origin; 
                await api.storage.local.set({ serverUrl: serverOrigin });
                isTravianTab = true;
            }
        } catch (e) {}
    }

    // 3. EXECUTE UPDATE
    if (serverOrigin) {
        const storageKey = `history_${serverOrigin}`;
        const updateEl = document.getElementById('last-update');
        if(updateEl) updateEl.innerText = "(Updating...)";

        await loadFromStorage(api, storageKey);
        
        const histTab = document.getElementById('view-hist');
        if (histTab && histTab.style.display !== 'none') {
             loadGraph('all', api, storageKey);
        }

        if (isTravianTab && tab.url.includes("/statistics")) {
             await scrapeActiveScreen(tab.id, api, serverOrigin, storageKey);
        } else {
             await fetchData(serverOrigin, api, storageKey);
        }

    } else {
        document.querySelectorAll('.loading').forEach(el => el.innerText = "Please open Travian once to set up the tracker.");
    }
    
    // Reset Button Logic
    const rBtn = document.getElementById('reset-btn');
    if(rBtn) {
        rBtn.addEventListener('click', () => {
            if(confirm("Clear history for THIS server?")) {
                if(serverOrigin) {
                    const k = `history_${serverOrigin}`;
                    const clearObj = {};
                    clearObj[k] = [];
                    api.storage.local.set(clearObj).then(() => {
                        loadGraph('all', api, k);
                        document.getElementById('top10-list').innerHTML = '<div style="text-align:center; padding:10px; color:#666;">No Data</div>';
                        document.getElementById('stats-list').innerHTML = '<div style="text-align:center; padding:10px; color:#666;">No Data</div>';
                    });
                }
            }
        });
    }

    // --- BACKUP & RESTORE LOGIC ---
    const btnBackup = document.getElementById('btn-backup');
    if (btnBackup) {
        btnBackup.addEventListener('click', async () => {
            try {
                const allData = await api.storage.local.get(null);
                const blob = new Blob([JSON.stringify(allData, null, 2)], {type: "application/json"});
                const url = URL.createObjectURL(blob);
                
                const a = document.createElement('a');
                a.href = url;
                const dateStr = new Date().toISOString().slice(0,10);
                a.download = `travian_tracker_backup_${dateStr}.json`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            } catch (e) {
                alert("Failed to create backup: " + e.message);
            }
        });
    }

    const btnRestore = document.getElementById('btn-restore');
    if (btnRestore) {
        btnRestore.addEventListener('click', () => {
            document.getElementById('file-input').click();
        });
    }

    const fileInput = document.getElementById('file-input');
    if (fileInput) {
        fileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = async (ev) => {
                try {
                    const data = JSON.parse(ev.target.result);
                    await api.storage.local.clear();
                    await api.storage.local.set(data);
                    alert("Data restored successfully! The extension will now reload.");
                    location.reload(); 
                } catch(err) {
                    alert("Error restoring data. Is this a valid backup file?");
                    console.error(err);
                }
            };
            reader.readAsText(file);
        });
    }
});

// --- STRATEGIES ---
async function scrapeActiveScreen(tabId, api, serverOrigin, storageKey) {
    try {
        const result = await api.scripting.executeScript({
            target: { tabId: tabId },
            func: () => document.documentElement.outerHTML
        });
        
        if (result && result[0]) {
            processHtmlData(result[0].result, api, serverOrigin, storageKey);
        }
    } catch (e) {
        console.warn("Scrape failed, falling back to fetch", e);
        fetchData(serverOrigin, api, storageKey);
    }
}

async function fetchData(serverOrigin, api, storageKey) {
    try {
        const genRes = await fetch(`${serverOrigin}/statistics/general`, { credentials: 'include' });
        if (genRes.ok) {
            const genText = await genRes.text();
            
            if (genText.includes('name="login"')) {
                document.getElementById('stats-list').innerHTML = '<div class="error">Please log in to Travian</div>';
                return;
            }

            let mergedData = await processHtmlData(genText, api, serverOrigin, storageKey, true); 
            
            try {
                const ovRes = await fetch(`${serverOrigin}/statistics/player/overview`, { credentials: 'include' });
                if (ovRes.ok) {
                    const ovText = await ovRes.text();
                    const ovData = parseStatsRobust(ovText);
                    if (ovData.valPop) mergedData.valPop = ovData.valPop;
                    if (ovData.rankPop) mergedData.rankPop = ovData.rankPop;
                }
            } catch(e) {}

            // --- NEW: Fetch Total Production from village stats ---
            try {
                const prodRes = await fetch(`${serverOrigin}/village/statistics/resources/production`, { credentials: 'include' });
                if (prodRes.ok) {
                    const prodText = await prodRes.text();
                    const prodDoc = new DOMParser().parseFromString(prodText, 'text/html');
                    // Matches: <tr class="sum">...<span class="total">34,924</span>
                    const totalSpan = prodDoc.querySelector('.sum .total');
                    if (totalSpan) {
                        mergedData.valProd = cleanSmartNum(totalSpan.innerText);
                    }
                }
            } catch(e) {
                console.log("Prod fetch failed", e);
            }
            // --------------------------------------------------

            const top10Data = await fetchTop10(serverOrigin);
            if (top10Data.top10.length > 0) mergedData.top10 = top10Data.top10;
            ['rankPvp','rankPve','rankDefTop','rankRob','valRob'].forEach(k => {
                if(top10Data[k]) mergedData[k] = top10Data[k];
            });

            const newHistory = await saveToHistory(mergedData, api, storageKey);
            renderUI(mergedData, newHistory);

        } else {
             document.getElementById('stats-list').innerHTML = '<div class="error">Connection Error</div>';
        }
    } catch(err) {
        console.error("Fatal fetch error", err);
        document.getElementById('stats-list').innerHTML = '<div class="error">Could not connect to Server</div>';
    }
}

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

    if (returnOnly) return merged;

    if (!scannedData.foundTop10) {
        const top10Data = await fetchTop10(serverOrigin);
        if (top10Data.top10.length > 0) merged.top10 = top10Data.top10;
        ['rankPvp','rankPve','rankDefTop','rankRob','valRob'].forEach(k => {
            if(top10Data[k]) merged[k] = top10Data[k];
        });
    }

    const newHistory = await saveToHistory(merged, api, storageKey);
    renderUI(merged, newHistory);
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

async function loadFromStorage(api, storageKey) {
    if(!storageKey) return;
    const res = await api.storage.local.get([storageKey]);
    const hist = res[storageKey] || [];
    const data = hist.length > 0 ? hist[hist.length - 1] : { top10: [] };
    if (data.timestamp) renderUI(data, hist);
}

async function saveToHistory(current, api, storageKey) {
    if(!storageKey) return [];
    const res = await api.storage.local.get([storageKey]);
    let hist = res[storageKey] || [];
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

function getHistoryPoint(history, targetTime) {
    if(!history || !history.length) return null;
    let closest = null;
    let minDiff = Infinity;
    for(const item of history) {
        const diff = Math.abs(item.timestamp - targetTime);
        if(diff < minDiff) { minDiff = diff; closest = item; }
    }
    return closest;
}

function renderUI(data, history) {
    if(!data) return;
    const now = new Date();
    const time3h = now.getTime() - (3 * 60 * 60 * 1000);
    const timeDay = new Date(now).setHours(0,0,0,0);
    const timeWeek = new Date(now);
    const day = timeWeek.getDay(); 
    const diff = timeWeek.getDate() - (day === 0 ? 6 : day - 1);
    timeWeek.setDate(diff);
    timeWeek.setHours(0,0,0,0);
    const timeWeekTs = timeWeek.getTime();

    const h3 = getHistoryPoint(history, time3h);
    const hD = getHistoryPoint(history, timeDay);
    const hW = getHistoryPoint(history, timeWeekTs);

    const getDiffRow = (currRank, currVal, keyRank, keyVal, isTop10Obj = false, label = '') => {
        const getOld = (histObj) => {
            if(!histObj) return { r: null, v: null };
            if(isTop10Obj && histObj.top10) {
                const item = histObj.top10.find(i => i.label === label);
                if(item) return { r: item.rank, v: cleanSmartNum(item.val) };
            } else {
                return { r: histObj[keyRank], v: histObj[keyVal] };
            }
            return { r: null, v: null };
        };
        const o3 = getOld(h3);
        const oD = getOld(hD);
        const oW = getOld(hW);
        
        const fmt = (curr, old, isR) => {
            if(curr == null || old == null) return '<span style="color:#444">-</span>';
            const d = curr - old;
            if(d === 0) return '<span style="color:#444">=</span>';
            const c = (isR ? d < 0 : d > 0) ? '#71d000' : '#d9534f';
            return `<span style="color:${c}">${d>0?'+':''}${d.toLocaleString()}</span>`;
        };

        let rankDiffs = `3h ${fmt(currRank, o3.r, true)} D ${fmt(currRank, oD.r, true)} W ${fmt(currRank, oW.r, true)}`;
        let valDiffs = '';
        if(currVal != null && (o3.v != null || oD.v != null || oW.v != null)) {
           valDiffs = `&nbsp;&nbsp;|&nbsp;&nbsp;Val: 3h ${fmt(currVal, o3.v, false)} D ${fmt(currVal, oD.v, false)} W ${fmt(currVal, oW.v, false)}`;
        }
        return `<div style="font-size:9px; color:#888; text-align:right; margin-top:-2px; margin-bottom:4px;">Rk: ${rankDiffs}${valDiffs}</div>`;
    };

    let topHtml = '';
    if (data.top10 && data.top10.length > 0) {
        data.top10.forEach(item => {
            const valClean = cleanSmartNum(item.val);
            const valDisp = item.val ? item.val.toLocaleString() : '0';
            const rowMain = `<div class="stat-row" style="margin-bottom:0; border-bottom:none;"><span class="label">${item.label}</span><span><span class="rank-high">#${item.rank}</span> <span class="val" style="font-size:11px; opacity:0.7; margin-left:5px;">(${valDisp})</span></span></div>`;
            const rowDiff = getDiffRow(item.rank, valClean, null, null, true, item.label);
            topHtml += `<div>${rowMain}${rowDiff}</div><div style="border-bottom:1px solid #3d3d3d; margin-bottom:4px;"></div>`;
        });
    } else { 
        topHtml = '<div style="font-size:11px; color:#666; text-align:center;">No Data Yet</div>';
    }
    document.getElementById('top10-list').innerHTML = topHtml;

    let genHtml = '';
    const addGen = (lbl, val, points, keyRank, keyPoints) => {
        let cls = val <= 100 ? 'rank-mid' : 'val';
        let valDisp = points ? ` <span class="val" style="font-size:11px; opacity:0.7; margin-left:5px;">(${points.toLocaleString()})</span>` : '';
        const rowMain = `<div class="stat-row" style="margin-bottom:0; border-bottom:none;"><span class="label">${lbl}</span><span><span class="${cls}">#${val||'-'}</span>${valDisp}</span></div>`;
        const rowDiff = getDiffRow(val, points, keyRank, keyPoints, false);
        genHtml += `<div>${rowMain}${rowDiff}</div><div style="border-bottom:1px solid #3d3d3d; margin-bottom:4px;"></div>`;
    };
	
    addGen("Population", data.rankPop, data.valPop, 'rankPop', 'valPop');
    addGen("Production", data.rankProd, data.valProd, 'rankProd', 'valProd'); 
    addGen("Offensive Strength", data.rankOff, data.pointsOff, 'rankOff', 'pointsOff');
    addGen("Defensive Strength", data.rankDef, data.pointsDef, 'rankDef', 'pointsDef');
    addGen("CP Rank", data.rankCp, data.cpProd, 'rankCp', 'cpProd');

    document.getElementById('stats-list').innerHTML = genHtml;
    if(data.timestamp) document.getElementById('last-update').innerText = `Updated: ${new Date(data.timestamp).toLocaleTimeString()}`;
}

function setupTabs() {
    const b1=document.getElementById('tab-curr'), b2=document.getElementById('tab-hist');
    const v1=document.getElementById('view-curr'), v2=document.getElementById('view-hist');
    const api = (typeof browser !== 'undefined') ? browser : chrome;
    b1.onclick=()=>{ b1.classList.add('active'); b2.classList.remove('active'); v1.style.display='block'; v2.style.display='none'; };
    
    // UPDATED: History Tab Click
    b2.onclick=async()=>{ 
        b2.classList.add('active'); b1.classList.remove('active'); v1.style.display='none'; v2.style.display='block'; 
        
        // 1. Get saved filter (default to 'all')
        const prefs = await api.storage.local.get(['serverUrl', 'graphFilter']);
        const filter = prefs.graphFilter || 'all';

        // 2. Update active button state immediately
        document.querySelectorAll('.c-btn').forEach(btn => {
            if (btn.dataset.f === filter) btn.classList.add('active');
            else btn.classList.remove('active');
        });

        if(prefs.serverUrl) {
            const k = `history_${prefs.serverUrl}`;
            loadGraph(filter, api, k);
        }
    };

    // UPDATED: Graph Control Buttons
    document.querySelectorAll('.c-btn').forEach(btn=>{
        btn.onclick=async()=>{
            if(btn.id === 'btn-backup' || btn.id === 'btn-restore') return;
            
            // 1. Save selection to storage
            const filter = btn.dataset.f;
            await api.storage.local.set({ graphFilter: filter });

            document.querySelectorAll('.c-btn').forEach(b=>{
               if(b.id !== 'btn-backup' && b.id !== 'btn-restore') b.classList.remove('active');
            });
            btn.classList.add('active'); 
            
            const storageRes = await api.storage.local.get(['serverUrl']);
            if(storageRes.serverUrl) {
                const k = `history_${storageRes.serverUrl}`;
                loadGraph(filter, api, k);
            }
        };
    });
}

async function loadGraph(filter, api, storageKey) {
    if(!storageKey) return;
    const res = await api.storage.local.get([storageKey, 'graphPrefs']);
    let hist = res[storageKey] || [];
    const prefs = res.graphPrefs || {};
    const isHidden = (l, d) => prefs[l] !== undefined ? prefs[l] : d;
    if(!hist.length) return;
    hist = hist.map(item => { 
        if(item.valRob > 100000000000) item.valRob = null; 
        if(item.valRes && !item.valRob) item.valRob = item.valRes;
        return item; 
    });
    
    let data = hist;
    if (filter === 'hour') {
        const cutoff = Date.now() - 48 * 60 * 60 * 1000;
        const seenH = new Set();
        data = [];
        for(let i=hist.length-1; i>=0; i--) {
            if(hist[i].timestamp < cutoff) break;
            const d = new Date(hist[i].timestamp);
            const key = `${d.getDate()}-${d.getHours()}`;
            if(!seenH.has(key)) { seenH.add(key); data.unshift(hist[i]); }
        }
    } else if(filter !== 'all') {
        const seen = new Set(); data = [];
        for(let i=hist.length-1; i>=0; i--) {
            const d = new Date(hist[i].timestamp);
            let key = d.toDateString();
            if(filter === 'week') key = `${d.getFullYear()}-W${Math.ceil(d.getDate()/7)}`;
            if(!seen.has(key)) { seen.add(key); data.unshift(hist[i]); }
        }
    }

    const ctx = document.getElementById('rankChart').getContext('2d');
    if(window.myChart) window.myChart.destroy();
    
    Chart.defaults.color = '#888'; 
    Chart.defaults.borderColor = '#444';
    
    window.myChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: data.map(x => { const d = new Date(x.timestamp); return `${d.getDate()}/${d.getMonth()+1} ${d.getHours()}h`; }),
            datasets: [
				
                { label: 'Offensive Strength', data: data.map(x => Math.ceil(x.pointsOff||0)), borderColor: '#ff8888', borderDash:[2,2], yAxisID: 'y1', hidden: isHidden('Offensive Strength', true), spanGaps: true },
                { label: 'Defensive Strength', data: data.map(x => Math.ceil(x.pointsDef||0)), borderColor: '#88ff88', borderDash:[2,2], yAxisID: 'y1', hidden: isHidden('Defensive Strength', true), spanGaps: true },
                { label: 'PvP of the week', data: data.map(x => x.rankPvp), borderColor: '#d9534f', yAxisID: 'y', hidden: isHidden('PvP of the week', false), spanGaps: true },
                { label: 'Defenders of the week', data: data.map(x => x.rankDefTop), borderColor: '#71d000', yAxisID: 'y', hidden: isHidden('Defenders of the week', false), spanGaps: true },
                { label: 'Res Raided This Week', data: data.map(x => x.valRob), borderColor: '#5bc0de', borderDash:[5,5], yAxisID: 'y1', hidden: isHidden('Res Raided This Week', false), spanGaps: true },
                { label: 'Robbers of the week', data: data.map(x => x.rankRob), borderColor: '#337ab7', yAxisID: 'y', hidden: isHidden('Robbers of the week', true), spanGaps: true },
                { label: 'PvE of the week', data: data.map(x => x.rankPve), borderColor: '#f0ad4e', yAxisID: 'y', hidden: isHidden('PvE of the week', false), spanGaps: true },
                { label: 'Pop Rank', data: data.map(x => x.rankPop), borderColor: '#bbb', yAxisID: 'y', hidden: isHidden('Pop Rank', false), spanGaps: true },
				{ label: 'Population', data: data.map(x => x.valPop || 0), borderColor: '#eeeeee', borderDash:[2,2], yAxisID: 'y1', hidden: isHidden('Total Population', true), spanGaps: true },
				{ label: 'Production Rank', data: data.map(x => x.rankProd), borderColor: '#e6b800', yAxisID: 'y', hidden: isHidden('Prod Rank', true), spanGaps: true },
                { label: 'Production per Hour', data: data.map(x => x.valProd || 0), borderColor: '#00e6e6', borderDash:[2,2], yAxisID: 'y1', hidden: isHidden('Production/hr', false), spanGaps: true },
                { label: 'CP Rank', data: data.map(x => x.rankCp), borderColor: '#9333ea', yAxisID: 'y', hidden: isHidden('CP Rank', true), spanGaps: true },
                { label: 'CP per Day', data: data.map(x => x.cpProd), borderColor: '#4ade80', borderDash:[2,2], yAxisID: 'y1', hidden: isHidden('CP/Day', true), spanGaps: true }
			]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: { 
                legend: { 
                    labels: { usePointStyle: true, boxWidth: 6 },
                    onClick: function(e, legendItem, legend) {
                        const index = legendItem.datasetIndex; const ci = legend.chart;
                        if (ci.isDatasetVisible(index)) { ci.hide(index); legendItem.hidden = true; } else { ci.show(index); legendItem.hidden = false; }
                        const newPrefs = prefs; ci.data.datasets.forEach((ds, i) => { newPrefs[ds.label] = !ci.isDatasetVisible(i); });
                        api.storage.local.set({ graphPrefs: newPrefs });
                    }
                } 
            },
            scales: {
                y: { reverse: true, grid: {color:'#333'}, title: {display:true, text:'Rank #'}, position: 'left' },
                y1: { 
                    reverse: false, position: 'right', grid: {drawOnChartArea:false}, title: {display:true, text:'Value'},
                    ticks: { callback: function(v) { let val = Number(v); if (val >= 1.0e9) return parseFloat((val / 1.0e9).toFixed(2)) + 'B'; if (val >= 1.0e6) return parseFloat((val / 1.0e6).toFixed(2)) + 'M'; if (val >= 1.0e3) return parseFloat((val / 1.0e3).toFixed(0)) + 'k'; return val; } }
                },
                x: { ticks: {maxTicksLimit: 6} }
            },
            elements: { point: {radius: 2, hoverRadius: 5} }
        }
    });
}