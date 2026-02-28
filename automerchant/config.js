/**
 * Travian NPC Resource Helper - Configuration & Data
 */

/* exported NPC */
/* eslint-disable no-redeclare */
var NPC = NPC || {};

NPC.CONFIG = {
    DEBUG: true,
    PULL_DELAY_MS: 550,
    DIALOG_CHECK_INTERVAL: 350,
    MAX_WAIT_TIME: 2000,
    RETRY_ATTEMPTS: 3,
    RETRY_DELAY_MS: 2000
};

NPC.RESOURCE_ITEM_MAP = {
    'item145': { index: 0, name: 'Lumber', icon: '<i class="r1"></i>' },
    'item146': { index: 1, name: 'Clay',   icon: '<i class="r2"></i>' },
    'item147': { index: 2, name: 'Iron',   icon: '<i class="r3"></i>' },
    'item148': { index: 3, name: 'Crop',   icon: '<i class="r4"></i>' }
};

NPC.RESOURCE_NAMES = ['Lumber', 'Clay', 'Iron', 'Crop'];
NPC.RESOURCE_ICONS = ['<i class="r1"></i>', '<i class="r2"></i>', '<i class="r3"></i>', '<i class="r4"></i>'];
NPC.RESOURCE_INPUT_NAMES = ['lumber', 'clay', 'iron', 'crop'];

NPC.TROOP_DATA = {
    romans: {
        id: 1,
        name: 'Romans',
        troops: [
            { name: 'Legionnaire',        unit: 'u1', cost: [120, 100, 150, 30] },
            { name: 'Praetorian',          unit: 'u2', cost: [100, 130, 160, 70] },
            { name: 'Imperian',            unit: 'u3', cost: [150, 160, 210, 80] },
            { name: 'Equites Legati',      unit: 'u4', cost: [140, 160, 20, 40] },
            { name: 'Equites Imperatoris', unit: 'u5', cost: [550, 440, 320, 100] },
            { name: 'Equites Caesaris',    unit: 'u6', cost: [550, 640, 800, 180] },
            { name: 'Battering Ram',       unit: 'u7', cost: [900, 360, 500, 70] },
            { name: 'Fire Catapult',       unit: 'u8', cost: [950, 1350, 600, 90] },
            { name: 'Senator',             unit: 'u9', cost: [30750, 27200, 45000, 37500] },
            { name: 'Settler',             unit: 'u30', cost: [4600, 4200, 5800, 4400] }
        ]
    },
    gauls: {
        id: 3,
        name: 'Gauls',
        troops: [
            { name: 'Phalanx',            unit: 'u21', cost: [100, 130, 55, 30] },
            { name: 'Swordsman',           unit: 'u22', cost: [140, 150, 185, 60] },
            { name: 'Pathfinder',          unit: 'u23', cost: [170, 150, 20, 40] },
            { name: 'Theutates Thunder',   unit: 'u24', cost: [350, 450, 230, 60] },
            { name: 'Druidrider',          unit: 'u25', cost: [360, 330, 280, 120] },
            { name: 'Haeduan',             unit: 'u26', cost: [500, 620, 675, 170] },
            { name: 'Battering Ram',       unit: 'u27', cost: [950, 555, 330, 75] },
            { name: 'Trebuchet',           unit: 'u28', cost: [960, 1450, 630, 90] },
            { name: 'Chieftain',           unit: 'u29', cost: [30750, 45400, 31000, 37500] },
            { name: 'Settler',             unit: 'u30', cost: [4400, 5600, 4200, 3900] }
        ]
    },
    teutons: {
        id: 2,
        name: 'Teutons',
        troops: [
            { name: 'Clubswinger',         unit: 'u11', cost: [95, 75, 40, 40] },
            { name: 'Spearman',            unit: 'u12', cost: [145, 70, 85, 40] },
            { name: 'Axeman',              unit: 'u13', cost: [130, 120, 170, 70] },
            { name: 'Scout',               unit: 'u14', cost: [160, 100, 50, 50] },
            { name: 'Paladin',             unit: 'u15', cost: [370, 270, 290, 75] },
            { name: 'Teutonic Knight',     unit: 'u16', cost: [450, 515, 480, 80] },
            { name: 'Ram',                 unit: 'u17', cost: [1000, 300, 350, 70] },
            { name: 'Catapult',            unit: 'u18', cost: [900, 1200, 600, 60] },
            { name: 'Chief',               unit: 'u19', cost: [35500, 26600, 25000, 27200] },
            { name: 'Settler',             unit: 'u20', cost: [5800, 4400, 4600, 5200] }
        ]
    }
};
