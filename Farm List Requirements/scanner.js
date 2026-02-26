// Runs quietly on every Travian page load
(function() {
  // ONLY run on the Troops Statistics page. Ignore Rally Point.
  if (!window.location.href.includes('/village/statistics/troops')) return;

  browser.storage.local.get('villageTroops').then(data => {
    let troopsMap = data.villageTroops || {};
    let dataUpdated = false;

    // Dynamically maps units 1-90 to their respective Tribe/Unit IDs
    function getUnitKey(uX) {
        if (uX > 90 || uX < 1) return null; 
        const tId = Math.ceil(uX / 10);
        const uId = ((uX - 1) % 10) + 1;
        return `${tId}-${uId}`;
    }

    const headers = document.querySelectorAll('thead .unit img');
    const colMap = [];
    
    headers.forEach((img, index) => {
      const match = img.className.match(/u(\d+)/);
      if (match) {
          const key = getUnitKey(parseInt(match[1], 10));
          if (key) colMap[index] = key;
      }
    });

    const rows = document.querySelectorAll('tbody tr');
    rows.forEach(row => {
      const nameNode = row.querySelector('td.villageName');
      if (nameNode) {
        const vName = nameNode.textContent.trim();
        
        // ALWAYS wipe the old data for this village to prevent ghost troops on refresh
        troopsMap[vName] = {}; 
        
        const troopCells = row.querySelectorAll('td:not(.villageName)');
        troopCells.forEach((cell, index) => {
          if (colMap[index]) {
            const num = parseInt(cell.textContent.replace(/\D/g, ''), 10);
            if (!isNaN(num) && num > 0) {
              troopsMap[vName][colMap[index]] = num;
              dataUpdated = true;
            }
          }
        });
      }
    });

    if (dataUpdated) {
      browser.storage.local.set({ villageTroops: troopsMap });
    }
  });
})();