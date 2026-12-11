// ============================================================
// LorenMine — textures pixel générées au lancement (aucune image à charger)
// Atlas 8 × 8 tuiles de 16 px + icônes d'objets pour l'interface.
// ============================================================
'use strict';

LM.tex = {
    TILE: 16,
    GRID: 8,
    tiles: {},          // nom → { col, row }
    canvas: null,
    texture: null,
    _icons: {},

    TILE_NAMES: [
        'grass_top', 'grass_side', 'dirt', 'stone', 'rock', 'sand', 'snow', 'oak_side',
        'oak_top', 'planks', 'glass', 'leaves', 'torch', 'torch_top', 'bricks', 'bedrock',
        'coal_ore', 'copper_ore', 'iron_ore', 'gold_ore', 'ruby_ore', 'diamond_ore', 'lorenite_ore', 'trader_side',
        'trader_top', 'lava', 'obsidian', 'cactus_side', 'cactus_top', 'bench_top', 'bench_side', 'furnace_top', 'furnace_side', 'apple_leaves',
        'basalt', 'basalt_top', 'crystal_block', 'mossy_bricks', 'fragile_stone', 'toxic_rock', 'chest_side', 'chest_top', 'relic',
        'window', 'door_bottom', 'door_top', 'bed_top', 'bed_side',
        'sandbag', 'sandbag_top', 'corrupted_stone',
    ],

    // Générateur pseudo-aléatoire déterministe (mêmes textures à chaque lancement)
    _rng(seed) {
        let s = seed >>> 0;
        return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    },

    _hex(c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; },

    build() {
        const T = this.TILE, G = this.GRID;
        const cv = document.createElement('canvas');
        cv.width = cv.height = T * G;
        const ctx = cv.getContext('2d');
        this.TILE_NAMES.forEach((name, i) => {
            const col = i % G, row = Math.floor(i / G);
            this.tiles[name] = { col, row };
            const img = ctx.createImageData(T, T);
            this._draw(name, img.data, i + 1);
            ctx.putImageData(img, col * T, row * T);
        });
        this.canvas = cv;
        const tex = new THREE.CanvasTexture(cv);
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
        this.texture = tex;
        return tex;
    },

    // UV d'une tuile (u0, v0 bas, u1, v1 haut) avec un léger retrait anti-débordement
    uv(name) {
        const t = this.tiles[name] || this.tiles.stone;
        // Retrait d'un demi-texel : supprime les fines lignes dues aux tuiles voisines
        const G = this.GRID, e = 0.5 / (this.TILE * G);
        return [t.col / G + e, 1 - (t.row + 1) / G + e, (t.col + 1) / G - e, 1 - t.row / G - e];
    },

    _draw(name, d, seed) {
        const T = this.TILE;
        const r = this._rng(seed * 7919);
        const px = (x, y, rgb, a = 255) => {
            if (x < 0 || y < 0 || x >= T || y >= T) return;
            const i = (y * T + x) * 4;
            d[i] = Math.max(0, Math.min(255, rgb[0]));
            d[i + 1] = Math.max(0, Math.min(255, rgb[1]));
            d[i + 2] = Math.max(0, Math.min(255, rgb[2]));
            d[i + 3] = a;
        };
        const shade = (rgb, k) => [rgb[0] * k, rgb[1] * k, rgb[2] * k];
        const noiseFill = (base, amount, a = 255) => {
            const b = this._hex(base);
            for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) px(x, y, shade(b, 1 - amount / 2 + r() * amount), a);
        };
        // 3.11 — halo : un minerai précieux pose une auréole claire sur la roche autour de lui,
        // ce qui le rend repérable de loin dans une galerie sombre. Sans halo, le rendu est l'ancien.
        const speckles = (color, light, count, halo) => {
            const c = this._hex(color), l = this._hex(light);
            for (let n = 0; n < count; n++) {
                const cx = 2 + Math.floor(r() * 11), cy = 2 + Math.floor(r() * 11);
                if (halo) {
                    for (let dy = -2; dy <= 3; dy++) for (let dx = -2; dx <= 3; dx++) {
                        const d = Math.hypot(dx - 0.5, dy - 0.5);
                        if (d < 1.4 || d > 2.9) continue;
                        px(cx + dx, cy + dy, shade(c, 0.5 + (2.9 - d) * 0.3));
                    }
                }
                const cells = [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [0, -1]];
                cells.forEach(([dx, dy], k) => { if (k < 4 || r() < 0.5) px(cx + dx, cy + dy, shade(c, halo ? 1.05 + r() * 0.25 : 0.85 + r() * 0.3)); });
                px(cx, cy, l);
                if (halo) { px(cx + 1, cy, l); px(cx, cy + 1, shade(l, 0.9)); }
            }
        };
        switch (name) {
            case 'grass_top': noiseFill('#5fa83c', 0.25); for (let n = 0; n < 18; n++) px(Math.floor(r() * T), Math.floor(r() * T), this._hex('#7fc94f')); break;
            case 'dirt': noiseFill('#86592f', 0.3); for (let n = 0; n < 10; n++) px(Math.floor(r() * T), Math.floor(r() * T), this._hex('#5f3d1f')); break;
            case 'grass_side': {
                noiseFill('#86592f', 0.3);
                const g = this._hex('#5fa83c');
                for (let x = 0; x < T; x++) {
                    const depth = 3 + Math.floor(r() * 3);
                    for (let y = 0; y < depth; y++) px(x, y, shade(g, 0.85 + r() * 0.3));
                }
                break;
            }
            case 'stone': noiseFill('#8a8a8a', 0.22); for (let n = 0; n < 6; n++) { const x = Math.floor(r() * 13), y = Math.floor(r() * 15); for (let k = 0; k < 3; k++) px(x + k, y, this._hex('#6c6c6c')); } break;
            case 'rock': {
                noiseFill('#7a7a7a', 0.2);
                const dark = this._hex('#4f4f4f');
                for (let y = 0; y < T; y += 4) for (let x = 0; x < T; x++) if (r() < 0.55) px(x, y + ((x >> 2) % 2), dark);
                for (let n = 0; n < 8; n++) px(Math.floor(r() * T), Math.floor(r() * T), this._hex('#a0a0a0'));
                break;
            }
            case 'sand': noiseFill('#e6d49c', 0.14); break;
            case 'snow': noiseFill('#f4f8ff', 0.06); for (let n = 0; n < 8; n++) px(Math.floor(r() * T), Math.floor(r() * T), this._hex('#d6e2f2')); break;
            case 'oak_side': {
                const b = this._hex('#7a5530');
                for (let x = 0; x < T; x++) { const k = (x % 4 === 0) ? 0.7 : 0.9 + r() * 0.2; for (let y = 0; y < T; y++) px(x, y, shade(b, k * (0.92 + r() * 0.12))); }
                break;
            }
            case 'oak_top': {
                const b = this._hex('#b58b54'), ring = this._hex('#8a6438');
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    const dist = Math.hypot(x - 7.5, y - 7.5);
                    px(x, y, (Math.floor(dist) % 3 === 0) ? ring : shade(b, 0.92 + r() * 0.12));
                    if (x === 0 || y === 0 || x === T - 1 || y === T - 1) px(x, y, this._hex('#6b4a28'));
                }
                break;
            }
            case 'planks': {
                const b = this._hex('#c19a5b');
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    let k = 0.9 + r() * 0.15;
                    if (y % 4 === 3) k = 0.62;
                    if ((x === 5 && Math.floor(y / 4) % 2 === 0) || (x === 12 && Math.floor(y / 4) % 2 === 1)) k = 0.7;
                    px(x, y, shade(b, k));
                }
                break;
            }
            case 'glass': {
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    const edge = x === 0 || y === 0 || x === T - 1 || y === T - 1;
                    if (edge) px(x, y, this._hex('#d8f0ff'), 255);
                    else if (x === y + 3 || x === y + 4 || x === y - 6) px(x, y, this._hex('#ffffff'), 160);
                    else px(x, y, this._hex('#b6e2ff'), 60);
                }
                break;
            }
            case 'leaves': {
                const b = this._hex('#3c7a2c');
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    if (r() < 0.14) px(x, y, [0, 0, 0], 0);
                    else px(x, y, shade(b, 0.75 + r() * 0.45));
                }
                break;
            }
            case 'torch': {
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) px(x, y, [0, 0, 0], 0);
                for (let y = 6; y < T; y++) { px(7, y, this._hex('#8a5a2b')); px(8, y, this._hex('#6b4423')); }
                const flame = ['#fff3a0', '#ffd23f', '#ff9a1f', '#ff6a00'];
                for (let y = 1; y < 7; y++) for (let x = 6; x < 10; x++) {
                    const dist = Math.abs(x - 7.5) + Math.abs(y - 4);
                    if (dist < 3.2) px(x, y, this._hex(flame[Math.min(3, Math.floor(dist))]));
                }
                break;
            }
            case 'torch_top': {
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) px(x, y, [0, 0, 0], 0);
                for (let y = 6; y < 10; y++) for (let x = 6; x < 10; x++) px(x, y, this._hex(Math.abs(x - 7.5) + Math.abs(y - 7.5) < 1.5 ? '#fff3a0' : '#ff9a1f'));
                break;
            }
            case 'bricks': {
                const b = this._hex('#a5452a'), m = this._hex('#d8cbb8');
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    const row = Math.floor(y / 4);
                    const off = row % 2 ? 4 : 0;
                    const mortar = y % 4 === 3 || (x + off) % 8 === 7;
                    px(x, y, mortar ? shade(m, 0.9 + r() * 0.1) : shade(b, 0.85 + r() * 0.25));
                }
                break;
            }
            case 'bedrock': noiseFill('#3a3a3a', 0.6); break;
            // 2.2 : biome Volcan (basalte), biome Cristal, ruines
            case 'basalt': { noiseFill('#2a2628', 0.28); for (let x = 3; x < T; x += 5) for (let y = 0; y < T; y++) if (r() < 0.7) px(x, y, shade(this._hex('#1a1718'), 1)); break; }
            case 'basalt_top': noiseFill('#332d2e', 0.32); speckles('#ff5a1a', '#ffb347', 1); break;
            // 3.12 — Lorenite : le cristal passe du bleu à l'or en fusion, signature visuelle du jeu
            case 'crystal_block': {
                noiseFill('#3a2a1e', 0.22);
                for (let n = 0; n < 5; n++) {        // éclats de cristal en diagonale
                    const cx = Math.floor(r() * T), cy = Math.floor(r() * T), len = 3 + Math.floor(r() * 4);
                    for (let k = 0; k < len; k++) { px((cx + k) % T, (cy + k) % T, this._hex(k % 2 ? '#ffb347' : '#fff0c8')); px((cx + k + 1) % T, (cy + k) % T, this._hex('#e07a1e')); }
                }
                break;
            }
            // Roche corrompue : veines d'or liquide qui courent dans la pierre sombre
            case 'corrupted_stone': {
                noiseFill('#3b332c', 0.26);
                for (let n = 0; n < 4; n++) {
                    let cx = Math.floor(r() * T), cy = Math.floor(r() * T);
                    for (let k = 0; k < 9; k++) {
                        px(cx & 15, cy & 15, this._hex(k % 3 ? '#e08a22' : '#ffd27a'));
                        px((cx + 1) & 15, cy & 15, this._hex('#8a4a12'));
                        cx += r() < 0.5 ? 1 : 0; cy += r() < 0.7 ? 1 : -1;
                    }
                }
                break;
            }
            // 2.3 : pierre fissurée (s'effondre) et roche toxique (poche de gaz)
            // 2.8 : cache d'objet caché (coffret violet et or qui luit)
            case 'relic': {
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    const edge = x < 2 || y < 2 || x > T - 3 || y > T - 3;
                    px(x, y, edge ? shade(this._hex('#ffcf3a'), 0.85 + r() * 0.25) : shade(this._hex('#5a2a9a'), 0.8 + r() * 0.35));
                }
                for (let k = 0; k < 6; k++) { const x = 4 + Math.floor(r() * 8), y = 4 + Math.floor(r() * 8); px(x, y, this._hex('#e8c8ff')); }
                for (let i = 6; i <= 9; i++) { px(i, 7, this._hex('#fff2b0')); px(7, i - 1, this._hex('#fff2b0')); px(8, i - 1, this._hex('#fff2b0')); }
                break;
            }
            // 3.3 : fenêtre (cadre en bois, vitre en croix), porte (bas plein, haut vitré), lit
            case 'window': {
                const wood = this._hex('#8a5a2b');
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    const frame = x < 2 || y < 2 || x > T - 3 || y > T - 3 || x === 7 || x === 8 || y === 7 || y === 8;
                    if (frame) px(x, y, shade(wood, 0.85 + r() * 0.2), 255);
                    else if (x - y === 3 || x - y === 4) px(x, y, this._hex('#ffffff'), 150);
                    else px(x, y, this._hex('#b6e2ff'), 70);
                }
                break;
            }
            case 'door_bottom': case 'door_top': {
                const wood = this._hex('#9a6a35'), dark = this._hex('#5e3b17');
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    let c = shade(wood, 0.82 + r() * 0.25);
                    if (x === 0 || x === T - 1 || (name === 'door_top' && y === 0) || (name === 'door_bottom' && y === T - 1)) c = dark;
                    if (x % 5 === 0) c = shade(wood, 0.7);
                    if (name === 'door_top' && x > 2 && x < T - 3 && y > 2 && y < 10) c = (x === 7 || x === 8 || y === 6) ? dark : this._hex('#b6e2ff');
                    if (name === 'door_bottom' && (x === 12 || x === 13) && (y === 2 || y === 3)) c = this._hex('#e8c050');
                    px(x, y, c);
                }
                break;
            }
            case 'bed_top': {
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    let c = y < 5 ? shade(this._hex('#f4f4f4'), 0.9 + r() * 0.1) : shade(this._hex('#c0392b'), 0.85 + r() * 0.2);
                    if (x === 0 || x === T - 1 || y === 0 || y === T - 1) c = this._hex('#6b4220');
                    if (y >= 5 && (x + y) % 6 === 0) c = shade(this._hex('#e05a4a'), 1);
                    px(x, y, c);
                }
                break;
            }
            case 'bed_side': {
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    let c = y < 9 ? shade(this._hex('#c0392b'), 0.85 + r() * 0.2) : shade(this._hex('#8a5a2b'), 0.8 + r() * 0.2);
                    if (y === 8) c = this._hex('#f4f4f4');
                    px(x, y, c);
                }
                break;
            }
            // 3.5 — sac de sable : deux rangées de sacs cousus (barricades du champ de bataille)
            case 'sandbag': {
                const bag = this._hex('#c2a868'), seam = this._hex('#5f4f2a');
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    const row = y < 8 ? 0 : 1;
                    const sx = (x + row * 4) % 8;                       // sacs décalés d'une rangée à l'autre
                    const ly = row ? y - 8 : y;
                    let k = 0.9 + r() * 0.14, c = bag;
                    if (ly === 0 || ly === 7 || sx === 0) { c = seam; k = 1; }        // coutures et bords des sacs
                    else if (sx === 1 || ly === 1) k = 0.74;                          // ombre contre la couture
                    else if (sx >= 3 && sx <= 4 && ly > 2 && ly < 6) k = 1.16;        // bosse éclairée du sac
                    px(x, y, shade(c, k));
                }
                break;
            }
            case 'sandbag_top': {
                const bag = this._hex('#c6ac6c'), seam = this._hex('#806c3e');
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    let k = 0.9 + r() * 0.14;
                    if (x % 8 === 0 || y % 5 === 0) k = 0.62;
                    px(x, y, shade(k < 0.65 ? seam : bag, k));
                }
                break;
            }
            case 'fragile_stone': {
                noiseFill('#8a8a8a', 0.22);
                const crack = this._hex('#3e3e3e');
                for (let n = 0; n < 4; n++) {
                    let x = 2 + Math.floor(r() * 12), y = 0;
                    while (y < T) { px(x, y, crack); y++; x += Math.floor(r() * 3) - 1; if (r() < 0.25) px(x + 1, y, crack); }
                }
                break;
            }
            case 'toxic_rock': {
                noiseFill('#5f6a52', 0.26);
                speckles('#7cff3a', '#d4ff9a', 4);
                for (let n = 0; n < 14; n++) px(Math.floor(r() * T), Math.floor(r() * T), this._hex('#3c5a1e'));
                break;
            }
            case 'mossy_bricks': {
                const b = this._hex('#8a8a86'), m = this._hex('#5d5d58'), moss = this._hex('#4f7a2e');
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    const row = Math.floor(y / 4), off = row % 2 ? 4 : 0;
                    const mortar = y % 4 === 3 || (x + off) % 8 === 7;
                    let c = mortar ? shade(m, 0.9 + r() * 0.1) : shade(b, 0.82 + r() * 0.25);
                    if (r() < 0.22 + (y > 10 ? 0.25 : 0)) c = shade(moss, 0.8 + r() * 0.35);
                    px(x, y, c);
                }
                break;
            }
            case 'lava': noiseFill('#e0531b', 0.35); speckles('#ffd23a', '#ff8a1c', 6); break;
            case 'obsidian': noiseFill('#1b1410', 0.3); speckles('#7a3a18', '#c86a28', 4); break;   // 3.11 : reflets de braise
            case 'apple_leaves': noiseFill('#3c7a2c', 0.16); speckles('#d62828', '#ff6b6b', 7); break;
            case 'cactus_side': noiseFill('#2f7d32', 0.12); for (let x = 2; x < T; x += 4) for (let y = 0; y < T; y++) px(x, y, shade(this._hex('#1f5c23'), 0.9)); break;
            case 'cactus_top': noiseFill('#3c9a3c', 0.1); for (let n = 0; n < 8; n++) px(Math.floor(r() * T), Math.floor(r() * T), shade(this._hex('#e8f0c0'), 1)); break;
            case 'bench_top': { const b = this._hex('#c19a5b'); for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { let k = 0.9 + r() * 0.12; if (x % 8 === 0 || y % 8 === 0) k = 0.6; if (x > 3 && x < 12 && y > 3 && y < 12) k = 0.75; px(x, y, shade(b, k)); } break; }
            case 'bench_side': { const b = this._hex('#8a6a3f'); for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { let k = 0.9 + r() * 0.12; if (y % 4 === 3) k = 0.6; if (y > 4 && y < 11 && x > 4 && x < 11) k = 0.45; px(x, y, shade(b, k)); } break; }
            case 'furnace_top': noiseFill('#6e6e6e', 0.2); for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) px(x, y, shade(this._hex('#3a3a3a'), 1)); break;
            case 'furnace_side': noiseFill('#7a7a7a', 0.18); for (let y = 6; y < 12; y++) for (let x = 5; x < 11; x++) px(x, y, shade(this._hex('#ff7a1a'), 1)); break;
            case 'coal_ore':     noiseFill('#8a8a8a', 0.2); speckles('#1e1e1e', '#4a4a4a', 5); break;
            case 'copper_ore':   noiseFill('#8a8a8a', 0.2); speckles('#c8692e', '#ffb27a', 5); break;
            case 'iron_ore':     noiseFill('#8a8a8a', 0.2); speckles('#d8b19a', '#fff0e0', 5); break;
            case 'gold_ore':     noiseFill('#8a8a8a', 0.2); speckles('#f2c12e', '#fff6b0', 5, true); break;
            case 'ruby_ore':     noiseFill('#6e6e6e', 0.2); speckles('#d81f4a', '#ff9ab4', 4, true); break;
            case 'diamond_ore':  noiseFill('#6e6e6e', 0.2); speckles('#4de3e8', '#e6ffff', 4, true); break;
            case 'lorenite_ore': noiseFill('#3d2f52', 0.3); speckles('#9b4dff', '#f0dcff', 6, true); break;
            // 2.4 : coffre reconnaissable (bois rouge foncé, bandes de fer, serrure dorée)
            case 'chest_side': case 'chest_top': {
                const wood = this._hex('#6e3b1c'), iron = this._hex('#4a4a52'), lockC = this._hex('#ffcf3a');
                const top = name === 'chest_top';
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    let c = shade(wood, (Math.floor(y / 4) % 2 ? 0.88 : 1) * (0.88 + r() * 0.2));
                    if (x <= 1 || x >= T - 2) c = shade(iron, 0.9 + r() * 0.2);                  // ferrures
                    if (!top && (y === 5 || y === 6)) c = shade(iron, 0.85 + r() * 0.15);         // bord du couvercle
                    if (top && (x === 7 || x === 8)) c = shade(iron, 0.9);
                    px(x, y, c);
                }
                if (!top) { for (let y = 4; y <= 9; y++) for (let x = 6; x <= 9; x++) px(x, y, (x === 6 || y === 9) ? shade(lockC, 0.7) : lockC); px(7, 7, this._hex('#3a2a10')); px(8, 7, this._hex('#3a2a10')); px(6, 4, this._hex('#fff6c8')); }
                break;
            }
            case 'trader_side': {
                const b = this._hex('#8a5a2b'), gold = this._hex('#f2c12e');
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    let c = shade(b, 0.85 + r() * 0.2);
                    if (y === 0 || y === T - 1 || x === 0 || x === T - 1) c = gold;
                    if (y === 6 || y === 7) c = shade(gold, 0.85);
                    if (x >= 7 && x <= 8 && y >= 5 && y <= 9) c = this._hex('#5a3a12');
                    px(x, y, c);
                }
                break;
            }
            case 'trader_top': {
                const b = this._hex('#8a5a2b'), gold = this._hex('#f2c12e');
                for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
                    let c = shade(b, 0.85 + r() * 0.2);
                    if (y === 0 || y === T - 1 || x === 0 || x === T - 1) c = gold;
                    const dist = Math.hypot(x - 7.5, y - 7.5);
                    if (dist < 4) c = dist < 3 ? gold : shade(gold, 0.7);
                    if (dist < 3 && x === 7) c = shade(gold, 0.65);
                    px(x, y, c);
                }
                break;
            }
            default: noiseFill('#ff00ff', 0); break;
        }
    },

    // ---------------- Icônes d'interface (data URL, mises en cache) ----------------
    icon(key) {
        // 3.20 — Récompense du rang Maître Mineur : la pioche s'affiche dorée.
        // Purement visuel : la pioche reste la même, seul son icône change.
        if (key.endsWith('_pickaxe') && LM.ranks && LM.ranks.hasGoldPick && LM.ranks.hasGoldPick()) {
            const dore = key + '#or';
            if (this._icons[dore]) return this._icons[dore];
            const cvg = document.createElement('canvas');
            cvg.width = cvg.height = 32;
            const cg = cvg.getContext('2d');
            cg.imageSmoothingEnabled = false;
            this._drawPickaxe(cg, '#f5c542', 32);
            return (this._icons[dore] = cvg.toDataURL());
        }
        if (this._icons[key]) return this._icons[key];
        const S = 32;
        const cv = document.createElement('canvas');
        cv.width = cv.height = S;
        const ctx = cv.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        const blockId = LM.BLOCK_ID[key];
        if (blockId) this._drawBlockIcon(ctx, LM.BLOCKS[blockId], S);
        else if (LM.ORES[key]) this._drawGem(ctx, LM.ORES[key], S);
        else if (key.endsWith('_pickaxe')) this._drawPickaxe(ctx, (LM.PICKAXES.find(p => p.key === key) || (LM.RELIC_PICK && LM.RELIC_PICK.key === key ? LM.RELIC_PICK : {})).color || '#888', S);
        else if (key.endsWith('_sword')) this._drawSword(ctx, (LM.WEAPONS[key] || {}).color || '#888', S);
        else if (key === 'bow') this._drawBow(ctx, S);
        else if (key === 'arrow') this._drawArrow(ctx, S);
        // 3.5 — masse de guerre, arbalète, bombe, dynamite
        else if (key === 'war_hammer') this._px(ctx, ['................', '................', '...ggggg.gg.....', '..gkkkkkggg.....', '..gkkkkkkgg.....', '..gkkkkkggg.....', '...ggggg.ww.....', '............w...', '.............w..', '..............w.', '..............w.', '...............w', '................', '................', '................', '................'], { g: '#6f6f78', k: '#9aa0ab', w: '#8a5a2b' }, S);
        else if (key === 'crossbow') this._px(ctx, ['................', '......w.........', '.....w..........', '..wwwwwwwwww....', '..w....k...w....', '.......k........', '....ggkkkgg.....', '......kkk.......', '......www.......', '.....w...w......', '....w.....w.....', '................', '................', '................', '................', '................'], { w: '#6b4a2b', k: '#d8d8d0', g: '#3a3a3a' }, S);
        else if (key === 'bomb') this._px(ctx, ['................', '..........ff....', '.........f..f...', '........f...f...', '........f.......', '.......kk.......', '.....kkkkkk.....', '....kkkkkkkk....', '....kkkllkkk....', '...kkkkkkkkkk...', '...kkkkkkkkkk...', '....kkkkkkkk....', '.....kkkkkk.....', '.......kk.......', '................', '................'], { k: '#2f2f33', l: '#8f949c', f: '#e8b020' }, S);
        else if (key === 'dynamite') this._px(ctx, ['................', '.........ff.....', '........f..f....', '........f.......', '....rrrrrrr.....', '....rrrrrrr.....', '....ryyyyyr.....', '....rrrrrrr.....', '....ryyyyyr.....', '....rrrrrrr.....', '....rrrrrrr.....', '....ryyyyyr.....', '....rrrrrrr.....', '....rrrrrrr.....', '................', '................'], { r: '#c0392b', y: '#f0d070', f: '#e8b020' }, S);
        else if (key === 'coin') this._drawCoin(ctx, S);
        else if (key === 'backpack') this._drawBackpack(ctx, S);
        else if (key === 'heart') this._drawHeart(ctx, S);
        else if (key === 'bread') this._px(ctx, ['................', '................', '................', '.....bbbbbb.....', '...bbllllllbb...', '..bllcllcllclb..', '..bllllllllllb..', '..blcllcllcllb..', '..bllllllllllb..', '..bbllllllllbb..', '...bbbbbbbbbb...', '................', '................', '................', '................', '................'], { b: '#7a4a1a', l: '#d9a050', c: '#f0d08a' }, S);
        else if (key === 'berries') this._px(ctx, ['................', '.......gg.......', '......g..g......', '.....g....gg....', '....rr...rr.....', '...rrrr.rrrr....', '...rhrr.rhrr....', '...rrrr.rrrr....', '....rrrrrr......', '.....rrrr.......', '.....rhrr.......', '.....rrrr.......', '......rr........', '................', '................', '................'], { g: '#3c7a2c', r: '#9b1d4a', h: '#ff8ab0' }, S);
        else if (key === 'stew') this._px(ctx, ['................', '................', '.....w..w.......', '......w..w......', '.....w..w.......', '................', '..bbbbbbbbbbbb..', '..bssmsssmsssb..', '..bsmsssssmssb..', '...bsssssssb....', '...bbbbbbbbbb...', '....bbbbbbbb....', '.....bbbbbb.....', '................', '................', '................'], { b: '#8a5a2b', s: '#c9772f', m: '#7a3b12', w: '#e8e8e8' }, S);
        else if (key === 'food') this._px(ctx, ['................', '................', '.........mmm....', '........mmmmm...', '.......mmmhmmm..', '......mmmhmmmm..', '......mmmmmmmm..', '......mmmmmmm...', '.....wmmmmmm....', '....ww.mmmm.....', '...ww...........', '..www...........', '.ww.w...........', '..w.............', '................', '................'], { m: '#b5651d', h: '#e8a060', w: '#f4efe2' }, S);
        else if (key === 'apple') { ctx.fillStyle = '#d62828'; ctx.beginPath(); ctx.arc(16, 18, 8, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#3c7a2c'; ctx.fillRect(15, 6, 2, 5); }
        else if (LM.MAT_COLORS && LM.MAT_COLORS[key]) { ctx.fillStyle = LM.MAT_COLORS[key]; ctx.fillRect(7, 7, 18, 18); ctx.strokeStyle = '#222'; ctx.strokeRect(7.5, 7.5, 17, 17); }
        else if (key === 'hand') this._drawFist(ctx, S);
        const url = cv.toDataURL();
        this._icons[key] = url;
        return url;
    },

    _drawBlockIcon(ctx, def, S) {
        // Petit cube isométrique : dessus + deux côtés plus sombres
        const T = this.TILE;
        const tileName = (face) => def.tex.all || def.tex[face] || def.tex.side;
        const src = (name) => { const t = this.tiles[name]; return [t.col * T, t.row * T]; };
        const draw = (name, a, b, c, d, e, f, k) => {
            const [sx, sy] = src(name);
            ctx.save();
            ctx.setTransform(a, b, c, d, e, f);
            ctx.drawImage(this.canvas, sx, sy, T, T, 0, 0, T, T);
            if (k < 1) { ctx.fillStyle = `rgba(0,0,0,${1 - k})`; ctx.fillRect(0, 0, T, T); }
            ctx.restore();
        };
        const s = S / 32;
        draw(tileName('top'), 0.84 * s, 0.42 * s, -0.84 * s, 0.42 * s, 16 * s, 2 * s, 1);      // dessus
        draw(tileName('side'), 0.84 * s, 0.42 * s, 0, 0.9 * s, 2.6 * s, 8.7 * s, 0.78);         // gauche
        draw(tileName('side'), 0.84 * s, -0.42 * s, 0, 0.9 * s, 16 * s, 15.4 * s, 0.6);         // droite
    },

    _px(ctx, map, palette, S) {
        const n = map.length, k = S / n;
        for (let y = 0; y < n; y++) for (let x = 0; x < map[y].length; x++) {
            const c = map[y][x];
            if (c === '.' || !palette[c]) continue;
            ctx.fillStyle = palette[c];
            ctx.fillRect(x * k, y * k, k, k);
        }
    },

    _drawGem(ctx, ore, S) {
        this._px(ctx, [
            '................',
            '................',
            '.....hhhhhh.....',
            '....hlllllch....',
            '...hllcccccch...',
            '..hlccccccccch..',
            '..hcccccccccdh..',
            '...hcccccccdh...',
            '....hcccccdh....',
            '.....hcccdh.....',
            '......hcdh......',
            '.......hh.......',
            '................',
            '................',
            '................',
            '................',
        ], { h: '#1a1a1a', l: ore.shine, c: ore.color, d: 'rgba(0,0,0,0.35)' }, S);
    },

    _drawPickaxe(ctx, color, S) {
        this._px(ctx, [
            '................',
            '...mmmmmmm......',
            '..mMMMMMMMm.....',
            '.mM.....hMMm....',
            '.m.....h..Mm....',
            '......h....Mm...',
            '.....h......m...',
            '....h...........',
            '...h............',
            '..h.............',
            '.h..............',
            'h...............',
            '................',
            '................',
            '................',
            '................',
        ].map(r => r), { m: '#202020', M: color, h: '#8a5a2b' }, S);
    },

    _drawSword(ctx, color, S) {
        this._px(ctx, [
            '...............m',
            '..............mM',
            '.............mMm',
            '............mMm.',
            '...........mMm..',
            '..........mMm...',
            '.........mMm....',
            '...g....mMm.....',
            '....g..mMm......',
            '.....gmMm.......',
            '......gm........',
            '.....h.gg.......',
            '....h....g......',
            '...h............',
            '..p.............',
            '................',
        ], { m: '#202020', M: color, g: '#6b4423', h: '#8a5a2b', p: '#f2c12e' }, S);
    },

    _drawBow(ctx, S) {
        this._px(ctx, [
            '.........wwww...',
            '.......ww...s...',
            '......w....s....',
            '.....w....s.....',
            '....w....s......',
            '...w....s.......',
            '...w...s........',
            '..w...s.........',
            '..w..s..........',
            '..w.s...........',
            '..ws............',
            '..s.............',
            '..w.............',
            '...w............',
            '....ww..........',
            '................',
        ], { w: '#8a5a2b', s: '#eeeeee' }, S);
    },

    _drawArrow(ctx, S) {
        this._px(ctx, [
            '..........hhh...',
            '...........hh...',
            '..........h.h...',
            '.........s......',
            '........s.......',
            '.......s........',
            '......s.........',
            '.....s..........',
            '....s...........',
            '..fs............',
            '.ff.............',
            'ff..............',
            '................',
            '................',
            '................',
            '................',
        ], { h: '#bbbbbb', s: '#8a5a2b', f: '#ffffff' }, S);
    },

    _drawCoin(ctx, S) {
        this._px(ctx, [
            '................',
            '.....dddddd.....',
            '...ddyyyyyydd...',
            '..dyyllyyyyyyd..',
            '..dylyyyddyyyd..',
            '.dyyyyydyydyyyd.',
            '.dyyyydyyyyyyyd.',
            '.dyyyydyyyyyyyd.',
            '.dyyyydyyyyyyyd.',
            '.dyyyyydyydyyyd.',
            '..dyyyyyddyyyd..',
            '..dyyyyyyyyyyd..',
            '...ddyyyyyydd...',
            '.....dddddd.....',
            '................',
            '................',
        ], { d: '#8a6400', y: '#f2c12e', l: '#fff3a8' }, S);
    },

    _drawBackpack(ctx, S) {
        this._px(ctx, [
            '................',
            '......hhhh......',
            '.....h....h.....',
            '...bbbbbbbbbb...',
            '..bBBBBBBBBBBb..',
            '..bBBBBBBBBBBb..',
            '..bBBggggggBBb..',
            '..bBBgBBBBgBBb..',
            '..bBBggggggBBb..',
            '..bBBBBBBBBBBb..',
            '..bBBBBBBBBBBb..',
            '..bBBBBBBBBBBb..',
            '..bbbbbbbbbbbb..',
            '................',
            '................',
            '................',
        ], { h: '#5a3a12', b: '#3d2a12', B: '#9a6a32', g: '#f2c12e' }, S);
    },

    _drawHeart(ctx, S) {
        this._px(ctx, [
            '................',
            '................',
            '...dd.....dd....',
            '..dRRd...dRRd...',
            '.dRlRRd.dRRRRd..',
            '.dRRRRRdRRRRRd..',
            '.dRRRRRRRRRRRd..',
            '..dRRRRRRRRRd...',
            '...dRRRRRRRd....',
            '....dRRRRRd.....',
            '.....dRRRd......',
            '......dRd.......',
            '.......d........',
            '................',
            '................',
            '................',
        ], { d: '#5a0a0a', R: '#e53935', l: '#ff9a9a' }, S);
    },

    _drawFist(ctx, S) {
        this._px(ctx, [
            '................',
            '................',
            '....dddddd......',
            '...dsssssssd....',
            '..dsdsdsdsssd...',
            '..dsdsdsdsssd...',
            '..dssssssssssd..',
            '..dssssssssssd..',
            '...dssssssssd...',
            '....dsssssssd...',
            '....dsssssssd...',
            '.....dddddddd...',
            '................',
            '................',
            '................',
            '................',
        ], { d: '#6b4a2b', s: '#e0b48a' }, S);
    },
};
