// Learn the farm list Start API format via chrome.webRequest.
// The content script lets the first Start click through and messages
// 'qol_start_learn'. We watch the resulting POST, extract the endpoint
// and payload structure, and store it for subsequent intercepts.
(function () {
	const FORMAT_KEY = 'travianQoL.startApiFormat';
	let learning = false;

	TravianQoL.bg.on('qol_start_learn', () => {
		learning = true;
		setTimeout(() => { learning = false; }, 10000);
		return { ok: true };
	});

	if (!chrome.webRequest) return;

	const TRAVIAN_URLS = [
		'*://*.travian.com/*', '*://*.travian.de/*', '*://*.travian.co.uk/*',
		'*://*.travian.us/*', '*://*.travian.net/*', '*://*.travian.fr/*',
		'*://*.travian.it/*', '*://*.travian.cz/*', '*://*.travian.pl/*',
		'*://*.travian.ru/*', '*://*.travian.tr/*', '*://*.travian.ae/*',
	];

	chrome.webRequest.onBeforeRequest.addListener(
		(details) => {
			if (!learning) return;
			if (details.method !== 'POST') return;
			if (!details.requestBody?.raw?.length) return;

			const decoder = new TextDecoder();
			let bodyText;
			try {
				bodyText = details.requestBody.raw
					.map((r) => decoder.decode(new Uint8Array(r.bytes)))
					.join('');
			} catch { return; }

			let body;
			try { body = JSON.parse(bodyText); } catch { return; }

			const arrayFields = Object.entries(body).filter(
				([, v]) =>
					Array.isArray(v) &&
					v.length > 0 &&
					v.every((id) => typeof id === 'number' || /^\d+$/.test(String(id))),
			);
			if (arrayFields.length === 0) return;

			const format = {
				url: details.url,
				bodyTemplate: { ...body },
				slotIdField: arrayFields[0][0],
			};
			delete format.bodyTemplate[format.slotIdField];

			const idFields = Object.entries(body).filter(
				([k, v]) =>
					/list|farm/i.test(k) &&
					(typeof v === 'number' || /^\d+$/.test(String(v))),
			);
			if (idFields.length) {
				format.listIdField = idFields[0][0];
				delete format.bodyTemplate[format.listIdField];
			}

			chrome.storage.local.set({ [FORMAT_KEY]: format });
			learning = false;
		},
		{ urls: TRAVIAN_URLS },
		['requestBody'],
	);
})();
