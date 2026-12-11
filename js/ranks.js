// =============================================================
// RANGS (3.20) — titres, prestige et parcours du joueur
//
// Tout se déduit de ce qui existe déjà : les deux branches de talents (3.19),
// les niveaux des cinq bâtiments du camp, les reliques des missions, les
// compteurs de `game.stats`. Rien n'est recalculé en double.
//
// Sauvegarde : on écrit dans `game.stats`, qui est déjà sauvegardé en bloc.
// Trois clés s'y ajoutent — `titles`, `found`, `dist`, `species`. Une
// sauvegarde antérieure, qui ne les a pas, repart simplement de zéro.
//
// Les récompenses de rang sont uniquement visuelles : une couleur, une teinte
// de pioche, une poussière de Lorenite, un badge. Aucun bonus de jeu.
// =============================================================
'use strict';

// Rang global, par total de talents (branches + niveaux de camp)
LM.RANKS = [
    { min: 0, id: 'wanderer', color: '#b9ab96' },
    { min: 3, id: 'prospector', color: '#cf9a5a' },
    { min: 6, id: 'miner', color: '#cf7a3a' },
    { min: 10, id: 'explorer', color: '#6ea8c4' },
    { min: 15, id: 'seeker', color: '#e2a52f' },
    { min: 20, id: 'master_prospector', color: '#e2452f' },
    { min: 25, id: 'warden', color: '#7fb069' },
    { min: 30, id: 'mine_lord', color: '#b07cff' },
    { min: 35, id: 'legend', color: '#ffb020' },
];

LM.BRANCH_RANKS = {
    miner: ['stonebreaker', 'digger', 'pitman', 'driller', 'master_miner', 'vein_lord'],
    explorer: ['walker', 'scout', 'pathfinder', 'cartographer', 'pioneer', 'horizon_master'],
};

LM.CAMP_RANKS = [
    { min: 0, id: 'dweller' }, { min: 10, id: 'steward' }, { min: 20, id: 'builder' },
    { min: 30, id: 'camp_master' }, { min: 40, id: 'governor' }, { min: 50, id: 'camp_lord' },
];

// Titres spéciaux : débloqués une fois, gardés pour toujours
LM.TITLES = [
    { id: 'star_hunter', test: s => (s.found && s.found.meteor) >= 1 },
    { id: 'archaeologist', test: s => (s.found && s.found.mine) >= 1 },
    { id: 'awakened', test: s => (s.found && s.found.altar) >= 1 },
    { id: 'beast_friend', test: s => !!(s.species && s.species.deer) },
    { id: 'naturalist', test: s => s.species && ['rabbit', 'crow', 'bird', 'fish', 'deer'].every(k => s.species[k]) },
    { id: 'collector', test: s => Array.isArray(s.relics) && s.relics.length >= 4 },
    { id: 'living_legend', test: s => s.found && s.found.mine && s.found.altar && s.found.meteor },
];

LM.ranks = {
    // ---- état, rangé dans stats (déjà sauvegardé) ----
    _s() {
        const g = LM.game;
        if (!g.stats) g.stats = {};
        const s = g.stats;
        if (!Array.isArray(s.titles)) s.titles = [];
        if (!s.found || typeof s.found !== 'object') s.found = {};
        if (!s.species || typeof s.species !== 'object') s.species = {};
        if (typeof s.dist !== 'number' || !isFinite(s.dist)) s.dist = 0;
        return s;
    },

    // ---- totaux ----
    campLevels() {
        let n = 0;
        for (const k of LM.BUILDING_KEYS) n += LM.camp.level(k);
        return n;
    },
    total() { return LM.talents.level('miner') + LM.talents.level('explorer') + this.campLevels(); },

    // ---- rangs ----
    global() {
        const n = this.total();
        let r = LM.RANKS[0];
        for (const x of LM.RANKS) if (n >= x.min) r = x;
        return r;
    },
    nextGlobal() {
        const n = this.total();
        return LM.RANKS.find(x => x.min > n) || null;
    },
    // Progression vers le rang suivant, en pourcentage
    globalPct() {
        const n = this.total(), cur = this.global(), nx = this.nextGlobal();
        if (!nx) return 100;
        return Math.max(0, Math.min(100, Math.round((n - cur.min) / (nx.min - cur.min) * 100)));
    },
    branch(k) {
        const L = LM.talents.level(k);
        return L ? LM.BRANCH_RANKS[k][L - 1] : null;
    },
    camp() {
        const n = this.campLevels();
        let r = LM.CAMP_RANKS[0];
        for (const x of LM.CAMP_RANKS) if (n >= x.min) r = x;
        return r;
    },
    nextCamp() { return LM.CAMP_RANKS.find(x => x.min > this.campLevels()) || null; },

    titles() { return this._s().titles.slice(); },
    has(id) { return this._s().titles.includes(id); },

    // ---- suivi ----
    // Un lieu d'exception trouvé : on le compte et on regarde si un titre tombe
    onRare(type) {
        if (LM.game.mode !== 'survival') return;
        const s = this._s();
        if (!['mine', 'altar', 'meteor'].includes(type)) return;
        s.found[type] = (s.found[type] || 0) + 1;
        this.check();
    },
    onSpecies(kind) {
        if (LM.game.mode !== 'survival') return;
        const s = this._s();
        if (s.species[kind]) return;
        s.species[kind] = 1;
        this.check();
    },
    addDist(d) {
        if (!(d > 0) || d > 20) return;            // un téléport ne compte pas comme un voyage
        this._s().dist += d;
    },

    // Débloque les titres mérités et annonce les changements de rang
    check() {
        const g = LM.game;
        if (g.mode !== 'survival') return;
        const s = this._s();
        for (const t of LM.TITLES) {
            if (s.titles.includes(t.id)) continue;
            let ok = false;
            try { ok = !!t.test(s); } catch (e) { ok = false; }
            if (!ok) continue;
            s.titles.push(t.id);
            LM.ui.toast(LM.t('rank.title.new', { name: LM.t('title.' + t.id) }), 'gold');
        }
        const r = this.global().id;
        if (this._last === undefined) this._last = r;
        else if (r !== this._last) {
            this._last = r;
            LM.ui.toast(LM.t('rank.new', { name: LM.t('rank.' + r) }), 'gold');
        }
        if (LM.ui.renderCamp) LM.ui.renderCamp();
    },

    // Distance parcourue : mesurée au sol, pas en vol, et jamais sur un saut de position
    update(dt) {
        const g = LM.game;
        if (g.mode !== 'survival' || LM.player.flying) { this._p = null; return; }
        const P = LM.player.pos;
        if (this._p) this.addDist(Math.hypot(P.x - this._p.x, P.z - this._p.z));
        this._p = { x: P.x, z: P.z };
        this._ct = (this._ct || 0) - dt;
        if (this._ct <= 0) { this._ct = 5; this.check(); this._badge(); }
    },

    // Badge affiché en permanence : réservé au dernier rang, et seulement lui
    _badge() {
        const el = document.getElementById('rank-badge');
        if (!el) return;
        const on = this.showsBadge() && LM.game.mode === 'survival';
        el.hidden = !on;
        if (!on) return;
        const txt = LM.t('rank.' + this.global().id);
        if (el.textContent !== txt) el.textContent = txt;
    },

    // ---- récompenses visuelles (aucun effet de jeu) ----
    nameColor() { return this.global().color; },
    hasGoldPick() { return LM.talents.level('miner') >= 5; },                 // Maître Mineur
    hasAura() { return this.total() >= 30; },                                 // Seigneur des Mines
    showsBadge() { return this.total() >= 35; },                              // Légende de LorenMine

    // ---- résumé du parcours ----
    summary() {
        const g = LM.game, s = this._s();
        return {
            talents: this.total(),
            quests: (g.sideq && g.sideq.done) || 0,
            meteors: s.found.meteor || 0,
            mines: s.found.mine || 0,
            altars: s.found.altar || 0,
            animals: s.animals || 0,
            species: Object.keys(s.species).length,
            relics: Array.isArray(s.relics) ? s.relics.length : 0,
            mined: s.mined || 0,
            dist: Math.round(s.dist || 0),
        };
    },
};
