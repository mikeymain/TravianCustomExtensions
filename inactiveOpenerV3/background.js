// background.js

let tabQueue = [];
let totalVillages = 0;
let processedCount = 0;
let activeTabs = new Set(); 
let getterTabId = null;

let concurrencyLimit = 1;
let currentRunId = 0;
let ghostTabs = new Set(); // NEW: Track tabs that closed faster than they opened

browser.storage.local.get(['queueState']).then(restoreState);

function restoreState(data) {
    if (data.queueState) {
        tabQueue = data.queueState.tabQueue || [];
        totalVillages = data.queueState.totalVillages || 0;
        processedCount = data.queueState.processedCount || 0;
        getterTabId = data.queueState.getterTabId || null;
        concurrencyLimit = data.queueState.concurrency || 1;
        activeTabs.clear(); 
        ghostTabs.clear(); // NEW
    }
}

function saveState() {
    browser.storage.local.set({
        queueState: {
            tabQueue: tabQueue,
            totalVillages: totalVillages,
            processedCount: processedCount,
            getterTabId: getterTabId,
            concurrency: concurrencyLimit
        }
    }).catch(() => {});
}

browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    switch (msg.type) {
        case "START_QUEUE":
            currentRunId++; 
            tabQueue = msg.urls || [];
            totalVillages = tabQueue.length;
            processedCount = 0;
            
            activeTabs.forEach(id => {
                if (typeof id === 'number') browser.tabs.remove(id).catch(() => {});
            });
            activeTabs.clear(); 
            ghostTabs.clear(); // NEW
            
            concurrencyLimit = msg.concurrency || 1;
            
            if (sender.tab && sender.tab.id) {
                getterTabId = sender.tab.id;
            }
            
            browser.storage.local.set({ targetFarmList: msg.listName }).catch(() => {});
            saveState();
            
            streamQueue(); 
            break;

        case "TASK_COMPLETED":
            if (sender.tab && sender.tab.id) {
                let tid = sender.tab.id;
                
                // NEW: Mark tab as a ghost and set a 30-second cleanup to prevent memory leaks
                ghostTabs.add(tid); 
                setTimeout(() => ghostTabs.delete(tid), 30000); 
                
                activeTabs.delete(tid); 
                browser.tabs.remove(tid).catch(() => {});
            }
            streamQueue();
            return true;

        case "STOP_QUEUE":
            currentRunId++; 
            tabQueue = [];
            totalVillages = 0;
            processedCount = 0;
            
            activeTabs.forEach(id => {
                if (typeof id === 'number') browser.tabs.remove(id).catch(() => {});
            });
            activeTabs.clear();
            ghostTabs.clear(); // NEW
            
            saveState();
            updateGetterUI();
            break;
    }
});

browser.tabs.onRemoved.addListener((tabId) => {
    // NEW: If the user or browser manually closes the tab before the promise resolves
    ghostTabs.add(tabId);
    setTimeout(() => ghostTabs.delete(tabId), 30000);
    
    if (activeTabs.has(tabId)) {
        activeTabs.delete(tabId);
        streamQueue();
    }
});

function streamQueue() {
    updateGetterUI();

    while (activeTabs.size < concurrencyLimit && tabQueue.length > 0) {
        spawnNextTab();
    }
}

function spawnNextTab() {
    if (tabQueue.length === 0) return;
    
    let url = tabQueue.shift();
    processedCount++;
    
    let placeholderId = "pending_" + Date.now() + "_" + Math.random();
    activeTabs.add(placeholderId);
    
    let capturedRunId = currentRunId; 
    
    saveState();
    
    browser.tabs.create({ 
        url: url, 
        active: true 
    }).then(tab => {
        if (currentRunId !== capturedRunId) {
            if (tab && tab.id) browser.tabs.remove(tab.id).catch(() => {});
            return;
        }

        activeTabs.delete(placeholderId);
        if (tab && tab.id) {
            // NEW: The ultimate race-condition interceptor
            if (ghostTabs.has(tab.id)) {
                ghostTabs.delete(tab.id); // Clean it up
                streamQueue(); // Keep the pipeline moving!
            } else {
                activeTabs.add(tab.id); 
            }
        } else {
            streamQueue(); 
        }
    }).catch(e => {
        console.error("Tab create failed:", e);
        if (currentRunId === capturedRunId) {
            activeTabs.delete(placeholderId);
            streamQueue(); 
        }
    });
}

function updateGetterUI() {
    if (getterTabId) {
        const isDone = (totalVillages > 0 && tabQueue.length === 0 && activeTabs.size === 0);
        
        browser.tabs.sendMessage(getterTabId, {
            type: "UPDATE_PROGRESS",
            processed: processedCount,
            total: totalVillages,
            done: isDone
        }).catch(() => {}); 
    }
}