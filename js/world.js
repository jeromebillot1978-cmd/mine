// ============================================================
// LorenMine — monde voxel : génération, zones (chunks), maillage, ciblage
// Convention : le bloc (x, y, z) occupe le cube [x, x+1] × [y, y+1] × [z, z+1].
// (L'ancienne version dessinait les blocs centrés : c'était la cause
//  du mauvais ciblage et des collisions décalées.)
// ============================================================
'use strict';

(function () {
    const C = LM.CFG;
    const CS = C.CHUNK;
    const YMIN = C.Y_MIN;
    const YH = C.Y_MAX - C.Y_MIN + 1;          // hauteur stockée
    const LAYER = CS * CS;
    const idx = (lx, y, lz) => (y - YMIN) * LAYER + lz * CS + lx;
    const ID = LM.BLOCK_ID;
    const B = LM.BLOCKS;

    // ---------------- Bruit (identique à la version d'origine pour garder le même relief) ----------------
    function hash2(x, z, seed) {
        let h = (x | 0) * 374761393 + (z | 0) * 668265263 + seed * 1274126177;
        h = (h ^ (h >> 13)) * 1274126177;
        return ((h ^ (h >> 16)) >>> 0) / 4294967295;
    }
    function hash3(x, y, z, seed) {
        let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683) ^ Math.imul(seed | 0, 1274126177);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        h ^= h >>> 16;
        return (h >>> 0) / 4294967295;
    }
    function valueNoise(x, z, seed) {
        const xi = Math.floor(x), zi = Math.floor(z);
        const xf = x - xi, zf = z - zi;
        const tl = hash2(xi, zi, seed), tr = hash2(xi + 1, zi, seed);
        const bl = hash2(xi, zi + 1, seed), br = hash2(xi + 1, zi + 1, seed);
        const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
        return (tl * (1 - u) + tr * u) * (1 - v) + (bl * (1 - u) + br * u) * v;
    }
    function fbm(x, z, seed, octaves = 4) {
        let value = 0, amp = 1, freq = 1, total = 0;
        for (let i = 0; i < octaves; i++) {
            value += valueNoise(x * freq, z * freq, seed + i * 31) * amp;
            total += amp; amp *= 0.5; freq *= 2;
        }
        return value / total;
    }
    function getBiome(x, z) {
        const b = fbm(x * 0.008, z * 0.008, C.SEED + 5000, 3);
        // Seuils ajustés à la répartition réelle du bruit (0,08 à 0,46 sur tout le monde)
        if (b < 0.20) return fbm(x * 0.01, z * 0.01, C.SEED + 6000, 2) > 0.33 ? 'desert' : 'plains';
        if (b < 0.29) return 'forest';
        if (b < 0.36) return 'hills';
        return 'mountains';
    }
    // 2.2 — Biomes lointains (Volcan, Cristal) : seulement à plus de 130 blocs du camp.
    // Ils ne changent PAS le relief (terrainHeight) : uniquement les blocs de surface et le décor,
    // pour que les constructions déjà sauvegardées restent posées au bon endroit.
    const ZONE_MIN = 130;
    function getZone(x, z) {
        if (x * x + z * z < ZONE_MIN * ZONE_MIN) return null;
        const v = fbm(x * 0.006, z * 0.006, C.SEED + 8000, 2);
        if (v < 0.15) return 'volcano';
        if (v > 0.30) return 'crystal';
        return null;
    }
    function terrainHeight(x, z) {
        const biome = getBiome(x, z);
        const base = fbm(x * 0.02, z * 0.02, C.SEED, 4);
        const detail = fbm(x * 0.08, z * 0.08, C.SEED + 200, 3);
        const hillsF = fbm(x * 0.01, z * 0.01, C.SEED + 900, 2);
        let h;
        switch (biome) {
            case 'plains': h = 4 + base * 4 + detail * 1.5; break;
            case 'desert': h = 4 + base * 4 + detail * 1.5; break;     // même relief que les plaines : seule la surface change
            case 'forest': h = 5 + base * 6 + detail * 2; break;
            case 'hills': h = 6 + base * 12 + hillsF * 8 + detail * 2; break;
            case 'mountains': h = 10 + base * 22 + hillsF * 15 + detail * 3; break;
            default: h = 5 + base * 6;
        }
        return Math.max(1, Math.floor(h));
    }
    function isWater(x, z, h) {
        const r = fbm(x * 0.015, z * 0.015, C.SEED + 777, 3);
        return h <= 3 || (r < 0.32 && h < 6);
    }

    // ---------------- Faces (coins dans [0,1], sens anti-horaire vu de l'extérieur) ----------------
    const FACES = [
        { n: [0, 1, 0],  axis: 1, tile: 'top',    shade: 1.0,  c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
        { n: [0, -1, 0], axis: 1, tile: 'bottom', shade: 0.5,  c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
        { n: [1, 0, 0],  axis: 0, tile: 'side',   shade: 0.8,  c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
        { n: [-1, 0, 0], axis: 0, tile: 'side',   shade: 0.8,  c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
        { n: [0, 0, 1],  axis: 2, tile: 'side',   shade: 0.68, c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
        { n: [0, 0, -1], axis: 2, tile: 'side',   shade: 0.68, c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
    ];
    const FACE_UV = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const AO_LEVELS = [0.42, 0.62, 0.8, 1.0];

    function tileFor(def, which) { return def.tex.all || def.tex[which] || def.tex.side; }

    class MeshBuilder {
        constructor() { this.pos = []; this.nor = []; this.col = []; this.uv = []; this.ind = []; this.n = 0; }
        face(x, y, z, f, uvRect, ao, light) {
            const base = this.n;
            for (let i = 0; i < 4; i++) {
                const c = f.c[i];
                this.pos.push(x + c[0], y + c[1], z + c[2]);
                this.nor.push(f.n[0], f.n[1], f.n[2]);
                const k = f.shade * (ao ? AO_LEVELS[ao[i]] : 1) * light;
                this.col.push(k, k, k);
                this.uv.push(FACE_UV[i][0] ? uvRect[2] : uvRect[0], FACE_UV[i][1] ? uvRect[3] : uvRect[1]);
            }
            // Diagonale choisie selon l'occlusion (évite les dégradés de travers)
            if (ao && ao[0] + ao[2] < ao[1] + ao[3]) this.ind.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
            else this.ind.push(base, base + 1, base + 2, base, base + 2, base + 3);
            this.n += 4;
        }
        // Torche : deux plans en croix (une seule torche vue de partout)
        cross(x, y, z, uvRect) {
            const quads = [
                [[0.15, 0, 0.15], [0.85, 0, 0.85], [0.85, 1, 0.85], [0.15, 1, 0.15]],
                [[0.15, 0, 0.85], [0.85, 0, 0.15], [0.85, 1, 0.15], [0.15, 1, 0.85]],
            ];
            for (const q of quads) {
                const base = this.n;
                for (let i = 0; i < 4; i++) {
                    this.pos.push(x + q[i][0], y + q[i][1], z + q[i][2]);
                    this.nor.push(0, 1, 0);
                    this.col.push(1, 1, 1);
                    this.uv.push(FACE_UV[i][0] ? uvRect[2] : uvRect[0], FACE_UV[i][1] ? uvRect[3] : uvRect[1]);
                }
                this.ind.push(base, base + 1, base + 2, base, base + 2, base + 3);
                this.n += 4;
            }
        }
        // 3.3 : boîte quelconque dans le bloc (porte, escalier, lit), texture recadrée
        box(x, y, z, b, def) {
            for (const f of FACES) {
                const rect = LM.tex.uv(tileFor(def, f.tile));
                const c0 = f.c[0];
                let au = 0, av = 0;
                for (let k = 0; k < 3; k++) { if (f.c[1][k] !== c0[k]) au = k; if (f.c[3][k] !== c0[k]) av = k; }
                const base = this.n;
                for (let i = 0; i < 4; i++) {
                    const c = f.c[i];
                    const p = [0, 1, 2].map(k => c[k] ? b[k + 3] : b[k]);
                    this.pos.push(x + p[0], y + p[1], z + p[2]);
                    this.nor.push(f.n[0], f.n[1], f.n[2]);
                    this.col.push(f.shade, f.shade, f.shade);
                    const u = c0[au] ? 1 - p[au] : p[au], v = c0[av] ? 1 - p[av] : p[av];
                    this.uv.push(rect[0] + u * (rect[2] - rect[0]), rect[1] + v * (rect[3] - rect[1]));
                }
                this.ind.push(base, base + 1, base + 2, base, base + 2, base + 3);
                this.n += 4;
            }
        }
        geometry() {
            if (this.n === 0) return null;
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
            g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
            g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
            g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
            g.setIndex(this.ind);
            g.computeBoundingSphere();
            return g;
        }
    }

    LM.world = {
        scene: null,
        mode: 'survival',
        chunks: new Map(),
        mods: new Map(),             // clé de zone → Map(clé de bloc → id)
        materials: null,
        renderDistance: 96,
        base: null,                  // { x, y, z } position du comptoir (mode Survival)
        _heightCache: new Map(),
        _queue: [],
        _queueCenter: null,
        _dirty: new Set(),

        hash2, hash3, fbm, getBiome, getZone, terrainHeight, isWater,
        POI_CELL: 80,
        _poiCache: new Map(),
        _poiSkip: new Set(),        // zones déjà modifiées dans une ancienne sauvegarde : pas de structure ajoutée dessus

        chunkKey(cx, cz) { return cx + ',' + cz; },
        blockKey(x, y, z) { return x + ',' + y + ',' + z; },

        // Mode Survival : le sol est 20 blocs plus haut pour laisser de la profondeur à miner
        // (le mode Creative garde exactement le relief de l'ancien monde).
        heightOffset: 0,
        surfaceHeight(x, z) { return this._height(x, z); },

        init(scene, mode, savedMods) {
            this.scene = scene;
            this.mode = mode;
            this.base = null;
            const offset = mode === 'survival' ? 20 : 0;
            if (offset !== this.heightOffset) this._heightCache.clear();
            this.heightOffset = offset;
            this.importMods(savedMods || {});
            if (!this.materials) {
                const map = LM.tex.texture;
                this.materials = {
                    opaque: new THREE.MeshLambertMaterial({ map, vertexColors: true }),
                    cutout: new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide }),
                    glass: new THREE.MeshLambertMaterial({ map, vertexColors: true, transparent: true, depthWrite: false }),
                    torch: new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide }),
                };
            }
            if (mode === 'survival') this._computeBase();
        },

        // Efface toutes les zones chargées (changement de mode, réinitialisation)
        clear() {
            for (const ch of Array.from(this.chunks.values())) this._unload(ch);
            this.chunks.clear();
            this._queue = [];
            this._queueCenter = null;
            this._dirty.clear();
        },

        // ---------------- Modifications du joueur (sauvegarde compatible v8) ----------------
        importMods(flat) {
            this.mods = new Map();
            this._poiSkip = new Set();
            this._poiCache.clear();
            for (const k in flat) {
                const v = flat[k];
                const parts = k.split(',');
                if (parts.length !== 3) continue;
                const x = +parts[0], y = +parts[1], z = +parts[2];
                if (!Number.isFinite(x + y + z)) continue;
                const id = v === null ? 0 : ID[v];
                if (id === undefined) continue;
                this._putMod(x, y, z, id);
            }
            // Compatibilité : une sauvegarde d'avant 2.2 n'a pas le marqueur « _poi ».
            // Les zones qu'elle a modifiées ne recevront jamais de structure (on ne pose rien dans une construction du joueur).
            if (flat._poi === undefined) { for (const ck of this.mods.keys()) this._poiSkip.add(ck); }
            else if (typeof flat._poiSkip === 'string' && flat._poiSkip) for (const ck of flat._poiSkip.split(';')) this._poiSkip.add(ck);
        },
        exportMods() {
            const out = {};
            for (const m of this.mods.values()) for (const [k, id] of m) out[k] = id === 0 ? null : B[id].key;
            // Clés sans virgules : ignorées par les anciennes versions (k.split(',').length !== 3)
            out._poi = 1;
            out._poiSkip = Array.from(this._poiSkip).join(';');
            return out;
        },
        modCount() { let n = 0; for (const m of this.mods.values()) n += m.size; return n; },
        _putMod(x, y, z, id) {
            const ck = this.chunkKey(Math.floor(x / CS), Math.floor(z / CS));
            let m = this.mods.get(ck);
            if (!m) { m = new Map(); this.mods.set(ck, m); }
            m.set(this.blockKey(x, y, z), id);
        },

        // ---------------- Base du marchand (mode Survival) ----------------
        _computeBase() {
            const h = this._height(0, 0);
            this.base = { x: 0, y: h + 1, z: -1, floor: h };
        },

        // ---------------- Génération d'une zone ----------------
        _height(x, z) {
            if (this.mode === 'creative') return LM.FLAT_H;     // 3.0 : Monde plat
            const k = x + ',' + z;
            let h = this._heightCache.get(k);
            if (h === undefined) {
                if (this._heightCache.size > 60000) this._heightCache.clear();
                h = terrainHeight(x, z);
                this._heightCache.set(k, h);
            }
            return h + this.heightOffset;
        },

        _generate(cx, cz) {
            const data = new Uint8Array(LAYER * YH);
            const bx = cx * CS, bz = cz * CS;
            let yHi = 0;
            const set = (lx, y, lz, id, onlyIfAir) => {
                if (lx < 0 || lz < 0 || lx >= CS || lz >= CS || y < YMIN || y > C.Y_MAX) return;
                const i = idx(lx, y, lz);
                if (onlyIfAir && data[i]) return;
                data[i] = id;
                if (id && y > yHi) yHi = y;
            };
            // 3.0 — Monde plat : socle, 3 couches de terre, herbe. Ni arbres, ni grottes, ni structures.
            const flat = this.mode === 'creative';
            if (flat) {
                for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
                    set(lx, 0, lz, ID.bedrock);
                    for (let y = 1; y < LM.FLAT_H; y++) set(lx, y, lz, ID.dirt);
                    set(lx, LM.FLAT_H, lz, ID.grass);
                }
            } else {
            const tox = this.toxicCenters(bx, bz);      // poches de gaz qui touchent cette zone
            for (let lz = 0; lz < CS; lz++) {
                for (let lx = 0; lx < CS; lx++) {
                    const x = bx + lx, z = bz + lz;
                    const h = this._height(x, z);
                    const raw = h - this.heightOffset;          // relief d'origine (biomes, eau, neige)
                    const water = isWater(x, z, raw);
                    const zone = getZone(x, z);
                    // Volcan : coulées de lave en surface ; Cristal : sol de pierre
                    const lavaPool = zone === 'volcano' && !water && raw < 26 && fbm(x * 0.09, z * 0.09, C.SEED + 8100, 2) < 0.17;
                    set(lx, YMIN, lz, ID.bedrock);          // socle indestructible à Y_MIN
                    for (let y = YMIN + 1; y <= h; y++) {   // le sous-sol descend jusqu'aux couches profondes
                        let id;
                        if (y === h && zone === 'volcano') id = lavaPool ? ID.lava : ID.basalt;
                        else if (y >= h - 2 && zone === 'volcano') id = ID.basalt;
                        else if (y === h && zone === 'crystal' && !water && raw <= 34) id = ID.stone;
                        else if (y === h) {
                            if (water) id = ID.sand;
                            else if (raw > 34) id = ID.snow;
                            else if (raw > 25) id = ID.stone;
                            else if (raw < 5 || getBiome(x, z) === 'desert') id = ID.sand;
                            else id = ID.grass;
                        } else if (y >= h - 2) id = ID.dirt;
                        else if (y <= -56 && hash3(x >> 2, y >> 2, z >> 2, C.SEED + 900) < 0.22) id = ID.lava;   // Lava Depths
                        // 2.3 : sol fragile juste au-dessus des poches de lave (12 %)
                        else if (y <= -55 && data[idx(lx, y - 1, lz)] === ID.lava && hash3(x, y, z, C.SEED + 9300) < 0.12) id = ID.fragile_stone;
                        else if (y <= -80) id = this._oreAt(x, y, z) || ID.obsidian;                              // Abysse (couche 5)
                        else id = this._oreAt(x, y, z) || ID.stone;
                        // 2.3 : roche toxique autour des poches de gaz (entre Y -70 et Y -10)
                        if (id === ID.stone && tox.length && y < -10 && y > -70 && hash3(x, y, z, C.SEED + 9310) < 0.45) {
                            for (let t = 0; t < tox.length; t += 3) {
                                const ex = x - tox[t], ey = y - tox[t + 1], ez = z - tox[t + 2];
                                if (ex * ex + ey * ey + ez * ez < 13) { id = ID.toxic_rock; break; }
                            }
                        }
                        set(lx, y, lz, id);
                    }
                }
            }
            // 3.11 — RELIEF : une zone sur trois reçoit un accident de terrain (éperon rocheux,
            // trou effondré ou butte). Le bruit de base n'est pas touché — les mondes déjà joués
            // gardent leur sol — et rien n'est posé près du camp ni sur une zone déjà modifiée.
            if (!this._poiSkip.has(this.chunkKey(cx, cz)) && Math.hypot(bx + CS / 2, bz + CS / 2) > 46) {
                const f = hash2(cx, cz, C.SEED + 4410);
                if (f < 0.17) {
                    const fx = bx + 2 + Math.floor(hash2(cx, cz, C.SEED + 4411) * (CS - 4));
                    const fz = bz + 2 + Math.floor(hash2(cz, cx, C.SEED + 4412) * (CS - 4));
                    const fh = this._height(fx, fz), raw = fh - this.heightOffset;
                    if (!isWater(fx, fz, raw) && raw > 5 && raw < 30) {
                        const kind = f < 0.06 ? 0 : f < 0.12 ? 1 : 2;
                        const R = 3 + Math.floor(hash2(cx + 3, cz - 2, C.SEED + 4413) * 3);
                        for (let dx = -R - 1; dx <= R + 1; dx++) for (let dz = -R - 1; dz <= R + 1; dz++) {
                            const x = fx + dx, z = fz + dz;
                            if (x < bx || x >= bx + CS || z < bz || z >= bz + CS) continue;
                            const d = Math.hypot(dx, dz);
                            if (d > R + 1) continue;
                            const h = this._height(x, z);
                            const t = Math.max(0, 1 - d / R);
                            if (kind === 0) {                                   // éperon rocheux : un point haut
                                const top = Math.round(t * t * (5 + R));
                                for (let y = 1; y <= top; y++) set(x - bx, h + y, z - bz, y > top - 2 ? ID.rock : ID.stone, true);
                            } else if (kind === 1) {                            // effondrement : un trou à explorer
                                const dep = Math.round(t * (2 + R * 0.6));
                                for (let y = 0; y < dep; y++) set(x - bx, h - y, z - bz, 0);
                                if (dep) set(x - bx, h - dep, z - bz, ID.rock);
                            } else {                                            // butte douce
                                const top = Math.round(t * 3.2);
                                for (let y = 1; y <= top; y++) set(x - bx, h + y, z - bz, y === top ? ID.grass : ID.dirt, true);
                            }
                        }
                    }
                }
            }
            // Arbres : on parcourt aussi les bords voisins pour ne plus couper les arbres
            for (let tz = bz - 2; tz < bz + CS + 2; tz++) {
                for (let tx = bx - 2; tx < bx + CS + 2; tx++) {
                    if (getBiome(tx, tz) !== 'forest' || getZone(tx, tz)) continue;
                    if (hash2(tx, tz, C.SEED + 9999) >= 0.02) continue;
                    const h = this._height(tx, tz);
                    const raw = h - this.heightOffset;
                    if (isWater(tx, tz, raw) || raw <= 4 || raw >= 30) continue;
                    // 2.2 : place dégagée pour le camp de base (rayon 16 autour du comptoir)
                    if (this.mode === 'survival' && tx * tx + tz * tz <= 16 * 16) continue;
                    // 3.12 — Huit sortes d'arbres : la forêt ne doit plus avoir l'air tamponnée.
                    // Le tronc reste à sa place d'origine ; seules la hauteur, la largeur, la densité
                    // du feuillage et l'inclinaison changent.
                    const lx0 = tx - bx, lz0 = tz - bz;
                    const kind = Math.floor(hash2(tx, tz, C.SEED + 2401) * 8);
                    const lean = hash2(tx, tz, C.SEED + 2402);
                    const ox = lean < 0.2 ? -1 : lean > 0.8 ? 1 : 0;              // couronne décalée : rien n'est droit
                    const oz = hash2(tz, tx, C.SEED + 2403) < 0.18 ? 1 : 0;
                    if (kind === 6) {                                             // souche abandonnée
                        set(lx0, h + 1, lz0, ID.oak_wood);
                        if (hash2(tx, tz, C.SEED + 2404) < 0.4) set(lx0, h + 2, lz0, ID.oak_wood);
                        continue;
                    }
                    if (kind === 7) {                                             // tronc cassé, la cime au sol
                        const n = 2 + Math.floor(hash2(tx, tz, C.SEED + 2405) * 2);
                        for (let i = 1; i <= n; i++) set(lx0, h + i, lz0, ID.oak_wood);
                        for (let k = 1; k <= 3; k++) set(lx0 + k, this._height(tx + k, tz) + 1, lz0, ID.oak_wood, true);
                        continue;
                    }
                    const dead = kind === 4 || kind === 5;                        // arbre mort ou brûlé
                    const trunk = kind === 0 ? 3 + Math.floor(hash2(tx, tz, 77) * 2)
                        : kind === 2 ? 7 + Math.floor(hash2(tx, tz, 77) * 4)
                        : dead ? 4 + Math.floor(hash2(tx, tz, 77) * 4)
                        : 4 + Math.floor(hash2(tx, tz, 77) * 3);
                    for (let i = 1; i <= trunk; i++) set(lx0, h + i, lz0, ID.oak_wood);
                    const top = h + trunk;
                    if (dead) {                                                   // branches nues, pas de feuillage
                        for (const [dx, dz, dy] of [[1, 0, 0], [-1, 0, -1], [0, 1, -2], [0, -1, 1]]) {
                            if (hash3(tx + dx, top + dy, tz + dz, C.SEED + 2406) > 0.55) continue;
                            set(lx0 + dx, top + dy, lz0 + dz, ID.oak_wood, true);
                        }
                        if (kind === 5) set(lx0, h, lz0, ID.basalt);              // pied brûlé, sol noirci
                        continue;
                    }
                    const wide = kind === 2 || kind === 3 ? 3 : kind === 0 ? 1 : 2;
                    const full = kind === 3;                                      // feuillage dense : aucun trou
                    const hi = kind === 2 ? 3 : 2;
                    for (let dy = -1; dy <= hi; dy++) {
                        const r = dy <= 0 ? wide : Math.max(1, wide - 1 - (dy > 1 ? 1 : 0));
                        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
                            if (!full && Math.abs(dx) === r && Math.abs(dz) === r && r > 1) continue;
                            if (dy === hi && Math.abs(dx) + Math.abs(dz) > 1) continue;
                            if (!full && hash3(tx + dx, top + dy, tz + dz, C.SEED + 2407) < 0.1) continue;   // trouées
                            const apple = hash3(tx + dx, top + dy, tz + dz, C.SEED + 1234) < 0.12;
                            set(lx0 + dx + ox, top + dy, lz0 + dz + oz, apple ? ID.apple_leaves : ID.leaves, true);
                        }
                    }
                }
            }
            // Cactus dans le désert : colonnes de 2 à 4 blocs sur le sable
            for (let tz = bz - 2; tz < bz + CS + 2; tz++) {
                for (let tx = bx - 2; tx < bx + CS + 2; tx++) {
                    if (getBiome(tx, tz) !== 'desert' || getZone(tx, tz)) continue;
                    if (hash2(tx, tz, C.SEED + 4444) >= 0.015) continue;
                    const h = this._height(tx, tz);
                    const raw = h - this.heightOffset;
                    if (isWater(tx, tz, raw) || raw <= 4) continue;
                    if (this.mode === 'survival' && Math.abs(tx) <= 6 && Math.abs(tz) <= 6) continue;
                    const n = 2 + Math.floor(hash2(tx, tz, 79) * 3);
                    for (let i = 1; i <= n; i++) set(tx - bx, h + i, tz - bz, ID.cactus);
                }
            }
            // 2.3 : puits cachés — une dalle fragile recouvre un trou de 5 à 9 blocs creusé dans la roche
            const nPits = Math.floor(hash2(cx, cz, C.SEED + 9320) * 3.2);
            for (let k = 0; k < nPits; k++) {
                const lx = Math.floor(hash2(cx * 7 + k, cz, C.SEED + 9321) * (CS - 2)) + 1;
                const lz = Math.floor(hash2(cx, cz * 7 + k, C.SEED + 9322) * (CS - 2)) + 1;
                const h = this._height(bx + lx, bz + lz);
                const top = Math.min(h - 10, -6) - Math.floor(hash2(cx + k, cz - k, C.SEED + 9323) * 44);
                const depth = 5 + Math.floor(hash2(cx - k, cz + k, C.SEED + 9324) * 5);
                if (top - depth < -90 || data[idx(lx, top, lz)] !== ID.stone) continue;
                for (let y = top - depth; y < top; y++) set(lx, y, lz, 0);
                set(lx, top, lz, ID.fragile_stone);
            }
            // 3.12 — CORRUPTION LORENITE
            // Dans la zone cristal, la roche est gagnée par des veines d'or et les aiguilles poussent
            // en bouquets. Ailleurs, de rares fissures laissent la corruption affleurer : où qu'on aille,
            // on finit par en croiser une. Tout est tiré de la graine, donc les mondes déjà joués
            // retrouvent exactement le même sol.
            for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
                const x = bx + lx, z = bz + lz;
                const inZone = getZone(x, z) === 'crystal';
                // Fissure isolée hors zone : un petit foyer de corruption tous les ~300 blocs
                const fissure = !inZone && fbm(x * 0.013, z * 0.013, C.SEED + 8210, 2) > 0.392;
                if (!inZone && !fissure) continue;
                const h = this._height(x, z);
                const top = data[idx(lx, h, lz)];
                if (!top || top === ID.lava || top === ID.bedrock) continue;
                // Sol contaminé
                const c = hash2(x, z, C.SEED + 8211);
                if (c < (inZone ? 0.3 : 0.45)) set(lx, h, lz, ID.corrupted_stone);
                // Aiguilles : hautes et groupées dans la zone, isolées sur une fissure
                const seed = hash2(x, z, C.SEED + 8200);
                if (seed >= (inZone ? 0.022 : 0.012)) continue;
                if (top !== ID.stone && top !== ID.grass && top !== ID.dirt && top !== ID.corrupted_stone) continue;
                const big = hash2(x, z, C.SEED + 8202) < 0.18;
                const n = (inZone ? 2 : 1) + Math.floor(hash2(x, z, C.SEED + 8201) * (big ? 9 : 4));
                for (let i = 1; i <= n; i++) set(lx, h + i, lz, ID.crystal_block);
                // Racines cristallines : le bouquet essaime autour de lui
                if (big) {
                    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]) {
                        if (hash3(x + dx, 3, z + dz, C.SEED + 8203) > 0.55) continue;
                        const hh = this._height(x + dx, z + dz);
                        const m = 1 + Math.floor(hash3(x + dx, 5, z + dz, C.SEED + 8204) * (n * 0.55));
                        for (let i = 1; i <= m; i++) set(lx + dx, hh + i, lz + dz, ID.crystal_block);
                        set(lx + dx, hh, lz + dz, ID.corrupted_stone);
                    }
                }
            }
            // Lieux rares et repères (ruines, tour, portail, statue, arbre géant, grotte…)
            for (const poi of this.poisNear(bx + CS / 2, bz + CS / 2, CS / 2 + 30)) this._buildPoi(poi, bx, bz, set);
            // 2.8 : caches des objets cachés (missions)
            if (LM.missions) LM.missions.buildRelics(bx, bz, set, this._poiSkip.has(this.chunkKey(cx, cz)));
            // Comptoir du marchand (mode Survival)
            if (this.base) this._buildBase(bx, bz, set);
            }   // fin du relief normal (pas en Monde plat)
            // Modifications du joueur (prioritaires)
            const m = this.mods.get(this.chunkKey(cx, cz));
            if (m) {
                for (const [k, id] of m) {
                    const p = k.split(',');
                    set(+p[0] - bx, +p[1], +p[2] - bz, id);
                }
            }
            return { data, yHi };
        },

        _oreAt(x, y, z) {
            for (let k = 0; k < LM.ORE_GEN.length; k++) {
                const g = LM.ORE_GEN[k];
                if (y > g.maxY || y < (g.minY === undefined ? -Infinity : g.minY)) continue;
                // Filons : un tirage par groupe de 2×2×2 blocs, puis un tirage par bloc
                if (hash3(x >> 1, y >> 1, z >> 1, C.SEED + 300 + k * 17) < g.chance * 2.2 &&
                    hash3(x, y, z, C.SEED + 400 + k * 17) < 0.55) return ID[g.block];
            }
            return 0;
        },

        // 2.3 — Poches de gaz toxique : une par cellule de 12³ (8 %), entre Y -70 et Y -10. Rayon donné en blocs.
        toxicAt(x, y, z, radius) {
            if (y >= -4 || y <= -76) return false;
            const S = 12, cx = Math.floor(x / S), cy = Math.floor(y / S), cz = Math.floor(z / S);
            for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
                const c = this._toxicCell(cx + dx, cy + dy, cz + dz);
                if (!c) continue;
                const d2 = (x - c[0]) * (x - c[0]) + (y - c[1]) * (y - c[1]) + (z - c[2]) * (z - c[2]);
                if (d2 < radius * radius) return c;
            }
            return null;
        },
        _toxicCell(i, j, k) {
            if (hash3(i, j, k, C.SEED + 9330) >= 0.08) return null;
            const py = j * 12 + 6;
            if (py >= -10 || py <= -70) return null;
            return [i * 12 + 6, py, k * 12 + 6];
        },
        toxicCenters(bx, bz) {
            const out = [];
            for (let i = Math.floor((bx - 4) / 12); i <= Math.floor((bx + CS + 4) / 12); i++)
                for (let k = Math.floor((bz - 4) / 12); k <= Math.floor((bz + CS + 4) / 12); k++)
                    for (let j = -6; j <= -1; j++) { const c = this._toxicCell(i, j, k); if (c) out.push(c[0], c[1], c[2]); }
            return out;
        },

        // ---------------- Lieux rares (déterministes : même graine = mêmes lieux) ----------------
        // Une case de 80 × 80 blocs peut contenir un lieu. Jamais à moins de 56 blocs du camp.
        poiAtCell(i, j) {
            if (!this._poiCache.size) this._poiTable();
            const p = this._poiCache.get(i + ',' + j);
            return p === undefined ? null : p;
        },
        // Construit la table de tous les lieux. Les types « classiques » sont distribués à tour de rôle
        // (ordre fixe tiré de la graine) : chaque monde a au moins une tour, une ruine, une grotte, etc.
        _poiTable() {
            const n = Math.ceil(C.WORLD_RADIUS / this.POI_CELL), cand = [];
            for (let j = -n; j < n; j++) for (let i = -n; i < n; i++) {
                const p = this._poiCandidate(i, j);
                this._poiCache.set(i + ',' + j, p);
                if (p && !p.type) cand.push(p);
            }
            cand.sort((a, b) => hash2(a.i, a.j, C.SEED + 7105) - hash2(b.i, b.j, C.SEED + 7105));
            // 3.9 : le champ de bataille est posé tout près du camp — on voit et on entend la guerre dès le départ.
            // Il reste dans sa propre zone de lieux, sinon la structure ne serait pas construite au bon endroit.
            this._placeBattlefield();
            const bf = null;
            const cycle = ['tower', 'cave', 'ruin', 'giant_tree', 'statue', 'portal', 'camp_ruin', 'chest', 'tower', 'ruin'];
            // 3.18 — Trois lieux d'exception, bien plus rares que les autres et jamais à moins
            // de 115 blocs du camp (le monde fait 400 blocs de côté : c'est déjà un vrai voyage).
            const rares = ['mine', 'altar', 'meteor'];
            let c = 0, nr = 0;
            for (const p of cand) {
                if (p === bf) { p.type = 'battlefield'; continue; }
                const loin = Math.hypot(p.x, p.z) > 115;
                if (loin && hash2(p.i, p.j, C.SEED + 7108) < 0.22) { p.type = rares[nr++ % rares.length]; continue; }
                if (p.forest && hash2(p.i, p.j, C.SEED + 7106) < 0.35) { p.type = 'giant_tree'; continue; }
                p.type = cycle[c++ % cycle.length];
            }
        },
        // 3.9 — Le champ de bataille est planté dans une zone voisine du camp : on cherche, entre 46 et 64 blocs,
        // un terrain plat et sec assez large. La zone choisie perd son lieu d'origine (une tour de moins).
        _placeBattlefield() {
            const R = (LM.BATTLE && LM.BATTLE.RADIUS) || 17, cell = this.POI_CELL;
            let best = null, bestScore = -1;
            for (let k = 0; k < 64; k++) {
                const a = k * 0.0982, d = 46 + (k % 4) * 6;                  // un tour complet, quatre couronnes
                const x = Math.round(Math.cos(a) * d), z = Math.round(Math.sin(a) * d);
                if (Math.abs(x) > C.WORLD_RADIUS - 40 || Math.abs(z) > C.WORLD_RADIUS - 40) continue;
                let lo = 999, hi = -999, ok = true;
                for (let t = 0; t < 10 && ok; t++) {                          // terrain plat et sec sur tout le champ
                    const b = t * 0.7, r = t ? R * 0.9 : 0;
                    const sx = Math.round(x + Math.cos(b) * r), sz = Math.round(z + Math.sin(b) * r);
                    const raw = this._height(sx, sz) - this.heightOffset;
                    if (isWater(sx, sz, raw) || raw < 5 || raw > 26) ok = false;
                    lo = Math.min(lo, raw); hi = Math.max(hi, raw);
                }
                if (!ok) continue;
                const score = 100 - (hi - lo) * 10 - Math.abs(d - 52);        // le plus plat, et pas trop loin
                if (score > bestScore) { bestScore = score; best = { x, z, i: Math.floor(x / cell), j: Math.floor(z / cell) }; }
            }
            if (!best) return;
            if (this._poiSkip.has(this.chunkKey(Math.floor(best.x / CS), Math.floor(best.z / CS)))) return;
            const key = best.i + ',' + best.j;
            this._poiCache.set(key, {
                x: best.x, z: best.z, y: this._height(best.x, best.z), type: 'battlefield',
                rot: 0, id: key, i: best.i, j: best.j, forest: false,
            });
        },

        // 3.5 — Ancien choix du champ de bataille, gardé pour référence : le plus proche du camp
        // parmi les lieux lointains assez plats.
        _pickBattlefield(cand) {
            const R = (LM.BATTLE && LM.BATTLE.RADIUS) || 17;
            const all = [];
            for (const p of this._poiCache.values()) if (p) all.push(p);
            let best = null, bestD = Infinity;
            for (const p of cand) {
                const d = Math.hypot(p.x, p.z);
                if (d < 56 || d > 130) continue;     // assez loin pour être un voyage, assez près pour y aller vite
                if (all.some(o => o !== p && Math.hypot(o.x - p.x, o.z - p.z) < R + 25)) continue;
                let lo = 999, hi = -999, dry = true;
                for (let k = 0; k < 9; k++) {
                    const a = k * 0.7, r = k ? R * 0.8 : 0;
                    const x = Math.round(p.x + Math.cos(a) * r), z = Math.round(p.z + Math.sin(a) * r);
                    const raw = this._height(x, z) - this.heightOffset;
                    if (isWater(x, z, raw) || raw < 5 || raw > 28) { dry = false; break; }
                    lo = Math.min(lo, raw); hi = Math.max(hi, raw);
                }
                if (!dry || hi - lo > 8) continue;
                if (d < bestD) { best = p; bestD = d; }        // le plus proche du camp parmi les emplacements valables
            }
            return best;
        },
        _poiCandidate(i, j) {
            let poi = null;
            const S = C.SEED, cell = this.POI_CELL;
            const key = i + ',' + j;
            if (hash2(i, j, S + 7100) < 0.62) {
                const x = i * cell + 14 + Math.floor(hash2(i, j, S + 7101) * (cell - 28));
                const z = j * cell + 14 + Math.floor(hash2(i, j, S + 7102) * (cell - 28));
                const lim = C.WORLD_RADIUS - 12;
                if (x * x + z * z >= 56 * 56 && Math.abs(x) < lim && Math.abs(z) < lim) {
                    const h = this._height(x, z), raw = h - this.heightOffset;
                    const zone = getZone(x, z), biome = getBiome(x, z);
                    const r = hash2(i, j, S + 7103);
                    let type = null;                                    // null : attribué par _poiTable
                    if (zone === 'crystal') type = 'giant_crystal';
                    else if (zone === 'volcano') type = r < 0.5 ? 'portal' : 'camp_ruin';
                    if (!isWater(x, z, raw) && raw < 34) poi = { x, z, y: h, type, rot: Math.floor(hash2(i, j, S + 7104) * 4), id: key, i, j, forest: biome === 'forest' };
                }
            }
            // Pas de structure posée sur des blocs modifiés par une ancienne sauvegarde
            if (poi) {
                for (let dx = -12; dx <= 12 && poi; dx += 6) for (let dz = -12; dz <= 12; dz += 6) {
                    if (this._poiSkip.has(this.chunkKey(Math.floor((poi.x + dx) / CS), Math.floor((poi.z + dz) / CS)))) { poi = null; break; }
                }
            }
            return poi;
        },
        poisNear(x, z, r) {
            if (this.mode === 'creative') return [];     // 3.0 : aucun lieu ni décor de lieu en Monde plat
            const out = [], cell = this.POI_CELL;
            for (let j = Math.floor((z - r - 12) / cell); j <= Math.floor((z + r + 12) / cell); j++)
                for (let i = Math.floor((x - r - 12) / cell); i <= Math.floor((x + r + 12) / cell); i++) {
                    const p = this.poiAtCell(i, j);
                    if (p && Math.abs(p.x - x) <= r + 12 && Math.abs(p.z - z) <= r + 12) out.push(p);
                }
            return out;
        },
        allPois() {
            if (this.mode === 'creative') return [];     // 3.0 : Monde plat
            const out = [], cell = this.POI_CELL, n = Math.ceil(C.WORLD_RADIUS / cell);
            for (let j = -n; j < n; j++) for (let i = -n; i < n; i++) { const p = this.poiAtCell(i, j); if (p) out.push(p); }
            return out;
        },

        _buildPoi(p, bx, bz, set) {
            const S = C.SEED, y0 = p.y;
            // Coordonnées locales tournées selon p.rot
            const put = (dx, dy, dz, id, onlyAir) => {
                let ax = dx, az = dz;
                if (p.rot === 1) { ax = -dz; az = dx; } else if (p.rot === 2) { ax = -dx; az = -dz; } else if (p.rot === 3) { ax = dz; az = -dx; }
                set(p.x + ax - bx, y0 + dy, p.z + az - bz, id, onlyAir);
            };
            const fill = (x0, x1, y0_, y1, z0, z1, id) => { for (let y = y0_; y <= y1; y++) for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) put(x, y, z, id); };
            const worn = (x, y, z) => hash3(p.x + x, y0 + y, p.z + z, S + 7200) < 0.25;   // briques abîmées
            switch (p.type) {
                // 3.18 — Mine oubliée : une bouche étayée, un couloir en pente, des rails,
                // des étais cassés et un coffre au fond. Elle se voit de loin à son chevalement.
                case 'mine': {
                    fill(-3, 3, 0, 0, -2, 2, ID.planks);
                    for (const x of [-3, 3]) for (let y = 1; y <= 4; y++) put(x, y, -2, ID.oak_wood);   // chevalement
                    for (let x = -3; x <= 3; x++) put(x, 5, -2, ID.oak_wood);
                    put(-2, 5, -2, ID.torch); put(2, 5, -2, ID.torch);
                    fill(-1, 1, 1, 2, -2, -2, ID.air);                                        // l'entrée
                    for (let d = 0; d < 11; d++) {                                            // le couloir descend
                        const y = -Math.floor(d / 2);
                        fill(-1, 1, y, y + 2, -2 - d, -2 - d, ID.air);
                        put(-2, y, -2 - d, ID.bricks); put(2, y, -2 - d, ID.bricks);
                        if (d % 3 === 0) { put(-1, y + 3, -2 - d, ID.oak_wood); put(1, y + 3, -2 - d, ID.oak_wood); put(0, y + 3, -2 - d, ID.oak_wood); }
                        if (d % 4 === 2) put(1, y + 2, -2 - d, ID.torch);
                        if (d > 3 && hash3(p.x, d, p.z, S + 7260) < 0.4) put(hash3(p.x, d, p.z, S + 7261) < 0.25 ? -1 : 1, y, -2 - d, ID.iron_ore, true);
                    }
                    fill(-2, 2, -5, -3, -14, -16, ID.air);                                    // la salle du fond
                    put(0, -5, -15, ID.chest);
                    put(-2, -4, -15, ID.torch); put(2, -4, -15, ID.torch);
                    put(-1, -5, -16, ID.gold_ore, true); put(1, -5, -16, ID.lorenite_ore, true);
                    break;
                }
                // 3.18 — Autel ancien : un disque de pierre moussue, quatre piliers, une relique
                // au centre. Les torches ne sont pas allumées : c'est un lieu abandonné.
                case 'altar': {
                    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) {
                        if (x * x + z * z > 17) continue;
                        put(x, 0, z, worn(x, 0, z) ? ID.bricks : ID.mossy_bricks);
                    }
                    for (const [x, z] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
                        for (let y = 1; y <= 4; y++) put(x, y, z, y === 4 ? ID.bricks : ID.mossy_bricks);
                        if (hash3(p.x + x, 0, p.z + z, S + 7270) < 0.5) put(x, 4, z, ID.air);   // un pilier brisé
                    }
                    fill(-1, 1, 1, 1, -1, 1, ID.mossy_bricks);
                    put(0, 2, 0, ID.relic);
                    put(-2, 1, 0, ID.crystal_block); put(2, 1, 0, ID.crystal_block);
                    break;
                }
                // 3.18 — Météorite de Lorenite : un cratère de roche brûlée et un cœur de cristal.
                case 'meteor': {
                    for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) {
                        const d2 = x * x + z * z;
                        if (d2 > 26) continue;
                        const prof = d2 < 5 ? -2 : d2 < 13 ? -1 : 0;
                        for (let y = 0; y >= prof; y--) put(x, y, z, ID.air);
                        put(x, prof - 1, z, d2 < 9 ? ID.corrupted_stone : ID.rock);
                    }
                    put(0, -2, 0, ID.lorenite_ore); put(1, -2, 0, ID.lorenite_ore); put(0, -2, 1, ID.lorenite_ore);
                    put(0, -1, 0, ID.crystal_block);
                    for (const [x, z] of [[-3, 1], [2, -3], [-1, -4], [4, 2]]) put(x, 0, z, ID.corrupted_stone, true);
                    put(-2, -1, 2, ID.chest);
                    break;
                }
                case 'chest':       // coffre abandonné sur un petit socle
                    fill(-1, 1, 0, 0, -1, 1, ID.planks);
                    put(0, 1, 0, ID.chest);
                    put(1, 1, 1, ID.torch);
                    break;
                case 'camp_ruin': { // camp détruit : planches au sol, poteaux cassés, coffre
                    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) if (hash3(p.x + x, 0, p.z + z, S + 7210) < 0.45) put(x, 0, z, ID.planks);
                    for (const [x, z, n] of [[-3, -3, 3], [3, -3, 1], [-3, 3, 2], [3, 3, 0]]) for (let y = 1; y <= n; y++) put(x, y, z, ID.oak_wood);
                    put(0, 1, -2, ID.chest);
                    put(-1, 1, 1, ID.furnace);
                    break;
                }
                case 'statue': {    // statue mystérieuse sur socle de briques moussues
                    fill(-2, 2, 0, 0, -2, 2, ID.mossy_bricks);
                    fill(-1, 1, 1, 1, -1, 1, ID.bricks);
                    put(0, 2, 0, ID.mossy_bricks); put(0, 3, 0, ID.mossy_bricks); put(0, 4, 0, ID.mossy_bricks);
                    put(-1, 4, 0, ID.mossy_bricks); put(1, 4, 0, ID.mossy_bricks);
                    put(0, 5, 0, ID.obsidian); put(0, 6, 0, ID.lorenite_ore);
                    put(-2, 1, -2, ID.torch); put(2, 1, 2, ID.torch);
                    break;
                }
                case 'portal': {    // portail ancien : cadre d'obsidienne (le voile lumineux est dessiné par le décor)
                    fill(-2, 2, 0, 0, -1, 1, ID.mossy_bricks);
                    for (let y = 1; y <= 5; y++) { put(-2, y, 0, ID.obsidian); put(2, y, 0, ID.obsidian); }
                    for (let x = -2; x <= 2; x++) put(x, 6, 0, ID.obsidian);
                    for (let y = 1; y <= 5; y++) for (let x = -1; x <= 1; x++) put(x, y, 0, 0);
                    put(-3, 1, 0, ID.torch); put(3, 1, 0, ID.torch);
                    break;
                }
                case 'ruin': {      // ruine : murs effondrés en briques moussues
                    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) {
                        const edge = Math.abs(x) === 4 || Math.abs(z) === 4;
                        put(x, 0, z, ID.mossy_bricks);
                        if (!edge) continue;
                        const hgt = 1 + Math.floor(hash2(p.x + x * 3, p.z + z * 3, S + 7220) * 4);
                        for (let y = 1; y <= hgt; y++) if (!worn(x, y, z)) put(x, y, z, y % 3 ? ID.mossy_bricks : ID.bricks);
                    }
                    put(0, 1, 0, ID.chest); put(-3, 1, -3, ID.torch);
                    break;
                }
                case 'tower': {     // tour abandonnée : visible de loin, escalier intérieur, coffre au sommet
                    const H = 16;
                    for (let y = 0; y <= H; y++) for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) {
                        const wall = Math.abs(x) === 2 || Math.abs(z) === 2;
                        if (y === 0 || y === H) { put(x, y, z, ID.mossy_bricks); continue; }
                        if (!wall) { put(x, y, z, 0); continue; }
                        const win = y % 5 === 3 && (x === 0 || z === 0);      // fenêtres
                        put(x, y, z, win || (y >= 3 && worn(x, y, z)) ? 0 : ID.mossy_bricks);
                    }
                    put(0, 1, -2, 0); put(0, 2, -2, 0);                     // porte
                    const ring = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
                    for (let y = 1; y < H; y++) { const [x, z] = ring[y % 8]; put(x, y, z, ID.planks); }   // escalier en colimaçon
                    for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) if (x || z) put(x, H, z, ID.planks);
                    put(0, H, 0, 0);
                    for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) { put(x, H + 1, z, ID.mossy_bricks); put(x, H + 2, z, ID.torch); }
                    put(1, H + 1, 1, ID.chest);
                    break;
                }
                case 'cave': {      // grotte spéciale : arche, couloir en pente, salle aux cristaux
                    for (let x = -2; x <= 2; x++) for (let y = 1; y <= 4; y++) if (Math.abs(x) === 2 || y === 4) put(x, y, 0, ID.mossy_bricks);
                    put(-2, 5, 0, ID.torch); put(2, 5, 0, ID.torch);
                    for (let k = 0; k < 16; k++) for (let x = -1; x <= 1; x++) for (let y = 0; y <= 3; y++) put(x, -k + y, k, 0);   // couloir qui descend
                    for (let x = -4; x <= 4; x++) for (let z = 15; z <= 23; z++) for (let y = -17; y <= -12; y++) {
                        const d = (x * x) / 16 + ((z - 19) * (z - 19)) / 16 + ((y + 15) * (y + 15)) / 9;
                        if (d < 1) put(x, y, z, 0);
                        else if (d < 1.35 && hash3(p.x + x, y, p.z + z, S + 7230) < 0.2) put(x, y, z, ID.crystal_block);
                    }
                    put(0, -17, 19, ID.chest); put(-3, -16, 19, ID.torch); put(3, -16, 19, ID.torch); put(0, -16, 16, ID.torch);
                    break;
                }
                case 'giant_tree': { // arbre géant : tronc 2 × 2, grande couronne
                    const T = 13 + Math.floor(hash2(p.x, p.z, S + 7240) * 5);
                    fill(0, 1, 1, T, 0, 1, ID.oak_wood);
                    for (const [x, z] of [[-1, 0], [2, 1], [0, -1], [1, 2]]) put(x, 1, z, ID.oak_wood);   // racines
                    for (let dy = -4; dy <= 3; dy++) {
                        const r = dy < 0 ? 6 + dy / 2 : 5 - dy;
                        for (let dx = -7; dx <= 8; dx++) for (let dz = -7; dz <= 8; dz++) {
                            const d = Math.hypot(dx - 0.5, dz - 0.5);
                            if (d > r) continue;
                            if (d > r - 1.2 && hash3(p.x + dx, dy, p.z + dz, S + 7241) < 0.4) continue;
                            const apple = hash3(p.x + dx, T + dy, p.z + dz, S + 1234) < 0.1;
                            put(dx, T + dy, dz, apple ? ID.apple_leaves : ID.leaves, true);
                        }
                    }
                    break;
                }
                // 3.5 — CHAMP DE BATAILLE : terrain brûlé et aplani, cratères, tranchées couvertes,
                // barricades de sacs de sable, trois bunkers (des cachettes) et un monument au centre.
                // Tout est construit en coordonnées du monde, limitées à la zone en cours de génération.
                case 'battlefield': {
                    const R = (LM.BATTLE && LM.BATTLE.RADIUS) || 17;
                    const X0 = Math.max(p.x - R - 2, bx), X1 = Math.min(p.x + R + 2, bx + CS - 1);
                    const Z0 = Math.max(p.z - R - 2, bz), Z1 = Math.min(p.z + R + 2, bz + CS - 1);
                    // Pas de sortie anticipée ici : la forteresse est bâtie à 26 blocs du centre, donc
                    // dans des zones qui ne touchent pas le terrain de l'arène. Chaque pose est déjà découpée.
                    const B = (x, y, z, id, onlyAir) => set(x - bx, y, z - bz, id, onlyAir);
                    // Cratères d'obus (positions tirées de la graine : les mêmes à chaque partie)
                    const craters = [];
                    for (let k = 0; k < 5; k++) {
                        const a = hash2(p.x + k * 13, p.z - k * 7, S + 7310) * 6.283;
                        const rr = 5 + hash2(p.x - k * 5, p.z + k * 11, S + 7311) * (R - 9);
                        craters.push([p.x + Math.cos(a) * rr, p.z + Math.sin(a) * rr, 2.4 + hash2(k + 1, k + 3, S + 7312) * 2]);
                    }
                    const trenchA = p.x - 9, trenchB = p.z + 7;        // une tranchée nord-sud, une est-ouest
                    for (let x = X0; x <= X1; x++) for (let z = Z0; z <= Z1; z++) {
                        const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
                        const edge = R - 1.5 + hash2(x, z, S + 7300) * 3;           // bord irrégulier, jamais un cercle parfait
                        if (d > edge) continue;
                        const h = this._height(x, z);
                        // Raccord avec le paysage : le terrain revient peu à peu à sa hauteur d'origine
                        // sur les derniers blocs, au lieu de laisser une falaise tout autour de l'arène.
                        const inner = R - 4.5;      // zone plate : tout le terrain construit (bunkers, barricades) y tient
                        const base = d <= inner ? y0 : Math.round(y0 + (h - y0) * ((d - inner) / Math.max(1, edge - inner)));
                        for (let y = base + 1; y <= Math.max(base + 14, h); y++) B(x, y, z, 0);   // on dégage arbres, cactus et relief
                        for (let y = h + 1; y < base; y++) B(x, y, z, ID.dirt);                   // on comble les creux
                        // Creux : cratères et tranchées
                        let dig = 0;
                        for (const [cx, cz, cr] of craters) {
                            const cd = Math.hypot(x - cx, z - cz);
                            if (cd < cr) dig = Math.max(dig, Math.round((1 - cd / cr) * 3.2));
                        }
                        const inA = (x === trenchA || x === trenchA + 1) && Math.abs(dz) <= R - 4;
                        const inB = (z === trenchB || z === trenchB + 1) && Math.abs(dx) <= R - 4;
                        if (inA || inB) dig = Math.max(dig, 2);
                        for (let y = base - dig + 1; y <= base; y++) B(x, y, z, 0);
                        // Sol de bataille : terre labourée, flaques, et basalte seulement dans les cratères
                        const r = hash2(x, z, S + 7301);
                        const mud = r < 0.3 ? ID.dirt : r < 0.4 ? ID.rock : r < 0.46 ? ID.basalt : ID.dirt;
                        B(x, base - dig, z, dig > 1 ? ID.basalt : mud);
                        for (let y = base - dig - 1; y >= Math.min(h, base - dig) - 1; y--) B(x, y, z, ID.dirt, true);
                        // Tranchée couverte de planches : une vraie cachette (on y entre par les parties ouvertes)
                        if ((inA || inB) && hash2(x * 3, z * 3, S + 7302) < 0.17) B(x, base, z, ID.planks);
                        // Parapet de sacs de sable le long des tranchées
                        const edgeA = (x === trenchA - 1 || x === trenchA + 2) && Math.abs(dz) <= R - 4;
                        const edgeB = (z === trenchB - 1 || z === trenchB + 2) && Math.abs(dx) <= R - 4;
                        if ((edgeA || edgeB) && !dig && hash2(x, z * 7, S + 7303) < 0.35) B(x, base + 1, z, ID.sandbag);
                        // Débris : piquets de bois et pierres éparses
                        else if (!dig && d > 5 && r > 0.4925) { B(x, base + 1, z, ID.oak_wood); if (r > 0.4965) B(x, base + 2, z, ID.oak_wood); }
                        else if (!dig && d > 4 && r > 0.4875) B(x, base + 1, z, ID.rock);
                    }
                    // Pieux plantés : deux rangées en arc, pointées vers l'extérieur
                    for (let k = 0; k < 2; k++) {
                        const rr = 14.5 + k * 1.6;
                        for (let t = 0; t < 46; t++) {
                            const a = t * 0.1366 + k * 0.07;
                            const x = Math.round(p.x + Math.cos(a) * rr), z = Math.round(p.z + Math.sin(a) * rr);
                            if (hash2(x * 5, z * 5, S + 7330) < 0.17) continue;
                            B(x, y0 + 1, z, ID.oak_wood);
                            if (hash2(x, z * 3, S + 7331) < 0.22) B(x, y0 + 2, z, ID.oak_wood);
                        }
                    }
                    // Barricades : trois arcs de sacs de sable percés de passages
                    for (let k = 0; k < 3; k++) {
                        const a0 = (k * 2.09) + hash2(p.x + k, p.z - k, S + 7320) * 0.6;
                        for (let t = -5; t <= 5; t++) {
                            const a = a0 + t * 0.085;
                            const x = Math.round(p.x + Math.cos(a) * 10.5), z = Math.round(p.z + Math.sin(a) * 10.5);
                            if (hash2(x + t, z - t, S + 7321) < 0.09) continue;      // passage dans la barricade
                            B(x, y0 + 1, z, ID.sandbag);
                            if (Math.abs(t) < 4) B(x, y0 + 2, z, ID.sandbag);
                        }
                    }
                    // Trois bunkers : 5 × 5, intérieur 3 × 3, porte tournée vers le centre, torche et caisse d'armes
                    for (let k = 0; k < 3; k++) {
                        const a = 0.9 + k * 2.09;
                        const cx = Math.round(p.x + Math.cos(a) * 12), cz = Math.round(p.z + Math.sin(a) * 12);
                        const dirX = Math.abs(Math.cos(a)) > Math.abs(Math.sin(a));   // côté de la porte
                        const sgn = dirX ? (Math.cos(a) > 0 ? -1 : 1) : (Math.sin(a) > 0 ? -1 : 1);
                        for (let ox = -2; ox <= 2; ox++) for (let oz = -2; oz <= 2; oz++) {
                            const wall = Math.abs(ox) === 2 || Math.abs(oz) === 2;
                            B(cx + ox, y0, cz + oz, ID.rock);                         // dalle du bunker
                            for (let y = y0 + 1; y <= y0 + 2; y++) B(cx + ox, y, cz + oz, wall ? ID.bricks : 0);
                            B(cx + ox, y0 + 3, cz + oz, ID.planks);                   // toit : l'intérieur est sombre et fermé
                        }
                        const doorX = dirX ? cx + sgn * 2 : cx, doorZ = dirX ? cz : cz + sgn * 2;
                        B(doorX, y0 + 1, doorZ, 0); B(doorX, y0 + 2, doorZ, 0);       // entrée de 2 blocs
                        B(cx - (dirX ? sgn : 0), y0 + 1, cz - (dirX ? 0 : sgn), ID.torch);
                        if (k !== 1) B(cx + (dirX ? 0 : 1), y0 + 1, cz + (dirX ? 1 : 0), ID.chest);   // caisse d'armes
                    }
                    // 3.9 — Forteresse ennemie : muraille crénelée et donjon, sur le bord opposé au camp.
                    // Elle est posée à 26 blocs du centre, face au camp : on la voit du comptoir.
                    {
                        const fa = Math.atan2(p.z, p.x);                     // direction opposée au camp
                        const fx = Math.round(p.x + Math.cos(fa) * 26), fz = Math.round(p.z + Math.sin(fa) * 26);
                        const ew = Math.abs(Math.cos(fa)) > Math.abs(Math.sin(fa));   // mur en largeur ou en profondeur
                        const fy = y0;
                        const F = (dx, dy, dz, id, onlyAir) => {
                            const x = fx + (ew ? dz : dx), z = fz + (ew ? dx : dz);
                            if (x < bx || x >= bx + CS || z < bz || z >= bz + CS) return;
                            B(x, fy + dy, z, id, onlyAir);
                        };
                        // terrain aplani sous la forteresse
                        for (let dx = -11; dx <= 11; dx++) for (let dz = -8; dz <= 8; dz++) {
                            const x = fx + (ew ? dz : dx), z = fz + (ew ? dx : dz);
                            if (x < bx || x >= bx + CS || z < bz || z >= bz + CS) continue;
                            const h = this._height(x, z);
                            for (let y = fy + 1; y <= Math.max(fy + 16, h); y++) B(x, y, z, 0);
                            for (let y = h + 1; y < fy; y++) B(x, y, z, ID.dirt);
                            B(x, fy, z, ID.mossy_bricks);
                        }
                        // muraille face au champ, créneaux et porte barrée
                        for (let dx = -11; dx <= 11; dx++) {
                            for (let dy = 1; dy <= 5; dy++) {
                                const crenel = dy === 5 && (dx % 2 === 0);
                                F(dx, dy, -6, crenel ? 0 : ID.bricks);
                            }
                            if (Math.abs(dx) <= 1) { F(dx, 1, -6, 0); F(dx, 2, -6, 0); F(dx, 3, -6, ID.oak_wood); }   // porte
                        }
                        for (const sx of [-11, 11]) {                        // tours d'angle
                            for (let dy = 1; dy <= 8; dy++) for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
                                const wall = Math.abs(ox) === 1 || Math.abs(oz) === 1;
                                F(sx + ox, dy, -6 + oz, dy === 8 ? (Math.abs(ox) + Math.abs(oz) === 2 ? 0 : ID.bricks) : wall ? ID.bricks : 0);
                            }
                            F(sx, 9, -6, ID.torch);
                        }
                        // donjon derrière la muraille
                        for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
                            const wall = Math.abs(dx) === 4 || Math.abs(dz) === 4;
                            for (let dy = 1; dy <= 11; dy++) {
                                if (dy === 11) { F(dx, dy, 2 + dz, (Math.abs(dx) === 4 && Math.abs(dz) === 4) ? 0 : ID.mossy_bricks); continue; }
                                const win = wall && dy % 4 === 3 && (dx === 0 || dz === 0);
                                F(dx, dy, 2 + dz, win ? 0 : wall ? ID.mossy_bricks : 0);
                            }
                        }
                        for (let dy = 1; dy <= 2; dy++) F(0, dy, -2, 0);      // entrée du donjon
                        F(0, 12, 2, ID.obsidian); F(0, 13, 2, ID.obsidian);   // mât de la bannière ennemie
                        F(1, 13, 2, ID.bricks); F(1, 12, 2, ID.bricks);
                        F(-3, 1, -1, ID.torch); F(3, 1, -1, ID.torch);
                        F(0, 1, 5, ID.chest);                                 // butin du donjon
                    }
                    // Monument central : socle, pilier d'obsidienne, bannière et torches
                    for (let ox = -2; ox <= 2; ox++) for (let oz = -2; oz <= 2; oz++) {
                        if (Math.abs(ox) + Math.abs(oz) > 3) continue;
                        B(p.x + ox, y0, p.z + oz, ID.mossy_bricks);
                    }
                    for (let y = y0 + 1; y <= y0 + 4; y++) B(p.x, y, p.z, ID.obsidian);
                    for (const ox of [-1, 1]) { B(p.x + ox, y0 + 4, p.z, ID.bricks); B(p.x + ox, y0 + 3, p.z, ID.bricks); }
                    for (const [ox, oz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) B(p.x + ox, y0 + 1, p.z + oz, ID.torch);
                    B(p.x + 2, y0 + 1, p.z, ID.chest);                                 // caisse d'armes au pied du monument
                    break;
                }
                case 'giant_crystal':   // cristal géant : socle en cristal (le grand cristal lumineux est un mesh du décor)
                    for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) if (Math.abs(x) + Math.abs(z) <= 3) put(x, 0, z, ID.crystal_block);
                    break;
            }
        },

        _buildBase(bx, bz, set) {
            const P = this.base.floor;
            for (let x = -3; x <= 3; x++) {
                for (let z = -4; z <= 3; z++) {
                    const lx = x - bx, lz = z - bz;
                    if (lx < 0 || lz < 0 || lx >= CS || lz >= CS) continue;
                    for (let y = P - 4; y < P; y++) set(lx, y, lz, ID.dirt, true);
                    set(lx, P, lz, ID.planks);
                    for (let y = P + 1; y <= P + 7; y++) set(lx, y, lz, 0);
                }
            }
            const put = (x, y, z, id) => set(x - bx, y, z - bz, id);
            put(this.base.x, P + 1, this.base.z, ID.trader);
            // 3.25.1 — Un four et un établi au camp. Ils manquaient : il fallait fabriquer un four
            // (8 pierres) et le poser pour accéder aux recettes du four, donc la file de fonte était
            // hors de portée de presque tous les joueurs. Le camp est le point de départ : il doit
            // porter ses deux stations, comme il porte le comptoir.
            put(-2, P + 1, 1, ID.furnace);
            put(2, P + 1, 1, ID.workbench);
            // 3.25.2 : une torche contre chaque station. Le four est un cube gris, impossible
            // à distinguer d'un bloc de pierre sans repère.
            put(-1, P + 1, 1, ID.torch);
            put(1, P + 1, 1, ID.torch);
            put(-3, P + 1, -4, ID.oak_wood); put(-3, P + 2, -4, ID.torch);
            put(3, P + 1, -4, ID.oak_wood); put(3, P + 2, -4, ID.torch);
            put(-3, P + 1, 3, ID.torch); put(3, P + 1, 3, ID.torch);
            // 3.5 — Camp fortifié : parapet de sacs de sable sur le pourtour, deux postes de guet.
            // Des passages restent ouverts (les tueurs entrent quand même pendant un assaut).
            for (let x = -3; x <= 3; x++) {
                if (x !== 0 && x !== 1) { put(x, P + 1, -4, ID.sandbag); if (x === -3 || x === 3) put(x, P + 2, -4, ID.sandbag); }
                if (Math.abs(x) === 3) put(x, P + 1, 3, ID.sandbag);
            }
            for (let z = -3; z <= 2; z++) {
                if (z === -1 || z === 0) continue;                  // entrées latérales
                put(-3, P + 1, z, ID.sandbag); put(3, P + 1, z, ID.sandbag);
            }
            for (const sx of [-1, 1]) {                             // postes de guet aux angles avant
                put(sx * 2, P + 1, 3, ID.oak_wood);
                put(sx * 2, P + 2, 3, ID.oak_wood);
                put(sx * 2, P + 3, 3, ID.torch);
            }
            // 3.12 — Lanternes suspendues : des perches autour du camp, une flamme au bout.
            // Ce sont de vraies torches, donc elles éclairent avec le pool de lumières existant.
            for (const [lx, lz] of [[-7, 5], [7, 5], [-7, -6], [7, -6], [0, 8], [-9, 0], [9, 0]]) {
                const g = this._height(this.base.x + lx, this.base.z + lz);
                for (let y = 1; y <= 3; y++) set(this.base.x + lx - bx, g + y, this.base.z + lz - bz, ID.oak_wood);
                set(this.base.x + lx - bx, g + 4, this.base.z + lz - bz, ID.torch);
            }
        },

        // ---------------- Accès aux blocs ----------------
        getChunkAt(x, z) { return this.chunks.get(this.chunkKey(Math.floor(x / CS), Math.floor(z / CS))); },

        // Bloc réel (0 si la zone n'est pas chargée)
        get(x, y, z) {
            x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
            if (y < YMIN || y > C.Y_MAX) return 0;
            const ch = this.getChunkAt(x, z);
            if (!ch) return 0;
            return ch.data[idx(x - ch.cx * CS, y, z - ch.cz * CS)];
        },
        isSolid(x, y, z) { return this.get(x, y, z) !== 0; },
        isLoaded(x, z) { return !!this.getChunkAt(Math.floor(x), Math.floor(z)); },

        // Pour le maillage en bordure : estimation si la zone voisine n'est pas chargée
        _getForMesh(x, y, z) {
            if (y < YMIN || y > C.Y_MAX) return 0;
            const ch = this.getChunkAt(x, z);
            if (ch) return ch.data[idx(x - ch.cx * CS, y, z - ch.cz * CS)];
            // Zone voisine non chargée : traitée comme pleine, donc pas de faces inutiles en bordure
            // (les faces seront dessinées quand la zone voisine se chargera)
            return ID.stone;
        },

        // Pose ou retire un bloc (id 0 = retirer). Renvoie true si le monde a changé.
        set(x, y, z, id) {
            if (y < YMIN || y > C.Y_MAX) return false;
            const ch = this.getChunkAt(x, z);
            if (!ch) return false;
            const lx = x - ch.cx * CS, lz = z - ch.cz * CS;
            const i = idx(lx, y, lz);
            if (ch.data[i] === id) return false;
            ch.data[i] = id;
            if (id && y > ch.yHi) ch.yHi = y;
            this._putMod(x, y, z, id);
            if (LM.decor) LM.decor.onChunk(ch, 'edit');
            // Reconstruit la zone tout de suite, et les voisines si le bloc est en bordure
            this._dirty.add(ch);      // reconstruction différée (file traitée par update, pas de rebuild immédiat)
            for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
                if (!dx && !dz) continue;
                const nx = lx + dx, nz = lz + dz;
                if (nx >= 0 && nx < CS && nz >= 0 && nz < CS) continue;
                const nb = this.chunks.get(this.chunkKey(ch.cx + (nx < 0 ? -1 : nx >= CS ? 1 : 0), ch.cz + (nz < 0 ? -1 : nz >= CS ? 1 : 0)));
                if (nb) this._dirty.add(nb);
            }
            return true;
        },

        // Sol le plus haut sous (x, z) en partant de fromY (zones chargées seulement)
        groundAt(x, z, fromY) {
            const ch = this.getChunkAt(Math.floor(x), Math.floor(z));
            if (!ch) return null;
            const lx = Math.floor(x) - ch.cx * CS, lz = Math.floor(z) - ch.cz * CS;
            let y = Math.min(C.Y_MAX, Math.floor(fromY === undefined ? ch.yHi : fromY));
            for (; y >= YMIN; y--) {
                const id = ch.data[idx(lx, y, lz)];
                if (id && B[id].render !== 'torch') return y + 1;
            }
            return null;
        },

        // ---------------- Ciblage précis (parcours de grille DDA) ----------------
        raycast(ox, oy, oz, dx, dy, dz, maxDist) {
            let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
            const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0;
            const sy = dy > 0 ? 1 : dy < 0 ? -1 : 0;
            const sz = dz > 0 ? 1 : dz < 0 ? -1 : 0;
            const tdx = sx ? Math.abs(1 / dx) : Infinity;
            const tdy = sy ? Math.abs(1 / dy) : Infinity;
            const tdz = sz ? Math.abs(1 / dz) : Infinity;
            let tmx = sx > 0 ? (x + 1 - ox) * tdx : sx < 0 ? (ox - x) * tdx : Infinity;
            let tmy = sy > 0 ? (y + 1 - oy) * tdy : sy < 0 ? (oy - y) * tdy : Infinity;
            let tmz = sz > 0 ? (z + 1 - oz) * tdz : sz < 0 ? (oz - z) * tdz : Infinity;
            let nx = 0, ny = 0, nz = 0, t = 0;
            for (let guard = 0; guard < 256; guard++) {
                const id = this.get(x, y, z);
                if (id) return { x, y, z, id, nx, ny, nz, dist: t };
                if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; nx = -sx; ny = 0; nz = 0; }
                else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; nx = 0; ny = -sy; nz = 0; }
                else { z += sz; t = tmz; tmz += tdz; nx = 0; ny = 0; nz = -sz; }
                if (t > maxDist) return null;
            }
            return null;
        },

        // ---------------- Chargement progressif ----------------
        // Charge d'abord les zones proches. budgetMs : temps max par image.
        update(px, pz, budgetMs) {
            const pcx = Math.floor(px / CS), pcz = Math.floor(pz / CS);
            const radius = Math.ceil(this.renderDistance / CS) + 1;
            const limit = Math.floor(C.WORLD_RADIUS / CS);
            const centerKey = pcx + ',' + pcz + ',' + radius;
            if (this._queueCenter !== centerKey) {
                this._queueCenter = centerKey;
                const q = [];
                for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
                    const d2 = dx * dx + dz * dz;
                    if (d2 > radius * radius) continue;
                    const cx = pcx + dx, cz = pcz + dz;
                    if (Math.abs(cx) > limit || Math.abs(cz) > limit) continue;
                    q.push([d2, cx, cz]);
                }
                q.sort((a, b) => a[0] - b[0]);
                this._queue = q;
                // Décharge les zones trop lointaines
                const unloadR2 = (radius + 2) * (radius + 2);
                for (const ch of Array.from(this.chunks.values())) {
                    const ddx = ch.cx - pcx, ddz = ch.cz - pcz;
                    if (ddx * ddx + ddz * ddz > unloadR2) this._unload(ch);
                }
            }
            // Zones modifiées ou en bordure : reconstruites en premier, 2 par image au plus (le chargement ne les bloque pas)
            let rebuilt = 0;
            for (const ch of this._dirty) {
                if (rebuilt >= 2) break;
                this._dirty.delete(ch);
                if (this.chunks.get(this.chunkKey(ch.cx, ch.cz)) === ch) this._buildMesh(ch);
                rebuilt++;
            }
            const t0 = performance.now();
            let loaded = 0;
            while (this._queue.length && performance.now() - t0 < budgetMs) {
                const [, cx, cz] = this._queue.shift();
                if (this.chunks.has(this.chunkKey(cx, cz))) continue;
                this._load(cx, cz);
                loaded++;
            }
            // Visibilité selon la distance d'affichage
            const rd2 = (this.renderDistance + CS) * (this.renderDistance + CS);
            for (const ch of this.chunks.values()) {
                const gx = ch.cx * CS + CS / 2 - px, gz = ch.cz * CS + CS / 2 - pz;
                ch.group.visible = gx * gx + gz * gz < rd2;
            }
            return loaded;
        },

        // Charge immédiatement un carré de zones autour d'un point (démarrage)
        loadAround(x, z, r) {
            const pcx = Math.floor(x / CS), pcz = Math.floor(z / CS);
            for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
                if (!this.chunks.has(this.chunkKey(pcx + dx, pcz + dz))) this._load(pcx + dx, pcz + dz);
            }
            // Les premières zones ont été maillées sans leurs voisines : on les refait
            for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
                const ch = this.chunks.get(this.chunkKey(pcx + dx, pcz + dz));
                if (ch) this._buildMesh(ch);
            }
        },

        pending() { return this._queue.length; },

        _load(cx, cz) {
            const { data, yHi } = this._generate(cx, cz);
            const group = new THREE.Group();
            group.position.set(cx * CS, 0, cz * CS);
            this.scene.add(group);
            const ch = { cx, cz, data, yHi, group, meshes: [], torches: [] };
            this.chunks.set(this.chunkKey(cx, cz), ch);
            // Les voisines déjà chargées remettent leurs faces de bordure à jour
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nb = this.chunks.get(this.chunkKey(cx + dx, cz + dz)); if (nb) this._dirty.add(nb); }
            this._buildMesh(ch);
            if (LM.decor) LM.decor.onChunk(ch, 'load');
            return ch;
        },

        _unload(ch) {
            for (const m of ch.meshes) { ch.group.remove(m); m.geometry.dispose(); }
            ch.meshes.length = 0;
            this.scene.remove(ch.group);
            this.chunks.delete(this.chunkKey(ch.cx, ch.cz));
            this._dirty.delete(ch);
            if (LM.decor) LM.decor.onChunk(ch, 'unload');
        },

        // ---------------- Maillage : faces visibles + ombrage aux coins ----------------
        _buildMesh(ch) {
            for (const m of ch.meshes) { ch.group.remove(m); m.geometry.dispose(); }
            ch.meshes.length = 0;
            ch.torches = [];
            const builders = { opaque: new MeshBuilder(), cutout: new MeshBuilder(), glass: new MeshBuilder(), torch: new MeshBuilder() };
            const data = ch.data;
            const bx = ch.cx * CS, bz = ch.cz * CS;
            const self = this;
            const getN = (lx, y, lz) => {
                if (y < YMIN || y > C.Y_MAX) return 0;
                if (lx >= 0 && lx < CS && lz >= 0 && lz < CS) return data[idx(lx, y, lz)];
                return self._getForMesh(bx + lx, y, bz + lz);
            };
            const opaqueN = (lx, y, lz) => { const id = getN(lx, y, lz); return id && B[id].render === 'opaque' ? 1 : 0; };
            const yTop = Math.min(C.Y_MAX, ch.yHi + 1);
            const ao = [0, 0, 0, 0];
            for (let y = YMIN; y <= yTop; y++) {
                const yOff = (y - YMIN) * LAYER;
                for (let lz = 0; lz < CS; lz++) {
                    for (let lx = 0; lx < CS; lx++) {
                        const id = data[yOff + lz * CS + lx];
                        if (!id) continue;
                        const def = B[id];
                        const r = def.render;
                        if (r === 'shape') {       // 3.3 : porte, escalier, lit
                            for (const b of LM.blockShape(def)) builders.cutout.box(lx, y, lz, b, def);
                            continue;
                        }
                        if (r === 'torch') {
                            ch.torches.push([bx + lx, y, bz + lz]);
                            builders.torch.cross(lx, y, lz, LM.tex.uv('torch'));
                            continue;
                        }
                        for (let f = 0; f < 6; f++) {
                            const F = FACES[f];
                            const nId = getN(lx + F.n[0], y + F.n[1], lz + F.n[2]);
                            if (r !== 'torch' && nId) {
                                const nr = B[nId].render;
                                if (nr === 'opaque') continue;
                                if (nr === r) continue;
                            }
                            let aoArr = null;
                            if (r === 'opaque' || r === 'cutout') {
                                const a = F.axis, u = (a + 1) % 3, v = (a + 2) % 3;
                                const p = [lx + F.n[0], y + F.n[1], lz + F.n[2]];
                                for (let i = 0; i < 4; i++) {
                                    const c = F.c[i];
                                    const du = c[u] ? 1 : -1, dv = c[v] ? 1 : -1;
                                    const s1p = p.slice(); s1p[u] += du;
                                    const s2p = p.slice(); s2p[v] += dv;
                                    const cp = p.slice(); cp[u] += du; cp[v] += dv;
                                    const s1 = opaqueN(s1p[0], s1p[1], s1p[2]);
                                    const s2 = opaqueN(s2p[0], s2p[1], s2p[2]);
                                    const cc = opaqueN(cp[0], cp[1], cp[2]);
                                    ao[i] = (s1 && s2) ? 0 : 3 - (s1 + s2 + cc);
                                }
                                aoArr = ao;
                            }
                            builders[r].face(lx, y, lz, F, LM.tex.uv(tileFor(def, F.tile)), aoArr, 1);
                        }
                    }
                }
            }
            for (const kind of ['opaque', 'cutout', 'glass', 'torch']) {
                const g = builders[kind].geometry();
                if (!g) continue;
                const mesh = new THREE.Mesh(g, this.materials[kind]);
                mesh.matrixAutoUpdate = false;
                mesh.updateMatrix();
                if (kind === 'glass') mesh.renderOrder = 2;
                ch.group.add(mesh);
                ch.meshes.push(mesh);
            }
        },

        // Toutes les torches des zones chargées (pour l'éclairage)
        allTorches() {
            const out = [];
            for (const ch of this.chunks.values()) for (const t of ch.torches) out.push(t);
            return out;
        },
    };
})();
