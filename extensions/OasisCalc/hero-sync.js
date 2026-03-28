/**
 * hero-sync.js — Hero attribute retrieval
 */

async function syncHeroStats() {
  const syncBtn = document.getElementById("_vpsync-hero");
  if (syncBtn) {
    syncBtn.innerText = "\u{1F504} Syncing...";
    syncBtn.disabled = true;
  }

  try {
    // Fetch hero page as document (same-origin, with credentials)
    // Uses referrer matching current page to look like navigation
    await sleep(800 + Math.random() * 1500);
    const res = await fetch("/hero/attributes", {
      credentials: "include",
      referrer: window.location.href,
      headers: {
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": navigator.language || "en-US,en;q=0.9",
      },
    });
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, "text/html");

    let dataFound = false;

    // 1. Extract Health
    const healthIcon = doc.querySelector(".attributeHealth_medium");
    if (healthIcon) {
      let el = healthIcon.parentElement.nextElementSibling;
      while (el) {
        if (el.classList.contains("value")) {
          const hp = parseInt(el.innerText.replace(/\D/g, ""));
          if (!isNaN(hp)) {
            document.getElementById("_vpmax-hp").value = Math.max(1, hp - 8);
            dataFound = true;
          }
          break;
        }
        el = el.nextElementSibling;
      }
    }

    // 2. Extract Speed
    const speedIcon = doc.querySelector(".attributeSpeed_medium");
    if (speedIcon) {
      let el = speedIcon.parentElement.nextElementSibling;
      if (el && el.classList.contains("speedValue")) {
        const spd = parseInt(el.innerText.replace(/\D/g, ""));
        if (!isNaN(spd)) {
          document.getElementById("_vpspeed").value = spd;
          dataFound = true;
        }
      }
    }

    // 3. Extract Fighting Strength (Hero Offense)
    const strIcon = doc.querySelector(".attributeStrength_medium");
    if (strIcon) {
      let el = strIcon.parentElement.nextElementSibling;
      while (el) {
        if (el.classList.contains("inputRatio")) {
          const denom = el.querySelector(".denominator .value");
          if (denom) {
            const off = parseInt(denom.innerText.replace(/\D/g, ""));
            if (!isNaN(off)) {
              document.getElementById("_vphero-off").value = off;
              dataFound = true;
            }
          }
          break;
        }
        el = el.nextElementSibling;
      }
    }

    // 4. Extract Damage Reduction
    const benefits = doc.querySelectorAll(".heroEquipmentBenefits .benefit");
    let foundDmgRed = false;
    benefits.forEach((b) => {
      const text = b.innerText.toLowerCase();
      if (text.includes("damage reduction")) {
        const dmg = parseInt(text.replace(/\D/g, ""));
        if (!isNaN(dmg)) {
          document.getElementById("_vpdmg-red").value = dmg;
          foundDmgRed = true;
          dataFound = true;
        }
      }
    });
    if (!foundDmgRed) document.getElementById("_vpdmg-red").value = 0;

    if (!dataFound) {
      throw new Error(
        "Stats not found. Page might still be loading or DOM layout changed.",
      );
    }

    saveSettings();
    renderResults();

    if (syncBtn) {
      syncBtn.innerText = "\u2705 Synced!";
      syncBtn.title = "Successfully synced";
      setTimeout(() => {
        syncBtn.innerText = "\u{1F504} Update";
        syncBtn.disabled = false;
      }, 2000);
    }
  } catch (error) {
    if (syncBtn) {
      syncBtn.innerText = "\u274C Sync Failed";
      syncBtn.title = error.message;
      setTimeout(() => {
        syncBtn.innerText = "\u{1F504} Update";
        syncBtn.disabled = false;
      }, 3000);
    }
  }
}
