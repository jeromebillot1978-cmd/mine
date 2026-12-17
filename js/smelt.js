// LorenMine — 3.24 : file de fonte hors-ligne
//
// Le four existe déjà comme station de fabrication instantanée. On lui ajoute une file :
// le joueur enfourne une série, elle avance en temps réel — y compris quand le jeu est fermé —
// et l'attend à son retour. C'est le « quand revenir » : une horloge que le joueur a lancée
// lui-même, avec un contenu qu'il a choisi.
//
// Une seule série à la fois. Les ingrédients sont pris tout de suite, le résultat se récupère
// au fur et à mesure. Rien n'est perdu si le joueur ne revient pas : la série attend.
LM.SMELT_MS = 20 * 60 * 1000;   // 20 minutes de temps réel par unité
LM.SMELT_BATCH = 4;             // une fournée = 4 unités, soit 1 h 20
LM.SMELT_MAX = 12;              // plafond : 4 heures de file

LM.smelt = {
    // L'état vit dans game.stats, qui est sauvegardé en bloc : rien à migrer.
    st(g) { return (g.stats && g.stats.smelt) || null; },
    recipe(g) { const s = this.st(g); return s && LM.RECIPES.find(r => r.id === s.id); },
    busy(g) { const s = this.st(g); return !!(s && s.n > (s.done || 0)); },

    // Unités cuites depuis le départ, moins celles déjà récupérées
    ready(g) {
        const s = this.st(g);
        if (!s) return 0;
        const cuites = Math.floor((Date.now() - s.at) / LM.SMELT_MS);
        return Math.max(0, Math.min(s.n, cuites) - (s.done || 0));
    },
    // Millisecondes avant la prochaine unité ; 0 si la série est finie
    nextMs(g) {
        const s = this.st(g);
        if (!s) return 0;
        const faites = Math.min(s.n, Math.floor((Date.now() - s.at) / LM.SMELT_MS));
        if (faites >= s.n) return 0;
        return s.at + (faites + 1) * LM.SMELT_MS - Date.now();
    },
    // Millisecondes avant la fin de toute la série
    endMs(g) {
        const s = this.st(g);
        if (!s) return 0;
        return Math.max(0, s.at + s.n * LM.SMELT_MS - Date.now());
    },
    _mmss(ms) {
        const t = Math.max(0, Math.round(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60);
        return h ? h + ' h ' + String(m).padStart(2, '0') : m + ' min';
    },

    // Enfourner : prend les ingrédients maintenant, lance l'horloge
    queue(g, rc, n) {
        const fail = (msg) => { LM.audio.play('deny'); LM.ui.toast(msg, 'warn'); return false; };
        if (g.mode !== 'survival' || g.dead) return false;
        if (!g._nearStation('furnace')) return fail(LM.t('msg.needStation', { name: LM.t('item.furnace') }));
        if (this.busy(g) || this.ready(g) > 0) return fail(LM.t('smelt.busy'));
        n = Math.max(1, Math.min(LM.SMELT_MAX, n || LM.SMELT_BATCH));
        for (const k in rc.inputs) if (g._stock(k) < rc.inputs[k] * n) return fail(LM.t('msg.notEnoughItems'));
        for (const k in rc.inputs) g._take(k, rc.inputs[k] * n);
        g.stats.smelt = { id: rc.id, n, at: Date.now(), done: 0 };
        LM.platform.track('smelt_queued', { recipe: rc.id, n, hours: Math.round(n * LM.SMELT_MS / 3600000 * 10) / 10 });
        LM.audio.play('pickup');
        LM.ui.toast(LM.t('smelt.started', { t: this._mmss(this.endMs(g)) }), 'gold');
        g._refreshHud();
        g._saveSoon();
        return true;
    },

    // Récupérer ce qui est cuit (le reste continue)
    collect(g) {
        const s = this.st(g), rc = this.recipe(g), n = this.ready(g);
        if (!s || !rc || n <= 0) return false;
        const qty = (rc.qty || 1) * n;
        if (rc.bomb) g.addBombs(rc.bomb, qty);
        else if (rc.mat) g.mats[rc.mat] = (g.mats[rc.mat] || 0) + qty;
        else {
            const libre = g.packCapacity() - g.packUsed();
            if (libre < qty) { LM.ui.toast(LM.t('msg.packFull'), 'warn'); return false; }
            g.addItem(rc.out, qty);
        }
        s.done = (s.done || 0) + n;
        if (s.done >= s.n) g.stats.smelt = null;
        const key = rc.bomb || rc.mat || rc.out;
        g.stats.crafted = (g.stats.crafted || 0) + n;
        LM.platform.track('smelt_collected', { recipe: rc.id, n });
        LM.audio.play('pickup');
        LM.ui.toast(LM.t('msg.crafted', { n: qty, item: LM.t('item.' + key) }), 'gold');
        g._refreshHud();
        g._saveSoon();
        return true;
    },

    // Ligne affichée à la pause et sur l'écran de mort : le rendez-vous que le joueur s'est donné
    text(g) {
        const s = this.st(g), rc = this.recipe(g);
        if (!s || !rc) return '';
        const key = rc.bomb || rc.mat || rc.out, pret = this.ready(g);
        if (pret > 0 && s.done + pret >= s.n) return LM.t('smelt.allReady', { n: (rc.qty || 1) * pret, item: LM.t('item.' + key) });
        if (pret > 0) return LM.t('smelt.someReady', { n: (rc.qty || 1) * pret, item: LM.t('item.' + key), t: this._mmss(this.endMs(g)) });
        return LM.t('smelt.waiting', { item: LM.t('item.' + key), t: this._mmss(this.nextMs(g)) });
    },
};
