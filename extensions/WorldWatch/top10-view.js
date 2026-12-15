// Dashboard view for tracked weekly Top 10 lists: table, value chart and village map.
(function (root) {
	"use strict";
	const T = root.WWTop10;
	const $ = (id) => document.getElementById(id);
	const SVG = "http://www.w3.org/2000/svg";
	const SPAN = 401;
	const MAP_PX = 2;
	const COLORS = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#42d4f4", "#f032e6", "#bfef45", "#9a6324", "#000075"];
	const TRIBES = { 1: "Romans", 2: "Teutons", 3: "Gauls", 6: "Egyptians", 7: "Huns", 8: "Spartans", 9: "Vikings" };
	const fmt = (n) => (n ?? 0).toLocaleString();
	const day = (t) => new Date(t).toISOString().slice(0, 10);

	const columns = [
		["point", "Player"], ["tribe", "Tribe"], ["lastRank", "Last rank"], ["bestRank", "Best rank"],
		["thisWeek", "This week"], ["gain", "Gain"], ["lastWeek", "Last week"], ["total", "Tracked total"], ["weeks", "Weeks listed"],
		["captures", "Captures"], ["villageCount", "Villages"], ["pop", "Pop"], ["villages", "Village coordinates"], ["seen", "Last listed"],
	].map(([key, label]) => ({ key, label }));

	function villagesOf(snap, uid) {
		const out = [];
		if (!snap) return out;
		for (let i = 0; i < snap.uid.length; i++) {
			if (snap.uid[i] === uid) out.push({ x: snap.x[i], y: snap.y[i], pop: snap.pop[i] });
		}
		return out.sort((a, b) => b.pop - a.pop);
	}

	function drawChart(players, colours) {
		const svg = $("top10-chart");
		const w = 640, h = 220, pad = { l: 56, r: 10, t: 10, b: 24 };
		svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
		const shown = players.filter((p) => colours.has(p.uid));
		const points = shown.flatMap((p) => p.series);
		const el = (name, attrs, text) => {
			const node = document.createElementNS(SVG, name);
			for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
			if (text != null) node.textContent = text;
			return node;
		};
		if (!points.length) {
			svg.replaceChildren(el("text", { x: w / 2, y: h / 2, "text-anchor": "middle", class: "chart-empty" }, "No captures yet"));
			return;
		}
		const t0 = Math.min(...points.map((p) => p.t)), t1 = Math.max(...points.map((p) => p.t));
		const vmax = Math.max(1, ...points.map((p) => p.value));
		const sx = (t) => pad.l + (t1 === t0 ? (w - pad.l - pad.r) / 2 : (t - t0) / (t1 - t0) * (w - pad.l - pad.r));
		const sy = (v) => h - pad.b - v / vmax * (h - pad.t - pad.b);
		const nodes = [
			el("line", { x1: pad.l, y1: h - pad.b, x2: w - pad.r, y2: h - pad.b, class: "chart-axis" }),
			el("line", { x1: pad.l, y1: pad.t, x2: pad.l, y2: h - pad.b, class: "chart-axis" }),
			el("text", { x: pad.l - 4, y: pad.t + 8, "text-anchor": "end", class: "chart-label" }, fmt(vmax)),
			el("text", { x: pad.l - 4, y: h - pad.b, "text-anchor": "end", class: "chart-label" }, "0"),
			el("text", { x: pad.l, y: h - 6, class: "chart-label" }, day(t0)),
			el("text", { x: w - pad.r, y: h - 6, "text-anchor": "end", class: "chart-label" }, day(t1)),
		];
		for (const p of shown) {
			const colour = colours.get(p.uid);
			// Break the line at weekly resets so the drop is not drawn as a slope.
			let segment = [];
			const flush = () => {
				if (segment.length > 1) nodes.push(el("polyline", { points: segment.join(" "), fill: "none", stroke: colour, "stroke-width": 2 }));
				segment = [];
			};
			let week = null;
			for (const s of p.series) {
				const wk = T.weekKey(s.t);
				if (wk !== week) flush();
				week = wk;
				segment.push(`${sx(s.t).toFixed(1)},${sy(s.value).toFixed(1)}`);
				const dot = el("circle", { cx: sx(s.t), cy: sy(s.value), r: 3, fill: colour });
				dot.append(el("title", {}, `${p.name} · ${fmt(s.value)} · #${s.rank} · ${new Date(s.t).toLocaleString("en-GB")}`));
				nodes.push(dot);
			}
			flush();
		}
		svg.replaceChildren(...nodes);
	}

	function drawMap(players, colours, snap) {
		const canvas = $("top10-map");
		const size = SPAN * MAP_PX;
		canvas.width = size;
		canvas.height = size;
		const g = canvas.getContext("2d");
		if (!g) return;
		g.fillStyle = "#b4d07e";
		g.fillRect(0, 0, size, size);
		g.strokeStyle = "rgba(60, 80, 30, 0.25)";
		g.lineWidth = 1;
		for (let v = -200; v <= 200; v += 50) {
			const p = (v + 200) * MAP_PX + MAP_PX / 2;
			g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.stroke();
			g.beginPath(); g.moveTo(0, p); g.lineTo(size, p); g.stroke();
		}
		g.strokeStyle = "rgba(60, 40, 20, 0.6)";
		const mid = 200 * MAP_PX + MAP_PX / 2;
		g.beginPath(); g.moveTo(mid, 0); g.lineTo(mid, size); g.moveTo(0, mid); g.lineTo(size, mid); g.stroke();
		const hits = [];
		for (const p of [...players].reverse()) {
			const colour = colours.get(p.uid);
			if (!colour) continue;
			for (const v of villagesOf(snap, p.uid)) {
				const px = (v.x + 200) * MAP_PX + MAP_PX / 2, py = (200 - v.y) * MAP_PX + MAP_PX / 2;
				const r = 3 + Math.min(4, v.pop / 250);
				g.fillStyle = colour;
				g.strokeStyle = "#ffffff";
				g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill(); g.stroke();
				hits.push({ px, py, r, text: `${p.name} (${v.x}|${v.y}) · pop ${v.pop}` });
			}
		}
		canvas.onmousemove = (e) => {
			const rect = canvas.getBoundingClientRect();
			const mx = (e.clientX - rect.left) * size / rect.width, my = (e.clientY - rect.top) * size / rect.height;
			const hit = hits.find((h) => Math.hypot(h.px - mx, h.py - my) <= h.r + 2);
			canvas.title = hit ? hit.text : `(${Math.round(mx / MAP_PX - 200)}|${Math.round(200 - my / MAP_PX)})`;
		};
	}

	function legend(players, colours) {
		$("top10-legend").replaceChildren(...players.filter((p) => colours.has(p.uid)).map((p) => {
			const li = document.createElement("li");
			const sw = document.createElement("span");
			sw.className = "swatch";
			sw.style.background = colours.get(p.uid);
			li.append(sw, document.createTextNode(p.name || `uid ${p.uid}`));
			return li;
		}));
	}

	function view(history, kind, snap, host, snapshotTime) {
		const { players, weeks } = T.players(history, kind);
		const thisWeek = T.weekKey(Date.now());
		const lastWeek = T.weekKey(Date.now() - 7 * 86_400_000);
		const latestCapture = history.length ? history[history.length - 1] : null;
		const current = new Map((latestCapture?.lists?.[kind] || []).map((r) => [r.uid, r.rank]));
		const gains = T.gains(history, kind);
		const colours = new Map(players.slice(0, COLORS.length).map((p, i) => [p.uid, COLORS[i]]));
		const rows = players.map((p) => {
			const villages = villagesOf(snap, p.uid);
			return {
				point: p.name || `uid ${p.uid}`, href: `https://${host}/profile/${p.uid}`,
				tribe: TRIBES[p.tribe] || "", lastRank: current.get(p.uid) ?? "—", bestRank: p.bestRank,
				thisWeek: fmt(p.weeks[thisWeek]),
				gain: gains.has(p.uid) ? `${gains.get(p.uid) > 0 ? "+" : ""}${fmt(gains.get(p.uid))}` : "—",
				lastWeek: fmt(p.weeks[lastWeek]), total: fmt(p.total),
				weeks: Object.keys(p.weeks).length, captures: p.appearances,
				villageCount: snap ? villages.length : "—", pop: snap ? fmt(villages.reduce((s, v) => s + v.pop, 0)) : "—",
				villages: villages.map((v) => `${v.x}|${v.y}`).join(" "), seen: new Date(p.last).toLocaleString("en-GB"),
			};
		});
		return {
			rows,
			drawMap: () => {
				drawChart(players, colours);
				drawMap(players, colours, snap);
				legend(players, colours);
				if (!history.length) return "No Top 10 captures yet. Open Statistics → Player(s) → Top 10 in the game.";
				return `${history.length} captures · ${weeks.length} weeks · ${players.length} players · last capture ${new Date(latestCapture.t).toLocaleString("en-GB")}` +
					(snapshotTime ? ` · villages from map.sql ${snapshotTime}` : " · no map.sql snapshot for villages");
			},
		};
	}

	root.WWTop10View = { columns, view, villagesOf };
})(globalThis);
