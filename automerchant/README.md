# Travian NPC Resource Helper v2.0

A Firefox extension for Travian 4.6 that helps manage NPC resource exchanges with hero inventory pull and a built-in troop calculator.

## Features

### Hero Inventory Pull
- **Automatic Detection**: Monitors for NPC exchange dialog appearing
- **Smart Calculation**: Calculates resource shortfalls (desired - current)
- **One-Click Pull**: Pull all needed resources with a single button
- **Cross-Tab Prefill**: Opens hero inventory in a new tab with amounts pre-filled
- **Custom Overrides**: Edit pull amounts per resource before executing

### Troop Calculator (New in v2.0)
- **Faction Support**: Romans, Gauls, and Teutons (Travian 4.6 costs)
- **Max Buildable**: Shows how many troops your total NPC pool can build
- **Build Amount**: Set a specific troop count and see exact resource breakdown
- **Auto-Apply**: One click fills the NPC desired inputs with the optimal distribution
- **Resource Preview**: See needed vs distributed resources before confirming

### Dismiss Behaviour
- The **Dismiss** button on the hero page indicator now clears all stored autofill values
- Previously filled NPC input boxes are no longer auto-populated after dismissing
- Stored data in localStorage is cleaned up

## Supported Troops (Travian 4.6)

### Romans
Legionnaire, Praetorian, Imperian, Equites Legati, Equites Imperatoris, Equites Caesaris, Battering Ram, Fire Catapult, Senator, Settler

### Gauls
Phalanx, Swordsman, Pathfinder, Theutates Thunder, Druidrider, Haeduan, Battering Ram, Trebuchet, Chieftain, Settler

### Teutons
Clubswinger, Spearman, Axeman, Scout, Paladin, Teutonic Knight, Ram, Catapult, Chief, Settler

## Installation

### From Source (Developer Mode)

1. Open Firefox and navigate to `about:debugging`
2. Click "This Firefox" in the left sidebar
3. Click "Load Temporary Add-on"
4. Navigate to the extension folder and select `manifest.json`

### Permanent Installation

1. Zip all extension files (manifest.json, content-enhanced.js, styles.css)
2. Rename the .zip to .xpi
3. Open Firefox and go to `about:addons`
4. Click the gear icon and select "Install Add-on From File"
5. Select your .xpi file

## Usage

### Hero Pull Tab
1. Open the NPC exchange dialog in your Travian marketplace
2. Enter your desired resource distribution
3. The extension shows what needs to be pulled from hero inventory
4. Click **Pull Resources** to execute

### Troop Calculator Tab
1. Open the NPC exchange dialog
2. Switch to the **Troop Calc** tab
3. Select your faction (Romans / Gauls / Teutons)
4. Choose a unit type
5. See max buildable count and cost per unit
6. Enter how many you want to build (or click **Max**)
7. Review the resource preview showing exact distribution
8. Click **Apply to NPC** to fill the desired inputs automatically

## Configuration

Edit the `CONFIG` object in `content-enhanced.js`:

```javascript
const CONFIG = {
    DEBUG: true,              // Enable console logging
    PULL_DELAY_MS: 750,       // Delay between pulls (ms)
    DIALOG_CHECK_INTERVAL: 250, // Dialog detection interval (ms)
    MAX_WAIT_TIME: 5000,      // Max wait for dialogs (ms)
    RETRY_ATTEMPTS: 4,        // Retry count for failed pulls
    RETRY_DELAY_MS: 500       // Delay between retries (ms)
};
```

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+Shift+P` | Execute resource pull from hero inventory |

## Debug Mode

```javascript
// View troop data
window.TravianNPCHelper.TROOP_DATA

// Calculate max buildable for a troop
const tc = window.TravianNPCHelper.TroopCalculator;
const troop = window.TravianNPCHelper.TROOP_DATA.romans.troops[0]; // Legionnaire
tc.maxBuildable(troop, [50000, 50000, 50000, 50000]); // with given resources

// View current resource calculations
window.TravianNPCHelper.ResourceParser.parseNPCDialog();
```

## Browser Compatibility

- Firefox 57+
- Other Gecko-based browsers

## Disclaimer

This extension is not affiliated with or endorsed by Travian Games GmbH. Use at your own risk.
