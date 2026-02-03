// getter_content.js

let statusDiv = null;

function addControls() {
    if (document.getElementById('gt-automator-panel')) return;

    const div = document.createElement('div');
    div.id = 'gt-automator-panel';
    
    Object.assign(div.style, {
        position: 'fixed',
        top: '20px',
        right: '20px',
        zIndex: '9999',
        padding: '15px',
        backgroundColor: '#fff',
        border: '2px solid #71d000',
        borderRadius: '8px',
        boxShadow: '0 4px 10px rgba(0,0,0,0.3)',
        fontFamily: 'Arial, sans-serif',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        minWidth: '250px'
    });

    const input = document.createElement('input');
    input.placeholder = "Exact Farm List Name";
    input.type = "text";
    input.style.padding = "8px";
    input.style.border = "1px solid #ccc";
    input.style.borderRadius = "4px";
    
    const settingsDiv = document.createElement('div');
    settingsDiv.style.display = 'flex';
    settingsDiv.style.flexDirection = 'column';
    settingsDiv.style.gap = '8px';
    settingsDiv.style.fontSize = '12px';

    const lblClose = document.createElement('label');
    lblClose.style.display = 'flex';
    lblClose.style.alignItems = 'center';
    lblClose.style.gap = '5px';
    const chkClose = document.createElement('input');
    chkClose.type = "checkbox";
    chkClose.checked = true; 
    lblClose.appendChild(chkClose);
    lblClose.appendChild(document.createTextNode("Auto-close tabs"));

    const lblBg = document.createElement('label');
    lblBg.style.display = 'flex';
    lblBg.style.alignItems = 'center';
    lblBg.style.gap = '5px';
    const chkBg = document.createElement('input');
    chkBg.type = "checkbox";
    chkBg.checked = true; 
    lblBg.appendChild(chkBg);
    lblBg.appendChild(document.createTextNode("Open in background"));

    // NEW: Concurrency Input
    const divConc = document.createElement('div');
    divConc.style.display = 'flex';
    divConc.style.alignItems = 'center';
    divConc.style.gap = '10px';
    
    const lblConc = document.createElement('label');
    lblConc.innerText = "Concurrent Tabs:";
    
    const inpConc = document.createElement('input');
    inpConc.type = "number";
    inpConc.min = "1";
    inpConc.max = "10";
    inpConc.value = "3";
    inpConc.style.width = "50px";
    inpConc.style.padding = "4px";
    inpConc.style.border = "1px solid #ccc";
    inpConc.style.borderRadius = "4px";

    divConc.appendChild(lblConc);
    divConc.appendChild(inpConc);

    settingsDiv.appendChild(lblClose);
    settingsDiv.appendChild(lblBg);
    settingsDiv.appendChild(divConc);

    browser.storage.local.get(['targetFarmList', 'settingAutoClose', 'settingBackground', 'settingConcurrency']).then(res => {
        if(res.targetFarmList) input.value = res.targetFarmList;
        if(res.settingAutoClose !== undefined) chkClose.checked = res.settingAutoClose;
        if(res.settingBackground !== undefined) chkBg.checked = res.settingBackground;
        if(res.settingConcurrency !== undefined) inpConc.value = res.settingConcurrency;
    });

    const btnContainer = document.createElement('div');
    btnContainer.style.display = 'flex';
    btnContainer.style.gap = '5px';

    const startBtn = document.createElement('button');
    startBtn.innerText = "Start Fast";
    Object.assign(startBtn.style, {
        flex: '1', padding: '10px', backgroundColor: '#71d000', color: 'white',
        border: 'none', borderRadius: '4px', fontWeight: 'bold', cursor: 'pointer'
    });
    
    startBtn.onclick = () => {
        const concVal = parseInt(inpConc.value) || 1;
        browser.storage.local.set({
            settingAutoClose: chkClose.checked,
            settingBackground: chkBg.checked,
            settingConcurrency: concVal
        });
        extractAndStart(input.value, chkClose.checked, chkBg.checked, concVal);
    };

    const stopBtn = document.createElement('button');
    stopBtn.innerText = "Stop";
    Object.assign(stopBtn.style, {
        flex: '1', padding: '10px', backgroundColor: '#dc2626', color: 'white',
        border: 'none', borderRadius: '4px', fontWeight: 'bold', cursor: 'pointer'
    });
    stopBtn.onclick = () => {
        browser.runtime.sendMessage({ type: "STOP_QUEUE" });
        if (statusDiv) statusDiv.innerText = "Stopped.";
    };

    btnContainer.appendChild(startBtn);
    btnContainer.appendChild(stopBtn);

    statusDiv = document.createElement('div');
    statusDiv.id = 'gt-automator-status';
    statusDiv.style.marginTop = '10px';
    statusDiv.style.fontWeight = 'bold';
    statusDiv.style.color = '#555';
    statusDiv.style.textAlign = 'center';
    statusDiv.innerText = "Ready.";

    div.appendChild(input);
    div.appendChild(settingsDiv);
    div.appendChild(btnContainer);
    div.appendChild(statusDiv);
    document.body.appendChild(div);
}

browser.runtime.onMessage.addListener((msg) => {
    if (msg.type === "UPDATE_PROGRESS" && statusDiv) {
        statusDiv.innerText = `Progress: ${msg.processed} / ${msg.total}`;
        if (msg.processed >= msg.total) {
            statusDiv.innerText = "Done! All villages processed.";
            statusDiv.style.color = "#71d000";
        } else {
            statusDiv.style.color = "#555";
        }
    }
});

function getServerDomain() {
    const path = window.location.pathname;
    const parts = path.split('/');
    if (parts.length < 2) return null;
    let serverPart = parts[1];
    const serverSegments = serverPart.split('.');
    if (!isNaN(serverSegments[serverSegments.length - 1])) serverSegments.pop(); 
    return serverSegments.join('.');
}

function extractAndStart(listName, autoClose, openInBackground, concurrency) {
    if (!listName || listName.trim() === "") {
        alert("Please enter the exact name of the Farm List.");
        return;
    }

    const serverDomain = getServerDomain();
    if (!serverDomain) { alert("Could not detect server."); return; }

    const anchors = document.querySelectorAll('td.tscity a');
    const urlsToOpen = new Set();

    anchors.forEach(a => {
        const mouseOver = a.getAttribute('onmouseover');
        if (mouseOver && mouseOver.includes('showOpenTipCity')) {
            const match = mouseOver.match(/showOpenTipCity\(\s*(-?\d+)\s*,\s*(-?\d+)/);
            if (match && match.length === 3) {
                const x = match[1];
                const y = match[2];
                urlsToOpen.add(`https://${serverDomain}/karte.php?x=${x}&y=${y}&watchman=auto`);
            }
        }
    });

    const finalLinks = Array.from(urlsToOpen);

    if (finalLinks.length === 0) { alert("No villages found."); return; }

    if (confirm(`Found ${finalLinks.length} villages. \n\nTarget: "${listName}"\nConcurrency: ${concurrency} tabs\n\nStart processing?`)) {
        if (statusDiv) statusDiv.innerText = "Starting...";
        browser.runtime.sendMessage({ 
            type: "START_QUEUE", 
            urls: finalLinks,
            listName: listName.trim(),
            autoClose: autoClose,
            openInBackground: openInBackground,
            concurrency: concurrency
        });
    }
}

addControls();