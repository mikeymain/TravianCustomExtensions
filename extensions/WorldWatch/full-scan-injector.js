// Runs in the MAIN world. Learns the game's map/position request shape from
// the first natural call, then executes programmatic tile requests on demand.
(() => {
	"use strict";
	if (location.hostname === "ts1.x1.europe.travian.com") return;
	if (!["/map", "/karte.php"].includes(location.pathname)) return;

	const origin = location.origin;
	let learned = null; // { data template, success/error style or thenable }
	let busy = false;

	// Learn from the first game-initiated map/position call.
	function learn(endpoint, opts) {
		if (learned || typeof endpoint !== "string" || endpoint.indexOf("map/position") === -1) return;
		if (!opts || typeof opts !== "object" || !opts.data) return;
		learned = { data: { ...opts.data }, usesCallback: typeof opts.success === "function" };
	}

	function wrapApi() {
		if (!window.Travian || typeof window.Travian.api !== "function") return false;
		const orig = Travian.api;
		const origStr = Function.prototype.toString.bind(orig);
		Travian.api = new Proxy(orig, {
			apply(target, thisArg, args) {
				learn(args[0], args[1]);
				return target.apply(thisArg, args);
			},
			get(target, prop) {
				if (prop === "toString" || prop === "toSource") return origStr;
				return Reflect.get(target, prop);
			},
		});
		return true;
	}

	if (!wrapApi()) {
		const obs = new MutationObserver(() => { if (wrapApi()) obs.disconnect(); });
		obs.observe(document.documentElement, { childList: true, subtree: true });
		setTimeout(() => obs.disconnect(), 20000);
	}

	// Execute a single tile request. Returns a promise resolving to the raw response.
	function fetchChunk(x, y) {
		return new Promise((resolve, reject) => {
			if (!learned || typeof Travian?.api !== "function") {
				reject(new Error("Travian.api not available"));
				return;
			}
			const data = { ...learned.data, x, y };
			const timer = setTimeout(() => reject(new Error("timeout")), 12000);
			const done = (result) => { clearTimeout(timer); resolve(result); };
			const fail = (err) => { clearTimeout(timer); reject(err); };

			try {
				const result = Travian.api("map/position", {
					data,
					success(response) { done(response); },
					error(err) { fail(err || new Error("API error")); },
				});
				// Some versions return a thenable instead of using callbacks.
				if (result && typeof result.then === "function") {
					result.then(done, fail);
				}
			} catch (err) {
				fail(err);
			}
		});
	}

	// Listen for scan commands from the isolated world.
	window.addEventListener("message", (event) => {
		if (event.source !== window || event.origin !== origin) return;
		const msg = event.data;
		if (!msg || typeof msg !== "object") return;

		if (msg.type === "ww-fullscan-request") {
			const { x, y, id } = msg;
			if (busy) {
				window.postMessage({ type: "ww-fullscan-response", id, error: "busy" }, origin);
				return;
			}
			if (!learned) {
				window.postMessage({ type: "ww-fullscan-response", id, error: "not-ready" }, origin);
				return;
			}
			busy = true;
			fetchChunk(x, y).then(
				(data) => {
					busy = false;
					window.postMessage({ type: "ww-fullscan-response", id, data: JSON.stringify(data) }, origin);
				},
				(err) => {
					busy = false;
					window.postMessage({ type: "ww-fullscan-response", id, error: err.message || "unknown" }, origin);
				},
			);
		}

		if (msg.type === "ww-fullscan-ready-query") {
			window.postMessage({ type: "ww-fullscan-ready", ready: Boolean(learned) }, origin);
		}
	});
})();
