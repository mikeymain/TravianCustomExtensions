/**
 * hero-sync.js — Hero attribute retrieval via JSON API
 */

async function syncHeroStats() {
  const syncBtn = document.getElementById("_vpsync-hero");
  if (syncBtn) {
    syncBtn.innerText = "\u{1F504} Syncing...";
    syncBtn.disabled = true;
  }

  try {
    await sleep(800 + Math.random() * 1500);
    const res = await fetch("/api/v1/hero/v2/screen/attributes", {
      credentials: "include",
      referrer: location.origin + "/hero",
      headers: {
        Accept: "application/json",
        "Accept-Language": navigator.language || "en-US,en;q=0.9",
      },
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    debug("HERO", "API response keys: " + Object.keys(data).join(", "));
    const hero = data.hero;
    if (!hero) throw new Error("No hero data in API response");

    let dataFound = false;

    // Health (percentage 0–100)
    if (typeof hero.health === "number") {
      document.getElementById("_vpmax-hp").value = Math.max(
        1,
        Math.ceil(hero.health - 8),
      );
      dataFound = true;
    }

    // Speed (fields/hour)
    if (typeof hero.speed === "number") {
      document.getElementById("_vpspeed").value = hero.speed;
      dataFound = true;
    }

    // Fighting strength (offense power)
    const attrs = hero.attributes;
    if (attrs && attrs.power && typeof attrs.power.value === "number") {
      document.getElementById("_vphero-off").value = attrs.power.value;
      dataFound = true;
    }

    // Def bonus (damage reduction)
    if (attrs && attrs.defBonus && typeof attrs.defBonus.value === "number") {
      document.getElementById("_vpdmg-red").value = attrs.defBonus.value;
    } else {
      document.getElementById("_vpdmg-red").value = 0;
    }

    if (!dataFound) {
      throw new Error("Hero stats not found in API response.");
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
