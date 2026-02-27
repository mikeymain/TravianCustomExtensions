/**
 * Travian NPC Resource Helper - Resource Parser
 */
/* global NPC */

NPC.ResourceParser = {
    _cachedInventory: null,

    parseNPCDialog() {
        const data = { current: {}, desired: {}, diffs: {}, needed: {}, total: 0 };

        for (let i = 0; i < 4; i++) {
            const orgEl = document.querySelector(`#org${i}`);
            data.current[i] = NPC.Utils.parseNumber(orgEl?.textContent);

            const desiredInput = document.querySelector(`input[name="desired${i}"]`);
            data.desired[i] = NPC.Utils.parseNumber(desiredInput?.value);

            const diffEl = document.querySelector(`#diff${i}`);
            const diffText = diffEl?.textContent?.trim() || '0';
            data.diffs[i] = diffText;

            if (diffText.startsWith('+')) {
                data.needed[i] = parseInt(diffText.substring(1).replace(/\D/g, ''), 10) || 0;
            } else {
                data.needed[i] = 0;
            }

            data.total += data.current[i];
        }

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
            for (const [itemClass, info] of Object.entries(NPC.RESOURCE_ITEM_MAP)) {
                if (itemDiv.classList.contains(itemClass)) {
                    const countEl = item.querySelector('.count');
                    inventory[info.index] = {
                        amount: NPC.Utils.parseNumber(countEl?.textContent),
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
        NPC.log.info('Fetching hero inventory via AJAX...');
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
                const inventory = this._parseInventoryFromDoc(doc);
                const hasItems = Object.values(inventory).some(inv => inv.amount > 0);
                if (hasItems) { NPC.log.success(`Found inventory via ${endpoint}`); return inventory; }
            } catch (error) { NPC.log.debug(`Endpoint ${endpoint} failed:`, error.message); }
        }

        const scriptInventory = this._findInventoryInScripts();
        if (scriptInventory) return scriptInventory;

        NPC.log.error('Could not fetch hero inventory from any endpoint');
        return null;
    },

    _parseInventoryFromDoc(doc) {
        const inventory = {};
        for (let i = 0; i < 4; i++) inventory[i] = { amount: 0, element: null, dataId: null, placeId: null };

        const heroItems = doc.querySelectorAll('.heroItem.consumable, .heroItem[data-tier="consumable"], .heroItem');
        heroItems.forEach(item => {
            const itemDiv = item.querySelector('.item');
            if (!itemDiv) return;
            for (const [itemClass, info] of Object.entries(NPC.RESOURCE_ITEM_MAP)) {
                if (itemDiv.classList.contains(itemClass)) {
                    const countEl = item.querySelector('.count');
                    inventory[info.index] = { amount: NPC.Utils.parseNumber(countEl?.textContent), element: null, dataId: item.dataset.id, placeId: item.dataset.placeid };
                    break;
                }
            }
        });
        return inventory;
    },

    _findInventoryInScripts() {
        const inventory = {};
        for (let i = 0; i < 4; i++) inventory[i] = { amount: 0, element: null, dataId: null, placeId: null };

        const scripts = document.querySelectorAll('script:not([src])');
        const resourcePatterns = [
            /["']?item145["']?\s*[,:]\s*(\d+)/i,
            /["']?item146["']?\s*[,:]\s*(\d+)/i,
            /["']?item147["']?\s*[,:]\s*(\d+)/i,
            /["']?item148["']?\s*[,:]\s*(\d+)/i,
        ];
        for (const script of scripts) {
            const content = script.textContent;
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
                        const inventory = this._parseInventoryFromDoc(doc);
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
            const cachedInventory = NPC.HeroPageObserver.getCachedInventory();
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
                    index: i, name: NPC.RESOURCE_NAMES[i], icon: NPC.RESOURCE_ICONS[i],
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
