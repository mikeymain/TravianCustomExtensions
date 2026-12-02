const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const source = readFileSync(path.join(__dirname, "../scripts/oasis-study.js"), "utf8");
const fixture = readFileSync(path.join(__dirname,
  "../extensions/legacy/FarmListPro/test/fixtures/report-hit-13108458.html"), "utf8");

function session(respond, seed) {
  const dom = new JSDOM("", {url:"https://test.travian.com", runScripts:"outside-only"});
  const w = dom.window;
  Object.assign(w, { fetch:respond, AbortSignal, AbortController });
  if (seed) w.localStorage.setItem("travian.oasisStudy.v1", JSON.stringify(seed));
  w.eval(source);
  return w.oasisStudy;
}

test("reads split troop tables, deduplicates inbox and checks seven-minute arrivals", async () => {
  const inbox = '<a href="/report?id=1">A</a><a href="/report?id=2">B</a><a href="/report?id=2">B</a>';
  const body = id => {
    const units = (ids, counts) => '<table><tbody class="units"><tr>' +
      ids.map(n => '<td class="uniticon"><img class="unit u'+n+'"></td>').join("") +
      '</tr></tbody><tbody class="units">' + ["troopCount_small","troopDead_small"].map((m,j) =>
        '<tr><th><i class="'+m+'"></i></th>'+counts[j].map(n=>'<td class="unit">'+n+'</td>').join("")+'</tr>').join("")+'</tbody></table>';
    return fixture.split('<div class="role attacker">')[0].replace(/class="subject">[^<]+/, 'class="subject">Oasis (3|4)')
      .replace(/\d\d\.\d\d\.\d\d, \d\d:\d\d:\d\d/, '01.05.26, 10:'+(id===1?'00':'07')+':00') +
      '<div class="role attacker">'+units([24,26],[[1,1],[0,0]])+'</div><div class="role defender">'+units([31,32],[[0,3],[0,3]])+'</div></div>';
  };
  const tool = session(async url => new Response(url.endsWith("offensive") ? inbox : body(Number(url.at(-1)))));
  await tool.reports([[3,4]],0);
  assert.equal(tool.summary().eligibleReports,1);
  assert.equal(tool.summary().maxima.spider,3);
  assert.equal(tool.summary().threeOrMoreSpiderKills,1);
});

test("reads garrison and HTTP clock, keeps unreadable counts unknown", async () => {
  let count = "1";
  const tool = session(async () => Response.json({html:'<h1>Unoccupied oasis (3|4)</h1><table id="troop_info"><tr><td><img class="unit u32"></td><td class="val">'+count+'</td></tr></table>'},
    {headers:{Date:"Wed, 25 Nov 2026 10:00:00 GMT"}}));
  await tool.watch([[3,4]],0);
  count = "?";
  await tool.watch([[3,4]],0);
  const [a,b] = JSON.parse(tool.export()).samples;
  assert.equal(a.animals.spider,1);
  assert.ok(a.serverUTC);
  assert.ok(b.error);
  assert.equal(b.animals,undefined);
});

test("bounds the interval between two observed increases", () => {
  const samples = [0,1,5,6].map((min,i) => ({run:1,tile:"3|4",
    animals:{rat:[0,1,1,2][i]}, serverUTC:new Date(Date.UTC(2026,10,25,10,min)).toUTCString()}));
  const tool = session(null,{samples,reports:{}});
  const second = JSON.parse(tool.export()).summary.windows[1];
  assert.deepEqual(second.intervalSeconds,[240,360]);
  assert.equal(second.compatible,true);
});
