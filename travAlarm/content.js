/**
 * TRAVIAN WATCHMAN PRO - ENTRY POINT
 * Version: 5.9 (Remote Fetch, Auto-Regen, Auto-Prod Fetch & Server Isolation)
 *
 * Load order (manifest.json):
 *   state.js → helpers.js → fetchers.js → scanners.js → ui.js → content.js
 */

// ==========================================
// MESSAGE LISTENER
// ==========================================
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

// ==========================================
// STARTUP
// ==========================================
function startLoops() {
    setInterval(syncState, 200);
    setTimeout(fetchTrainingData, 3000);     // Training queue: initial fetch after 3s
    setInterval(fetchTrainingData, 300000); // Training queue: every 5 minutes
    setTimeout(fetchWarehouseData, 5000);    // Warehouse/Granary: initial fetch after 5s
    setInterval(fetchWarehouseData, 600000); // Warehouse/Granary: every 10 minutes
    const loop = () => { tick(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    new MutationObserver(() => scan()).observe(document.body, { childList: true, subtree: true });

    setTimeout(() => {
        heroScanReady = true;
    }, 500);

    scan();
}

const { timerWidget, listContainer, toggleBtn, audioBtn } = createWidget();
loadShortcuts();
startLoops();
