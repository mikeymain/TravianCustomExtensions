# Publishing TravianQoL to the Chrome Web Store

Written 2026-08-19, against the current `extensions/TravianQoL/manifest.json`
(MV3, version 0.1.0).

## 0. Read this first — three things that can sink the review

These are specific to this extension, not generic advice. Decide on them
before you pay the developer fee.

**The name uses someone else's trademark.** "Travian" is Travian Games GmbH's
mark. The store's [impersonation and trademark policy][trademark] rejects
listings whose name or icon implies affiliation with a brand the developer does
not own. A descriptive, non-leading form is the usual way through — e.g. name
it **"QoL Tools for Travian Legends"**, and put "Not affiliated with or
endorsed by Travian Games GmbH." as the first line of the store description.
Leading with the bare brand name is the version that gets pulled.

**Travian's own game rules are a separate risk from the store's.** Travian's
terms restrict third-party tools that automate play. Nothing here sends
requests to the game — the features read the DOM and annotate it, and the
context-menu calculator only opens on a click — but a public listing is
discoverable by the publisher in a way an unpacked local extension is not. If
Travian files a complaint the store removes the item; that is their call, not
Google's. Worth a deliberate decision, not a surprise.

**The `skip-ads` feature is the most likely single rejection cause.** It runs
on `media.oadts.com` and skips the builder-bonus video. Reviewers read ad
circumvention unfavourably even when the ad is the user's own game reward.
Given every feature toggles independently, the low-risk path is to ship
without it — drop `features/skip-ads/index.js` from `manifest.json`'s two
`content_scripts` blocks and drop `*://media.oadts.com/*` from
`host_permissions`. That also removes a whole non-Travian host from the
permission list you would otherwise have to justify.

## 1. One-time account setup

1. Go to the [Developer Dashboard][dashboard] and sign in with the Google
   account that should own the listing. This is permanent — transferring an
   item later is a support request, so do not use a throwaway.
2. Pay the **$5 one-time** registration fee.
3. Set up the publisher account: a display name, a contact email, and verify
   that email. Unverified contact email blocks publishing.

## 2. Build the upload zip

```powershell
# From the repo root. Dot-source style avoids the execution-policy block that
# `powershell -File` hits on this machine.
& .\scripts\package-extension.ps1 -Name TravianQoL
# -> dist/travianqol-0.1.0.zip
```

The script stages a copy, strips dot-files/markdown/tests, checks the manifest
(MV3, description ≤ 132 chars, 128px icon), and writes the zip with
`manifest.json` at the **root** and forward-slash entry names. Do not zip the
folder from Explorer instead: that nests everything under `TravianQoL/`, which
the store rejects, and Windows PowerShell's `Compress-Archive` writes
backslash entry names that the spec forbids.

Sanity check before uploading — load `dist/travianqol-0.1.0.zip` by unzipping
it somewhere fresh and using **Load unpacked** on that folder. If the packaged
copy works, the upload will.

## 3. Listing assets you still need

The zip is not enough; the listing form requires these and none of them exist
in the repo yet.

| Asset | Requirement | Status |
| --- | --- | --- |
| Store icon | 128×128 PNG | ✅ `icon128.png` |
| Screenshots | 1–5, **1280×800** or 640×400 PNG/JPEG | ❌ need at least one |
| Small promo tile | 440×280 PNG — optional, but required to ever be featured | ❌ |
| Privacy policy URL | Required whenever you collect *anything* | See §5 |

Good screenshots here: the QoL popup's feature list, the Loot Calculator tab,
and a report page showing the unit-count badges. Take them at 1280×800 exactly
— the store letterboxes anything else and it looks sloppy.

Smaller icon sizes (16/32/48) are not required by the store but Chrome
downscales the 128 for the toolbar and extensions page. Adding them to
`manifest.json`'s `icons` block is a cheap polish win.

## 4. Filling in the listing

- **Single purpose** (required free-text): the store requires one narrow
  purpose per item. Say it plainly: *"Adds optional on-page quality-of-life
  improvements to the Travian Legends browser game: sorting, totals, and a
  troop carry-capacity calculator."* A list of unrelated features reads as
  multiple purposes and gets bounced.
- **Category**: Workflow & Planning, or Games.
- **Permission justifications** — one box per permission, all mandatory:
  - `storage` — "Stores the user's feature toggles and per-server calculator
    defaults locally. Nothing is transmitted."
  - `contextMenus` — "Adds the 'Calculate Troops Needed' right-click item that
    opens the carry-capacity calculator on selected text."
  - **host permissions** (the `travian.*` list) — "The extension only modifies
    pages of the Travian Legends game itself; each regional domain is a
    separate server of the same game." Listing the domains explicitly, as the
    manifest already does, reviews far better than `<all_urls>`.
- **Remote code**: answer **No**. Everything executes from the package —
  verified: no `eval`, no `new Function`, no dynamic `import()`, no `fetch`.

## 5. Data disclosure and the privacy policy

On the Privacy tab you must certify what you collect. For this extension the
honest answer is **nothing**: all state lives in `chrome.storage.local` /
`chrome.storage.sync` and never leaves the browser. Tick no data-collection
categories and check the three usage-compliance boxes.

If you tick nothing, a privacy policy URL is generally still requested. A
one-paragraph page on any URL you control is enough — a GitHub Pages page or a
public gist works. State: what is stored, that it stays in the browser, that it
is never sold or transferred, and how to remove it (uninstall the extension).

## 6. Submit

Upload the zip → fill the listing, privacy, and distribution tabs → set
visibility (**Unlisted** is a good first submission: it still gets reviewed, so
you learn whether the trademark and skip-ads calls above hold, without the
listing being publicly discoverable while you find out) → **Submit for review**.

Expect a few days; a first submission from a new developer account can take
longer. Rejections come by email with a policy code — fix and resubmit rather
than filing an appeal, unless you think the reviewer is factually wrong.

## 7. Updating later

Bump `version` in `manifest.json` (the store refuses a re-upload at the same
version), re-run the package script, and upload the new zip to the existing
item. Every update goes through review again. Users get the update
automatically within a few hours of approval.

[dashboard]: https://chrome.google.com/webstore/devconsole
[trademark]: https://developer.chrome.com/docs/webstore/program-policies/impersonation-and-intellectual-property
