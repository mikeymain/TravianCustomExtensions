const INPUT_IDS = ['i-mins', 'i-secs', 'server-speed', 'ts-level', 'avail-troops'];

const UNIT_NAMES = {
  1: { 1: "Legionnaire", 2: "Praetorian", 3: "Imperian", 4: "Eq. Legati", 5: "Eq. Imperatoris", 6: "Eq. Caesaris", 7: "Battering Ram", 8: "Fire Catapult", 9: "Senator", 10: "Settler" },
  2: { 1: "Clubswinger", 2: "Spearman", 3: "Axeman", 4: "Scout", 5: "Paladin", 6: "Teutonic Knight", 7: "Ram", 8: "Catapult", 9: "Chief", 10: "Settler" },
  3: { 1: "Phalanx", 2: "Swordsman", 3: "Pathfinder", 4: "Theutates Th.", 5: "Druidrider", 6: "Haeduan", 7: "Ram", 8: "Trebuchet", 9: "Chieftain", 10: "Settler" },
  4: { 1: "Rat", 2: "Spider", 3: "Snake", 4: "Bat", 5: "Wild Boar", 6: "Wolf", 7: "Bear", 8: "Crocodile", 9: "Tiger", 10: "Elephant" },
  5: { 1: "Pikeman", 2: "Thorned Warrior", 3: "Guardsman", 4: "Birds of Prey", 5: "Axerider", 6: "Natarian Knight", 7: "War Elephant", 8: "Ballista", 9: "Natarian Emperor", 10: "Settler" },
  6: { 1: "Slave Militia", 2: "Ash Warden", 3: "Khopesh", 4: "Sopdu Explorer", 5: "Anhur Guard", 6: "Resheph Chariot", 7: "Ram", 8: "Stone Catapult", 9: "Nomarch", 10: "Settler" },
  7: { 1: "Mercenary", 2: "Bowman", 3: "Spotter", 4: "Steppe Rider", 5: "Marksman", 6: "Marauder", 7: "Ram", 8: "Catapult", 9: "Logades", 10: "Settler" },
  8: { 1: "Hoplite", 2: "Sentinel", 3: "Shieldsman", 4: "Zealot", 5: "Twinsteel Therion", 6: "Elpida Rider", 7: "Ram", 8: "Catapult", 9: "Ephor", 10: "Settler" },
  9: { 1: "Thrall", 2: "Shield Maiden", 3: "Berserker", 4: "Heimdall's Eye", 5: "Huskarl Rider", 6: "Valkyrie's Blessing", 7: "Ram", 8: "Catapult", 9: "Jarl", 10: "Settler" }
};

// Simplified to grab the currently active tab when the popup is opened
async function getTargetTab() {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const stored = await browser.storage.local.get([...INPUT_IDS, 'villageTroops']);
    
    INPUT_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (el && stored[id] !== undefined) el.value = stored[id];
    });

    let tab = await getTargetTab();
    const syncBadge = document.getElementById('sync-status');
    const displayBox = document.getElementById('scanned-troops-display');
    
    if (tab?.url?.includes("travian.com")) {
        const [{ result }] = await browser.scripting.executeScript({
            target: { tabId: tab.id },
            func: async () => {
                let targetVillage = null;
                let el = document.querySelector('tr.slot input[type="checkbox"][name="selectOne"]:checked') ||
                         document.querySelector('.farmListWrapper.expanded') ||
                         document.querySelector('.farmListWrapper');
                
                if (el) {
                    const wrapper = el.closest('.villageWrapper');
                    if (wrapper) {
                        const vNameNode = wrapper.querySelector('.villageName');
                        if (vNameNode) targetVillage = vNameNode.textContent.trim();
                    }
                }
                if (!targetVillage) {
                    const activeVillageEl = document.querySelector('#sidebarBoxVillages .listEntry.active .name') || document.querySelector('.villageList .active .name');
                    if (activeVillageEl) targetVillage = activeVillageEl.textContent.trim();
                }

                let fetchedTroops = null;
                try {
                    const res = await fetch('/village/statistics/troops');
                    const html = await res.text();
                    const doc = new DOMParser().parseFromString(html, 'text/html');

                    let troopsMap = {};
                    function getUnitKey(uX) {
                        if (uX > 90 || uX < 1) return null;
                        const tId = Math.ceil(uX / 10);
                        const uId = ((uX - 1) % 10) + 1;
                        return `${tId}-${uId}`;
                    }

                    const headers = doc.querySelectorAll('thead .unit img');
                    const colMap = [];
                    headers.forEach((img, index) => {
                        const match = img.className.match(/u(\d+)/);
                        if (match) {
                            const key = getUnitKey(parseInt(match[1], 10));
                            if (key) colMap[index] = key;
                        }
                    });

                    const rows = doc.querySelectorAll('tbody tr');
                    rows.forEach(row => {
                        const nameNode = row.querySelector('td.villageName');
                        if (nameNode) {
                            const vName = nameNode.textContent.trim();
                            troopsMap[vName] = {};
                            const troopCells = row.querySelectorAll('td:not(.villageName)');
                            troopCells.forEach((cell, index) => {
                                if (colMap[index]) {
                                    const num = parseInt(cell.textContent.replace(/\D/g, ''), 10);
                                    if (!isNaN(num) && num > 0) {
                                        troopsMap[vName][colMap[index]] = num;
                                    }
                                }
                            });
                        }
                    });
                    fetchedTroops = troopsMap;
                } catch (e) {
                    console.error("Fetch err", e);
                }

                return { targetVillage, fetchedTroops };
            }
        });

        if (result && result.fetchedTroops) {
            stored.villageTroops = result.fetchedTroops;
            await browser.storage.local.set({ villageTroops: result.fetchedTroops });
        }

        const vName = result?.targetVillage;

        if (vName && stored.villageTroops && stored.villageTroops[vName]) {
            syncBadge.className = 'badge sync-ok';
            syncBadge.textContent = 'Synced';

            const troops = stored.villageTroops[vName];
            let html = `<div style="font-size: 11px; margin-bottom: 6px; color: #888;">Data for <strong style="color:#e0e0e0;">${vName}</strong></div><div class="chip-container">`;
            let unitsFound = false;
            
            for (const [key, amount] of Object.entries(troops)) {
                if (key.includes('-')) {
                    const [tId, uId] = key.split('-');
                    const name = UNIT_NAMES[tId]?.[uId];
                    if (!name) continue;

                    html += `<div class="chip"><span>${name}</span> <strong>${amount}</strong></div>`;
                    unitsFound = true;
                }
            }
            html += `</div>`;
            if (!unitsFound) html = `<span class="muted">No eligible combat troops found.</span>`;
            displayBox.innerHTML = html;

        } else if (vName) {
            syncBadge.className = 'badge sync-err';
            syncBadge.textContent = 'Sync Err';
            displayBox.innerHTML = `<span class="muted" style="color:#d9534f;">Failed to fetch data for ${vName}.</span>`;
        } else {
            syncBadge.className = 'badge sync-err';
            syncBadge.textContent = 'Offline';
            displayBox.innerHTML = `<span class="muted">Could not detect active village.</span>`;
        }

    } else {
        syncBadge.className = 'badge sync-err';
        syncBadge.textContent = 'Offline';
        displayBox.innerHTML = `<span class="muted">Please navigate to Travian.</span>`;
    }
  } catch (e) { console.error(e); }
});

INPUT_IDS.forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    const saveFunc = (e) => browser.storage.local.set({ [id]: e.target.value });
    el.addEventListener('input', saveFunc);
    el.addEventListener('change', saveFunc);
  }
});

async function fetchFarmData() {
  const serverSpeed = parseFloat(document.getElementById('server-speed').value) || 1;
  const tsLevel = parseInt(document.getElementById('ts-level').value) || 0;

  let tab = await getTargetTab();

  if (!tab?.url?.includes("build.php") || !tab?.url?.includes("tt=99")) {
      throw new Error("Please run this on the Rally Point Farm List tab (build.php?gid=16&tt=99).");
  }

  const [{ result }] = await browser.scripting.executeScript({
    target: { tabId: tab.id },
    func: parseFarmsRaw,
    args: [serverSpeed, tsLevel]
  });

  if (result.error) throw new Error(result.error);
  return result;
}

function parseFarmsRaw(serverSpeed, tsLevel) {
  const UNIT_SPEEDS = {
     1: { 1: 6, 2: 5, 3: 7, 4: 16, 5: 14, 6: 10, 7: 4, 8: 3, 9: 4, 10: 5 },
     2: { 1: 7, 2: 7, 3: 6, 4: 9, 5: 10, 6: 9, 7: 4, 8: 3, 9: 4, 10: 5 },
     3: { 1: 7, 2: 6, 3: 17, 4: 19, 5: 16, 6: 13, 7: 4, 8: 3, 9: 5, 10: 5 },
     4: { 1: 20, 2: 20, 3: 20, 4: 20, 5: 20, 6: 20, 7: 20, 8: 20, 9: 20, 10: 20 },
     5: { 1: 6, 2: 5, 3: 5, 4: 16, 5: 14, 6: 10, 7: 4, 8: 3, 9: 5, 10: 5 },
     6: { 1: 7, 2: 6, 3: 7, 4: 16, 5: 15, 6: 10, 7: 4, 8: 3, 9: 4, 10: 5 },
     7: { 1: 6, 2: 6, 3: 19, 4: 19, 5: 15, 6: 14, 7: 4, 8: 3, 9: 5, 10: 5 },
     8: { 1: 6, 2: 9, 3: 8, 4: 16, 5: 6, 6: 16, 7: 4, 8: 3, 9: 5, 10: 5 },
     9: { 1: 7, 2: 7, 3: 5, 4: 9, 5: 12, 6: 9, 7: 4, 8: 3, 9: 5, 10: 5 }
  };

  const allActiveRows = Array.from(document.querySelectorAll('tr.slot')).filter(row => {
    const checkbox = row.querySelector('input[type="checkbox"][name="selectOne"]');
    return checkbox && !row.classList.contains('disabled');
  });

  if (allActiveRows.length === 0) return { error: "No active farm targets found." };

  const checkedRows = allActiveRows.filter(row => row.querySelector('input[type="checkbox"][name="selectOne"]').checked);
  const targetRows = checkedRows.length > 0 ? checkedRows : allActiveRows;

  let villages = {};
  const tsBonus = 1 + (tsLevel * 0.2);

  targetRows.forEach(row => {
    const distEl = row.querySelector('.distance span');
    if (!distEl) return;
    
    const distance = parseFloat(distEl.textContent.trim().replace(/[^0-9.,]/g, '').replace(',', '.'));
    
    let troopsAssigned = 0;
    let targetSlowestSpeed = 999;
    let targetUnits = {};

    row.querySelectorAll('.troops > div > span').forEach(span => {
      const icon = span.querySelector('i.unit_small');
      const valueEl = span.querySelector('.value');
      
      if (icon && valueEl) {
        const num = parseInt(valueEl.textContent.replace(/\D/g, ''), 10);
        if (num > 0) {
          troopsAssigned += num;
          
          const classes = icon.className;
          const tribeMatch = classes.match(/tribe(\d+)/);
          const unitMatch = classes.match(/t(\d+)/);
          
          let tId = 1, uId = 1;
          if (tribeMatch && unitMatch) {
            tId = parseInt(tribeMatch[1], 10);
            uId = parseInt(unitMatch[1], 10);
            
            const speed = (UNIT_SPEEDS[tId] && UNIT_SPEEDS[tId][uId]) ? UNIT_SPEEDS[tId][uId] : 14;
            if (speed < targetSlowestSpeed) targetSlowestSpeed = speed;
          }

          const key = tId + "-" + uId;
          targetUnits[key] = (targetUnits[key] || 0) + num;
        }
      }
    });

    if (troopsAssigned === 0 || isNaN(distance)) return;
    if (targetSlowestSpeed === 999) targetSlowestSpeed = 14;

    const realSpeed = targetSlowestSpeed * serverSpeed;
    const wrapper = row.closest('.villageWrapper');
    const vName = wrapper ? wrapper.querySelector('.villageName').textContent.trim() : 'Unknown Village';

    let timeHours = distance <= 20 ? (distance / realSpeed) : ((20 / realSpeed) + ((distance - 20) / (realSpeed * tsBonus)));
    const rttSeconds = Math.round(timeHours * 3600) * 2;

    if (!villages[vName]) {
      villages[vName] = { targets: [], maxRttSeconds: 0, selectedCount: 0 };
    }

    villages[vName].targets.push({ rtt: rttSeconds, units: targetUnits, totalConvoy: troopsAssigned });
    villages[vName].selectedCount++;
    if (rttSeconds > villages[vName].maxRttSeconds) {
      villages[vName].maxRttSeconds = rttSeconds;
    }
  });

  if (Object.keys(villages).length === 0) return { error: "Could not parse targets." };
  return { villages: villages };
}

function formatTime(seconds) {
  const h = Math.floor(seconds / 3600).toString().padStart(2, '0');
  const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
  const s = Math.floor(seconds % 60).toString().padStart(2, '0');
  return `${h}:${m}:${s}`;
}

document.getElementById('calc-troops-btn').addEventListener('click', async () => {
  try {
    const intervalSeconds = (parseInt(document.getElementById('i-mins').value || 0) * 60) + parseInt(document.getElementById('i-secs').value || 0);
    if (intervalSeconds === 0) return alert("Please enter a valid interval.");

    const data = await fetchFarmData();
    const container = document.getElementById('village-results-container');
    container.innerHTML = '';

    for (const [vName, vData] of Object.entries(data.villages)) {
      let totalTroops = 0;
      let unitBreakdown = {};
      
      vData.targets.forEach(t => {
        const waves = Math.floor(t.rtt / intervalSeconds) + 1;
        for (const [unitKey, count] of Object.entries(t.units)) {
            const needed = waves * count;
            unitBreakdown[unitKey] = (unitBreakdown[unitKey] || 0) + needed;
            totalTroops += needed;
        }
      });

      let breakdownHtml = Object.entries(unitBreakdown).map(([key, amount]) => {
          const [tId, uId] = key.split('-');
          const name = UNIT_NAMES[tId]?.[uId] || `Unit ${uId}`;
          return `<div class="chip"><span>${name}</span> <strong>${amount}</strong></div>`;
      }).join('');

      container.innerHTML += `
        <div class="res-village">
          <div class="res-header">${vName} <span class="muted">(${vData.selectedCount} targets)</span></div>
          <div class="chip-container">${breakdownHtml}</div>
          <div class="res-total">Total Needed: <span>${totalTroops}</span></div>
        </div>
      `;
    }
  } catch (e) { alert(e.message); }
});

document.getElementById('calc-interval-btn').addEventListener('click', async () => {
  try {
    const fallbackTroops = parseInt(document.getElementById('avail-troops').value) || 0;
    const data = await fetchFarmData();
    const stored = await browser.storage.local.get('villageTroops');
    const scannedTroops = stored.villageTroops || {};

    const container = document.getElementById('village-results-container');
    container.innerHTML = '';

    for (const [vName, vData] of Object.entries(data.villages)) {
      const getAvail = (unitKey) => {
          if (scannedTroops[vName] && typeof scannedTroops[vName] === 'object' && scannedTroops[vName][unitKey] !== undefined) {
              return scannedTroops[vName][unitKey];
          }
          if (typeof scannedTroops[vName] === 'number') return scannedTroops[vName];
          return fallbackTroops;
      };

      let minRequiredPerUnit = {};
      vData.targets.forEach(t => {
          for (const [unitKey, count] of Object.entries(t.units)) {
              minRequiredPerUnit[unitKey] = (minRequiredPerUnit[unitKey] || 0) + count;
          }
      });

      let hasEnoughForOneWave = true;
      let failingUnitName = "";
      for (const [unitKey, req] of Object.entries(minRequiredPerUnit)) {
          if (getAvail(unitKey) < req) {
              hasEnoughForOneWave = false;
              const [tId, uId] = unitKey.split('-');
              failingUnitName = UNIT_NAMES[tId]?.[uId] || `Unit ${uId}`;
              break;
          }
      }

      if (!hasEnoughForOneWave) {
          container.innerHTML += `
            <div class="res-village">
              <div class="res-header">${vName}</div>
              <div class="muted" style="color:#d9534f;">Need more ${failingUnitName} just for 1 wave.</div>
            </div>`;
          continue;
      }

      let low = 1;
      let high = Math.ceil(vData.maxRttSeconds) + 1;
      let bestInterval = high;

      while (low <= high) {
          let mid = Math.floor((low + high) / 2);
          let isValid = true;
          let reqForMid = {};
          
          vData.targets.forEach(t => {
              const waves = Math.floor(t.rtt / mid) + 1;
              for (const [unitKey, count] of Object.entries(t.units)) {
                  reqForMid[unitKey] = (reqForMid[unitKey] || 0) + (waves * count);
              }
          });

          for (const [unitKey, req] of Object.entries(reqForMid)) {
              if (req > getAvail(unitKey)) {
                  isValid = false;
                  break;
              }
          }

          if (isValid) {
              bestInterval = mid; 
              high = mid - 1; 
          } else {
              low = mid + 1; 
          }
      }

      let bottleneckName = "Unknown";
      let highestRatio = 0;
      let reqAtBest = {};
      
      vData.targets.forEach(t => {
          const waves = Math.floor(t.rtt / bestInterval) + 1;
          for (const [unitKey, count] of Object.entries(t.units)) {
              reqAtBest[unitKey] = (reqAtBest[unitKey] || 0) + (waves * count);
          }
      });
      
      for (const [unitKey, req] of Object.entries(reqAtBest)) {
          const avail = getAvail(unitKey);
          if (avail > 0) {
              const ratio = req / avail;
              if (ratio > highestRatio) {
                  highestRatio = ratio;
                  const [tId, uId] = unitKey.split('-');
                  bottleneckName = UNIT_NAMES[tId]?.[uId] || `Unit ${uId}`;
              }
          }
      }

      container.innerHTML += `
        <div class="res-village">
          <div class="res-header">${vName} <span class="muted">(Multi-Unit Cap)</span></div>
          <div style="font-size:12px; margin-bottom:4px; color:#e0e0e0;">Optimal Timer: <span style="color:#71d000; font-weight:bold;">${formatTime(bestInterval)}</span></div>
          <div class="muted">Bottleneck Unit: <strong style="color:#d9534f;">${bottleneckName}</strong></div>
        </div>
      `;
    }
  } catch (e) { alert(e.message); }
});