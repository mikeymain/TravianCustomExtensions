# Travian script detection: research and extension audit

Date: 2026-11-16. Scope: TravianQoL 1.3.4, TravianRankTracker 5.0.37, NextSettlementCalc 2.6.13, travAlarm 3.44, WorldWatch 1.4.0. Other extensions in `extensions/` are covered in section 6, because they may matter more.

## 1. Summary

1. Several behaviours in these extensions **break the published game rules as written**. They are not false positives. Travian's rules ban automatic scanning of your own villages, automatic scanning of other players' statistics, and tools that resemble premium features. travAlarm and RankTracker both do scanning of this kind.
2. All the evidence points to **server-side detection**. Travian looks at the requests an account makes: their timing, frequency, regularity, 24/7 presence and URL sequence. DOM changes, injected UI and CSS are not visible to the server. No evidence was found that Travian fingerprints extensions in the client.
3. The strongest signals in this codebase are:
   - **RankTracker**: a background alarm fetches `/statistics/*` with session cookies every 30 minutes, aligned to :00/:30, with no jitter. It also fires on every browser start, whether or not the user is playing.
   - **travAlarm**: it sends `dorf1.php?newdid=<id>` requests that switch the server's active village without a user click. There are sweeps over starving villages, rally-point sweeps over attacked villages, and a restore loop. It also polls warehouse, training, hero, celebration and attack pages every 1 to 10 minutes while a tab is visible.
4. Before changing anything, ask Customer Service for the **timeframe** of the flagged activity. The support article says they give it for script violations. Match that timeframe against git history and against which extensions were enabled at the time.

## 2. What Travian says

### 2.1 Game rules (Travian: Legends International)

Source: https://www.travian.com/us/gamerules (paraphrased).

- The game must be played with a conventional, unmodified browser.
- Scripts or bots that automate actions on the avatar, **or that resemble premium features**, are forbidden.
- The listed examples include automatic raiding and waves, adventures, building, troop training, auction bids, celebrations and resource pushing. They also include:
  - **automatic map scanning**;
  - **automatic scanning of other players' statistics**;
  - **scanning your own villages to show village resources and information in one place**;
  - "any other automated actions performed by third-party software".
- Penalties can be temporary or permanent while the world is running. §7.1: banned avatars may be released with a punishment. Lost Plus or Gold is not refunded.

Note that the rule targets **automated scanning**, not only automated actions. A read-only extension that fetches pages on its own breaks it.

### 2.2 Ban handling (support article 119)

Source: https://support.travian.com/en/articles/119-what-should-i-do-if-my-avatar-is-banned

- Script bans are typically up to 72 hours, with a penalty offer, for example removing 33% of population. The penalty is applied automatically if it is not accepted within 72 hours. Accepting it does not waive the right to dispute.
- For automation violations, the stated penalty is the minimum and cannot be negotiated, even for a first offence. A review by a Senior Rule Enforcement Specialist is final.
- In a dispute, Customer Service asks you to list **browser add-ons, extensions and modifications**, and any third-party tools used recently or in the past.
- They will not explain how detection works. They **will** give a timeframe for when the script was used, and say whether a sitter or dual was involved.
- "Scripts, bots, add-ons, or automation" may lead to a ban. "A tool advertised as safe may still violate them."

### 2.3 Historical statements (context only)

- 2010 forum announcement (reposted at travianchampions.wordpress.com): fully automated bot detection. 24/7 activity alone was said not to be a criterion. Its first response was CAPTCHAs, with automatic punishment later. A 2010 crew chat said normal players "without using externals" are unlikely ever to see the CAPTCHA. **Historical.** The current enforcement model is bans plus penalties.
- Old bot-vendor documentation (travibot.com) describes a Flash local-shared-object token at login. A missing or stale token gave a "scripts or bots" ban. **Historical.** Flash is gone, but this shows Travian has used login-continuity tokens before.

## 3. Detection vectors

### 3.1 Server-side request analysis (primary, best supported)

Evidence:
- **TTQ / Resource Bar++ issue thread** (github.com/adipiciu/Travian-scripts/issues/4). The script author says Travian "can't see the script" unless a feature makes server requests (crop/elephant scan, attack detector). One user was banned for an elephant scanner. Support's stated reason was that "a checking bot has been used on the IP" over a range of dates. The author adds that "every action that is repeating at a regular interval" can be detected; a 5-minute auto-reload add-on was a suspect. Another user got a 25% penalty for TTQ build scheduling.
- **TravianZ issue #154** (private-server code, 2026). A private server logs every request with URL, GET/POST, cookies, IP and time. The suggested signals are low variance between requests, high sustained request rate, long sessions without breaks, repeated URL sequences, and actions timed exactly at completion. One commenter says direct URL navigation to building pages (instead of clicks) on official servers was detected "immediately". That claim is unverified.
- **Bot vendors** (Pilotrav 2026, tcommanderbot, travibot). They list inhuman speed, 24/7 activity, uniform intervals, impossible multitasking, and "flash logins" (log in, one action, log out) as the main triggers.

Signals the server can compute from our traffic:

| Signal | Why it looks automated |
|---|---|
| Fixed period (for example every 30 min at :00/:30) | Humans do not request on a clock |
| Requests while no game tab is open, or the user is away | Activity without a human |
| Requests through the night or at browser start | 24/7 presence |
| Bursts of page fetches 1 to 2 s apart over many villages | Faster than browsing; same order each time |
| `newdid=` switches with no matching navigation | Active-village changes the user did not make |
| Pages fetched that the user never displayed | Statistics, inbox, hero pages read in the background |
| Same URL sequence every cycle | Script fingerprint |

### 3.2 Request header differences (plausible, needs checking)

A browser navigation sends `Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document`, `Sec-Fetch-User: ?1` and `Upgrade-Insecure-Requests: 1`. A `fetch()` of the same HTML page sends `Sec-Fetch-Mode: cors`, `Sec-Fetch-Dest: empty` and no `Sec-Fetch-User`. A service-worker `fetch()` may also carry `Origin: chrome-extension://<id>` and `Sec-Fetch-Site: none` or `cross-site`. The game client never sends that combination for `dorf1.php`, `/statistics/*` or `/messages/inbox`.

So the server can separate "HTML page fetched by script" from "page opened by the player" with one header check. No public source confirms Travian does this. It is cheap and standard in bot management, so treat it as likely. **Check:** DevTools → Network → select a travAlarm or RankTracker request → Request Headers.

The `POST /api/v1/graphql` call from travAlarm's content script may also differ from the game client's own calls, for example in custom headers or the query shape. The query `query{ownPlayer{village{id}}}` is hand-written; the game client's queries will differ. **Unverified.**

### 3.3 Client-side detection (no Travian-specific evidence found)

General techniques that a site *could* use:
- **Web-accessible-resource probing** (`fetch('chrome-extension://<id>/<file>')`). LinkedIn does this at scale (Castle blog, 2026). Only extensions with `web_accessible_resources` are exposed. Unpacked extensions get an ID from their path, so a site's list of known IDs would not include them.
- **DOM and style fingerprinting**: MutationObserver on the page, bait elements, computed-style checks (Carnus NDSS 2020; Laperdrix USENIX 2021).
- **`event.isTrusted`**: events from `el.click()` or `dispatchEvent` have `isTrusted === false`. A game handler can log this.
- **reCAPTCHA v3 / risk scoring**: a 2026 GitHub comment claims Travian runs reCAPTCHA in the background and possibly CHEQ. **Unverified.**
- **Mouse telemetry**: a 2022 comment claims cursor tracking. **Unverified.**

Our exposure: none of the five extensions declares `web_accessible_resources`. All of them inject DOM or CSS, which a page script could see. QoL `farmlist-multi-select` uses `cb.click()` (`isTrusted: false`). travAlarm `ui.js` clicks its own elements only.

**User check on a logged-in game page:** DevTools → Sources → search all files (Ctrl+Shift+F) for `chrome-extension://`, `isTrusted`, `webdriver`, `recaptcha`, `grecaptcha`, `MutationObserver`, `cheq`. Also filter Network for `recaptcha` and `cheq`. A hit would add client-side vectors to the audit. The live game client was not inspected for this report, to avoid adding account traffic during the warning period.

## 4. Per-extension findings

Ranked by likely contribution to the warning.

### 4.1 TravianRankTracker 5.0.37 — HIGH

| | |
|---|---|
| Rule match | Automatic scanning of other players' statistics |
| Request pattern | `background.js`: `alarms.create` with `when: getNextHalfHour()` and `periodInMinutes: 30` (`ALARM_PERIOD_MINUTES = 30`). Also an immediate fetch on `onInstalled` and **`onStartup`**. `utils.js` fetches `/statistics/player/top10`, `/statistics/general` and `/statistics/player/overview` with `credentials: "include"` from the service worker, for every stored server. It runs 24/7 whenever Chrome is open, with no game tab needed and no jitter. `/messages/inbox` (one or more pages) is fetched once per server for the game start. |
| Why it stands out | A perfectly regular, round-the-clock statistics scan from a non-navigation context. This matches the "uniform timing" and "24/7" signals exactly. |
| Fix | Remove the alarm-driven fetch. Collect data only (a) when the popup opens and the user presses refresh, or (b) passively from statistics pages the user loads, via a content script that reads the DOM. Make `onStartup` do nothing. |

### 4.2 travAlarm 3.44 — HIGH

| | |
|---|---|
| Rule match | Scanning your own villages to show resources and information in one place; resembles Plus (cross-village overview and alarms) |
| Request pattern | `content.js` `startLoops`: training every ~5 min, warehouse ~2 min, celebrations ~10 min, attack check ~2 min, hero ~1 min, all jittered ±30–50%. They are gated by `isPlayerActive()` (tab visible and system not idle). `fetchers.js` reads warehouse statistics, then for starving villages switches through `dorf1.php?newdid=<id>` one by one, ~1.5 s apart (`VILLAGE_SWITCH_GAP_MS`), at most every 10 min. Rally-point sweeps over attacked villages use the same gap. `_doRestoreActiveVillage` re-issues `newdid=` up to 3 times and checks each with `POST /api/v1/graphql`. Also fetches `/hero/adventures`, production statistics and the culture-point pages. Background: `lobby.legends.travian.com/api/calendar` with `credentials: "omit"` (low risk). |
| Why it stands out | `newdid=` changes server state. The server sees the active village jump across villages 1.5 s apart, with no clicks, then jump back. The jitter (`jitterMs` = 0.7–1.5×) is itself a known bot technique and does not hide the burst pattern. The idle gate helps but does not remove it: a player who leaves the tab in front keeps polling. |
| Fix | Remove all background `newdid=` sweeps and the restore loop. Take per-village data only from pages the user actually loads (cache by `did`). Replace periodic polling with reading the page in view (the stock bar is on every page). If a fetch must stay, fire it at most once per real navigation, never on a timer. |

### 4.3 NextSettlementCalc 2.6.13 — MEDIUM-LOW

| | |
|---|---|
| Rule match | Possibly own-village scanning (culture points), but only when the user asks |
| Request pattern | `background.js`: the `checkCP` alarm (1 min) is local computation only; the comments say there is no background fetch since 2.3.3. `fetchPage` (credentials included, from the service worker) runs when the popup opens or refresh is pressed. `fetchAccountStart` reads `/messages/inbox` and the last inbox page once. |
| Why it stands out | Service-worker fetch headers (section 3.2). A low but non-zero volume of HTML pages fetched by script. |
| Fix | Prefer reading CP pages when the user visits them (the content script already matches all pages). Keep popup-triggered fetches rare. Drop the inbox scan or make it a one-time manual action. |

### 4.4 TravianQoL 1.3.4 — MEDIUM (rule match, low request signal)

| Feature | Concern | Fix |
|---|---|---|
| `farmlist-multi-select` | Shift/ctrl range selection uses `cb.click()` (synthetic, `isTrusted: false`) on farm-list checkboxes. Selecting many slots is close to the Plus/Gold farm-list tools. It does not send raids. | Keep it bound to one user gesture. Consider removing it if the multi-select acts as a premium substitute. |
| `report-opener` | One click opens every unread report in background tabs: N page loads within about a second. Burst pattern; resembles a convenience feature. | Cap or stagger opens, or open one at a time. |
| `skip-ads` | Mutes the reward-video ad, moves its dialog and removes the overlay. Video ad SDKs usually check visibility and viewability. A reward ad watched muted in a corner may be flagged by the ad network or by Travian as reward manipulation. | Highest non-network risk in QoL. Disable it. |
| `loot-calc`, `adventure-sort`, `bounty-sort`, `upgrade-values`, `village-resource-total`, `todolist` | DOM reads and injected UI only; no fetches. `village-resource-total` sums a page the user opened. | Low risk. |
| `background.js` `qol_open_tabs` | `tabs.create` per URL (see report-opener). | As above. |

### 4.5 WorldWatch 1.4.0 — LOW-MEDIUM

| | |
|---|---|
| Rule match | Automatic map scanning, arguably. `map.sql` is a public file Travian provides for tools, which is a strong mitigating factor. |
| Request pattern | Background alarm every `intervalMin` (default 60 min) fetches `https://<host>/map.sql` with `credentials: "omit"`. No session cookie, so the requests cannot be tied to the account, only to the IP. `own-village.js` reads the sidebar DOM only. |
| Fix | Keep `credentials: "omit"`. Do not lower the interval below the update cadence (map.sql changes about daily). Consider fetching once a day at a random time. |

## 5. Countermeasures by vector

| Vector | Countermeasure |
|---|---|
| Timer-driven fetches | No `alarms` or `setInterval` that fetch game pages. Fetch only in direct response to a user gesture, or read the DOM the user already has open. |
| Activity without a player | Never fetch from `onStartup`, `onInstalled` or the service worker with game cookies. No requests while no game tab is focused. |
| `newdid=` and other state-changing GETs | Never issue them from code. Cache per-village data as the user visits each village. |
| Bursts | One request per user gesture. No loops over villages, players or pages. |
| Script-like headers | If a fetch is unavoidable, make it from the content script (same-origin, game cookies) rather than the service worker. Better: use no fetch at all. |
| Jitter | Remove it as a "safety" feature. It signals intent to evade and does not mask burst structure. Remove the timer instead. |
| Synthetic events | Avoid `el.click()` / `dispatchEvent` on game controls. Our own UI is fine. |
| Premium look-alikes | Avoid features that copy Plus/Gold functions: cross-village overviews built by fetching, farm-list bulk tools, report bulk open. |
| Client-side fingerprinting | Keep `web_accessible_resources` empty. Use unique, prefixed IDs and classes. Do not patch page globals or run in the MAIN world. |
| Reward ads | Do not alter the ad player. |

Audit rule of thumb for the skill: **every network request to a Travian host must trace back to a single user gesture, must not change server state, and must not repeat on a timer.** Anything else is a finding.

## 6. Open items

1. **Which extensions were enabled in the same browser profile?** `extensions/` also contains:
   - **FarmListPro** ("mass-send orchestration"; `content-rallyfill.js` fills rally-point inputs via `dispatchEvent`; `tabs`/`scripting`/`idle` permissions);
   - **automerchant** (MAIN-world `page-lock.js`, `hero-bridge.js`; `hero-puller.js` calls `resourceTile.click()` and `transferBtn.click()`, which is an automated hero resource transfer);
   - **OasisCalc** (`scanner.js` on `karte.php` with a MAIN-world bridge; actively developed 2026-11-10/11; "scanning the map automatically" is an explicit rule example);
   - **FarmListRequirements**, **travian_night_mode**, **gettertoolssearch**, **inactiveOpenerV3**.

   If FarmListPro, automerchant or OasisCalc were active, they outrank everything in section 4: they perform or prepare game actions, or scan the map. The audit skill must cover them.
2. **Ask Customer Service for the flagged timeframe** (support article 119 says they provide it). Compare it with `git log` dates of extension changes and with when each extension was enabled.
3. **Header check** (section 3.2) and **client-JS search** (section 3.3) on a logged-in page, in DevTools.
4. Check whether a sitter or dual on the account uses other tools. Support says it can tell you if a sitter or dual was involved.

## 7. Sources

- Travian game rules: https://www.travian.com/us/gamerules
- Travian support, banned avatar: https://support.travian.com/en/articles/119-what-should-i-do-if-my-avatar-is-banned
- TTQ / Resource Bar++ detection thread: https://github.com/adipiciu/Travian-scripts/issues/4
- TravianZ bot-detection discussion: https://github.com/Shadowss/TravianZ/issues/154
- Pilotrav, bot ban risk (vendor, biased): https://www.pilotrav.com/blog/is-using-a-travian-bot-safe-ban-risk
- Travibot, multihunter detection (vendor, old): https://travibot.com/en/instruction/multihunters-protection/
- 2010 bot-detection announcement: https://travianchampions.wordpress.com/2010/03/26/new-bot-detection-system-for-travian/
- 2010 crew chat: https://travianchampions.wordpress.com/2010/04/22/travian-crewchat-report-part-3-bot-detection-system-and-rules-enforcement/
- Extension detection, LinkedIn/Castle: https://blog.castle.io/detecting-browser-extensions-for-bot-detection-lessons-from-linkedin-and-castle/
- Extension fingerprinting overview (CODASPY 2017, Carnus NDSS 2020, USENIX 2021): https://blog.crawlex.net/blog/browser-extension-fingerprinting/
- Chrome `web_accessible_resources` and `use_dynamic_url`: https://developer.chrome.com/docs/extensions/reference/manifest/web-accessible-resources
- Tribal Wars "one click, one action" convention (comparable browser-game standard): https://forum.tribalwars.net/index.php?threads/resource-balancer-script.172320/page-3
