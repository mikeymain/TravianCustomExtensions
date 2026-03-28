# Travian NPC Resource Helper v3.1

A Firefox extension for Travian 4.6 that helps manage NPC resource exchanges with a troop calculator and ratio distribution.

## Features

### Resource Needs Display
- **Automatic Detection**: Monitors for NPC exchange dialog appearing
- **Smart Calculation**: Shows resource shortfalls (desired - current) at a glance
- **Hero Page Indicator**: Passive badge on hero inventory page showing what's needed

### Troop Calculator
- **Auto Tribe Detection**: Detects Romans, Gauls, or Teutons automatically
- **Max Buildable**: Shows how many troops your total NPC pool can build
- **Build Amount**: Set a specific troop count and see exact resource breakdown
- **Auto-Apply**: One click fills the NPC desired inputs with the optimal distribution
- **Auto-Select**: Opens the right troop when you click "Exchange" next to a unit

### Ratio Distributor
- **Smart Ratios**: Enter small numbers (e.g. 1:1:1:0) in desired fields, click Distribute
- **Proportional Split**: Distributes total pool according to your ratio
- **Default Prefill**: Auto-fills 1:1:1:0 when opened from marketplace

### Market Fill Button
- **Stored Amounts**: Remembers needed NPC amounts across pages
- **One-Click Fill**: Auto-fills marketplace send form with stored amounts
- **Auto Coordinates**: Fills destination village coordinates

### Delivery Splitter
- **Multi-Delivery**: Select 2x or 3x deliveries to auto-divide resource amounts
- **Restore**: Switch back to 1x to restore original values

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

1. Zip all extension files
2. Rename the .zip to .xpi
3. Open Firefox and go to `about:addons`
4. Click the gear icon and select "Install Add-on From File"
5. Select your .xpi file

## Usage

### Needs Tab
1. Open the NPC exchange dialog in your Travian marketplace
2. Enter your desired resource distribution
3. The extension shows what additional resources are needed

### Troop Calculator Tab
1. Open the NPC exchange dialog
2. Switch to the **Troop Calc** tab
3. Choose a unit type (tribe is auto-detected)
4. See max buildable count and cost per unit
5. Enter how many you want to build (or click **Max**)
6. Review the resource preview
7. Click **Apply to NPC** to fill the desired inputs automatically

## Configuration

Edit the `CONFIG` object in `config.js`:

```javascript
NPC.CONFIG = {
    DEBUG: false,   // Enable console logging
    STEALTH: true,  // Suppress all console output
};
```

## Browser Compatibility

- Firefox 57+
- Other Gecko-based browsers

## Disclaimer

This extension is not affiliated with or endorsed by Travian Games GmbH. Use at your own risk.
