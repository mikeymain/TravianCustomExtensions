// Chrome loads this script in an offscreen document. Firefox loads it in its
// background page, where it can play audio without opening a game tab.
"use strict";
// Silence between two plays of the alarm. Chrome closes an AUDIO_PLAYBACK
// offscreen document after 30 s without audio, so keep this well below that.
const ALARM_GAP_MS = 6000;
let settlementAudio;
let alarmRinging = false;
let replayTimer = null;

function replayAfterGap() {
	replayTimer = setTimeout(() => {
		replayTimer = null;
		if (!alarmRinging) return;
		settlementAudio.play().catch((error) => {
			alarmRinging = false;
			console.warn("Next Settlement Calc alarm sound:", error.message);
		});
	}, ALARM_GAP_MS);
}

// Idempotent: a call during a play or during the gap changes nothing.
async function playSettlementAudio() {
	if (!settlementAudio) {
		settlementAudio = new Audio("alarm.mp3");
		settlementAudio.addEventListener("ended", () => {
			if (alarmRinging) replayAfterGap();
		});
	}
	alarmRinging = true;
	try {
		if (settlementAudio.paused && !replayTimer) await settlementAudio.play();
		return { played: true };
	} catch (error) {
		alarmRinging = false;
		return { played: false, error: error.message };
	}
}

function stopSettlementAudio() {
	alarmRinging = false;
	clearTimeout(replayTimer);
	replayTimer = null;
	if (!settlementAudio) return;
	settlementAudio.pause();
	settlementAudio.currentTime = 0;
}

if (location.pathname === "/offscreen.html") {
	chrome.runtime.onMessage.addListener((message, _sender, respond) => {
		if (message?.target !== "nsc-offscreen" || message.action !== "PLAY_ALARM")
			return false;
		playSettlementAudio().then(respond);
		return true;
	});
}
