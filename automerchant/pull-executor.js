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

        const fillupBtn = row.querySelector('button.fillup');
        const progressBar = row.querySelector('.progressBar');
        let maxAmount = 0;

        if (fillupBtn) {
            fillupBtn.click();
            await NPC.Utils.delay(250);
            maxAmount = NPC.Utils.parseNumber(amountInput.value);
        }

        if (!maxAmount) {
            const countEl = row.querySelector('.heroItem .count');
            maxAmount = countEl ? NPC.Utils.parseNumber(countEl.textContent) : 999999;
        }

        const fillAmount = Math.min(desiredAmount, maxAmount);
        if (fillAmount <= 0) return 0;
        if (fillAmount >= maxAmount) return maxAmount;

        const barEl = progressBar?.querySelector('.bar');
        if (barEl) {
            const pct = fillAmount / maxAmount;
            const rect = barEl.getBoundingClientRect();
            if (rect.width > 0) {
                const x = rect.left + pct * rect.width;
                const y = rect.top + rect.height / 2;
                const init = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, pointerId: 1 };
                progressBar.dispatchEvent(new PointerEvent('pointerdown', init));
                progressBar.dispatchEvent(new PointerEvent('pointerup', init));
                await NPC.Utils.delay(150);
                const actual = NPC.Utils.parseNumber(amountInput.value);
                if (Math.abs(actual - fillAmount) > 5) NPC.Utils.setInputValue(amountInput, fillAmount);
                return NPC.Utils.parseNumber(amountInput.value);
            }
        }

        NPC.Utils.setInputValue(amountInput, fillAmount);
        return fillAmount;
    }
};
