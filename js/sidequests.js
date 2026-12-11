// =============================================================
// QUÊTES COURTES (3.19) — toujours trois objectifs en cours
//
// Cinq familles : récolte, exploration, découverte, faune, événements.
// Chacune se termine en quelques minutes et rapporte des pièces et des Éclats,
// la monnaie des talents permanents. Dès qu'une quête est rendue, une autre
// prend sa place : le joueur a toujours quelque chose à faire.
//
// Sauvegarde : une seule clé ajoutée, `sideq` (les trois quêtes en cours et
// leur avancement). Une sauvegarde ancienne repart simplement sur un tirage neuf.
// =============================================================
'use strict';

LM.SIDEQ = [
    // --- récolte ---
    { id: 'sq_ore', fam: 'harvest', goal: 18, coins: 45, shards: 2 },
    { id: 'sq_wood', fam: 'harvest', goal: 14, coins: 30, shards: 1 },
    { id: 'sq_stone', fam: 'harvest', goal: 40, coins: 30, shards: 1 },
    { id: 'sq_deep_ore', fam: 'harvest', goal: 6, coins: 60, shards: 2 },
    // --- exploration ---
    { id: 'sq_far', fam: 'explore', goal: 140, coins: 40, shards: 2 },
    { id: 'sq_deep', fam: 'explore', goal: 1, coins: 50, shards: 2 },
    { id: 'sq_lake', fam: 'explore', goal: 1, coins: 35, shards: 1 },
    { id: 'sq_biomes', fam: 'explore', goal: 3, coins: 55, shards: 2 },
    // --- découverte ---
    { id: 'sq_poi', fam: 'discover', goal: 2, coins: 45, shards: 2 },
    { id: 'sq_chest', fam: 'discover', goal: 2, coins: 40, shards: 1 },
    { id: 'sq_rare', fam: 'discover', goal: 1, coins: 110, shards: 5 },
    // --- faune ---
    { id: 'sq_rabbit', fam: 'fauna', goal: 3, coins: 25, shards: 1 },
    { id: 'sq_crow', fam: 'fauna', goal: 2, coins: 30, shards: 1 },
    { id: 'sq_fish', fam: 'fauna', goal: 4, coins: 30, shards: 1 },
    { id: 'sq_deer', fam: 'fauna', goal: 1, coins: 120, shards: 5 },
    // --- événements ---
    { id: 'sq_wonder', fam: 'event', goal: 1, coins: 60, shards: 3 },
    { id: 'sq_vein', fam: 'event', goal: 1, coins: 70, shards: 3 },
];

LM.sidequests = {
    SLOTS: 3,

    defaults() { return { sideq: null }; },

    load(g, d) {
        const s = d && d.sideq;
        let list = [];
        if (s && Array.isArray(s.list)) {
            list = s.list.slice(0, this.SLOTS)
                .map(q => ({ id: String(q.id || ''), p: Math.max(0, Math.floor(+q.p || 0)) }))
                .filter(q => LM.SIDEQ.some(d2 => d2.id === q.id));
        }
        g.sideq = { list, done: Math.max(0, Math.floor(+((s && s.done) || 0))) };
        this._fill(g);
    },
    serialize(g) { return { sideq: g.sideq }; },

    _fill(g) {
        if (!g.sideq) g.sideq = { list: [], done: 0 };
        const pris = new Set(g.sideq.list.map(q => q.id));
        let garde = 0;
        while (g.sideq.list.length < this.SLOTS && garde++ < 40) {
            // on évite deux quêtes de la même famille en même temps : la variété fait l'intérêt
            const fams = new Set(g.sideq.list.map(q => this.def(q.id).fam));
            const libres = LM.SIDEQ.filter(d => !pris.has(d.id) && !fams.has(d.fam));
            const pool = libres.length ? libres : LM.SIDEQ.filter(d => !pris.has(d.id));
            if (!pool.length) break;
            const d = pool[Math.floor(Math.random() * pool.length)];
            pris.add(d.id);
            g.sideq.list.push({ id: d.id, p: 0 });
        }
    },

    def(id) { return LM.SIDEQ.find(d => d.id === id) || LM.SIDEQ[0]; },
    list() { const g = LM.game; return (g.sideq && g.sideq.list) || []; },

    // ---- avancement : une seule porte d'entrée, appelée par les hooks du jeu ----
    bump(id, n) {
        const g = LM.game;
        if (g.mode !== 'survival' || !g.sideq) return;
        const q = g.sideq.list.find(x => x.id === id);
        if (!q) return;
        const d = this.def(id);
        if (q.p >= d.goal) return;
        q.p = Math.min(d.goal, q.p + (n || 1));
        if (q.p >= d.goal) this._done(q, d);
        else if (LM.ui.renderCamp) LM.ui.renderCamp();
    },
    // Version « valeur absolue » : pour les quêtes de distance ou de profondeur
    reach(id, v) {
        const g = LM.game;
        if (g.mode !== 'survival' || !g.sideq) return;
        const q = g.sideq.list.find(x => x.id === id);
        if (!q) return;
        const d = this.def(id);
        if (v <= q.p) return;
        q.p = Math.min(d.goal, Math.floor(v));
        if (q.p >= d.goal) this._done(q, d);
    },

    _done(q, d) {
        const g = LM.game;
        g.sideq.done = (g.sideq.done || 0) + 1;
        g.addCoins ? g.addCoins(d.coins) : (g.coins += d.coins);
        LM.ui.toast(LM.t('sideq.done', { name: LM.t('sideq.' + d.id), c: d.coins }), 'gold');
        LM.talents.give(d.shards);
        // la quête rendue laisse la place à une autre
        g.sideq.list = g.sideq.list.filter(x => x !== q);
        this._fill(g);
        if (LM.ui.renderCamp) LM.ui.renderCamp();
        g.saveAll && g.saveAll();
    },

    // ---- hooks appelés par le jeu ----
    onBreak(def) {
        if (!def) return;
        const k = def.key || '';
        if (k.endsWith('_ore')) {
            this.bump('sq_ore');
            if (LM.player.pos.y - LM.world.heightOffset < -20) this.bump('sq_deep_ore');
        }
        if (k === 'oak_wood') this.bump('sq_wood');
        if (k === 'stone' || k === 'rock') this.bump('sq_stone');
    },
    onChest() { this.bump('sq_chest'); },
    onWonder(key) { this.bump('sq_wonder'); if (key === 'vein') this.bump('sq_vein'); },
    onAnimal(kind) {
        const m = { rabbit: 'sq_rabbit', crow: 'sq_crow', fish: 'sq_fish', deer: 'sq_deer' };
        if (m[kind]) this.bump(m[kind]);
        LM.ranks && LM.ranks.onSpecies(kind);            // 3.20 : carnet des espèces et titres
    },
    onPoi(type) {
        this.bump('sq_poi');
        if (type === 'mine' || type === 'altar' || type === 'meteor') {
            this.bump('sq_rare');
            LM.ranks && LM.ranks.onRare(type);           // 3.20 : Chasseur d'Étoiles, Archéologue, Éveillé
        }
    },

    // Suivi continu : distance au camp, profondeur, lac, biomes visités
    update(dt) {
        const g = LM.game;
        if (g.mode !== 'survival' || !g.sideq) return;
        this._t = (this._t || 0) - dt;
        if (this._t > 0) return;
        this._t = 0.8;
        const P = LM.player.pos, W = LM.world, B = W.base;
        if (B) this.reach('sq_far', Math.hypot(P.x - B.x, P.z - B.z));
        if (P.y - W.heightOffset < -24) this.bump('sq_deep');
        // un lac : de l'eau tout autour de soi
        if (this.list().some(q => q.id === 'sq_lake')) {
            let eau = 0;
            for (let a = 0; a < 8; a++) {
                const x = P.x + Math.cos(a * 0.785) * 5, z = P.z + Math.sin(a * 0.785) * 5;
                if (W.isWater(x, z, W.terrainHeight(x, z))) eau++;
            }
            if (eau >= 5) this.bump('sq_lake');
        }
        if (this.list().some(q => q.id === 'sq_biomes')) {
            this._biomes = this._biomes || new Set();
            const b = W.getBiome(P.x, P.z);
            if (b && !this._biomes.has(b)) {
                this._biomes.add(b);
                this.bump('sq_biomes');
            }
        }
        // lieux : on considère qu'un lieu est découvert quand on passe à 10 blocs
        this._poiSeen = this._poiSeen || new Set();
        for (const p of (W.poisNear ? W.poisNear(P.x, P.z, 10) : [])) {
            const k = p.x + ',' + p.z;
            if (this._poiSeen.has(k)) continue;
            this._poiSeen.add(k);
            this.onPoi(p.type);
        }
    },
};
