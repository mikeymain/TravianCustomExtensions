// WorldWatch dashboard: analysis tables over stored snapshots.
(function () {
	"use strict";
	const api = globalThis.browser ?? chrome; // eslint-disable-line no-undef
	const A = WWAnalysis;
	const $ = (id) => document.getElementById(id);
	const state = { view: "growth", metas: [], cache: new Map(), rows: [], columns: [] };

	const COLUMNS = {
		top10: WWTop10View.columns,
		growth: [
			{ key: "time", label: "Time" },
			{ key: "maxUid", label: "Sign-ups (max uid)" },
			{ key: "signupsDelta", label: "Δ sign-ups" },
			{ key: "accounts", label: "Accounts" },
			{ key: "villages", label: "Villages" },
			{ key: "pop", label: "Pop" },
		],
		spawn: [
			{ key: "quadrant", label: "Quadrant" },
			{ key: "accounts", label: "Accounts" },
			{ key: "minDist", label: "Min dist" },
			{ key: "medianDist", label: "Median dist" },
			{ key: "maxDist", label: "Max dist" },
			{ key: "newestUid", label: "Newest uid" },
			{ key: "examples", label: "Newest spawns" },
		],
		gold: [
			{ key: "player", label: "Player" },
			{ key: "uid", label: "uid" },
			{ key: "alliance", label: "Alliance" },
			{ key: "popBefore", label: "Pop before" },
			{ key: "pop", label: "Pop" },
			{ key: "gain", label: "Gain" },
			{ key: "perHour", label: "Gain/h" },
			{ key: "villages", label: "Villages" },
			{ key: "villagesDelta", label: "Δ villages" },
			{ key: "spawn", label: "Spawn" },
			{ key: "distance", label: "Distance" },
			{ key: "flagText", label: "p99" },
		],
		nearby: [
			{ key: "point", label: "Coordinates" },
			{ key: "distance", label: "Distance" },
			{ key: "player", label: "Player" },
			{ key: "alliance", label: "Alliance" },
			{ key: "tribeName", label: "Tribe" },
			{ key: "pop", label: "Pop" },
			{ key: "popDelta", label: "Δ pop" },
			{ key: "accountPop", label: "Account pop" },
			{ key: "accountGain", label: "Δ account" },
			{ key: "villages", label: "Villages" },
			{ key: "status", label: "Status" },
		],
		alliances: [
			{ key: "tag", label: "Alliance" },
			{ key: "aid", label: "aid" },
			{ key: "members", label: "Members" },
			{ key: "villages", label: "Villages" },
			{ key: "pop", label: "Pop" },
			{ key: "centre", label: "Centre" },
			{ key: "quadrant", label: "Quadrant" },
		],
		croppers: [
			{ key: "point", label: "Coordinates" },
			{ key: "layout", label: "Lumber–Clay–Iron–Crop" },
			{ key: "distance", label: "Distance" },
			{ key: "status", label: "Status" },
			{ key: "potential", label: "Crop potential" },
			{ key: "free", label: "Free when seen" },
			{ key: "coverage", label: "Nearby tiles checked" },
			{ key: "oases", label: "Best observed oases" },
			{ key: "seen", label: "First seen" },
		],
	};

	function fmtTime(t) {
		const d = new Date(t);
		const pad = (n) => String(n).padStart(2, "0");
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
	}

	function setMsg(text, isError) {
		$("msg").textContent = text || "";
		$("msg").classList.toggle("error", Boolean(isError));
	}

	function option(value, text) {
		const o = document.createElement("option");
		o.value = value;
		o.textContent = text;
		return o;
	}

	async function loadSnap(id) {
		if (!state.cache.has(id)) state.cache.set(id, await WWDb.getData(id));
		return state.cache.get(id);
	}

	async function loadHosts() {
		const data = await api.storage.local.get(["wwHosts", "wwCroppers", "wwTop10Hosts"]);
		const hosts = [...new Set([...(Array.isArray(data.wwHosts) ? data.wwHosts : []), ...Object.keys(data.wwCroppers || {}),
			...(Array.isArray(data.wwTop10Hosts) ? data.wwTop10Hosts : [])])];
		const selected = $("host").value;
		$("host").replaceChildren(...hosts.map((h) => option(h, h)));
		if (hosts.includes(selected)) $("host").value = selected;
		if (!hosts.length) setMsg("No worlds watched. Add one in the popup.", true);
		await loadMetas();
	}

	async function loadMetas() {
		const host = $("host").value;
		state.metas = host ? await WWDb.list(host) : [];
		const newestFirst = [...state.metas].reverse();
		const ids = new Set(newestFirst.map((m) => String(m.id)));
		const keepCur = ids.has($("cur").value) && $("cur").dataset.host === host ? $("cur").value : null;
		const keepPrev = ids.has($("prev").value) && $("prev").dataset.host === host ? $("prev").value : null;
		const opts = () => newestFirst.map((m) => option(m.id, `${fmtTime(m.t)} · ${m.maxUid}`));
		$("cur").replaceChildren(...opts());
		$("prev").replaceChildren(...opts());
		$("cur").dataset.host = host;
		$("prev").dataset.host = host;
		if (keepCur) $("cur").value = keepCur;
		if (keepPrev) $("prev").value = keepPrev;
		else if (newestFirst[1]) $("prev").value = newestFirst[1].id;
		await loadOwn(host);
		if (host && !state.metas.length && !["map", "croppers", "top10"].includes(state.view)) setMsg("No snapshots yet.", true);
		else if (host) setMsg("");
		await render();
	}

	// Your villages for this world, read by own-village.js from the game sidebar.
	async function loadOwn(host) {
		const data = await api.storage.local.get("wwOwn");
		const own = (data.wwOwn || {})[host] || null;
		state.own = own;
		const villages = own ? own.villages : [];
		const prev = $("own").value;
		$("own").replaceChildren(...villages.map((v, i) => option(String(i), `${v.name} (${v.x}|${v.y})`)));
		$("own").hidden = $("own-label").hidden = !villages.length;
		if (!villages.length) return;
		const active = villages.findIndex((v) => v.active);
		$("own").value = villages[Number(prev)] && $("own").dataset.host === host ? prev : String(Math.max(0, active));
		$("own").dataset.host = host;
		fillOwnPoint(false);
	}

	// Fills the point inputs with the selected village. Without force, only
	// empty inputs or ones still holding the last automatic value change.
	function fillOwnPoint(force) {
		const v = state.own && state.own.villages[Number($("own").value)];
		if (!v) return;
		const text = `${v.x}|${v.y}`;
		for (const id of ["point", "map-goto", "near-point", "crop-from"]) {
			const input = $(id);
			if (force || !input.value.trim() || input.value === input.dataset.auto) {
				input.value = text;
				input.dataset.auto = text;
			}
		}
	}

	function metaById(id) {
		return state.metas.find((m) => m.id === Number(id));
	}

	const bonus = (value, seen) => seen ? `+${value}%` : "—";
	async function scoredCroppers(host) {
		const oasisKey = `wwOasis:${host}`;
		const data = await api.storage.local.get(["wwCroppers", oasisKey]);
		const observations = data[oasisKey] || {};
		return Object.values(data.wwCroppers?.[host] || {})
			.map((tile) => ({ ...tile, ...WWCroppers.oasisScore(tile, observations) }))
			.sort((a, b) => b.potential - a.potential || b.free - a.free || b.seen - a.seen || b.seenAt - a.seenAt);
	}

	async function compute() {
		const view = state.view;
		if (view === "top10") {
			const host = $("host").value, cur = metaById($("cur").value);
			const key = `wwTop10:${host}`;
			const [data, snap] = await Promise.all([api.storage.local.get(key), cur ? loadSnap(cur.id) : null]);
			return WWTop10View.view(Array.isArray(data[key]) ? data[key] : [], $("top10-list").value, snap, host, cur && fmtTime(cur.t));
		}
		if (view === "croppers") {
			const host = $("host").value, cur = metaById($("cur").value);
			const fromText = $("crop-from").value.trim(), from = A.parsePoint(fromText);
			if (fromText && !from) return { rows: [], summary: "From must be x|y within ±200" };
			const [all, snap, data] = await Promise.all([scoredCroppers(host), cur ? loadSnap(cur.id) : null,
				api.storage.local.get(`wwOasis:${host}`)]);
			const observations = data[`wwOasis:${host}`] || {};
			const settled = new Set(Object.keys(observations).filter((id) => typeof observations[id] === "number" && observations[id] < 0));
			if (snap) for (let i = 0; i < snap.x.length; i++) settled.add(`${snap.x[i]}|${snap.y[i]}`);
			const tiles = WWCroppers.rankTiles(all, {
				sort: $("crop-sort").value, from, maxDistance: Number($("crop-radius").value) || 0,
				minPotential: Number($("crop-min").value), minFree: Number($("crop-min-free").value),
				complete: $("crop-complete").checked, hideSettled: $("crop-hide-settled").checked, settled,
			});
			const rows = tiles.map((tile) => ({
				point: `${tile.x}|${tile.y}`, layout: "1-1-1-15", seen: fmtTime(tile.seenAt),
				distance: tile.distance == null ? "—" : tile.distance.toFixed(1), status: tile.settled ? "Settled" : "Free",
				potential: bonus(tile.potential, tile.seen), free: bonus(tile.free, tile.seen), coverage: `${tile.seen}/${tile.total}`,
				oases: tile.best.map(({ x, y, crop, occupied }) => `${x}|${y} +${crop}% (${occupied ? "occupied" : "free"})`).join(", ") || "—",
				href: `https://${host}/map?x=${tile.x}&y=${tile.y}`,
			}));
			return { rows, summary: `${rows.length} of ${all.length} confirmed 15c ${all.length === 1 ? "tile" : "tiles"}`, mapHref: host ? `https://${host}/map` : "" };
		}
		if (view === "growth") {
			return { rows: A.growth(state.metas).map((r) => ({ ...r, time: fmtTime(r.t) })).reverse(), summary: `Snapshots: ${state.metas.length}` };
		}
		const cur = metaById($("cur").value);
		if (view === "map") {
			const host = $("host").value;
			const top10Key = `wwTop10:${host}`;
			const [snap, crops, top10] = await Promise.all([cur ? loadSnap(cur.id) : null, scoredCroppers(host), api.storage.local.get(top10Key)]);
			const history = Array.isArray(top10[top10Key]) ? top10[top10Key] : [];
			return { rows: [], summary: "", drawMap: () => renderMap(host, cur, snap, crops, history) };
		}
		if (!cur) return { rows: [], summary: "" };
		const snap = await loadSnap(cur.id);
		if (view === "spawn") {
			const count = Math.max(5, Math.min(500, Number($("spawn-count").value) || 40));
			return { rows: A.spawnRing(snap, count), summary: `Sign-ups ${cur.maxUid} · accounts ${cur.accounts}` };
		}
		if (view === "alliances") return { rows: A.topAlliances(snap, 50), summary: "" };
		if (view === "nearby") return computeNearby(cur, snap);
		const prev = metaById($("prev").value);
		if (!prev || prev.id === cur.id) return { rows: [], summary: "Pick two different snapshots." };
		const [older, newer] = prev.t < cur.t ? [prev, cur] : [cur, prev];
		const point = A.parsePoint($("point").value);
		if ($("point").value.trim() && !point) return { rows: [], summary: "Point must be x|y within ±200." };
		const radius = Number($("radius").value);
		const olderSnap = await loadSnap(older.id);
		const newerSnap = await loadSnap(newer.id);
		const pinUid = state.own?.villages?.length ? A.ownerUid(newerSnap, state.own.villages) : null;
		const result = A.goldSuspects(
			{ t: older.t, snap: olderSnap },
			{ t: newer.t, snap: newerSnap },
			{ point, radius: point && radius > 0 ? radius : undefined, pinUid },
		);
		const host = $("host").value;
		let rows = result.rows.map((r) => ({ ...r, flagText: r.flag ? "▲" : "", profileHref: `https://${host}/profile/${r.uid}` }));
		if ($("flagged").checked) rows = rows.filter((r) => r.flag || r.own);
		return { rows, summary: `${result.hours} h · compared ${result.compared} · p99 gain ${result.p99 ?? "–"}` };
	}

	const TRIBES = { 1: "Romans", 2: "Teutons", 3: "Gauls", 6: "Egyptians", 7: "Huns", 8: "Spartans", 9: "Vikings" };
	const DAY_MS = 86_400_000;

	async function computeNearby(cur, snap) {
		const point = A.parsePoint($("near-point").value);
		if (!point) return { rows: [], summary: "Centre must be x|y within ±200." };
		const radius = Math.max(1, Math.min(200, Number($("near-radius").value) || 15));
		const prev = metaById($("prev").value);
		const older = prev && prev.t < cur.t ? prev : null;
		const prevSnap = older ? await loadSnap(older.id) : null;
		const pinUid = state.own?.villages?.length ? A.ownerUid(snap, state.own.villages) : null;
		const host = $("host").value;
		let rows = A.nearby(prevSnap, snap, { point, radius, pinUid }).map((r) => ({
			...r,
			point: `${r.x}|${r.y}`,
			tribeName: TRIBES[r.tribe] || "",
			href: `https://${host}/position_details.php?x=${r.x}&y=${r.y}`,
		}));
		const inactive = rows.filter((r) => !r.own && r.status === "inactive").length;
		const others = rows.filter((r) => !r.own).length;
		if ($("near-inactive").checked) rows = rows.filter((r) => r.own || r.status === "inactive");
		else if ($("near-active").checked) rows = rows.filter((r) => r.own || r.status === "active");
		const hours = older ? Math.round((cur.t - older.t) / 3_600_000) : 0;
		const windowText = !older ? "Pick an older Compare with snapshot for inactives" :
			hours < 24 ? `${hours} h window: pick a snapshot ≥ 24 h older` : `${hours} h window`;
		return { rows, summary: `${others} villages · ${inactive} inactive · ${windowText}` };
	}

	// For Nearby: default Compare with to the newest snapshot at least 24 h older.
	function preferDayOld() {
		const cur = metaById($("cur").value);
		const prev = metaById($("prev").value);
		if (!cur || (prev && cur.t - prev.t >= DAY_MS)) return;
		const pick = [...state.metas].reverse().find((m) => cur.t - m.t >= DAY_MS);
		if (pick) $("prev").value = String(pick.id);
	}

	// Opens tabs one at a time with 1.5–4 s gaps, the same pace as Inactive Opener.
	const OPEN_GAP_MS = [1500, 4000];
	const OPEN_MAX = 100;
	const OPEN_CONFIRM = 25;
	let openRun = 0;

	function stopOpening(text) {
		openRun++;
		$("near-open").hidden = false;
		$("near-stop").hidden = true;
		$("near-progress").textContent = text || "";
	}

	async function openAll() {
		const targets = state.rows.filter((r) => !r.own && r.href);
		const urls = targets.map((r) => r.href).slice(0, OPEN_MAX);
		if (!urls.length) return;
		const extra = targets.length > OPEN_MAX ? ` (first ${OPEN_MAX} of ${targets.length})` : "";
		if (urls.length > OPEN_CONFIRM && !confirm(`Open ${urls.length} tabs${extra}?`)) return;
		const run = ++openRun;
		$("near-open").hidden = true;
		$("near-stop").hidden = false;
		for (let i = 0; i < urls.length; i++) {
			if (run !== openRun) return;
			$("near-progress").textContent = `Opening ${i + 1}/${urls.length}`;
			try {
				await api.tabs.create({ url: urls[i], active: false });
			} catch (err) {
				stopOpening(`Stopped: ${err.message}`);
				return;
			}
			if (i < urls.length - 1) {
				const gap = OPEN_GAP_MS[0] + Math.random() * (OPEN_GAP_MS[1] - OPEN_GAP_MS[0]);
				await new Promise((resolve) => setTimeout(resolve, gap));
			}
		}
		if (run === openRun) stopOpening(`Opened ${urls.length}`);
	}

	let map = null;
	let mapKey = "";

	function mapInstance() {
		if (map) return map;
		map = WWMap.createMap($("map-canvas"), $("map-tip"));
		map.onTileClick(async (tile, background) => {
			const url = `https://${$("host").value}/map?x=${tile.x}&y=${tile.y}`;
			try {
				await api.tabs.create({ url, active: !background });
			} catch (err) {
				setMsg(`Could not open tile: ${err.message}`, true);
			}
		});
		map.onChange(({ cx, cy, zoom }) => {
			const pct = zoom * 100;
			$("map-zoom").textContent = `${pct >= 10 ? Math.round(pct) : pct.toFixed(1)}%`;
			$("map-pos").textContent = `(${cx}|${cy})`;
		});
		return map;
	}

	function legendItem(color, text, cls) {
		const li = document.createElement("li");
		const sw = document.createElement("span");
		sw.className = `swatch ${cls || ""}`;
		sw.style.background = color;
		li.append(sw, document.createTextNode(text));
		return li;
	}

	// Latest weekly Top 10 list per map layer, placed on each player's largest village.
	function weeklyLayers(history, snap) {
		const out = {};
		for (const kind of Object.keys(WWMap.WEEKLY)) {
			const list = WWTop10.latest(history, kind);
			if (!list) continue;
			out[kind] = { t: list.t, rows: WWTop10.placeOnMap(list.rows, snap), all: list.rows,
				byUid: new Map(list.rows.map((r) => [r.uid, { rank: r.rank, name: r.name, value: r.value }])) };
		}
		return out;
	}

	function renderMap(host, meta, snap, crops, history = []) {
		const m = mapInstance();
		const count = Math.max(5, Math.min(500, Number($("map-count").value) || 40));
		const layers = snap ? A.mapLayers(snap, { spawnCount: count, allianceCount: 10 }) : { top: [], alliances: [] };
		layers.own = state.own?.villages || [];
		layers.weekly = weeklyLayers(history, snap);
		const key = `${host}:${meta?.id ?? ""}:${Boolean(crops.length)}`;
		m.setData(snap, layers, crops);
		if (key !== mapKey) {
			const first = crops[0];
			if (first && $("map-croppers").checked) m.centre(first.x, first.y);
			else if (layers.newest) m.centre(layers.newest.sx, layers.newest.sy);
		}
		mapKey = key;
		$("map-newest").disabled = !snap;
		const items = [];
		if ($("map-oasis-heat").checked) items.push(legendItem("linear-gradient(to right, #1e3cb4, #2d8c2d, #e8b400, #f08214, #dc1e14)", "Oasis richness (15-tile radius)", "heat-swatch"));
		if ($("map-oases").checked) {
			const oasisCount = mapInstance().oases?.size || 0;
			items.push(legendItem("#e8b400", `${oasisCount} oases (crop free)`, ""));
			items.push(legendItem("#2d8c2d", "Lumber oasis", ""));
			items.push(legendItem("#c46030", "Clay oasis", ""));
			items.push(legendItem("#7088a0", "Iron oasis", ""));
			items.push(legendItem("#9070c0", "Mixed oasis", ""));
		}
		if ($("map-croppers").checked) items.push(legendItem(WWMap.CROPPER, `${crops.length} saved 15c ${crops.length === 1 ? "tile" : "tiles"}`, "cropper"));
		if (layers.own.length) items.push(legendItem("#1e88e5", `Your villages: ${layers.own.map((v) => `${v.name} (${v.x}|${v.y})`).join(", ")}`, "ring blue"));
		if (layers.ring) items.push(legendItem("#ffd84a", `Spawns: ${layers.spawnUids.size} · ${layers.ring.min}–${layers.ring.max} (median ${layers.ring.median})`, "spawn"));
		if ($("map-top10").checked || $("map-top100").checked) {
			items.push(legendItem("#e01e37", "Top 10", "ring"));
			for (const t of layers.top.slice(0, 10)) items.push(legendItem("transparent", `#${t.rank} ${t.player || t.uid} · ${t.pop} · ${t.x}|${t.y}`, "blank"));
		}
		if ($("map-top100").checked) items.push(legendItem("#ffffff", "Top 100", "ring white"));
		for (const [kind, title] of [["robbers", "Top 10 Robbers"], ["pve", "Top 10 PvE"]]) {
			if (!$(`map-${kind}`).checked) continue;
			const layer = layers.weekly[kind];
			if (!layer) {
				items.push(legendItem(WWMap.WEEKLY[kind].color, `${title}: no capture. Open Statistics → Player(s) → Top 10 in the game.`, `ring ${kind}`));
				continue;
			}
			items.push(legendItem(WWMap.WEEKLY[kind].color, `${title} · ${fmtTime(layer.t)}`, `ring ${kind}`));
			const placed = new Map(layer.rows.map((r) => [r.uid, r]));
			for (const r of layer.all) {
				const p = placed.get(r.uid);
				items.push(legendItem("transparent", `#${r.rank} ${r.name || r.uid} · ${r.value.toLocaleString()}${p ? ` · ${p.x}|${p.y}` : " · not on map"}`, "blank"));
			}
		}
		for (const a of layers.alliances) items.push(legendItem(a.color, `${a.tag || "#" + a.aid} · ${a.members} · ${a.pop} · ${a.centre}`));
		$("map-legend").replaceChildren(...items);
		const newest = layers.newest ? ` · newest uid ${layers.newest.uid} at ${layers.newest.sx}|${layers.newest.sy}` : "";
		return meta ? `Sign-ups ${meta.maxUid}${newest}` : "";
	}

	function renderTable(columns, rows) {
		const head = document.createElement("tr");
		for (const c of columns) {
			const th = document.createElement("th");
			th.textContent = c.label;
			head.append(th);
		}
		$("table").tHead.replaceChildren(head);
		const body = $("table").tBodies[0];
		const frag = document.createDocumentFragment();
		for (const r of rows.slice(0, 1000)) {
			const tr = document.createElement("tr");
			if (r.own) tr.className = "own";
			else if (r.flag || r.status === "inactive") tr.className = "flag";
			for (const c of columns) {
				const td = document.createElement("td");
				const href = c.key === "point" ? r.href : c.key === "player" ? r.profileHref : null;
				if (href) {
					const link = document.createElement("a");
					link.href = href;
					link.target = "_blank";
					link.rel = "noopener";
					link.textContent = r[c.key];
					td.append(link);
				} else td.textContent = r[c.key] ?? "";
				tr.append(td);
			}
			frag.append(tr);
		}
		body.replaceChildren(frag);
	}

	let renderId = 0;
	async function render() {
		const id = ++renderId;
		try {
			const { rows, summary, mapHref, drawMap } = await compute();
			if (id !== renderId) return;
			if (mapHref) $("cropper-map").href = mapHref;
			$("cropper-map").hidden = !mapHref;
			state.rows = rows;
			state.columns = COLUMNS[state.view] || [];
			if (state.view !== "map") renderTable(state.columns, rows);
			$("summary").textContent = (drawMap ? drawMap() : summary) + (rows.length > 1000 ? ` · showing 1000 of ${rows.length}` : "");
		} catch (err) {
			setMsg(err.message, true);
		}
	}

	function exportCsv() {
		const csv = A.toCsv(state.columns, state.rows);
		const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
		const a = document.createElement("a");
		a.href = URL.createObjectURL(blob);
		a.download = `worldwatch-${$("host").value || "world"}-${state.view}.csv`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 1000);
	}

	function selectView(view) {
		state.view = view;
		for (const b of document.querySelectorAll("[data-view]")) b.setAttribute("aria-selected", String(b.dataset.view === view));
		$("controls-spawn").hidden = view !== "spawn";
		$("controls-gold").hidden = view !== "gold";
		$("controls-nearby").hidden = view !== "nearby";
		if (view === "nearby") preferDayOld();
		$("controls-map").hidden = view !== "map";
		$("controls-croppers").hidden = view !== "croppers";
		$("top10-section").hidden = view !== "top10";
		setMsg(!$("host").value ? "No worlds watched. Add one in the popup." :
			!state.metas.length && !["map", "croppers", "top10"].includes(view) ? "No snapshots yet." : "");
		for (const id of ["cur", "prev"]) {
			$(id).hidden = view === "croppers" || (view === "top10" && id === "prev");
			document.querySelector(`label[for="${id}"]`).hidden = $(id).hidden;
		}
		$("map-section").hidden = view !== "map";
		$("table-wrap").hidden = view === "map";
		$("csv").hidden = view === "map";
		render();
	}

	function mapGoto() {
		const p = A.parsePoint($("map-goto").value);
		if (!p) {
			setMsg("Point must be x|y within ±200.", true);
			return;
		}
		setMsg("");
		mapInstance().centre(p.x, p.y);
	}

	for (const b of document.querySelectorAll("[data-view]")) b.addEventListener("click", () => selectView(b.dataset.view));
	$("host").addEventListener("change", loadMetas);
	for (const id of ["crop-sort", "crop-from", "crop-radius", "crop-min", "crop-min-free", "crop-complete", "crop-hide-settled"]) $(id).addEventListener("change", render);
	$("own").addEventListener("change", () => {
		fillOwnPoint(true);
		const v = state.own && state.own.villages[Number($("own").value)];
		if (v && state.view === "map") mapInstance().centre(v.x, v.y);
		render();
	});
	for (const id of ["cur", "prev", "spawn-count", "radius", "flagged"]) $(id).addEventListener("change", render);
	$("point").addEventListener("change", render);
	$("near-point").addEventListener("change", render);
	$("near-inactive").addEventListener("change", () => {
		if ($("near-inactive").checked) $("near-active").checked = false;
		render();
	});
	$("near-active").addEventListener("change", () => {
		if ($("near-active").checked) $("near-inactive").checked = false;
		render();
	});
	$("near-radius").addEventListener("change", () => {
		api.storage.local.set({ wwNearRadius: Number($("near-radius").value) || 15 });
		render();
	});
	$("near-open").addEventListener("click", openAll);
	$("near-stop").addEventListener("click", () => stopOpening("Stopped"));
	api.storage.local.get("wwNearRadius").then((d) => {
		if (d.wwNearRadius) $("near-radius").value = d.wwNearRadius;
	});
	$("map-count").addEventListener("change", render);
	$("map-spawns").addEventListener("change", () => mapInstance().setShow({ spawns: $("map-spawns").checked }));
	$("map-alliances").addEventListener("change", () => mapInstance().setShow({ alliances: $("map-alliances").checked }));
	$("map-croppers").addEventListener("change", () => {
		mapInstance().setShow({ croppers: $("map-croppers").checked });
		render();
	});
	$("map-oases").addEventListener("change", () => {
		mapInstance().setShow({ oases: $("map-oases").checked });
		if ($("map-oases").checked) loadOasesLayer();
		else render();
	});
	$("map-oasis-heat").addEventListener("change", () => {
		mapInstance().setShow({ oasisHeat: $("map-oasis-heat").checked });
		if ($("map-oasis-heat").checked) loadHeatLayer();
		else { mapInstance().setHeat(null); render(); }
	});
	for (const kind of ["robbers", "pve"]) {
		$(`map-${kind}`).addEventListener("change", () => {
			mapInstance().setShow({ [kind]: $(`map-${kind}`).checked });
			render();
		});
	}
	for (const id of ["map-top10", "map-top100"]) {
		$(id).addEventListener("change", () => {
			mapInstance().setShow({ top10: $("map-top10").checked, top100: $("map-top100").checked });
			render();
		});
	}
	$("map-zoom-in").addEventListener("click", () => mapInstance().setZoom(mapInstance().zoom - 1));
	$("map-zoom-out").addEventListener("click", () => mapInstance().setZoom(mapInstance().zoom + 1));
	$("map-go").addEventListener("click", mapGoto);
	$("map-goto").addEventListener("keydown", (e) => {
		if (e.key === "Enter") mapGoto();
	});
	$("map-newest").addEventListener("click", () => {
		const meta = metaById($("cur").value);
		if (!meta) return;
		loadSnap(meta.id).then((snap) => {
			const layers = A.mapLayers(snap, { spawnCount: 1 });
			if (layers.newest) mapInstance().centre(layers.newest.sx, layers.newest.sy);
		});
	});
	$("top10-list").addEventListener("change", render);
	$("csv").addEventListener("click", exportCsv);
	api.storage.onChanged.addListener((changes, area) => {
		if (area !== "local") return;
		if (changes.wwCroppers || changes[`wwOasis:${$("host").value}`]) {
			if ($("map-oases").checked) loadOasesLayer();
			if ($("map-oasis-heat").checked) { clearTimeout(heatDebounce); heatDebounce = setTimeout(loadHeatLayer, 3000); }
		}
		if (changes[`wwTop10:${$("host").value}`] && ["top10", "map"].includes(state.view)) render();
		if (changes.wwCroppers || changes.wwHosts || changes.wwTop10Hosts) loadHosts();
		else if (changes.wwStatus || changes.wwOwn) loadMetas();
		else if (changes[`wwOasis:${$("host").value}`] && ["map", "croppers", "top10"].includes(state.view)) render();
	});
	async function loadOasesLayer() {
		const host = $("host").value;
		if (!host) return;
		const oasisKey = `wwOasis:${host}`;
		const data = await api.storage.local.get(oasisKey);
		const observations = data[oasisKey] || {};
		const oases = [];
		for (const [key, obs] of Object.entries(observations)) {
			if (!obs || typeof obs !== "object" || obs.crop === null) continue;
			const [x, y] = key.split("|").map(Number);
			if (!Number.isInteger(x) || !Number.isInteger(y)) continue;
			oases.push({ x, y, bonuses: obs.bonuses, occupied: obs.occupied, crop: obs.crop });
		}
		mapInstance().setOases(oases);
	}

	let heatDebounce = 0;
	async function loadHeatLayer() {
		clearTimeout(heatDebounce);
		const host = $("host").value;
		if (!host) return;
		const oasisKey = `wwOasis:${host}`;
		const data = await api.storage.local.get(oasisKey);
		const observations = data[oasisKey] || {};
		const result = WWOasisHeat.createHeatCanvas(observations);
		mapInstance().setHeat(result.canvas);
	}

	loadHosts();
})();
