// Skip Ads (ex-TravianSkipAds, by DUDSS).
// Runs inside the third-party ad iframe (media.oadts.com/.../afv.php) that
// Travian embeds when the builder bonus ad plays. The IIFE that registers
// this feature lives in both the main Travian page's content-script entry
// AND the iframe's content-script entry — but the actual ad-skipping logic
// only does anything inside the iframe. Outside, register() is a no-op
// because the loader (content.js) calls init() and we early-return.
//
// Settings are stored in chrome.storage.local under namespaced `skipAds.*`
// keys (not the legacy unprefixed `enabled`/`debug`/etc. names, which
// were too generic to share with other features).
//
// Compliance note: this script muting + skipping happens entirely inside
// the ad iframe (not a Travian game endpoint), in response to the game's
// own embedded ad player. No Travian game endpoints are touched.
(function () {
	const STORAGE_KEYS = [
		'skipAds.debug',
		'skipAds.minPlaytime',
		'skipAds.videoLookupPollRate',
		'skipAds.videoSkipPollRate',
	];
	const DEFAULTS = {
		'skipAds.debug': false,
		'skipAds.minPlaytime': 0.4,
		'skipAds.videoLookupPollRate': 50,
		'skipAds.videoSkipPollRate': 300,
	};

	let muteObserver = null;

	function isAdIframe() {
		if (window.top === window.self) return false;
		const url = window.location.href;
		return url.includes('media.oadts.com') && url.includes('delivery') && url.includes('afv.php');
	}

	function muteEl(v) {
		v.muted = true;
		v.volume = 0;
	}

	function startMuting() {
		// Mute any current videos immediately, then watch for new ones.
		document.querySelectorAll('video').forEach(muteEl);
		muteObserver = new MutationObserver((mutations) => {
			for (const m of mutations) {
				for (const node of m.addedNodes) {
					if (node.nodeName === 'VIDEO') muteEl(node);
					if (node.querySelectorAll) node.querySelectorAll('video').forEach(muteEl);
				}
			}
		});
		muteObserver.observe(document.documentElement, { childList: true, subtree: true });
	}

	function waitFor(selector, poll) {
		return new Promise((resolve) => {
			(function tick() {
				if (document.querySelector(selector) != null) return resolve();
				setTimeout(tick, poll);
			})();
		});
	}

	function injectSkipScript(settings) {
		// inject.js runs in the page world (not the isolated content-script
		// world), which it needs because it manipulates the <video> element's
		// playback timing directly and must be able to short-circuit any
		// page-side checks. Parameters travel via URL query string.
		const s = document.createElement('script');
		s.src =
			chrome.runtime.getURL('features/skip-ads/inject.js?') +
			new URLSearchParams({
				mt: settings['skipAds.minPlaytime'],
				pl: settings['skipAds.videoLookupPollRate'],
				ps: settings['skipAds.videoSkipPollRate'],
				d: String(!!settings['skipAds.debug']),
			});
		s.onload = function () { this.remove(); };
		(document.head || document.documentElement).appendChild(s);
	}

	window.TravianQoL.register({
		id: 'skip-ads',
		label: 'Skip builder-bonus ads',
		description: 'Auto-mutes and skips the Travian builder bonus video ad. Originally by DUDSS. Settings live in the "Skip Ads" tab.',
		init() {
			// Only do anything inside the ad iframe — outside, init() is a no-op.
			if (!isAdIframe()) return;

			startMuting();

			chrome.storage.local.get(STORAGE_KEYS, (data) => {
				const settings = { ...DEFAULTS, ...data };
				// Wait for the play button to appear, then inject the skipper.
				waitFor('.atg-gima-big-play-button-outer', 50).then(() => {
					injectSkipScript(settings);
				});
			});
		},
		destroy() {
			if (muteObserver) {
				muteObserver.disconnect();
				muteObserver = null;
			}
			// inject.js already runs in the page world and has its own loops —
			// we can't tear those down from here. A page reload of the iframe
			// (i.e. the next time an ad plays) will start fresh without the
			// skipper running.
		},
	});
})();
