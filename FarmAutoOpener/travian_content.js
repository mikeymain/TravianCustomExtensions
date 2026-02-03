// travian_content.js

// --- HELPER: Console Logging Only ---
function updateStatus(text) {
    console.log(`Watchman: ${text}`);
}

async function runAutomation() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('watchman') !== 'auto') return;

    let data = await browser.storage.local.get('targetFarmList');
    let targetListName = data.targetFarmList;

    if (!targetListName) return;

    const x = params.get('x');
    const y = params.get('y');

    if (!x || !y) return; 

    updateStatus(`Processing ${x}|${y}`);

    let popup = document.querySelector('#tileDetails');
    if (!popup) {
        popup = await waitForElement('#tileDetails', 8000);
    }

    if (!popup) return;

    await waitForElement('#tileDetails a', 2000);

    if (checkIfAdded(popup)) {
        finish(); 
        return;
    }

    // RETRY LOOP for List Full scenario
    while (true) {
        // Refresh name
        data = await browser.storage.local.get('targetFarmList');
        targetListName = data.targetFarmList;

        const addBtn = document.getElementById('crud-raidlist-button');
        if (!addBtn) {
            finish();
            return;
        }

        addBtn.click();
        
        const saveSelector = 'button[type="submit"].save, button.textButtonV2.buttonFramed.save';
        const saveBtn = await waitForElement(saveSelector, 5000);
        
        if (!saveBtn) return;

        const listFound = await ensureListSelected(targetListName);
        
        if (listFound) {
            saveBtn.click();
            
            const result = await waitForSubmissionOptimistic();
            
            if (result === 'success') {
                finish(); 
                return;
            } else if (result === 'full') {
                // Prompt user
                const retry = await handleListFull(targetListName);
                if (retry) {
                    continue; // Loop back and click Add again
                } else {
                    return; // Stop
                }
            } else {
                return;
            }

        } else {
            const select = getListDropdown();
            if (select) select.style.border = "3px solid red"; 
            return;
        }
    }
}

// --- HELPERS ---

function checkIfAdded(popup) {
    const links = popup.querySelectorAll('a');
    for (let a of links) {
        const text = a.innerText.toLowerCase();
        if (text.includes('edit farm list') || text.includes('edit raid list')) return true;
        if (a.href.includes('action=showSlot')) return true;
    }
    return false;
}

function getListDropdown() {
    let s = document.querySelector('.listSelector select');
    if (!s) s = document.querySelector('select.listSelector');
    if (!s) s = document.querySelector('select[name="listId"]');
    if (!s) s = document.querySelector('select');
    return s;
}

function ensureListSelected(targetName) {
    return new Promise((resolve) => {
        const targetWords = targetName.toLowerCase().trim().split(/\s+/);
        const select = getListDropdown();

        if (!select) return resolve(false);

        const trySelect = () => {
            if (select.options.length > 0) {
                const selectedOption = select.options[select.selectedIndex];
                if (selectedOption) {
                    const currentText = selectedOption.innerText.toLowerCase();
                    if (targetWords.every(word => currentText.includes(word))) return true;
                }
                for (let i = 0; i < select.options.length; i++) {
                    const opt = select.options[i];
                    const optText = opt.innerText.toLowerCase();
                    if (targetWords.every(word => optText.includes(word))) {
                        select.value = opt.value;
                        select.dispatchEvent(new Event('change', { bubbles: true }));
                        return true;
                    }
                }
            }
            return false;
        };

        if (trySelect()) return resolve(true);

        const observer = new MutationObserver(() => {
            if (trySelect()) {
                observer.disconnect();
                resolve(true);
            }
        });
        observer.observe(select, { childList: true });
        setTimeout(() => {
            observer.disconnect();
            resolve(false);
        }, 1500); 
    });
}

function waitForSubmissionOptimistic() {
    return new Promise((resolve) => {
        let checkCount = 0;
        const interval = setInterval(() => {
            checkCount++;
            const errorMsg = document.querySelector('.error, .flashMessage.error');
            if (errorMsg && (errorMsg.innerText.includes('full') || errorMsg.innerText.includes('limit'))) {
                clearInterval(interval);
                resolve('full');
            }
            if (!document.querySelector('button[type="submit"].save')) {
                clearInterval(interval);
                resolve('success');
            }
            if (checkCount >= 10) {
                clearInterval(interval);
                resolve('success');
            }
        }, 50);
    });
}

async function handleListFull(oldName) {
    alert(`FARM LIST IS FULL!\n\n1. Go create a new farm list.\n2. Note the name.\n3. Click OK.\n4. Enter NEW name.`);
    let newName = prompt("Enter the NEW Farm List Name:", oldName);
    
    if (newName && newName.trim() !== "") {
        await browser.storage.local.set({ targetFarmList: newName.trim() });
        
        // Close the dialog properly without reloading
        const closeBtn = document.querySelector('.dialogCancelButton, button.cancel, .dialog .closeWindow');
        if (closeBtn) {
            closeBtn.click();
            // Wait for dialog to vanish
            await waitForDialogToClose();
            return true; 
        } else {
            // Panic fallback
            location.reload(); 
            return false; 
        }
    }
    return false; 
}

function waitForDialogToClose() {
    return new Promise(resolve => {
        const dialog = document.querySelector('.dialog, .dialogContainer');
        if (!dialog) return resolve();
        
        const observer = new MutationObserver(() => {
            if (!document.querySelector('.dialog, .dialogContainer')) {
                observer.disconnect();
                resolve();
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });
        // Max wait 1s
        setTimeout(resolve, 1000);
    });
}

function finish() {
    browser.runtime.sendMessage({ type: "TASK_COMPLETED" });
}

function waitForElement(selector, timeout = 3000) {
    return new Promise((resolve) => {
        if (document.querySelector(selector)) return resolve(document.querySelector(selector));
        const observer = new MutationObserver(() => {
            if (document.querySelector(selector)) {
                observer.disconnect();
                resolve(document.querySelector(selector));
            }
        });
        observer.observe(document.documentElement || document, { childList: true, subtree: true });
        setTimeout(() => { observer.disconnect(); resolve(null); }, timeout);
    });
}

runAutomation();