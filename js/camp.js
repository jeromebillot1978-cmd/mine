// =============================================================
// LorenMine 2.2 — CAMP DE BASE et MINERAIDEX
//
// État sauvegardé (mode Survival, dans la sauvegarde de la partie) :
//   camp               : { v, built }               — nombre total de constructions
//   buildings          : { house, forge, warehouse, watchtower, lab } — niveaux 0 à 10
//   mineraiDex         : { coal: { n, minY, maxY, t } … }  — minerais découverts
//   collectionProgress : { pct, rewards: [25, 50…], title }
// Une ancienne sauvegarde n'a aucune de ces clés : tout part de zéro, sauf le Mineraidex
// qui est rempli à partir de stats.oreFound et du sac (le joueur garde ses découvertes).
// =============================================================
window.LM = window.LM || {};

LM.camp = {
    // ---------------- État ----------------
    defaults() {
        const b = {};
        for (const k of LM.BUILDING_KEYS) b[k] = 0;
        return { camp: { v: 1, built: 0 }, buildings: b, mineraiDex: {}, collectionProgress: { pct: 0, rewards: [], title: false } };
    },
    // Lecture d'une sauvegarde (valeurs vérifiées une par une, les clés inconnues sont ignorées)
    load(g, d) {
        const D = this.defaults();
        const num = (v, def) => (typeof v === 'number' && Number.isFinite(v) ? v : def);
        g.camp = D.camp; g.buildings = D.buildings; g.mineraiDex = {}; g.collectionProgress = D.collectionProgress;
        if (!d) return;
        if (d.camp && typeof d.camp === 'object') g.camp.built = Math.max(0, Math.floor(num(d.camp.built, 0)));
        if (d.buildings && typeof d.buildings === 'object') {
            for (const k of LM.BUILDING_KEYS) g.buildings[k] = Math.max(0, Math.min(LM.CAMP_MAX, Math.floor(num(d.buildings[k], 0))));
        }
        if (d.mineraiDex && typeof d.mineraiDex === 'object') {
            for (const k of LM.ORE_KEYS) {
                const e = d.mineraiDex[k];
                if (!e || typeof e !== 'object') continue;
                g.mineraiDex[k] = { n: Math.max(0, Math.floor(num(e.n, 0))), minY: num(e.minY, null), maxY: num(e.maxY, null), t: num(e.t, 0) };
            }
        }
        if (d.collectionProgress && typeof d.collectionProgress === 'object') {
            const c = d.collectionProgress;
            g.collectionProgress.rewards = Array.isArray(c.rewards) ? c.rewards.filter(p => LM.DEX_REWARDS.some(r => r.pct === p)) : [];
            g.collectionProgress.title = !!c.title;
        }
    },
    // Ancienne sauvegarde : les minerais déjà trouvés ou dans le sac entrent dans le Mineraidex
    backfill(g) {
        const found = (g.stats && g.stats.oreFound) || {};
        for (const k of LM.ORE_KEYS) {
            const n = Math.max(found[k] || 0, g.inv[k] || 0);
            if (n > 0 && !g.mineraiDex[k]) g.mineraiDex[k] = { n, minY: null, maxY: null, t: 0 };
            else if (g.mineraiDex[k] && found[k] > g.mineraiDex[k].n) g.mineraiDex[k].n = found[k];
        }
        // Récompenses déjà méritées : accordées sans animation
        const pct = this.collectionPct(g);
        g.collectionProgress.pct = pct;
        for (const r of LM.DEX_REWARDS) if (pct >= r.pct && !g.collectionProgress.rewards.includes(r.pct)) {
            g.collectionProgress.rewards.push(r.pct);
            if (r.id === 'title') g.collectionProgress.title = true;
        }
    },
    serialize(g) {
        return { camp: g.camp, buildings: g.buildings, mineraiDex: g.mineraiDex, collectionProgress: g.collectionProgress };
    },

    level(k) { const g = LM.game; return (g.buildings && g.buildings[k]) || 0; },

    // ---------------- Coûts ----------------
    // Pièces : base × croissance^(niveau-1). Minerais : le minerai du palier (niveaux 1-3, 4-6, 7-9, 10)
    // en quantité croissante, plus un peu du minerai du palier précédent.
    cost(k, L) {
        const B = LM.BUILDINGS[k];
        const tier = Math.min(3, Math.floor((L - 1) / 3));
        const step = L === 10 ? 1 : 1 + (L - 1) % 3;
        const ores = [];
        const [main, n] = B.ores[tier];
        ores.push([main, n * step + (L === 10 ? n : 0)]);
        if (tier > 0) { const [prev, pn] = B.ores[tier - 1]; ores.push([prev, pn * (tier + 1)]); }
        const c = { coins: Math.round(B.coins * Math.pow(B.growth, L - 1) / 5) * 5, ores };
        return LM.tutorial ? LM.tutorial.tweakCost(k, L, c) : c;      // 2.6 : abri du tutoriel sans minerais
    },
    canAfford(c) {
        const g = LM.game;
        if (g.coins < c.coins) return false;
        return c.ores.every(([k, n]) => (g.inv[k] || 0) >= n);
    },
    upgrade(k) {
        const g = LM.game;
        if (g.mode !== 'survival' || !LM.BUILDINGS[k]) return false;
        const L = this.level(k) + 1;
        if (L > LM.CAMP_MAX) return false;
        const c = this.cost(k, L);
        if (!this.canAfford(c)) { LM.audio.play('deny'); LM.ui.toast(LM.t('camp.missing'), 'warn'); return false; }
        g.coins -= c.coins;
        for (const [o, n] of c.ores) { g.inv[o] -= n; if (g.inv[o] <= 0) delete g.inv[o]; }
        g.buildings[k] = L;
        g.camp.built++;
        LM.ui.updateCoins(g.coins);
        if (k === 'house') g.health = Math.min(g.maxHealth(), g.health + LM.CAMP_FX.houseHealth);
        this.applyEffects();
        this._refreshBuilding(k, true);
        if (LM.tutorial) LM.tutorial.onEvent('camp', k);
        LM.audio.play('place'); setTimeout(() => LM.audio.play('quest'), 350);
        LM.ui.toast(LM.t(L === 1 ? 'camp.built' : 'camp.upgraded', { b: LM.t('camp.b.' + k), n: L }), 'gold');
        LM.platform.track('camp_upgrade', { building: k, level: L });
        g._refreshHud();
        g.saveGame();
        return true;
        LM.ranks && LM.ranks.check();   // 3.20 : le camp compte dans le rang global
    },

    // ---------------- Effets ----------------
    healthBonus() { return this.level('house') * LM.CAMP_FX.houseHealth; },
    packBonus() { return this.level('warehouse') * LM.CAMP_FX.warehouseSlots; },
    discount() { return this.level('forge') * LM.CAMP_FX.forgeDiscount; },
    price(p) { return Math.max(1, Math.round(p * (1 - this.discount()))); },
    hasReward(id) {
        const g = LM.game, r = LM.DEX_REWARDS.find(x => x.id === id);
        return !!(r && g.collectionProgress && g.collectionProgress.rewards.includes(r.pct));
    },
    speedMul() {
        let m = 1 + this.level('forge') * LM.CAMP_FX.forgeSpeed;
        if (this.hasReward('speed')) m *= 1.10;
        if (this.level('lab') >= LM.CAMP_FX.labPassives[2]) m *= 1.10;
        return m;
    },
    coinMul() {
        let m = 1;
        if (this.hasReward('coins')) m *= 1.05;
        if (this.level('lab') >= LM.CAMP_FX.labPassives[1]) m *= 1.05;
        return m;
    },
    regenMul() { return this.level('lab') >= LM.CAMP_FX.labPassives[0] ? 0.6 : 1; },
    rareChance() { return this.level('lab') * LM.CAMP_FX.labRareChance; },
    applyEffects() {
        if (LM.entities) LM.entities.maxNpcs = 2 + Math.floor(this.level('house') / LM.CAMP_FX.houseNpcEvery);
    },

    // Appelé quand un bloc est cassé (mode Survival) — renvoie le minerai bonus éventuel
    onBreak(def, y) {
        LM.sidequests && LM.sidequests.onBreak(def);   // 3.19 : quêtes de récolte
        const g = LM.game;
        let bonus = null;
        if (def.ore) {
            const key = def.drop || def.key;
            this.discover(key, y);
            // Récompense 75 % : +15 % de minerais rares (un exemplaire en plus)
            const luck = (this.hasReward('rare') ? 0.15 : 0) + (LM.missions ? LM.missions.luck() : 0);     // + Amulette de chance
            if (luck && LM.DEX[key] && LM.DEX[key].rarity !== 'common' && Math.random() < luck) bonus = key;
        } else if (def.key === 'stone' || def.key === 'obsidian' || def.key === 'basalt' || def.key === 'rock') {
            // Laboratoire : chance de trouver un minerai rare de la couche en cassant la roche
            if (Math.random() < this.rareChance()) {
                const opts = LM.ORE_GEN.filter(o => y <= o.maxY && y >= (o.minY === undefined ? -Infinity : o.minY))
                    .map(o => LM.BLOCKS[LM.BLOCK_ID[o.block]]).map(b => b.drop || b.key)
                    .filter(k => LM.DEX[k] && LM.DEX[k].rarity !== 'common');
                if (opts.length) { bonus = opts[Math.floor(Math.random() * opts.length)]; this.discover(bonus, y); }
            }
        }
        if (bonus) {
            const got = g.addItem(bonus, 1);
            if (got) { g._floatText('+1 ' + LM.t('item.' + bonus) + ' ★', 'loot'); }
        }
    },

    // ---------------- Mineraidex ----------------
    discover(key, y) {
        const g = LM.game;
        if (!LM.DEX[key] || !g.mineraiDex) return;
        let e = g.mineraiDex[key];
        const isNew = !e;
        if (!e) e = g.mineraiDex[key] = { n: 0, minY: y, maxY: y, t: Date.now() };
        e.n++;
        if (typeof y === 'number') { e.minY = e.minY === null ? y : Math.min(e.minY, y); e.maxY = e.maxY === null ? y : Math.max(e.maxY, y); }
        if (isNew) {
            LM.ui.toast(LM.t('dex.new', { ore: LM.t('item.' + key), r: LM.t('rarity.' + LM.DEX[key].rarity) }), 'gold');
            LM.platform.track('dex_discover', { ore: key, total: this.discovered(g) });
            this._checkRewards();
            if (LM.ui.isOpen('panel-camp')) LM.ui.renderCamp();
        }
    },
    discovered(g) { return LM.ORE_KEYS.filter(k => g.mineraiDex && g.mineraiDex[k] && g.mineraiDex[k].n > 0).length; },
    collectionPct(g) { return Math.round(this.discovered(g) / LM.ORE_KEYS.length * 100); },
    _checkRewards() {
        const g = LM.game, cp = g.collectionProgress;
        const pct = this.collectionPct(g);
        cp.pct = pct;
        for (const r of LM.DEX_REWARDS) {
            if (pct < r.pct || cp.rewards.includes(r.pct)) continue;
            cp.rewards.push(r.pct);
            if (r.id === 'title') cp.title = true;
            LM.platform.track('dex_reward', { pct: r.pct });
            LM.ui.showDexReward(r);
        }
        g.saveGame();
    },

    // ---------------- Tour de guet : flèche vers le minerai rare le plus proche ----------------
    // Niveaux 1-3 : rares ; 4-6 : + épiques ; 7-10 : + légendaires. Rayon 10 + 3 par niveau.
    _scanT: 0,
    update(dt) {
        const g = LM.game, el = document.getElementById('rare-arrow');
        const L = this.level('watchtower');
        if (!el) return;
        if (!L || g.mode !== 'survival' || g.dead) { el.hidden = true; this._target = null; this._updateBuildings(dt); return; }
        this._scanT -= dt;
        if (this._scanT <= 0) { this._scanT = 1.5; this._scan(L); }
        const t = this._target, P = LM.player;
        if (t && LM.world.get(t.x, t.y, t.z) !== t.id) { this._target = null; this._scanT = 0; }
        if (!this._target) el.hidden = true;
        else {
            el.hidden = false;
            const target = Math.atan2(-(t.x + 0.5 - P.pos.x), -(t.z + 0.5 - P.pos.z));
            document.getElementById('rare-arrow-ico').style.transform = 'rotate(' + (-(target - P.yaw)) + 'rad)';
            const d = Math.round(Math.hypot(t.x + 0.5 - P.pos.x, t.y + 0.5 - P.pos.y, t.z + 0.5 - P.pos.z));
            const txt = LM.t('item.' + t.key) + ' · ' + d + ' m' + (t.y < P.pos.y - 3 ? ' · ' + LM.t('arrow.below') : t.y > P.pos.y + 4 ? ' · ' + LM.t('arrow.above') : '');
            if (el._txt !== txt) { el._txt = txt; document.getElementById('rare-arrow-txt').textContent = txt; }
            el.style.setProperty('--rc', LM.RARITY_COLORS[LM.DEX[t.key].rarity]);
        }
        this._updateBuildings(dt);
    },
    _scan(L) {
        const P = LM.player, W = LM.world;
        const allowed = ['rare'];
        if (L >= 4) allowed.push('epic');
        if (L >= 7) allowed.push('legendary');
        const rank = { rare: 1, epic: 2, legendary: 3 };
        const ids = new Map();
        for (const k of LM.ORE_KEYS) {
            const dx = LM.DEX[k];
            if (!dx || !allowed.includes(dx.rarity)) continue;
            ids.set(LM.BLOCK_ID[dx.ore], { key: k, rank: rank[dx.rarity] });
        }
        const R = LM.CAMP_FX.towerRadius[0] + LM.CAMP_FX.towerRadius[1] * L;
        const px = Math.floor(P.pos.x), py = Math.floor(P.pos.y), pz = Math.floor(P.pos.z);
        let best = null, bestScore = -Infinity;
        // Les filons font au moins 2 blocs : un pas de 2 suffit (8 fois moins de lectures)
        for (let dy = -R; dy <= R; dy += 2) for (let dx = -R; dx <= R; dx += 2) for (let dz = -R; dz <= R; dz += 2) {
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > R * R) continue;
            const id = W.get(px + dx, py + dy, pz + dz);
            const o = id && ids.get(id);
            if (!o) continue;
            const score = o.rank * 10000 - d2;
            if (score > bestScore) { bestScore = score; best = { x: px + dx, y: py + dy, z: pz + dz, id, key: o.key }; }
        }
        this._target = best;
    },

    // ---------------- Bâtiments 3D autour du comptoir ----------------
    _groups: {},
    _anim: [],
    _colliders: [],
    buildScene(scene) {
        this.scene = scene;
        for (const k in this._groups) scene.remove(this._groups[k]);
        this._groups = {}; this._anim = []; this._colliders = [];
        if (LM.game.mode !== 'survival' || !LM.world.base) return;
        for (const k of LM.BUILDING_KEYS) this._refreshBuilding(k, false);
    },
    _mat(c, extra) {
        this._mats = this._mats || {};
        const key = c + JSON.stringify(extra || {});
        return this._mats[key] || (this._mats[key] = extra && extra.basic ? new THREE.MeshBasicMaterial({ color: c }) : new THREE.MeshLambertMaterial(Object.assign({ color: c }, extra || {})));
    },
    _refreshBuilding(k, animate) {
        if (!this.scene || LM.game.mode !== 'survival' || !LM.world.base) return;
        const old = this._groups[k];
        if (old) this.scene.remove(old);
        const L = this.level(k), B = LM.BUILDINGS[k];
        const x = LM.world.base.x + B.pos[0] + 0.5, z = LM.world.base.z + B.pos[1] + 0.5;
        const y = LM.world.surfaceHeight(Math.floor(x), Math.floor(z)) + 1;
        const g = this._model(k, L);
        g.position.set(x, y, z);
        g.rotation.y = Math.atan2(-(B.pos[0]), -(B.pos[1]));     // la façade regarde le comptoir
        this.scene.add(g);
        this._groups[k] = g;
        this._colliders = this._colliders.filter(c => c.k !== k);
        if (L > 0) this._colliders.push({ k, x, z, r: 2 + L * 0.13 });
        if (animate) {
            g.scale.setScalar(0.01);
            this._anim.push({ g, t: 0, k });
            if (LM.decor && LM.decor.puff) LM.decor.puff(x, y, z, 26);
        }
    },
    // Modèle d'un bâtiment selon son niveau (L = 0 : simple terrain balisé)
    _model(k, L) {
        const G = new THREE.Group();
        const M = (c, e) => this._mat(c, e);
        const box = (w, h, d, c, x, y, z, e) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(c, e)); m.position.set(x, y + h / 2, z); G.add(m); return m; };
        const roof = (w, h, c, y) => { const m = new THREE.Mesh(new THREE.ConeGeometry(w * 0.75, h, 4), M(c)); m.rotation.y = Math.PI / 4; m.position.y = y + h / 2; G.add(m); return m; };
        if (L === 0) {     // emplacement : piquets + panneau
            for (const [px, pz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) box(0.12, 0.6, 0.12, 0x8a6a42, px, 0, pz);
            box(0.1, 1, 0.1, 0x6b4a2b, 0, 0, 1.3); box(0.9, 0.5, 0.06, 0xc49a5a, 0, 0.75, 1.3);
            this._merge(G);
            G.scale.setScalar(1.3); G.userData.s = 1.3;
            return G;
        }
        const tier = L >= 10 ? 3 : L >= 7 ? 2 : L >= 4 ? 1 : 0;
        const s = 1.35 + L * 0.05;          // les bâtiments grandissent à chaque niveau
        const gold = 0xffc233;
        switch (k) {
            case 'house': {
                const w = 2.4 + tier * 0.5, h = 1.8 + tier * 0.35;
                box(w, h, w, tier >= 2 ? 0xd9c7a3 : 0xc19a5b, 0, 0, 0);
                box(0.6, 1.1, 0.05, 0x5a3c1e, 0, 0, w / 2 + 0.02);
                box(0.45, 0.45, 0.05, 0x9fd8ff, -w / 4 - 0.1, h * 0.5, w / 2 + 0.02, { emissive: 0x223344 });
                box(0.45, 0.45, 0.05, 0x9fd8ff, w / 4 + 0.1, h * 0.5, w / 2 + 0.02, { emissive: 0x223344 });
                roof(w * 1.15, 1.2 + tier * 0.25, tier >= 3 ? 0x2f5fa8 : 0xb03a2e, h);
                if (tier >= 1) box(0.4, 1.2, 0.4, 0x8a8a86, w / 3, h, -w / 4);
                if (tier >= 2) { box(w * 0.9, 0.12, 0.9, 0x8a6a42, 0, 0, w / 2 + 0.5); box(0.12, 1.1, 0.12, 0x6b4a2b, -w * 0.42, 0, w / 2 + 0.9); box(0.12, 1.1, 0.12, 0x6b4a2b, w * 0.42, 0, w / 2 + 0.9); }
                if (tier >= 3) box(w + 0.1, 0.12, w + 0.1, gold, 0, h - 0.06, 0, { emissive: 0x553300 });
                this._smoke(k, tier >= 1 ? [w / 3, h + 1.25, -w / 4] : null);
                break;
            }
            case 'forge': {
                const w = 2.6 + tier * 0.4;
                box(w, 0.4, w, 0x77777a, 0, 0, 0);
                box(w * 0.55, 1.3 + tier * 0.2, w * 0.5, 0x5d5d60, -w * 0.18, 0.4, -w * 0.15);
                box(0.5, 0.35, 0.05, 0xff7a1a, -w * 0.18, 0.6, w * 0.1 + 0.03, { basic: true });      // foyer
                box(0.35, 1.4 + tier * 0.4, 0.35, 0x4a4a4d, -w * 0.18, 1.7 + tier * 0.2, -w * 0.25);    // cheminée
                box(0.7, 0.25, 0.3, 0x2f2f33, w * 0.25, 0.75, w * 0.2); box(0.3, 0.35, 0.25, 0x2f2f33, w * 0.25, 0.4, w * 0.2);   // enclume
                for (let i = 0; i < 4; i++) { box(0.12, 1.6 + tier * 0.2, 0.12, 0x6b4a2b, (i % 2 ? 1 : -1) * w * 0.45, 0.4, (i < 2 ? 1 : -1) * w * 0.45); }
                const r = box(w * 1.05, 0.12, w * 1.05, tier >= 3 ? gold : 0x8a5a3a, 0, 2 + tier * 0.2, 0); r.rotation.z = 0.08;
                this._smoke(k, [-w * 0.18, 3.1 + tier * 0.6, -w * 0.25]);
                break;
            }
            case 'warehouse': {
                const w = 3 + tier * 0.6, d = 2.2 + tier * 0.3, h = 1.7 + tier * 0.3;
                box(w, h, d, 0x9b7347, 0, 0, 0);
                for (let i = -1; i <= 1; i += 2) box(0.12, h, 0.08, 0x6b4a2b, i * w / 4, 0, d / 2 + 0.03);
                box(1, 1.2, 0.05, 0x5a3c1e, 0, 0, d / 2 + 0.03);
                // toit à deux pans
                for (const sgn of [-1, 1]) {
                    const pan = box(w + 0.3, 0.12, d * 0.62, tier >= 3 ? gold : 0x7a4a2a, 0, h + d * 0.17, sgn * d * 0.24);
                    pan.rotation.x = sgn * 0.62;
                }
                box(0.12, d * 0.34, d * 0.9, 0x6b4a2b, -w / 2, h, 0); box(0.12, d * 0.34, d * 0.9, 0x6b4a2b, w / 2, h, 0);
                const crates = Math.min(9, 1 + L);
                for (let i = 0; i < crates; i++) box(0.55, 0.55, 0.55, 0xb8894f, -w / 2 - 0.5 + (i % 3) * 0.6 - 0.2, Math.floor(i / 3) * 0.56, d / 2 + 0.6 - Math.floor(i / 6) * 0.6);
                break;
            }
            case 'watchtower': {
                const H = 3 + L * 0.55;
                for (const [px, pz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) box(0.16, H, 0.16, 0x6b4a2b, px, 0, pz);
                for (let y = 1; y < H; y += 1.4) { box(1.7, 0.08, 0.08, 0x8a6a42, 0, y, 0.8); box(1.7, 0.08, 0.08, 0x8a6a42, 0, y, -0.8); }
                box(2.2, 0.15, 2.2, 0x9b7347, 0, H, 0);
                for (const [px, pz, w, d] of [[0, 1.05, 2.2, 0.1], [0, -1.05, 2.2, 0.1], [1.05, 0, 0.1, 2.2], [-1.05, 0, 0.1, 2.2]]) box(w, 0.5, d, 0x8a6a42, px, H + 0.15, pz);
                roof(2.6, 1.1, tier >= 3 ? gold : 0x8a3a2a, H + 1.4);
                for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(0.1, 1.4, 0.1, 0x6b4a2b, px, H + 0.1, pz);
                const lamp = box(0.35, 0.35, 0.35, tier >= 2 ? 0x8af0ff : 0xffd27a, 0, H + 0.4, 0, { basic: true });
                this._beacon = lamp;
                break;
            }
            case 'lab': {
                const w = 2.6 + tier * 0.4;
                box(w, 1.6, w, 0xe4e1d8, 0, 0, 0);
                box(w + 0.15, 0.15, w + 0.15, 0x8a8a86, 0, 1.6, 0);
                const dome = new THREE.Mesh(new THREE.SphereGeometry(w * 0.42, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
                    new THREE.MeshLambertMaterial({ color: 0x8fe6ff, transparent: true, opacity: 0.55, emissive: 0x0d4050 }));
                dome.position.y = 1.75; G.add(dome);
                box(0.7, 1.1, 0.05, 0x3b4f6e, 0, 0, w / 2 + 0.02);
                const flask = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), M(tier >= 2 ? 0xc77dff : 0x6dff9e, { basic: true }));
                flask.position.y = 2.1; flask.userData.spin = true; G.add(flask);
                if (tier >= 1) box(0.25, 1.2 + tier * 0.3, 0.25, 0x8a8a86, w * 0.4, 1.6, -w * 0.4);
                if (tier >= 3) { const ring = new THREE.Mesh(new THREE.TorusGeometry(w * 0.5, 0.06, 6, 20), M(gold, { basic: true })); ring.rotation.x = Math.PI / 2; ring.position.y = 2.6; G.add(ring); }
                break;
            }
        }
        this._merge(G);                     // une seule géométrie par matériau : moins d'appels de rendu
        G.scale.setScalar(s);
        G.userData.s = s;
        // Petit panneau du niveau (étoiles dorées au niveau 10)
        if (L >= 10) { const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.25, 0), M(gold, { basic: true })); st.position.y = 5.2; st.userData.spin = true; G.add(st); }
        return G;
    },
    // Fusionne les pièces d'un bâtiment qui partagent un matériau (les pièces animées restent à part)
    _merge(G) {
        const byMat = new Map();
        for (const m of G.children.slice()) {
            if (!m.isMesh || m.userData.spin || m.material.transparent) continue;
            if (!byMat.has(m.material)) byMat.set(m.material, []);
            byMat.get(m.material).push(m);
        }
        for (const [mat, list] of byMat) {
            if (list.length < 2) continue;
            const pos = [], nor = [];
            for (const m of list) {
                m.updateMatrix();
                const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry).clone();
                g.applyMatrix4(m.matrix);
                pos.push(g.attributes.position.array); nor.push(g.attributes.normal.array);
                G.remove(m);
                m.geometry.dispose(); g.dispose();
            }
            const cat = (arrs) => { const n = arrs.reduce((a, b) => a + b.length, 0), out = new Float32Array(n); let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; } return out; };
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(cat(pos), 3));
            geo.setAttribute('normal', new THREE.BufferAttribute(cat(nor), 3));
            G.add(new THREE.Mesh(geo, mat));
        }
    },
    _smokePts: {},
    _smoke(k, local) { this._smokePts[k] = local; },
    // Cheminées : positions dans le monde (lues par l'ambiance pour faire monter la fumée)
    smokeSources() {
        const out = [];
        for (const k in this._smokePts) {
            const p = this._smokePts[k], g = this._groups[k];
            if (!p || !g || !this.level(k)) continue;
            const v = new THREE.Vector3(p[0], p[1], p[2]).multiplyScalar(g.userData.s || 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y).add(g.position);
            out.push(v.x, v.y, v.z);
        }
        return out;
    },
    _updateBuildings(dt) {
        // Animation de construction : le bâtiment pousse avec un petit rebond
        for (let i = this._anim.length - 1; i >= 0; i--) {
            const a = this._anim[i];
            a.t += dt / 0.9;
            const t = Math.min(1, a.t);
            const e = 1 + 1.7 * Math.pow(t - 1, 3) + 0.7 * Math.pow(t - 1, 2);
            a.g.scale.setScalar((a.g.userData.s || 1) * Math.max(0.01, e));
            if (t >= 1) { a.g.scale.setScalar(a.g.userData.s || 1); this._anim.splice(i, 1); }
        }
        for (const k in this._groups) for (const c of this._groups[k].children) if (c.userData.spin) c.rotation.y += dt * 1.5;
        // Les bâtiments sont solides : le joueur est repoussé hors de leur emprise
        const P = LM.player.pos;
        for (const c of this._colliders) {
            const dx = P.x - c.x, dz = P.z - c.z, d = Math.hypot(dx, dz);
            if (d < c.r && d > 0.001 && P.y < LM.world.surfaceHeight(Math.floor(c.x), Math.floor(c.z)) + 6) { P.x = c.x + dx / d * c.r; P.z = c.z + dz / d * c.r; }
        }
    },
};
