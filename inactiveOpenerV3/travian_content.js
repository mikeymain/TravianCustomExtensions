// travian_content.js

// NEW: Global listener instantly wakes up and refreshes any halted tabs when the list name updates
browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.targetFarmList && changes.targetFarmList.newValue) {
        const params = new URLSearchParams(window.location.search);
        if (params.get('watchman') === 'auto') {
            updateStatus("New farm list name detected from another tab. Auto-refreshing...");
            const cleanUrl = new URL(window.location.href);
            cleanUrl.searchParams.delete('retry');
            window.location.replace(cleanUrl.toString());
        }
    }
});

function updateStatus(text) {
    console.log(`Watchman: ${text}`);
}

async function triggerRetryOrHalt(reason) {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('retry') !== '1') {
        updateStatus(`Encountered an issue (${reason}). Reloading page to retry...`);
        const newUrl = new URL(window.location.href);
        
        // Keep the retry flag
        newUrl.searchParams.set('retry', '1');
        
        // NEW: Explicitly strip out the zoom parameter so it loads a fresh map view
        newUrl.searchParams.delete('zoom'); 
        
        window.location.replace(newUrl.toString());
        return new Promise(() => {}); 
    } else {
        updateStatus(`Issue persists after retry (${reason}). HALTING AND LEAVING OPEN.`);
        document.body.style.border = "5px solid red"; 
        return new Promise(() => {}); 
    }
}

async function runAutomation() {
    try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('watchman') !== 'auto') return; 

        let data = await browser.storage.local.get(['targetFarmList', 'settingForceAdd']);
        let targetListName = data.targetFarmList;
        let forceAddMode = data.settingForceAdd || false;

        if (!targetListName) return;

        const x = params.get('x');
        const y = params.get('y');

        if (!x || !y) {
            return await triggerRetryOrHalt("Missing coordinates"); 
        }

        updateStatus(`Processing ${x}|${y} | Force Add: ${forceAddMode}`);

        await new Promise(resolve => {
            if (window.location.href.includes('zoom=')) return resolve();
            const interval = setInterval(() => {
                if (window.location.href.includes('zoom=')) {
                    clearInterval(interval);
                    resolve();
                }
            }, 10);
            setTimeout(() => { clearInterval(interval); resolve(); }, 1000); 
        });
        
        await new Promise(r => setTimeout(r, 25)); 

        let popup = document.querySelector('#tileDetails');
        if (!popup) popup = await waitForElement('#tileDetails', 1000);

        if (!popup) {
            return await triggerRetryOrHalt("Popup not found");
        }

        if (popup.innerText && popup.innerText.toLowerCase().includes('abandoned valley')) {
            updateStatus("Abandoned valley detected. Skipping deleted player...");
            finish(); 
            return;
        }

        await waitForElement('#tileDetails a', 800);

        if (!forceAddMode) {
            if (checkIfAdded(popup)) {
                updateStatus("Already in a list. Successfully skipping...");
                finish(); 
                return;
            }
        }

        let actionBtn = document.querySelector('#crud-raidlist-button');
        if (!actionBtn) {
            const popupLinks = Array.from(popup.querySelectorAll('a'));
            actionBtn = popupLinks.find(a => 
                a.innerText.toLowerCase().includes('add to farm list') || 
                a.getAttribute('onclick')?.includes('SLOT_DIALOG_TYPE_CREATE')
            );
        }
        
        if (!actionBtn) {
            return await triggerRetryOrHalt("No 'Add to farm list' action button found (might be an Oasis)");
        }

        while (true) {
            data = await browser.storage.local.get('targetFarmList');
            targetListName = data.targetFarmList;

            actionBtn.click();
            
            // NEW: Added a 300ms delay to let the UI/DOM catch up
            await new Promise(r => setTimeout(r, 700)); 
            
            const selectElement = await waitForElement('select[name="listId"]', 1000);
            let saveBtn = await waitForElement('button[type="submit"].save', 1000);
            
            if (!selectElement || !saveBtn) {
                return await triggerRetryOrHalt("Dialog elements not found");
            }

            const listFound = await ensureListSelected(targetListName, selectElement);
            
            if (listFound) {
                let result;
                let retryCount = 0;
                
                while (document.querySelector('button[type="submit"].save')) {
                    document.querySelector('button[type="submit"].save').click();
                    
                    result = await waitForSubmissionOptimistic();
                    
                    if (result === 'success' || result === 'full' || result === 'validation_failed') {
                        break;
                    }

                    retryCount++;
                    if (retryCount >= 40) { 
                        result = 'stuck';
                        break;
                    }
                    
                    updateStatus("Save button still present. Retrying save...");
                    await new Promise(r => setTimeout(r, 25));
                }
                
                if (result === 'full') {
                    const retry = await handleListFull(targetListName);
                    if (retry) {
                        await new Promise(r => setTimeout(r, 50));
                        continue; 
                    } else {
                        return await triggerRetryOrHalt("Farm list full, user cancelled rename");
                    }
                } else if (result === 'validation_failed') {
                    return await triggerRetryOrHalt("Validation failed: Please select list");
                } else if (result === 'success' || !document.querySelector('button[type="submit"].save')) {
                    finish(); 
                    return;
                } else {
                    return await triggerRetryOrHalt(`Submission failed with status: ${result}`);
                }
            } else {
                selectElement.style.border = "3px solid red"; 
                return await triggerRetryOrHalt("Target farm list not found in dropdown");
            }
        }
    } catch (err) {
        console.error("Fatal error in automation:", err);
        return await triggerRetryOrHalt(`Fatal error: ${err.message}`);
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

function ensureListSelected(targetName, select) {
    return new Promise((resolve) => {
        const normalizedTarget = targetName.toLowerCase().trim();

        const isMatch = (text) => {
            if (!text) return false;
            const parts = text.split('-');
            let listPart = parts.length > 1 ? parts.slice(1).join('-') : text;
            listPart = listPart.replace(/\(\d+\/\d+\)$/, '').trim();
            return listPart.toLowerCase() === normalizedTarget;
        };

        const executeSelection = (opt) => {
            select.id = select.id || 'travian-target-select-' + Math.floor(Math.random() * 10000);
            try {
                const script = document.createElement('script');
                script.textContent = `
                    (function() {
                        const sel = document.getElementById('${select.id}');
                        if (sel) {
                            const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
                            nativeSetter.call(sel, '${opt.value}');
                            sel.dispatchEvent(new Event('input', { bubbles: true }));
                            sel.dispatchEvent(new Event('change', { bubbles: true }));
                        }
                    })();
                `;
                document.documentElement.appendChild(script);
                script.remove();
            } catch (e) {
                console.error("Selection injection error:", e);
            }
        };

        const checkAndSelect = () => {
            if (select.options.length === 0) return false;

            const selectedOption = select.options[select.selectedIndex];
            if (selectedOption && isMatch(selectedOption.innerText)) {
                return true; 
            }

            for (let i = 0; i < select.options.length; i++) {
                const opt = select.options[i];
                if (isMatch(opt.innerText)) {
                    executeSelection(opt);
                    return true;
                }
            }
            return false;
        };

        if (checkAndSelect()) {
            setTimeout(() => resolve(true), 25);
            return;
        }

        const observer = new MutationObserver(() => {
            if (checkAndSelect()) {
                observer.disconnect();
                setTimeout(() => resolve(true), 25);
            }
        });
        observer.observe(select, { childList: true });
        
        setTimeout(() => {
            observer.disconnect();
            resolve(false);
        }, 600); 
    });
}

function waitForSubmissionOptimistic() {
    return new Promise((resolve) => {
        let checkCount = 0;
        
        const checkErrors = () => {
            const errorElements = document.querySelectorAll('.error, .flashMessage.error, div.error, .toast-error, .toast, div[class*="error"], .validation');
            for (let el of errorElements) {
                if (el.innerText && window.getComputedStyle(el).display !== 'none') {
                    const txt = el.innerText.toLowerCase();
                    if (txt.includes('full') || txt.includes('limit') || txt.includes('reach') || txt.includes('maximum') || txt.includes('100')) {
                        return 'full';
                    }
                    if (txt.includes('please select the list')) {
                        return 'validation_failed';
                    }
                }
            }
            return null;
        };

        const interval = setInterval(() => {
            checkCount++;
            
            const err = checkErrors();
            if (err) {
                clearInterval(interval);
                return resolve(err);
            }
            
            if (!document.querySelector('button[type="submit"].save')) {
                clearInterval(interval);
                setTimeout(() => {
                    const lateErr = checkErrors();
                    if (lateErr) return resolve(lateErr);
                    return resolve('success');
                }, 50);
                return;
            }
            
            if (checkCount >= 100) { 
                clearInterval(interval);
                return resolve('timeout'); 
            }
        }, 10);
    });
}

// FIX: Replaces alert()/prompt() with a custom in-page modal, since Firefox
// silently blocks those calls from content scripts.
function showCustomModal(oldName) {
    return new Promise((resolve) => {
        // Remove any existing modal first
        const existing = document.getElementById('watchman-modal-overlay');
        if (existing) existing.remove();

        const overlay = document.createElement('div');
        overlay.id = 'watchman-modal-overlay';
        Object.assign(overlay.style, {
            position: 'fixed', top: '0', left: '0', width: '100%', height: '100%',
            backgroundColor: 'rgba(0,0,0,0.65)', zIndex: '2147483647',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontFamily: 'Arial, sans-serif'
        });

        const box = document.createElement('div');
        Object.assign(box.style, {
            backgroundColor: '#fff', borderRadius: '10px', padding: '28px 32px',
            maxWidth: '420px', width: '90%', boxShadow: '0 8px 30px rgba(0,0,0,0.4)',
            display: 'flex', flexDirection: 'column', gap: '16px'
        });

        const title = document.createElement('div');
        title.innerText = '⚠️ Farm List Is Full!';
        Object.assign(title.style, { fontSize: '18px', fontWeight: 'bold', color: '#c0392b' });

        const instructions = document.createElement('div');
        instructions.innerHTML = `
            <ol style="margin:0; padding-left:20px; line-height:1.7; color:#333; font-size:14px;">
                <li>Go to Travian and <strong>create a new farm list</strong>.</li>
                <li>Come back to this tab.</li>
                <li>Type the <strong>exact new list name</strong> below and click Confirm.</li>
            </ol>
        `;

        const input = document.createElement('input');
        input.type = 'text';
        input.value = oldName;
        Object.assign(input.style, {
            padding: '9px 12px', fontSize: '14px', border: '2px solid #2e86de',
            borderRadius: '6px', outline: 'none', width: '100%', boxSizing: 'border-box'
        });

        const btnRow = document.createElement('div');
        btnRow.style.display = 'flex';
        btnRow.style.gap = '10px';

        const confirmBtn = document.createElement('button');
        confirmBtn.innerText = 'Confirm';
        Object.assign(confirmBtn.style, {
            flex: '1', padding: '10px', backgroundColor: '#2e86de', color: '#fff',
            border: 'none', borderRadius: '6px', fontWeight: 'bold', fontSize: '14px', cursor: 'pointer'
        });

        const cancelBtn = document.createElement('button');
        cancelBtn.innerText = 'Cancel';
        Object.assign(cancelBtn.style, {
            flex: '1', padding: '10px', backgroundColor: '#aaa', color: '#fff',
            border: 'none', borderRadius: '6px', fontWeight: 'bold', fontSize: '14px', cursor: 'pointer'
        });

        const cleanup = () => overlay.remove();

        confirmBtn.onclick = () => {
            const val = input.value.trim();
            cleanup();
            resolve(val || null);
        };

        cancelBtn.onclick = () => {
            cleanup();
            resolve(null);
        };

        // Also allow Enter key to confirm
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') confirmBtn.click();
            if (e.key === 'Escape') cancelBtn.click();
        });

        btnRow.appendChild(confirmBtn);
        btnRow.appendChild(cancelBtn);
        box.appendChild(title);
        box.appendChild(instructions);
        box.appendChild(input);
        box.appendChild(btnRow);
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        // Focus the input after render
        setTimeout(() => input.focus(), 50);
    });
}

// FIX: Multi-tab synchronization lock to prevent duplicate prompts and red borders
async function handleListFull(oldName) {
    let currentData = await browser.storage.local.get(['targetFarmList', 'fullListLock']);
    
    let now = Date.now();
    // If another tab locked the process within the last 2 minutes, freeze this tab and wait
    if (currentData.fullListLock && (now - currentData.fullListLock < 120000)) {
        updateStatus("Another tab is prompting for the new list name. Standing by...");
        return new Promise(() => {}); // Freezes until the global onChanged listener wakes it up
    }

    // Set the lock so other tabs wait for you
    await browser.storage.local.set({ fullListLock: now });

    // Use custom modal instead of alert()/prompt() — those are blocked in Firefox content scripts
    const newName = await showCustomModal(oldName);

    // Release the lock
    await browser.storage.local.remove('fullListLock');
    
    if (newName && newName.trim() !== "") {
        // This save action instantly triggers the global listener in ALL open tabs, causing them all to refresh
        await browser.storage.local.set({ targetFarmList: newName.trim() });
        return new Promise(() => {}); 
    }
    return false; 
}

function finish() {
    browser.runtime.sendMessage({ type: "TASK_COMPLETED" }).catch(() => {});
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