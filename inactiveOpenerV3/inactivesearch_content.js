// inactivesearch_content.js

let statusDiv = null;

// --- UI GENERATION ---
function addControls() {
    if (document.getElementById('is-automator-panel')) return;

    const div = document.createElement('div');
    div.id = 'is-automator-panel';
    
    Object.assign(div.style, {
        position: 'fixed',
        top: '20px',
        right: '20px',
        zIndex: '9999',
        padding: '15px',
        backgroundColor: '#fff',
        border: '2px solid #2e86de',
        borderRadius: '8px',
        boxShadow: '0 4px 10px rgba(0,0,0,0.3)',
        fontFamily: 'Arial, sans-serif',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        minWidth: '250px'
    });

    const title = document.createElement('div');
    title.innerText = "InactiveSearch Automator";
    title.style.fontWeight = "bold";
    title.style.textAlign = "center";
    div.appendChild(title);

    const input = document.createElement('input');
    input.placeholder = "Exact Farm List Name";
    input.type = "text";
    input.style.padding = "8px";
    input.style.border = "1px solid #ccc";
    input.style.borderRadius = "4px";

    // --- Settings ---
    const settingsDiv = document.createElement('div');
    settingsDiv.style.display = 'flex';
    settingsDiv.style.flexDirection = 'column';
    settingsDiv.style.gap = '8px';
    settingsDiv.style.fontSize = '12px';

    const createCheckbox = (label, defaultChecked = true) => {
        const lbl = document.createElement('label');
        lbl.style.display = 'flex';
        lbl.style.alignItems = 'center';
        lbl.style.gap = '5px';
        const chk = document.createElement('input');
        chk.type = "checkbox";
        chk.checked = defaultChecked;
        lbl.appendChild(chk);
        lbl.appendChild(document.createTextNode(label));
        return { label: lbl, checkbox: chk };
    };

    const uiClose = createCheckbox("Auto-close tabs");
    const uiBg = createCheckbox("Open in background");
    const uiForceAdd = createCheckbox("Force Add (Keep in existing lists)", false);

    const divConc = document.createElement('div');
    divConc.style.display = 'flex';
    divConc.style.alignItems = 'center';
    divConc.style.gap = '10px';
    const lblConc = document.createElement('label');
    lblConc.innerText = "Tabs at once:";
    const inpConc = document.createElement('input');
    inpConc.type = "number";
    inpConc.min = "1";
    inpConc.max = "15";
    inpConc.value = "3";
    inpConc.style.width = "50px";
    divConc.appendChild(lblConc);
    divConc.appendChild(inpConc);

    settingsDiv.appendChild(uiClose.label);
    settingsDiv.appendChild(uiBg.label);
    settingsDiv.appendChild(uiForceAdd.label);
    settingsDiv.appendChild(divConc);

    // --- Restore Settings ---
    browser.storage.local.get(['targetFarmList', 'settingAutoClose', 'settingBackground', 'settingForceAdd', 'settingConcurrency']).then(res => {
        if(res.targetFarmList) input.value = res.targetFarmList;
        if(res.settingAutoClose !== undefined) uiClose.checkbox.checked = res.settingAutoClose;
        if(res.settingBackground !== undefined) uiBg.checkbox.checked = res.settingBackground;
        if(res.settingForceAdd !== undefined) uiForceAdd.checkbox.checked = res.settingForceAdd;
        if(res.settingConcurrency !== undefined) inpConc.value = res.settingConcurrency;
    });

    const btnContainer = document.createElement('div');
    btnContainer.style.display = 'flex';
    btnContainer.style.gap = '5px';

    const startBtn = document.createElement('button');
    startBtn.innerText = "Start All Pages";
    Object.assign(startBtn.style, {
        flex: '1', padding: '10px', backgroundColor: '#2e86de', color: 'white',
        border: 'none', borderRadius: '4px', fontWeight: 'bold', cursor: 'pointer'
    });
    
    startBtn.onclick = async () => {
        const listName = input.value.trim();
        if (!listName) { alert("Enter a Farm List Name."); return; }
        
        await browser.storage.local.remove('collectionState');

        const settings = {
            autoClose: uiClose.checkbox.checked,
            openInBackground: uiBg.checkbox.checked,
            forceAddMode: uiForceAdd.checkbox.checked,
            concurrency: parseInt(inpConc.value) || 3
        };

        browser.storage.local.set({
            targetFarmList: listName,
            settingAutoClose: settings.autoClose,
            settingBackground: settings.openInBackground,
            settingForceAdd: settings.forceAddMode,
            settingConcurrency: settings.concurrency
        });

        beginCollection(listName, settings);
    };

    const stopBtn = document.createElement('button');
    stopBtn.innerText = "Stop";
    Object.assign(stopBtn.style, {
        flex: '1', padding: '10px', backgroundColor: '#dc2626', color: 'white',
        border: 'none', borderRadius: '4px', fontWeight: 'bold', cursor: 'pointer'
    });
    stopBtn.onclick = async () => {
        await browser.storage.local.remove('collectionState');
        browser.runtime.sendMessage({ type: "STOP_QUEUE" });
        if (statusDiv) {
            statusDiv.innerText = "Stopped.";
            statusDiv.style.color = "#dc2626";
        }
    };

    btnContainer.appendChild(startBtn);
    btnContainer.appendChild(stopBtn);

    statusDiv = document.createElement('div');
    statusDiv.id = 'is-automator-status';
    statusDiv.style.marginTop = '10px';
    statusDiv.style.fontWeight = 'bold';
    statusDiv.style.textAlign = 'center';
    statusDiv.style.color = '#555';
    statusDiv.innerText = "Ready.";

    div.appendChild(input);
    div.appendChild(settingsDiv);
    div.appendChild(btnContainer);
    div.appendChild(statusDiv);
    document.body.appendChild(div);
}

// --- LOGIC ---

async function beginCollection(listName, settings) {
    if (statusDiv) statusDiv.innerText = "Initializing...";
    
    const initialState = {
        isCollecting: true,
        collectedUrls: [],
        listName: listName,
        settings: settings,
        pageNum: 1
    };
    
    await browser.storage.local.set({ collectionState: initialState });
    processCurrentPage();
}

async function processCurrentPage() {
    const data = await browser.storage.local.get('collectionState');
    if (!data.collectionState || !data.collectionState.isCollecting) return;

    const state = data.collectionState;
    const serverDomain = getServerDomain();

    if (!serverDomain) {
        alert("Could not detect server domain in URL.");
        await browser.storage.local.remove('collectionState');
        return;
    }

    if (statusDiv) statusDiv.innerText = `Scanning Page ${state.pageNum}...`;

    let villages = [];
    let attempts = 0;
    while (villages.length === 0 && attempts < 10) {
        const checkData = await browser.storage.local.get('collectionState');
        if (!checkData.collectionState || !checkData.collectionState.isCollecting) return;

        villages = scrapeVillagesGlobal(serverDomain);
        if (villages.length === 0) {
            await new Promise(r => setTimeout(r, 500)); 
            attempts++;
        }
    }

    const existingSet = new Set(state.collectedUrls);
    let newCount = 0;
    villages.forEach(v => {
        if (!existingSet.has(v)) {
            existingSet.add(v);
            newCount++;
        }
    });
    
    state.collectedUrls = Array.from(existingSet);
    
    if (statusDiv) {
        statusDiv.innerText = `Page ${state.pageNum}: Found ${newCount} new. Total: ${state.collectedUrls.length}`;
        statusDiv.style.color = "#2e86de";
    }

    const nextBtn = findNextButton();
    
    if (nextBtn) {
        state.pageNum++;
        await browser.storage.local.set({ collectionState: state });
        
        if (statusDiv) statusDiv.innerText += " -> Going Next...";
        nextBtn.click();
    } else {
        finishCollection(state);
    }
}

async function finishCollection(state) {
    if (statusDiv) statusDiv.innerText = `Finished collecting. Processing ${state.collectedUrls.length} villages...`;

    await browser.storage.local.remove('collectionState');

    if (state.collectedUrls.length === 0) {
        if (statusDiv) statusDiv.innerText = "No villages found after scanning.";
        alert("No villages found. Please ensure the page has loaded and coordinates like (123|456) are visible.");
        return;
    }

    browser.runtime.sendMessage({ 
        type: "START_QUEUE", 
        urls: state.collectedUrls,
        listName: state.listName,
        autoClose: state.settings.autoClose,
        openInBackground: state.settings.openInBackground,
        concurrency: state.settings.concurrency
    });
}

// FIX: Updated Regex to explicitly reject the forward slash "/" to prevent grabbing pagination
function scrapeVillagesGlobal(serverDomain) {
    const urls = [];
    const regex = /(?:^|\s|\(|>)(-?\d{1,4})\s*\|\s*(-?\d{1,4})(?:$|\s|\)|<)/g;
    const bodyText = document.body.innerText;
    let match;

    while ((match = regex.exec(bodyText)) !== null) {
        const x = match[1];
        const y = match[2];
        const url = `https://${serverDomain}/karte.php?x=${x}&y=${y}&watchman=auto`;
        urls.push(url);
    }

    if (urls.length === 0) {
        const links = document.querySelectorAll('a');
        links.forEach(a => {
            const txt = a.innerText;
            const subMatch = txt.match(/(-?\d+)\s*\|\s*(-?\d+)/);
            if (subMatch) {
                urls.push(`https://${serverDomain}/karte.php?x=${subMatch[1]}&y=${subMatch[2]}&watchman=auto`);
            }
        });
    }

    return urls;
}

function findNextButton() {
    const icon = document.querySelector('i.fa-chevron-right');
    if (icon) {
        const link = icon.closest('a') || icon.closest('button');
        if (isValidLink(link)) return link;
    }

    const allLinks = document.querySelectorAll('a, button');
    for (let link of allLinks) {
        const txt = link.innerText.trim();
        if (txt === '>' || txt.toLowerCase() === 'next' || txt === '»') {
            if (isValidLink(link)) return link;
        }
    }
    
    const pageItem = document.querySelector('.pagination .page-item.active');
    if (pageItem && pageItem.nextElementSibling) {
        const nextLink = pageItem.nextElementSibling.querySelector('a');
        if (isValidLink(nextLink)) return nextLink;
    }

    return null;
}

function isValidLink(link) {
    if (!link) return false;
    if (link.classList.contains('disabled')) return false;
    if (link.hasAttribute('disabled')) return false;
    const parentLi = link.closest('li');
    if (parentLi && parentLi.classList.contains('disabled')) return false;
    return true;
}

function getServerDomain() {
    const path = window.location.pathname;
    const parts = path.split('/');
    for (let part of parts) {
        if (part.includes('travian')) return part;
    }
    
    const link = document.querySelector('a[href*="travian.com/karte.php"], a[href*="travian.*/karte.php"]');
    if (link) {
        try {
            const url = new URL(link.href);
            return url.hostname;
        } catch(e) {}
    }
    
    return null;
}

addControls();

browser.storage.local.get('collectionState').then(res => {
    if (res.collectionState && res.collectionState.isCollecting) {
        processCurrentPage();
    }
});

browser.runtime.onMessage.addListener((msg) => {
    if (msg.type === "UPDATE_PROGRESS" && statusDiv) {
        statusDiv.innerText = `Processing: ${msg.processed} / ${msg.total}`;
        if (msg.done) {
            statusDiv.innerText = "Done! All villages processed.";
            statusDiv.style.color = "#71d000";
        }
    }
});