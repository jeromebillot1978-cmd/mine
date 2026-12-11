// =============================================================
// TALENTS (3.19) — évolutions permanentes, branches Mineur et Explorateur
//
// Le camp (5 bâtiments, 10 niveaux) forme déjà la troisième branche de l'arbre ;
// ce module ajoute les deux autres, achetées avec une monnaie propre : les Éclats,
// gagnés en terminant des quêtes et en faisant des découvertes.
//
// Sauvegarde : deux clés ajoutées au bloc Survie, `talents` et `shards`. Une
// sauvegarde ancienne qui ne les contient pas démarre simplement à zéro — rien
// n'est perdu, rien n'est réécrit.
//
// Chaque niveau se cumule avec les bonus du camp et des reliques : au bout de
// quelques heures, le joueur mine nettement plus vite, porte beaucoup plus et
// marche plus vite qu'au premier jour.
// =============================================================
'use strict';

LM.TALENT_MAX = 6;

// coût du niveau n (en éclats) : 2, 4, 7, 11, 16, 22
LM.talentCost = (L) => 2 + Math.round((L - 1) * (L + 2) * 0.8);

LM.TALENTS = {
    miner: {
        icon: 'iron_pickaxe',
        fx: {
            speed: 0.07,        // +7 % de vitesse de minage par niveau
            double: 0.035,      // +3,5 % de chance de minerai en double
            reach: 0.12,        // +0,12 bloc de portée par niveau
        },
    },
    explorer: {
        icon: 'torch',
        fx: {
            move: 0.045,        // +4,5 % de vitesse de marche par niveau
            pack: 30,           // +30 places dans le sac par niveau
            fall: 0.09,         // -9 % de dégâts de chute par niveau
            beam: 22,           // +22 blocs de portée du signal de curiosité
        },
    },
};

LM.talents = {
    defaults() { return { talents: { miner: 0, explorer: 0 }, shards: 0 }; },

    load(g, d) {
        const t = (d && d.talents) || {};
        g.talents = {
            miner: Math.max(0, Math.min(LM.TALENT_MAX, Math.floor(+t.miner || 0))),
            explorer: Math.max(0, Math.min(LM.TALENT_MAX, Math.floor(+t.explorer || 0))),
        };
        g.shards = Math.max(0, Math.floor(+(d && d.shards) || 0));
    },
    serialize(g) { return { talents: g.talents, shards: g.shards }; },

    level(k) { const g = LM.game; return (g.talents && g.talents[k]) || 0; },
    shards() { return LM.game.shards || 0; },

    cost(k) {
        const L = this.level(k);
        return L >= LM.TALENT_MAX ? null : LM.talentCost(L + 1);
    },

    // Gain d'éclats : une seule porte d'entrée, pour garder l'équilibrage sous contrôle
    give(n, raison) {
        const g = LM.game;
        if (!n || g.mode !== 'survival') return;
        g.shards = (g.shards || 0) + n;
        LM.ui.toast(LM.t('talent.gain', { n }), 'gold');
        if (LM.ui.renderCamp) LM.ui.renderCamp();
        g.saveAll && g.saveAll();
    },

    upgrade(k) {
        const g = LM.game, c = this.cost(k);
        if (c === null || (g.shards || 0) < c) return false;
        g.shards -= c;
        g.talents[k]++;
        LM.talents.applyEffects();
        LM.ui.toast(LM.t('talent.up', { name: LM.t('talent.' + k), n: g.talents[k] }), 'gold');
        LM.ranks && LM.ranks.check();
        g.saveAll && g.saveAll();
        return true;
    },

    // ---- effets, lus par le reste du jeu ----
    speedMul() { return 1 + this.level('miner') * LM.TALENTS.miner.fx.speed; },
    doubleChance() { return this.level('miner') * LM.TALENTS.miner.fx.double; },
    reachBonus() { return this.level('miner') * LM.TALENTS.miner.fx.reach; },
    moveMul() { return 1 + this.level('explorer') * LM.TALENTS.explorer.fx.move; },
    packBonus() { return this.level('explorer') * LM.TALENTS.explorer.fx.pack; },
    fallMul() { return 1 - this.level('explorer') * LM.TALENTS.explorer.fx.fall; },
    beamBonus() { return this.level('explorer') * LM.TALENTS.explorer.fx.beam; },

    // Appliqué après un achat : seules les valeurs mises en cache ont besoin d'être rafraîchies
    applyEffects() {
        const g = LM.game;
        if (g && g.refreshPack) g.refreshPack();
    },

    // Texte d'un niveau, pour l'arbre
    describe(k, L) {
        const f = LM.TALENTS[k].fx;
        if (k === 'miner') {
            return LM.t('talent.miner.fx', {
                a: Math.round(L * f.speed * 100),
                b: (L * f.double * 100).toFixed(1).replace('.0', ''),
                c: (L * f.reach).toFixed(2).replace(/0$/, ''),
            });
        }
        return LM.t('talent.explorer.fx', {
            a: Math.round(L * f.move * 100),
            b: L * f.pack,
            c: Math.round(L * f.fall * 100),
            d: L * f.beam,
        });
    },
};
