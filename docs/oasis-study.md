# Oasis spawn study

Open an English-language Travian game-world tab in your existing Brave profile. In DevTools → Sources → Snippets, create a snippet from the full contents of [oasis-study.js](../scripts/oasis-study.js) and run it. Keep this one tab open and awake throughout the experiment. Reloading stops both timers. Rerun the snippet after reloading to inspect saved results.

## Record raids

Choose your iron and clay oasis coordinates. Arrange the 1 TT + 1 HD raids in the game on your seven-minute schedule. Run the following in the DevTools console, replacing the example coordinates with your targets.

~~~js
const tiles = [[12,-8],[14,-9]];
oasisStudy.reports(tiles, 77);
~~~

This checks the first page of the offensive inbox immediately and every seven minutes for 77 minutes, opening each new report to extract counts. Opening a report may mark it read. Use a shorter list if other traffic would push study reports off that page between checks. It accepts absolute report dates in DD.MM.YY or DD.MM.YYYY format. Hidden or unrecognized troop counts are stored as unknown. Local storage retains the study across runs on that world and browser profile. Use one recorder tab per world.

## Observe spawning

Immediately after a confirmed clear, start a separate 15-minute observation at the cleared site. Leave it free of scheduled raids during this measurement.

~~~js
oasisStudy.watch([[12,-8]]);
~~~

The recorder takes a baseline and requests a fresh tile every minute through minute 15. Each sample includes its local request and receipt times, HTTP server date in UTC, tile coordinates, parsed counts or an error. Check the baseline was empty. Sampling multiple coordinates works sequentially. Sleep, background throttling, timeouts and other players can affect a run.

## Inspect and export

~~~js
const result = oasisStudy.summary(tiles);
console.table(result.windows);
console.table(result.pairs);
console.table(result.maxima);
console.table(result.trials);
copy(oasisStudy.export());
~~~

Paste the JSON into a private file. The export includes raw samples and reports. The optional coordinate filter applies to the summary call. Reports are deduplicated by ID. The seven-minute summary counts 1 TT + 1 HD arrivals exactly 420 seconds after the preceding collected report at the same target confirmed a clear. Review the denominator and the number of reports with three or more spider kills. A first report without a preceding clear is excluded. The maximum is **animals killed**, which can undercount animals present if some survived. Other players' clears and reports missed between polls are unobserved.

Each increase has a preceding and following observation time. For successive single-animal increases, the interval bounds show how far apart the two spawns could have been, assuming no intervening removals. The compatibility field tests whether five minutes for rats or six for spiders falls within those bounds. Missing samples and observed decreases break the comparison. A compatible interval does not establish an exact spawn second.

For the base-defence trial, send the single TT in the game and record the sending village's actual TT smithy level and alliance bonus percentage against the collected report, for example:

~~~js
oasisStudy.annotate("123456", 18, 0);
console.table(oasisStudy.summary().trials);
~~~

The trials table records TT survival and whether the report confirms exactly three spiders. A hidden defender row leaves the trial unconfirmed. Use the recorded conditions when comparing combat predictions. The tool makes no upgrade changes. To end both collectors early, run `oasisStudy.stop()`.
