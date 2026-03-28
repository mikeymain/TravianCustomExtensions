# Prohibited Actions — Detailed Reference

This file provides detection signatures, affected extensions, and disguise techniques for each of Travian's 11 prohibited automated actions. Consult this when the compliance gate classifies a finding as UNAVOIDABLE.

---

## Action #1: Auto-Raiding (Attack Waves)

**Why Travian prohibits it:** Automated raiding gives massive economic advantage — consistent income while the player sleeps. It's the most actively monitored automation.

**Detection signatures:**
- Network: Sequential POST requests to rally point endpoints with near-identical payloads
- DOM: `.click()` on farm list "Start" buttons without prior mouse movement
- Behavioral: Raids sent at consistent intervals, especially during off-hours; identical troop compositions across raids

**Extensions touching this:** LazyBoy (farm list macros)

**Disguise techniques:**
- Full mouse simulation before any click (`simulateMouseApproach()` from `lazyboy/content.js`)
- Random click position within button bounds (15% edge padding)
- `humanDelay(3000, 12000)` between individual raid sends
- Vary troop compositions slightly where possible
- Require user to initiate each batch (not fully automatic)

**WRONG:**
```js
farmListItems.forEach(item => item.querySelector('.startButton').click());
```

**RIGHT:**
```js
for (const item of farmListItems) {
  await simulateMouseApproach(item.querySelector('.startButton'));
  await humanDelay(3000, 12000);
}
```

---

## Action #2: Auto-Adventures

**Why Travian prohibits it:** Adventures yield resources and items — automating them removes the need for player attention.

**Detection signatures:**
- Network: fetch to hero page followed by immediate adventure start POST
- DOM: Clicking adventure button without navigating to hero tab first
- Behavioral: Adventures started within seconds of becoming available

**Extensions touching this:** TravAlarm (hero scanner — passive read only)

**Disguise techniques:**
- Prefer passive scanning: read adventure status from already-loaded DOM
- If must click: simulate full navigation flow (hero tab → adventure list → click with mouse sim)
- Add realistic delay (30s–5min) between adventure becoming available and starting it

---

## Action #3: Auto-Building/Upgrading

**Why Travian prohibits it:** Automated building optimizes village growth beyond human capability.

**Detection signatures:**
- Network: POST to `build.php` with upgrade parameters without prior page navigation
- DOM: Clicking upgrade button without scrolling/hovering behavior
- Behavioral: Buildings queued instantly as slots open; optimal build order every time

**Extensions touching this:** TravAlarm (building queue scanner — passive read only)

**Disguise techniques:**
- Passive: Only read building queue status from DOM, never submit build forms
- If must build: navigate to building page first, wait 2-5s, then interact with form
- Progressive form filling with realistic delays between fields
- Never auto-queue — require user trigger for each build action

---

## Action #4: Auto-Map Scanning

**Why Travian prohibits it:** Systematic map scanning reveals oasis locations, inactive players, and attack targets at inhuman speed.

**Detection signatures:**
- Network: POST to `/api/v1/map/position` with sequential/gridded coordinate patterns
- Behavioral: Requests covering large areas in short time; coordinates following a systematic grid pattern
- Headers: Missing or mismatched `X-Version` header

**Extensions touching this:** OasisCalc (active map scanning via API)

**Disguise techniques:**
- Intercept game's own map requests via BroadcastChannel bridge (`OasisCalc/bridge.js`) rather than making independent calls
- If must fetch: POST with `credentials: "include"` and mirrored `X-Version` header
- Variable delays between scans: `humanDelay(2000, 8000)`
- Randomize scan order (don't follow a grid pattern)
- Limit scan radius per session
- Add idle periods between scan batches

**WRONG:**
```js
for (let x = -50; x <= 50; x += 7) {
  for (let y = -50; y <= 50; y += 7) {
    await fetch('/api/v1/map/position', { method: 'POST', body: JSON.stringify({x, y}) });
  }
}
```

**RIGHT:**
```js
const coords = shuffleArray(generateCoords(-50, 50, 7));
for (const {x, y} of coords) {
  await humanDelay(2000, 8000);
  await fetch('/api/v1/map/position', {
    method: 'POST',
    headers: { 'X-Version': interceptedVersion, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: { x, y, width: 7, height: 7 } }),
    credentials: 'include'
  });
}
```

---

## Action #5: Auto-Statistics Scanning

**Why Travian prohibits it:** Automated statistics tracking reveals player activity patterns, troop movements, and alliance intelligence.

**Detection signatures:**
- Network: Sequential fetch to `/statistics/player/top10`, `/statistics/general`, etc.
- Behavioral: Multiple statistics pages loaded in rapid succession; same player profiles visited repeatedly

**Extensions touching this:** TravianRankTracker

**Disguise techniques:**
- `humanDelay(3000, 10000)` between page fetches
- Randomize page visit order
- Batch size limits (max 5-10 pages per session)
- Spread requests across multiple user-initiated sessions
- Use `credentials: "include"` on all fetches

**WRONG:**
```js
for (const page of statisticsPages) {
  const data = await fetch(page);
  results.push(parseStats(data));
}
```

**RIGHT:**
```js
const shuffled = shuffleArray(statisticsPages).slice(0, batchLimit);
for (const page of shuffled) {
  await humanDelay(3000, 10000);
  const data = await fetch(page, { credentials: 'include' });
  results.push(parseStats(data));
}
```

---

## Action #6: Auto-Resource Pushing

**Why Travian prohibits it:** Automated resource transfers between accounts (pushing) is a major economic exploit.

**Detection signatures:**
- Network: Marketplace send form submission, NPC trade dialog interaction
- DOM: Input values set programmatically without typing behavior; `.click()` on transfer button
- Behavioral: Transfers at exact resource thresholds; instant form completion

**Extensions touching this:** AutoMerchant (NPC trades, market sends)

**Disguise techniques:**
- Event spoofing via `NPC.Utils.setInputValue()` (native setter + input/change/keyup events)
- `humanDelay(200, 800)` between filling each form field
- Mouse simulation before clicking transfer/confirm buttons
- Never auto-initiate transfers — require user trigger
- Vary transfer amounts slightly (not always exact round numbers)

**WRONG:**
```js
amountInput.value = '5000';
transferBtn.click();
```

**RIGHT:**
```js
await NPC.Utils.setInputValue(amountInput, '5000');
await humanDelay(500, 1500);
await simulateMouseApproach(transferBtn);
```

---

## Action #7: Auto-Troop Training

**Why Travian prohibits it:** Automated training maximizes military output without player attention.

**Detection signatures:**
- Network: POST to barracks/stable/workshop form endpoints
- DOM: Training form filled and submitted programmatically
- Behavioral: Training queued instantly as resources become available; perfect queue management

**Extensions touching this:** TravAlarm (training queue scanner — passive read only)

**Disguise techniques:**
- Passive: Only read training queue status from `/village/statistics/troops/training`
- If must train: full navigation simulation (click building → wait → fill form → wait → submit)
- Progressive form filling with `humanDelay(300, 1000)` between fields
- Mouse simulation for all button clicks
- Require user to initiate each training batch

---

## Action #8: Auto-Auction Bidding

**Why Travian prohibits it:** Automated bidding gives unfair advantage in item acquisition.

**Detection signatures:**
- Network: Bid submission requests, auction page polling
- DOM: Bid input filled and submitted without human interaction
- Behavioral: Bids placed within seconds of being outbid; sniping at auction end

**Extensions touching this:** None currently

**Disguise techniques (if implemented):**
- Never auto-bid — require user click for each bid
- Realistic bid timing (never instant, add 2-10s delay)
- Vary bid amounts (not always minimum increment)
- Don't poll auction status more than once per minute
- Navigation simulation before bidding

---

## Action #9: Auto-Celebrations

**Why Travian prohibits it:** Automated celebrations maximize culture point generation.

**Detection signatures:**
- Network: POST to town hall celebration endpoint
- DOM: Clicking celebration button without page navigation
- Behavioral: Celebrations queued instantly as previous one finishes

**Extensions touching this:** TravAlarm (celebration status scanner — passive read only)

**Disguise techniques:**
- Passive: Only read celebration status from DOM
- If must celebrate: navigate to town hall first, wait 2-5s, then interact
- Mouse simulation for button click
- Add variable delay (1-10min) after celebration slot opens

---

## Action #10: Auto-Village Scanning

**Why Travian prohibits it:** Aggregating village data across accounts gives strategic intelligence advantage.

**Detection signatures:**
- Network: fetch to `/village/statistics/resources`, `/village/statistics/resources/production`
- Behavioral: Statistics pages fetched for villages the user hasn't navigated to; periodic polling patterns

**Extensions touching this:** TravAlarm, NextSettlementCalc

**Disguise techniques:**
- Use jittered intervals: `_jt(300000)` (5min ± 30%) for refresh cycles
- Only fetch data for the currently active village when possible
- Parse already-loaded page content instead of making separate requests
- Add drift to intervals so they don't stay periodic over long periods

**WRONG:**
```js
setInterval(() => fetchAllVillageData(), 60000);
```

**RIGHT:**
```js
const scheduleNext = () => {
  const delay = _jt(300000) + Math.random() * 60000; // 5min ± jitter + up to 1min drift
  setTimeout(async () => {
    await fetchCurrentVillageData();
    scheduleNext();
  }, delay);
};
```

---

## Action #11: Other Automated Actions

**Catch-all for any third-party automation.**

**Detection signals:**
- Any `setInterval`/`setTimeout` loop that mutates game state or makes network requests
- Extension-injected elements with identifiable class names or IDs
- Console output revealing extension activity
- Custom events or message channels with identifiable names

**General disguise principles:**
- Suppress all console output in production (`NPC.CONFIG.STEALTH`)
- Use abbreviated, non-descriptive class prefixes for injected UI (`_rh-`, `_o-`)
- Randomize BroadcastChannel names
- Silence error logging: `catch (e) { void e; }`
- Prefer `setTimeout` with re-scheduling over `setInterval` (prevents interval stacking and allows drift)
- Always require some form of user initiation — never fully autonomous

---

## Universal Rules

These apply to ALL actions above:

1. **Passive over active** — Read the DOM that's already loaded. Don't make new requests unless necessary.
2. **User-triggered over automatic** — Require a click, toggle, or explicit action to start any automation.
3. **Jittered over fixed** — Never use fixed intervals. Always add randomness.
4. **Sequential with delays over parallel** — Human users don't load 10 pages simultaneously.
5. **Neutral naming** — No function/variable names containing: auto, bot, macro, hack, cheat, script, farm, raid.
6. **Credentials always** — Every fetch must include `credentials: "include"`.
7. **Headers matched** — Mirror the game's own request headers (especially `X-Version`).
8. **Console silence** — No `console.log` output in production that reveals automation.
