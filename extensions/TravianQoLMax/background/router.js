// Service-worker message router, alarm router and offscreen helper.
// One runtime.onMessage listener and one alarms.onAlarm listener for the
// whole extension; modules register handlers instead of adding listeners.
//
//   TravianQoL.bg.on('ns_get_data', async (req, sender) => ({ ok: true }), { feature: 'next-settlement' });
//   TravianQoL.bg.onAlarm('nextSettlement.', (alarm) => { ... });
//   await TravianQoL.bg.offscreen.ensure(['AUDIO_PLAYBACK'], 'reason');
//   TravianQoL.bg.offscreen.send('next-settlement', { type: 'x' });
//
// Message type = request.type || request.action. When opts.feature is set the
// handler only runs while that feature is enabled in the options page.
(function (root) {
	const ns = (root.TravianQoL = root.TravianQoL || {});
	const ENABLED_KEY = 'travianQoL.enabled';
	const handlers = new Map();
	const alarmHandlers = [];

	function isEnabled(id) {
		return new Promise((resolve) => {
			chrome.storage.sync.get([ENABLED_KEY], (res) => {
				resolve(((res && res[ENABLED_KEY]) || {})[id] !== false);
			});
		});
	}

	chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
		if (!request || sender.id !== chrome.runtime.id) return;
		if (request.target === 'offscreen') return; // not for the worker
		const entry = handlers.get(request.type || request.action);
		if (!entry) return;
		Promise.resolve(entry.feature ? isEnabled(entry.feature) : true)
			.then((ok) => (ok ? entry.handler(request, sender) : { ok: false, error: 'disabled' }))
			.then((res) => sendResponse(res))
			.catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
		return true; // async response
	});

	chrome.alarms?.onAlarm.addListener((alarm) => {
		for (const { prefix, handler } of alarmHandlers) {
			if (alarm.name.startsWith(prefix)) handler(alarm);
		}
	});

	const offscreen = {
		url: 'offscreen/offscreen.html',
		// Chrome allows ONE offscreen document per extension: all modules share it.
		async ensure(reasons, justification) {
			if (!chrome.offscreen) throw new Error('offscreen permission missing');
			if (chrome.offscreen.hasDocument && (await chrome.offscreen.hasDocument())) return;
			try {
				await chrome.offscreen.createDocument({ url: offscreen.url, reasons, justification });
			} catch (err) {
				if (!/single|already/i.test(String((err && err.message) || err))) throw err;
			}
		},
		send(feature, message) {
			return chrome.runtime.sendMessage({ ...message, target: 'offscreen', feature });
		},
	};

	ns.bg = {
		isEnabled,
		on(type, handler, opts) {
			if (handlers.has(type)) console.warn('[TravianQoL] duplicate handler for', type);
			handlers.set(type, { handler, feature: (opts && opts.feature) || null });
		},
		onAlarm(prefix, handler) {
			alarmHandlers.push({ prefix, handler });
		},
		offscreen,
	};
})(globalThis);
