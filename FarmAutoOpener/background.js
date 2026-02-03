// background.js

// State variables
let tabQueue = [];
let totalVillages = 0;
let processedCount = 0;
let activeTaskCount = 0; // Tracks currently open tabs
let getterTabId = null;

// Settings
let shouldAutoClose = true;
let shouldOpenInBackground = true;
let concurrencyLimit = 1; // Default safe limit

// Restore State
browser.storage.local.get(['queueState']).then(restoreState);

function restoreState(data) {
    if (data.queueState) {
        tabQueue = data.queueState.tabQueue || [];
        totalVillages = data.queueState.totalVillages || 0;
        processedCount = data.queueState.processedCount || 0;
        getterTabId = data.queueState.getterTabId || null;
        shouldAutoClose = data.queueState.autoClose;
        shouldOpenInBackground = data.queueState.openInBackground;
        concurrencyLimit = data.queueState.concurrency || 1;
        
        // Reset active count on reload because browser restart kills tabs
        activeTaskCount = 0; 
    }
}

function saveState() {
    browser.storage.local.set({
        queueState: {
            tabQueue: tabQueue,
            totalVillages: totalVillages,
            processedCount: processedCount,
            getterTabId: getterTabId,
            autoClose: shouldAutoClose,
            openInBackground: shouldOpenInBackground,
            concurrency: concurrencyLimit
        }
    });
}

browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    switch (msg.type) {
        case "START_QUEUE":
            tabQueue = msg.urls;
            totalVillages = tabQueue.length;
            processedCount = 0;
            activeTaskCount = 0;
            
            shouldAutoClose = msg.autoClose;
            shouldOpenInBackground = msg.openInBackground;
            concurrencyLimit = msg.concurrency || 1;
            
            if (sender.tab && sender.tab.id) {
                getterTabId = sender.tab.id;
            }
            
            browser.storage.local.set({ targetFarmList: msg.listName });
            saveState();
            
            processQueue(); // Start the engine
            break;

        case "TASK_COMPLETED":
            // A tab finished its job
            activeTaskCount--; 
            if (activeTaskCount < 0) activeTaskCount = 0;

            if (shouldAutoClose && sender.tab && sender.tab.id) {
                browser.tabs.remove(sender.tab.id);
            }
            
            // Check queue to see if we can spawn another to replace this one
            processQueue();
            return true;

        case "STOP_QUEUE":
            tabQueue = [];
            totalVillages = 0;
            processedCount = 0;
            activeTaskCount = 0;
            saveState();
            updateGetterUI();
            break;
    }
});

async function processQueue() {
    // Update UI first
    updateGetterUI();

    // Fill the empty slots up to concurrencyLimit
    while (activeTaskCount < concurrencyLimit && tabQueue.length > 0) {
        let url = tabQueue.shift();
        processedCount++;
        activeTaskCount++;
        
        saveState();
        
        // Add progress param so content script knows (optional visual)
        // const progressParam = `&progress=${processedCount}/${totalVillages}`;
        
        try {
            await browser.tabs.create({ 
                url: url, 
                active: !shouldOpenInBackground 
            });
        } catch (e) {
            console.error("Failed to open tab:", e);
            activeTaskCount--; // Revert count if failed
            processQueue(); // Try next
            return;
        }
        
        // Small delay between launching tabs to prevent browser freezing
        await new Promise(r => setTimeout(r, 300)); 
    }
}

function updateGetterUI() {
    if (getterTabId) {
        try {
            browser.tabs.sendMessage(getterTabId, {
                type: "UPDATE_PROGRESS",
                processed: processedCount,
                total: totalVillages
            });
        } catch (e) {
            // Getter tab might be closed
        }
    }
}