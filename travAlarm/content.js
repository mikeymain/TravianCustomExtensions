/**
 * TRAVIAN WATCHMAN PRO - CONTENT SCRIPT
 * Version: 5.9 (Remote Fetch, Auto-Regen, Auto-Prod Fetch & Server Isolation)
 */

// Universal API
const api = (typeof browser !== 'undefined') ? browser : chrome;

// ==========================================
// CONFIGURATION & STATE
// ==========================================
let lastNamesKey = "";
let silencedAlarms = new Set();
let localTracked = new Set();
let currentAlarms = [];

// "suppressedAttacks" tracks deleted Sirens (🚨)
let suppressedAttacks = new Set(); 

const uiRefs = new Map();

// Track unique sirens to prevent loops
let acknowledgedSirens = new Set(); 

let lastHeroStatusText = ""; 
let isScanning = false;
let heroScanReady = false; 
let lastRallyFetchTime = 0;
let isFetchingRally = false;
let tooltipEl = null;

let globalVillageMap = {}; 

let isFetchingProd = false;
let lastProdFetchTime = 0;

let isFetchingTraining = false;
let lastTrainingFetchTime = 0;

// ==========================================
// SERVER TAG GENERATION
// ==========================================
const generateServerTag = () => {
    let host = window.location.hostname;
    host = host.replace(/^www\./, '').replace(/\.travian\.[a-z]+$/, '');

    const regionShorteners = {
        'europe': 'eur', 'america': 'ame', 'arabia': 'ara',
        'international': 'int', 'hispano': 'esp', 'nordic': 'nor',
        'balkans': 'blk', 'asia': 'asi', 'com': '' 
    };

    const parts = host.split('.').map(part => {
        return regionShorteners[part] || part;
    }).filter(p => p !== ''); 

    return `[${parts.join('.')}]`;
};

const serverTag = generateServerTag();

const DEFAULT_SHORTCUTS = [
    { label: "15m", minutes: 15, isRecurring: false },
    { label: "30m", minutes: 30, isRecurring: false }
];

const cleanText = (str) => str.replace(/\s+/g, ' ').trim();
const cleanCoords = (str) => str.replace(/[^\d|−-]/g, '').replace('−', '-');
const cleanNumber = (str) => parseInt(str.replace('−', '-').replace(/[^\d-]/g, ''), 10);


// ==========================================
// HELPERS
// ==========================================

function parseSmartDuration(input) {
    if (!input) return null;
    let str = input.toString().trim();
    
    if (str.includes(':') || str.includes('.')) {
        let parts = str.replace(/\./g, ':').split(':').map(n => parseInt(n, 10) || 0);
        if (parts.length === 3) return (parts[0] * 3600 * 1000) + (parts[1] * 60 * 1000) + (parts[2] * 1000);
        if (parts.length === 2) return (parts[0] * 60 * 1000) + (parts[1] * 1000);
    }
    
    const num = parseFloat(str);
    if (!isNaN(num)) return num * 60 * 1000;
    return null;
}

function formatDurationForPrompt(ms) {
    if (ms < 0) return "0";
    const totalSec = Math.floor(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    if (s === 0) return `${m}`;
    return `${m}:${s.toString().padStart(2, '0')}`;
}

function generateSmartBuildingName() {
    const possibleHeaders = [
        document.querySelector('.windowTitle'),
        document.querySelector('#content .titleInHeader'),
        document.querySelector('div.fluidHeading'),
        document.querySelector('h1')
    ];
    const headerNode = possibleHeaders.find(el => el && el.innerText.trim().length > 0);
    let rawName = headerNode ? headerNode.innerText.trim() : "";
    
    rawName = rawName.replace(/[\t\n]/g, '').trim();

    if (!rawName) return "Reinforcements in";

    if (rawName.toLowerCase().includes('overview')) {
        return "Crop full in";
    }

    const match = rawName.match(/^(.*?)\s(?:Level|Lvl|level)\s*(\d+)$/i);
    if (match) {
        const namePart = match[1].trim();
        const currentLevel = parseInt(match[2], 10);
        return `Queue ${namePart} Level ${currentLevel + 1}`;
    }
    
    return `Queue ${rawName}`;
}

function calculateDelayFromSmartText(text, node = null) {
    if (node && node.getAttribute('value')) {
        const seconds = parseInt(node.getAttribute('value'), 10);
        if (!isNaN(seconds)) return seconds * 1000;
    }

    if (!text) return null;

    let clean = text.toLowerCase()
                    .replace(/in/g, '')
                    .replace(/hrs\.?/g, '')
                    .replace(/min\.?/g, '')
                    .replace(/sec\.?/g, '')
                    .replace(/,/g, '') 
                    .trim();

    const hmsMatch = clean.match(/^(\d{1,2})[:.](\d{1,2})[:.](\d{1,2})$/);
    if (hmsMatch) {
        const h = parseInt(hmsMatch[1], 10);
        const m = parseInt(hmsMatch[2], 10);
        const s = parseInt(hmsMatch[3], 10);
        return (h * 3600 * 1000) + (m * 60 * 1000) + (s * 1000);
    }

    const timeMatch = clean.match(/(\d{1,2}):(\d{2})/);
    const dateMatch = clean.match(/(\d{1,2})\.(\d{2})/);
    
    if (timeMatch) {
        const now = new Date();
        let targetDate = new Date();

        if (dateMatch) {
            const day = parseInt(dateMatch[1], 10);
            const month = parseInt(dateMatch[2], 10) - 1; 
            targetDate.setFullYear(now.getFullYear(), month, day);
        }

        targetDate.setHours(parseInt(timeMatch[1], 10), parseInt(timeMatch[2], 10), 0, 0);

        if (!dateMatch && targetDate.getTime() <= now.getTime()) {
            targetDate.setDate(targetDate.getDate() + 1);
        } 
        else if (dateMatch && targetDate.getTime() < (now.getTime() - 86400000)) {
            targetDate.setFullYear(now.getFullYear() + 1);
        }

        return targetDate.getTime() - now.getTime();
    }

    return parseSmartDuration(clean);
}

function getStyledDisplayName(rawName, isRecurring) {
    let cleanName = rawName.replace(/\[[^\]]+\]/g, '').trim();
    cleanName = cleanName.replace(/\s{2,}/g, ' ');

    let displayName = cleanName;

    if (cleanName.includes('|')) {
        const idx = cleanName.indexOf('|');
        const boldPart = cleanName.substring(0, idx);
        const greyPart = cleanName.substring(idx + 1);
        displayName = `${boldPart.trim()}<span style="color: #9ca3af !important; font-weight: normal; margin-left: 5px;">${greyPart.trim()}</span>`;
    } else {
        const parts = cleanName.match(/^(.*?)(\s\(.*?\))(\s#\d+)?$/);
        if (parts) {
            displayName = `${parts[1]}<span style="color: #9ca3af !important; font-weight: normal;">${parts[2]}${parts[3] || ""}</span>`;
        }
    }

    displayName = displayName.replace(serverTag, '').trim(); 
    displayName = displayName.replace('⚠️', '<span class="danger-icon">⚠️</span>');
    displayName = displayName.replace('🚨', '<span class="danger-icon" style="font-size:1.2em;">🚨</span>');
    if (isRecurring) displayName += ` <span class="recurring-indicator" title="Recurring Alarm">↺</span>`; 
    
    return displayName;
}

// ==========================================
// CORE LOGIC: SCANNERS
// ==========================================

function scan() {
    if (isScanning) return;
    isScanning = true;
    setTimeout(() => { isScanning = false; }, 50);

    if (typeof timerWidget !== 'undefined' && timerWidget) {
        const isMap = window.location.pathname.includes('karte.php');
        const isFull = new URLSearchParams(window.location.search).get('fullscreen') === '1';
        timerWidget.style.display = (isMap && isFull) ? 'none' : '';
    }

    try {
        const villageMap = scanVillages(); 
        const activeVillage = getActiveVillageName();
        const found = [];
        let matchedBuildingIds = null; 

        scanProduction(activeVillage); 
        scanNPCBuild(activeVillage);   

        try {
            const scanResult = scanBuildings(activeVillage);
            if (scanResult !== null) {
                found.push(...scanResult.newBuildings);
                matchedBuildingIds = scanResult.matchedIds;
            }
        } catch (e) { console.error("Building Scan Error:", e); }

        try {
            const heroStatuses = scanHero(activeVillage, villageMap);
            if (heroStatuses && heroStatuses.length > 0) found.push(...heroStatuses); 
        } catch (e) { console.error("Hero Scan Error:", e); }

        try {
            const resStatus = scanResources();
            if (resStatus.length > 0) found.push(...resStatus);
        } catch (e) { console.error("Resource Scan Error:", e); }

        // Deep Attack Scanner
        try {
            scanForSidebarAttacksAndFetch();
        } catch (e) { console.error("Sidebar Scan Error:", e); }

        try {
            const celebrations = scanCulturePoints();
            if (celebrations.length > 0) found.push(...celebrations);
        } catch (e) { console.error("CP Scan Error:", e); }

        // Training queue on-page trigger
        try {
            const isTrainingStatsPage = window.location.pathname.includes('/village/statistics/troops/training');
            const isTrainingBuildingPage = window.location.pathname.includes('build.php')
                && !!document.querySelector('.trainBuilding');
            if (isTrainingStatsPage || isTrainingBuildingPage) {
                fetchTrainingData();
            }
        } catch (e) { console.error("Training Scan Error:", e); }

        if (matchedBuildingIds !== null) handleQueueCleanup(matchedBuildingIds, activeVillage);
        if (found.length > 0) api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: found });
        
    } catch (err) { console.error("Watchman Main Loop Error:", err); }
}

// ==========================================
// BACKGROUND PRODUCTION FETCHER
// ==========================================
async function fetchProductionData() {
    const now = Date.now();
    if (isFetchingProd || (now - lastProdFetchTime < 10000)) return; 
    isFetchingProd = true;
    lastProdFetchTime = now;
    
    try {
        const res = await fetch('/village/statistics/resources/production');
        const text = await res.text();
        const parser = new DOMParser();
        const doc = parser.parseFromString(text, 'text/html');

        const rows = doc.querySelectorAll('tbody tr');
        rows.forEach(row => {
            if (row.classList.contains('sum') || row.querySelector('.empty')) return;
            const vilNode = row.querySelector('.vil a');
            if (!vilNode) return;
            
            const vName = cleanText(vilNode.innerText);
            
            const getVal = (selector) => {
                const el = row.querySelector(selector);
                if (!el) return 0;
                return parseInt(el.innerText.replace(/[^\d-]/g, ''), 10) || 0;
            };
            
            const pW = getVal('.lum');
            const pC = getVal('.clay');
            const pI = getVal('.iron');
            const pCr = getVal('.crop');
            const total = pW + pC + pI + pCr;
            
            const prodMap = { w: pW, c: pC, i: pI, cr: pCr };
            localStorage.setItem(`watchman_prod_total_${serverTag}_${vName}`, total);
            localStorage.setItem(`watchman_prod_map_${serverTag}_${vName}`, JSON.stringify(prodMap));
        });
        
        scan(); // Re-trigger scan to update NPC text
    } catch (e) {
        console.error("Watchman: Failed to fetch production data", e);
    } finally {
        isFetchingProd = false;
    }
}

// ==========================================
// TRAINING QUEUE FETCHER
// ==========================================
async function fetchTrainingData() {
    const now = Date.now();
    if (isFetchingTraining || (now - lastTrainingFetchTime < 30000)) return;
    isFetchingTraining = true;
    lastTrainingFetchTime = now;

    try {
        const res = await fetch(window.location.origin + '/village/statistics/troops/training');
        const text = await res.text();
        const parser = new DOMParser();
        const doc = parser.parseFromString(text, 'text/html');

        // Group rows by [buildingName, villageName], keep max seconds (last in queue)
        const queueMap = {};

        doc.querySelectorAll('table').forEach(table => {
            const thead = table.querySelector('thead');
            if (!thead) return;

            const headerCell = thead.querySelector('th, td');
            if (!headerCell) return;
            const buildingName = cleanText(headerCell.innerText || headerCell.textContent || '');
            if (!buildingName) return;

            table.querySelectorAll('tbody tr').forEach(row => {
                const vilNode = row.querySelector('.vil a') || row.querySelector('.vil');
                if (!vilNode) return;
                const vName = cleanText(vilNode.innerText || vilNode.textContent || '');
                if (!vName) return;

                const timer = row.querySelector('.timer');
                if (!timer) return;
                const seconds = parseInt(timer.getAttribute('value'), 10);
                if (isNaN(seconds) || seconds <= 0) return;

                const key = `${buildingName}__${vName}`;
                if (!queueMap[key] || seconds > queueMap[key].seconds) {
                    queueMap[key] = { buildingName, vName, seconds };
                }
            });
        });

        const newAlarms = [];
        const activeNames = [];

        Object.values(queueMap).forEach(({ buildingName, vName, seconds }) => {
            const alarmName = `Troop Queue - ${buildingName} (${vName}) ${serverTag}`;
            activeNames.push(alarmName);
            newAlarms.push({ name: alarmName, delay: seconds * 1000, customType: 'training' });
        });

        if (newAlarms.length > 0) {
            await api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: newAlarms });
        }

        // Remove alarms for queues that are now empty
        api.runtime.sendMessage({ type: "CLEAR_STALE_TRAINING", activeNames, serverTag });

    } catch (e) {
        console.error("Watchman: Failed to fetch training data", e);
    } finally {
        isFetchingTraining = false;
    }
}


// ==========================================
// DUAL-ALARM ATTACK SYSTEM (REMOTE FETCH)
// ==========================================

function scanForSidebarAttacksAndFetch() {
    const foundAlarms = [];
    const villagesToFetch = new Set();
    let hasAnyAttack = false;

    const listEntries = document.querySelectorAll('.villageList .listEntry');
    
    if (listEntries) {
        listEntries.forEach(entry => {
            if (entry.classList.contains('attack')) {
                hasAnyAttack = true;
                
                // 1. EXTRACT DATA
                const nameNode = entry.querySelector('.name');
                const villageName = nameNode ? cleanText(nameNode.innerText) : "Unknown Village";
                const sirenKey = `SIREN_${villageName}`; 

                const link = entry.querySelector('a');
                const isActive = entry.classList.contains('active');
                let vid = null;

                if (link && link.href) {
                    const match = link.href.match(/newdid=(\d+)/);
                    if (match) vid = match[1];
                }

                // 2. QUEUE FETCH (Aggressive)
                if (vid) {
                    villagesToFetch.add(vid);
                } else if (isActive) {
                    villagesToFetch.add('CURRENT'); 
                }

                // 3. CREATE SIREN (Immediate Alert)
                if (!acknowledgedSirens.has(sirenKey) && !suppressedAttacks.has(sirenKey)) {
                    foundAlarms.push({
                        name: `🚨 Attack on ${villageName} (Scanning...) ${serverTag}`,
                        delay: 100, 
                        customType: 'attack',
                        uniqueKey: sirenKey
                    });
                }
            }
        });
    }

    // 4. EXECUTE FETCHES (For Trackers)
    const now = Date.now();
    if (villagesToFetch.size > 0 && !isFetchingRally && (now - lastRallyFetchTime > 5000)) {
        lastRallyFetchTime = now;
        
        const fetchPromises = Array.from(villagesToFetch).map(idKey => {
            const vid = (idKey === 'CURRENT') ? null : idKey;
            return fetchAndParseRallyPoint(vid);
        });
        
        Promise.allSettled(fetchPromises).then(results => {
            const allFetchedAlarms = [];
            results.forEach(res => {
                if (res.status === 'fulfilled' && res.value) {
                    allFetchedAlarms.push(...res.value);
                }
            });
            
            if (allFetchedAlarms.length > 0) {
                 api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: allFetchedAlarms });
            }
        });
    }
    
    // 5. CLEANUP
    if (!hasAnyAttack) {
         const hasActiveAttackAlarms = currentAlarms.some(a => a.customType === 'attack' && a.name.includes(serverTag));
         if (hasActiveAttackAlarms) {
            if (typeof window.noAttackConsecutiveScans === 'undefined') window.noAttackConsecutiveScans = 0;
            window.noAttackConsecutiveScans++;
            
            if (window.noAttackConsecutiveScans > 15) {
                currentAlarms.forEach(a => {
                    if (a.customType === 'attack' && a.name.includes(serverTag)) {
                        api.runtime.sendMessage({ type: "DELETE_ALARM", id: a.id, name: a.name, autoClear: true });
                    }
                });
                acknowledgedSirens.clear();
                suppressedAttacks.clear();
            }
         }
    } else {
        window.noAttackConsecutiveScans = 0;
    }

    if (foundAlarms.length > 0) {
        api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: foundAlarms });
    }
}

// Fetcher Function (Strictly for Trackers ⚠️)
async function fetchAndParseRallyPoint(vid) {
    isFetchingRally = true;
    
    let url = window.location.origin + '/build.php?gid=16&tt=1&filter=1&subfilters=1';
    if (vid) url += `&newdid=${vid}`;

    try {
        const response = await fetch(url);
        const text = await response.text();
        const parser = new DOMParser();
        const doc = parser.parseFromString(text, 'text/html');

        const foundAlarms = [];
        const infoBodies = doc.querySelectorAll('tbody.infos');
        
        infoBodies.forEach(infoBody => {
            const timer = infoBody.querySelector('.timer');
            if (!timer) return;

            const seconds = parseInt(timer.getAttribute('value'), 10);
            if (isNaN(seconds) || seconds <= 0) return;

            let headlineText = "Unknown Attack";
            let sibling = infoBody.previousElementSibling;
            while (sibling) {
                if (sibling.tagName === 'THEAD') {
                    const headline = sibling.querySelector('.troopHeadline');
                    if (headline) headlineText = cleanText(headline.innerText);
                    break;
                }
                sibling = sibling.previousElementSibling;
            }

            const trackerName = `⚠️ ${headlineText} ${serverTag}`;
            const trackerExists = currentAlarms.some(a => a.name === trackerName);
            
            if (!trackerExists) {
                foundAlarms.push({
                    name: trackerName,
                    delay: seconds * 1000,
                    customType: 'attack'
                });
            }
        });

        return foundAlarms;

    } catch (e) {
        console.error(`Watchman: Failed to fetch rally point for VID ${vid}`, e);
        return [];
    } finally {
        isFetchingRally = false;
    }
}

// ==========================================
// SCANNERS (Legacy/Other)
// ==========================================

function scanProduction(activeVillage) {
    if (!window.location.pathname.includes('dorf1.php')) return;
    const table = document.getElementById('production');
    if (!table) return;
    const rows = table.querySelectorAll('tbody tr');
    let total = 0;
    const prodMap = { w: 0, c: 0, i: 0, cr: 0 };
    rows.forEach(row => {
        const numCell = row.querySelector('.num');
        if (numCell) {
           const val = parseInt(numCell.innerText.replace('−', '-').replace(/[^0-9-]/g, ''), 10);
           if (!isNaN(val)) {
               total += val;
               if (row.querySelector('.r1') || row.querySelector('.wood')) prodMap.w = val;
               else if (row.querySelector('.r2') || row.querySelector('.clay')) prodMap.c = val;
               else if (row.querySelector('.r3') || row.querySelector('.iron')) prodMap.i = val;
               else if (row.querySelector('.r4') || row.querySelector('.crop')) prodMap.cr = val;
           }
        }
    });
    if (activeVillage) {
        localStorage.setItem(`watchman_prod_total_${serverTag}_${activeVillage}`, total);
        localStorage.setItem(`watchman_prod_map_${serverTag}_${activeVillage}`, JSON.stringify(prodMap));
    }
}

function scanNPCBuild(activeVillage) {
    const url = window.location.href.toLowerCase();
    if (url.includes('report') || url.includes('berichte.php')) return;
    const costWrappers = document.querySelectorAll('.resourceWrapper, .contractCosts, .showCosts');
    if (costWrappers.length === 0) return;
    
    const l1 = parseInt(document.getElementById('l1')?.innerText.replace(/\D/g,'') || '0');
    const l2 = parseInt(document.getElementById('l2')?.innerText.replace(/\D/g,'') || '0');
    const l3 = parseInt(document.getElementById('l3')?.innerText.replace(/\D/g,'') || '0');
    const l4 = parseInt(document.getElementById('l4')?.innerText.replace(/\D/g,'') || '0');
    const currentTotal = l1 + l2 + l3 + l4;
    
    const prodTotalRaw = localStorage.getItem(`watchman_prod_total_${serverTag}_${activeVillage}`);
    const prodTotal = parseInt(prodTotalRaw || "0", 10);

    if (!prodTotalRaw) {
        fetchProductionData();
    }

    costWrappers.forEach(wrapper => {
        if (wrapper.dataset.watchmanNpc === "true") return;
        
        const c1 = getResourceValue(wrapper, 'r1');
        const c2 = getResourceValue(wrapper, 'r2');
        const c3 = getResourceValue(wrapper, 'r3');
        const c4 = getResourceValue(wrapper, 'r4');
        const costTotal = c1 + c2 + c3 + c4;
        
        if (costTotal === 0) return; 
        if (currentTotal >= costTotal) {
            wrapper.dataset.watchmanNpc = "true"; 
            return; 
        }
        
        let sibling = wrapper.nextElementSibling;
        while (sibling && (sibling.tagName === 'INPUT' || sibling.classList.contains('clear'))) {
            sibling = sibling.nextElementSibling;
        }
        
        let durationNode = null;
        let infoNode = null;
        if (sibling && (sibling.classList.contains('duration') || sibling.querySelector('.clock') || sibling.querySelector('img[class*="clock"]'))) {
            durationNode = sibling;
            sibling = sibling.nextElementSibling;
            while (sibling && (sibling.tagName === 'INPUT' || sibling.classList.contains('clear'))) {
                sibling = sibling.nextElementSibling;
            }
        }
        if (sibling) {
            if (sibling.classList.contains('errorMessage') || sibling.classList.contains('infoMessage')) {
                infoNode = sibling;
            } else if (sibling.querySelector) {
                infoNode = sibling.querySelector('.errorMessage, .infoMessage');
            }
        }
        
        let msg = "";
        let isFetching = false;

        if (!prodTotalRaw) {
            msg = "NPC: Fetching Prod...";
            isFetching = true;
        } else if (prodTotal <= 0) {
            if (prodTotal === 0) msg = "NPC: Visit 'Resources' tab";
            else msg = "NPC: Negative Prod";
        } else {
            const missing = costTotal - currentTotal;
            const hours = missing / prodTotal;
            const seconds = Math.ceil(hours * 3600);
            const now = new Date();
            const doneTime = new Date(now.getTime() + seconds * 1000);
            const timeStr = doneTime.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit', hour12: false});
            msg = `NPC: ${timeStr}`;
        }
        if (!msg) return;

        // Clean up previously injected messages to avoid duplicates
        if (infoNode) {
            infoNode.querySelectorAll('.watchman-npc-msg').forEach(el => el.remove());
        } else {
            const target = durationNode || wrapper;
            if (target && target.parentNode) {
                target.parentNode.querySelectorAll('.watchman-npc-msg').forEach(el => el.remove());
            }
        }

        if (infoNode) {
            const span = document.createElement('span');
            span.className = 'watchman-npc-msg';
            span.style.cssText = "display: inline-block; font-family: Arial, Helvetica, Verdana, sans-serif; font-size: 12px; color: #777777; font-weight: bold; margin-left: 10px; white-space: nowrap;";
            span.innerText = `${msg}`;
            let inserted = false;
            for (let i = 0; i < infoNode.childNodes.length; i++) {
                const node = infoNode.childNodes[i];
                if (node.nodeType === 3 && node.textContent.includes("Enough resources")) {
                    infoNode.insertBefore(span, node.nextSibling);
                    inserted = true;
                    break;
                }
            }
            if (!inserted) {
                const br = infoNode.querySelector('br');
                if (br) infoNode.insertBefore(span, br);
                else infoNode.appendChild(span);
            }
        } else {
            const div = document.createElement('div');
            div.className = 'watchman-npc-msg';
            div.style.cssText = "font-family: Arial, Helvetica, Verdana, sans-serif; font-size: 11px; color: #d3d3d3; font-weight: normal; margin-top: 4px; margin-bottom: -10px;";
            div.innerText = msg;
            const target = durationNode || wrapper;
            if (target && target.parentNode) {
                target.parentNode.insertBefore(div, target.nextSibling);
            }
        }

        if (!isFetching) {
            wrapper.dataset.watchmanNpc = "true";
        }
    });
}

function getResourceValue(wrapper, typePrefix) {
    const icon = wrapper.querySelector(`.${typePrefix}, .${typePrefix}Big`);
    if (!icon) return 0;
    let valueSpan = null;
    if (icon.parentElement) {
        valueSpan = icon.parentElement.querySelector('.value');
    }
    if (valueSpan) {
        return parseInt(valueSpan.innerText.replace(/\D/g, '') || "0");
    }
    return 0;
}

function scanResources() {
    const isResPage = window.location.href.includes('/village/statistics/resources') 
                   || (window.location.href.includes('dorf3.php') && (window.location.search.includes('s=0') || !window.location.search.includes('s=')));
    if (!isResPage) return [];

    let newAlarms = [];
    const scannedVillages = new Set(); 
    const getProd = (vName) => {
        const raw = localStorage.getItem(`watchman_prod_map_${serverTag}_${vName}`);
        if(raw) { try { return JSON.parse(raw); } catch(e){} }
        return { w:0, c:0, i:0, cr:0 };
    };
    const processResourceRow = (vName, cell, icon, name, isNegativeProd) => {
        if (!cell) return;
        let delay = 0;
        const timerSpan = cell.querySelector('.timer');
        if (timerSpan) {
            delay = ((timerSpan.getAttribute('value') | 0) * 1000);
        } else {
            const text = cell.innerText.trim();
            if (/\d+:\d+:\d+/.test(text)) delay = parseSmartDuration(text);
        }
        if (delay > 0 && delay < 7200000) { 
            const stateLabel = isNegativeProd ? "Empty in" : "Full in";
            const alarmName = `${icon} ${name} ${stateLabel} | ${vName} ${serverTag}`;
            const newScheduledTime = Date.now() + delay;
            currentAlarms.forEach(a => {
                if (a.name === alarmName && Math.abs(a.scheduledTime - newScheduledTime) > 10000) {
                     api.runtime.sendMessage({ type: "DELETE_ALARM", id: a.id, name: a.name });
                }
            });
            newAlarms.push({ name: alarmName, delay: delay });
        }
    };
    const warehouseTable = document.getElementById('warehouse');
    if (warehouseTable) {
        const rows = warehouseTable.querySelectorAll('tbody tr');
        rows.forEach(row => {
            const cells = row.querySelectorAll('td');
            if (cells.length < 7) return; 
            let vName = "Village";
            const vilCell = row.querySelector('.vil') || cells[0];
            if (vilCell) {
                const aNode = vilCell.querySelector('a');
                vName = cleanText(aNode ? aNode.innerText : vilCell.innerText);
            }
            scannedVillages.add(vName);
            const whCell = cells[4];
            if (whCell) {
                const getVal = (i) => parseInt(cells[i]?.innerText.replace(/[^\d]/g, '') || "0", 10);
                const wood = getVal(1);
                const clay = getVal(2);
                const iron = getVal(3);
                const prodData = localStorage.getItem(`watchman_prod_map_${serverTag}_${vName}`);
                let pW = 0, pC = 0, pI = 0;
                let useProd = false;
                if (prodData) {
                    try {
                        const parsed = JSON.parse(prodData);
                        pW = parsed.w; pC = parsed.c; pI = parsed.i;
                        useProd = true;
                    } catch(e) {}
                }
                let delay = 0;
                const timerSpan = whCell.querySelector('.timer');
                if (timerSpan) delay = ((timerSpan.getAttribute('value') | 0) * 1000);
                else { const text = whCell.innerText.trim(); if (/\d+:\d+:\d+/.test(text)) delay = parseSmartDuration(text); }
                let finalName = "Warehouse";
                let finalIcon = "📦";
                if (delay > 0) {
                    let projW = wood, projC = clay, projI = iron;
                    if (useProd) {
                        const hours = delay / 3600000;
                        projW += (pW * hours);
                        projC += (pC * hours);
                        projI += (pI * hours);
                    }
                    const maxVal = Math.max(projW, projC, projI);
                    if (maxVal > 0) {
                        if (maxVal === projW) { finalName = "Wood"; finalIcon = "🪵"; }
                        else if (maxVal === projC) { finalName = "Clay"; finalIcon = "🧱"; }
                        else { finalName = "Iron"; finalIcon = "🔩"; }
                    }
                    processResourceRow(vName, whCell, finalIcon, finalName, false);
                }
            }
            const prod = getProd(vName);
            const isCropNeg = (prod.cr < 0);
            processResourceRow(vName, cells[6], "🌾", "Granary", isCropNeg);
        });
        performResourceCleanup(scannedVillages, newAlarms);
        return newAlarms; 
    }
    const table = document.getElementById('overview') || document.getElementById('resources') || document.querySelector('#content table');
    if (!table) return [];
    const rows = table.querySelectorAll('tbody tr');
    rows.forEach(row => {
        let vName = "Village";
        const vilCell = row.querySelector('.vil') || row.querySelector('td:first-child');
        if (vilCell) {
            const aNode = vilCell.querySelector('a');
            vName = cleanText(aNode ? aNode.innerText : vilCell.innerText);
        }
        scannedVillages.add(vName);
        const resTypes = [
            { id: 'wood', icon: '🪵', name: 'Wood', selectors: ['.lum', '.r1', 'td:nth-child(2)'] },
            { id: 'clay', icon: '🧱', name: 'Clay', selectors: ['.clay', '.r2', 'td:nth-child(3)'] },
            { id: 'iron', icon: '🔩', name: 'Iron', selectors: ['.iron', '.r3', 'td:nth-child(4)'] },
            { id: 'crop', icon: '🌾', name: 'Crop', selectors: ['.crop', '.r4', 'td:nth-child(5)'] }
        ];
        const prod = getProd(vName);
        resTypes.forEach(type => {
            let cell = row.querySelector(type.selectors[0]);
            if (!cell) cell = row.querySelector(type.selectors[1]);
            if (!cell && !row.querySelector('.lum')) cell = row.querySelector(type.selectors[2]);
            if (cell) {
                let isNeg = false;
                if (type.id === 'wood' && prod.w < 0) isNeg = true;
                if (type.id === 'clay' && prod.c < 0) isNeg = true;
                if (type.id === 'iron' && prod.i < 0) isNeg = true;
                if (type.id === 'crop' && prod.cr < 0) isNeg = true;
                processResourceRow(vName, cell, type.icon, type.name, isNeg);
            }
        });
    });
    performResourceCleanup(scannedVillages, newAlarms);
    return newAlarms;
}

function performResourceCleanup(scannedVillages, newAlarms) {
    const newAlarmNames = new Set(newAlarms.map(a => a.name));
    currentAlarms.forEach(a => {
        if (!a.name.includes("Full in") && !a.name.includes("Empty in")) return;
        let belongsToScanned = false;
        for (const v of scannedVillages) {
             const marker = `| ${v} ${serverTag}`; 
             if (a.name.includes(marker)) {
                 belongsToScanned = true;
                 break;
             }
        }
        if (belongsToScanned && !newAlarmNames.has(a.name)) {
             api.runtime.sendMessage({ type: "DELETE_ALARM", id: a.id, name: a.name });
        }
    });
}

function scanCulturePoints() {
    const isCpPage = window.location.href.includes('/village/statistics/culturepoints') 
                  || (window.location.href.includes('dorf3.php') && window.location.search.includes('s=2'));
    if (!isCpPage) return [];
    const table = document.getElementById('culture_points');
    if (!table) return [];
    const newAlarms = [];
    const rows = table.querySelectorAll('tbody tr');
    rows.forEach(row => {
        const vilNode = row.querySelector('.vil');
        const celNode = row.querySelector('.cel');
        if (!vilNode || !celNode) return;
        const aNode = vilNode.querySelector('a');
        const vName = cleanText(aNode ? aNode.innerText : vilNode.innerText);
        let delay = 0;
        const timerSpan = celNode.querySelector('.timer');
        if (timerSpan) {
            delay = ((timerSpan.getAttribute('value') | 0) * 1000); 
        } else {
            const text = celNode.innerText.trim();
            if (text && /\d/.test(text)) {
                delay = parseSmartDuration(text);
            }
        }
        if (delay > 0) {
            const alarmName = `🎉 Celebrations Ends In | ${vName} ${serverTag}`;
            const newScheduledTime = Date.now() + delay;
            currentAlarms.forEach(a => {
                if (a.name === alarmName && Math.abs(a.scheduledTime - newScheduledTime) > 10000) {
                     api.runtime.sendMessage({ type: "DELETE_ALARM", id: a.id, name: a.name });
                }
            });
            newAlarms.push({ name: alarmName, delay: delay });
        }
    });
    return newAlarms;
}

function scanVillages() {
    const map = {};
    const items = document.querySelectorAll('.villageList li, .villageList .listEntry');
    items.forEach(item => {
        const nameNode = item.querySelector('.name');
        const coordNode = item.querySelector('.coordinates.coordinatesWrapper') || item.querySelector('.coordinatesGrid .coordinatesWrapper');
        
        // Populate Global Map
        const link = item.querySelector('a');
        let vid = null;
        if (link && link.href) {
            const match = link.href.match(/newdid=(\d+)/);
            if (match) vid = match[1];
        }
        if (nameNode && vid) {
            const vName = cleanText(nameNode.innerText);
            globalVillageMap[vid] = vName;
        }

        if (nameNode && coordNode) {
            const vName = cleanText(nameNode.innerText);
            const key = cleanCoords(coordNode.innerText.trim());
            map[key] = vName;
        }
    });
    return map;
}

function getActiveVillageName() {
    const activeNode = document.querySelector('.villageList .active .name') || document.querySelector('#sidebarBoxVillagelist .active .name');
    return activeNode ? cleanText(activeNode.innerText) : "Village";
}

function scanBuildings(activeVillage) {
    const buildingList = document.querySelector('.buildingList');
    if (!buildingList) return null; 
    const rows = buildingList.querySelectorAll('li, tr');
    const now = Date.now();
    const rawBuildings = [];
    rows.forEach(row => {
        const t = row.querySelector('.timer');
        if (!t || row.classList.contains('masterBuilder')) return;
        const txt = row.innerText;
        const match = txt.match(/(.*?)\s+Level\s+(\d+)/i);
        const bName = match ? cleanText(match[1]) : cleanText(txt.split('Level')[0]);
        const bLevel = match ? match[2].trim() : "";
        const delayValue = ((t.getAttribute('value') | 0) * 1000) + 1700;
        rawBuildings.push({
            bName: bName, bLevel: bLevel,
            baseName: `${bName} lvl ${bLevel} (${activeVillage}) ${serverTag}`,
            delay: delayValue, scheduledTime: now + delayValue
        });
    });
    rawBuildings.sort((a, b) => a.scheduledTime - b.scheduledTime);
    const nameCounts = {};
    const processedBuildings = rawBuildings.map(b => {
        if (!nameCounts[b.baseName]) nameCounts[b.baseName] = 0;
        nameCounts[b.baseName]++;
        let finalName = b.baseName;
        if (nameCounts[b.baseName] > 1) finalName = `${b.baseName} #${nameCounts[b.baseName]}`;
        return { ...b, name: finalName };
    });
    const newAlarms = [];
    const matchedIds = new Set();
    const usedAlarmIds = new Set(); 
    processedBuildings.forEach(pb => {
        const bestMatch = currentAlarms.find(a => {
            if (usedAlarmIds.has(a.id || a.name)) return false; 
            const timeDiff = Math.abs(a.scheduledTime - pb.scheduledTime);
            if (timeDiff > 20000) return false; 
            if (a.name.startsWith(pb.baseName)) return true;
            const looseStart = `${pb.bName} lvl `;
            const looseEnd = `(${activeVillage}) ${serverTag}`;
            if (a.name.startsWith(looseStart) && a.name.includes(looseEnd)) return true;
            return false;
        });
        if (bestMatch) {
            const uid = bestMatch.id || bestMatch.name;
            matchedIds.add(uid);
            usedAlarmIds.add(uid);
            if (bestMatch.name !== pb.name) {
                bestMatch.name = pb.name; 
                api.runtime.sendMessage({ type: "EDIT_ALARM", id: bestMatch.id, newName: pb.name });
            }
        } else {
            newAlarms.push({ name: pb.name, delay: pb.delay });
        }
    });
    return { newBuildings: newAlarms, matchedIds };
}

function handleQueueCleanup(matchedIds, activeVillage) {
    const now = Date.now();
    currentAlarms.forEach(a => {
        if (a.name.includes('⚠️') || a.name.includes('⚔️') || a.name.includes('⭐') || a.name.includes('🌾') || a.name.includes('🎭') || a.name.includes('📦')) return;
        if (a.name.includes('🪵') || a.name.includes('🧱') || a.name.includes('🔩')) return;
        if (a.customType === 'training') return;
        const vTag = `(${activeVillage})`;
        if (!a.name.includes(vTag) || !a.name.includes(serverTag)) return;
        if (matchedIds.has(a.id || a.name)) return;
        if ((a.scheduledTime - now) > 10000) {
            api.runtime.sendMessage({ type: "DELETE_ALARM", id: a.id, name: a.name });
        }
    });
}

function scanHero(activeVillage, villageMap) {
    if (!heroScanReady) return [];
    const heroTimers = document.querySelectorAll('.heroStatus .timer, #sidebarBoxHero .timer, .tippy-content .timer, #travian_tooltip .timer');
    if (!heroTimers || heroTimers.length === 0) return [];
    const foundHeroes = [];
    const heroBox = document.querySelector('#sidebarBoxHero') || document.querySelector('.heroStatus');
    const heroTextNode = heroBox ? heroBox.querySelector('.text') : null;
    const currentHeroText = heroTextNode ? heroTextNode.innerText.trim() : "";
    if (currentHeroText && currentHeroText !== lastHeroStatusText) {
        lastHeroStatusText = currentHeroText;
    }
    heroTimers.forEach(heroTimer => {
        const parent = heroTimer.closest('.heroStatus, #sidebarBoxHero, .tippy-content, #travian_tooltip');
        if (!parent) return;
        const rawStatus = parent.querySelector('.text')?.innerText || "";
        const rawStatusLower = rawStatus.toLowerCase();
        const isTooltip = parent.classList.contains('tippy-content') || parent.id === 'travian_tooltip';
        if (isTooltip) {
             const heroKeywords = ['hero', 'adventure', 'oasis', 'reinforc', 'return', 'reviv', 'dead', 'status'];
             const hasKeyword = heroKeywords.some(k => rawStatusLower.includes(k));
             const hasCoords = /\([−-]?\d+[|/][−-]?\d+\)/.test(rawStatus);
             if (!hasKeyword && !hasCoords) return;
        }
        const delayValue = ((heroTimer.getAttribute('value') | 0) * 1000) + 2000;
        if (delayValue <= 0 || delayValue > 360000000) return;
        const scheduledTime = Date.now() + delayValue;
        const coordMatch = rawStatus.match(/\([−-]?\d+[|/][−-]?\d+\)/);
        let matchedVillageName = "";
        if (coordMatch) {
            const key = cleanCoords(coordMatch[0]);
            matchedVillageName = villageMap[key];
        }
        const homeLink = parent.querySelector('a[href*="id="]');
        let originName = homeLink ? cleanText(homeLink.innerText.split('\n')[0]) : (activeVillage || "Home Village");
        let actionLabel = "";
        let targetName = "";
        if (rawStatusLower.includes("oasis")) { actionLabel = "Going to Oasis"; targetName = originName; }
        else if (rawStatusLower.includes("adventure")) { actionLabel = "Going to Adventure"; targetName = originName; }
        else if (rawStatusLower.includes("reinforce")) { actionLabel = "Reinforcing"; targetName = matchedVillageName || (coordMatch ? coordMatch[0] : originName); }
        else if (rawStatusLower.includes("attack")) { actionLabel = "Attacking from"; targetName = originName; }
		else { actionLabel = "Returning to"; targetName = matchedVillageName || (coordMatch ? coordMatch[0] : originName); }
        const heroName = `<span class="hero-icon">⚔️</span> ${cleanText(`${actionLabel} | ${targetName}`)} ${serverTag}`;
        const serverHeroExists = currentAlarms.some(a => a.name.includes(actionLabel) && a.name.includes(serverTag) && Math.abs(a.scheduledTime - scheduledTime) < 30000);
        if (!serverHeroExists && !localTracked.has(heroName)) {
            localTracked.add(heroName);
            foundHeroes.push({ name: heroName, delay: delayValue });
        }
    });
    return foundHeroes;
}

// ==========================================
// SYNC STATE & UI REFRESH
// ==========================================
async function syncState(force = false) {
    if (!force && document.querySelector('.inline-editor')) return;
    
    const res = await api.runtime.sendMessage({ type: "GET_ACTIVE_ALARMS" });
    if (!res) return;

    let alarms = res.alarms || [];
    const now = Date.now();
    currentAlarms = alarms;
    localTracked = new Set(currentAlarms.map(a => a.name.replace(/\s#\d+$/, '')));

    const btn = document.getElementById('audio-trigger-btn');
    if (btn) {
        const mode = res.soundMode || 'all';
        if (mode === 'all') { btn.innerText = "🔊"; btn.style.opacity = "1"; }
        else if (mode === 'attacks') { btn.innerText = "⚔️"; btn.style.opacity = "1"; }
        else if (mode === 'no_buildings') { btn.innerText = "🏗️"; btn.style.opacity = "1"; } // NEW ICON
        else { btn.innerText = "🔇"; btn.style.opacity = "1"; }

        const opts = document.querySelectorAll('.audio-option');
        if (opts) {
            opts.forEach(opt => {
                if (opt.dataset.mode === mode) opt.classList.add('is-active-mode');
                else opt.classList.remove('is-active-mode');
            });
        }
    }

    currentAlarms.sort((a, b) => {
        if (!!a.isPinned !== !!b.isPinned) return a.isPinned ? -1 : 1; 
        const aDone = (a.scheduledTime - now) <= 0;
        const bDone = (b.scheduledTime - now) <= 0;
        if (aDone !== bDone) return aDone ? -1 : 1; 
        
        if (aDone && bDone) {
            const getTag = (s) => { const m = s.match(/\[([^\]]+)\]\s*$/); return m ? m[1] : "zzz"; };
            const tagA = getTag(a.name);
            const tagB = getTag(b.name);
            if (tagA !== tagB) return tagA.localeCompare(tagB);

            const getVillage = (s) => { 
                let clean = s.replace(/\[[^\]]+\]/g, '').trim(); 
                const pMatch = clean.match(/\(([^)]+)\)/);
                if (pMatch) return pMatch[1].trim(); 
                if (clean.includes('|')) return clean.split('|')[1].trim(); 
                return "ZZ_Global"; 
            };
            const villA = getVillage(a.name);
            const villB = getVillage(b.name);
            if (villA !== villB) return villA.localeCompare(villB);
            return a.name.localeCompare(b.name);
        }
        if (a.scheduledTime !== b.scheduledTime) return a.scheduledTime - b.scheduledTime;
        return a.name.localeCompare(b.name);
    });
    rebuildUI(); 
}

function rebuildUI() {
    const existingNodes = new Map();
    listContainer.querySelectorAll('.alarm-item').forEach(el => existingNodes.set(el.dataset.uid, el));
    
    currentAlarms.forEach((a, index) => {
        const uid = a.id || a.name;
        let node = existingNodes.get(uid);
        if (node && node.querySelector('.inline-editor')) { node.remove(); node = null; }
        
        if (!node) node = createAlarmNode(a, uid);
        else {
            const nameNode = node.querySelector('.n');
            if (nameNode) nameNode.innerHTML = getStyledDisplayName(a.name, a.recurring > 0);
            
            const pinBtn = node.querySelector('.watchman-pin');
            if (pinBtn) {
                if (a.isPinned) pinBtn.classList.add('active-pin');
                else pinBtn.classList.remove('active-pin');
            }
            if (a.isPinned) node.classList.add('is-pinned-row');
            else node.classList.remove('is-pinned-row');
        }

        const currentNodeAtIndex = listContainer.children[index];
        if (currentNodeAtIndex !== node) {
            if (currentNodeAtIndex) listContainer.insertBefore(node, currentNodeAtIndex);
            else listContainer.appendChild(node);
        }
        uiRefs.set(uid, { timeNode: node.querySelector('.t'), nameNode: node.querySelector('.n'), lastText: "" });
        existingNodes.delete(uid);
    });
    existingNodes.forEach(node => node.remove());
    if (currentAlarms.length === 0) {
        if (!document.getElementById('empty-msg')) listContainer.innerHTML = '<div id="empty-msg" style="color:#777; font-style:italic; text-align:center; padding: 15px;">No active timers</div>';
    } else {
        const emptyMsg = document.getElementById('empty-msg');
        if (emptyMsg) emptyMsg.remove();
    }
}

function createGlobalTooltip() {
    if (document.getElementById('watchman-float-tooltip')) return;
    const tt = document.createElement('div');
    tt.id = 'watchman-float-tooltip';
    tt.style.position = 'fixed';
    tt.style.background = 'rgba(10, 10, 10, 0.98)';
    tt.style.color = '#4ade80';
    tt.style.padding = '4px 8px';
    tt.style.borderRadius = '4px';
    tt.style.fontSize = '11px';
    tt.style.zIndex = '10000000';
    tt.style.pointerEvents = 'none';
    tt.style.border = '1px solid #444';
    tt.style.boxShadow = '0 4px 10px rgba(0,0,0,0.5)';
    tt.style.display = 'none';
    tt.style.whiteSpace = 'nowrap';
    document.body.appendChild(tt);
    tooltipEl = tt;
}

function showTooltip(e, text) {
    if (!tooltipEl) createGlobalTooltip();
    tooltipEl.innerText = text;
    tooltipEl.style.display = 'block';
    moveTooltip(e);
}

function moveTooltip(e) {
    if (!tooltipEl) return;
    const x = e.clientX - tooltipEl.offsetWidth - 10; 
    const y = e.clientY - tooltipEl.offsetHeight - 15; 
    tooltipEl.style.left = `${x}px`;
    tooltipEl.style.top = `${y}px`;
}

function hideTooltip() {
    if (tooltipEl) tooltipEl.style.display = 'none';
}

function createAlarmNode(a, uniqueId) {
    const isCustom = a.name.startsWith('⭐');
    let extraClass = "";
    if (isCustom) extraClass = (a.customType === 'manual') ? "baby-pink" : "lean-purple";
    else if (a.name.includes('⚔️')) extraClass = "hero-gold";
    else if (a.name.includes('🚨')) extraClass = "hero-gold";
    else if (a.name.includes('⚠️')) extraClass = "res-alert";
    else if (a.name.includes('🌾')) extraClass = "grain-green"; 
    else if (a.name.includes('🎉')) extraClass = "culture-green"; 
    else if (a.name.includes('🪵') || a.name.includes('🧱') || a.name.includes('🔩') || a.name.includes('📦')) extraClass = "resource-orange"; 
    
    const pinnedClass = a.isPinned ? "is-pinned-row" : "";
    const pinActive = a.isPinned ? "active-pin" : "";

    const displayName = getStyledDisplayName(a.name, a.recurring > 0);
    const editBtn = isCustom ? `<span class="watchman-edit" title="Edit" data-uid="${uniqueId}">✎</span>` : '';
    
    const div = document.createElement('div');
    div.className = `alarm-item ${pinnedClass}`;
    div.dataset.uid = uniqueId;
    div.innerHTML = `
        <div class="row-wrapper">
            <div class="pin-hover-zone"></div>
            <div class="right-hover-zone"></div>
            
            <span class="watchman-pin ${pinActive}" title="Pin to top" data-uid="${uniqueId}">📌</span>
            <div class="trigger">
                <div class="name-container"><div class="n ${extraClass}" style="color:#fff; font-weight:bold; font-size:11px;">${displayName}</div></div>
                <div class="t">--:--</div>
            </div>
            <div class="action-group">
                ${editBtn}
                <span class="watchman-del" title="Delete" data-uid="${uniqueId}">🗑️</span>
            </div>
        </div>`;
    setupAlarmListeners(div, a, uniqueId);
    return div;
}

function setupAlarmListeners(node, a, uniqueId) {
    const pinBtn = node.querySelector('.watchman-pin');
    if (pinBtn) {
        pinBtn.onclick = (e) => {
            e.stopPropagation();
            pinBtn.classList.toggle('active-pin');
            node.classList.toggle('is-pinned-row');
            api.runtime.sendMessage({ type: "TOGGLE_PIN", id: a.id }).then(() => syncState(true));
        };
    }

    const editBtn = node.querySelector('.watchman-edit');
    if (editBtn) {
        editBtn.onclick = (e) => {
            e.stopPropagation();
            let currentTag = serverTag;
            const tagMatch = a.name.match(/\[[^\]]+\]/);
            if (tagMatch) currentTag = tagMatch[0];

            let middleContent = a.name.replace(currentTag, '').replace(/^⭐\s*/, '').trim();
            let villageContext = "";
            let nameToEdit = middleContent;

            if (middleContent.includes('|')) {
                const parts = middleContent.split('|');
                nameToEdit = parts[0].trim();
                villageContext = parts[1].trim();
            } else {
                const pMatch = middleContent.match(/^(.*?)(\s\(.*?\))(\s#\d+)?$/);
                if (pMatch) {
                    nameToEdit = pMatch[1].trim();
                    villageContext = pMatch[2].replace(/[()]/g, '').trim(); 
                }
            }

            const newNameVal = prompt("Edit Name:", nameToEdit);
            if (newNameVal === null) return; 

            const currentDurationStr = formatDurationForPrompt(a.scheduledTime - Date.now());
            const newTimeStr = prompt("Edit Time Remaining (e.g. 15, 1:30):", currentDurationStr);
            if (newTimeStr === null) return; 

            let finalBaseName = newNameVal.trim() || nameToEdit;
            if (villageContext) finalBaseName = `${finalBaseName} | ${villageContext}`;

            const finalName = `⭐ ${finalBaseName} ${currentTag}`;
            const newDelay = parseSmartDuration(newTimeStr);
            
            if (newNameVal !== nameToEdit || (newDelay !== null)) {
                api.runtime.sendMessage({ type: "EDIT_ALARM", id: a.id, newName: finalName, newDelay: newDelay }).then(() => syncState(true));
            }
        };
    }
    
    const timerNode = node.querySelector('.t');
    if (timerNode) {
        timerNode.addEventListener('mouseenter', (e) => {
            if (timerNode.dataset.finishTime) {
                showTooltip(e, timerNode.dataset.finishTime);
            }
        });
        timerNode.addEventListener('mousemove', (e) => {
            moveTooltip(e);
        });
        timerNode.addEventListener('mouseleave', () => {
            hideTooltip();
        });
    }

    const handleTriggerClick = () => {
        if (node.querySelector('.inline-editor')) return;
        const now = Date.now();
        const isDone = (a.scheduledTime - now) <= 0;
        const isRecurring = a.recurring && a.recurring > 0;
        if (isDone || isRecurring) {
            if (!silencedAlarms.has(uniqueId)) { 
                if (isDone) api.runtime.sendMessage({ type: "STOP_SOUND_ONLY" }); 
                silencedAlarms.add(uniqueId); 
                syncState(); 
                if (!isDone) setTimeout(() => { if (silencedAlarms.has(uniqueId)) { silencedAlarms.delete(uniqueId); syncState(); } }, 5000);
            } else {
                if (isRecurring) api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: [{ name: a.name, delay: a.recurring, recurring: a.recurring, customType: a.customType }] });
                api.runtime.sendMessage({ type: "DELETE_ALARM", id: a.id, name: a.name }).then(syncState);
            }
        }
    };

    const trigger = node.querySelector('.trigger');
    if (trigger) trigger.onclick = handleTriggerClick;
    
    const leftZone = node.querySelector('.pin-hover-zone');
    if (leftZone) leftZone.onclick = handleTriggerClick;
    
    const rightZone = node.querySelector('.right-hover-zone');
    if (rightZone) rightZone.onclick = handleTriggerClick;

    node.querySelector('.watchman-del').onclick = (e) => { 
        e.stopPropagation(); 
        if (a.customType === 'attack') {
            if (a.name.startsWith('🚨')) {
                if (a.uniqueKey) acknowledgedSirens.add(a.uniqueKey);
                suppressedAttacks.add(a.name);
            }
        }
        api.runtime.sendMessage({ type: "DELETE_ALARM", id: a.id, name: a.name }).then(syncState); 
    };
}

function tick() {
    const now = Date.now();
    currentAlarms.forEach(a => {
        const uniqueId = a.id || a.name;
        const ref = uiRefs.get(uniqueId);
        if (!ref) return;
        const node = listContainer.querySelector(`[data-uid="${uniqueId}"]`);
        if (node && node.querySelector('.inline-editor')) return;
        
        const fDate = new Date(a.scheduledTime);
        const fTime = fDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
        const titleText = `Finish: ${fTime}`;
        if (ref.timeNode.dataset.finishTime !== titleText) {
            ref.timeNode.dataset.finishTime = titleText;
        }

        const s = Math.max(0, ((a.scheduledTime - now) / 1000) | 0);
        let newText = "";
        const isSilenced = silencedAlarms.has(uniqueId);
        if (s === 0) {
            newText = "DONE"; 
            if (ref.lastText !== newText) ref.timeNode.innerText = newText;
            if (isSilenced) { 
                if (ref.timeNode.style.color !== "rgb(136, 136, 136)") {
                    ref.timeNode.style.color = "#888"; 
                    ref.timeNode.classList.remove('flashing-alarm'); 
                    ref.nameNode.classList.remove('flashing-alarm'); 
                }
            } else { 
                ref.nameNode.classList.remove('hero-gold', 'baby-pink', 'lean-purple', 'res-alert', 'grain-green', 'culture-green', 'resource-orange');
                if (ref.timeNode.style.color !== "rgb(255, 68, 68)") {
                    ref.timeNode.style.color = "#ff4444"; 
                    ref.timeNode.classList.add('flashing-alarm'); 
                    ref.nameNode.classList.add('flashing-alarm'); 
                }
            }
        } else {
            const h = (s / 3600) | 0, m = ((s % 3600) / 60) | 0, sc = s % 60;
            newText = h > 0 ? `${h}:${m.toString().padStart(2, '0')}:${sc.toString().padStart(2, '0')}` : `${m}:${sc.toString().padStart(2, '0')}`;
            if (ref.lastText !== newText) ref.timeNode.innerText = newText;
            if (isSilenced) { if (ref.timeNode.style.color !== "rgb(136, 136, 136)") ref.timeNode.style.color = "#888"; } 
            else { if (ref.timeNode.style.color !== "rgb(113, 208, 0)") ref.timeNode.style.color = "#71d000"; }
        }
        ref.lastText = newText;
    });
}

function loadShortcuts() {
    api.storage.local.get({ watchmanShortcuts: [], watchmanHasInitialized: false }).then(async res => {
        let list = res.watchmanShortcuts;
        if (!res.watchmanHasInitialized || (list && list.length === 0 && !res.watchmanHasInitialized)) {
            await api.storage.local.set({ watchmanShortcuts: DEFAULT_SHORTCUTS, watchmanHasInitialized: true });
            list = DEFAULT_SHORTCUTS;
        }
        const anchor = document.getElementById('dynamic-options-anchor');
        if (!anchor) return;
        anchor.innerHTML = ''; 
        list.forEach(s => {
            const opt = document.createElement('div');
            opt.className = 'dropdown-option clickable';
            const activeClass = s.isRecurring ? 'is-active' : '';
            const durationMs = s.ms || (s.minutes * 60 * 1000);
            
            opt.innerHTML = `<span>${s.label}</span><div class="shortcut-actions"><span class="recurring-toggle ${activeClass}" title="Toggle Recurring">↺</span><span class="edit-shortcut" title="Edit Shortcut">✎</span><span class="remove-shortcut" title="Delete Shortcut">✕</span></div>`;
            opt.onclick = (e) => { e.stopPropagation(); handleDropdownAction(durationMs, s.label, s.isRecurring); document.getElementById('custom-dropdown-menu').style.display = 'none'; };
            const recBtn = opt.querySelector('.recurring-toggle');
            recBtn.onclick = (e) => { e.stopPropagation(); toggleRecurringShortcut(s.label); };
            const editBtn = opt.querySelector('.edit-shortcut');
            editBtn.onclick = (e) => { e.stopPropagation(); editShortcut(s.label, durationMs); };
            opt.querySelector('.remove-shortcut').onclick = (e) => { e.stopPropagation(); deleteShortcut(s.label); };
            anchor.appendChild(opt);
        });
    });
}

async function editShortcut(oldLabel, oldMs) {
    const currentDurationStr = formatDurationForPrompt(oldMs);
    const newDurationStr = prompt("Edit duration (e.g. 15, 13:30, 13.30):", currentDurationStr);
    const newMs = parseSmartDuration(newDurationStr);
    if (newMs === null) return;
    const newLabel = prompt("Edit label:", oldLabel);
    if (!newLabel) return;
    const res = await api.storage.local.get({ watchmanShortcuts: [] });
    const newList = res.watchmanShortcuts.map(s => { if (s.label === oldLabel) return { ...s, label: newLabel, ms: newMs, minutes: undefined }; return s; });
    await api.storage.local.set({ watchmanShortcuts: newList });
    loadShortcuts();
}

async function toggleRecurringShortcut(label) {
    const res = await api.storage.local.get({ watchmanShortcuts: [] });
    const newList = res.watchmanShortcuts.map(s => { if (s.label === label) return { ...s, isRecurring: !s.isRecurring }; return s; });
    await api.storage.local.set({ watchmanShortcuts: newList });
    loadShortcuts();
}

async function handleDropdownAction(val, label, isRecurring) {
    if (val === "CREATE_NEW") {
        const durStr = prompt("Enter duration (e.g. 15, 13:30, 13.30):");
        const ms = parseSmartDuration(durStr);
        if (ms !== null) {
            const defaultLabel = formatDurationForPrompt(ms) + "m";
            const labelStr = prompt("Enter label:", defaultLabel);
            if (labelStr) {
                const res = await api.storage.local.get({ watchmanShortcuts: DEFAULT_SHORTCUTS });
                const newList = [...res.watchmanShortcuts, { label: labelStr, ms: ms, isRecurring: false }];
                await api.storage.local.set({ watchmanShortcuts: newList, watchmanHasInitialized: true });
                loadShortcuts();
            }
        }
        return;
    }
    const vName = getActiveVillageName();
    api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: [{ name: `⭐ ${label} | ${vName} ${serverTag}`, delay: val, recurring: isRecurring ? val : 0 }] }).then(() => syncState());
}

async function deleteShortcut(label) {
    const res = await api.storage.local.get({ watchmanShortcuts: [] });
    const newList = res.watchmanShortcuts.filter(s => s.label !== label);
    await api.storage.local.set({ watchmanShortcuts: newList, watchmanHasInitialized: true });
    loadShortcuts();
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "OPEN_CONTEXT_ADD") {
        let prefilled = generateSmartBuildingName();
        
        if (prefilled === "Crop full in" || window.location.pathname.includes('dorf1.php')) {
             const cropAlarms = scanResources(getActiveVillageName(), true);
             
             if (cropAlarms && cropAlarms.length > 0) {
                 api.runtime.sendMessage({ 
                     type: "REFRESH_ALARMS", 
                     buildings: cropAlarms 
                 }).then(() => syncState(true));
                 return; 
             }
        }

        prefilled = prefilled.replace(/,/g, '').replace(/\s+/g, ' ').trim();
        setTimeout(() => {
            const name = prompt("Enter Alarm Name:", prefilled);
            if (!name) return;
            let text = msg.selectionText;
            let sourceNode = null;
            if (!text) { sourceNode = document.querySelector('.window .timer, #content .timer, .buildDuration .timer'); if (sourceNode) text = sourceNode.innerText; }
            let d = calculateDelayFromSmartText(text, sourceNode);
            if (d === null) { const t = prompt("Could not auto-detect time. Enter duration (e.g. 15, 1:30):"); if (t) d = parseSmartDuration(t); }
            if (d !== null && d > 0) {
                api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: [{ name: `⭐ ${name} | ${getActiveVillageName()} ${serverTag}`, delay: d - 5000, customType: 'manual' }] }).then(() => syncState(true));
            }
        }, 50);
    }
});

function handleContextParser(text) {
    if (!text) return;
    const timeMatch = text.match(/(\d{1,2})[:.](\d{1,2})/);
    if (timeMatch) {
        const dateMatch = text.match(/(\d{1,2})\.(\d{1,2})\./);
        const now = new Date();
        let targetDate = new Date();
        if (dateMatch) targetDate.setFullYear(now.getFullYear(), parseInt(dateMatch[2], 10) - 1, parseInt(dateMatch[1], 10));
        const hrs = parseInt(timeMatch[1], 10);
        const mins = parseInt(timeMatch[2], 10);
        targetDate.setHours(hrs, mins, 0, 0);
        if (!dateMatch && targetDate.getTime() <= now.getTime()) targetDate.setDate(targetDate.getDate() + 1);
        else if (dateMatch && targetDate.getTime() < (now.getTime() - 86400000)) targetDate.setFullYear(now.getFullYear() + 1);
        const delay = targetDate.getTime() - now.getTime();
        if (delay > 0) {
            const vName = getActiveVillageName();
            api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: [{ name: `⭐ Resources | ${vName} ${serverTag}`, delay: delay, customType: 'manual' }] }).then(() => syncState(true));
        }
    }
}

function startLoops() {
    setInterval(syncState, 200);
    setInterval(fetchTrainingData, 300000); // Training queue: every 5 minutes
    setTimeout(fetchTrainingData, 3000);    // Training queue: initial fetch after 3s
    const loop = () => { tick(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    new MutationObserver(() => scan()).observe(document.body, { childList: true, subtree: true });
    
    setTimeout(() => {
        heroScanReady = true;
    }, 500); 
    
    scan();
}

function createWidget() {
    const div = document.createElement('div');
    div.id = 'travian-timer-widget';
    div.innerHTML = WIDGET_HTML;
    document.body.appendChild(div);
    const minBtn = div.querySelector('#minimize-btn');
    const toggleBtn = div.querySelector('#toggle-input');
    const listContainer = div.querySelector('#timer-list');
    const presetBtn = div.querySelector('#dropdown-trigger-btn');
    const presetMenu = div.querySelector('#custom-dropdown-menu');
    const audioBtn = div.querySelector('#audio-trigger-btn');
    const audioMenu = div.querySelector('#audio-dropdown-menu');

    minBtn.onclick = () => { div.classList.toggle('is-minimized'); minBtn.innerText = div.classList.contains('is-minimized') ? '▢' : '—'; };
    presetBtn.onclick = (e) => { e.stopPropagation(); if (audioMenu) audioMenu.style.display = 'none'; presetMenu.style.display = presetMenu.style.display === 'block' ? 'none' : 'block'; };
    div.querySelector('#create-new-trigger').onclick = () => handleDropdownAction("CREATE_NEW", "");
    audioBtn.onclick = (e) => { e.stopPropagation(); if (presetMenu) presetMenu.style.display = 'none'; audioMenu.style.display = audioMenu.style.display === 'block' ? 'none' : 'block'; };
    div.querySelectorAll('.audio-option').forEach(opt => {
        opt.onclick = (e) => {
            e.stopPropagation();
            const mode = opt.dataset.mode;
            const btn = document.getElementById('audio-trigger-btn');
            if (btn) {
                if (mode === 'all') btn.innerText = "🔊";
                else if (mode === 'attacks') btn.innerText = "⚔️";
                else if (mode === 'no_buildings') btn.innerText = "🏗️";
                else btn.innerText = "🔇";
                div.querySelectorAll('.audio-option').forEach(o => o.classList.remove('is-active-mode'));
                opt.classList.add('is-active-mode');
            }
            api.runtime.sendMessage({ type: "SET_SOUND_MODE", mode: mode }).then(() => syncState());
            audioMenu.style.display = 'none';
        };
    });
    document.addEventListener('click', () => { if(presetMenu) presetMenu.style.display = 'none'; if(audioMenu) audioMenu.style.display = 'none'; });
    toggleBtn.onclick = () => {
        const nameVal = prompt("Enter Alarm Name:");
        if (!nameVal) return;
        const timeVal = prompt("Enter Duration (e.g. 15, 1:30, 0:45:00):");
        if (!timeVal) return;
        let delay = parseSmartDuration(timeVal);
        if (delay === null) { delay = calculateDelayFromSmartText(timeVal); }
        if (delay !== null && delay > 0) {
            const vName = getActiveVillageName();
            const finalName = `⭐ ${nameVal} | ${vName} ${serverTag}`;
            api.runtime.sendMessage({ type: "REFRESH_ALARMS", buildings: [{ name: finalName, delay: delay, customType: 'manual' }] }).then(() => syncState());
        } else { alert("Invalid time format."); }
    };
    const clearBtn = div.querySelector('#clear-all');
    clearBtn.onclick = async () => { if (currentAlarms.length === 0) return; if (confirm("Clear all active timers?")) { const deletePromises = currentAlarms.map(a => api.runtime.sendMessage({ type: "DELETE_ALARM", name: a.name })); await Promise.all(deletePromises); silencedAlarms.clear(); syncState(); } };
    return { timerWidget: div, listContainer, toggleBtn, audioBtn };
}

const WIDGET_HTML = `
    <div style="padding: 5px; border-bottom: 1px solid #444; background: rgba(20, 20, 20, 0.95); border-radius: 8px 8px 0 0;">
        <div class="header-controls">
            <button id="minimize-btn" class="add-btn" title="Minimize">—</button>
            <button id="clear-all" class="add-btn" title="Clear All">🗑️</button>
            <div id="custom-dropdown-container">
                <div id="dropdown-trigger-btn" title="Quick Timers"></div>
                <div id="custom-dropdown-menu">
                    <div class="dropdown-option dropdown-header">PRESETS</div>
                    <div id="dynamic-options-anchor"></div>
                    <div class="dropdown-option clickable new-btn" id="create-new-trigger">+ New</div>
                </div>
            </div>
            <button id="toggle-input" class="add-btn" title="Add Custom Alarm">+</button>
            <div id="audio-dropdown-container">
                <div id="audio-trigger-btn" title="Sound Settings">🔊</div>
                <div id="audio-dropdown-menu">
                    <div class="audio-option" data-mode="all"><span>🔊</span> All Sounds</div>
                    <div class="audio-option" data-mode="no_buildings"><span>🏗️</span> No Building</div>
                    <div class="audio-option" data-mode="attacks"><span>⚔️</span> Attacks Only</div>
                    <div class="audio-option" data-mode="none"><span>🔇</span> Mute All</div>
                </div>
            </div>
        </div>
    </div>
    <div id="timer-list" style="padding: 0 10px; font-size: 10px; color: #ccc; max-height: 380px; overflow-y: scroll; background: rgba(30, 30, 30, 0.9); border-radius: 0 0 8px 8px;"></div>
`;

const { timerWidget, listContainer, toggleBtn, audioBtn } = createWidget();
loadShortcuts();
startLoops();