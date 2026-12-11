// ============================================================
// LorenMine — configuration du jeu (données uniquement)
// Tous les noms affichés passent par la traduction (lang/en.js, lang/fr.js).
// ============================================================
'use strict';
window.LM = window.LM || {};

LM.VERSION = '3.13';

LM.CFG = {
    CHUNK: 16,
    Y_MIN: -96,              // socle du monde : couches profondes et Abysse (couche 5)
    Y_MAX: 95,
    WORLD_RADIUS: 200,       // le monde fait 400 × 400 blocs
    SEED: 1337,
    GRAVITY: 25,
    JUMP: 8.2,
    MAX_FALL: -50,
    REACH: 5.5,              // portée de minage / pose (blocs)
    PLAYER_HEIGHT: 1.8,
    PLAYER_EYE: 1.6,
    PLAYER_RADIUS: 0.3,
    FIXED_DT: 1 / 60,
    DAY_LENGTH: 360,         // cycle complet en secondes (6 min : ~3,5 min de jour, ~2,4 min de nuit)
    NIGHT_START: 0.8,        // fraction du cycle où la nuit commence
    NIGHT_END: 0.2,
    HUNGER_MAX: 20,          // 3.3 : barre de faim
    HUNGER_SECS: 45,         // s de jeu pour perdre 1 point de faim (barre pleine ≈ 15 min)
    STARVE_SECS: 10,         // à 0 : -1 PV toutes les 10 s, sans jamais tuer (minimum 1 PV)
    START_TIME: 0.24,        // matinée ; la toute première journée passe moins vite (FIRST_DAY_RATE) : environ 5 minutes avant la première nuit
    FIRST_DAY_RATE: 0.6,
    COMBO_WINDOW: 4,         // s entre deux minerais pour enchaîner un combo
    COMBO_MAX: 5,
    BASE_SAFE_RADIUS: 14,    // aucun monstre près du comptoir
    TRADE_RADIUS: 5,         // distance pour ouvrir la boutique
    REGEN_DELAY: 6,          // s sans dégâts avant régénération
    REGEN_INTERVAL: 2.5,     // s par point de vie régénéré
    HOME_COOLDOWN: 45,       // s entre deux retours à la base
    // Bonus de temps de jeu en paliers : de petites récompenses tôt, puis plus grosses (rétention)
    PLAY_BONUS_STEPS: [{ sec: 120, coins: 25 }, { sec: 240, coins: 50 }, { sec: 420, coins: 150 }, { sec: 720, coins: 250 }],
    FALL_SAFE_SPEED: 14.5,   // ~4 blocs de chute sans dégâts
    DAILY_COINS: 25,
    MIDGAME_AD_DELAY: 0,     // 3.3.2 : plus utilisé — la Bridge Playgama décide de la fréquence des pubs plein écran
    START_HEALTH: 20,
    MAX_TORCH_LIGHTS: 6,
};

// ------------------------------------------------------------
// BLOCS — l'index est l'identifiant stocké dans le monde (0 = air)
// hard : temps de base (s) pour casser avec une vitesse de 1
// tier : niveau de pioche requis (0 = à la main)
// drop : objet obtenu (null = rien, undefined = le bloc lui-même)
// render : 'opaque' | 'cutout' | 'glass' | 'torch'
// tex : tuiles de l'atlas (all | top/side/bottom)
// ------------------------------------------------------------
LM.BLOCKS = [
    null,
    { key: 'grass',        hard: 0.6, tier: 0, drop: 'dirt', render: 'opaque', tex: { top: 'grass_top', side: 'grass_side', bottom: 'dirt' } },
    { key: 'dirt',         hard: 0.5, tier: 0, render: 'opaque', tex: { all: 'dirt' } },
    { key: 'stone',        hard: 1.5, tier: 1, drop: 'rock', render: 'opaque', tex: { all: 'stone' } },
    { key: 'rock',         hard: 2.0, tier: 1, render: 'opaque', tex: { all: 'rock' } },
    { key: 'sand',         hard: 0.5, tier: 0, render: 'opaque', tex: { all: 'sand' } },
    { key: 'snow',         hard: 0.3, tier: 0, render: 'opaque', tex: { all: 'snow' } },
    { key: 'oak_wood',     hard: 1.2, tier: 0, render: 'opaque', tex: { top: 'oak_top', side: 'oak_side', bottom: 'oak_top' } },
    { key: 'planks',       hard: 1.0, tier: 0, render: 'opaque', tex: { all: 'planks' } },
    { key: 'glass',        hard: 0.4, tier: 0, render: 'glass',  tex: { all: 'glass' } },
    { key: 'leaves',       hard: 0.2, tier: 0, drop: null, render: 'cutout', tex: { all: 'leaves' } },
    { key: 'torch',        hard: 0.1, tier: 0, render: 'torch', light: true, tex: { top: 'torch_top', side: 'torch', bottom: 'torch_top' } },
    { key: 'bricks',       hard: 2.0, tier: 1, render: 'opaque', tex: { all: 'bricks' } },
    { key: 'coal_ore',     hard: 2.0, tier: 1, drop: 'coal',     ore: true, render: 'opaque', tex: { all: 'coal_ore' } },
    { key: 'copper_ore',   hard: 2.4, tier: 1, drop: 'copper',   ore: true, render: 'opaque', tex: { all: 'copper_ore' } },
    { key: 'iron_ore',     hard: 3.0, tier: 2, drop: 'iron',     ore: true, render: 'opaque', tex: { all: 'iron_ore' } },
    { key: 'gold_ore',     hard: 3.6, tier: 3, drop: 'gold',     ore: true, render: 'opaque', tex: { all: 'gold_ore' } },
    { key: 'ruby_ore',     hard: 4.2, tier: 3, drop: 'ruby',     ore: true, render: 'opaque', tex: { all: 'ruby_ore' } },
    { key: 'diamond_ore',  hard: 5.0, tier: 4, drop: 'diamond',  ore: true, render: 'opaque', tex: { all: 'diamond_ore' } },
    { key: 'lorenite_ore', hard: 6.0, tier: 5, drop: 'lorenite', ore: true, render: 'opaque', tex: { all: 'lorenite_ore' } },
    { key: 'bedrock',      hard: Infinity, tier: 99, drop: null, render: 'opaque', tex: { all: 'bedrock' } },
    { key: 'trader',       hard: Infinity, tier: 99, drop: null, render: 'opaque', tex: { top: 'trader_top', side: 'trader_side', bottom: 'planks' } },
    { key: 'chest',        hard: 1.2, tier: 0, render: 'opaque', tex: { top: 'chest_top', side: 'chest_side', bottom: 'planks' } },   // 2.4 : vraie texture de coffre
    { key: 'lava',         hard: 1.0, tier: 0, drop: null, render: 'opaque', tex: { all: 'lava' } },   // casser la lave brûle
    { key: 'obsidian',     hard: 4.5, tier: 4, render: 'opaque', tex: { all: 'obsidian' } },          // Abysse (couche 5)
    { key: 'cactus',       hard: 0.6, tier: 0, render: 'opaque', tex: { top: 'cactus_top', side: 'cactus_side', bottom: 'cactus_top' } },
    { key: 'workbench',    hard: 1.5, tier: 0, render: 'opaque', tex: { top: 'bench_top', side: 'bench_side', bottom: 'planks' } },
    { key: 'furnace',      hard: 2.0, tier: 1, render: 'opaque', tex: { top: 'furnace_top', side: 'furnace_side', bottom: 'furnace_top' } },
    { key: 'apple_leaves', hard: 0.2, tier: 0, drop: 'apple', render: 'cutout', tex: { all: 'apple_leaves' } },
    // 2.2 — biomes Volcan et Cristal (ajoutés à la fin : les identifiants existants ne changent pas)
    { key: 'basalt',        hard: 2.2, tier: 1, render: 'opaque', tex: { top: 'basalt_top', side: 'basalt', bottom: 'basalt' } },
    { key: 'crystal_block', hard: 3.4, tier: 3, drop: 'crystal', ore: true, render: 'opaque', tex: { all: 'crystal_block' } },
    { key: 'mossy_bricks',  hard: 2.0, tier: 1, render: 'opaque', tex: { all: 'mossy_bricks' } },
    // 2.3 — dangers des galeries
    { key: 'fragile_stone', hard: 0.5, tier: 0, drop: 'rock', render: 'opaque', tex: { all: 'fragile_stone' } },   // s'effondre sous les pieds
    { key: 'toxic_rock',    hard: 1.8, tier: 1, drop: 'rock', render: 'opaque', tex: { all: 'toxic_rock' } },      // signale une poche de gaz
    // 2.8 — cache d'un objet caché (sous un cairn de pierres moussues)
    { key: 'relic',         hard: 1.4, tier: 0, render: 'opaque', tex: { all: 'relic' } },
    // 3.3 — maison : fenêtre, porte (2 blocs de haut, ouverte/fermée, 2 sens), escalier (4 sens), lit
    { key: 'window',        hard: 0.5, tier: 0, render: 'glass', tex: { all: 'window' } },
    { key: 'door',          hard: 1.0, tier: 0, render: 'shape', door: 'ns', drop: 'door', tex: { all: 'door_bottom' } },
    { key: 'door_top',      hard: 1.0, tier: 0, render: 'shape', door: 'ns', top: true, drop: null, tex: { all: 'door_top' } },
    { key: 'door_ew',       hard: 1.0, tier: 0, render: 'shape', door: 'ew', drop: 'door', tex: { all: 'door_bottom' } },
    { key: 'door_ew_top',   hard: 1.0, tier: 0, render: 'shape', door: 'ew', top: true, drop: null, tex: { all: 'door_top' } },
    { key: 'door_o',        hard: 1.0, tier: 0, render: 'shape', door: 'ns', open: true, passable: true, drop: 'door', tex: { all: 'door_bottom' } },
    { key: 'door_o_top',    hard: 1.0, tier: 0, render: 'shape', door: 'ns', open: true, top: true, passable: true, drop: null, tex: { all: 'door_top' } },
    { key: 'door_ew_o',     hard: 1.0, tier: 0, render: 'shape', door: 'ew', open: true, passable: true, drop: 'door', tex: { all: 'door_bottom' } },
    { key: 'door_ew_o_top', hard: 1.0, tier: 0, render: 'shape', door: 'ew', open: true, top: true, passable: true, drop: null, tex: { all: 'door_top' } },
    { key: 'stairs',        hard: 1.0, tier: 0, render: 'shape', stairs: 'n', drop: 'stairs', tex: { all: 'planks' } },
    { key: 'stairs_e',      hard: 1.0, tier: 0, render: 'shape', stairs: 'e', drop: 'stairs', tex: { all: 'planks' } },
    { key: 'stairs_s',      hard: 1.0, tier: 0, render: 'shape', stairs: 's', drop: 'stairs', tex: { all: 'planks' } },
    { key: 'stairs_w',      hard: 1.0, tier: 0, render: 'shape', stairs: 'w', drop: 'stairs', tex: { all: 'planks' } },
    { key: 'bed',           hard: 0.6, tier: 0, render: 'shape', bed: true, tex: { top: 'bed_top', side: 'bed_side', bottom: 'planks' } },
    // 3.5 — champ de bataille : sac de sable des barricades (se casse vite, protège des tirs)
    { key: 'sandbag',       hard: 0.8, tier: 0, render: 'opaque', tex: { top: 'sandbag_top', side: 'sandbag', bottom: 'sandbag' } },
    // 3.12 — Corruption Lorenite : roche gagnée par les veines d'or liquide
    { key: 'corrupted_stone', hard: 2.6, tier: 1, drop: 'rock', render: 'opaque', tex: { all: 'corrupted_stone' } },
];
// 3.3 — formes des blocs non cubiques (boîtes [x0, y0, z0, x1, y1, z1] dans le bloc)
LM.blockShape = function (def) {
    const t = 0.18;
    if (def.door) {
        if (def.door === 'ns') return def.open ? [[0, 0, 0, t, 1, 1]] : [[0, 0, 0.5 - t / 2, 1, 1, 0.5 + t / 2]];
        return def.open ? [[0, 0, 0, 1, 1, t]] : [[0.5 - t / 2, 0, 0, 0.5 + t / 2, 1, 1]];
    }
    if (def.stairs) {
        const top = { n: [0, 0.5, 0, 1, 1, 0.5], s: [0, 0.5, 0.5, 1, 1, 1], e: [0.5, 0.5, 0, 1, 1, 1], w: [0, 0.5, 0, 0.5, 1, 1] }[def.stairs];
        return [[0, 0, 0, 1, 0.5, 1], top];
    }
    if (def.bed) return [[0, 0, 0, 1, 0.56, 1]];
    return [[0, 0, 0, 1, 1, 1]];
};
// 3.3 — nourriture : faim rendue et PV soignés (on mange d'abord le moins nourrissant)
LM.FOODS = [
    { key: 'berries', hunger: 2, hp: 0 },
    { key: 'apple', hunger: 4, hp: 1 },
    { key: 'bread', hunger: 6, hp: 1 },
    { key: 'cooked_meat', hunger: 8, hp: 2 },
    { key: 'stew', hunger: 10, hp: 4 },
];
LM.BLOCK_ID = {};
LM.BLOCKS.forEach((b, i) => { if (b) { b.id = i; LM.BLOCK_ID[b.key] = i; } });

// Les 12 blocs d'origine du jeu (ordre de la barre d'objets en mode Creative)
LM.CREATIVE_BLOCKS = ['dirt', 'grass', 'stone', 'rock', 'sand', 'snow', 'oak_wood', 'planks', 'glass', 'leaves', 'torch', 'bricks', 'window', 'door', 'stairs', 'bed'];
// 2.3 — Mode Créatif : blocs supplémentaires débloqués toutes les 2 minutes de construction
// (Réclamer = 1 bloc, pub récompensée = 2 blocs). Débloqués pour toujours (sauvegarde créative).
LM.CREATIVE_UNLOCKS = ['mossy_bricks', 'apple_leaves', 'basalt', 'crystal_block', 'obsidian', 'chest', 'cactus', 'workbench', 'furnace',
    'coal_ore', 'copper_ore', 'iron_ore', 'gold_ore', 'ruby_ore', 'diamond_ore', 'lorenite_ore', 'toxic_rock', 'lava', 'sandbag', 'corrupted_stone'];
LM.CREATIVE_UNLOCK_EVERY = 120;
// 3.0 — Monde plat (remplace le Créatif) : terrain plat, blocs en quantité limitée.
// Casser un bloc le rend ; les pubs récompensées (jamais imposées) donnent des blocs en plus.
LM.FLAT_H = 4;                                   // herbe à Y 4, terre dessous, socle à Y 0
LM.FLAT_KIT = { dirt: 64, grass: 32, planks: 64, stone: 64, oak_wood: 32, glass: 16, torch: 16, sand: 32, bricks: 24, leaves: 16, rock: 16, snow: 16, window: 16, door: 4, stairs: 16, bed: 2 };
LM.FLAT_PACK = 64;                               // pub sur un bloc : +64
LM.FLAT_KIT_AD = 32;                             // pub « kit complet » : +32 de chaque bloc de base
LM.FLAT_CRATE = 16;                              // caisse toutes les 2 min : +16 de 3 blocs (×2 avec la pub)

// ------------------------------------------------------------
// MINERAIS (objets vendables) — prix de revente en pièces
// ------------------------------------------------------------
LM.ORES = {
    coal:     { price: 1,   color: '#2b2b2b', shine: '#6a6a6a', layer: 1 },
    copper:   { price: 2,   color: '#c8692e', shine: '#f0a06a', layer: 1 },
    iron:     { price: 5,   color: '#d8b9a0', shine: '#fff1e2', layer: 1 },
    gold:     { price: 12,  color: '#f2c12e', shine: '#fff3a8', layer: 1 },
    ruby:     { price: 25,  color: '#d81f4a', shine: '#ff8aa6', layer: 3 },
    diamond:  { price: 60,  color: '#4de3e8', shine: '#d9ffff', layer: 3 },
    lorenite: { price: 150, color: '#9b4dff', shine: '#e2c8ff', layer: 4 },
    crystal:  { price: 35,  color: '#7fe8ff', shine: '#f2fdff', layer: 1 },    // biome Cristal (surface, loin du camp)
};
LM.ORE_KEYS = Object.keys(LM.ORES);

// Génération des minerais (couche Surface) — y absolu, probabilité par bloc de pierre
// Couches profondes (Phase 2) : listées d'abord, donc prioritaires dans leur bande.
//   Deep Mines : rubis (-24 à -1), diamant (-40 à -25), Lorenite (-64 à -41)
LM.ORE_GEN = [
    // Abysse (couche 5, sous Y -80) : Lorenite plus fréquente
    { block: 'lorenite_ore', minY: -96, maxY: -80, chance: 0.03 },
    { block: 'lorenite_ore', minY: -64, maxY: -41, chance: 0.012 },
    { block: 'diamond_ore',  minY: -40, maxY: -25, chance: 0.018 },
    { block: 'ruby_ore',     minY: -24, maxY: -1,  chance: 0.022 },
    { block: 'gold_ore',   maxY: 9,  chance: 0.022 },
    { block: 'iron_ore',   maxY: 18, chance: 0.035 },
    { block: 'copper_ore', maxY: 40, chance: 0.045 },
    { block: 'coal_ore',   maxY: 60, chance: 0.07 },
];

// ------------------------------------------------------------
// PIOCHES — tier : niveau de minage ; speed : vitesse
// ------------------------------------------------------------
LM.PICKAXES = [
    { key: 'wooden_pickaxe',  tier: 1, speed: 1.6, price: 0,    color: '#a8783c' },
    { key: 'stone_pickaxe',   tier: 2, speed: 2.6, price: 25,   color: '#8d8d8d' },
    { key: 'iron_pickaxe',    tier: 3, speed: 4.0, price: 120,  color: '#e6dbd0' },
    { key: 'gold_pickaxe',    tier: 4, speed: 5.5, price: 400,  color: '#f2c12e' },
    { key: 'diamond_pickaxe', tier: 5, speed: 7.5, price: 1200, color: '#4de3e8' },
];
LM.HAND = { key: 'hand', tier: 0, speed: 1 };

// ------------------------------------------------------------
// ARMES
//  type melee  : coup au corps à corps (aoe : touche toutes les créatures dans ce rayon)
//  type ranged : tire une flèche (consomme une flèche)
//  type bomb   : bombe lancée (voir LM.BOMBS) ; « durability » = nombre de bombes portées, « stack » = maximum
// ------------------------------------------------------------
LM.WEAPONS = {
    wood_sword:    { damage: 3,  range: 3.0, cooldown: 0.45, durability: 60,  type: 'melee',  price: 5,    color: '#a8783c' },
    stone_sword:   { damage: 5,  range: 3.2, cooldown: 0.5,  durability: 130, type: 'melee',  price: 30,   color: '#8d8d8d' },
    iron_sword:    { damage: 7,  range: 3.4, cooldown: 0.55, durability: 250, type: 'melee',  price: 90,   color: '#e6dbd0' },
    bow:           { damage: 5,  range: 30,  cooldown: 0.8,  durability: 200, type: 'ranged', price: 60,   color: '#8a5a2b' },
    // 3.5 — armes du champ de bataille
    gold_sword:    { damage: 9,  range: 3.5, cooldown: 0.5,  durability: 300, type: 'melee',  price: 240,  color: '#f2c12e' },
    diamond_sword: { damage: 13, range: 3.6, cooldown: 0.5,  durability: 520, type: 'melee',  price: 700,  color: '#4de3e8' },
    war_hammer:    { damage: 16, range: 3.4, cooldown: 0.95, durability: 420, type: 'melee',  price: 500,  color: '#9a6b3f', aoe: 2.8 },
    crossbow:      { damage: 11, range: 40,  cooldown: 1.1,  durability: 300, type: 'ranged', price: 320,  color: '#6b4a2b' },
    bomb:          { damage: 0,  range: 0,   cooldown: 0.9,  durability: 3,   type: 'bomb',   price: 18,   color: '#3a3a3a', stack: 24 },
    dynamite:      { damage: 0,  range: 0,   cooldown: 1.2,  durability: 2,   type: 'bomb',   price: 45,   color: '#c0392b', stack: 16 },
};
LM.WEAPON_KEYS = Object.keys(LM.WEAPONS);
LM.FIST = { damage: 1, range: 2.6, cooldown: 0.4, type: 'melee' };

// ------------------------------------------------------------
// 3.5 — BOMBES : lancées en arc, elles explosent après la mèche
//  radius : rayon de l'explosion (dégâts) ; dig : rayon de destruction des blocs
//  maxHard : dureté maximale des blocs détruits ; fuse : secondes de mèche
// ------------------------------------------------------------
LM.BOMBS = {
    bomb:     { damage: 22, radius: 4.0, dig: 2.6, maxHard: 2.2, fuse: 2.2, throw: 15, color: 0x2f2f33, size: 0.3 },
    dynamite: { damage: 42, radius: 6.0, dig: 4.2, maxHard: 4.6, fuse: 3.0, throw: 13, color: 0xc0392b, size: 0.38 },
};

// ------------------------------------------------------------
// MONSTRES et ANIMAUX
// ------------------------------------------------------------
LM.MONSTERS = {
    zombie:   { color: 0x4A7A4A, size: 0.9, hp: 10, damage: 3, speed: 1.7, coins: [2, 6],  weight: 35, sound: 180, wave: 'sawtooth' },
    skeleton: { color: 0xD8D8C8, size: 0.9, hp: 8,  damage: 2, speed: 2.0, coins: [2, 6],  weight: 25, sound: 320, wave: 'triangle' },
    spider:   { color: 0x2a2a2a, size: 0.7, hp: 6,  damage: 2, speed: 2.6, coins: [2, 5],  weight: 20, sound: 450, wave: 'square', shape: 'spider' },
    wolf:     { color: 0x606060, size: 0.7, hp: 7,  damage: 3, speed: 2.4, coins: [2, 6],  weight: 15, sound: 260, wave: 'sawtooth', shape: 'quad' },
    bear:     { color: 0x5a3a22, size: 1.2, hp: 22, damage: 6, speed: 2.0, coins: [10, 16], weight: 12, sound: 200, wave: 'sawtooth' },
    golem:    { color: 0x707070, size: 1.3, hp: 25, damage: 6, speed: 1.0, coins: [8, 16], weight: 5,  sound: 120, wave: 'square', fromNight: 2 },
    // 2.3 — dangers de jour et des profondeurs (apparition : LM.SPAWN). weight 0 = jamais dans la liste de nuit d'origine
    scorpion:      { color: 0xb5762a, size: 0.75, hp: 9,  damage: 2, poison: 3, speed: 2.3, coins: [3, 7],   weight: 0, shape: 'scorpion' },
    bat:           { color: 0x3b2f3f, size: 0.55, hp: 3,  damage: 1, speed: 3.6, coins: [1, 3],   weight: 0, shape: 'bat', fly: true },
    golem_corrupt: { color: 0x3a2048, size: 1.45, hp: 34, damage: 7, speed: 1.25, coins: [14, 24], weight: 0, glow: 0xb45cff },
    spider_giant:  { color: 0x1d1418, size: 1.35, hp: 18, damage: 4, poison: 2, speed: 2.9, coins: [8, 14], weight: 0, shape: 'spider', glow: 0xff3030 },
    crawler:       { color: 0x8fa3b8, size: 0.95, hp: 14, damage: 4, speed: 2.2, coins: [6, 12],  weight: 0, glow: 0x7fe8ff },
    // 3.5 — TUEURS : ils traquent le joueur de loin (hunt = portée de traque) et perdent sa trace s'il se cache.
    // arm : objet tenu en main · helmet : casque · ranged : tire des carreaux · explode : saute sur le joueur
    killer: {
        color: 0x3b2f3a, size: 0.95, hp: 28, damage: 7, speed: 2.9, coins: [14, 24], weight: 0,
        sound: 150, wave: 'sawtooth', glow: 0xff4040, hunt: 48, arm: 'sword', helmet: 0x6b2222,
    },
    brute: {
        color: 0x5d4b3a, size: 1.3, hp: 46, damage: 11, speed: 1.9, coins: [26, 40], weight: 0,
        sound: 110, wave: 'square', glow: 0xffa040, hunt: 40, arm: 'hammer', helmet: 0x4a4a52,
    },
    bomber: {
        color: 0x4a3b22, size: 0.85, hp: 14, damage: 4, speed: 3.2, coins: [16, 26], weight: 0,
        sound: 380, wave: 'triangle', glow: 0xffcc33, hunt: 44, arm: 'bomb', explode: { damage: 14, radius: 3.4, dig: 2, maxHard: 2.2 },
    },
    sniper: {
        color: 0x2e3b4a, size: 0.9, hp: 18, damage: 5, speed: 2.4, coins: [18, 28], weight: 0,
        sound: 300, wave: 'square', glow: 0x7fe8ff, hunt: 52, arm: 'crossbow', helmet: 0x25303d,
        ranged: { damage: 6, every: 2.4, min: 7, max: 22 },
    },
};

// ------------------------------------------------------------
// 2.3 — RÈGLES D'APPARITION : où (surface / galerie), quand (nuit / toujours), biome, profondeur, progression
// tier : niveau de progression minimal (0 à 3, voir LM.danger.tier) ; maxY : seulement sous cette hauteur
// biomes/zones : la créature apparaît si le biome OU la zone (volcan, cristal) correspond
// ------------------------------------------------------------
LM.SPAWN = [
    // Surface, la nuit (créatures d'origine)
    { type: 'zombie',   where: 'surface', time: 'night', w: 35 },
    { type: 'skeleton', where: 'surface', time: 'night', w: 25 },
    { type: 'spider',   where: 'surface', time: 'night', w: 20 },
    { type: 'wolf',     where: 'surface', time: 'night', w: 15 },
    { type: 'bear',     where: 'surface', time: 'night', w: 12 },
    { type: 'golem',    where: 'surface', time: 'night', w: 5, fromNight: 2 },
    { type: 'bat',      where: 'surface', time: 'night', w: 10, tier: 1 },
    // Surface, de jour comme de nuit
    { type: 'wolf',          where: 'surface', time: 'any', biomes: ['forest', 'plains', 'hills'], w: 30, tier: 1 },
    { type: 'scorpion',      where: 'surface', time: 'any', biomes: ['desert'], zones: ['volcano'], w: 40, tier: 1 },
    { type: 'spider_giant',  where: 'surface', time: 'any', biomes: ['forest'], w: 12, tier: 2 },
    { type: 'golem_corrupt', where: 'surface', time: 'any', biomes: ['mountains'], zones: ['volcano', 'crystal'], w: 14, tier: 2 },
    { type: 'crawler',       where: 'surface', time: 'any', w: 6, tier: 2 },            // remonte des profondeurs
    // Galeries (sous la surface)
    { type: 'bat',           where: 'cave', w: 40 },
    { type: 'zombie',        where: 'cave', w: 10, tier: 1 },
    { type: 'spider',        where: 'cave', w: 18, tier: 1 },
    { type: 'crawler',       where: 'cave', w: 25, tier: 1, maxY: 0 },
    { type: 'spider_giant',  where: 'cave', w: 12, tier: 2, maxY: -20 },
    { type: 'golem_corrupt', where: 'cave', w: 10, tier: 2, maxY: -40 },
    // 3.5 — les tueurs rôdent la nuit en surface une fois l'aventure avancée (le champ de bataille en fait apparaître bien plus)
    { type: 'killer', where: 'surface', time: 'night', w: 18, tier: 1 },
    { type: 'sniper', where: 'surface', time: 'night', w: 10, tier: 2 },
    { type: 'bomber', where: 'surface', time: 'night', w: 10, tier: 2 },
    { type: 'killer', where: 'cave',    w: 12, tier: 1 },
];

// 2.3 — Dangers, événements, mort, récompense de survie
LM.DANGER = {
    DAY_SPAWN_EVERY: 13,        // s entre deux tentatives d'apparition de jour (divisé selon la progression)
    CAVE_SPAWN_EVERY: 9,        // s en galerie
    EVENT_FIRST: 90,            // s de jeu avant le premier événement (3.5 : de l'action tout de suite)
    EVENT_EVERY: [150, 260],    // s entre deux événements
    DEATH_COIN_LOSS: 0.15,      // part des pièces perdue en réapparaissant au camp
    DEATH_COIN_CAP: 400,        // perte maximum
    FREE_REVIVE_MS: 10 * 60 * 1000,   // une résurrection gratuite toutes les 10 minutes
    REVIVE_HEALTH: 0.6,         // part de la vie rendue en se relevant
    SURVIVAL_EVERY: 120,        // s de survie entre deux récompenses
};
LM.ANIMALS = {
    // Animaux de la ferme : on peut les attraper ; ils donnent des pièces (viande, laine, lait…)
    sheep:   { body: 0xF5F5F5, head: 0xE8E8E8, size: 0.7, sound: 600, hp: 5, coins: [3, 6], drops: { wool: [1, 2] } },
    cow:     { body: 0x6B4423, head: 0x8B5A2B, size: 0.8, sound: 400, hp: 8, coins: [4, 8], drops: { leather: [1, 1], raw_meat: [1, 2] } },
    pig:     { body: 0xF5A3A3, head: 0xF08080, size: 0.7, sound: 350, hp: 6, coins: [3, 7], drops: { raw_meat: [1, 2] } },
    chicken: { body: 0xFFFFFF, head: 0xFFFFAA, size: 0.5, sound: 900, hp: 3, coins: [1, 3], drops: { raw_meat: [1, 1] } },
};

// ------------------------------------------------------------
// RECETTES DE CRAFT (Phase 2) — ingrédients (objets) -> résultat
// ------------------------------------------------------------
LM.RECIPES = [
    // Établi
    // À la main (sans station)
    { id: 'workbench',    station: 'hand',    out: 'workbench', qty: 1, inputs: { planks: 8 } },
    { id: 'furnace_blk',  station: 'hand',    out: 'furnace',   qty: 1, inputs: { rock: 8 } },
    { id: 'planks',       station: 'hand',    out: 'planks', qty: 4,  inputs: { oak_wood: 1 } },
    { id: 'torches',      station: 'hand',    out: 'torch',  qty: 12, inputs: { coal: 2 } },
    { id: 'arrows',       station: 'bench',   out: 'arrow',  qty: 16, inputs: { copper: 2 } },
    { id: 'chest',        station: 'bench',   out: 'chest',  qty: 1,  inputs: { planks: 8, iron: 2 } },
    { id: 'armor',        station: 'bench',   armor: true,    inputs: { leather: 4, wool: 2 } },
    { id: 'sword_stone',  station: 'bench',   weapon: 'stone_sword', inputs: { planks: 2, rock: 3 } },
    { id: 'sword_iron',   station: 'bench',   weapon: 'iron_sword',  inputs: { planks: 2, iron: 4 } },
    { id: 'bow',          station: 'bench',   weapon: 'bow',         inputs: { planks: 3, copper: 2 } },
    { id: 'pick_stone',   station: 'bench',   pick: 1, inputs: { planks: 3, coal: 2 } },
    { id: 'pick_iron',    station: 'bench',   pick: 2, inputs: { planks: 2, iron: 3 } },
    { id: 'pick_gold',    station: 'bench',   pick: 3, inputs: { gold: 4, iron: 2 } },
    { id: 'pick_diamond', station: 'bench',   pick: 4, inputs: { diamond: 3, gold: 2, planks: 2 } },
    // Four
    { id: 'glass',        station: 'furnace', out: 'glass',  qty: 2, inputs: { sand: 2 } },
    { id: 'bricks',       station: 'furnace', out: 'bricks', qty: 2, inputs: { rock: 2 } },
    { id: 'cooked_meat',  station: 'furnace', mat: 'cooked_meat', qty: 2, inputs: { raw_meat: 1, coal: 1 } },
    // 3.3 — maison et nourriture
    { id: 'door',         station: 'bench',   out: 'door',   qty: 1, inputs: { planks: 6 } },
    { id: 'stairs',       station: 'bench',   out: 'stairs', qty: 4, inputs: { planks: 6 } },
    { id: 'window',       station: 'bench',   out: 'window', qty: 2, inputs: { glass: 1, planks: 1 } },
    { id: 'bed',          station: 'bench',   out: 'bed',    qty: 1, inputs: { planks: 3, wool: 3 } },
    { id: 'stew',         station: 'furnace', out: 'stew',   qty: 1, inputs: { raw_meat: 1, apple: 1, berries: 2 } },
    // 3.5 — armes du champ de bataille et bombes (bomb : qty bombes ajoutées au stock)
    { id: 'sword_gold',    station: 'bench',   weapon: 'gold_sword',    inputs: { gold: 4, planks: 2 } },
    { id: 'sword_diamond', station: 'bench',   weapon: 'diamond_sword', inputs: { diamond: 3, gold: 2, planks: 2 } },
    { id: 'hammer',        station: 'bench',   weapon: 'war_hammer',    inputs: { iron: 4, rock: 6, planks: 3 } },
    { id: 'crossbow',      station: 'bench',   weapon: 'crossbow',      inputs: { iron: 3, copper: 2, planks: 4 } },
    { id: 'bombs',         station: 'furnace', bomb: 'bomb',     qty: 2, inputs: { coal: 3, sand: 2, iron: 1 } },
    { id: 'dynamite',      station: 'furnace', bomb: 'dynamite', qty: 1, inputs: { coal: 5, sand: 3, copper: 2 } },
    { id: 'sandbags',      station: 'bench',   out: 'sandbag',   qty: 8, inputs: { sand: 6, wool: 1 } },
];

// Butin d'un coffre (Phase 2) : deux tirages pondérés par coffre
LM.CHEST_LOOT = [
    { w: 4, coins: [15, 40] },
    { w: 4, item: 'arrow',  qty: [4, 10] },
    { w: 3, item: 'copper', qty: [2, 5] },
    { w: 2, item: 'iron',   qty: [1, 3] },
    { w: 1, item: 'gold',   qty: [1, 2] },
    { w: 1, item: 'ruby',   qty: [1, 1] },
    { w: 3, item: 'bomb',   qty: [1, 3] },     // 3.5 : on trouve des bombes dans les coffres
];

// ------------------------------------------------------------
// COMPAGNON (Phase 3) : golem de poche qui suit le joueur et frappe les monstres proches
// ------------------------------------------------------------
LM.COMPANION = { price: 60, damage: 2, cooldown: 1.2, range: 3.2, scale: 0.6 };

// ------------------------------------------------------------
// ÉVÉNEMENTS HEBDOMADAIRES (Phase 3) : un par semaine, en rotation.
// Objectif à atteindre pendant la semaine -> pièces + badge exclusif (jamais vendu).
// metric : ore:<clé> (minerai trouvé), kill (monstre vaincu), boss (boss vaincu)
// bonusOre / bonusChance : minerai bonus à chaque minerai trouvé ; coinMul : pièces des monstres
// ------------------------------------------------------------
LM.EVENTS = [
    { id: 'ruby_week',     metric: 'ore:ruby',     target: 20, bonusOre: 'ruby', bonusChance: 0.3, coinMul: 1, reward: { coins: 150, badge: 'badge_ruby' } },
    { id: 'monster_week',  metric: 'kill',         target: 30, coinMul: 2, reward: { coins: 150, badge: 'badge_hunter' } },
    { id: 'lorenite_week', metric: 'ore:lorenite', target: 3,  bonusOre: 'diamond', bonusChance: 0.2, coinMul: 1, reward: { coins: 300, badge: 'badge_lorenite' } },
    { id: 'boss_week',     metric: 'boss',         target: 2,  coinMul: 1.5, reward: { coins: 250, badge: 'badge_boss' } },
    { id: 'blood_moon',    metric: 'kill',         target: 60, coinMul: 2, spawnMul: 2, reward: { coins: 200, badge: 'badge_blood' } },
    { id: 'gold_rush',     metric: 'ore:gold',     target: 15, bonusOre: 'gold', bonusChance: 0.5, coinMul: 1.5, reward: { coins: 200, badge: 'badge_gold' } },
];

// ------------------------------------------------------------
// PRODUITS (achats in-app Playgama). Les identifiants doivent exister dans le tableau de bord Playgama.
// consumable : rechargeable (consommé après livraison) ; permanent : achat unique
// ------------------------------------------------------------
LM.PRODUCTS = {
    coins_500: { type: 'consumable', coins: 500 },
    vip_pass:  { type: 'permanent', vipBonus: 0.25 },
};

// ------------------------------------------------------------
// BOSS (Phase 2) — apparaissent la nuit, tous les `everyNights` nuits à partir de `fromNight`
// Stone Golem en premier ; Spider Queen et Magma King à venir.
// ------------------------------------------------------------
LM.BOSSES = {
    // arena : rayon (blocs) autour du point d'apparition ; le boss ne sort pas de l'arène
    stone_golem: { arena: 16, monster: 'golem', hp: 120, scale: 2.2, damage: 8, speed: 1.2, coins: [80, 120], fromNight: 3, everyNights: 3 },
    // La Spider Queen invoque des araignées tant qu'elle est en vie (summon.every secondes, summon.count par vague, max summon.max vivantes)
    spider_queen: { arena: 16, monster: 'spider', hp: 180, scale: 2.6, damage: 5, speed: 2.2, coins: [120, 180], fromNight: 4, everyNights: 4, summon: { every: 9, count: 2, max: 6, monster: 'spider' } },
    // Le Magma King (corps de lave) invoque des zombies et frappe fort ; couleur orange
    magma_king: { arena: 18, monster: 'golem', hp: 260, scale: 2.8, damage: 10, speed: 1.4, coins: [200, 300], fromNight: 10, everyNights: 10, tint: 0xff5a1f, summon: { every: 12, count: 1, max: 4, monster: 'zombie' } },
    // 3.5 — Chef de guerre : boss de la dernière vague du champ de bataille (jamais dans la rotation des nuits)
    warlord: { arena: 24, monster: 'brute', hp: 320, scale: 1.9, damage: 13, speed: 2.0, coins: [260, 380], fromNight: 9999, everyNights: 9999, tint: 0x7a1f1f, summon: { every: 10, count: 1, max: 3, monster: 'killer' } },
};

// ------------------------------------------------------------
// 3.5 — CHAMP DE BATAILLE : un seul lieu par monde, défendu par des vagues de tueurs.
// Le joueur entre dans l'arène, survit aux vagues, puis au Chef de guerre à la dernière vague.
// ------------------------------------------------------------
// 3.5 — RAID DE TUEURS : une escouade vient chercher le joueur, dès le début de l'aventure.
// n : nombre de tueurs selon le niveau de danger (0 à 3) · types : qui peut venir
LM.RAID = {
    count: [1, 2, 3, 4],
    types: [['killer'], ['killer', 'bomber'], ['killer', 'bomber', 'sniper'], ['killer', 'brute', 'sniper', 'bomber']],
    coins: 40,                 // + 20 par niveau de danger
};

// 3.8 — SOLDATS ALLIÉS : ils se battent à côté du joueur sur le champ de bataille.
LM.ALLY = { hp: 42, damage: 7, speed: 2.7, size: 0.95, color: 0x3c4a63, helmet: 0x8c93a0, cooldown: 0.9, range: 2.3, guard: 7 };

LM.BATTLE = {
    RADIUS: 17,              // rayon du terrain construit
    ARENA: 26,               // rayon dans lequel la bataille se déclenche et se joue
    LEAVE: 46,               // au-delà : la bataille s'arrête (les tueurs disparaissent)
    MAX_ALIVE: 10,           // tueurs vivants en même temps
    SPAWN_EVERY: 1.6,        // s entre deux arrivées de tueurs
    ALLIES: [3, 4, 5],       // soldats alliés envoyés à chaque vague
    SHELL_EVERY: [7, 12],    // s entre deux obus d'artillerie
    SHELL: { damage: 26, radius: 4.6, dig: 2.4, maxHard: 2.2 },
    SHELL_WARN: 1.6,         // s entre le sifflement et l'impact
    COOLDOWN: 240,           // s avant de pouvoir relancer la bataille
    START_DELAY: 2.5,        // s entre l'entrée dans l'arène et la première vague
    HIDE_LOSE: 1.6,          // s cachés avant que les tueurs perdent la trace
    HIDE_SEARCH: 9,          // s de fouille à la dernière position connue
    AMBUSH_AFTER: 3,         // s cachés pour armer l'embuscade (prochain coup doublé)
    WAVES: [
        { kills: 6,  types: ['killer', 'killer', 'bomber'] },
        { kills: 9,  types: ['killer', 'sniper', 'bomber', 'brute'] },
        { kills: 12, types: ['killer', 'brute', 'sniper', 'bomber'], boss: 'warlord' },
    ],
    REWARD: { coins: 220, items: { bomb: 3, arrow: 12 } },
};

// ------------------------------------------------------------
// SAC À DOS (capacité totale en objets)
// ------------------------------------------------------------
LM.BACKPACK = [
    { capacity: 120, price: 0 },
    { capacity: 240, price: 40 },
    { capacity: 480, price: 150 },
];
LM.MAX_HEALTH_UPGRADES = [
    { max: 20, price: 0 },
    { max: 25, price: 60 },
    { max: 30, price: 150 },
];

// ------------------------------------------------------------
// BOUTIQUE (onglet Équipement) — lots d'objets
// ------------------------------------------------------------
LM.SHOP_GOODS = [
    { id: 'arrows',  item: 'arrow',  qty: 10, price: 10 },
    { id: 'torches', item: 'torch',  qty: 8,  price: 6 },
    { id: 'planks',  item: 'planks', qty: 16, price: 8 },
    { id: 'glass',   item: 'glass',  qty: 8,  price: 10 },
    { id: 'bricks',  item: 'bricks', qty: 16, price: 12 },
    { id: 'bread',   item: 'bread',  qty: 4,  price: 10 },     // 3.3
    { id: 'door',    item: 'door',   qty: 1,  price: 12 },
    { id: 'stairs',  item: 'stairs', qty: 8,  price: 12 },
    { id: 'window',  item: 'window', qty: 4,  price: 10 },
    { id: 'bed',     item: 'bed',    qty: 1,  price: 30 },
    { id: 'sandbags', item: 'sandbag', qty: 12, price: 14 },   // 3.5 : barricades
];

// ------------------------------------------------------------
// QUÊTES (tutoriel puis objectifs)
// type : mine | sell | buy | place | survive_night
// ------------------------------------------------------------
LM.QUESTS = [
    { id: 'q_dirt',   type: 'mine',  targets: ['grass', 'dirt'], count: 5,  reward: { coins: 5 } },
    { id: 'q_stone',  type: 'mine',  targets: ['stone', 'rock'], count: 10, reward: { coins: 10 } },
    { id: 'q_coal',   type: 'mine',  targets: ['coal_ore'],      count: 3,  reward: { coins: 10 } },
    { id: 'q_sell',   type: 'sell',  count: 1,                   reward: { coins: 10 } },
    { id: 'q_pick',   type: 'buy',   target: 'stone_pickaxe',    count: 1,  reward: { items: { torch: 8 } } },
    { id: 'q_torch',  type: 'place', targets: ['torch'],         count: 3,  reward: { coins: 15 } },
    { id: 'q_iron',   type: 'mine',  targets: ['iron_ore'],      count: 3,  reward: { coins: 30 } },
    { id: 'q_night',  type: 'survive_night', count: 1,           reward: { coins: 40 } },
    { id: 'q_ipick',  type: 'buy',   target: 'iron_pickaxe',     count: 1,  reward: { coins: 20 } },
    { id: 'q_gold',   type: 'mine',  targets: ['gold_ore'],      count: 5,  reward: { coins: 60 } },
    { id: 'q_rich',   type: 'earn',  count: 500,                 reward: { coins: 100 } },
    // Suite de l'aventure : craft, couches profondes, boss, Lorenite
    { id: 'q_bench',  type: 'craft', target: 'workbench',        count: 1,  reward: { coins: 20 } },
    { id: 'q_ruby',   type: 'mine',  targets: ['ruby_ore'],      count: 3,  reward: { coins: 80 } },
    { id: 'q_gpick',  type: 'buy',   target: 'gold_pickaxe',     count: 1,  reward: { coins: 50 } },
    { id: 'q_boss',   type: 'boss',                              count: 1,  reward: { coins: 150 } },
    { id: 'q_diamond',type: 'mine',  targets: ['diamond_ore'],   count: 3,  reward: { coins: 200 } },
    { id: 'q_dpick',  type: 'buy',   target: 'diamond_pickaxe',  count: 1,  reward: { coins: 150 } },
    { id: 'q_lorenite', type: 'mine', targets: ['lorenite_ore'], count: 1,  reward: { coins: 300 } },
];

// ------------------------------------------------------------
// MATÉRIAUX (animaux), ARMURE, BONUS DE CONNEXION, CLASSEMENTS
// ------------------------------------------------------------
LM.MATS = ['wool', 'leather', 'raw_meat', 'cooked_meat'];
LM.MAT_COLORS = { wool: '#f4f4f4', leather: '#8b5a2b', raw_meat: '#d9534f', cooked_meat: '#8b4513', armor: '#7a4f2a' };
LM.LOGIN_REWARDS = [25, 30, 40, 50, 60, 80, 150];
LM.LEADERBOARDS = { depth: 'lorenmine_depth', lorenite: 'lorenmine_lorenite' };

// ------------------------------------------------------------
// MINERAIDEX — rareté et lieu d'apparition de chaque minerai (affichage)
// depth : texte de profondeur (clé de traduction ou plage Y)
// ------------------------------------------------------------
LM.DEX = {
    coal:     { rarity: 'common',    ore: 'coal_ore',     minY: -1,  maxY: 60, where: 'surface' },
    copper:   { rarity: 'common',    ore: 'copper_ore',   minY: -1,  maxY: 40, where: 'surface' },
    iron:     { rarity: 'rare',      ore: 'iron_ore',     minY: -1,  maxY: 18, where: 'surface' },
    gold:     { rarity: 'rare',      ore: 'gold_ore',     minY: -1,  maxY: 9,  where: 'surface' },
    ruby:     { rarity: 'epic',      ore: 'ruby_ore',     minY: -24, maxY: -1, where: 'deep' },
    diamond:  { rarity: 'epic',      ore: 'diamond_ore',  minY: -40, maxY: -25, where: 'deep' },
    crystal:  { rarity: 'epic',      ore: 'crystal_block', where: 'crystal' },
    lorenite: { rarity: 'legendary', ore: 'lorenite_ore', minY: -96, maxY: -41, where: 'lava' },
};
LM.RARITIES = ['common', 'rare', 'epic', 'legendary'];
// 3.10 : raretés dans la palette du jeu — pierre, cuivre, braise, or (du plus froid au plus chaud)
LM.RARITY_COLORS = { common: '#b9ab96', rare: '#cf7a3a', epic: '#e2452f', legendary: '#ffb020' };
// Récompenses de collection (part des minerais découverts)
LM.DEX_REWARDS = [
    { pct: 25,  id: 'coins',  value: 0.05 },   // +5 % de pièces
    { pct: 50,  id: 'speed',  value: 0.10 },   // +10 % de vitesse de minage
    { pct: 75,  id: 'rare',   value: 0.15 },   // +15 % de minerais rares
    { pct: 100, id: 'title' },                 // titre « Maître Prospecteur »
];

// ------------------------------------------------------------
// CAMP DE BASE — 5 bâtiments, niveaux 1 à 10 (0 = pas construit)
// cost(level) : coût pour passer au niveau `level` (pièces + minerais spécifiques)
// ------------------------------------------------------------
LM.CAMP_MAX = 10;
LM.BUILDINGS = {
    house:     { coins: 40,  growth: 1.55, ores: [['copper', 4], ['iron', 3], ['gold', 2], ['ruby', 1]],    pos: [-9, -6] },
    forge:     { coins: 60,  growth: 1.6,  ores: [['coal', 8], ['iron', 4], ['gold', 2], ['diamond', 1]],   pos: [9, -6] },
    warehouse: { coins: 50,  growth: 1.5,  ores: [['coal', 6], ['copper', 5], ['iron', 3], ['ruby', 1]],    pos: [-9, 5] },
    watchtower:{ coins: 80,  growth: 1.6,  ores: [['copper', 6], ['gold', 3], ['ruby', 2], ['diamond', 1]], pos: [9, 5] },
    lab:       { coins: 120, growth: 1.65, ores: [['iron', 5], ['ruby', 2], ['diamond', 1], ['lorenite', 1]], pos: [0, -11] },
};
LM.BUILDING_KEYS = Object.keys(LM.BUILDINGS);
// Effets par niveau
LM.CAMP_FX = {
    houseHealth: 2,          // +2 PV max par niveau
    houseNpcEvery: 2,        // +1 villageois tous les 2 niveaux
    forgeSpeed: 0.04,        // +4 % de vitesse de minage par niveau
    forgeDiscount: 0.025,    // -2,5 % sur les achats de la boutique par niveau
    warehouseSlots: 40,      // +40 places dans le sac par niveau
    towerRadius: [10, 3],    // rayon de détection : 10 + 3 par niveau
    labRareChance: 0.006,    // +0,6 % par niveau : un minerai rare de la couche en cassant la pierre
    labPassives: [3, 6, 9],  // niveaux qui débloquent les bonus passifs (régénération, ventes, minage)
};
