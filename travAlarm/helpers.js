/**
 * TRAVIAN WATCHMAN PRO - HELPER FUNCTIONS
 */

function parseSmartDuration(input) {
    if (!input) return null;
    let str = input.toString().trim();

    // Handle 12h clock: "10pm", "10:30pm", "10am", "10:30am"
    const ampmMatch = str.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i);
    if (ampmMatch) {
        let hours = parseInt(ampmMatch[1], 10);
        const minutes = ampmMatch[2] ? parseInt(ampmMatch[2], 10) : 0;
        const period = ampmMatch[3].toLowerCase();
        if (period === 'pm' && hours !== 12) hours += 12;
        if (period === 'am' && hours === 12) hours = 0;
        const targetDate = new Date();
        targetDate.setHours(hours, minutes, 0, 0);
        if (targetDate.getTime() <= Date.now()) targetDate.setDate(targetDate.getDate() + 1);
        return targetDate.getTime() - Date.now();
    }

    if (str.includes(':') || str.includes('.')) {
        let parts = str.replace(/\./g, ':').split(':').map(n => parseInt(n, 10) || 0);
        if (parts.length === 3) return (parts[0] * 3600 * 1000) + (parts[1] * 60 * 1000) + (parts[2] * 1000);
        if (parts.length === 2) return (parts[0] * 60 * 1000) + (parts[1] * 1000);
    }

    const num = parseFloat(str);
    if (!isNaN(num)) return num * 60 * 1000;
    return null;
}

function formatDurationForPrompt(ms) {
    if (ms < 0) return "0";
    const totalSec = Math.floor(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    if (s === 0) return `${m}`;
    return `${m}:${s.toString().padStart(2, '0')}`;
}

function generateSmartBuildingName() {
    const possibleHeaders = [
        document.querySelector('.windowTitle'),
        document.querySelector('#content .titleInHeader'),
        document.querySelector('div.fluidHeading'),
        document.querySelector('h1')
    ];
    const headerNode = possibleHeaders.find(el => el && el.innerText.trim().length > 0);
    let rawName = headerNode ? headerNode.innerText.trim() : "";

    rawName = rawName.replace(/[\t\n]/g, '').trim();

    if (!rawName) return "Reinforcements in";

    if (rawName.toLowerCase().includes('overview')) {
        return "Crop full in";
    }

    const match = rawName.match(/^(.*?)\s(?:Level|Lvl|level)\s*(\d+)$/i);
    if (match) {
        const namePart = match[1].trim();
        const currentLevel = parseInt(match[2], 10);
        return `Queue ${namePart} Level ${currentLevel + 1}`;
    }

    return `Queue ${rawName}`;
}

function calculateDelayFromSmartText(text, node = null) {
    if (node && node.getAttribute('value')) {
        const seconds = parseInt(node.getAttribute('value'), 10);
        if (!isNaN(seconds)) return seconds * 1000;
    }

    if (!text) return null;

    let clean = text.toLowerCase()
                    .replace(/in/g, '')
                    .replace(/hrs\.?/g, '')
                    .replace(/min\.?/g, '')
                    .replace(/sec\.?/g, '')
                    .replace(/,/g, '')
                    .trim();

    const hmsMatch = clean.match(/^(\d{1,2})[:.](\d{1,2})[:.](\d{1,2})$/);
    if (hmsMatch) {
        const h = parseInt(hmsMatch[1], 10);
        const m = parseInt(hmsMatch[2], 10);
        const s = parseInt(hmsMatch[3], 10);
        return (h * 3600 * 1000) + (m * 60 * 1000) + (s * 1000);
    }

    const timeMatch = clean.match(/(\d{1,2}):(\d{2})/);
    const dateMatch = clean.match(/(\d{1,2})\.(\d{2})/);

    if (timeMatch) {
        const now = new Date();
        let targetDate = new Date();

        if (dateMatch) {
            const day = parseInt(dateMatch[1], 10);
            const month = parseInt(dateMatch[2], 10) - 1;
            targetDate.setFullYear(now.getFullYear(), month, day);
        }

        targetDate.setHours(parseInt(timeMatch[1], 10), parseInt(timeMatch[2], 10), 0, 0);

        if (!dateMatch && targetDate.getTime() <= now.getTime()) {
            targetDate.setDate(targetDate.getDate() + 1);
        }
        else if (dateMatch && targetDate.getTime() < (now.getTime() - 86400000)) {
            targetDate.setFullYear(now.getFullYear() + 1);
        }

        return targetDate.getTime() - now.getTime();
    }

    return parseSmartDuration(clean);
}

function getStyledDisplayName(rawName, isRecurring) {
    let cleanName = rawName.replace(/\[[^\]]+\]/g, '').trim();
    cleanName = cleanName.replace(/\s{2,}/g, ' ');

    let displayName = cleanName;

    if (cleanName.includes('|')) {
        const idx = cleanName.indexOf('|');
        const boldPart = cleanName.substring(0, idx);
        const greyPart = cleanName.substring(idx + 1);
        displayName = `${boldPart.trim()}<span style="color: #9ca3af !important; font-weight: normal; margin-left: 5px;">${greyPart.trim()}</span>`;
    } else {
        const parts = cleanName.match(/^(.*?)(\s\(.*?\))(\s#\d+)?$/);
        if (parts) {
            displayName = `${parts[1]}<span style="color: #9ca3af !important; font-weight: normal;">${parts[2]}${parts[3] || ""}</span>`;
        }
    }

    displayName = displayName.replace(serverTag, '').trim();
    displayName = displayName.replace('⚠️', '<span class="danger-icon">⚠️</span>');
    displayName = displayName.replace('🚨', '<span class="danger-icon" style="font-size:1.2em;">🚨</span>');
    if (isRecurring) displayName += ` <span class="recurring-indicator" title="Recurring Alarm">↺</span>`;

    return displayName;
}

function getResourceValue(wrapper, typePrefix) {
    const icon = wrapper.querySelector(`.${typePrefix}, .${typePrefix}Big`);
    if (!icon) return 0;
    let valueSpan = null;
    if (icon.parentElement) {
        valueSpan = icon.parentElement.querySelector('.value');
    }
    if (valueSpan) {
        return parseInt(valueSpan.innerText.replace(/\D/g, '') || "0");
    }
    return 0;
}
