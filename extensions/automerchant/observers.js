/**
 * Travian NPC Resource Helper - Observers
 * MutationObservers for NPC dialog and market send.
 */
/* global NPC */

// ---- Needed Amounts Storage ----
NPC.PullDialogObserver = {
  STORAGE_KEY: NPC.STORAGE_KEYS.NEEDED_AMOUNTS,

  saveNeededAmounts(amounts, village, remain) {
    try {
      localStorage.setItem(
        this.STORAGE_KEY,
        JSON.stringify({
          timestamp: Date.now(),
          amounts,
          village: village || null,
          remain: remain || 0,
        }),
      );
    } catch (e) {
      NPC.log.warn("Failed to save needed amounts", e);
    }
  },

  /** Parses and returns stored data, or null if missing/expired. Removes expired entries. */
  _loadStoredData() {
    try {
      const stored = localStorage.getItem(this.STORAGE_KEY);
      if (!stored) return null;
      const data = JSON.parse(stored);
      if (Date.now() - data.timestamp > 30 * 60 * 1000) {
        localStorage.removeItem(this.STORAGE_KEY);
        return null;
      }
      return data;
    } catch (e) {
      return null;
    }
  },

  loadNeededAmounts() {
    return this._loadStoredData()?.amounts ?? null;
  },

  loadNeededVillage() {
    return this._loadStoredData()?.village ?? null;
  },

  loadNeededRemain() {
    return this._loadStoredData()?.remain ?? 0;
  },

  updateNeededAmounts() {
    const npcData = NPC.ResourceParser.parseNPCDialog();
    this.saveNeededAmounts(
      npcData.needed,
      this._getCurrentVillageInfo(),
      npcData.remain,
    );
  },

  _getCurrentVillageInfo() {
    const params = new URLSearchParams(location.search);
    let did = params.get("newdid") || params.get("did") || null;
    let name = null;
    let x = null,
      y = null;

    // Fallback: hero status link always contains the current village's newdid
    if (!did) {
      const heroLink = document.querySelector('.heroStatus a[href*="newdid="]');
      if (heroLink) {
        const m = heroLink.href.match(/[?&]newdid=(\d+)/);
        if (m) did = m[1];
      }
    }

    const nameEl = document.querySelector(
      "#sidebarBoxVillagelist .listEntry.active .name, " +
        ".villageList .listEntry.active .name, " +
        ".villageList .active .name, " +
        ".activeVillage .name, " +
        '[class*="villagelist"] .active .name, ' +
        '[class*="villageList"] .active .name',
    );
    name = nameEl?.innerText?.trim() || null;

    // Read Travian.Game.village from page world via minimal-mutation bridge.
    // Uses documentElement.dataset instead of a visible child div (1 fewer DOM mutation).
    const bk = "_d" + Math.random().toString(36).slice(2, 8);
    const script = document.createElement("script");
    script.textContent =
      `(function(){try{` +
      `var v=window.Travian&&window.Travian.Game&&window.Travian.Game.village;` +
      `if(v)document.documentElement.dataset['${bk}']=JSON.stringify({id:v.id,name:v.name,x:v.x,y:v.y});` +
      `}catch(e){}})();`;
    document.documentElement.appendChild(script);
    script.remove();

    try {
      const raw = document.documentElement.dataset[bk];
      if (raw) {
        delete document.documentElement.dataset[bk];
        const v = JSON.parse(raw);
        if (v.id && !did) did = String(v.id);
        if (v.name && !name) name = v.name;
        if (v.x != null) x = String(v.x);
        if (v.y != null) y = String(v.y);
      }
    } catch (e) {}

    return did || name ? { did, name, x, y } : null;
  },
};

// ---- Hero Page Observer (display-only indicator) ----
NPC.HeroPageObserver = {
  init() {
    if (this._isHeroPage() || this._isMarketplace()) {
      this._showNeededIndicator();
    }
  },

  _isHeroPage() {
    return (
      window.location.href.includes("/hero") ||
      document.querySelector("#heroV2") !== null ||
      document.querySelector(".heroV2Inventory") !== null
    );
  },

  _isMarketplace() {
    return window.location.href.includes("/build.php?gid=17&t=5");
  },

  _showNeededIndicator() {
    // dont show on adventure tab
    const isAdventureTab =
      window.location.pathname.includes("/hero/adventures") ||
      document.querySelector(".adventureWrapper, #adventureList") !== null;
    if (isAdventureTab) return;

    const amounts = NPC.PullDialogObserver.loadNeededAmounts();
    if (!amounts) return;

    const neededList = [];
    for (let i = 0; i < 4; i++) {
      if (amounts[i] > 0)
        neededList.push({
          name: NPC.RESOURCE_NAMES[i],
          icon: NPC.RESOURCE_ICONS[i],
          amount: amounts[i],
        });
    }
    if (neededList.length === 0) return;

    const INDICATOR_STYLE =
      "position:fixed;bottom:165px;right:512px;" +
      "background:linear-gradient(135deg,#5a9e2f,#3a6d12);color:#fff;" +
      "padding:12px 16px;border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,0.25);" +
      "z-index:10000;font-family:Verdana,sans-serif;font-size:12px;max-width:260px;";
    const BTN_STYLE =
      "margin-top:6px;padding:5px 10px;" +
      "background:rgba(255,255,255,0.15);border:1px solid rgba(255,255,255,0.3);" +
      "border-radius:4px;color:#fff;cursor:pointer;width:100%;font-size:11px;font-family:inherit;";
    const STEPPER_BTN_STYLE =
      "padding:1px 8px;background:rgba(255,255,255,0.15);border:1px solid rgba(255,255,255,0.35);" +
      "border-radius:3px;color:#fff;cursor:pointer;font-size:14px;line-height:1.4;font-family:inherit;";

    // Randomise internal IDs per-session so scanners can't target stable selectors
    const sfx = Math.random().toString(36).slice(2, 8);
    const ID = {
      wrap: "_w" + sfx,

      close: "_c" + sfx,
      dec: "_d" + sfx,
      inc: "_i" + sfx,
      val: "_v" + sfx,
    };

    let split = 1;

    const indicator = document.createElement("div");
    indicator.id = ID.wrap;
    indicator.style.cssText = INDICATOR_STYLE;

    const village = NPC.PullDialogObserver.loadNeededVillage();

    const COPY_BTN_STYLE =
      "padding:1px 6px;margin-left:6px;background:rgba(255,255,255,0.15);" +
      "border:1px solid rgba(255,255,255,0.35);border-radius:3px;color:#fff;" +
      "cursor:pointer;font-size:11px;line-height:1.4;font-family:inherit;";

    const total = NPC.PullDialogObserver.loadNeededRemain();
    const renderRows = () => {
      let html = `<div style="font-weight:700;margin-bottom:${village?.name ? 2 : 6}px;">Resources Needed</div>`;
      if (village?.name) {
        html += `<div style="font-size:10px;opacity:0.75;margin-bottom:6px;">for ${village.name} (${total})</div>`;
      }
      neededList.forEach((item) => {
        const per = split > 1 ? Math.floor(item.amount / split) : item.amount;
        const perStr =
          split > 1
            ? `<span style="opacity:0.6;font-size:10px;margin-left:4px;">× ${split} = ${item.amount}</span>`
            : "";
        html += `<div style="display:flex;align-items:center;margin:3px 0;">
					<span style="margin-right:5px;">${item.icon}</span>
					<span style="flex:1;">${item.name}</span>
					<span style="font-weight:700;">+ ${per}${perStr}</span>
					<button class="_npc-copy" data-val="${per}" style="${COPY_BTN_STYLE}">&#x2398;</button>
				</div>`;
      });

      // Split stepper
      html +=
        `<div style="display:flex;align-items:center;justify-content:space-between;` +
        `margin-top:8px;padding-top:7px;border-top:1px solid rgba(255,255,255,0.2);">` +
        `<span style="font-size:10px;opacity:0.8;">Deliveries:</span>` +
        `<div style="display:flex;align-items:center;gap:6px;">` +
        `<button id="${ID.dec}" style="${STEPPER_BTN_STYLE}" ${split <= 1 ? "disabled" : ""}>−</button>` +
        `<span id="${ID.val}" style="font-weight:700;min-width:14px;text-align:center;">${split}</span>` +
        `<button id="${ID.inc}" style="${STEPPER_BTN_STYLE}" ${split >= 9 ? "disabled" : ""}>+</button>` +
        `</div></div>`;

      html += `<button id="${ID.close}" style="${BTN_STYLE}margin-top:8px;">Dismiss</button>`;
      return html;
    };

    const rebind = () => {
      indicator.innerHTML = renderRows();

      indicator.querySelectorAll("._npc-copy").forEach((btn) => {
        btn.addEventListener("click", () => {
          navigator.clipboard.writeText(btn.dataset.val).then(() => {
            const orig = btn.textContent;
            btn.textContent = "\u2713";
            setTimeout(() => {
              btn.textContent = orig;
            }, 900);
          });
        });
      });

      indicator.querySelector("#" + ID.dec).addEventListener("click", () => {
        if (split <= 1) return;
        split--;
        rebind();
      });
      indicator.querySelector("#" + ID.inc).addEventListener("click", () => {
        if (split >= 9) return;
        split++;
        rebind();
      });

      indicator.querySelector("#" + ID.close).addEventListener("click", () => {
        localStorage.removeItem(NPC.PullDialogObserver.STORAGE_KEY);
        indicator.remove();
      });
    };

    rebind();
    document.body.appendChild(indicator);
  },
};

// ---- NPC Dialog Observer ----
NPC.NPCObserver = {
  observer: null,

  start() {
    this.observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE) this._checkNode(node);
        }
      }
    });
    this.observer.observe(document.body, { childList: true, subtree: true });
    this._checkNode(document.body);
    this._setupExchangeButtonListener();
  },

  _setupExchangeButtonListener() {
    document.addEventListener(
      "click",
      (e) => {
        const btn = e.target.closest("button.exchange");
        if (!btn) return;
        const troopAction = btn.closest(".action.troop");
        if (!troopAction) return;
        const troopClass = Array.from(troopAction.classList).find((c) =>
          /^troopt\d+$/.test(c),
        );
        if (!troopClass) return;
        const unitId = parseInt(troopClass.replace("troopt", ""), 10);
        if (!unitId) return;
        sessionStorage.setItem(
          NPC.STORAGE_KEYS.PENDING_TROOP,
          JSON.stringify({ unitId, time: Date.now() }),
        );
      },
      true,
    );
  },

  stop() {
    this.observer?.disconnect();
  },

  _checkNode(node) {
    const npc =
      node.querySelector?.("#npc") ||
      (node.id === "npc" ? node : null) ||
      node.querySelector?.(".exchangeResources");
    if (npc && !document.querySelector("#_rh-ui")) {
      NPC.PullDialogObserver.updateNeededAmounts();
      this._watchDesiredInputs();
      setTimeout(
        () => {
          NPC.UIManager.createUI();
          NPC.RatioDistributor.init();
        },
        NPC._rand(80, 180),
      );
    }
  },

  _watchDesiredInputs() {
    let debounceTimer = null;
    const onDesiredChange = () => {
      NPC.PullDialogObserver.updateNeededAmounts();
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(
        () => NPC.UIManager.refresh(),
        NPC._rand(250, 400),
      );
    };
    for (let i = 0; i < 4; i++) {
      const input = document.querySelector(`input[name="desired${i}"]`);
      if (input && !input._npcWatched) {
        input._npcWatched = true;
        input.addEventListener("change", onDesiredChange);
        input.addEventListener("keyup", onDesiredChange);
      }
    }
  },
};
