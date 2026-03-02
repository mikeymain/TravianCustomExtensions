/**
 * TRAVIAN WATCHMAN PRO - BACKGROUND SCRIPT
 * Version: 5.7 (Smart Delete Logic)
 */

let alarms = [];
let soundMode = 'all'; 
let ignoredAttacks = new Set(); 

// ==========================================
// CONTEXT MENU
// ==========================================
browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.create({
        id: "add-watchman-alarm",
        title: "Add to Watchman Alarm List",
        contexts: ["all"]
    });
});

browser.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === "add-watchman-alarm") {
        browser.tabs.sendMessage(tab.id, { 
            type: "OPEN_CONTEXT_ADD", 
            selectionText: info.selectionText || "" 
        }).catch(err => console.log("Tab not ready", err));
    }
});

// ==========================================
// AUDIO SYSTEM
// ==========================================
let audioNormal = null;
let audioAttack = null;
let isPlaying = false;
let pauseActive = false; 

const generateId = () => Date.now().toString(36) + Math.random().toString(36).substr(2, 5);

function initAudio() {
    if (!audioNormal) {
        audioNormal = new Audio(browser.runtime.getURL("alarm.mp3"));
        audioNormal.loop = false; 
        audioNormal.onended = () => { isPlaying = false; pauseActive = true; setTimeout(() => { pauseActive = false; }, 3000); };
    }
    if (!audioAttack) {
        audioAttack = new Audio(browser.runtime.getURL("attack.mp3"));
        audioAttack.loop = false;
        audioAttack.onended = () => { isPlaying = false; pauseActive = true; setTimeout(() => { pauseActive = false; }, 1000); };
    }
}

// Load State
browser.storage.local.get(['watchmanAlarms', 'watchmanSoundMode']).then(res => {
    const savedAlarms = (res.watchmanAlarms || []).map(a => ({ ...a, id: a.id || generateId(), isPinned: a.isPinned || false }));
    
    // Merge
    const combined = [...savedAlarms, ...alarms];
    const uniqueMap = new Map();
    combined.forEach(item => {
        const key = item.id || item.name;
        if (!uniqueMap.has(key)) {
            uniqueMap.set(key, item);
        }
    });
    
    alarms = Array.from(uniqueMap.values());
    if (res.watchmanSoundMode) soundMode = res.watchmanSoundMode;
});

function saveState() {
    browser.storage.local.set({ watchmanAlarms: alarms, watchmanSoundMode: soundMode });
}

function startAlarmSound(type) {
    if (isPlaying || pauseActive) return; 

    initAudio();
    
    if (type === 'attack') {
        if (audioNormal && !audioNormal.paused) { audioNormal.pause(); audioNormal.currentTime = 0; }
        audioAttack.play().catch(e => console.warn(e));
    } else {
        audioNormal.play().catch(e => console.warn(e));
    }
    isPlaying = true;
}

function stopAlarmSound() {
    if (audioNormal) { audioNormal.pause(); audioNormal.currentTime = 0; }
    if (audioAttack) { audioAttack.pause(); audioAttack.currentTime = 0; }
    isPlaying = false;
    pauseActive = false; 
}

// Timer Loop
setInterval(() => {
    const now = Date.now();
    let shouldSave = false;
    let triggerSound = false;
    let soundType = 'normal'; 
    
    const specialRegex = /[⭐⚔️⚠️🌾🎉🪵🧱🔩📦🎓]/;

    alarms.forEach(a => {
        if ((now >= a.scheduledTime && !a.notified && !a.silenced) || (a.notified && !a.silenced)) {
            shouldSave = true;
            a.notified = true; 
            
            let thisAlarmIsAttack = (a.customType === 'attack');
            let thisAlarmIsStandardBuilding = !specialRegex.test(a.name) && !thisAlarmIsAttack;

            let isAudible = false;

            if (soundMode === 'all') {
                isAudible = true;
            } else if (soundMode === 'attacks') {
                if (thisAlarmIsAttack) isAudible = true;
            } else if (soundMode === 'no_buildings') {
                if (thisAlarmIsAttack || !thisAlarmIsStandardBuilding) isAudible = true;
            }

            if (isAudible) {
                triggerSound = true;
                if (thisAlarmIsAttack) soundType = 'attack'; 
            }
        }
    });

    if (shouldSave) saveState();

    if (triggerSound) {
        if (isPlaying && audioAttack && !audioAttack.paused && soundType === 'normal') {
            // Do nothing
        } else {
            startAlarmSound(soundType);
        }
    } else {
        stopAlarmSound();
    }
}, 1000);

// Message Listener
browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    switch (msg.type) {
        case "REFRESH_ALARMS":
            msg.buildings.forEach(newB => {
                const delay = parseInt(newB.delay);
                if (isNaN(delay) || delay <= 0) return; 

                const now = Date.now();
                const newScheduledTime = now + delay;
                
                if (newB.customType === 'attack') {
                    // FIX: Check if name is in ignored list.
                    // This list will now ONLY contain Sirens (🚨), not Trackers (⚠️).
                    if (ignoredAttacks.has(newB.name)) return;

                    const existingAttack = alarms.find(a => a.name === newB.name);
                    if (existingAttack) { existingAttack.scheduledTime = newScheduledTime; return; }
                }

                if (newB.customType === 'training') {
                    const existing = alarms.find(a => a.name === newB.name);
                    if (existing) {
                        existing.scheduledTime = newScheduledTime;
                        existing.notified = false;
                        existing.silenced = false;
                        return;
                    }
                }

                if (newB.customType === 'resource') {
                    const existing = alarms.find(a => a.name === newB.name);
                    if (existing) {
                        if (existing.silenced && existing.scheduledTime <= Date.now()) return;
                        existing.scheduledTime = newScheduledTime;
                        existing.notified = false;
                        existing.silenced = false;
                        return;
                    }
                }

                const isDuplicate = alarms.some(a => a.name === newB.name && Math.abs(a.scheduledTime - newScheduledTime) < 5000);
                if (!isDuplicate) {
                    alarms.push({
                        id: generateId(),
                        name: newB.name,
                        scheduledTime: newScheduledTime,
                        notified: false, silenced: false,
                        recurring: newB.recurring || 0,
                        customType: newB.customType || null,
                        isPinned: false 
                    });
                }
            });
            saveState();
            break;

        case "GET_ACTIVE_ALARMS":
            return Promise.resolve({ alarms, soundMode });

        case "STOP_SOUND_ONLY":
            stopAlarmSound();
            break;

        case "DELETE_ALARM":
            const target = alarms.find(a => a.id === msg.id || a.name === msg.name);
            
            // --- CRITICAL CHANGE HERE ---
            if (target && target.customType === 'attack' && !msg.autoClear) {
                // ONLY ignore if it is a SIREN (🚨).
                // If it is a TRACKER (⚠️), we do NOT add it to ignoredAttacks.
                // This allows the content script to regenerate it on the next scan.
                if (target.name.includes('🚨')) {
                    ignoredAttacks.add(target.name);
                }
            }
            // ----------------------------

            if (msg.id) alarms = alarms.filter(a => a.id !== msg.id);
            else if (msg.name) alarms = alarms.filter(a => a.name !== msg.name);
            
            saveState();
            break;
            
        case "ATTACK_CLEARED":
            if (msg.name) ignoredAttacks.delete(msg.name);
            break;

        case "EDIT_ALARM":
            const alarmToEdit = alarms.find(a => a.id === msg.id);
            if (alarmToEdit) {
                if (msg.newName) alarmToEdit.name = msg.newName;
                if (msg.newDelay) {
                    alarmToEdit.scheduledTime = Date.now() + msg.newDelay;
                    alarmToEdit.notified = false; 
                    alarmToEdit.silenced = false;
                }
                saveState();
            }
            break;

        case "TOGGLE_PIN":
            const pinTarget = alarms.find(a => a.id === msg.id);
            if (pinTarget) {
                pinTarget.isPinned = !pinTarget.isPinned;
                saveState();
            }
            break;

        case "CLEAR_STALE_TRAINING":
            const activeSet = new Set(msg.activeNames || []);
            alarms = alarms.filter(a => {
                if (a.customType !== 'training') return true;
                if (!a.name.includes(msg.serverTag)) return true;
                // Match both new (🎓) and old (no emoji) name formats
                if (activeSet.has(a.name)) return true;
                const legacyName = a.name.replace('🎓 ', '');
                if (activeSet.has('🎓 ' + a.name) || activeSet.has(legacyName)) return true;
                return false;
            });
            saveState();
            break;

        case "CLEAR_STALE_RESOURCES":
            const activeResSet = new Set(msg.activeNames || []);
            alarms = alarms.filter(a => {
                if (a.customType !== 'resource') return true;
                if (!a.name.includes(msg.serverTag)) return true;
                if (a.silenced) return true;
                if (activeResSet.has(a.name)) return true;
                return false;
            });
            saveState();
            break;

        case "SILENCE_ALARM":
            const silenceTarget = alarms.find(a => a.id === msg.id);
            if (silenceTarget) {
                silenceTarget.silenced = true;
                saveState();
            }
            break;

        case "SET_SOUND_MODE":
            soundMode = msg.mode;
            stopAlarmSound();
            saveState();
            return Promise.resolve({ soundMode });
    }
});