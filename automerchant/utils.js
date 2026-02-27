/**
 * Travian NPC Resource Helper - Utilities & Logger
 */
/* global NPC */

NPC.log = {
    debug: (...args) => NPC.CONFIG.DEBUG && console.log('%c[NPC Helper]', 'color: #888', ...args),
    info: (...args) => console.info('%c[NPC Helper]', 'color: #2196F3', ...args),
    success: (...args) => console.log('%c[NPC Helper]', 'color: #4CAF50', ...args),
    warn: (...args) => console.warn('%c[NPC Helper]', 'color: #FF9800', ...args),
    error: (...args) => console.error('%c[NPC Helper]', 'color: #F44336', ...args)
};

NPC.Utils = {
    delay: (ms) => new Promise(resolve => setTimeout(resolve, ms)),

    parseNumber: (str) => {
        if (!str) return 0;
        return parseInt(String(str).replace(/[^\d-]/g, ''), 10) || 0;
    },

    formatNumber: (num) => num.toLocaleString(),

    waitForElement: (selector, parent = document, timeout = NPC.CONFIG.MAX_WAIT_TIME) => {
        return new Promise((resolve) => {
            const existing = parent.querySelector(selector);
            if (existing) { resolve(existing); return; }
            const startTime = Date.now();
            const interval = setInterval(() => {
                const element = parent.querySelector(selector);
                if (element) { clearInterval(interval); resolve(element); }
                else if (Date.now() - startTime > timeout) { clearInterval(interval); resolve(null); }
            }, NPC.CONFIG.DIALOG_CHECK_INTERVAL);
        });
    },

    waitForElementRemoval: (element, timeout = NPC.CONFIG.MAX_WAIT_TIME) => {
        return new Promise((resolve) => {
            const startTime = Date.now();
            const interval = setInterval(() => {
                if (!document.contains(element) || !element.offsetParent) { clearInterval(interval); resolve(true); }
                else if (Date.now() - startTime > timeout) { clearInterval(interval); resolve(false); }
            }, NPC.CONFIG.DIALOG_CHECK_INTERVAL);
        });
    },

    /** Returns an inline HTML string for a Travian unit icon sprite. */
    unitIcon: (unitClass) => `<i class="unit ${unitClass}"></i>`,

    setInputValue: (input, value) => {
        input.focus();
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype, 'value'
        ).set;
        nativeInputValueSetter.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
        input.blur();
    }
};
