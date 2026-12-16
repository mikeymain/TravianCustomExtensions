"use strict";
// Next Settlement Calc alarm: plays once, waits 6 s, plays again until stopped.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SOURCE = fs.readFileSync(
	path.join(__dirname, "../extensions/NextSettlementCalc/offscreen.js"),
	"utf8",
);

function load() {
	const timers = [];
	const audios = [];
	class FakeAudio {
		constructor(src) {
			this.src = src;
			this.paused = true;
			this.loop = false;
			this.plays = 0;
			this.listeners = {};
			audios.push(this);
		}
		addEventListener(type, fn) {
			this.listeners[type] = fn;
		}
		async play() {
			this.paused = false;
			this.plays++;
		}
		pause() {
			this.paused = true;
		}
		finish() {
			this.paused = true;
			this.listeners.ended?.();
		}
	}
	const context = {
		Audio: FakeAudio,
		location: { pathname: "/_generated_background_page.html" },
		console,
		setTimeout: (fn, ms) => {
			const timer = { fn, ms, cleared: false };
			timers.push(timer);
			return timer;
		},
		clearTimeout: (timer) => {
			if (timer) timer.cleared = true;
		},
	};
	vm.createContext(context);
	vm.runInContext(SOURCE, context);
	const runTimers = () => {
		for (const timer of timers.splice(0)) if (!timer.cleared) timer.fn();
	};
	return { context, timers, audios, runTimers };
}

test("alarm replays after a 6 second gap, not on loop", async () => {
	const { context, timers, audios, runTimers } = load();
	assert.deepEqual({ ...(await context.playSettlementAudio()) }, { played: true });
	const audio = audios[0];
	assert.equal(audio.loop, false);
	assert.equal(audio.plays, 1);
	audio.finish();
	assert.equal(timers.length, 1);
	assert.equal(timers[0].ms, 6000);
	// A repeat request during the gap does not cut the silence short.
	await context.playSettlementAudio();
	assert.equal(audio.plays, 1);
	runTimers();
	assert.equal(audio.plays, 2);
});

test("stop during the gap cancels the replay", async () => {
	const { context, timers, audios, runTimers } = load();
	await context.playSettlementAudio();
	audios[0].finish();
	context.stopSettlementAudio();
	assert.equal(timers[0].cleared, true);
	runTimers();
	assert.equal(audios[0].plays, 1);
	audios[0].finish();
	assert.equal(timers.length, 0);
});

test("play after stop starts the sound at once", async () => {
	const { context, audios } = load();
	await context.playSettlementAudio();
	audios[0].finish();
	context.stopSettlementAudio();
	await context.playSettlementAudio();
	assert.equal(audios[0].plays, 2);
});
