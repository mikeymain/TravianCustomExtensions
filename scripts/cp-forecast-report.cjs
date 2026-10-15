#!/usr/bin/env node
/**
 * Summarise a Next Settlement Calc forecast log exported from the popup (⤓ button).
 *
 *   node scripts/cp-forecast-report.cjs cp-forecast-<server>-<date>.json
 *
 * Error = predicted ETA − actual arrival, so positive means the forecast was
 * too pessimistic (late) and negative means too optimistic (early).
 */
"use strict";
const fs = require("node:fs");

const HOUR = 3600000,
	DAY = 24 * HOUR;
const KINDS = ["parties", "baseline", "growth"];
const BUCKETS = [
	[6 * HOUR, "<6h"],
	[DAY, "6h-1d"],
	[3 * DAY, "1-3d"],
	[7 * DAY, "3-7d"],
	[Infinity, ">7d"],
];

const hours = (ms) => `${ms >= 0 ? "+" : ""}${(ms / HOUR).toFixed(1)}h`;
const date = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
const pad = (cells, widths) =>
	cells.map((cell, i) => String(cell).padEnd(widths[i])).join("  ");

/** Sort entries and carry the last logged village list forward. */
function expand(entries) {
	let villages = [];
	return (Array.isArray(entries) ? entries : [])
		.filter((e) => e && Number.isFinite(e.t))
		.sort((a, b) => a.t - b.t)
		.map((entry) => {
			if (entry.villages) villages = entry.villages;
			return { ...entry, villages };
		});
}

/** When the observed CP first reached `target`, interpolated by the passive rate. */
function reachedAt(entries, target) {
	const observations = [
		...new Map(entries.map((e) => [e.obsAt, e])).values(),
	].sort((a, b) => a.obsAt - b.obsAt);
	const index = observations.findIndex((e) => e.cp >= target);
	if (index < 1) return null; // never reached, or already reached before logging
	const hit = observations[index],
		before = observations[index - 1];
	const perMs = hit.daily / DAY;
	const estimate = perMs > 0 ? hit.obsAt - (hit.cp - target) / perMs : hit.obsAt;
	return Math.max(before.obsAt, Math.min(hit.obsAt, estimate));
}

function slope(points) {
	if (points.length < 2) return 0;
	const mx = points.reduce((s, [x]) => s + x, 0) / points.length;
	const my = points.reduce((s, [, y]) => s + y, 0) / points.length;
	let num = 0,
		den = 0;
	for (const [x, y] of points) {
		num += (x - mx) * (y - my);
		den += (x - mx) ** 2;
	}
	return den ? num / den : 0;
}

function accuracy(samples, actual) {
	const lines = [];
	const widths = [7, 4, 20, 20, 20];
	lines.push(
		pad(
			["horizon", "n", ...KINDS.map((k) => `${k} bias / MAE`)],
			widths,
		),
	);
	BUCKETS.forEach(([limit, label], i) => {
		const lower = BUCKETS[i - 1]?.[0] ?? 0;
		const rows = samples.filter(
			(e) => actual - e.t >= lower && actual - e.t < limit,
		);
		if (!rows.length) return;
		const cells = KINDS.map((kind) => {
			const errors = rows
				.filter((e) => Number.isFinite(e.eta?.[kind]))
				.map((e) => e.eta[kind] - actual);
			if (!errors.length) return "—";
			const bias = errors.reduce((s, x) => s + x, 0) / errors.length;
			const mae = errors.reduce((s, x) => s + Math.abs(x), 0) / errors.length;
			return `${hours(bias)} / ${(mae / HOUR).toFixed(1)}h`;
		});
		lines.push(pad([label, rows.length, ...cells], widths));
	});
	return lines;
}

function drift(samples) {
	return KINDS.map((kind) => {
		const points = samples
			.filter((e) => Number.isFinite(e.eta?.[kind]))
			.map((e) => [e.t, e.eta[kind]]);
		if (!points.length) return `  ${kind}: no forecast`;
		const first = points[0][1],
			last = points.at(-1)[1];
		const perDay = slope(points) * DAY;
		return `  ${kind.padEnd(8)} first ${date(first)}  latest ${date(last)}  drift ${hours(perDay)} per day`;
	});
}

function villageChanges(before, after) {
	const old = new Map(before.map((v) => [v.id, v]));
	const changes = [];
	for (const v of after) {
		const o = old.get(v.id);
		if (!o) continue;
		const name = v.name ?? v.id;
		if (o.th !== v.th) changes.push(`${name} TH ${o.th}→${v.th}`);
		if (o.sc !== v.sc) changes.push(`${name} small ${v.sc ? "on" : "off"}`);
		if (o.lc !== v.lc) changes.push(`${name} large ${v.lc ? "on" : "off"}`);
		if (Math.abs((v.cd || 0) - (o.cd || 0)) >= 60000)
			changes.push(
				`${name} cooldown ${o.cd ? date(o.cd) : "none"}→${v.cd ? date(v.cd) : "none"}`,
			);
	}
	return changes;
}

function report(file) {
	const entries = expand(file?.entries);
	const out = [
		`Server: ${file?.server ?? "unknown"}`,
		`Entries: ${entries.length}` +
			(entries.length
				? ` (${date(entries[0].t)} → ${date(entries.at(-1).t)})`
				: ""),
		`Model versions: ${[...new Set(entries.map((e) => e.model ?? "?"))].join(", ")}`,
	];
	if (!entries.length) return out.join("\n");

	// Passive model vs observed CP (celebrations and new buildings show up here).
	const observations = [
		...new Map(entries.map((e) => [e.obsAt, e])).values(),
	].sort((a, b) => a.obsAt - b.obsAt);
	let observed = 0,
		passive = 0;
	for (let i = 1; i < observations.length; i++) {
		const a = observations[i - 1],
			b = observations[i];
		observed += b.cp - a.cp;
		passive += (a.daily * (b.obsAt - a.obsAt)) / DAY;
	}
	if (observations.length > 1)
		out.push(
			"",
			`Observed CP gain ${Math.round(observed)} vs passive model ${Math.round(passive)} ` +
				`over ${((observations.at(-1).obsAt - observations[0].obsAt) / DAY).toFixed(1)}d` +
				" (the gap is celebrations plus production growth)",
		);

	for (const target of [...new Set(entries.map((e) => e.target))]) {
		const samples = entries.filter((e) => e.target === target);
		out.push("", `Target ${target.toLocaleString("en")} CP — ${samples.length} samples`);
		const actual = reachedAt(entries, target);
		if (actual) {
			out.push(`  reached ≈ ${date(actual)}`);
			const before = samples.filter((e) => e.t < actual);
			out.push(...accuracy(before, actual).map((line) => `  ${line}`));
		} else {
			out.push("  not reached yet — ETA drift (0 = stable forecast):");
			out.push(...drift(samples));
		}
	}

	const edits = [];
	for (let i = 1; i < entries.length; i++) {
		const e = entries[i];
		if (e.reason === "scan") continue;
		const prev = entries[i - 1];
		const what =
			e.reason === "target"
				? [`target ${prev.target}→${e.target}`]
				: villageChanges(prev.villages, e.villages);
		const delta =
			Number.isFinite(e.eta?.parties) && Number.isFinite(prev.eta?.parties)
				? hours(e.eta.parties - prev.eta.parties)
				: "—";
		edits.push(`  ${date(e.t)}  ETA ${delta.padStart(8)}  ${what.join(", ") || "no visible change"}`);
	}
	if (edits.length) out.push("", "Settings changes (ETA shift with parties):", ...edits);
	return out.join("\n");
}

if (require.main === module) {
	const path = process.argv[2];
	if (!path) {
		console.error("Usage: node scripts/cp-forecast-report.cjs <exported-log.json>");
		process.exit(1);
	}
	console.log(report(JSON.parse(fs.readFileSync(path, "utf8"))));
}
module.exports = { report, reachedAt, expand };
