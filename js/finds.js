// LorenMine — 3.24 : la trouvaille du jour
//
// C'est le « pourquoi revenir ». Chaque jour, un objet précis devient trouvable : il est
// annoncé par son nom la veille, sur l'écran de pause et l'écran de mort, là où regarde
// un joueur qui s'arrête. Il n'est pas donné au retour — il s'obtient en jouant ce jour-là,
// donc le joueur reste au lieu de ramasser et partir.
//
// Le pool est FINI et tourne. Un objet par jour « inédit » serait un tapis roulant
// impossible à tenir : au trentième jour il n'y aurait plus rien. Douze trophées qui
// reviennent valent mieux qu'une promesse qui s'épuise.
//
// Règle absolue : ces objets sont des trophées, jamais de la puissance. Le jeu a déjà des
// talents, des niveaux de camp, des rangs et quatre objets cachés puissants ; une récompense
// quotidienne qui donne de la force casserait cet équilibre en deux semaines.
LM.FINDS = [
    'frost_lantern', 'old_compass', 'miner_bell', 'cave_fossil',
    'carved_rune', 'glass_float', 'copper_key', 'star_shard',
    'wolf_totem', 'clay_whistle', 'iron_cog', 'amber_drop',
];
LM.FIND_NEED = 15;   // blocs à miner dans la journée pour mériter la trouvaille
// 3.25.1 : 30 blocs étaient hors d'atteinte d'une session médiane (1 min 48) — la trouvaille
// restait invisible pour presque tout le monde, donc sans effet sur le retour.

LM.finds = {
    _day() { return Math.floor(Date.now() / 86400000); },
    today() { return LM.FINDS[this._day() % LM.FINDS.length]; },
    tomorrow() { return LM.FINDS[(this._day() + 1) % LM.FINDS.length]; },
    name(id) { return LM.t('find.' + id); },
    owned(g) { return (g.stats && g.stats.finds) || []; },
    has(g, id) { return this.owned(g).indexOf(id) >= 0; },

    // Progression du jour, remise à zéro au changement de jour
    _st(g) {
        const d = this._day();
        if (!g.stats.findDay || g.stats.findDay.d !== d) g.stats.findDay = { d, n: 0, got: false };
        return g.stats.findDay;
    },
    progress(g) { return Math.min(LM.FIND_NEED, this._st(g).n); },
    gotToday(g) { return this._st(g).got; },

    // Appelé à chaque bloc miné en survie
    onMine(g) {
        if (g.mode !== 'survival') return;
        const s = this._st(g);
        if (s.got) return;
        s.n++;
        // un rappel à mi-chemin : sans lui, rien ne bouge à l'écran pendant qu'on mine
        if (s.n === Math.ceil(LM.FIND_NEED / 2)) {
            LM.ui.toast(LM.t('find.close', { n: LM.FIND_NEED - s.n, item: this.name(this.today()) }), 'gold');
        }
        if (s.n < LM.FIND_NEED) return;
        s.got = true;
        const id = this.today();
        const liste = this.owned(g);
        const nouveau = liste.indexOf(id) < 0;
        if (nouveau) { liste.push(id); g.stats.finds = liste; }
        LM.platform.track('daily_find', { find: id, nouveau, total: liste.length });
        LM.audio.play('pickup');
        LM.ui.toast(LM.t(nouveau ? 'find.got' : 'find.again', { item: this.name(id) }), 'gold');
        g._saveSoon();
    },

    // Ligne affichée quand le joueur s'arrête : ce qu'il rate s'il ne revient pas
    text(g) {
        if (!g.stats) return '';
        const s = this._st(g);
        if (!s.got) {
            const reste = LM.FIND_NEED - Math.min(LM.FIND_NEED, s.n);
            return LM.t(reste === 1 ? 'find.todayLeft1' : 'find.todayLeft', { item: this.name(this.today()), n: reste });
        }
        return LM.t('find.tomorrow', { item: this.name(this.tomorrow()) });
    },
};
