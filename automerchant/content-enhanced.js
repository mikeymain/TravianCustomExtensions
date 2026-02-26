/**
 * Travian NPC Resource Helper - Enhanced v2.0
 * Features: Hero inventory pull, troop calculator, auto-merchant for troop builds
 * Supports Travian 4.6 - Romans, Gauls, Teutons
 */

(function() {
    'use strict';

    // ===========================================
    // CONFIGURATION
    // ===========================================
    const CONFIG = {
        DEBUG: true,
        PULL_DELAY_MS: 750,
        DIALOG_CHECK_INTERVAL: 250,
        MAX_WAIT_TIME: 5000,
        AUTO_SHOW_SUMMARY: true,
        RETRY_ATTEMPTS: 4,
        RETRY_DELAY_MS: 500
    };

    const RESOURCE_ITEM_MAP = {
        'item145': { index: 0, name: 'Lumber', icon: '🪵' },
        'item146': { index: 1, name: 'Clay', icon: '🧱' },
        'item147': { index: 2, name: 'Iron', icon: '⚙️' },
        'item148': { index: 3, name: 'Crop', icon: '🌾' }
    };

    const RESOURCE_NAMES = ['Lumber', 'Clay', 'Iron', 'Crop'];
    const RESOURCE_ICONS = ['🪵', '🧱', '⚙️', '🌾'];

    // ===========================================
    // TRAVIAN 4.6 TROOP DATA
    // ===========================================
    const TROOP_DATA = {
        romans: {
            name: 'Romans',
            troops: [
                { name: 'Legionnaire',           cost: [120, 100, 150, 30] },
                { name: 'Praetorian',             cost: [100, 130, 160, 70] },
                { name: 'Imperian',               cost: [150, 160, 210, 80] },
                { name: 'Equites Legati',         cost: [140, 160, 20, 40] },
                { name: 'Equites Imperatoris',    cost: [550, 440, 320, 100] },
                { name: 'Equites Caesaris',       cost: [550, 640, 800, 180] },
                { name: 'Battering Ram',          cost: [900, 360, 500, 70] },
                { name: 'Fire Catapult',          cost: [950, 1350, 600, 90] },
                { name: 'Senator',                cost: [30750, 27200, 45000, 37500] },
                { name: 'Settler',                cost: [4600, 4200, 5800, 4400] }
            ]
        },
        gauls: {
            name: 'Gauls',
            troops: [
                { name: 'Phalanx',               cost: [100, 130, 55, 30] },
                { name: 'Swordsman',              cost: [140, 150, 185, 60] },
                { name: 'Pathfinder',             cost: [170, 150, 20, 40] },
                { name: 'Theutates Thunder',      cost: [350, 450, 230, 60] },
                { name: 'Druidrider',             cost: [360, 330, 280, 120] },
                { name: 'Haeduan',                cost: [500, 620, 675, 170] },
                { name: 'Battering Ram',          cost: [950, 555, 330, 75] },
                { name: 'Trebuchet',              cost: [960, 1450, 630, 90] },
                { name: 'Chieftain',              cost: [30750, 45400, 31000, 37500] },
                { name: 'Settler',                cost: [4400, 5600, 4200, 3900] }
            ]
        },
        teutons: {
            name: 'Teutons',
            troops: [
                { name: 'Clubswinger',            cost: [95, 75, 40, 40] },
                { name: 'Spearman',               cost: [145, 70, 85, 40] },
                { name: 'Axeman',                 cost: [130, 120, 170, 70] },
                { name: 'Scout',                  cost: [160, 100, 50, 50] },
                { name: 'Paladin',                cost: [370, 270, 290, 75] },
                { name: 'Teutonic Knight',        cost: [450, 515, 480, 80] },
                { name: 'Ram',                    cost: [1000, 300, 350, 70] },
                { name: 'Catapult',               cost: [900, 1200, 600, 60] },
                { name: 'Chief',                  cost: [35500, 26600, 25000, 27200] },
                { name: 'Settler',                cost: [5800, 4400, 4600, 5200] }
            ]
        }
    };

    // ===========================================
    // LOGGER
    // ===========================================
    const log = {
        _prefix: '[NPC Helper]',
        debug: (...args) => CONFIG.DEBUG && console.log('%c[NPC Helper]', 'color: #888', ...args),
        info: (...args) => console.info('%c[NPC Helper]', 'color: #2196F3', ...args),
        success: (...args) => console.log('%c[NPC Helper]', 'color: #4CAF50', ...args),
        warn: (...args) => console.warn('%c[NPC Helper]', 'color: #FF9800', ...args),
        error: (...args) => console.error('%c[NPC Helper]', 'color: #F44336', ...args)
    };

    // ===========================================
    // UTILITY FUNCTIONS
    // ===========================================
    const Utils = {
        delay: (ms) => new Promise(resolve => setTimeout(resolve, ms)),

        parseNumber: (str) => {
            if (!str) return 0;
            return parseInt(String(str).replace(/[^\d-]/g, ''), 10) || 0;
        },

        formatNumber: (num) => num.toLocaleString(),

        waitForElement: (selector, parent = document, timeout = CONFIG.MAX_WAIT_TIME) => {
            return new Promise((resolve) => {
                const existing = parent.querySelector(selector);
                if (existing) { resolve(existing); return; }
                const startTime = Date.now();
                const interval = setInterval(() => {
                    const element = parent.querySelector(selector);
                    if (element) { clearInterval(interval); resolve(element); }
                    else if (Date.now() - startTime > timeout) { clearInterval(interval); resolve(null); }
                }, CONFIG.DIALOG_CHECK_INTERVAL);
            });
        },

        waitForElementRemoval: (element, timeout = CONFIG.MAX_WAIT_TIME) => {
            return new Promise((resolve) => {
                const startTime = Date.now();
                const interval = setInterval(() => {
                    if (!document.contains(element) || !element.offsetParent) { clearInterval(interval); resolve(true); }
                    else if (Date.now() - startTime > timeout) { clearInterval(interval); resolve(false); }
                }, CONFIG.DIALOG_CHECK_INTERVAL);
            });
        },

        triggerEvent: (element, eventType, options = {}) => {
            const event = new Event(eventType, { bubbles: true, cancelable: true, ...options });
            element.dispatchEvent(event);
        },

        setInputValue: (input, value) => {
            const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
                window.HTMLInputElement.prototype, 'value'
            ).set;
            nativeInputValueSetter.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
        }
    };

    // ===========================================
    // RESOURCE PARSER
    // ===========================================
    const ResourceParser = {
        parseNPCDialog() {
            const data = { current: {}, desired: {}, diffs: {}, needed: {}, total: 0 };

            for (let i = 0; i < 4; i++) {
                const orgEl = document.querySelector(`#org${i}`);
                data.current[i] = Utils.parseNumber(orgEl?.textContent);

                const desiredInput = document.querySelector(`input[name="desired${i}"]`);
                data.desired[i] = Utils.parseNumber(desiredInput?.value);

                const diffEl = document.querySelector(`#diff${i}`);
                const diffText = diffEl?.textContent?.trim() || '0';
                data.diffs[i] = diffText;

                if (diffText.startsWith('+')) {
                    const amount = parseInt(diffText.substring(1).replace(/\D/g, ''), 10) || 0;
                    data.needed[i] = amount;
                    log.debug(`${RESOURCE_NAMES[i]}: need +${amount}`);
                } else {
                    data.needed[i] = 0;
                }

                data.total += data.current[i];
            }

            log.debug('NPC Dialog parsed:', data);
            return data;
        },

        parseHeroInventory() {
            const inventory = {};
            for (let i = 0; i < 4; i++) {
                inventory[i] = { amount: 0, element: null, dataId: null, placeId: null };
            }

            const selectors = [
                '.heroItem.consumable',
                '.heroItems .heroItem',
                '.inventoryWrapper .heroItem',
                '.heroItem[data-tier="consumable"]',
                '[class*="heroItem"][class*="consumable"]'
            ];

            let heroItems = [];
            for (const selector of selectors) {
                const items = document.querySelectorAll(selector);
                if (items.length > 0) { heroItems = items; break; }
            }

            heroItems.forEach(item => {
                const itemDiv = item.querySelector('.item');
                if (!itemDiv) return;
                for (const [itemClass, info] of Object.entries(RESOURCE_ITEM_MAP)) {
                    if (itemDiv.classList.contains(itemClass)) {
                        const countEl = item.querySelector('.count');
                        inventory[info.index] = {
                            amount: Utils.parseNumber(countEl?.textContent),
                            element: item,
                            dataId: item.dataset.id,
                            placeId: item.dataset.placeid
                        };
                        break;
                    }
                }
            });

            return inventory;
        },

        async fetchHeroInventory() {
            log.info('Fetching hero inventory via AJAX...');
            const endpoints = ['/hero.php', '/hero', '/hero/inventory', '/hero.php?t=1', '/api/v1/hero'];

            for (const endpoint of endpoints) {
                try {
                    const response = await fetch(endpoint, {
                        method: 'GET', credentials: 'same-origin',
                        headers: { 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'X-Requested-With': 'XMLHttpRequest' }
                    });
                    if (!response.ok) continue;
                    const html = await response.text();
                    if (!html.includes('heroItem') && !html.includes('item145') && !html.includes('item146')) continue;
                    const parser = new DOMParser();
                    const doc = parser.parseFromString(html, 'text/html');
                    const inventory = this.parseInventoryFromDoc(doc);
                    const hasItems = Object.values(inventory).some(inv => inv.amount > 0);
                    if (hasItems) { log.success(`Found inventory via ${endpoint}`); return inventory; }
                } catch (error) { log.debug(`Endpoint ${endpoint} failed:`, error.message); }
            }

            const scriptInventory = this.findInventoryInScripts();
            if (scriptInventory) return scriptInventory;

            log.error('Could not fetch hero inventory from any endpoint');
            return null;
        },

        parseInventoryFromDoc(doc) {
            const inventory = {};
            for (let i = 0; i < 4; i++) inventory[i] = { amount: 0, element: null, dataId: null, placeId: null };

            const heroItems = doc.querySelectorAll('.heroItem.consumable, .heroItem[data-tier="consumable"], .heroItem');
            heroItems.forEach(item => {
                const itemDiv = item.querySelector('.item');
                if (!itemDiv) return;
                for (const [itemClass, info] of Object.entries(RESOURCE_ITEM_MAP)) {
                    if (itemDiv.classList.contains(itemClass)) {
                        const countEl = item.querySelector('.count');
                        inventory[info.index] = { amount: Utils.parseNumber(countEl?.textContent), element: null, dataId: item.dataset.id, placeId: item.dataset.placeid };
                        break;
                    }
                }
            });
            return inventory;
        },

        findInventoryInScripts() {
            const inventory = {};
            for (let i = 0; i < 4; i++) inventory[i] = { amount: 0, element: null, dataId: null, placeId: null };

            const scripts = document.querySelectorAll('script:not([src])');
            for (const script of scripts) {
                const content = script.textContent;
                const resourcePatterns = [
                    /["']?item145["']?\s*[,:]\s*(\d+)/i,
                    /["']?item146["']?\s*[,:]\s*(\d+)/i,
                    /["']?item147["']?\s*[,:]\s*(\d+)/i,
                    /["']?item148["']?\s*[,:]\s*(\d+)/i,
                ];
                for (let i = 0; i < resourcePatterns.length; i++) {
                    const match = content.match(resourcePatterns[i]);
                    if (match && parseInt(match[1]) > 0) {
                        inventory[i].amount = parseInt(match[1]);
                    }
                }
            }
            const hasItems = Object.values(inventory).some(inv => inv.amount > 0);
            return hasItems ? inventory : null;
        },

        async fetchHeroInventoryViaIframe() {
            return new Promise((resolve) => {
                const iframe = document.createElement('iframe');
                iframe.style.cssText = 'position:absolute;width:1px;height:1px;left:-9999px;';
                iframe.src = '/hero.php';
                const timeout = setTimeout(() => { iframe.remove(); resolve(null); }, 10000);
                iframe.onload = () => {
                    clearTimeout(timeout);
                    try {
                        const doc = iframe.contentDocument;
                        if (doc) {
                            const inventory = this.parseInventoryFromDoc(doc);
                            const hasItems = Object.values(inventory).some(inv => inv.amount > 0);
                            if (hasItems) { iframe.remove(); resolve(inventory); return; }
                        }
                    } catch (e) {}
                    iframe.remove();
                    resolve(null);
                };
                document.body.appendChild(iframe);
            });
        },

        async calculatePullPlan() {
            const npcData = this.parseNPCDialog();
            let inventory = this.parseHeroInventory();
            const plan = [];

            let hasInventory = Object.values(inventory).some(inv => inv.amount > 0);

            if (!hasInventory) {
                const cachedInventory = HeroPageObserver.getCachedInventory();
                if (cachedInventory) {
                    inventory = cachedInventory;
                    hasInventory = Object.values(inventory).some(inv => inv.amount > 0);
                    if (hasInventory) this._cachedInventory = cachedInventory;
                }
            }

            if (!hasInventory) {
                const ajaxInventory = await this.fetchHeroInventory();
                if (ajaxInventory) {
                    inventory = ajaxInventory;
                    hasInventory = Object.values(inventory).some(inv => inv.amount > 0);
                    this._cachedInventory = ajaxInventory;
                }
            }

            if (!hasInventory) {
                const iframeInventory = await this.fetchHeroInventoryViaIframe();
                if (iframeInventory) {
                    inventory = iframeInventory;
                    hasInventory = Object.values(inventory).some(inv => inv.amount > 0);
                    this._cachedInventory = iframeInventory;
                }
            }

            for (let i = 0; i < 4; i++) {
                const needed = npcData.needed[i];
                const available = inventory[i].amount;

                if (needed > 0 && available > 0) {
                    const pullAmount = Math.min(needed, available);
                    plan.push({
                        index: i, name: RESOURCE_NAMES[i], icon: RESOURCE_ICONS[i],
                        needed, available, pullAmount,
                        canFulfill: available >= needed,
                        element: inventory[i].element,
                        dataId: inventory[i].dataId, placeId: inventory[i].placeId,
                        diffText: npcData.diffs[i],
                        useAjax: !inventory[i].element
                    });
                }
            }

            return plan;
        }
    };

    // ===========================================
    // TROOP CALCULATOR
    // ===========================================
    const TroopCalculator = {
        selectedFaction: null,
        selectedTroop: null,
        troopCount: 0,

        /** How many of troop can be built with the given resources (bottleneck). */
        maxBuildable(troop, resources) {
            let max = Infinity;
            for (let i = 0; i < 4; i++) {
                if (troop.cost[i] > 0) {
                    max = Math.min(max, Math.floor(resources[i] / troop.cost[i]));
                }
            }
            return max === Infinity ? 0 : max;
        },

        /** Total resources for N troops. */
        resourcesForTroops(troop, count) {
            return troop.cost.map(c => c * count);
        },

        /** Get current NPC resource values (the "org" values). */
        getNPCCurrentResources() {
            const resources = [];
            for (let i = 0; i < 4; i++) {
                const orgEl = document.querySelector(`#org${i}`);
                resources.push(Utils.parseNumber(orgEl?.textContent));
            }
            return resources;
        },

        /** Get the desired distribution from NPC inputs. */
        getNPCDesiredResources() {
            const resources = [];
            for (let i = 0; i < 4; i++) {
                const input = document.querySelector(`input[name="desired${i}"]`);
                resources.push(Utils.parseNumber(input?.value));
            }
            return resources;
        },

        /**
         * Calculate ideal NPC distribution for building N troops.
         * Distributes the total resource pool to match troop cost ratios,
         * with leftover spread evenly.
         */
        calculateDistribution(troop, count, totalPool) {
            const needed = this.resourcesForTroops(troop, count);
            const totalNeeded = needed.reduce((a, b) => a + b, 0);

            if (totalNeeded <= totalPool) {
                const leftover = totalPool - totalNeeded;
                const perRes = Math.floor(leftover / 4);
                const remainder = leftover % 4;
                return needed.map((n, i) => n + perRes + (i < remainder ? 1 : 0));
            } else {
                const ratio = totalPool / totalNeeded;
                const scaled = needed.map(n => Math.floor(n * ratio));
                let distributed = scaled.reduce((a, b) => a + b, 0);
                let i = 0;
                while (distributed < totalPool && i < 4) {
                    scaled[i]++;
                    distributed++;
                    i++;
                }
                return scaled;
            }
        },

        /** How many of troop can be built with the current desired distribution. */
        troopsFromDesired(troop) {
            const desired = this.getNPCDesiredResources();
            return this.maxBuildable(troop, desired);
        }
    };

    // ===========================================
    // PULL EXECUTOR
    // ===========================================
    const PullExecutor = {
        isRunning: false,

        async executePlan(plan, onProgress) {
            if (this.isRunning) return { success: false, reason: 'busy' };
            this.isRunning = true;
            const results = [];

            try {
                for (let i = 0; i < plan.length; i++) {
                    const item = plan[i];
                    onProgress?.({ phase: 'pulling', current: i + 1, total: plan.length, item });

                    let success = false;
                    let attempts = 0;
                    while (!success && attempts < CONFIG.RETRY_ATTEMPTS) {
                        attempts++;
                        try {
                            if (item.useAjax) success = await this.pullResourceAjax(item);
                            else success = await this.pullResource(item);
                        } catch (err) {
                            if (attempts < CONFIG.RETRY_ATTEMPTS) await Utils.delay(CONFIG.RETRY_DELAY_MS);
                        }
                    }
                    results.push({ ...item, success, attempts });
                    if (i < plan.length - 1) await Utils.delay(CONFIG.PULL_DELAY_MS);
                }
                onProgress?.({ phase: 'complete', results });
                return { success: true, results };
            } finally { this.isRunning = false; }
        },

        async pullResourceAjax(item) {
            try {
                const formData = new FormData();
                formData.append('id', item.dataId);
                formData.append('placeId', item.placeId);
                formData.append('amount', item.pullAmount);

                const response = await fetch('/hero.php?ajaxToken=' + this.getAjaxToken(), {
                    method: 'POST', credentials: 'same-origin',
                    headers: { 'X-Requested-With': 'XMLHttpRequest' },
                    body: formData
                });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const result = await response.text();
                if (result.includes('error') || result.includes('Error')) throw new Error('Server returned error');
                return true;
            } catch (error) { throw error; }
        },

        getAjaxToken() {
            const scripts = document.querySelectorAll('script');
            for (const script of scripts) {
                const match = script.textContent.match(/ajaxToken['":\s]+['"]([^'"]+)['"]/);
                if (match) return match[1];
            }
            if (typeof window.ajaxToken !== 'undefined') return window.ajaxToken;
            return '';
        },

        async pullResource(item) {
            if (!item.element) throw new Error('No inventory element');
            item.element.click();
            const dialog = await Utils.waitForElement('.heroConsumablesPopup, .dialog.heroConsumablesPopup');
            if (!dialog) throw new Error('Pull dialog did not appear');
            await Utils.delay(200);

            const amountInput = dialog.querySelector(
                '#consumableHeroItem input[type="text"], #consumableHeroItem input[inputmode="numeric"], .formV2 input[type="text"]'
            );
            if (!amountInput) { await this.closeDialog(dialog); throw new Error('Amount input not found'); }

            Utils.setInputValue(amountInput, item.pullAmount);
            await Utils.delay(150);

            const transferBtn = dialog.querySelector('button.green[data-id], button.textButtonV2.green, .buttonsWrapper button.green');
            if (!transferBtn) { await this.closeDialog(dialog); throw new Error('Transfer button not found'); }
            if (transferBtn.hasAttribute('data-amount')) transferBtn.setAttribute('data-amount', item.pullAmount);
            transferBtn.click();

            await Utils.waitForElementRemoval(dialog);
            return true;
        },

        async closeDialog(dialog) {
            const cancelBtn = dialog.querySelector('button.grey, .dialogCancelButton, button[type="button"]:not(.green)');
            if (cancelBtn) { cancelBtn.click(); await Utils.delay(200); }
        }
    };

    // ===========================================
    // UI MANAGER (reworked v2)
    // ===========================================
    const UIManager = {
        containerEl: null,
        customAmounts: {},
        _lastPlanKeys: null,
        _lastPlanState: null,

        createUI() {
            // FIX: Check if the UI is actually on the page, not just in memory
            if (document.querySelector('#npc-helper-ui')) return;
            
            // Reset tracking state for fresh UI
            this._lastPlanKeys = null;
            this._lastPlanState = null;

            const npcTable = document.querySelector('#npc');
            if (!npcTable) return;

            this.containerEl = document.createElement('div');
            this.containerEl.id = 'npc-helper-ui';
            this.containerEl.innerHTML = `
                <div class="npc-h-panel">
                    <!-- Tabs -->
                    <div class="npc-h-tabs">
                        <button type="button" class="npc-h-tab active" data-tab="pull">Hero Pull</button>
                        <button type="button" class="npc-h-tab" data-tab="troops">Troop Calc</button>
                    </div>

                    <!-- Pull Tab -->
                    <div class="npc-h-tab-content" id="npc-h-tab-pull">
                        <div class="npc-h-summary" id="npc-helper-summary"></div>
                        <div class="npc-h-actions">
                            <button type="button" id="npc-helper-pull-btn" class="npc-h-btn npc-h-btn-primary">Pull Resources</button>
                            <button type="button" id="npc-helper-refresh-btn" class="npc-h-btn npc-h-btn-icon" title="Refresh">↻</button>
                        </div>
                        <div class="npc-h-progress" id="npc-helper-progress" style="display:none;"></div>
                    </div>

                    <!-- Troop Calculator Tab -->
                    <div class="npc-h-tab-content" id="npc-h-tab-troops" style="display:none;">
                        <div class="npc-h-troop-calc">
                            <div class="npc-h-field">
                                <label class="npc-h-label">Faction</label>
                                <div class="npc-h-faction-btns" id="npc-h-faction-btns">
                                    <button type="button" class="npc-h-faction-btn" data-faction="romans">Romans</button>
                                    <button type="button" class="npc-h-faction-btn" data-faction="gauls">Gauls</button>
                                    <button type="button" class="npc-h-faction-btn" data-faction="teutons">Teutons</button>
                                </div>
                            </div>

                            <div class="npc-h-field" id="npc-h-troop-select-wrap" style="display:none;">
                                <label class="npc-h-label">Unit</label>
                                <select id="npc-h-troop-select" class="npc-h-select">
                                    <option value="">Select unit...</option>
                                </select>
                            </div>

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

            this.injectStyles();
            npcTable.parentNode.insertBefore(this.containerEl, npcTable.nextSibling);

            // Tab switching
            this.containerEl.querySelectorAll('.npc-h-tab').forEach(tab => {
                tab.addEventListener('click', () => this._switchTab(tab.dataset.tab));
            });

            document.querySelector('#npc-helper-pull-btn').addEventListener('click', () => this.executePull());
            document.querySelector('#npc-helper-refresh-btn').addEventListener('click', () => this.refresh());

            // Troop calc events
            this.containerEl.querySelectorAll('.npc-h-faction-btn').forEach(btn => {
                btn.addEventListener('click', () => this._selectFaction(btn.dataset.faction));
            });
            document.querySelector('#npc-h-troop-select').addEventListener('change', (e) => this._selectTroop(e.target.value));
            document.querySelector('#npc-h-build-count').addEventListener('input', () => this._updatePreview());
            document.querySelector('#npc-h-build-max').addEventListener('click', () => this._setMaxTroops());
            document.querySelector('#npc-h-apply-btn').addEventListener('click', () => this._applyToNPC());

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

        _selectFaction(faction) {
            TroopCalculator.selectedFaction = faction;
            TroopCalculator.selectedTroop = null;

            this.containerEl.querySelectorAll('.npc-h-faction-btn').forEach(btn =>
                btn.classList.toggle('active', btn.dataset.faction === faction)
            );

            const select = document.querySelector('#npc-h-troop-select');
            const troops = TROOP_DATA[faction].troops;
            select.innerHTML = '<option value="">Select unit...</option>';
            troops.forEach((troop, idx) => {
                const opt = document.createElement('option');
                opt.value = idx;
                opt.textContent = troop.name;
                select.appendChild(opt);
            });

            document.querySelector('#npc-h-troop-select-wrap').style.display = '';
            document.querySelector('#npc-h-troop-cost').style.display = 'none';
            document.querySelector('#npc-h-can-build').style.display = 'none';
            document.querySelector('#npc-h-build-wrap').style.display = 'none';
            document.querySelector('#npc-h-resource-preview').style.display = 'none';
            document.querySelector('#npc-h-apply-wrap').style.display = 'none';
        },

        _selectTroop(troopIdx) {
            if (troopIdx === '') {
                TroopCalculator.selectedTroop = null;
                document.querySelector('#npc-h-troop-cost').style.display = 'none';
                document.querySelector('#npc-h-can-build').style.display = 'none';
                document.querySelector('#npc-h-build-wrap').style.display = 'none';
                document.querySelector('#npc-h-resource-preview').style.display = 'none';
                document.querySelector('#npc-h-apply-wrap').style.display = 'none';
                return;
            }

            const faction = TroopCalculator.selectedFaction;
            const troop = TROOP_DATA[faction].troops[parseInt(troopIdx)];
            TroopCalculator.selectedTroop = troop;

            // Show cost per unit
            const costEl = document.querySelector('#npc-h-troop-cost');
            costEl.style.display = '';
            costEl.innerHTML = `
                <div class="npc-h-cost-header">Cost per unit</div>
                <div class="npc-h-cost-grid">
                    ${troop.cost.map((c, i) => `
                        <div class="npc-h-cost-item">
                            <span class="npc-h-cost-icon">${RESOURCE_ICONS[i]}</span>
                            <span class="npc-h-cost-val">${Utils.formatNumber(c)}</span>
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
            const troop = TroopCalculator.selectedTroop;
            if (!troop) return;

            const canBuildEl = document.querySelector('#npc-h-can-build');
            canBuildEl.style.display = '';

            const npcData = ResourceParser.parseNPCDialog();
            const desired = TroopCalculator.getNPCDesiredResources();
            const hasDesired = desired.some(d => d > 0);
            const totalPool = npcData.total;

            const totalCostPerUnit = troop.cost.reduce((a, b) => a + b, 0);
            const maxTheoretical = totalCostPerUnit > 0 ? Math.floor(totalPool / totalCostPerUnit) : 0;

            let html = `<div class="npc-h-buildinfo">`;
            html += `<div class="npc-h-buildinfo-row">
                        <span>Total NPC pool</span>
                        <span class="npc-h-buildinfo-val">${Utils.formatNumber(totalPool)}</span>
                      </div>`;
            html += `<div class="npc-h-buildinfo-row">
                        <span>Max buildable (optimal split)</span>
                        <span class="npc-h-buildinfo-val npc-h-highlight">${Utils.formatNumber(maxTheoretical)}</span>
                      </div>`;
            if (hasDesired) {
                const canBuildDesired = TroopCalculator.maxBuildable(troop, desired);
                html += `<div class="npc-h-buildinfo-row">
                            <span>Buildable (current desired)</span>
                            <span class="npc-h-buildinfo-val">${Utils.formatNumber(canBuildDesired)}</span>
                          </div>`;
            }
            html += `</div>`;
            canBuildEl.innerHTML = html;
        },

        _setMaxTroops() {
            const troop = TroopCalculator.selectedTroop;
            if (!troop) return;

            const npcData = ResourceParser.parseNPCDialog();
            const totalPool = npcData.total;
            const totalCostPerUnit = troop.cost.reduce((a, b) => a + b, 0);
            const max = totalCostPerUnit > 0 ? Math.floor(totalPool / totalCostPerUnit) : 0;

            document.querySelector('#npc-h-build-count').value = max;
            this._updatePreview();
        },

        _updatePreview() {
            const troop = TroopCalculator.selectedTroop;
            if (!troop) return;

            const count = parseInt(document.querySelector('#npc-h-build-count').value) || 0;
            const previewEl = document.querySelector('#npc-h-resource-preview');
            const applyEl = document.querySelector('#npc-h-apply-wrap');

            if (count <= 0) {
                previewEl.style.display = 'none';
                applyEl.style.display = 'none';
                return;
            }

            const npcData = ResourceParser.parseNPCDialog();
            const totalPool = npcData.total;
            const needed = TroopCalculator.resourcesForTroops(troop, count);
            const totalNeeded = needed.reduce((a, b) => a + b, 0);
            const distribution = TroopCalculator.calculateDistribution(troop, count, totalPool);
            const canAfford = totalNeeded <= totalPool;

            previewEl.style.display = '';
            applyEl.style.display = '';

            let html = `
                <div class="npc-h-preview-header">
                    <span>${Utils.formatNumber(count)}\u00d7 ${troop.name}</span>
                    <span class="npc-h-preview-total ${canAfford ? 'npc-h-ok' : 'npc-h-warn'}">
                        ${Utils.formatNumber(totalNeeded)} / ${Utils.formatNumber(totalPool)}
                    </span>
                </div>
                <div class="npc-h-preview-grid">
            `;

            for (let i = 0; i < 4; i++) {
                html += `
                    <div class="npc-h-preview-row">
                        <span class="npc-h-preview-icon">${RESOURCE_ICONS[i]}</span>
                        <span class="npc-h-preview-name">${RESOURCE_NAMES[i]}</span>
                        <span class="npc-h-preview-need">${Utils.formatNumber(needed[i])}</span>
                        <span class="npc-h-preview-arrow">\u2192</span>
                        <span class="npc-h-preview-dist">${Utils.formatNumber(distribution[i])}</span>
                    </div>
                `;
            }
            html += `</div>`;

            if (!canAfford) {
                html += `<div class="npc-h-preview-warn">\u26a0 Not enough total resources \u2014 distribution scaled down</div>`;
            }

            previewEl.innerHTML = html;

            const applyBtn = document.querySelector('#npc-h-apply-btn');
            applyBtn.textContent = `Apply ${Utils.formatNumber(count)}\u00d7 ${troop.name} to NPC`;
            applyBtn.disabled = count <= 0;
        },

        _applyToNPC() {
            const troop = TroopCalculator.selectedTroop;
            if (!troop) return;

            const count = parseInt(document.querySelector('#npc-h-build-count').value) || 0;
            if (count <= 0) return;

            const npcData = ResourceParser.parseNPCDialog();
            const totalPool = npcData.total;
            const distribution = TroopCalculator.calculateDistribution(troop, count, totalPool);

            for (let i = 0; i < 4; i++) {
                const input = document.querySelector(`input[name="desired${i}"]`);
                if (input) Utils.setInputValue(input, distribution[i]);
            }

            this._switchTab('pull');
            setTimeout(() => this.refresh(), 300);

            log.success(`Applied ${count}\u00d7 ${troop.name} distribution to NPC`);
        },

        injectStyles() {
            if (document.querySelector('#npc-helper-styles-v2')) return;

            const style = document.createElement('style');
            style.id = 'npc-helper-styles-v2';
            style.textContent = `
                #npc-helper-ui {
                    margin: 10px 0;
                    font-family: Verdana, Geneva, sans-serif;
                    font-size: 12px;
                }
                .npc-h-panel {
                    background: #faf6ed;
                    border: 1px solid #b8a882;
                    border-radius: 6px;
                    overflow: hidden;
                    box-shadow: 0 1px 4px rgba(80,60,20,0.12);
                }
                .npc-h-tabs {
                    display: flex;
                    background: #e8dfc8;
                    border-bottom: 1px solid #b8a882;
                }
                .npc-h-tab {
                    flex: 1;
                    padding: 7px 0;
                    text-align: center;
                    font-size: 11px;
                    font-weight: 700;
                    text-transform: uppercase;
                    letter-spacing: 0.5px;
                    color: #7a6c4f;
                    background: transparent;
                    border: none;
                    cursor: pointer;
                    transition: all 0.15s;
                    border-bottom: 2px solid transparent;
                }
                .npc-h-tab:hover { color: #4a3f2e; background: rgba(255,255,255,0.3); }
                .npc-h-tab.active {
                    color: #3d6b1c;
                    border-bottom-color: #5a9e2f;
                    background: rgba(255,255,255,0.5);
                }
                .npc-h-tab-content { padding: 10px; }
                .npc-h-summary { margin-bottom: 8px; }
                .npc-h-resource {
                    display: flex; align-items: center;
                    padding: 5px 8px; margin: 3px 0;
                    background: #fff; border-radius: 4px;
                    border-left: 3px solid #ccc;
                    transition: border-color 0.2s;
                }
                .npc-h-resource.fulfilled { border-left-color: #5a9e2f; }
                .npc-h-resource.partial { border-left-color: #e6a117; }
                .npc-h-resource-icon { width: 22px; font-size: 14px; }
                .npc-h-resource-name { flex: 1; font-weight: 600; color: #4a3f2e; font-size: 11px; }
                .npc-h-resource-amounts { display: flex; align-items: center; gap: 4px; }
                .npc-h-actions { display: flex; gap: 6px; margin-top: 8px; }
                .npc-h-btn {
                    padding: 6px 14px; border-radius: 4px;
                    font-size: 11px; font-weight: 700; cursor: pointer;
                    transition: all 0.15s; border: 1px solid transparent;
                    font-family: inherit;
                }
                .npc-h-btn:disabled { opacity: 0.5; cursor: not-allowed; }
                .npc-h-btn-primary {
                    flex: 1;
                    background: linear-gradient(to bottom, #6aad2d, #4e8a1e);
                    color: #fff; border-color: #3a6d12;
                    text-shadow: 0 1px 1px rgba(0,0,0,0.2);
                }
                .npc-h-btn-primary:hover:not(:disabled) { background: linear-gradient(to bottom, #7bbf3a, #5a9e2f); }
                .npc-h-btn-icon {
                    width: 32px; padding: 6px 0;
                    background: #fff; border: 1px solid #c5b88a; color: #7a6c4f;
                    font-size: 14px; text-align: center;
                }
                .npc-h-btn-icon:hover { background: #f0ead8; }
                .npc-h-btn-small {
                    padding: 4px 10px; background: #fff; border: 1px solid #c5b88a; color: #5a4d32;
                }
                .npc-h-btn-small:hover { background: #f0ead8; }
                .npc-h-btn-full { width: 100%; }
                .npc-h-progress {
                    margin-top: 8px; padding: 6px 8px;
                    border-radius: 4px; font-size: 11px;
                    background: #eef4ff; color: #3a5b8c;
                }
                .npc-h-progress.error { background: #fff0f0; color: #a03030; }
                .npc-h-progress.success { background: #f0fff0; color: #2d6b2d; }
                .npc-h-no-action {
                    color: #8a7d65; font-style: italic; text-align: center; padding: 14px 10px;
                }
                .npc-h-custom-input {
                    width: 68px; padding: 3px 5px; border: 1px solid #c5b88a; border-radius: 3px;
                    font-size: 11px; text-align: right; background: #fff; color: #4a3f2e;
                    font-family: inherit;
                }
                .npc-h-custom-input:focus { border-color: #5a9e2f; outline: none; box-shadow: 0 0 0 2px rgba(90,158,47,0.2); }
                .npc-h-custom-input.overridden { border-color: #3a7bc8; background: #eef4ff; color: #2a5a9e; font-weight: 700; }
                .npc-h-input-label { font-size: 10px; color: #8a7d65; margin-right: 3px; }
                .npc-h-reset-btn {
                    font-size: 10px; background: none; border: none; color: #b0a080; cursor: pointer; padding: 0 2px;
                }
                .npc-h-reset-btn:hover { color: #c03030; }
                .npc-h-troop-calc { }
                .npc-h-field { margin-bottom: 10px; }
                .npc-h-label {
                    display: block; font-size: 10px; font-weight: 700; text-transform: uppercase;
                    letter-spacing: 0.5px; color: #8a7d65; margin-bottom: 4px;
                }
                .npc-h-faction-btns { display: flex; gap: 4px; }
                .npc-h-faction-btn {
                    flex: 1; padding: 6px 0; text-align: center;
                    font-size: 11px; font-weight: 600; cursor: pointer;
                    background: #fff; border: 1px solid #c5b88a; border-radius: 4px;
                    color: #5a4d32; transition: all 0.15s; font-family: inherit;
                }
                .npc-h-faction-btn:hover { background: #f0ead8; border-color: #a89860; }
                .npc-h-faction-btn.active {
                    background: linear-gradient(to bottom, #6aad2d, #4e8a1e);
                    color: #fff; border-color: #3a6d12;
                    text-shadow: 0 1px 1px rgba(0,0,0,0.2);
                }
                .npc-h-select {
                    width: 100%; padding: 5px 8px; font-size: 11px; font-family: inherit;
                    border: 1px solid #c5b88a; border-radius: 4px; background: #fff; color: #4a3f2e;
                }
                .npc-h-select:focus { border-color: #5a9e2f; outline: none; box-shadow: 0 0 0 2px rgba(90,158,47,0.2); }
                .npc-h-input {
                    width: 80px; padding: 5px 8px; font-size: 12px; font-family: inherit;
                    border: 1px solid #c5b88a; border-radius: 4px; background: #fff; color: #4a3f2e;
                    text-align: right;
                }
                .npc-h-input:focus { border-color: #5a9e2f; outline: none; box-shadow: 0 0 0 2px rgba(90,158,47,0.2); }
                .npc-h-build-row { display: flex; gap: 6px; align-items: center; }
                .npc-h-cost-header { font-size: 10px; font-weight: 700; text-transform: uppercase; color: #8a7d65; margin-bottom: 4px; }
                .npc-h-cost-grid { display: flex; gap: 4px; margin-bottom: 10px; }
                .npc-h-cost-item {
                    flex: 1; display: flex; align-items: center; gap: 3px;
                    background: #fff; border: 1px solid #e0d8c4; border-radius: 3px;
                    padding: 4px 6px; font-size: 11px;
                }
                .npc-h-cost-icon { font-size: 12px; }
                .npc-h-cost-val { font-weight: 600; color: #4a3f2e; }
                .npc-h-buildinfo {
                    background: #fff; border: 1px solid #e0d8c4; border-radius: 4px;
                    padding: 6px 8px; margin-bottom: 10px;
                }
                .npc-h-buildinfo-row {
                    display: flex; justify-content: space-between; padding: 2px 0;
                    font-size: 11px; color: #5a4d32;
                }
                .npc-h-buildinfo-val { font-weight: 700; }
                .npc-h-highlight { color: #3d6b1c; font-size: 12px; }
                .npc-h-preview-header {
                    display: flex; justify-content: space-between; align-items: center;
                    font-weight: 700; font-size: 11px; color: #4a3f2e; margin-bottom: 6px;
                    padding-bottom: 4px; border-bottom: 1px solid #e0d8c4;
                }
                .npc-h-preview-total { font-size: 11px; }
                .npc-h-ok { color: #3d6b1c; }
                .npc-h-warn { color: #c07020; }
                .npc-h-preview-row {
                    display: flex; align-items: center; gap: 4px;
                    padding: 3px 0; font-size: 11px; color: #4a3f2e;
                }
                .npc-h-preview-icon { width: 18px; font-size: 12px; }
                .npc-h-preview-name { flex: 1; font-weight: 500; }
                .npc-h-preview-need { width: 60px; text-align: right; color: #8a7d65; }
                .npc-h-preview-arrow { color: #b8a882; font-size: 10px; }
                .npc-h-preview-dist { width: 60px; text-align: right; font-weight: 700; color: #3d6b1c; }
                .npc-h-preview-warn {
                    margin-top: 6px; padding: 5px 8px; background: #fff8ee;
                    border: 1px solid #e6c870; border-radius: 3px;
                    font-size: 10px; color: #8a6520;
                }
                #npc-h-apply-wrap { margin-top: 8px; }
                .npc-h-info-block {
                    padding: 8px; background: #f0f8e8; border: 1px solid #b8d88a;
                    border-radius: 4px; margin-top: 6px; font-size: 11px; color: #3d6b1c;
                }
                .npc-h-info-block.warn {
                    background: #fff8ee; border-color: #e6c870; color: #8a6520;
                }
            `;
            document.head.appendChild(style);
        },

        async refresh() {
            const summary = document.querySelector('#npc-helper-summary');
            const btn = document.querySelector('#npc-helper-pull-btn');

            PullDialogObserver.updateNeededAmounts();

            const isFirstLoad = this._lastPlanState === null;
            if (isFirstLoad) {
                summary.innerHTML = '<span style="color:#8a7d65;">Loading hero inventory...</span>';
                btn.disabled = true;
            }

            const plan = await ResourceParser.calculatePullPlan();

            if (plan.length === 0) {
                const npcData = ResourceParser.parseNPCDialog();
                const neededResources = [];
                for (let i = 0; i < 4; i++) {
                    if (npcData.needed[i] > 0) {
                        neededResources.push({ name: RESOURCE_NAMES[i], icon: RESOURCE_ICONS[i], amount: npcData.needed[i], diff: npcData.diffs[i] });
                    }
                }

                const inventory = ResourceParser.parseHeroInventory();
                const hasAnyInventory = Object.values(inventory).some(inv => inv.amount > 0);

                if (neededResources.length > 0 && !hasAnyInventory && !ResourceParser._cachedInventory) {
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
                                title="Edit to override (auto: ${Utils.formatNumber(item.pullAmount)})" />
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
            const npcData = ResourceParser.parseNPCDialog();
            const autoPullData = {
                timestamp: Date.now(),
                needed: npcData.needed,
                returnUrl: window.location.href,
                status: 'pending'
            };
            try { localStorage.setItem('npcHelper_autoPull', JSON.stringify(autoPullData)); }
            catch (e) { log.error('Could not save auto-pull request:', e.message); return; }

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
            this.listenForAutoPullComplete();
        },

        listenForAutoPullComplete() {
            const checkInterval = setInterval(() => {
                try {
                    const stored = localStorage.getItem('npcHelper_autoPull');
                    if (!stored) { clearInterval(checkInterval); return; }
                    const data = JSON.parse(stored);
                    if (data.status === 'complete') {
                        clearInterval(checkInterval);
                        localStorage.removeItem('npcHelper_autoPull');
                        this.showAutoPullResults(data.results);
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

        showAutoPullResults(results) {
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
            PullDialogObserver.saveNeededAmounts(amounts);
        },

        async executePull() {
            const btn = document.querySelector('#npc-helper-pull-btn');
            const progress = document.querySelector('#npc-helper-progress');

            btn.disabled = true;
            btn.textContent = 'Pulling...';
            progress.style.display = 'block';
            progress.className = 'npc-h-progress';

            const plan = await ResourceParser.calculatePullPlan();

            plan.forEach(item => {
                const custom = UIManager.customAmounts[item.index];
                if (custom !== undefined && custom !== null && !isNaN(Number(custom)) && Number(custom) > 0) {
                    item.pullAmount = Math.min(Number(custom), item.available);
                }
            });

            const overriddenAmounts = {};
            plan.forEach(item => { overriddenAmounts[item.index] = item.pullAmount; });
            PullDialogObserver.saveNeededAmounts(Object.assign({ 0: 0, 1: 0, 2: 0, 3: 0 }, overriddenAmounts));

            try {
                await PullExecutor.executePlan(plan, (update) => {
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

    // ===========================================
    // PULL DIALOG PREFILL OBSERVER
    // ===========================================
    const PullDialogObserver = {
        observer: null,
        STORAGE_KEY: 'npcHelper_neededAmounts',

        start() {
            this.observer = new MutationObserver((mutations) => {
                for (const mutation of mutations) {
                    for (const node of mutation.addedNodes) {
                        if (node.nodeType === Node.ELEMENT_NODE) this.checkForPullDialog(node);
                    }
                }
            });
            this.observer.observe(document.body, { childList: true, subtree: true });
            const existingDialog = document.querySelector('.heroConsumablesPopup');
            if (existingDialog) this.prefillDialog(existingDialog);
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
            const npcData = ResourceParser.parseNPCDialog();
            this.saveNeededAmounts(npcData.needed);
        },

        checkForPullDialog(node) {
            const dialog = node.querySelector?.('.heroConsumablesPopup') ||
                          (node.classList?.contains('heroConsumablesPopup') ? node : null) ||
                          node.closest?.('.heroConsumablesPopup');
            if (!dialog) return;
            setTimeout(() => this.prefillDialog(dialog), 150);
        },

        prefillDialog(dialog) {
            const neededAmounts = this.loadNeededAmounts();
            if (!neededAmounts) return;

            const title = dialog.querySelector('h3')?.textContent?.trim()?.toLowerCase() || '';
            const resourceMap = {
                'lumber': 0, 'wood': 0, 'holz': 0,
                'clay': 1, 'lehm': 1, 'ton': 1,
                'iron': 2, 'eisen': 2,
                'crop': 3, 'getreide': 3, 'wheat': 3, 'korn': 3
            };

            let resourceIndex = -1;
            for (const [key, idx] of Object.entries(resourceMap)) {
                if (title.includes(key)) { resourceIndex = idx; break; }
            }

            if (resourceIndex === -1) {
                const itemDiv = dialog.querySelector('.item');
                if (itemDiv) {
                    if (itemDiv.classList.contains('item145')) resourceIndex = 0;
                    else if (itemDiv.classList.contains('item146')) resourceIndex = 1;
                    else if (itemDiv.classList.contains('item147')) resourceIndex = 2;
                    else if (itemDiv.classList.contains('item148')) resourceIndex = 3;
                }
            }
            if (resourceIndex === -1) return;

            const neededAmount = neededAmounts[resourceIndex] || 0;
            if (neededAmount <= 0) return;

            const amountInput = dialog.querySelector(
                '#consumableHeroItem input[type="text"], #consumableHeroItem input[inputmode="numeric"], ' +
                '.formV2 input[type="text"], .formV2 input[inputmode="numeric"], input[inputmode="numeric"]'
            );
            if (!amountInput) return;
            if (amountInput._npcHelperUserModified) return;

            const countEl = dialog.querySelector('.heroItem .count');
            const available = countEl ? Utils.parseNumber(countEl.textContent) : 999999;
            const fillAmount = Math.min(neededAmount, available);

            Utils.setInputValue(amountInput, fillAmount);

            const transferBtn = dialog.querySelector('button.green[data-amount]');
            if (transferBtn) transferBtn.setAttribute('data-amount', fillAmount);

            amountInput.style.transition = 'background-color 0.3s';
            amountInput.style.backgroundColor = '#c8e6c9';
            setTimeout(() => { amountInput.style.backgroundColor = ''; }, 500);

            if (!amountInput._npcHelperListening) {
                amountInput._npcHelperListening = true;
                amountInput.addEventListener('input', (e) => {
                    if (e.isTrusted) {
                        amountInput._npcHelperUserModified = true;
                        const indicator = dialog.querySelector('.npc-helper-prefill-indicator');
                        if (indicator) {
                            indicator.style.background = '#fff8ee';
                            indicator.style.borderColor = '#e6c870';
                            indicator.style.color = '#8a6520';
                            indicator.innerHTML = `\u270f\ufe0f <strong>Manual amount</strong> \u2013 auto-fill disabled for this dialog`;
                        }
                    }
                });
            }

            this.addPrefillIndicator(dialog, RESOURCE_NAMES[resourceIndex], fillAmount, neededAmount);
        },

        addPrefillIndicator(dialog, resourceName, filled, needed) {
            const existing = dialog.querySelector('.npc-helper-prefill-indicator');
            if (existing) existing.remove();
            const indicator = document.createElement('div');
            indicator.className = 'npc-helper-prefill-indicator';
            indicator.style.cssText = 'background:#f0f8e8;border:1px solid #b8d88a;border-radius:4px;padding:6px 8px;margin:6px 0;font-size:11px;color:#3d6b1c;';
            indicator.innerHTML = `\u2728 <strong>Auto-filled!</strong> Need ${needed.toLocaleString()} ${resourceName}, filling ${filled.toLocaleString()}`;
            const buttonsWrapper = dialog.querySelector('.buttonsWrapper');
            if (buttonsWrapper) buttonsWrapper.parentNode.insertBefore(indicator, buttonsWrapper);
        },

        clearNeededAmount(resourceIndex) {
            const amounts = this.loadNeededAmounts();
            if (amounts && amounts[resourceIndex]) { amounts[resourceIndex] = 0; this.saveNeededAmounts(amounts); }
        },

        stop() { this.observer?.disconnect(); }
    };

    // ===========================================
    // HERO PAGE OBSERVER
    // ===========================================
    const HeroPageObserver = {
        init() {
            if (this.isHeroPage()) {
                log.info('On hero inventory page');
                PullDialogObserver.start();
                const autoPullData = this.getAutoPullRequest();
                if (autoPullData && autoPullData.status === 'pending') {
                    this.executeAutoPull(autoPullData);
                } else {
                    this.showAutoFillIndicator();
                }
                this.cacheInventory();
            }
        },

        isHeroPage() {
            return window.location.href.includes('/hero') ||
                   document.querySelector('#heroV2') !== null ||
                   document.querySelector('.heroV2Inventory') !== null;
        },

        getAutoPullRequest() {
            try { const stored = localStorage.getItem('npcHelper_autoPull'); return stored ? JSON.parse(stored) : null; }
            catch (e) { return null; }
        },

        updateAutoPullStatus(status, results = null, error = null) {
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

        async executeAutoPull(autoPullData) {
            this.showAutoPullProgress('Starting...');
            const results = [];
            const needed = autoPullData.needed;
            await Utils.delay(500);

            try {
                const toPull = [];
                for (let i = 0; i < 4; i++) {
                    if (needed[i] > 0) toPull.push({ index: i, name: RESOURCE_NAMES[i], icon: RESOURCE_ICONS[i], amount: needed[i] });
                }
                if (toPull.length === 0) {
                    this.updateAutoPullStatus('complete', []);
                    this.showAutoPullProgress('No resources needed!', true);
                    return;
                }
                for (let i = 0; i < toPull.length; i++) {
                    const resource = toPull[i];
                    this.showAutoPullProgress(`Pulling ${resource.icon} ${resource.name}... (${i + 1}/${toPull.length})`);
                    const success = await this.pullSingleResource(resource);
                    results.push({ ...resource, success });
                    if (i < toPull.length - 1) await Utils.delay(800);
                }
                const successCount = results.filter(r => r.success).length;
                this.updateAutoPullStatus('complete', results);
                this.showAutoPullProgress(`\u2713 Complete! Pulled ${successCount}/${results.length} resources.`, true);
                setTimeout(() => { this.showAutoPullProgress('\u2713 Done! Tab Closing.', true); window.close(); }, 250);
            } catch (error) {
                this.updateAutoPullStatus('error', results, error.message);
                this.showAutoPullProgress(`\u274c Error: ${error.message}`, true, true);
            }
        },

        async pullSingleResource(resource) {
            const itemClass = `item${145 + resource.index}`;
            const heroItem = document.querySelector(`.heroItem .item.${itemClass}`)?.closest('.heroItem');
            if (!heroItem) return false;
            heroItem.click();
            const dialog = await Utils.waitForElement('.heroConsumablesPopup', document, 5000);
            if (!dialog) return false;
            await Utils.delay(300);

            const amountInput = dialog.querySelector('input[inputmode="numeric"], input[type="text"]');
            if (amountInput) {
                const currentValue = parseInt(amountInput.value) || 0;
                const countEl = dialog.querySelector('.heroItem .count');
                const available = countEl ? Utils.parseNumber(countEl.textContent) : 0;
                const fillAmount = Math.min(resource.amount, available);
                if (currentValue !== fillAmount) { Utils.setInputValue(amountInput, fillAmount); await Utils.delay(100); }
            }

            const transferBtn = dialog.querySelector('button.green:not(.grey), .buttonsWrapper button.green');
            if (!transferBtn) {
                const cancelBtn = dialog.querySelector('button.grey');
                if (cancelBtn) cancelBtn.click();
                return false;
            }
            transferBtn.click();
            await Utils.delay(500);
            if (document.querySelector('.heroConsumablesPopup')) await Utils.delay(1000);
            return true;
        },

        showAutoPullProgress(message, isComplete = false, isError = false) {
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

        /**
         * Show floating indicator on the hero page.
         * The Dismiss button clears all stored autofill values so
         * nothing gets pre-filled into hero pull dialogs.
         */
        showAutoFillIndicator() {
            const amounts = PullDialogObserver.loadNeededAmounts();
            if (!amounts) return;

            const neededList = [];
            for (let i = 0; i < 4; i++) {
                if (amounts[i] > 0) neededList.push({ name: RESOURCE_NAMES[i], icon: RESOURCE_ICONS[i], amount: amounts[i] });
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

            // Dismiss: clear ALL stored autofill data and remove the indicator
            document.querySelector('#npc-helper-close-indicator').addEventListener('click', () => {
                localStorage.removeItem(PullDialogObserver.STORAGE_KEY);
                localStorage.removeItem('npcHelper_autoPull');
                log.info('Dismiss: cleared stored needed amounts and autofill data');
                indicator.remove();
            });
        },

        cacheInventory() {
            const inventory = ResourceParser.parseHeroInventory();
            const hasItems = Object.values(inventory).some(inv => inv.amount > 0);
            if (hasItems) {
                const cacheData = { timestamp: Date.now(), inventory: {} };
                for (let i = 0; i < 4; i++) {
                    cacheData.inventory[i] = { amount: inventory[i].amount, dataId: inventory[i].dataId, placeId: inventory[i].placeId };
                }
                try { sessionStorage.setItem('npcHelper_heroInventory', JSON.stringify(cacheData)); } catch (e) {}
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
        }
    };

    // ===========================================
    // NPC DIALOG OBSERVER
    // ===========================================
    const NPCObserver = {
        observer: null,

        start() {
            this.observer = new MutationObserver((mutations) => {
                for (const mutation of mutations) {
                    for (const node of mutation.addedNodes) {
                        if (node.nodeType === Node.ELEMENT_NODE) this.checkNode(node);
                    }
                }
            });
            this.observer.observe(document.body, { childList: true, subtree: true });
            this.checkNode(document.body);
        },

        checkNode(node) {
            const npc = node.querySelector?.('#npc') ||
                        (node.id === 'npc' ? node : null) ||
                        node.querySelector?.('.exchangeResources');
            if (npc && !document.querySelector('#npc-helper-ui')) {
                log.info('NPC Exchange dialog detected');
                PullDialogObserver.start();
                PullDialogObserver.updateNeededAmounts();
                this.watchDesiredInputs();
                setTimeout(() => UIManager.createUI(), 100);
            }
        },

        watchDesiredInputs() {
            let debounceTimer = null;
            const onDesiredChange = () => {
                PullDialogObserver.updateNeededAmounts();
                UIManager.customAmounts = {};
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(() => UIManager.refresh(), 300);
            };
            for (let i = 0; i < 4; i++) {
                const input = document.querySelector(`input[name="desired${i}"]`);
                if (input) {
                    input.addEventListener('change', onDesiredChange);
                    input.addEventListener('keyup', onDesiredChange);
                }
            }
        },

        stop() { this.observer?.disconnect(); }
    };

    // ===========================================
    // KEYBOARD SHORTCUTS
    // ===========================================
    document.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'p') {
            e.preventDefault();
            if (document.querySelector('#npc-helper-ui')) UIManager.executePull();
        }
    });

    // ===========================================
    // INITIALIZATION
    // ===========================================
    function init() {
        log.info('Travian NPC Resource Helper v2.0 initialized');
        HeroPageObserver.init();
        NPCObserver.start();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.TravianNPCHelper = {
        ResourceParser, PullExecutor, PullDialogObserver, HeroPageObserver,
        UIManager, TroopCalculator, CONFIG, Utils, TROOP_DATA
    };

})();
