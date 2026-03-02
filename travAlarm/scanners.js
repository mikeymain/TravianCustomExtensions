/**
 * TRAVIAN WATCHMAN PRO - SCANNERS
 */

// ==========================================
// CORE LOGIC: MAIN SCAN LOOP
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
// SCANNERS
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

function scanResources() {
    const isResPage = window.location.href.includes('/village/statistics/resources')
                   || (window.location.href.includes('dorf3.php') && (window.location.search.includes('s=0') || !window.location.search.includes('s=')));
    if (!isResPage) return [];

    let newAlarms = [];
    const scannedVillages = new Set();
    const processResourceRow = (vName, cell, icon, name) => {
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
            const alarmName = `${icon} ${name} | ${vName} ${serverTag}`;
            const newScheduledTime = Date.now() + delay;
            currentAlarms.forEach(a => {
                if (a.name === alarmName && Math.abs(a.scheduledTime - newScheduledTime) > 10000) {
                     api.runtime.sendMessage({ type: "DELETE_ALARM", id: a.id, name: a.name });
                }
            });
            newAlarms.push({ name: alarmName, delay: delay, customType: 'resource' });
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
            processResourceRow(vName, cells[4], "📦", "Warehouse");
            processResourceRow(vName, cells[6], "🌾", "Granary");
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
            { icon: '🪵', name: 'Wood', selectors: ['.lum', '.r1', 'td:nth-child(2)'] },
            { icon: '🧱', name: 'Clay', selectors: ['.clay', '.r2', 'td:nth-child(3)'] },
            { icon: '🔩', name: 'Iron', selectors: ['.iron', '.r3', 'td:nth-child(4)'] },
            { icon: '🌾', name: 'Crop', selectors: ['.crop', '.r4', 'td:nth-child(5)'] }
        ];
        resTypes.forEach(type => {
            let cell = row.querySelector(type.selectors[0]);
            if (!cell) cell = row.querySelector(type.selectors[1]);
            if (!cell && !row.querySelector('.lum')) cell = row.querySelector(type.selectors[2]);
            if (cell) {
                processResourceRow(vName, cell, type.icon, type.name);
            }
        });
    });
    performResourceCleanup(scannedVillages, newAlarms);
    return newAlarms;
}

function performResourceCleanup(scannedVillages, newAlarms) {
    const newAlarmNames = new Set(newAlarms.map(a => a.name));
    const resourceIcons = ['📦', '🌾', '🪵', '🧱', '🔩'];
    currentAlarms.forEach(a => {
        const isResourceAlarm = resourceIcons.some(icon => a.name.includes(icon))
            || a.name.includes("Full in") || a.name.includes("Empty in");
        if (!isResourceAlarm) return;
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
        if (a.name.includes('🪵') || a.name.includes('🧱') || a.name.includes('🔩') || a.name.includes('🎓')) return;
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
