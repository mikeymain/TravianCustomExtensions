/**
 * Travian NPC Resource Helper - UI Manager
 * Tribe is auto-detected but can be manually overridden via dropdown.
 * Pull tab replaced with read-only resource needs display.
 */
/* global NPC */

NPC.UIManager = {
  containerEl: null,
  _activeFaction: null,
  _dismissed: false,

  createUI() {
    if (document.querySelector("#_rh-ui")) return;
    if (this._dismissed) return;

    const npcTable = document.querySelector("#npc");
    if (!npcTable) return;

    // Auto-detect tribe
    const detectedFaction = NPC.TribeDetector.detect();
    this._activeFaction = detectedFaction;

    this.containerEl = document.createElement("div");
    this.containerEl.id = "_rh-ui";
    this.containerEl.innerHTML = `
            <div class="_r-panel">
                <div class="_r-tabs">
                    <button type="button" class="_r-tab active" data-tab="needs">Needs</button>
                    <button type="button" class="_r-tab" data-tab="troops">Troop Calc</button>
                </div>

                <!-- Needs Tab (read-only display) -->
                <div class="_r-tab-content" id="_r-tab-needs">
                    <div class="_r-summary" id="_rh-summary"></div>
                </div>

                <!-- Troop Calculator Tab -->
                <div class="_r-tab-content" id="_r-tab-troops" style="display:none;">
                    <div class="_r-troop-calc">
                        <div class="_r-tribe-selector-row">
                            <select id="_r-tribe-select" class="_r-select _r-tribe-select"></select>
                            <select id="_r-server-type" class="_r-select _r-server-type-select">
                                <option value="classic">Classic (3 tribes)</option>
                                <option value="rebalanced">Rebalanced (6 tribes)</option>
                            </select>
                        </div>
                        <div id="_r-troop-body"></div>
                    </div>
                </div>
            </div>
        `;

    // Insert after native "exchange resources" gold button if present
    const redeemEl = npcTable.parentNode.querySelector(
      "button.gold.exchange, button.exchange.gold",
    );
    if (redeemEl) {
      redeemEl.insertAdjacentElement("afterend", this.containerEl);
    } else {
      npcTable.parentNode.appendChild(this.containerEl);
    }

    // Tab switching
    this.containerEl.querySelectorAll("._r-tab").forEach((tab) => {
      tab.addEventListener("click", () => this._switchTab(tab.dataset.tab));
    });

    // Populate tribe selector
    this._buildTribeSelector(detectedFaction);

    // Build troop list for active faction
    this._renderTroopBody();

    this.refresh();
    this._autoSelectTroopFromContext();
  },

  _buildTribeSelector(detectedFaction) {
    const select = document.querySelector("#_r-tribe-select");
    if (!select) return;

    // Server type selector
    const serverSelect = document.querySelector("#_r-server-type");
    if (serverSelect) {
      serverSelect.value = NPC.serverType;
      serverSelect.addEventListener("change", (e) => {
        NPC.applyServerType(e.target.value);
        NPC.TroopCalculator.selectedTroop = null;
        this._populateTribeOptions(detectedFaction);
        this._renderTroopBody();
      });
    }

    this._populateTribeOptions(detectedFaction);

    select.addEventListener("change", (e) => {
      this._activeFaction = e.target.value || null;
      NPC.TroopCalculator.selectedTroop = null;
      this._renderTroopBody();
    });
  },

  _populateTribeOptions(detectedFaction) {
    const select = document.querySelector("#_r-tribe-select");
    if (!select) return;

    const prevValue = this._activeFaction;
    select.innerHTML = "";

    // Sort tribes by id for consistent order
    const tribes = Object.entries(NPC.TROOP_DATA).sort(
      (a, b) => a[1].id - b[1].id,
    );

    for (const [key, data] of tribes) {
      const opt = document.createElement("option");
      opt.value = key;
      opt.textContent =
        key === detectedFaction ? `${data.name} (detected)` : data.name;
      select.appendChild(opt);
    }

    // Restore previous selection if still available, else use detected
    if (prevValue && NPC.TROOP_DATA[prevValue]) {
      select.value = prevValue;
      this._activeFaction = prevValue;
    } else if (detectedFaction && NPC.TROOP_DATA[detectedFaction]) {
      select.value = detectedFaction;
      this._activeFaction = detectedFaction;
    } else {
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "— Select tribe —";
      placeholder.selected = true;
      placeholder.disabled = true;
      select.insertBefore(placeholder, select.firstChild);
      this._activeFaction = null;
    }
  },

  _renderTroopBody() {
    const body = document.querySelector("#_r-troop-body");
    if (!body) return;

    const factionData = this._activeFaction
      ? NPC.TROOP_DATA[this._activeFaction]
      : null;

    if (!factionData) {
      body.innerHTML = `
                <div class="_r-info-block warn">
                    Select your tribe above, or visit a building page to auto-detect.
                </div>
            `;
      return;
    }

    let unitListHTML = "";
    factionData.troops.forEach((troop, idx) => {
      unitListHTML += `<div class="_r-unit-item" data-idx="${idx}">
                ${NPC.Utils.unitIcon(troop.unit)}
                <span>${troop.name}</span>
            </div>`;
    });

    body.innerHTML = `
            <div class="_r-field">
                <div class="_r-unit-section-header">
                    <label class="_r-label">Choose a unit</label>
                    <span class="_r-unit-hint">click to select</span>
                </div>
                <div class="_r-unit-list" id="_r-unit-list">${unitListHTML}</div>
            </div>

            <div id="_r-troop-cost" style="display:none;"></div>
            <div id="_r-can-build" style="display:none;"></div>

            <div class="_r-field" id="_r-build-wrap" style="display:none;">
                <label class="_r-label">Build amount</label>
                <div class="_r-build-row">
                    <input type="number" id="_r-build-count" class="_r-input" min="0" value="0" />
                    <button type="button" id="_r-build-max" class="_r-btn _r-btn-small" title="Set to max buildable">Max</button>
                </div>
            </div>

            <div id="_r-resource-preview" style="display:none;"></div>
        `;

    // Attach events
    body.querySelectorAll("._r-unit-item").forEach((item) => {
      item.addEventListener("click", () => this._selectTroop(item.dataset.idx));
    });
    document
      .querySelector("#_r-build-count")
      .addEventListener("input", () => this._updatePreview());
    document
      .querySelector("#_r-build-max")
      .addEventListener("click", () => this._setMaxTroops());
  },

  _autoSelectTroopFromContext(attempt = 0) {
    if (!this._activeFaction) return;
    const troops = NPC.TROOP_DATA[this._activeFaction].troops;

    // Primary: use the exchange button click captured before the dialog opened
    try {
      const stored = sessionStorage.getItem(NPC.STORAGE_KEYS.PENDING_TROOP);
      if (stored) {
        const { unitId, time } = JSON.parse(stored);
        if (Date.now() - time < 15000) {
          const idx = troops.findIndex((t) => t.unit === "u" + unitId);
          if (idx >= 0) {
            sessionStorage.removeItem(NPC.STORAGE_KEYS.PENDING_TROOP);
            this._switchTab("troops");
            this._selectTroop(idx);
            return;
          }
        } else {
          sessionStorage.removeItem(NPC.STORAGE_KEYS.PENDING_TROOP);
        }
      }
    } catch (e) {
      NPC.log.warn("Failed to read pending troop from sessionStorage", e);
    }

    // Fallback: match desired input values against troop costs (handles 1x exact + any-speed ratio)
    const values = NPC.Utils.getDesiredValues();
    if (!values.some((v) => v > 0)) {
      if (attempt < 8)
        setTimeout(
          () => this._autoSelectTroopFromContext(attempt + 1),
          NPC._rand(120, 200),
        );
      return;
    }

    for (let i = 0; i < troops.length; i++) {
      const cost = troops[i].cost;
      if (cost.every((c, idx) => c === values[idx])) {
        this._switchTab("troops");
        this._selectTroop(i);
        return;
      }
      const pairs = cost.map((c, idx) => ({ c, v: values[idx] }));
      const nonZero = pairs.filter((p) => p.c > 0);
      if (nonZero.length > 0) {
        const speed = nonZero[0].v / nonZero[0].c;
        if (
          Number.isInteger(speed) &&
          speed > 0 &&
          pairs.every((p) => (p.c === 0 ? p.v === 0 : p.v / p.c === speed))
        ) {
          this._switchTab("troops");
          this._selectTroop(i);
          return;
        }
      }
    }

    if (attempt < 8)
      setTimeout(
        () => this._autoSelectTroopFromContext(attempt + 1),
        NPC._rand(120, 200),
      );
  },

  _switchTab(tabName) {
    this.containerEl
      .querySelectorAll("._r-tab")
      .forEach((t) => t.classList.toggle("active", t.dataset.tab === tabName));
    document.querySelector("#_r-tab-needs").style.display =
      tabName === "needs" ? "" : "none";
    document.querySelector("#_r-tab-troops").style.display =
      tabName === "troops" ? "" : "none";
    if (tabName === "troops") this._refreshTroopInfo();
  },

  _selectTroop(troopIdx) {
    // Update active state on unit list
    const body = document.querySelector("#_r-troop-body");
    if (!body) return;
    body
      .querySelectorAll("._r-unit-item")
      .forEach((el) =>
        el.classList.toggle("active", el.dataset.idx === String(troopIdx)),
      );

    if (troopIdx === "" || troopIdx === null) {
      NPC.TroopCalculator.selectedTroop = null;
      document.querySelector("#_r-troop-cost").style.display = "none";
      document.querySelector("#_r-can-build").style.display = "none";
      document.querySelector("#_r-build-wrap").style.display = "none";
      document.querySelector("#_r-resource-preview").style.display = "none";
      return;
    }

    const troop =
      NPC.TROOP_DATA[this._activeFaction].troops[parseInt(troopIdx)];
    NPC.TroopCalculator.selectedTroop = troop;

    const costEl = document.querySelector("#_r-troop-cost");
    costEl.style.display = "";
    costEl.innerHTML = `
            <div class="_r-cost-header">${NPC.Utils.unitIcon(troop.unit)} ${troop.name} — cost per unit</div>
            <div class="_r-cost-grid">
                ${troop.cost
                  .map(
                    (c, i) => `
                    <div class="_r-cost-item">
                        <span class="_r-cost-icon">${NPC.RESOURCE_ICONS[i]}</span>
                        <span class="_r-cost-val">${NPC.Utils.formatNumber(c)}</span>
                    </div>
                `,
                  )
                  .join("")}
            </div>
        `;

    this._refreshTroopInfo();

    document.querySelector("#_r-build-wrap").style.display = "";
    document.querySelector("#_r-build-count").value = 0;
    document.querySelector("#_r-resource-preview").style.display = "none";
  },

  _refreshTroopInfo() {
    const troop = NPC.TroopCalculator.selectedTroop;
    if (!troop) return;

    const canBuildEl = document.querySelector("#_r-can-build");
    canBuildEl.style.display = "";

    const npcData = NPC.ResourceParser.parseNPCDialog();
    const desired = NPC.TroopCalculator.getNPCDesiredResources();
    const hasDesired = desired.some((d) => d > 0);
    const totalPool = npcData.total;

    const totalCostPerUnit = troop.cost.reduce((a, b) => a + b, 0);
    const maxTheoretical =
      totalCostPerUnit > 0 ? Math.floor(totalPool / totalCostPerUnit) : 0;

    let html = `<div class="_r-buildinfo">`;
    html += `<div class="_r-buildinfo-row">
                    <span>Total NPC pool</span>
                    <span class="_r-buildinfo-val">${NPC.Utils.formatNumber(totalPool)}</span>
                  </div>`;
    html += `<div class="_r-buildinfo-row">
                    <span>Max buildable (optimal split)</span>
                    <span class="_r-buildinfo-val _r-highlight">${NPC.Utils.formatNumber(maxTheoretical)}</span>
                  </div>`;
    if (hasDesired) {
      const canBuildDesired = NPC.TroopCalculator.maxBuildable(troop, desired);
      html += `<div class="_r-buildinfo-row">
                        <span>Buildable (current desired)</span>
                        <span class="_r-buildinfo-val">${NPC.Utils.formatNumber(canBuildDesired)}</span>
                      </div>`;
    }
    html += `</div>`;
    canBuildEl.innerHTML = html;
  },

  _setMaxTroops() {
    const troop = NPC.TroopCalculator.selectedTroop;
    if (!troop) return;

    const npcData = NPC.ResourceParser.parseNPCDialog();
    const totalPool = npcData.total;
    const totalCostPerUnit = troop.cost.reduce((a, b) => a + b, 0);
    const max =
      totalCostPerUnit > 0 ? Math.floor(totalPool / totalCostPerUnit) : 0;

    document.querySelector("#_r-build-count").value = max;
    this._updatePreview();
  },

  _updatePreview() {
    const troop = NPC.TroopCalculator.selectedTroop;
    if (!troop) return;

    const count =
      parseInt(document.querySelector("#_r-build-count").value) || 0;
    const previewEl = document.querySelector("#_r-resource-preview");

    if (count <= 0) {
      previewEl.style.display = "none";
      return;
    }

    const npcData = NPC.ResourceParser.parseNPCDialog();
    const totalPool = npcData.total;
    const cost = NPC.TroopCalculator.resourcesForTroops(troop, count);
    const totalCost = cost.reduce((a, b) => a + b, 0);
    const canAfford = totalCost <= totalPool;

    previewEl.style.display = "";

    let html = `
            <div class="_r-preview-header">
                <span>${NPC.Utils.formatNumber(count)}\u00d7 ${NPC.Utils.unitIcon(troop.unit)} ${troop.name}</span>
                <span class="_r-preview-total ${canAfford ? "_r-ok" : "_r-warn"}">
                    ${NPC.Utils.formatNumber(totalCost)} / ${NPC.Utils.formatNumber(totalPool)}
                </span>
            </div>
            <div class="_r-preview-grid">
        `;

    for (let i = 0; i < 4; i++) {
      html += `
                <div class="_r-preview-row">
                    <span class="_r-preview-icon">${NPC.RESOURCE_ICONS[i]}</span>
                    <span class="_r-preview-name">${NPC.RESOURCE_NAMES[i]}</span>
                    <span class="_r-preview-need">${cost[i]}</span>
                    <button type="button" class="_r-copy-btn" data-val="${cost[i]}" title="Copy">&#x2398;</button>
                </div>
            `;
    }
    html += `</div>`;
    html += `<button type="button" id="_r-send-indicator" class="_r-btn _r-btn-primary _r-btn-full" style="margin-top:8px;">&#x2192; Send to Indicator</button>`;

    if (!canAfford) {
      html += `<div class="_r-preview-warn">\u26a0 Not enough total resources for ${NPC.Utils.formatNumber(count)} troops</div>`;
    }

    previewEl.innerHTML = html;

    previewEl.querySelectorAll("._r-copy-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        navigator.clipboard.writeText(btn.dataset.val).then(() => {
          const orig = btn.textContent;
          btn.textContent = "\u2713";
          btn.classList.add("_r-copy-ok");
          setTimeout(() => {
            btn.textContent = orig;
            btn.classList.remove("_r-copy-ok");
          }, 900);
        });
      });
    });

    const sendBtn = previewEl.querySelector("#_r-send-indicator");
    if (sendBtn) {
      sendBtn.addEventListener("click", () => {
        const troop = NPC.TroopCalculator.selectedTroop;
        if (!troop) return;
        const buildCount =
          parseInt(document.querySelector("#_r-build-count").value) || 0;
        if (buildCount <= 0) return;
        const cost = NPC.TroopCalculator.resourcesForTroops(troop, buildCount);
        const npcData = NPC.ResourceParser.parseNPCDialog();
        const amounts = cost.map((c, i) =>
          Math.max(0, c - (npcData.current[i] || 0)),
        );
        const village = NPC.PullDialogObserver._getCurrentVillageInfo();
        NPC.PullDialogObserver.saveNeededAmounts(amounts, village);
        const origHTML = sendBtn.innerHTML;
        sendBtn.textContent = "\u2713 Saved";
        sendBtn.classList.add("_r-send-ok");
        sendBtn.disabled = true;
        setTimeout(() => {
          sendBtn.innerHTML = origHTML;
          sendBtn.classList.remove("_r-send-ok");
          sendBtn.disabled = false;
        }, 1500);
      });
    }
  },

  hide() {
    this._dismissed = true;
    if (this.containerEl) {
      this.containerEl.style.display = "none";
    }
  },

  show() {
    this._dismissed = false;
    if (this.containerEl) {
      this.containerEl.style.display = "";
    }
  },

  // ---- Needs tab logic (read-only display) ----

  refresh() {
    const summary = document.querySelector("#_rh-summary");
    if (!summary) return;

    const npcData = NPC.ResourceParser.parseNPCDialog();
    const neededResources = [];
    for (let i = 0; i < 4; i++) {
      if (npcData.needed[i] > 0) {
        neededResources.push({
          name: NPC.RESOURCE_NAMES[i],
          icon: NPC.RESOURCE_ICONS[i],
          diff: npcData.diffs[i],
        });
      }
    }

    if (neededResources.length === 0) {
      summary.innerHTML = `<div class="_r-no-action">\u2713 No additional resources needed</div>`;
      return;
    }

    const village = NPC.PullDialogObserver.loadNeededVillage();
    const villageLabel = village?.name
      ? `<div style="margin-bottom:4px;color:#666;font-size:11px;">for ${village.name}</div>`
      : "";

    let html = `<div style="margin-bottom:6px;color:#3d6b1c;font-weight:700;">Resources needed:</div>${villageLabel}`;
    neededResources.forEach((res) => {
      html += `<div class="_r-resource partial">
                <span class="_r-resource-icon">${res.icon}</span>
                <span class="_r-resource-name">${res.name}</span>
                <span class="_r-resource-amounts"><b>${res.diff}</b></span>
            </div>`;
    });
    summary.innerHTML = html;
  },
};
