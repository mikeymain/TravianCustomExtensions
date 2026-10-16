const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "../../extensions/NextSettlementCalc");
function event() {
	const listeners = [];
	return {
		addListener(fn) {
			listeners.push(fn);
		},
		emit(...args) {
			return listeners.map((fn) => fn(...args));
		},
		listeners,
	};
}
async function worker(initial = {}, options = {}) {
	const data = structuredClone(initial);
	const notifications = new Map();
	const messages = [];
	const offscreen = { open: false, playing: false, created: [] };
	const timers = options.alarms || new Map();
	const chrome = {
		storage: {
			onChanged: event(),
			local: {
				async get(keys) {
					return structuredClone(
						keys == null
							? data
							: Object.fromEntries(
									(Array.isArray(keys) ? keys : [keys])
										.filter((k) => k in data)
										.map((k) => [k, data[k]]),
								),
					);
				},
				async set(items) {
					const changes = {};
					for (const [key, value] of Object.entries(items)) {
						changes[key] = {
							oldValue: data[key],
							newValue: structuredClone(value),
						};
						data[key] = structuredClone(value);
					}
					chrome.storage.onChanged.emit(changes, "local");
				},
			},
		},
		runtime: {
			id: "test",
			onMessage: event(),
			onInstalled: event(),
			onStartup: event(),
			async getContexts({ contextTypes }) {
				return contextTypes.includes("OFFSCREEN_DOCUMENT") && offscreen.open
					? [{ contextType: "OFFSCREEN_DOCUMENT" }]
					: [];
			},
			async sendMessage(message) {
				messages.push({ runtime: true, ...message });
				if (message.target !== "nsc-offscreen" || !offscreen.open)
					throw new Error("Receiving end does not exist.");
				offscreen.playing = true;
				return { played: true };
			},
		},
		offscreen: {
			async createDocument(info) {
				if (offscreen.open) throw new Error("Only a single offscreen document");
				offscreen.open = true;
				offscreen.created.push(info);
			},
			async closeDocument() {
				if (!offscreen.open) throw new Error("No current offscreen document");
				offscreen.open = false;
				offscreen.playing = false;
			},
		},
		alarms: {
			onAlarm: event(),
			async get(name) {
				return timers.get(name);
			},
			async create(name, info) {
				timers.set(name, info);
			},
			async clear(name) {
				return timers.delete(name);
			},
		},
		tabs: {
			async query(_query, cb) {
				const tabs = options.tabs || [];
				if (cb) cb(tabs);
				return tabs;
			},
			async sendMessage(id, message) {
				messages.push({ id, ...message });
				return options.rescan || { success: false };
			},
		},
		notifications: {
			onClicked: event(),
			onButtonClicked: event(),
			onClosed: event(),
			async create(id, info) {
				notifications.set(id, info);
			},
			async clear(id) {
				notifications.delete(id);
			},
		},
		action: { async setBadgeText() {}, async setBadgeBackgroundColor() {} },
	};
	const context = vm.createContext({
		chrome,
		URL,
		console,
		AbortController,
		AbortSignal,
		setTimeout,
		clearTimeout,
		fetch: options.fetch || (async () => ({ ok: false })),
		Date,
	});
	context.importScripts = (...files) =>
		files.forEach((file) =>
			vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, {
				filename: file,
			}),
		);
	vm.runInContext(
		fs.readFileSync(path.join(root, "background.js"), "utf8"),
		context,
		{ filename: "background.js" },
	);
	const flush = async () => {
		for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
	};
	const send = (message, sender = { id: "test" }) =>
		new Promise((resolve) => {
			const handled = chrome.runtime.onMessage
				.emit(message, sender, resolve)
				.some(Boolean);
			if (!handled) resolve(undefined);
		});
	await flush();
	return {
		data,
		chrome,
		notifications,
		messages,
		offscreen,
		context,
		flush,
		send,
		timers,
	};
}
module.exports = { worker };
