/**
 * Travian NPC Resource Helper - Observers
 * MutationObservers for NPC dialog, pull dialog prefill, and hero page.
 */
/* global NPC */

// ---- Pull Dialog Prefill Observer ----
NPC.PullDialogObserver = {
    observer: null,
    STORAGE_KEY: 'npcHelper_neededAmounts',

    start() {
        this.observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (node.nodeType === Node.ELEMENT_NODE) this._checkForPullDialog(node);
                }
            }
        });
        this.observer.observe(document.body, { childList: true, subtree: true });
        const existingDialog = document.querySelector('.resourceTransferDialog');
        if (existingDialog) this._prefillDialog(existingDialog);
    },

    saveNeededAmounts(amounts) {
        try { localStorage.setItem(this.STORAGE_KEY, JSON.stringify({ timestamp: Date.now(), amounts })); } catch (e) {}
    },

    loadNeededAmounts() {
        try {
            const stored = localStorage.getItem(this.STORAGE_KEY);
            if (!stored) return null;
            const data = JSON.parse(stored);
            if (Date.now() - data.timestamp > 30 * 60 * 1000) { localStorage.removeItem(this.STORAGE_KEY); return null; }
            return data.amounts;
        } catch (e) { return null; }
    },

    updateNeededAmounts() {
        const npcData = NPC.ResourceParser.parseNPCDialog();
        this.saveNeededAmounts(npcData.needed);
    },

    stop() { this.observer?.disconnect(); },

    _checkForPullDialog(node) {
        const dialog = node.querySelector?.('.resourceTransferDialog') ||
                      (node.classList?.contains('resourceTransferDialog') ? node : null) ||
                      node.closest?.('.resourceTransferDialog');
        if (!dialog) return;
        setTimeout(() => this._prefillDialog(dialog), 150);
    },

    async _prefillDialog(dialog) {
        const neededAmounts = this.loadNeededAmounts();
        if (!neededAmounts) return;
        const filledResources = [];
        const resourceRows = dialog.querySelectorAll('.resourceRow');

        for (let i = 0; i < 4; i++) {
            const neededAmount = neededAmounts[i] || 0;
            if (neededAmount <= 0) continue;

            const row = resourceRows[i];
            if (!row) continue;

            const amountInput = row.querySelector(`input[name="${NPC.RESOURCE_INPUT_NAMES[i]}"]`);
            if (!amountInput || amountInput._npcHelperUserModified) continue;

            const fillAmount = await NPC.PullExecutor.setTransferViaRow(row, neededAmount);
            if (fillAmount <= 0) continue;

            amountInput.style.transition = 'background-color 0.3s';
            amountInput.style.backgroundColor = '#c8e6c9';
            setTimeout(() => { amountInput.style.backgroundColor = ''; }, 500);

            if (!amountInput._npcHelperListening) {
                amountInput._npcHelperListening = true;
                amountInput.addEventListener('input', (e) => {
                    if (e.isTrusted) amountInput._npcHelperUserModified = true;
                });
            }

            filledResources.push({ name: NPC.RESOURCE_NAMES[i], filled: fillAmount, needed: neededAmount });
        }

        if (filledResources.length > 0) {
            this._addPrefillIndicator(dialog, filledResources);
        }
    },

    _addPrefillIndicator(dialog, filledResources) {
        const existing = dialog.querySelector('.npc-helper-prefill-indicator');
        if (existing) existing.remove();
        const indicator = document.createElement('div');
        indicator.className = 'npc-helper-prefill-indicator';
        indicator.style.cssText = 'background:#f0f8e8;border:1px solid #b8d88a;border-radius:4px;padding:6px 8px;margin:6px 0;font-size:11px;color:#3d6b1c;';
        const lines = filledResources.map(r => `${r.name}: ${r.filled.toLocaleString()} / ${r.needed.toLocaleString()}`).join(', ');
        indicator.innerHTML = `\u2728 <strong>Auto-filled!</strong> ${lines}`;
        const actionButton = dialog.querySelector('.actionButton');
        if (actionButton) actionButton.parentNode.insertBefore(indicator, actionButton);
    }
};

// ---- Hero Page Observer ----
NPC.HeroPageObserver = {
    init() {
        if (this._isHeroPage()) {
            NPC.log.info('On hero inventory page');
            NPC.PullDialogObserver.start();
            const autoPullData = this._getAutoPullRequest();
            if (autoPullData && autoPullData.status === 'pending') {
                this._executeAutoPull(autoPullData);
            } else {
                this._showAutoFillIndicator();
            }
            this._cacheInventory();
        }
    },

    getCachedInventory() {
        try {
            const cached = sessionStorage.getItem('npcHelper_heroInventory');
            if (!cached) return null;
            const data = JSON.parse(cached);
            if (Date.now() - data.timestamp > 5 * 60 * 1000) return null;
            const inventory = {};
            for (let i = 0; i < 4; i++) {
                inventory[i] = { amount: data.inventory[i]?.amount || 0, element: null, dataId: data.inventory[i]?.dataId || null, placeId: data.inventory[i]?.placeId || null };
            }
            return inventory;
        } catch (e) { return null; }
    },

    _isHeroPage() {
        return window.location.href.includes('/hero') ||
               document.querySelector('#heroV2') !== null ||
               document.querySelector('.heroV2Inventory') !== null;
    },

    _getAutoPullRequest() {
        try { const stored = localStorage.getItem('npcHelper_autoPull'); return stored ? JSON.parse(stored) : null; }
        catch (e) { return null; }
    },

    _updateAutoPullStatus(status, results = null, error = null) {
        try {
            const stored = localStorage.getItem('npcHelper_autoPull');
            if (!stored) return;
            const data = JSON.parse(stored);
            data.status = status;
            if (results) data.results = results;
            if (error) data.error = error;
            localStorage.setItem('npcHelper_autoPull', JSON.stringify(data));
        } catch (e) {}
    },

    async _executeAutoPull(autoPullData) {
        this._showAutoPullProgress('Starting...');
        const results = [];
        const needed = autoPullData.needed;
        await NPC.Utils.delay(500);

        try {
            const toPull = [];
            for (let i = 0; i < 4; i++) {
                if (needed[i] > 0) toPull.push({ index: i, name: NPC.RESOURCE_NAMES[i], icon: NPC.RESOURCE_ICONS[i], amount: needed[i] });
            }
            if (toPull.length === 0) {
                this._updateAutoPullStatus('complete', []);
                this._showAutoPullProgress('No resources needed!', true);
                return;
            }

            this._showAutoPullProgress(`Pulling ${toPull.map(r => `${r.icon} ${r.name}`).join(', ')}...`);
            const success = await this._pullAllResources(toPull);
            toPull.forEach(r => results.push({ ...r, success }));

            const successCount = results.filter(r => r.success).length;
            this._updateAutoPullStatus('complete', results);
            this._showAutoPullProgress(`\u2713 Complete! Pulled ${successCount}/${results.length} resources.`, true);
            setTimeout(() => { this._showAutoPullProgress('\u2713 Done! Tab Closing.', true); window.close(); }, 250);
        } catch (error) {
            this._updateAutoPullStatus('error', results, error.message);
            this._showAutoPullProgress(`\u274c Error: ${error.message}`, true, true);
        }
    },

    async _pullAllResources(toPull) {
        let heroItem = null;
        for (const resource of toPull) {
            const itemClass = `item${145 + resource.index}`;
            heroItem = document.querySelector(`.heroItem .item.${itemClass}`)?.closest('.heroItem');
            if (heroItem) break;
        }
        if (!heroItem) return false;
        heroItem.click();

        const dialog = await NPC.Utils.waitForElement('.resourceTransferDialog', document, 5000);
        if (!dialog) return false;
        await NPC.Utils.delay(300);

        const resourceRows = dialog.querySelectorAll('.resourceRow');
        for (const resource of toPull) {
            const row = resourceRows[resource.index];
            if (!row) continue;
            await NPC.PullExecutor.setTransferViaRow(row, resource.amount);
            await NPC.Utils.delay(200);
        }

        await NPC.Utils.delay(450);
        const transferBtn = dialog.querySelector('.actionButton button.green:last-child');
        if (!transferBtn) {
            const cancelBtn = dialog.querySelector('.dialogCancelButton');
            if (cancelBtn) cancelBtn.click();
            return false;
        }
        transferBtn.click();
        await NPC.Utils.delay(500);
        if (document.querySelector('.resourceTransferDialog')) await NPC.Utils.delay(1000);
        return true;
    },

    _showAutoPullProgress(message, isComplete = false, isError = false) {
        let indicator = document.querySelector('#npc-helper-autopull-progress');
        if (!indicator) {
            indicator = document.createElement('div');
            indicator.id = 'npc-helper-autopull-progress';
            indicator.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:#fff;padding:24px 32px;border-radius:10px;box-shadow:0 8px 32px rgba(0,0,0,0.25);z-index:100000;font-family:Verdana,sans-serif;text-align:center;min-width:280px;';
            document.body.appendChild(indicator);
            const overlay = document.createElement('div');
            overlay.id = 'npc-helper-autopull-overlay';
            overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.4);z-index:99999;';
            document.body.appendChild(overlay);
        }
        const bgColor = isError ? '#fff0f0' : (isComplete ? '#f0fff0' : '#eef4ff');
        const textColor = isError ? '#a03030' : (isComplete ? '#2d6b2d' : '#3a5b8c');
        indicator.style.background = bgColor;
        indicator.innerHTML = `
            <div style="font-size:28px;margin-bottom:10px;">${isError ? '\u274c' : (isComplete ? '\u2713' : '\u23f3')}</div>
            <div style="font-weight:bold;color:${textColor};font-size:13px;">${message}</div>
            ${isComplete ? '<div style="margin-top:10px;font-size:11px;color:#8a7d65;">Return to the NPC tab to continue.</div>' : ''}
        `;
    },

    _showAutoFillIndicator() {
        // Only show the entire menu if NOT on hero adventure tab
        const isAdventureTab = window.location.pathname.includes('/hero/adventures') ||
            document.querySelector('.adventureWrapper, #adventureList') !== null;
        if (isAdventureTab) return;

        const amounts = NPC.PullDialogObserver.loadNeededAmounts();
        if (!amounts) return;

        const neededList = [];
        for (let i = 0; i < 4; i++) {
            if (amounts[i] > 0) neededList.push({ name: NPC.RESOURCE_NAMES[i], icon: NPC.RESOURCE_ICONS[i], amount: amounts[i] });
        }
        if (neededList.length === 0) return;

        const indicator = document.createElement('div');
        indicator.id = 'npc-helper-hero-indicator';
        indicator.style.cssText = 'position:fixed;bottom:20px;right:20px;background:linear-gradient(135deg,#5a9e2f,#3a6d12);color:#fff;padding:12px 16px;border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,0.25);z-index:10000;font-family:Verdana,sans-serif;font-size:12px;max-width:260px;';

        let html = `<div style="font-weight:700;margin-bottom:6px;">NPC Helper Active</div>
            <div style="margin-bottom:6px;font-size:11px;">Click resources to auto-fill:</div>`;
        neededList.forEach(item => {
            html += `<div style="display:flex;align-items:center;margin:3px 0;">
                <span style="margin-right:5px;">${item.icon}</span>
                <span style="flex:1;">${item.name}</span>
                <span style="font-weight:700;">+${item.amount.toLocaleString()}</span>
            </div>`;
        });

        html += `<button id="npc-helper-close-indicator" style="margin-top:8px;padding:5px 10px;background:rgba(255,255,255,0.15);border:1px solid rgba(255,255,255,0.3);border-radius:4px;color:#fff;cursor:pointer;width:100%;font-size:11px;font-family:inherit;">Dismiss</button>`;

        indicator.innerHTML = html;
        document.body.appendChild(indicator);

        document.querySelector('#npc-helper-close-indicator').addEventListener('click', () => {
            localStorage.removeItem(NPC.PullDialogObserver.STORAGE_KEY);
            localStorage.removeItem('npcHelper_autoPull');
            NPC.log.info('Dismiss: cleared stored needed amounts and autofill data');
            indicator.remove();
        });
    },

    _cacheInventory() {
        const inventory = NPC.ResourceParser.parseHeroInventory();
        const hasItems = Object.values(inventory).some(inv => inv.amount > 0);
        if (hasItems) {
            const cacheData = { timestamp: Date.now(), inventory: {} };
            for (let i = 0; i < 4; i++) {
                cacheData.inventory[i] = { amount: inventory[i].amount, dataId: inventory[i].dataId, placeId: inventory[i].placeId };
            }
            try { sessionStorage.setItem('npcHelper_heroInventory', JSON.stringify(cacheData)); } catch (e) {}
        }
    }
};

// ---- Ratio Distributor ----
NPC.RatioDistributor = {
    MAX_RATIO_VALUE: 99,
    _distributeBtn: null,

    init() {
        // Small delay to let the dialog fully render its buttons and default values
        setTimeout(() => {
            this._prefillDefaultRatios();
            this._hookButton();
        }, 200);
    },

    _prefillDefaultRatios() {
        // Only pre-fill when opened from marketplace (all desired inputs are 0/empty).
        // When opened from a building, Travian pre-fills desired values with building costs.
        const values = this._getDesiredValues();
        if (values.some(v => v > 0)) return;

        const defaultRatio = [1, 1, 1, 0];
        for (let i = 0; i < 4; i++) {
            const input = document.querySelector(`input[name="desired${i}"]`);
            if (input) NPC.Utils.setInputValue(input, defaultRatio[i]);
        }
        NPC.log.info('RatioDistributor: pre-filled default ratio 1:1:1:0');
    },

    _hookButton() {
        this._distributeBtn = this._findDistributeButton();
        if (!this._distributeBtn) {
            NPC.log.debug('RatioDistributor: distribute button not found');
            return;
        }
        NPC.log.info('RatioDistributor: hooked into distribute button');

        // Intercept in capture phase (fires before Travian's handlers)
        this._distributeBtn.addEventListener('click', (e) => {
            if (!this._isRatioMode()) return;
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            this._applyRatioDistribution();
        }, true);

        // Also override inline onclick if present
        const origOnclick = this._distributeBtn.onclick;
        this._distributeBtn.onclick = (e) => {
            if (this._isRatioMode()) {
                this._applyRatioDistribution();
                return false;
            }
            if (origOnclick) return origOnclick.call(this._distributeBtn, e);
        };

        // Watch desired inputs to show/hide ratio indicator
        this._watchInputsForIndicator();
    },

    _findDistributeButton() {
        const npc = document.querySelector('#npc');
        if (!npc) return null;

        // Search #npc and a few parent levels (button may sit outside the table)
        const containers = [npc];
        let parent = npc.parentElement;
        for (let i = 0; i < 3 && parent; i++) {
            containers.push(parent);
            parent = parent.parentElement;
        }

        const keywords = ['distribute', 'verteilen', 'répartir', 'distribuir', 'distribuisci', 'rozděl'];

        // Search by text content
        for (const container of containers) {
            const clickables = container.querySelectorAll('button, a, .textButtonV1, .textButtonV2, [role="button"]');
            for (const el of clickables) {
                const text = el.textContent.toLowerCase().trim();
                if (keywords.some(kw => text.includes(kw))) return el;
            }
        }

        // Fallback: class-based selectors
        for (const container of containers) {
            const el = container.querySelector('[class*="distribut"], [class*="Distribut"]');
            if (el) return el;
        }

        return null;
    },

    _isRatioMode() {
        const values = this._getDesiredValues();
        const nonZero = values.filter(v => v > 0);
        if (nonZero.length === 0) return false;
        return nonZero.every(v => v <= this.MAX_RATIO_VALUE);
    },

    _getDesiredValues() {
        const values = [];
        for (let i = 0; i < 4; i++) {
            const input = document.querySelector(`input[name="desired${i}"]`);
            values.push(Math.max(0, NPC.Utils.parseNumber(input?.value)));
        }
        return values;
    },

    _applyRatioDistribution() {
        const ratios = this._getDesiredValues();
        const npcData = NPC.ResourceParser.parseNPCDialog();
        const total = npcData.total;

        const ratioSum = ratios.reduce((a, b) => a + b, 0);
        if (ratioSum === 0) return;

        // Proportional distribution with floor rounding
        const distributed = [0, 0, 0, 0];
        let allocated = 0;
        for (let i = 0; i < 4; i++) {
            distributed[i] = Math.floor(total * ratios[i] / ratioSum);
            allocated += distributed[i];
        }

        // Distribute remainder one-by-one, cycling through active resources
        let remainder = total - allocated;
        const active = [0, 1, 2, 3].filter(i => ratios[i] > 0);
        let idx = 0;
        while (remainder > 0 && active.length > 0) {
            distributed[active[idx % active.length]]++;
            remainder--;
            idx++;
        }

        // Apply to the vanilla input boxes
        for (let i = 0; i < 4; i++) {
            const input = document.querySelector(`input[name="desired${i}"]`);
            if (input) NPC.Utils.setInputValue(input, distributed[i]);
        }

        NPC.log.success(
            `Ratio distribution: [${ratios.join(':')}] → [${distributed.map(d => d.toLocaleString()).join(', ')}] (total: ${total.toLocaleString()})`
        );
        this._flashIndicator(ratios, distributed);
    },

    _watchInputsForIndicator() {
        const update = () => this._updateIndicator();
        for (let i = 0; i < 4; i++) {
            const input = document.querySelector(`input[name="desired${i}"]`);
            if (input) {
                input.addEventListener('input', update);
                input.addEventListener('change', update);
            }
        }
        this._updateIndicator();
    },

    _updateIndicator() {
        if (!this._distributeBtn) return;
        let indicator = document.querySelector('#npc-ratio-indicator');

        if (this._isRatioMode()) {
            const ratios = this._getDesiredValues();
            if (!indicator) {
                indicator = document.createElement('div');
                indicator.id = 'npc-ratio-indicator';
                indicator.style.cssText =
                    'font-size:11px;color:#3d6b1c;padding:4px 8px;margin:4px 0;' +
                    'background:#f0f8e8;border:1px solid #b8d88a;border-radius:3px;text-align:center;';
                this._distributeBtn.parentNode.insertBefore(indicator, this._distributeBtn.nextSibling);
            }
            indicator.textContent = `Ratio mode: ${ratios.join(':')}`;
        } else if (indicator) {
            indicator.remove();
        }
    },

    _flashIndicator(ratios, distributed) {
        const indicator = document.querySelector('#npc-ratio-indicator');
        if (!indicator) return;
        indicator.textContent = `Applied ${ratios.join(':')} → ${distributed.map(d => d.toLocaleString()).join(' | ')}`;
        indicator.style.background = '#c8e6c9';
        setTimeout(() => {
            indicator.style.background = '#f0f8e8';
            this._updateIndicator();
        }, 2000);
    }
};

// ---- Market Send Observer ----
NPC.MarketObserver = {
    observer: null,

    init() {
        this._checkAndInjectButton();
        this.observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (node.nodeType === Node.ELEMENT_NODE && this._hasMarketForm(node)) {
                        setTimeout(() => this._checkAndInjectButton(), 250);
                        setTimeout(() => NPC.MarketObserver._setupDeliveryRadios(), 250);
                        return;
                    }
                }
            }
        });
        this.observer.observe(document.body, { childList: true, subtree: true });

        // Always try to set up delivery radios on init
        setTimeout(() => NPC.MarketObserver._setupDeliveryRadios(), 400);
    },
    /**
     * Sets up event listeners for the deliveries radio buttons in the marketplace send resources dialog.
     * When a radio is selected, divides all resource input values by the selected delivery count.
     */
    _setupDeliveryRadios() {
        // Find all delivery radio inputs in the send resources dialog
        const radios = Array.from(document.querySelectorAll('input[type="radio"][name="deliveries"]'));
        if (!radios.length) return;

        // Helper to get delivery count by radio index (1x, 2x, 3x)
        function getDeliveryCount(radio) {
            const radiosArr = Array.from(radios);
            const idx = radiosArr.indexOf(radio);
            const xidx = idx + 1; 
            return idx >= 0 ? Math.sqrt(xidx) : 1;
        }

        // Handler to divide all resource input values
        function handleDeliveryChange(e) {
            if (!e.target.checked) return;
            const count = getDeliveryCount(e.target);
            if (count < 1) return;
            // Marketplace resource input fields (as in actual HTML)
            const inputNames = ['lumber', 'clay', 'iron', 'crop'];
            for (let i = 0; i < 4; i++) {
                const input = document.querySelector(`input[name="${inputNames[i]}"]`);
                if (input && input.value) {
                    let val = parseInt(input.value.replace(/\D/g, ''), 10);
                    if (!isNaN(val) && val > 0) {
                        const divided = Math.floor(val / count);
                        input.value = divided;
                        input.dispatchEvent(new Event('input', { bubbles: true }));
                        input.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                }
            }
        }

        // Remove previous listeners to avoid duplicates
        radios.forEach(radio => {
            radio.removeEventListener('change', handleDeliveryChange);
            radio.addEventListener('change', handleDeliveryChange);
        });
    },


    _hasMarketForm(root) {
        return !!(root.querySelector?.(`input[name="${NPC.RESOURCE_INPUT_NAMES[0]}"]`) ||
                  root.querySelector?.(`input[name="${NPC.RESOURCE_INPUT_NAMES[1]}"]`));
    },

    _checkAndInjectButton() {
        if (document.querySelector('#npc-market-fill-btn')) return;
        const amounts = NPC.PullDialogObserver.loadNeededAmounts();
        if (!amounts) return;
        const hasAny = Object.values(amounts).some(v => v > 0);
        if (!hasAny) return;
        const actionButtons = document.querySelector('.sendResourcesView .actionButtons');
        if (!actionButtons) return;

        const label = NPC.RESOURCE_NAMES
            .map((name, i) => amounts[i] > 0 ? `${amounts[i].toLocaleString()} ${name}` : null)
            .filter(Boolean).join(' · ');

        const btn = document.createElement('button');
        btn.id = 'npc-market-fill-btn';
        btn.type = 'button';
        btn.className = 'textButtonV2 buttonFramed rectangle withText green';
        btn.style.cssText = 'width:100%;margin-bottom:6px;display:flex;flex-direction:column;align-items:center;gap:2px;';
        btn.innerHTML = `<div>Fill NPC amounts</div><div style="font-size:10px;opacity:0.8;">${label}</div>`;
        btn.addEventListener('click', () => this._applyAmounts(btn, amounts));

        actionButtons.insertBefore(btn, actionButtons.firstChild);
        NPC.log.info('MarketObserver: injected fill button');
    },

    _applyAmounts(btn, amounts) {
        for (let i = 0; i < 4; i++) {
            const amount = amounts[i] || 0;
            if (amount <= 0) continue;
            const input = document.querySelector(`input[name="${NPC.RESOURCE_INPUT_NAMES[i]}"]`);
            if (!input) continue;
            NPC.Utils.setInputValue(input, amount);
        }

        btn.innerHTML = '<div>\u2713 Applied!</div>';
        btn.disabled = true;
        NPC.log.success('MarketObserver: applied NPC amounts to send form');
    }
};

// ---- NPC Dialog Observer ----
NPC.NPCObserver = {
    observer: null,

    start() {
        this.observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (node.nodeType === Node.ELEMENT_NODE) this._checkNode(node);
                }
            }
        });
        this.observer.observe(document.body, { childList: true, subtree: true });
        this._checkNode(document.body);

            // Add delivery radio handler
            setTimeout(() => {
                NPC.NPCObserver._setupDeliveryRadios();
            }, 300);
    },
    /**
     * Sets up event listeners for the deliveries radio buttons (1x, 2x, 3x).
     * When a radio is selected, divides all resource input values by the selected delivery count.
     */
    _setupDeliveryRadios() {
        // Find all delivery radio inputs
        const radios = Array.from(document.querySelectorAll('input[type="radio"][name="deliveries"]'));
        if (!radios.length) return;

        // Helper to get delivery count from label (1x, 2x, 3x)
        function getDeliveryCount(radio) {
            const label = radio.closest('label');
            if (!label) return 1;
            const valSpan = label.querySelector('.value');
            if (!valSpan) return 1;
            const match = valSpan.textContent.match(/(\d+)/);
            return match ? parseInt(match[1], 10) : 1;
        }

        // Handler to divide all resource input values
        function handleDeliveryChange(e) {
            if (!e.target.checked) return;
            const count = getDeliveryCount(e.target);
            if (count < 1) return;
            for (let i = 0; i < 4; i++) {
                const input = document.querySelector(`input[name="desired${i}"]`);
                if (input && input.value) {
                    let val = NPC.Utils.parseNumber(input.value);
                    if (val > 0) {
                        const divided = Math.floor(val / count);
                        NPC.Utils.setInputValue(input, divided);
                    }
                }
            }
        }

        // Remove previous listeners to avoid duplicates
        radios.forEach(radio => {
            radio.removeEventListener('change', handleDeliveryChange);
            radio.addEventListener('change', handleDeliveryChange);
        });
    },

    stop() { this.observer?.disconnect(); },

    _checkNode(node) {
        const npc = node.querySelector?.('#npc') ||
                    (node.id === 'npc' ? node : null) ||
                    node.querySelector?.('.exchangeResources');
        if (npc && !document.querySelector('#npc-helper-ui')) {
            NPC.log.info('NPC Exchange dialog detected');
            NPC.PullDialogObserver.start();
            NPC.PullDialogObserver.updateNeededAmounts();
            this._watchDesiredInputs();
            setTimeout(() => {
                NPC.UIManager.createUI();
                NPC.RatioDistributor.init();
            }, 100);
        }
    },

    _watchDesiredInputs() {
        let debounceTimer = null;
        const onDesiredChange = () => {
            NPC.PullDialogObserver.updateNeededAmounts();
            NPC.UIManager.customAmounts = {};
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => NPC.UIManager.refresh(), 300);
        };
        for (let i = 0; i < 4; i++) {
            const input = document.querySelector(`input[name="desired${i}"]`);
            if (input) {
                input.addEventListener('change', onDesiredChange);
                input.addEventListener('keyup', onDesiredChange);
            }
        }
    }
};
