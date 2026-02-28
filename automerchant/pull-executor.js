/**
 * Travian NPC Resource Helper - Pull Executor
 */
/* global NPC */

NPC.PullExecutor = {
    isRunning: false,

    async executePlan(plan, onProgress) {
        if (this.isRunning) return { success: false, reason: 'busy' };
        if (plan.length === 0) return { success: true, results: [] };
        this.isRunning = true;
        const results = [];

        try {
            const firstItem = plan.find(item => item.element);
            if (firstItem?.element) {
                let success = false;
                let attempts = 0;
                while (!success && attempts < NPC.CONFIG.RETRY_ATTEMPTS) {
                    attempts++;
                    try {
                        success = await this._pullResourceUnified(plan, onProgress);
                    } catch (err) {
                        NPC.log.debug(`Unified pull attempt ${attempts} failed:`, err.message);
                        if (attempts < NPC.CONFIG.RETRY_ATTEMPTS) await NPC.Utils.delay(NPC.CONFIG.RETRY_DELAY_MS);
                    }
                }
                plan.forEach(item => results.push({ ...item, success, attempts }));
            } else {
                for (let i = 0; i < plan.length; i++) {
                    const item = plan[i];
                    onProgress?.({ phase: 'pulling', current: i + 1, total: plan.length, item });

                    let success = false;
                    let attempts = 0;
                    while (!success && attempts < NPC.CONFIG.RETRY_ATTEMPTS) {
                        attempts++;
                        try {
                            success = await this._pullResourceAjax(item);
                        } catch (err) {
                            if (attempts < NPC.CONFIG.RETRY_ATTEMPTS) await NPC.Utils.delay(NPC.CONFIG.RETRY_DELAY_MS);
                        }
                    }
                    results.push({ ...item, success, attempts });
                    if (i < plan.length - 1) await NPC.Utils.delay(NPC.CONFIG.PULL_DELAY_MS);
                }
            }
            onProgress?.({ phase: 'complete', results });
            return { success: true, results };
        } finally { this.isRunning = false; }
    },

    async _pullResourceAjax(item) {
        const formData = new FormData();
        formData.append('id', item.dataId);
        formData.append('placeId', item.placeId);
        formData.append('amount', item.pullAmount);

        const response = await fetch('/hero.php?ajaxToken=' + this._getAjaxToken(), {
            method: 'POST', credentials: 'same-origin',
            headers: { 'X-Requested-With': 'XMLHttpRequest' },
            body: formData
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = await response.text();
        if (result.includes('error') || result.includes('Error')) throw new Error('Server returned error');
        return true;
    },

    _getAjaxToken() {
        const scripts = document.querySelectorAll('script');
        for (const script of scripts) {
            const match = script.textContent.match(/ajaxToken['":\s]+['"]([^'"]+)['"]/);
            if (match) return match[1];
        }
        if (typeof window.ajaxToken !== 'undefined') return window.ajaxToken;
        return '';
    },

    async _pullResourceUnified(plan, onProgress) {
        const firstItem = plan.find(item => item.element);
        if (!firstItem?.element) throw new Error('No inventory element');
        firstItem.element.click();

        const dialog = await NPC.Utils.waitForElement('.resourceTransferDialog');
        if (!dialog) throw new Error('Pull dialog did not appear');
        await NPC.Utils.delay(350);

        const resourceRows = dialog.querySelectorAll('.resourceRow');
        for (let i = 0; i < plan.length; i++) {
            const item = plan[i];
            onProgress?.({ phase: 'pulling', current: i + 1, total: plan.length, item });

            const row = resourceRows[item.index];
            if (row) {
                await this.setTransferViaRow(row, item.pullAmount);
                await NPC.Utils.delay(200);
            }
        }

        await NPC.Utils.delay(350);
        const transferBtn = dialog.querySelector('.actionButton button.green:last-child');
        if (!transferBtn) { await this._closeDialog(dialog); throw new Error('Transfer button not found'); }
        transferBtn.click();

        await NPC.Utils.waitForElementRemoval(dialog);
        return true;
    },

    async _closeDialog(dialog) {
        const cancelBtn = dialog.querySelector('.dialogCancelButton');
        if (cancelBtn) { cancelBtn.click(); await NPC.Utils.delay(300); }
    },

    async setTransferViaRow(row, desiredAmount) {
        const amountInput = row.querySelector('input');
        if (!amountInput) return 0;

        // Get the max amount directly from the text instead of clicking the max button
        let maxAmount = 0;
        const countEl = row.querySelector('.heroItem .count');
        if (countEl) {
            maxAmount = NPC.Utils.parseNumber(countEl.textContent);
        } else {
            maxAmount = 999; // Fallback just in case
        }

        // Calculate the actual amount we can pull
        const fillAmount = Math.min(desiredAmount, maxAmount);
        
        if (fillAmount <= 0) return 0;

        // Directly set the exact value using your existing utility, bypassing the progress bar clicks
        NPC.Utils.setInputValue(amountInput, fillAmount);
        
        // Give the game's internal scripts a tiny fraction of a second to catch up
        await NPC.Utils.delay(650); 
        
        return fillAmount;
    }
};
