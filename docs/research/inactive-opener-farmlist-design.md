# inactiveOpenerV3 — add opened villages to a farm list (design)

Date: 2026-11-17. Status: design only, not implemented. Extension version at time of writing: 5.1.2.

## 0. Open question: which farm list?

The extension **already** adds every collected village to a farm list before it opens tabs: the **InactiveSearch** farm list, through `POST /user/farmlists/add-village/{vid}` on inactivesearch.com (`inactivesearch_content.js:415-500`). "Add to a specific farm list" can therefore mean two things:

| Reading | What changes | Travian detection cost |
|---|---|---|
| **(a)** Let the user pick *which InactiveSearch farm list* receives the villages | inactivesearch.com only | None. The game server never sees these requests. Needs a check whether InactiveSearch supports several lists or a list id. |
| **(b)** Add the villages to an *in-game Travian farm list* (rally point, `build.php?gid=16&tt=99`) | travian.com | High. See sections 3 and 4. |

The rest of this document designs for reading (b). If (a) is meant, most of it does not apply.

## 1. How Travian farm lists work (what the repo shows)

- Farm list page: `build.php?gid=16&tt=99`, React UI. Root `.buildRallyPointFarmList` / `#rallyPointFarmList`. Each list is a `.farmListWrapper` (`.expanded` when open), with rows `table.slots tr.slot`. Target cell `td.target` holds a `karte.php?x=..&y=..` link or `.coordinateX` / `.coordinateY` (see `extensions/OasisCalc/farmlist.js:27-38`).
- Add-target form: `#farmListTargetForm` with `.listSelector` (list dropdown), `.targetSelection` with `label.input.coordinateX` / `label.input.coordinateY` inputs, `.deactivateSlot`, troop inputs (selectors from `extensions/travian_night_mode/content.js:1576-1614`).
- The map tile dialog on `karte.php` also offers "Add to farm list", which opens the same form prefilled with the tile's coordinates.
- No extension in this repo writes to an in-game farm list. FarmListPro (legacy) kept its own lists locally and only prefilled troop counts on `tt=2` with dispatched `input`/`change` events (`legacy/FarmListPro/content/content-rallyfill.js:46-48`), which is INP-02 CRITICAL.
- **Add endpoint: unverified.** No public source confirms the request. The game uses `/api/v1/...` JSON endpoints and `/api/v1/graphql` (`extensions/WorldWatch/lib/core.js:82`), so the add may be a REST call or a GraphQL mutation. To confirm, the user (not an agent) adds one target by hand on a server other than Europe 1 with DevTools → Network open, and records URL, method, body and request headers (`X-Version`, `X-Requested-With`, authorization).

## 2. How inactiveOpenerV3 works now

- Content script only on `*.inactivesearch.com` / `*.inactivesearch.it`. No content script and no host permission on travian.com.
- Panel button "Start All Pages" → `collectAndOpen()` (`inactivesearch_content.js:297`):
  1. Fetches every results page, scrapes `(x|y)` from `td.coords` and the InactiveSearch village ids.
  2. POSTs each unlisted village to the InactiveSearch farm list (batched, backoff on 429/503).
  3. Sends `START_QUEUE` with `https://<server>/karte.php?x=X&y=Y` URLs to `background.js`.
- `background.js` opens one tab per URL every `jitter(300)` ms (210-450 ms), no cap.
- Hook point for any design: the `urls` / coordinate list built in `collectAndOpen()` before `START_QUEUE`.

## 3. Options for reading (b)

### A. Call the game's add endpoint (background or content script)
- From the service worker: NET-01 (HIGH → CRITICAL, state-changing), plus `Origin: chrome-extension://` and `Sec-Fetch-Site: none`.
- From a content script on the game origin with copied headers: INP-05 CRITICAL (state-changing farm-list write). The one-action-per-click reduction does not apply: one button adds N targets.
- Loop over N villages: NET-05 HIGH.
- Also needs a list id and troop payload the extension has to invent; requests arrive without the page loads the UI makes first.
- **Verdict: FAIL.**

### B. Open the rally point form and fill it programmatically
- With submit: INP-03 CRITICAL.
- Fill only, user clicks Save: INP-03 HIGH. In practice React-controlled inputs ignore a plain `.value =`; making the game accept the value needs dispatched `input` events (INP-02 CRITICAL).
- Plus INP-06 for navigating N times.
- **Verdict: FAIL.**

### C. Assisted add through the game's own UI (recommended)
The user performs every add with trusted clicks; the extension only tracks and shows state.
- Store the run's coordinate queue and the chosen list name in `chrome.storage.local` (`farmQueue_<host>`).
- New ISOLATED content script on `*.travian.com/karte.php*` (opened tabs) shows a small read-only badge: "Farm list: <name> · 3 / 10". No clicks, no input events, no form writes. The user clicks the tile and the game's own "Add to farm list" and Save.
- Optional content script on `build.php?…tt=99` reads `table.slots tr.slot td.target` (as OasisCalc does) to mark queue entries already present → duplicate handling, read-only. Covers only rendered/expanded lists.
- List picker: a text field or dropdown in the InactiveSearch panel holding the list *name* to show as a reminder; list names can be cached read-only from the `tt=99` DOM when the user visits it. No list id is sent anywhere.
- Close/advance: the user closes the tab; the badge on the next tab shows the next count.
- **Verdict: PASS WITH WARNINGS** (see section 4). Not "automatic": the user still clicks Add and Save in each tab.

### D. Reading (a): choose the InactiveSearch list
- Pass a list id to the existing `add-village` POST if the site supports it.
- **Verdict: PASS** for Travian (no Travian traffic).

## 4. Detection audit

| Vector | A: API | B: form fill | C: assisted | D: InactiveSearch list |
|---|---|---|---|---|
| INP-01/02 synthetic input | — | **CRITICAL** (React needs `input` events) | — | — |
| INP-03 form submit / value inject | — | **CRITICAL** / HIGH | — | — |
| INP-05 game API from content script | **CRITICAL** | — | — | — |
| INP-06 automated navigation | — | HIGH | — (tabs already opened by the user's Start) | — |
| NET-01 background request to game | **CRITICAL** if BG | — | — | — |
| NET-05 cadence / parallelism | HIGH | MEDIUM | — | — |
| JS-01 / JS-05 MAIN world | — (keep ISO) | — | — | — |
| DOM-01 injected elements | — | — | MEDIUM (badge; neutral class names) | — |
| STO-01 page storage | — | — | — (`chrome.storage.local` only) | — |
| MAN-01 host permissions | new | new | LOW: new `*.travian.com` content script | — |
| TRV-07 cross-extension amplification | — | — | adds one more script per opened tab | — |
| **Result** | **FAIL** | **FAIL** | **PASS WITH WARNINGS** | **PASS** |

Conflict to decide: under the audit's own rules, *automatic* in-game farm-list add and *passes audit* exclude each other. Farm-list writes raise severity by one level, and a bulk action from one click does not qualify for the user-gesture reduction.

## 5. Recommendation

1. Confirm the reading (section 0). If (a), implement D only.
2. If (b), implement C. Do not implement A or B.
3. Prerequisite either way: fix the open TIM-04 HIGH finding first: cap tabs per Start to 5-10 and space them 1.5-4 s with jitter (`background.js` `SPAWN_DELAY_MS = 300` today).
4. Verify on a non-Europe-1 server, by the user: whether the game's add dialog remembers the last-used list, and whether `position_details.php?x=&y=` reaches the dialog in fewer clicks than `karte.php` (if so, open that URL instead).

## 6. Files (option C)

| File | Change |
|---|---|
| `extensions/inactiveOpenerV3/manifest.json` | Add ISOLATED content script for `*://*.travian.com/karte.php*` and `*://*.travian.com/build.php*`; bump version |
| `extensions/inactiveOpenerV3/inactivesearch_content.js` | List-name field in panel; write `farmQueue_<host>` (coords, list name) before `START_QUEUE` |
| `extensions/inactiveOpenerV3/travian_badge.js` (new) | Read queue; show read-only badge on `karte.php`; on `tt=99` read target cells to mark duplicates and cache list names |
| `extensions/inactiveOpenerV3/background.js` | Tab cap + 1.5-4 s jitter (TIM-04 fix) |
| Portfolio `projects/travian-extensions/inactiveOpenerV3` + usage docs | Mirror runtime files and document the flow |

Run `/anti-detection-audit inactiveOpenerV3` after implementation.
