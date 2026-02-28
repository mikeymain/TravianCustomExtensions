/**
 * Travian NPC Resource Helper - UI Manager
 * Tribe is auto-detected; only unit selection is shown.
 */
/* global NPC */

NPC.UIManager = {
    containerEl: null,
    customAmounts: {},
    _lastPlanKeys: null,
    _lastPlanState: null,
    _detectedFaction: null,

    createUI() {
        if (document.querySelector('#npc-helper-ui')) return;

        this._lastPlanKeys = null;
        this._lastPlanState = null;

        const npcTable = document.querySelector('#npc');
        if (!npcTable) return;

        // Auto-detect tribe
        this._detectedFaction = NPC.TribeDetector.detect();
        const factionData = this._detectedFaction ? NPC.TROOP_DATA[this._detectedFaction] : null;
        const tribeName = factionData ? factionData.name : 'Unknown';

        // Build unit list items if tribe detected
        let unitListHTML = '';
        if (factionData) {
            factionData.troops.forEach((troop, idx) => {
                unitListHTML += `<div class="npc-h-unit-item" data-idx="${idx}">
                    ${NPC.Utils.unitIcon(troop.unit)}
                    <span>${troop.name}</span>
                </div>`;
            });
        }

        this.containerEl = document.createElement('div');
        this.containerEl.id = 'npc-helper-ui';
        this.containerEl.innerHTML = `
            <div class="npc-h-panel">
                <div class="npc-h-tabs">
                    <button type="button" class="npc-h-tab active" data-tab="pull">Hero Pull</button>
                    <button type="button" class="npc-h-tab" data-tab="troops">Troop Calc</button>
                </div>

                <!-- Pull Tab -->
                <div class="npc-h-tab-content" id="npc-h-tab-pull">
                    <div class="npc-h-summary" id="npc-helper-summary"></div>
                    <div class="npc-h-actions">
                        <button type="button" id="npc-helper-pull-btn" class="npc-h-btn npc-h-btn-primary">Pull Resources</button>
                        <button type="button" id="npc-helper-refresh-btn" class="npc-h-btn npc-h-btn-icon" title="Refresh">\u21bb</button>
                    </div>
                    <div class="npc-h-progress" id="npc-helper-progress" style="display:none;"></div>
                </div>

                <!-- Troop Calculator Tab -->
                <div class="npc-h-tab-content" id="npc-h-tab-troops" style="display:none;">
                    <div class="npc-h-troop-calc">
                        ${factionData ? `
                            <div class="npc-h-tribe-badge">${tribeName}</div>
                            <div class="npc-h-field">
                                <div class="npc-h-unit-section-header">
                                    <label class="npc-h-label">Choose a unit</label>
                                    <span class="npc-h-unit-hint">click to select</span>
                                </div>
                                <div class="npc-h-unit-list" id="npc-h-unit-list">${unitListHTML}</div>
                            </div>
                        ` : `
                            <div class="npc-h-info-block warn">
                                Could not detect your tribe. Visit your profile or rally point first.
                            </div>
                        `}

                        <div id="npc-h-troop-cost" style="display:none;"></div>
                        <div id="npc-h-can-build" style="display:none;"></div>

                        <div class="npc-h-field" id="npc-h-build-wrap" style="display:none;">
                            <label class="npc-h-label">Build amount</label>
                            <div class="npc-h-build-row">
                                <input type="number" id="npc-h-build-count" class="npc-h-input" min="0" value="0" />
                                <button type="button" id="npc-h-build-max" class="npc-h-btn npc-h-btn-small" title="Set to max buildable">Max</button>
                            </div>
                        </div>

                        <div id="npc-h-resource-preview" style="display:none;"></div>

                        <div id="npc-h-apply-wrap" style="display:none;">
                            <button type="button" id="npc-h-apply-btn" class="npc-h-btn npc-h-btn-primary npc-h-btn-full">
                                Apply to NPC
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;

        npcTable.parentNode.insertBefore(this.containerEl, npcTable.nextSibling);

        // Tab switching
        this.containerEl.querySelectorAll('.npc-h-tab').forEach(tab => {
            tab.addEventListener('click', () => this._switchTab(tab.dataset.tab));
        });

        document.querySelector('#npc-helper-pull-btn').addEventListener('click', () => this.executePull());
        document.querySelector('#npc-helper-refresh-btn').addEventListener('click', () => this.refresh());

        // Troop calc events (only if tribe detected)
        if (factionData) {
            this.containerEl.querySelectorAll('.npc-h-unit-item').forEach(item => {
                item.addEventListener('click', () => this._selectTroop(item.dataset.idx));
            });
            document.querySelector('#npc-h-build-count').addEventListener('input', () => this._updatePreview());
            document.querySelector('#npc-h-build-max').addEventListener('click', () => this._setMaxTroops());
            document.querySelector('#npc-h-apply-btn').addEventListener('click', () => this._applyToNPC());
        }

        this.refresh();
    },

    _switchTab(tabName) {
        this.containerEl.querySelectorAll('.npc-h-tab').forEach(t =>
            t.classList.toggle('active', t.dataset.tab === tabName)
        );
        document.querySelector('#npc-h-tab-pull').style.display = tabName === 'pull' ? '' : 'none';
        document.querySelector('#npc-h-tab-troops').style.display = tabName === 'troops' ? '' : 'none';
        if (tabName === 'troops') this._refreshTroopInfo();
    },

    _selectTroop(troopIdx) {
        // Update active state on unit list
        this.containerEl.querySelectorAll('.npc-h-unit-item').forEach(el =>
            el.classList.toggle('active', el.dataset.idx === String(troopIdx))
        );

        if (troopIdx === '' || troopIdx === null) {
            NPC.TroopCalculator.selectedTroop = null;
            document.querySelector('#npc-h-troop-cost').style.display = 'none';
            document.querySelector('#npc-h-can-build').style.display = 'none';
            document.querySelector('#npc-h-build-wrap').style.display = 'none';
            document.querySelector('#npc-h-resource-preview').style.display = 'none';
            document.querySelector('#npc-h-apply-wrap').style.display = 'none';
            return;
        }

        const troop = NPC.TROOP_DATA[this._detectedFaction].troops[parseInt(troopIdx)];
        NPC.TroopCalculator.selectedTroop = troop;

        const costEl = document.querySelector('#npc-h-troop-cost');
        costEl.style.display = '';
        costEl.innerHTML = `
            <div class="npc-h-cost-header">${NPC.Utils.unitIcon(troop.unit)} ${troop.name} — cost per unit</div>
            <div class="npc-h-cost-grid">
                ${troop.cost.map((c, i) => `
                    <div class="npc-h-cost-item">
                        <span class="npc-h-cost-icon">${NPC.RESOURCE_ICONS[i]}</span>
                        <span class="npc-h-cost-val">${NPC.Utils.formatNumber(c)}</span>
                    </div>
                `).join('')}
            </div>
        `;

        this._refreshTroopInfo();

        document.querySelector('#npc-h-build-wrap').style.display = '';
        document.querySelector('#npc-h-build-count').value = 0;
        document.querySelector('#npc-h-resource-preview').style.display = 'none';
        document.querySelector('#npc-h-apply-wrap').style.display = 'none';
    },

    _refreshTroopInfo() {
        const troop = NPC.TroopCalculator.selectedTroop;
        if (!troop) return;

        const canBuildEl = document.querySelector('#npc-h-can-build');
        canBuildEl.style.display = '';

        const npcData = NPC.ResourceParser.parseNPCDialog();
        const desired = NPC.TroopCalculator.getNPCDesiredResources();
        const hasDesired = desired.some(d => d > 0);
        const totalPool = npcData.total;

        const totalCostPerUnit = troop.cost.reduce((a, b) => a + b, 0);
        const maxTheoretical = totalCostPerUnit > 0 ? Math.floor(totalPool / totalCostPerUnit) : 0;

        let html = `<div class="npc-h-buildinfo">`;
        html += `<div class="npc-h-buildinfo-row">
                    <span>Total NPC pool</span>
                    <span class="npc-h-buildinfo-val">${NPC.Utils.formatNumber(totalPool)}</span>
                  </div>`;
        html += `<div class="npc-h-buildinfo-row">
                    <span>Max buildable (optimal split)</span>
                    <span class="npc-h-buildinfo-val npc-h-highlight">${NPC.Utils.formatNumber(maxTheoretical)}</span>
                  </div>`;
        if (hasDesired) {
            const canBuildDesired = NPC.TroopCalculator.maxBuildable(troop, desired);
            html += `<div class="npc-h-buildinfo-row">
                        <span>Buildable (current desired)</span>
                        <span class="npc-h-buildinfo-val">${NPC.Utils.formatNumber(canBuildDesired)}</span>
                      </div>`;
        }
        html += `</div>`;
        canBuildEl.innerHTML = html;
    },

    _setMaxTroops() {
        const troop = NPC.TroopCalculator.selectedTroop;
        if (!troop) return;

        const npcData = NPC.ResourceParser.parseNPCDialog();
        const totalPool = npcData.total;
        const totalCostPerUnit = troop.cost.reduce((a, b) => a + b, 0);
        const max = totalCostPerUnit > 0 ? Math.floor(totalPool / totalCostPerUnit) : 0;

        document.querySelector('#npc-h-build-count').value = max;
        this._updatePreview();
    },

    _updatePreview() {
        const troop = NPC.TroopCalculator.selectedTroop;
        if (!troop) return;

        const count = parseInt(document.querySelector('#npc-h-build-count').value) || 0;
        const previewEl = document.querySelector('#npc-h-resource-preview');
        const applyEl = document.querySelector('#npc-h-apply-wrap');

        if (count <= 0) {
            previewEl.style.display = 'none';
            applyEl.style.display = 'none';
            return;
        }

        const npcData = NPC.ResourceParser.parseNPCDialog();
        const totalPool = npcData.total;
        const cost = NPC.TroopCalculator.resourcesForTroops(troop, count);
        const totalCost = cost.reduce((a, b) => a + b, 0);
        const canAfford = totalCost <= totalPool;

        previewEl.style.display = '';
        applyEl.style.display = '';

        let html = `
            <div class="npc-h-preview-header">
                <span>${NPC.Utils.formatNumber(count)}\u00d7 ${NPC.Utils.unitIcon(troop.unit)} ${troop.name}</span>
                <span class="npc-h-preview-total ${canAfford ? 'npc-h-ok' : 'npc-h-warn'}">
                    ${NPC.Utils.formatNumber(totalCost)} / ${NPC.Utils.formatNumber(totalPool)}
                </span>
            </div>
            <div class="npc-h-preview-grid">
        `;

        for (let i = 0; i < 4; i++) {
            html += `
                <div class="npc-h-preview-row">
                    <span class="npc-h-preview-icon">${NPC.RESOURCE_ICONS[i]}</span>
                    <span class="npc-h-preview-name">${NPC.RESOURCE_NAMES[i]}</span>
                    <span class="npc-h-preview-need">${NPC.Utils.formatNumber(cost[i])}</span>
                </div>
            `;
        }
        html += `</div>`;

        if (!canAfford) {
            html += `<div class="npc-h-preview-warn">\u26a0 Not enough total resources for ${NPC.Utils.formatNumber(count)} troops</div>`;
        }

        previewEl.innerHTML = html;

        const applyBtn = document.querySelector('#npc-h-apply-btn');
        applyBtn.innerHTML = `Apply ${NPC.Utils.formatNumber(count)}\u00d7 ${NPC.Utils.unitIcon(troop.unit)} ${troop.name} to NPC`;
        applyBtn.disabled = count <= 0;
    },

    _applyToNPC() {
        const troop = NPC.TroopCalculator.selectedTroop;
        if (!troop) return;

        const count = parseInt(document.querySelector('#npc-h-build-count').value) || 0;
        if (count <= 0) return;

        const cost = NPC.TroopCalculator.resourcesForTroops(troop, count);

        for (let i = 0; i < 4; i++) {
            const input = document.querySelector(`input[name="desired${i}"]`);
            if (input) NPC.Utils.setInputValue(input, cost[i]);
        }

        this._switchTab('pull');
        setTimeout(() => this.refresh(), 300);

        NPC.log.success(`Applied ${count}\u00d7 ${troop.name} distribution to NPC`);
    },

    // ---- Pull tab logic ----

    async refresh() {
        const summary = document.querySelector('#npc-helper-summary');
        const btn = document.querySelector('#npc-helper-pull-btn');

        NPC.PullDialogObserver.updateNeededAmounts();

        const isFirstLoad = this._lastPlanState === null;
        if (isFirstLoad) {
            summary.innerHTML = '<span style="color:#8a7d65;">Loading hero inventory...</span>';
            btn.disabled = true;
        }

        const plan = await NPC.ResourceParser.calculatePullPlan();

        if (plan.length === 0) {
            const npcData = NPC.ResourceParser.parseNPCDialog();
            const neededResources = [];
            for (let i = 0; i < 4; i++) {
                if (npcData.needed[i] > 0) {
                    neededResources.push({ name: NPC.RESOURCE_NAMES[i], icon: NPC.RESOURCE_ICONS[i], amount: npcData.needed[i], diff: npcData.diffs[i] });
                }
            }

            const inventory = NPC.ResourceParser.parseHeroInventory();
            const hasAnyInventory = Object.values(inventory).some(inv => inv.amount > 0);

            if (neededResources.length > 0 && !hasAnyInventory && !NPC.ResourceParser._cachedInventory) {
                this._lastPlanState = 'auto-pull';
                this._lastPlanKeys = null;

                let html = `<div style="margin-bottom:6px;color:#3d6b1c;font-weight:700;">Resources needed:</div>`;
                neededResources.forEach(res => {
                    html += `<div class="npc-h-resource partial">
                        <span class="npc-h-resource-icon">${res.icon}</span>
                        <span class="npc-h-resource-name">${res.name}</span>
                        <span class="npc-h-resource-amounts"><b>${res.diff}</b></span>
                    </div>`;
                });
                html += `<div class="npc-h-info-block">
                    <strong>Auto-fill ready!</strong><br>
                    Click below to open Hero Inventory. Amounts will be pre-filled automatically.
                </div>`;
                summary.innerHTML = html;

                btn.style.display = '';
                btn.disabled = false;
                btn.textContent = 'Pull Resources';
                btn.onclick = () => this.startAutoPull();
                return;
            }

            this._lastPlanState = 'no-action';
            this._lastPlanKeys = null;
            if (neededResources.length === 0) {
                summary.innerHTML = `<div class="npc-h-no-action">\u2713 No resources needed from hero inventory</div>`;
            } else {
                summary.innerHTML = `<div class="npc-h-no-action">Hero inventory has no matching resources.</div>`;
            }
            btn.style.display = 'none';
            return;
        }

        const newPlanKeys = plan.map(item => item.index).join(',');
        const canUpdateInPlace = this._lastPlanState === 'plan' && this._lastPlanKeys === newPlanKeys;

        if (canUpdateInPlace) {
            plan.forEach(item => {
                const row = summary.querySelector(`.npc-h-resource[data-resource-index="${item.index}"]`);
                if (!row) return;
                row.classList.toggle('fulfilled', item.canFulfill);
                row.classList.toggle('partial', !item.canFulfill);
                const input = row.querySelector('.npc-h-custom-input');
                if (!input) return;
                input.max = item.available;
                input.dataset.autoAmount = item.pullAmount;
                const customVal = this.customAmounts[item.index];
                const isOverridden = (customVal !== undefined && customVal !== null && String(customVal) !== '');
                if (!isOverridden && document.activeElement !== input) {
                    input.value = item.pullAmount;
                    input.classList.remove('overridden');
                    const resetBtn = row.querySelector('.npc-h-reset-btn');
                    if (resetBtn) resetBtn.remove();
                }
            });
        } else {
            this._renderPlanHTML(summary, plan);
        }

        this._lastPlanState = 'plan';
        this._lastPlanKeys = newPlanKeys;

        btn.style.display = '';
        btn.disabled = false;
        btn.textContent = 'Pull Resources';
        btn.onclick = () => this.executePull();
    },

    _renderPlanHTML(summary, plan) {
        let html = '';
        plan.forEach(item => {
            const status = item.canFulfill ? 'fulfilled' : 'partial';
            const customVal = this.customAmounts[item.index];
            const isOverridden = (customVal !== undefined && customVal !== null && String(customVal) !== '');
            const displayAmount = isOverridden ? customVal : item.pullAmount;

            html += `
                <div class="npc-h-resource ${status}" data-resource-index="${item.index}">
                    <span class="npc-h-resource-icon">${item.icon}</span>
                    <span class="npc-h-resource-name">${item.name}</span>
                    <span class="npc-h-resource-amounts">
                        <span class="npc-h-input-label">pull:</span>
                        <input type="number" min="0" max="${item.available}" value="${displayAmount}"
                            class="npc-h-custom-input${isOverridden ? ' overridden' : ''}"
                            data-resource-index="${item.index}"
                            data-auto-amount="${item.pullAmount}"
                            title="Edit to override (auto: ${NPC.Utils.formatNumber(item.pullAmount)})" />
                        ${isOverridden ? `<button class="npc-h-reset-btn" data-resource-index="${item.index}" title="Reset">\u2715</button>` : ''}
                    </span>
                </div>
            `;
        });
        summary.innerHTML = html;

        summary.querySelectorAll('.npc-h-custom-input').forEach(input => {
            input.addEventListener('input', () => {
                const idx = parseInt(input.dataset.resourceIndex);
                const autoAmt = parseInt(input.dataset.autoAmount);
                const val = input.value.trim();
                const parsed = parseInt(val, 10);

                if (val === '' || isNaN(parsed) || parsed === autoAmt) {
                    delete this.customAmounts[idx];
                    input.classList.remove('overridden');
                    const resetBtn = input.parentElement.querySelector('.npc-h-reset-btn');
                    if (resetBtn) resetBtn.remove();
                } else {
                    this.customAmounts[idx] = parsed;
                    input.classList.add('overridden');
                    if (!input.parentElement.querySelector('.npc-h-reset-btn')) {
                        const btn = document.createElement('button');
                        btn.className = 'npc-h-reset-btn';
                        btn.dataset.resourceIndex = idx;
                        btn.title = 'Reset';
                        btn.textContent = '\u2715';
                        btn.addEventListener('click', () => this._resetCustomAmount(idx));
                        input.parentElement.appendChild(btn);
                    }
                }
                this._syncCustomAmountsToStorage(plan);
            });
        });

        summary.querySelectorAll('.npc-h-reset-btn').forEach(btn => {
            const idx = parseInt(btn.dataset.resourceIndex);
            btn.addEventListener('click', () => this._resetCustomAmount(idx));
        });
    },

    startAutoPull() {
        const npcData = NPC.ResourceParser.parseNPCDialog();
        const autoPullData = {
            timestamp: Date.now(),
            needed: npcData.needed,
            returnUrl: window.location.href,
            status: 'pending'
        };
        try { localStorage.setItem('npcHelper_autoPull', JSON.stringify(autoPullData)); }
        catch (e) { NPC.log.error('Could not save auto-pull request:', e.message); return; }

        const btn = document.querySelector('#npc-helper-pull-btn');
        if (btn) { btn.disabled = true; btn.textContent = 'Opening Hero Inventory...'; }

        window.open(`${window.location.origin}/hero/inventory`, '_blank');

        const summary = document.querySelector('#npc-helper-summary');
        if (summary) {
            summary.innerHTML = `<div style="padding:12px;text-align:center;color:#3a5b8c;">
                <div style="font-size:20px;margin-bottom:6px;">\u23f3</div>
                <strong>Auto-pull in progress...</strong><br>
                <span style="font-size:10px;color:#8a7d65;">Pulling resources in the new tab.</span>
            </div>`;
        }
        this._listenForAutoPullComplete();
    },

    _listenForAutoPullComplete() {
        const checkInterval = setInterval(() => {
            try {
                const stored = localStorage.getItem('npcHelper_autoPull');
                if (!stored) { clearInterval(checkInterval); return; }
                const data = JSON.parse(stored);
                if (data.status === 'complete') {
                    clearInterval(checkInterval);
                    localStorage.removeItem('npcHelper_autoPull');
                    this._showAutoPullResults(data.results);
                    setTimeout(() => location.reload(), 250);
                } else if (data.status === 'error') {
                    clearInterval(checkInterval);
                    localStorage.removeItem('npcHelper_autoPull');
                    const summary = document.querySelector('#npc-helper-summary');
                    if (summary) summary.innerHTML = `<div class="npc-h-info-block warn">\u274c Auto-pull failed: ${data.error}</div>`;
                    const btn = document.querySelector('#npc-helper-pull-btn');
                    if (btn) { btn.disabled = false; btn.textContent = 'Retry Pull'; }
                }
                if (Date.now() - data.timestamp > 2 * 60 * 1000) {
                    clearInterval(checkInterval);
                    localStorage.removeItem('npcHelper_autoPull');
                }
            } catch (e) {}
        }, 500);
    },

    _showAutoPullResults(results) {
        const summary = document.querySelector('#npc-helper-summary');
        const btn = document.querySelector('#npc-helper-pull-btn');
        if (!results || results.length === 0) {
            if (summary) summary.innerHTML = `<div class="npc-h-no-action" style="color:#3d6b1c;">\u2713 Auto-pull complete!</div>`;
            return;
        }
        let html = `<div style="font-weight:700;color:#3d6b1c;margin-bottom:6px;">\u2713 Auto-pull complete!</div>`;
        results.forEach(r => {
            const icon = r.success ? '\u2713' : '\u2717';
            const color = r.success ? '#3d6b1c' : '#a03030';
            html += `<div style="display:flex;align-items:center;padding:3px 0;color:${color};">
                <span style="margin-right:6px;">${icon}</span>
                <span style="margin-right:6px;">${r.icon}</span>
                <span style="flex:1;">${r.name}</span>
                <span>${r.amount.toLocaleString()}</span>
            </div>`;
        });
        if (summary) summary.innerHTML = html;
        if (btn) btn.style.display = 'none';
    },

    _resetCustomAmount(resourceIndex) {
        delete this.customAmounts[resourceIndex];
        this.refresh();
    },

    _syncCustomAmountsToStorage(plan) {
        const amounts = {};
        plan.forEach(item => {
            const custom = this.customAmounts[item.index];
            amounts[item.index] = (custom !== undefined && custom !== null) ? custom : item.pullAmount;
        });
        for (let i = 0; i < 4; i++) { if (!(i in amounts)) amounts[i] = 0; }
        NPC.PullDialogObserver.saveNeededAmounts(amounts);
    },

    async executePull() {
        const btn = document.querySelector('#npc-helper-pull-btn');
        const progress = document.querySelector('#npc-helper-progress');

        btn.disabled = true;
        btn.textContent = 'Pulling...';
        progress.style.display = 'block';
        progress.className = 'npc-h-progress';

        const plan = await NPC.ResourceParser.calculatePullPlan();

        plan.forEach(item => {
            const custom = this.customAmounts[item.index];
            if (custom !== undefined && custom !== null && !isNaN(Number(custom)) && Number(custom) > 0) {
                item.pullAmount = Math.min(Number(custom), item.available);
            }
        });

        const overriddenAmounts = {};
        plan.forEach(item => { overriddenAmounts[item.index] = item.pullAmount; });
        NPC.PullDialogObserver.saveNeededAmounts(Object.assign({ 0: 0, 1: 0, 2: 0, 3: 0 }, overriddenAmounts));

        try {
            await NPC.PullExecutor.executePlan(plan, (update) => {
                if (update.phase === 'pulling') {
                    progress.innerHTML = `Pulling ${update.item.icon} ${update.item.name}... (${update.current}/${update.total})`;
                } else if (update.phase === 'complete') {
                    const successful = update.results.filter(r => r.success).length;
                    const failed = update.results.filter(r => !r.success).length;
                    progress.className = 'npc-h-progress ' + (failed ? 'error' : 'success');
                    progress.innerHTML = failed === 0
                        ? `\u2713 Successfully pulled ${successful} resource(s)!`
                        : `\u26a0 Pulled ${successful}, failed ${failed}`;
                }
            });
        } catch (err) {
            progress.className = 'npc-h-progress error';
            progress.innerHTML = `\u274c Error: ${err.message}`;
        } finally {
            btn.disabled = false;
            btn.textContent = 'Pull Resources';
            setTimeout(() => this.refresh(), 1000);
        }
    }
};
