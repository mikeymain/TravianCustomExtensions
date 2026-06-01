// farm_adder.js
//
// Runs on Travian karte.php tile pages that THIS extension opened (marked with
// the #flpfarm hash). When the "auto-add to farm list" setting is on, it walks
// the game's native "Add to farm list" dialog — open → pick the user's chosen
// list → Save — then asks the background to close the tab.
//
// Only acts on our own marked tabs, never on normal map browsing.

const api = globalThis.browser ?? chrome; // eslint-disable-line no-undef

// Human-ish jitter: spread a base delay across ±40%-ish so pacing isn't a flat
// signature. Mirrors the timing approach used elsewhere in this extension.
const jitter = (ms) => Math.round(ms * (0.7 + Math.random() * 0.8));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Poll for an element/value until present or timed out. Step is jittered.
function waitFor(getter, timeout = 8000, step = 200) {
	return new Promise((resolve) => {
		const t0 = Date.now();
		const tick = () => {
			let v = null;
			try {
				v = getter();
			} catch (e) {
				void e;
			}
			if (v) return resolve(v);
			if (Date.now() - t0 > timeout) return resolve(null);
			setTimeout(tick, jitter(step));
		};
		tick();
	});
}

// Move-then-press sequence before the real click, with a randomized point
// inside the element, so the interaction looks pointer-driven rather than
// a bare synthetic .click().
function humanClick(el) {
	const r = el.getBoundingClientRect();
	const x = r.left + r.width * (0.3 + Math.random() * 0.4);
	const y = r.top + r.height * (0.3 + Math.random() * 0.4);
	const opts = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y };
	el.dispatchEvent(new MouseEvent("mouseover", opts));
	el.dispatchEvent(new MouseEvent("mousedown", opts));
	el.dispatchEvent(new MouseEvent("mouseup", opts));
	el.click();
}

// Set a framework-controlled <select> via the native value setter so React/Vue
// pick up the change (a plain .value assignment is swallowed by controlled
// inputs).
function setSelectValue(sel, value) {
	const setter = Object.getOwnPropertyDescriptor(
		Object.getPrototypeOf(sel),
		"value",
	)?.set;
	if (setter) setter.call(sel, value);
	else sel.value = value;
	sel.dispatchEvent(new Event("input", { bubbles: true }));
	sel.dispatchEvent(new Event("change", { bubbles: true }));
}

function finish(status) {
	try {
		api.runtime.sendMessage({ type: "FARM_TAB_DONE", status });
	} catch (e) {
		void e;
	}
}

async function run() {
	if (!location.hash.toLowerCase().includes("flpfarm")) return;

	const cfg = await api.storage.local.get([
		"autoFarmEnabled",
		"autoFarmListId",
		"autoFarmListLabel",
	]);
	if (!cfg.autoFarmEnabled) return;
	const listId = cfg.autoFarmListId ? String(cfg.autoFarmListId) : "";
	const listLabel = String(cfg.autoFarmListLabel || "").trim();
	if (!listId && !listLabel) return finish("no-list-configured");

	// Let the tile-details popup settle after load.
	await wait(jitter(900));

	const trigger = await waitFor(() =>
		[...document.querySelectorAll('a,button,[role="button"]')].find((e) =>
			/add to farm list/i.test(e.textContent || ""),
		),
	);
	if (!trigger) return finish("no-trigger");
	humanClick(trigger);

	const sel = await waitFor(() => document.querySelector('select[name="listId"]'));
	if (!sel) return finish("no-select");
	await wait(jitter(500));

	// Prefer the exact farm-list id (the option value); fall back to the saved
	// label text in case ids ever shift.
	const opt =
		(listId && [...sel.options].find((o) => o.value === listId)) ||
		(listLabel && [...sel.options].find((o) => o.textContent.trim() === listLabel)) ||
		(listLabel &&
			[...sel.options].find((o) =>
				o.textContent.trim().toLowerCase().includes(listLabel.toLowerCase()),
			));
	if (!opt) return finish("list-not-found");
	setSelectValue(sel, opt.value);
	await wait(jitter(700));

	const save = [...document.querySelectorAll("button,a")].find(
		(e) => e.classList?.contains("save") || /^\s*save\s*$/i.test(e.textContent || ""),
	);
	if (!save) return finish("no-save");
	humanClick(save);

	await wait(jitter(1300));
	finish("ok");
}

run();
