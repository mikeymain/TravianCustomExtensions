/**
 * hero-sync.js — Auto-fetch hero stats via hidden iframe
 */

// ==========================================
// 4.5. AUTO-SYNC HERO STATS (IFRAME STRATEGY)
// ==========================================
async function syncHeroStats() {
    const syncBtn = document.getElementById('oh-sync-hero');
    if (syncBtn) {
        syncBtn.innerText = "🔄 Syncing...";
        syncBtn.disabled = true;
    }

    // Clean up any lingering iframe from a past attempt
    let iframe = document.getElementById('oh-hero-iframe');
    if (iframe) document.body.removeChild(iframe);

    try {
        // Invisible Iframe to bypass anti-bot, fetch CORS, and Cloudflare protections
        iframe = document.createElement('iframe');
        iframe.id = 'oh-hero-iframe';
        iframe.style.display = 'none';
        iframe.src = '/hero/attributes';

        const loadPromise = new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("Timeout loading hero page.")), 15000);

            iframe.onload = () => {
                clearTimeout(timer);
                resolve();
            };

            iframe.onerror = () => {
                clearTimeout(timer);
                reject(new Error("Browser blocked the hidden iframe."));
            };
        });

        document.body.appendChild(iframe);
        await loadPromise;

        // Give Travian's React Engine 800ms to paint the stats into the DOM
        await sleep(800);

        // Pull the document natively from the hidden window
        const doc = iframe.contentDocument || iframe.contentWindow.document;
        let dataFound = false;

        // 1. Extract Health
        const healthIcon = doc.querySelector('.attributeHealth_medium');
        if (healthIcon) {
            let el = healthIcon.parentElement.nextElementSibling;
            while(el) {
                if (el.classList.contains('value')) {
                    const hp = parseInt(el.innerText.replace(/\D/g, ''));
                    if (!isNaN(hp)) {
                        // Subtracts 5 HP for a safety buffer, ensuring it doesn't drop below 1
                        document.getElementById('oh-max-hp').value = Math.max(1, hp - 8);
                        dataFound = true;
                    }
                    break;
                }
                el = el.nextElementSibling;
            }
        }

        // 2. Extract Speed
        const speedIcon = doc.querySelector('.attributeSpeed_medium');
        if (speedIcon) {
            let el = speedIcon.parentElement.nextElementSibling;
            if (el && el.classList.contains('speedValue')) {
                const spd = parseInt(el.innerText.replace(/\D/g, ''));
                if (!isNaN(spd)) {
                    document.getElementById('oh-speed').value = spd;
                    dataFound = true;
                }
            }
        }

        // 3. Extract Fighting Strength (Hero Offense)
        const strIcon = doc.querySelector('.attributeStrength_medium');
        if (strIcon) {
            let el = strIcon.parentElement.nextElementSibling;
            while(el) {
                if (el.classList.contains('inputRatio')) {
                    const denom = el.querySelector('.denominator .value');
                    if (denom) {
                        const off = parseInt(denom.innerText.replace(/\D/g, ''));
                        if (!isNaN(off)) {
                            document.getElementById('oh-hero-off').value = off;
                            dataFound = true;
                        }
                    }
                    break;
                }
                el = el.nextElementSibling;
            }
        }

        // 4. Extract Damage Reduction
        const benefits = doc.querySelectorAll('.heroEquipmentBenefits .benefit');
        let foundDmgRed = false;
        benefits.forEach(b => {
            const text = b.innerText.toLowerCase();
            if (text.includes('damage reduction')) {
                const dmg = parseInt(text.replace(/\D/g, ''));
                if (!isNaN(dmg)) {
                    document.getElementById('oh-dmg-red').value = dmg;
                    foundDmgRed = true;
                    dataFound = true;
                }
            }
        });
        if (!foundDmgRed) document.getElementById('oh-dmg-red').value = 0;

        if (!dataFound) {
            throw new Error("Stats not found. Page might still be loading or DOM layout changed.");
        }

        saveSettings();
        renderResults();

        if (syncBtn) {
            syncBtn.innerText = "✅ Synced!";
            syncBtn.title = "Successfully synced from hidden iframe";
            setTimeout(() => {
                syncBtn.innerText = "🔄 Auto-Fetch";
                syncBtn.disabled = false;
            }, 2000);
        }

    } catch (error) {
        console.error("[OH] Hero Sync Error:", error.message);
        if (syncBtn) {
            syncBtn.innerText = "❌ Sync Failed";
            syncBtn.title = error.message; // Hover to see the error message
            setTimeout(() => {
                syncBtn.innerText = "🔄 Auto-Fetch";
                syncBtn.disabled = false;
            }, 3000);
        }
    } finally {
        // Always safely remove the invisible iframe so we don't hog memory
        if (iframe && iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
        }
    }
}
