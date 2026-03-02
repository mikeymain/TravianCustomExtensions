/**
 * TRAVIAN WATCHMAN PRO - UI & WIDGET
 */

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
        else if (mode === 'no_buildings') { btn.innerText = "🏗️"; btn.style.opacity = "1"; }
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

// ==========================================
// TOOLTIP
// ==========================================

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

// ==========================================
// ALARM NODE CREATION
// ==========================================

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
    else if (a.name.includes('🎓')) extraClass = "training-blue";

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
            if (!silencedAlarms.has(uniqueId) && !a.silenced) {
                if (isDone) api.runtime.sendMessage({ type: "STOP_SOUND_ONLY" });
                silencedAlarms.add(uniqueId);
                api.runtime.sendMessage({ type: "SILENCE_ALARM", id: a.id });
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

// ==========================================
// TICK (TIMER UPDATE LOOP)
// ==========================================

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
        const isSilenced = silencedAlarms.has(uniqueId) || a.silenced;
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

// ==========================================
// SHORTCUTS
// ==========================================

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

// ==========================================
// WIDGET HTML & CREATION
// ==========================================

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
        const timeVal = prompt("Enter Duration (e.g. 15, 1:30, 0:45:00, 10pm, 10:30pm):");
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
