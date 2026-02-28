/**
 * bridge.js — Network interceptor injection and message listener
 */

// ==========================================
// 2. NETWORK INTERCEPTOR & BRIDGE
// ==========================================
function injectBridge() {
    const script = document.createElement('script');
    script.textContent = `
    (function() {
        const originalOpen = XMLHttpRequest.prototype.open;
        const originalSend = XMLHttpRequest.prototype.send;

        XMLHttpRequest.prototype.open = function(method, url) {
            this._url = url;
            return originalOpen.apply(this, arguments);
        };

        XMLHttpRequest.prototype.send = function(body) {
            if (this._url && (this._url.includes('mapPosition') || this._url.includes('map/position'))) {
                window.postMessage({
                    type: 'OH_BLUEPRINT_CAPTURE',
                    data: { url: this._url, bodySample: body, timestamp: Date.now() }
                }, '*');
            }
            return originalSend.apply(this, arguments);
        };

        window.addEventListener('message', function(e) {
            if (e.data && e.data.type === 'OH_CMD' && e.data.action === 'move') {
                try {
                    const map = window.Travian.Game.Map;
                    const x = parseInt(e.data.x);
                    const y = parseInt(e.data.y);

                    if (e.data.force) {
                        map.loading = false;
                        if (map.updater) map.updater.loading = false;
                    }

                    if (map.loading && !e.data.force) {
                        window.postMessage({ type: 'OH_ACK', status: 'BUSY' }, '*');
                        return;
                    }

                    if (typeof map.moveTo === 'function') map.moveTo(x, y);
                    else if (typeof map.setPosition === 'function') map.setPosition(x, y);

                    window.postMessage({ type: 'OH_ACK', status: 'OK' }, '*');
                } catch(err) {
                    window.postMessage({ type: 'OH_ACK', status: 'ERROR' }, '*');
                }
            }
        });
    })();
    `;
    (document.head || document.documentElement).appendChild(script);
    script.remove();
}

window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'OH_BLUEPRINT_CAPTURE') {
        requestBlueprint = e.data.data;
        if (!isScanning) {
            const startBtn = document.getElementById('oh-start-btn');
            if(startBtn) {
                startBtn.disabled = false;
                startBtn.innerText = "Start Scan";
                document.getElementById('oh-status').innerText = "✅ Blueprint Ready.";
            }
        }
    }
    if (e.data && e.data.type === 'OH_ACK') {
        mapState = e.data.status;
    }
});
