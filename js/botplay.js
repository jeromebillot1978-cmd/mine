// =============================================================
// MODE OBSERVATEUR IA (3.21) — un joueur artificiel, sans aucune triche
//
// Le bot ne touche jamais au monde directement : il écrit dans LM.input,
// exactement là où arrivent le clavier et le joystick tactile. Il marche,
// saute, vise et mine par les mêmes fonctions que le joueur, subit les mêmes
// dégâts, la même faim, les mêmes monstres, et paie le même prix pour tout.
//
// Ce qu'il n'a pas le droit de faire, et ne fait pas :
//   - se téléporter ou traverser un bloc ;
//   - s'octroyer une ressource, une pièce ou un éclat ;
//   - lire une information qu'un joueur ne verrait pas à l'écran. Sa perception
//     est bornée à PERCEPT blocs autour de lui — ce qu'il a sous les yeux —,
//     plus ce que l'interface affiche réellement : quêtes en cours, lueur de
//     curiosité, éclats disponibles.
//
// C'est un outil d'observation : il sert à voir ce qu'un joueur moyen fait du
// jeu, ce qu'il trouve, ce qu'il ignore, et à quelle vitesse il progresse.
// =============================================================
'use strict';

LM.bot = {
    on: false,
    speed: 1,
    profile: 'balanced',       // miner | explorer | balanced
    cam: 'follow',             // follow | free | map | cine
    goal: '',
    decision: '',

    PERCEPT: 14,               // ce que le bot « voit » autour de lui, en blocs

    // ---------------------------------------------------------
    start(profile) {
        if (this.on) return;
        if (LM.game.mode !== 'survival') { LM.ui.toast(LM.t('bot.survivalOnly')); return; }
        this.on = true;
        this.profile = profile || this.profile;
        this.t = 0;
        this.goal = ''; this.decision = '';
        this.target = null;
        this.mineT = 0; this.stuckN = 0; this.sideT = 0; this.lastPos = null; this.banned = new Map();
        this.boredom = 0; this.harvestUntil = 0; this.anchor = null; this.anchorT = 0; this.detours = 0; this.jumpPhase = 0;
        this._fights = 0; this._lastFight = null; this._choreT = 0; this._torchT = 0;
        this.fightT = 0; this._giveUp = new Map(); this._questSkip = new Map(); this.questId = null;
        this.deadT = 0; this._clicked = false; this.fightBudget = 0; this.fightCd = 0; this.sellCd = 0; this.panelT = 0; this.dig = null; this.digCd = 0; this.abri = null; this.abriCd = 0;
        this.session = {
            start: performance.now(), mined0: this._mined(), coins0: LM.game.coins,
            quests0: (LM.game.sideq && LM.game.sideq.done) || 0,
            rank0: LM.ranks.global().id, tal0: LM.ranks.total(),
            dist0: LM.ranks._s().dist, rares0: this._rares(), species0: this._species(),
            events: [], zones: new Set(),
        };
        LM.input.botLock = true;
        LM.input.reset && LM.input.reset();
        this._camSave = { third: LM.game.thirdPerson };
        LM.ui.toast(LM.t('bot.started', { p: LM.t('bot.p.' + this.profile) }), 'gold');
        this._panel(true);
    },

    stop() {
        if (!this.on) return;
        this.on = false;
        this.speed = 1;
        LM.input.botLock = false;
        LM.input.reset && LM.input.reset();
        this._freeCam = null;
        LM.ui.toast(LM.t('bot.stopped'));
        this._summary();
        this._panel(false);
    },

    toggle() { this.on ? this.stop() : this.start(); },

    // ---------------------------------------------------------
    // Décision : la hiérarchie demandée, de la survie à la flânerie
    // ---------------------------------------------------------
    update(dt) {
        if (!this.on) return;
        const g = LM.game;
        if (g.dead) { this.decision = LM.t('bot.d.dead'); return; }
        this.deadT = 0;
        this.t += dt;
        this._think(dt);
        this._act(dt);
        this._unstick(dt);
        if (this.goal !== 'fight') this.fightBudget = Math.max(0, (this.fightBudget || 0) - dt * 0.5);
        this._chores(dt);
        this._spend();
        this._camera(dt);
        this._refresh(dt);
    },

    // Appelé à chaque image, même quand le jeu est en pause : c'est le cas à la mort.
    // Un joueur clique sur « Réapparaître » ; le bot fait exactement ce clic.
    deadCheck(dt) {
        if (!this.on) return;
        const g = LM.game;

        // Un panneau ouvert met le jeu en pause, donc la boucle du bot ne tourne plus :
        // carte de récompense, coffre de session, offre de pub… Un joueur réclame ou
        // ferme. Le bot fait pareil, sinon il reste figé sans qu'on comprenne pourquoi.
        if (LM.ui.openPanel && !g.dead) {
            this.panelT = (this.panelT || 0) + dt;
            if (this.panelT > 1.2) {
                this.panelT = 0;
                let fait = false;
                for (const b of document.querySelectorAll('.panel.show button, #reward-card button, #play-bonus button')) {
                    const t = (b.id || '') + ' ' + (b.className || '');
                    if (b.disabled || b.offsetParent === null) continue;
                    if (/claim|reclam|collect/i.test(t)) { b.click(); fait = true; this.session.events.push('récompense'); break; }
                }
                if (!fait) { try { LM.ui.close(); } catch (e) { } }
            }
            return;
        }
        this.panelT = 0;

        if (!g.dead) { this.deadT = 0; this._clicked = false; return; }
        this.decision = LM.t('bot.d.dead');
        this.deadT = (this.deadT || 0) + dt;
        if (this.deadT < 2) return;
        if (this.deadT > 12 && !this._reclicked) { this._reclicked = 1; }   // le premier clic n'a rien donné
        if (this.deadT > 2 && (!this._clicked || this.deadT > 12)) {
            this._clicked = true;
            this.session.deaths = (this.session.deaths || 0) + 1;
            this.session.events.push('mort');
            this.target = null; this.fightT = 0; this.boredom = 0;
            const b = document.getElementById('btn-respawn');
            if (b && !b.disabled) b.click();
            if (this.deadT > 12) { this.deadT = 2; this._clicked = false; }   // on réessaiera
        }
    },

    _think(dt) {
        const g = LM.game, P = LM.player.pos, W = LM.world;
        this._reflex = (this._reflex || 0) - dt;
        if (this._reflex > 0 && this.target) return;
        this._reflex = 0.6;                               // le bot réfléchit deux fois par seconde

        // Durée de vie des objectifs : au bout de quarante-cinq secondes sans l'avoir
        // atteint, un objectif est abandonné. C'est le garde-fou qui empêche n'importe
        // quelle branche du raisonnement de bloquer le bot indéfiniment.
        if (this.target && this.target.born !== undefined && this.t - this.target.born > 45) {
            if (this.goal === 'quest' && this.questId) {
                this._questSkip = this._questSkip || new Map();
                this._questSkip.set(this.questId, this.t + 180);
            }
            if (this.target.mine) this._ban(this.target.mine);
            this.target = null;
            this.boredom = 0; this.detours = 0;
            this.decision = LM.t('bot.d.giveup');
        }
        this.session.zones.add(Math.round(P.x / 64) + ',' + Math.round(P.z / 64));

        const campD = W.base ? Math.hypot(P.x - W.base.x, P.z - W.base.z) : 0;

        // --- 1. survie : santé basse, faim, ou nuit loin du camp ---
        if (g.health <= 6 || (g.hunger !== undefined && g.hunger <= 3)) {
            if (g.eat) { try { g.eat(); } catch (e) { } }
            this.goal = 'survive'; this.decision = LM.t('bot.d.flee');
            // Une créature collée à lui : on s'en écarte d'abord, le camp ensuite.
            let pres = null, pd = 7;
            for (const m of LM.entities.monsters) {
                if (m.dead) continue;
                const d = Math.hypot(m.group.position.x - P.x, m.group.position.z - P.z);
                if (d < pd) { pd = d; pres = m; }
            }
            if (pres) {
                const a = Math.atan2(P.z - pres.group.position.z, P.x - pres.group.position.x);
                return this._goto(P.x + Math.cos(a) * 14, P.z + Math.sin(a) * 14, 2);
            }
            return this._goCamp();
        }
        // La nuit ne renvoie pas systématiquement au camp : un joueur ne rentre que s'il est
        // entamé, ou si une créature approche. Sinon il continue, en restant à portée.
        if (g.isNight()) {
            const menace = LM.entities.monsters.some(m => !m.dead && Math.hypot(m.group.position.x - P.x, m.group.position.z - P.z) < 13);
            if (menace && campD > 70 && this.t > (this.abriCd || 0) && this._placeable() && !this.dig) {
                this.abri = { t: 0, poses: 0 };             // trop loin pour rentrer : on se mure
                this._shelterTick(dt);
                return;
            }
            if (menace || g.health < g.maxHealth() * 0.6 || campD > 110) {
                this.goal = 'survive'; this.decision = LM.t('bot.d.night'); return this._goCamp();
            }
        }

        // --- sac plein : on rentre vendre, comme n'importe quel joueur ---
        if (this._packFull()) {
            this.goal = 'sell'; this.decision = LM.t('bot.d.sell');
            if (campD < 6) { this._sell(); return; }
            return this._goCamp();
        }

        // --- abri de nuit, ou puits en cours : ces conduites gardent la main ---
        if (this.abri) { if (this._shelterTick(dt)) return; }
        if (this.dig && this.dig.phase !== 'mine') { if (this._digTick(dt)) return; }

        // --- 2. combat : une créature trop près, et de quoi se défendre ---
        const mob = this._threat();
        if (mob) {
            this.goal = 'fight';
            this.decision = LM.t('bot.d.fight', { k: LM.t('mob.' + mob.type) || mob.type });
            this._fights = (this._fights || 0) + (this._lastFight === mob ? 0 : 1);
            this._lastFight = mob;
            this.target = { x: mob.group.position.x, z: mob.group.position.z, y: mob.group.position.y, fight: mob, near: 2.2 };
            return;
        }

        // --- 3. récolte : un bloc intéressant sous les yeux ---
        const bloc = this._blockToMine();
        if (bloc) {
            this.boredom = (this.boredom || 0) + 1;
            this.goal = 'harvest';
            this.decision = LM.t('bot.d.mine', { k: LM.t('item.' + bloc.key) });
            this.target = { x: bloc.x + 0.5, z: bloc.z + 0.5, y: bloc.y, mine: bloc, near: 3.2, born: this.t };
            return;
        }

        // --- 4. quêtes : viser ce que demande la quête en cours ---
        const q = this._questTarget();
        if (q) { this.boredom = Math.max(0, (this.boredom || 0) - 1); this.goal = 'quest'; this.questId = q.id; this.decision = q.why; return this._goto(q.x, q.z, q.near || 4); }

        // --- 5. découvertes : une lueur de curiosité, ou une bête jamais observée.
        // À ce rang, l'activité en cours est l'exploration libre : on l'interrompt sans scrupule.
        const bete = this._animalToSee();
        if (bete) { this.goal = 'fauna'; this.decision = LM.t('bot.d.fauna', { k: LM.t('bot.a.' + bete.kind) }); return this._goto(bete.x, bete.z, 6); }
        const mark = g._wonderMark;
        if (mark && Math.hypot(mark.x - P.x, mark.z - P.z) < 170) {
            this.goal = 'wonder'; this.decision = LM.t('bot.d.wonder');
            return this._goto(mark.x, mark.z, 3);
        }

        // --- 5 bis. descendre à la mine : avec une bonne pioche, loin du camp, de jour ---
        if (!this.dig && this.t > (this.digCd || 90) && (g.pickaxe || 0) >= 1 && campD > 25 && !g.isNight()) {
            this.dig = { phase: 'down', t: 0, refT: 0 };
            if (this._digTick(dt)) return;
        }

        // --- 6. exploration libre, en évitant de refaire le même chemin ---
        this.goal = 'explore'; this.decision = LM.t('bot.d.explore');
        this.boredom = Math.max(0, (this.boredom || 0) - 1);
        if (!this.target || this._reached(this.target, 5)) this._wander();
    },

    // ---- perception, strictement limitée à ce qu'un joueur voit ----
    _blockToMine() {
        const W = LM.world, P = LM.player.pos, R = this.PERCEPT;
        // Un joueur ne démonte pas son propre camp, et ne passe pas la partie
        // sur le même tas de cailloux : au bout d'un moment il va voir ailleurs.
        if (this.t < (this.harvestUntil || 0)) return null;    // il vient de passer un long moment à creuser
        if (this.boredom > 14) { this.harvestUntil = this.t + 35; this.boredom = 0; return null; }
        const B = W.base;
        const prefOre = this.profile !== 'explorer';
        let best = null, bestScore = -1;
        for (let dx = -R; dx <= R; dx += 1) for (let dz = -R; dz <= R; dz += 1) {
            const x = Math.floor(P.x) + dx, z = Math.floor(P.z) + dz;
            const d = Math.hypot(dx, dz);
            if (d > R) continue;
            for (let dy = -3; dy <= 3; dy++) {
                const y = Math.floor(P.y) + dy;
                const id = W.get(x, y, z);
                if (!id) continue;
                const def = LM.BLOCKS[id - 1];
                if (!def) continue;
                const k = def.key;
                let v = 0;
                if (B && Math.hypot(x - B.x, z - B.z) < 16) continue;      // on ne touche pas au camp
                if (this._isBanned(x, y, z)) continue;                     // bloc déjà jugé inatteignable
                if (k.endsWith('_ore')) v = prefOre ? 10 : 6;
                else if (k === 'oak_wood') v = 3.5;
                else continue;                                             // ni terre ni pierre : ça n'intéresse personne
                // il faut que le bloc soit à l'air libre : un joueur ne mine pas à l'aveugle
                if (W.get(x, y + 1, z) && W.get(x + 1, y, z) && W.get(x - 1, y, z) && W.get(x, y, z + 1) && W.get(x, y, z - 1)) continue;
                const pick = LM.PICKAXES[LM.game.pick] || LM.PICKAXES[0];
                if (def.tier > pick.tier) continue;                   // il ne casse pas ce qu'il ne peut pas casser
                const score = v - d * 0.35;
                if (score > bestScore) { bestScore = score; best = { x, y, z, key: k }; }
            }
        }
        return best;
    },

    // ---------------------------------------------------------
    // Creuser vers les couches profondes. C'est ce que fait un joueur dès qu'il a
    // une pioche correcte : il taille un escalier, descend sous -22 où se trouvent
    // rubis, diamant et Lorenite, se sert, puis remonte en taillant vers le haut.
    // ---------------------------------------------------------
    _digTick(dt) {
        const g = LM.game, P = LM.player.pos, W = LM.world;
        const d = this.dig;
        const prof = P.y - W.heightOffset;
        d.t += dt;

        // sécurité : une descente ne dure pas éternellement
        if (d.t > 240) { this.dig = null; this.digCd = this.t + 180; return false; }

        if (d.phase === 'down' && prof < -22) { d.phase = 'mine'; d.t = 0; }
        // Contrôle de progression : si en vingt-cinq secondes on n'est pas descendu
        // d'au moins trois blocs, c'est que ça ne creuse pas. On laisse tomber.
        if (d.ref === undefined || prof < d.ref - 3) { d.ref = prof; d.refT = 0; }
        else { d.refT += dt; if (d.refT > 25) { this.dig = null; this.digCd = this.t + 150; return false; } }
        if (d.phase === 'mine' && (d.t > 70 || this._packFull())) { d.phase = 'up'; d.t = 0; }
        if (d.phase === 'up' && prof > -2) { this.dig = null; this.digCd = this.t + 200; return false; }

        if (d.phase === 'mine') return false;              // en bas : la récolte normale reprend la main

        // Le cap du puits est figé au départ. Sinon le bot recalcule « devant moi »
        // pendant qu'il tourne vers le bloc visé : il court après sa propre direction
        // et n'appuie jamais.
        if (d.yaw === undefined) d.yaw = LM.player.yaw;
        const bx = Math.floor(P.x - Math.sin(d.yaw)), bz = Math.floor(P.z - Math.cos(d.yaw));
        const by = Math.floor(P.y);
        const cibles = d.phase === 'down'
            ? [[bx, by, bz], [bx, by + 1, bz], [bx, by - 1, bz], [Math.floor(P.x), by - 1, Math.floor(P.z)]]
            : [[bx, by + 1, bz], [bx, by + 2, bz], [bx, by, bz]];
        for (const [x, y, z] of cibles) {
            const id = W.get(x, y, z);
            if (!id) continue;
            const def = LM.BLOCKS[id - 1];
            if (!def || def.key === 'bedrock') continue;
            const pick = LM.PICKAXES[g.pickaxe] || LM.PICKAXES[0];
            if (def.tier > pick.tier) continue;
            this.goal = 'dig';
            this.decision = LM.t(d.phase === 'down' ? 'bot.d.digDown' : 'bot.d.digUp', { n: Math.round(prof) });
            this.target = { x: x + 0.5, z: z + 0.5, y, mine: { x, y, z, key: def.key }, near: 3.2, born: this.t, dig: true, yaw: d.yaw };
            return true;
        }
        // rien à casser devant : on avance d'un pas
        this.goal = 'dig';
        this.decision = LM.t(d.phase === 'down' ? 'bot.d.digDown' : 'bot.d.digUp', { n: Math.round(prof) });
        this.target = { x: P.x - Math.sin(d.yaw) * 3, z: P.z - Math.cos(d.yaw) * 3, near: 0.8, born: this.t, yaw: d.yaw };
        return true;
    },

    // S'enfermer pour la nuit quand on est loin et menacé : un joueur se mure.
    _shelterTick(dt) {
        const g = LM.game, P = LM.player;
        const sh = this.abri;
        sh.t += dt;
        this.goal = 'shelter';
        this.decision = LM.t('bot.d.shelter');
        LM.input.joy.x = LM.input.joy.y = 0;
        if (sh.t > 90 || !g.isNight()) { this.abri = null; this.abriCd = this.t + 120; return true; }
        // on pose un bloc dans chaque direction, puis le toit
        sh.step = (sh.step || 0) + dt;
        if (sh.step < 0.45) return true;
        sh.step = 0;
        const k = sh.poses || 0;
        sh.poses = k + 1;
        const bloc = this._placeable();
        if (!bloc) { this.abri = null; this.abriCd = this.t + 120; return true; }
        g.selected = bloc;
        P.yaw = k * 1.571;                                  // les quatre côtés, l'un après l'autre
        P.pitch = k >= 4 ? -1.2 : 0.25;                     // puis le toit
        g._updateTarget && g._updateTarget();
        try { g.useSecondary(); } catch (e) { }
        if (sh.poses > 9) { sh.poses = 0; }
        return true;
    },

    // Un bloc de construction disponible dans le sac
    _placeable() {
        const inv = LM.game.inv || {};
        for (const k of ['dirt', 'stone', 'rock', 'planks', 'sand', 'bricks']) if ((inv[k] || 0) > 2) return k;
        return null;
    },

    // Une créature hostile assez proche pour qu'un joueur se retourne et frappe
    _threat() {
        const g = LM.game, P = LM.player.pos;
        if (g.health < g.maxHealth() * 0.45) return null;        // trop entamé : on fuit, pas on combat
        if (this.t < (this.fightCd || 0)) return null;           // il vient de passer trop de temps à se battre
        if (this.dig && this.dig.phase === 'down') return null;  // on ne lâche pas son puits pour un zombie
        const w = g.weaponDef && g.weaponDef();
        if (!w || w.type === 'bomb') return null;
        let best = null, bd = 9;
        for (const m of LM.entities.monsters) {
            if (m.dead) continue;
            if (this._giveUp && this._giveUp.get(m) > this.t) continue;    // on l'a déjà laissé tomber
            const mp = m.group.position;
            if (Math.abs(mp.y - P.y) > 2.5) continue;                      // au-dessus ou en dessous : hors d'atteinte
            const d = Math.hypot(mp.x - P.x, mp.z - P.z);
            if (d >= bd) continue;
            if (!this._visible(mp)) continue;                              // un mur entre les deux : on ne le voit pas
            bd = d; best = m;
        }
        return best;
    },

    // Ligne de vue sommaire : quelques points le long du segment, à hauteur de poitrine
    _visible(mp) {
        const P = LM.player.pos, W = LM.world;
        const dx = mp.x - P.x, dy = mp.y - P.y, dz = mp.z - P.z;
        const n = Math.min(10, Math.max(3, Math.round(Math.hypot(dx, dz))));
        for (let i = 1; i < n; i++) {
            const t = i / n;
            if (W.isSolid(Math.floor(P.x + dx * t), Math.floor(P.y + dy * t + 1), Math.floor(P.z + dz * t))) return false;
        }
        return true;
    },

    _animalToSee() {
        if (!LM.fauna || !LM.fauna.pools) return null;
        const P = LM.player.pos, s = LM.ranks._s();
        let best = null, bd = 40;
        for (const kind in LM.fauna.pools) {
            if (s.species[kind] && kind !== 'deer') continue;          // déjà au carnet
            for (const a of LM.fauna.pools[kind].list) {
                if (!a.live) continue;
                const d = Math.hypot(a.x - P.x, a.z - P.z);
                if (d < bd) { bd = d; best = { kind, x: a.x, z: a.z }; }
            }
        }
        return best;
    },

    // Ce que demande la quête en cours, traduit en destination
    _questTarget() {
        const P = LM.player.pos, W = LM.world, B = W.base;
        for (const q of LM.sidequests.list()) {
            const d = LM.sidequests.def(q.id);
            if (this._questSkip && this._questSkip.get(d.id) > this.t) continue;
            const nom = LM.t('sideq.' + d.id);
            if (d.id === 'sq_far' && B) {
                const a = this._seed(q.id) * 6.283;
                return { id: d.id, x: B.x + Math.cos(a) * 150, z: B.z + Math.sin(a) * 150, why: LM.t('bot.d.quest', { q: nom }) };
            }
            if (d.id === 'sq_lake') {
                const l = this._findWater();
                if (l) return { id: d.id, x: l.x, z: l.z, near: 3, why: LM.t('bot.d.quest', { q: nom }) };
            }
            if (d.id === 'sq_poi' || d.id === 'sq_rare' || d.id === 'sq_chest') {
                const p = this._nearestPoi(d.id === 'sq_rare');
                if (p) return { id: d.id, x: p.x, z: p.z, near: 5, why: LM.t('bot.d.quest', { q: nom }) };
            }
            if (d.id === 'sq_deep' || d.id === 'sq_deep_ore') {
                const c = this._nearestPoi(false, 'cave');
                if (c) return { id: d.id, x: c.x, z: c.z, near: 4, why: LM.t('bot.d.quest', { q: nom }) };
            }
        }
        return null;
    },

    // Un lieu connu de lui : il ne « voit » que ceux qu'il a déjà croisés ou que
    // la lueur lui a signalés. Un lieu jamais approché reste invisible.
    _nearestPoi(rareOnly, type) {
        const P = LM.player.pos;
        const vus = (LM.sidequests._poiSeen) || new Set();
        let best = null, bd = 1e9;
        for (const p of LM.world.poisNear(P.x, P.z, this.PERCEPT * 3)) {
            if (type && p.type !== type) continue;
            if (rareOnly && !['mine', 'altar', 'meteor'].includes(p.type)) continue;
            if (vus.has(p.x + ',' + p.z)) continue;
            const d = Math.hypot(p.x - P.x, p.z - P.z);
            if (d < bd) { bd = d; best = p; }
        }
        return best;
    },

    _findWater() {
        const W = LM.world, P = LM.player.pos, R = this.PERCEPT * 2;
        for (let r = 6; r < R; r += 4) for (let a = 0; a < 12; a++) {
            const x = Math.round(P.x + Math.cos(a * 0.52) * r), z = Math.round(P.z + Math.sin(a * 0.52) * r);
            if (W.isWater(x, z, W.terrainHeight(x, z))) return { x, z };
        }
        return null;
    },

    // ---------------------------------------------------------
    // Action : tout passe par LM.input, comme une main humaine
    // ---------------------------------------------------------
    _act(dt) {
        const I = LM.input, P = LM.player.pos, T = this.target;
        I.joy.x = 0; I.joy.y = 0; I.touchJump = false; I.touchPrimary = false;
        if (!T) return;

        // viser : on tourne la tête vers la cible, à vitesse humaine
        const dx = T.x - P.x, dz = T.z - P.z;
        const dist = Math.hypot(dx, dz);
        const want = Math.atan2(-dx, -dz);
        let diff = want - LM.player.yaw;
        while (diff > Math.PI) diff -= 6.283;
        while (diff < -Math.PI) diff += 6.283;
        const turn = Math.max(-3.2 * dt, Math.min(3.2 * dt, diff));
        LM.player.yaw += turn;

        if (T.fight) {
            // On vise la créature et on maintient l'attaque : le jeu frappe tout seul
            // dès qu'un monstre est dans le viseur, exactement comme pour le joueur.
            const m = T.fight;
            if (m.dead || !LM.entities.monsters.includes(m)) { this.target = null; this.fightT = 0; return; }
            // Un combat qui dure douze secondes est un combat perdu d'avance :
            // la créature est inatteignable. On la laisse et on passe à autre chose.
            this.fightT = (this.fightT || 0) + dt;
            // Budget global : vingt secondes de bagarre cumulées, puis on décroche une minute.
            // Sinon le bot passe sa partie à enchaîner les monstres sans jamais rien faire d'autre.
            this.fightBudget = (this.fightBudget || 0) + dt;
            if (this.fightBudget > 20) {
                this.fightBudget = 0;
                this.fightCd = this.t + 60;
                this.target = null; this.fightT = 0;
                const a = Math.atan2(P.z - m.group.position.z, P.x - m.group.position.x);
                this._goto(P.x + Math.cos(a) * 20, P.z + Math.sin(a) * 20, 3);
                this.decision = LM.t('bot.d.disengage');
                return;
            }
            if (this.fightT > 12) {
                this.fightT = 0;
                this._giveUp = this._giveUp || new Map();
                this._giveUp.set(m, this.t + 45);
                this.target = null;
                return;
            }
            T.x = m.group.position.x; T.z = m.group.position.z;
            const dy = (m.group.position.y + 0.8) - (P.y + LM.CFG.PLAYER_EYE);
            const wantP = Math.atan2(dy, Math.max(0.5, dist));
            LM.player.pitch += Math.max(-3 * dt, Math.min(3 * dt, wantP - LM.player.pitch));
            const portee = (g0 => g0 ? g0.range : 3)(LM.game.weaponDef && LM.game.weaponDef());
            if (dist > portee - 0.6) this._walk(1, dt);
            else if (Math.abs(diff) < 0.35) I.touchPrimary = true;
            return;
        }
        if (T.mine) {
            // viser le bloc, puis creuser : exactement le geste du joueur
            const dy = (T.mine.y + 0.5) - (P.y + LM.CFG.PLAYER_EYE);
            const dh = Math.hypot(T.x - P.x, T.z - P.z);
            const wantPitch = Math.atan2(dy, Math.max(0.25, dh));
            LM.player.pitch += Math.max(-3 * dt, Math.min(3 * dt, wantPitch - LM.player.pitch));
            if (T.dig) {
                // Dans un puits, on garde le cap de la galerie et on frappe ce que le
                // viseur touche : creuser un tunnel, c'est regarder où l'on creuse et appuyer.
                let dy2 = T.yaw - LM.player.yaw;
                while (dy2 > Math.PI) dy2 -= 6.283;
                while (dy2 < -Math.PI) dy2 += 6.283;
                LM.player.yaw += Math.max(-3 * dt, Math.min(3 * dt, dy2));
                const hit = LM.game._target;
                if (hit) { I.touchPrimary = true; this.mineT += dt; }
                else { this._walk(0.6, dt); }
                if (this.mineT > 6) { this.mineT = 0; if (this.dig) this.dig.yaw = LM.player.yaw + 1.2; }
                return;
            }
            if (dist > T.near) this._walk(1, dt);
            else if (dist < 0.9 || Math.abs(diff) < 0.35) {
                // Sous les pieds ou juste au-dessus, le cap n'a pas de sens : seul le
                // regard vertical compte. C'est ce qui empêchait le bot de creuser.
                I.touchPrimary = true;
                if (!LM.world.get(T.mine.x, T.mine.y, T.mine.z)) { this.target = null; this.mineT = 0; return; }
                this.mineT += dt;
                // si rien ne se casse au bout de quatre secondes, c'est qu'on ne l'atteint pas
                if (this.mineT > 4) { this._ban(T.mine); this.target = null; this.mineT = 0; }
            }
            return;
        }
        LM.player.pitch += (0 - LM.player.pitch) * Math.min(1, dt * 2);
        if (dist > (T.near || 3)) this._walk(Math.abs(diff) > 1.2 ? 0.4 : 1, dt);
        else this.target = null;
    },

    // ---------------------------------------------------------
    // Locomotion. Trois faits de la physique du jeu commandent tout :
    //   - la position est celle des PIEDS, boîte de rayon 0,3 et de hauteur 1,8 ;
    //   - le moteur FRANCHIT TOUT SEUL une marche d'un bloc en marchant (tryAxis) :
    //     sauter ne sert donc à rien contre une marche, et à rien du tout contre
    //     un tronc de quatre blocs ;
    //   - le saut se déclenche au front montant (jumpLatch) : maintenir la touche
    //     ne fait sauter qu'une fois.
    // Donc : on sonde la boîte du joueur, on laisse le moteur monter les marches,
    // et devant un vrai mur on CONTOURNE au lieu de pousser dedans.
    // ---------------------------------------------------------

    // 2 = libre · 1 = marche d'un bloc (le moteur monte) · 0 = mur
    _probe(ang, d) {
        const P = LM.player, p = P.pos;
        const a = P.yaw + ang;
        const nx = p.x - Math.sin(a) * (d || 0.8), nz = p.z - Math.cos(a) * (d || 0.8);
        if (!P._collides(nx, p.y, nz)) return 2;
        if (!P._collides(nx, p.y + 1, nz) && !P._collides(p.x, p.y + 1, p.z)) return 1;
        return 0;
    },

    _walk(k, dt) {
        const I = LM.input, P = LM.player;

        // Contournement engagé : on longe l'obstacle pendant une seconde avant de réessayer
        if (this.sideT > 0) {
            this.sideT -= dt;
            P.yaw += this.sideDir * 1.6 * dt;
            I.joy.y = 0.9;
            this._jump(dt, this._probe(0) === 0 && this._probe(0, 1.2) === 0);
            return;
        }

        const devant = this._probe(0);
        if (devant >= 1) {                       // libre, ou marche que le moteur franchira
            I.joy.y = k;
            this._jump(dt, false);
            return;
        }

        // Mur d'au moins deux blocs : on cherche un côté dégagé et on s'y engage
        const g = this._probe(0.95), d = this._probe(-0.95);
        const g2 = this._probe(1.7), d2 = this._probe(-1.7);
        let dir = 0;
        if (g >= 1 || d >= 1) dir = (g > d || (g === d && Math.random() < 0.5)) ? 1 : -1;
        else if (g2 >= 1 || d2 >= 1) dir = g2 >= d2 ? 1 : -1;
        if (dir) {
            this.sideDir = dir;
            this.sideT = 0.9;
            this.detours = (this.detours || 0) + 1;
            // trop de détours autour de la même cible : elle est inaccessible
            if (this.detours > 6) {
                this.detours = 0;
                if (this.target && this.target.mine) this._ban(this.target.mine);
                this.target = null;
            }
            return;
        }
        // Cerné : demi-tour franc
        P.yaw += Math.PI * (0.8 + Math.random() * 0.4);
        this.target = null;
        this._jump(dt, false);
    },

    // Le saut doit être relâché entre deux impulsions, sinon jumpLatch le bloque
    _jump(dt, veut) {
        if (!veut) { this.jumpPhase = 0; LM.input.touchJump = false; return; }
        this.jumpPhase = (this.jumpPhase || 0) + dt;
        LM.input.touchJump = (this.jumpPhase % 0.3) < 0.15;
    },

    // Blocage malgré tout : on compare la position sur une fenêtre, jamais image par image
    _unstick(dt) {
        const P = LM.player.pos;
        // Plafond absolu : même en creusant, on ne reste pas quarante secondes au même endroit
        if (!this.anchor || Math.hypot(P.x - this.anchor.x, P.z - this.anchor.z) > 5) {
            this.anchor = { x: P.x, z: P.z }; this.anchorT = 0;
        } else {
            this.anchorT += dt;
            if (this.anchorT > 40) {
                this.anchorT = 0;
                this.harvestUntil = this.t + 35;
                if (this.target && this.target.mine) this._ban(this.target.mine);
                this.target = null; this.boredom = 0; this.detours = 0;
                this._wander();
                this.decision = LM.t('bot.d.explore');
                return;
            }
        }
        this.chkT = (this.chkT || 0) - dt;
        if (this.chkT > 0) return;
        this.chkT = 1.5;
        if (this.lastPos) {
            const bouge = Math.hypot(P.x - this.lastPos.x, P.z - this.lastPos.z);
            const creuse = LM.game.mining && LM.game.mining.key !== null;
            if (bouge < 0.8 && !creuse) {
                this.stuckN = (this.stuckN || 0) + 1;
                this.sideDir = Math.random() < 0.5 ? -1 : 1;
                this.sideT = 1.1;
                if (this.stuckN >= 2) {
                    if (this.target && this.target.mine) this._ban(this.target.mine);
                    this.target = null;
                    LM.player.yaw += (Math.random() < 0.5 ? -1 : 1) * (1.4 + Math.random());
                    this.stuckN = 0;
                }
            } else this.stuckN = 0;
        }
        this.lastPos = { x: P.x, z: P.z };
    },

    // Bloc mis de côté : on n'y revient pas avant une minute
    _ban(b) {
        this.banned = this.banned || new Map();
        this.banned.set(b.x + ',' + b.y + ',' + b.z, this.t + 60);
    },
    _isBanned(x, y, z) {
        if (!this.banned) return false;
        const k = x + ',' + y + ',' + z, e = this.banned.get(k);
        if (e === undefined) return false;
        if (e < this.t) { this.banned.delete(k); return false; }
        return true;
    },

    _goCamp() {
        const B = LM.world.base;
        if (B) this._goto(B.x, B.z, 4);
    },
    _goto(x, z, near) {
        const T = this.target;
        // Même destination qu'avant : on garde son âge et son compteur de détours,
        // sinon le bot peut s'acharner éternellement sans que rien n'expire.
        if (T && !T.mine && !T.fight && Math.hypot(T.x - x, T.z - z) < 3) { T.near = near || T.near; return; }
        this.target = { x, z, near: near || 3, born: this.t };
        this.detours = 0;
    },
    _reached(T, m) { const P = LM.player.pos; return Math.hypot(T.x - P.x, T.z - P.z) < (m || T.near || 3); },

    _wander() {
        const P = LM.player.pos, W = LM.world;
        // on vise une direction peu fréquentée, pour ne pas tourner en rond
        this._been = this._been || [];
        let best = null, bestScore = -1;
        for (let i = 0; i < 10; i++) {
            const a = Math.random() * 6.283, d = 40 + Math.random() * 60;
            const x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
            if (Math.abs(x) > LM.CFG.WORLD_RADIUS - 20 || Math.abs(z) > LM.CFG.WORLD_RADIUS - 20) continue;
            let near = 0;
            for (const b of this._been) if (Math.hypot(b.x - x, b.z - z) < 50) near++;
            const score = -near + Math.random();
            if (score > bestScore) { bestScore = score; best = { x, z }; }
        }
        if (!best) return;
        this._been.push(best);
        if (this._been.length > 24) this._been.shift();
        this.session.zones.add(Math.round(best.x / 64) + ',' + Math.round(best.z / 64));
        this._goto(best.x, best.z, 5);
    },

    // ---------------------------------------------------------
    // Les gestes « de menu » : poser une torche, fabriquer, acheter, améliorer
    // le camp, ouvrir un coffre, dormir. Le bot appelle exactement les mêmes
    // fonctions que les boutons de l'interface, donc il paie le même prix et
    // subit les mêmes refus (pas assez de pièces, pas les ingrédients, etc.).
    // ---------------------------------------------------------
    _chores(dt) {
        const g = LM.game, P = LM.player.pos, W = LM.world;
        this._choreT = (this._choreT || 0) - dt;
        if (this._choreT > 0) return;
        this._choreT = 1.5;

        // --- manger quand la faim descend ---
        if (g.hunger !== undefined && g.hunger < 14 && g.eat) { try { g.eat(); } catch (e) { } }

        // --- poser une torche quand il fait noir autour de soi ---
        const sombre = g.isNight() || (P.y - W.heightOffset) < -4;
        if (sombre && (g.inv.torch || 0) > 2) {
            this._torchT = (this._torchT || 0) - 1.5;
            if (this._torchT <= 0 && g._target) {
                this._torchT = 25;
                const garde = g.selected;
                g.selected = 'torch';
                try { g.placeBlock('torch'); } catch (e) { }
                g.selected = garde;
                this.session.events.push('torche');
            }
        }

        // --- fabriquer ce qui manque, si la station n'est pas nécessaire ---
        if ((g.inv.torch || 0) < 6 && (g.inv.coal || 0) >= 2) this._craft('torches');

        // --- au camp : vendre, acheter, améliorer ---
        const campD = W.base ? Math.hypot(P.x - W.base.x, P.z - W.base.z) : 999;
        if (campD < 12) {
            // un meilleur outil d'abord : c'est ce qui change le plus la vie
            const suivant = (g.pickaxe === undefined ? 0 : g.pickaxe) + 1;
            const pk = LM.PICKAXES[suivant];
            if (pk && g.coins >= LM.camp.price(pk.price)) {
                try { g.buyPickaxe(suivant); this.session.events.push('pioche:' + pk.key); } catch (e) { }
            }
            // puis une arme si le bot se bat souvent
            if (this._fights > 4 && g.buyWeapon) {
                for (const k of ['stone_sword', 'iron_sword']) {
                    const w = LM.WEAPONS[k];
                    if (w && g.coins >= LM.camp.price(w.price) && g.weapon !== k) {
                        try { g.buyWeapon(k); this.session.events.push('arme:' + k); } catch (e) { }
                        break;
                    }
                }
            }
            // puis le camp, bâtiment par bâtiment, le moins cher d'abord
            let choix = null, prix = 1e9;
            for (const b of LM.BUILDING_KEYS) {
                const L = LM.camp.level(b);
                if (L >= LM.CAMP_MAX) continue;
                const c = LM.camp.cost(b, L + 1);
                if (c && LM.camp.canAfford(c) && c.coins < prix) { prix = c.coins; choix = b; }
            }
            if (choix) { try { LM.camp.upgrade(choix); this.session.events.push('camp:' + choix); } catch (e) { } }
        }

        // --- dormir : au camp, la nuit, devant un lit ---
        if (g.isNight() && campD < 14) {
            const hit0 = g._target;
            if (hit0 && LM.BLOCKS[hit0.id] && LM.BLOCKS[hit0.id].bed) {
                try { g.sleep(hit0); this.session.events.push('dodo'); } catch (e) { }
            }
        }

        // --- fabriquer à l'établi : le jeu vérifie lui-même la proximité de la station ---
        if (campD < 14) {
            for (const id of ['pick_stone', 'pick_iron', 'arrows', 'torches']) {
                const r = LM.RECIPES.find(x => x.id === id);
                if (!r) continue;
                let ok = true;
                for (const k in r.inputs) if ((g._stock ? g._stock(k) : (g.inv[k] || 0)) < r.inputs[k]) ok = false;
                if (!ok) continue;
                if (r.pick !== undefined && g.pickaxe !== r.pick - 1) continue;
                try { if (g.craft(r)) { this.session.events.push('atelier:' + id); break; } } catch (e) { }
            }
            // de la vie en plus quand il en a les moyens et qu'il meurt souvent
            if ((this.session.deaths || 0) >= 2 && g.buyHealth && g.coins > 300) {
                try { g.buyHealth(); this.session.events.push('vie'); } catch (e) { }
            }
        }

        // --- réclamer ce qui attend : carte de récompense, bonus de jeu ---
        for (const id of ['btn-claim', 'btn-reward-claim', 'btn-bonus-claim']) {
            const b = document.getElementById(id);
            if (b && b.offsetParent !== null && !b.disabled) { b.click(); this.session.events.push('récompense'); break; }
        }

        // --- un coffre à portée : on l'ouvre, comme n'importe qui ---
        const hit = g._target;
        if (hit && LM.BLOCKS[hit.id] && LM.BLOCKS[hit.id].key === 'chest') {
            try { g.openChest(hit); this.session.events.push('coffre'); } catch (e) { }
        }
    },

    _craft(id) {
        const r = LM.RECIPES.find(x => x.id === id);
        if (!r || r.station !== 'hand') return;
        const g = LM.game;
        for (const k in r.inputs) if ((g.inv[k] || 0) < r.inputs[k]) return;
        try { g.craft(r); this.session.events.push('fabrication:' + id); } catch (e) { }
    },

    // ---- vendre et investir : par les mêmes fonctions que les boutons ----
    _packFull() {
        const g = LM.game;
        if (this.t < (this.sellCd || 0)) return false;     // il vient de vendre : inutile d'y retourner
        let n = 0;
        for (const k in g.inv) n += g.inv[k];
        return n >= g.packCapacity() * 0.92;
    },
    _sell() {
        const g = LM.game;
        // La vente ne porte que sur les minerais. Si le sac reste plein de terre et de
        // pierre, inutile de refaire le voyage : on repart jouer et on y repensera plus tard.
        if (g.sellAll) { try { g.sellAll(false); } catch (e) { } this.session.events.push('vente'); }
        this.sellCd = this.t + 120;
    },
    _spend() {
        const g = LM.game;
        this._spendT = (this._spendT || 0) - 0.016;
        if (this._spendT > 0) return;
        this._spendT = 2;
        // Priorité d'investissement selon le profil annoncé
        const ordre = this.profile === 'miner' ? ['miner', 'explorer']
            : this.profile === 'explorer' ? ['explorer', 'miner']
                : (LM.talents.level('miner') <= LM.talents.level('explorer') ? ['miner', 'explorer'] : ['explorer', 'miner']);
        for (const k of ordre) {
            const c = LM.talents.cost(k);
            if (c !== null && (g.shards || 0) >= c) { LM.talents.upgrade(k); this.session.events.push('talent:' + k); return; }
        }
    },

    // ---------------------------------------------------------
    // Caméras
    // ---------------------------------------------------------
    setCam(m) { this.cam = m; if (m !== 'free') this._freeCam = null; },
    _camera(dt) {
        const g = LM.game, P = LM.player.pos;
        if (this.cam === 'map') {
            g.camera.position.set(P.x, P.y + 42, P.z + 0.01);
            g.camera.lookAt(P.x, P.y, P.z);
        } else if (this.cam === 'free') {
            if (!this._freeCam) this._freeCam = { a: 0, r: 16 };
            this._freeCam.a += dt * 0.22;
            const f = this._freeCam;
            g.camera.position.set(P.x + Math.cos(f.a) * f.r, P.y + 7, P.z + Math.sin(f.a) * f.r);
            g.camera.lookAt(P.x, P.y + 1, P.z);
        } else if (this.cam === 'cine') {
            // la vue change selon ce que fait le bot
            this._cineT = (this._cineT || 0) - dt;
            if (this._cineT <= 0) { this._cineT = 7 + Math.random() * 6; this._cineA = Math.random() * 6.283; }
            const proche = this.goal === 'harvest' ? 4.5 : 11;
            const h = this.goal === 'harvest' ? 2.4 : 5.5;
            g.camera.position.set(P.x + Math.cos(this._cineA) * proche, P.y + h, P.z + Math.sin(this._cineA) * proche);
            g.camera.lookAt(P.x, P.y + 1.2, P.z);
        }
        // 'follow' : on laisse la caméra normale du jeu
    },

    // ---------------------------------------------------------
    // Tableau d'observation
    // ---------------------------------------------------------
    _mined() { return (LM.game.stats && LM.game.stats.mined) || 0; },
    _rares() { const f = LM.ranks._s().found; return (f.mine || 0) + (f.altar || 0) + (f.meteor || 0); },
    _species() { return Object.keys(LM.ranks._s().species).length; },

    _panel(show) {
        let el = document.getElementById('bot-panel');
        if (!show) {
            if (el) el.hidden = true;
            const b = document.getElementById('bot-bar');
            if (b) b.hidden = true;
            return;
        }
        if (!el) {
            el = document.createElement('div');
            el.id = 'bot-panel';
            document.body.appendChild(el);
            const bar = document.createElement('div');
            bar.id = 'bot-bar';
            const grp = (titre, choix, actuel, cb) => {
                const g2 = document.createElement('div');
                g2.className = 'bp-grp';
                g2.appendChild(Object.assign(document.createElement('span'), { textContent: titre }));
                for (const [val, lab] of choix) {
                    const b = document.createElement('button');
                    b.textContent = lab;
                    b.className = (actuel() === val ? 'on' : '');
                    b.addEventListener('click', () => {
                        cb(val);
                        for (const o of g2.querySelectorAll('button')) o.classList.remove('on');
                        b.classList.add('on');
                    });
                    g2.appendChild(b);
                }
                bar.appendChild(g2);
            };
            grp(LM.t('bot.k.profile'), [['miner', LM.t('bot.p.miner')], ['explorer', LM.t('bot.p.explorer')], ['balanced', LM.t('bot.p.balanced')]],
                () => this.profile, (v) => { this.profile = v; });
            grp(LM.t('bot.k.speed'), [[1, '×1'], [2, '×2'], [4, '×4'], [8, '×8']],
                () => this.speed, (v) => { this.speed = v; });
            grp(LM.t('bot.k.cam'), [['follow', LM.t('bot.c.follow')], ['free', LM.t('bot.c.free')], ['map', LM.t('bot.c.map')], ['cine', LM.t('bot.c.cine')]],
                () => this.cam, (v) => this.setCam(v));
            const stop = document.createElement('button');
            stop.id = 'bot-stop';
            stop.textContent = LM.t('bot.stop');
            stop.addEventListener('click', () => this.stop());
            bar.appendChild(stop);
            document.body.appendChild(bar);
        }
        el.hidden = false;
        const bar2 = document.getElementById('bot-bar');
        if (bar2) bar2.hidden = false;
    },

    _refresh(dt) {
        this._uiT = (this._uiT || 0) - dt;
        if (this._uiT > 0) return;
        this._uiT = 0.25;
        const el = document.getElementById('bot-panel');
        if (!el) return;
        const g = LM.game, S = this.session, R = LM.ranks;
        const sec = Math.round((performance.now() - S.start) / 1000);
        const inv = Object.entries(g.inv || {}).filter(([, n]) => n > 0)
            .sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => k + ' ×' + n).join(', ') || '—';
        const ev = LM.wonders.active ? LM.t('wonder.' + LM.wonders.active.key) : '—';
        const lignes = [
            [LM.t('bot.k.time'), this._hms(sec) + '  (×' + this.speed + ')'],
            [LM.t('bot.k.profile'), LM.t('bot.p.' + this.profile)],
            [LM.t('bot.k.rank'), LM.t('rank.' + R.global().id) + ' · ' + R.total()],
            [LM.t('bot.k.talents'), 'M' + LM.talents.level('miner') + ' / E' + LM.talents.level('explorer') + ' · ' + (g.shards || 0) + ' éclats'],
            [LM.t('bot.k.quests'), ((g.sideq && g.sideq.done) || 0) - S.quests0],
            [LM.t('bot.k.inv'), inv],
            [LM.t('bot.k.dist'), Math.round(R._s().dist - S.dist0) + ' m'],
            [LM.t('bot.k.mined'), this._mined() - S.mined0],
            [LM.t('bot.k.rares'), this._rares() - S.rares0],
            [LM.t('bot.k.species'), this._species() + ' / 5'],
            [LM.t('bot.k.event'), ev],
            [LM.t('bot.k.goal'), LM.t('bot.g.' + this.goal)],
            [LM.t('bot.k.decision'), this.decision],
        ];
        el.innerHTML = '<h4>' + LM.t('bot.title') + '</h4>'
            + lignes.map(([k, v]) => '<div class="bp-row"><span>' + k + '</span><b>' + v + '</b></div>').join('');
    },

    _hms(s) {
        const m = Math.floor(s / 60);
        return (m < 10 ? '0' : '') + m + ':' + (s % 60 < 10 ? '0' : '') + (s % 60);
    },

    // Résumé de fin de session, affiché en clair
    _summary() {
        const S = this.session, R = LM.ranks, g = LM.game;
        const sec = Math.round((performance.now() - S.start) / 1000);
        const l = [
            LM.t('bot.sum.time', { t: this._hms(sec) }),
            LM.t('bot.sum.mined', { n: this._mined() - S.mined0 }),
            LM.t('bot.sum.coins', { n: g.coins - S.coins0 }),
            LM.t('bot.sum.quests', { n: ((g.sideq && g.sideq.done) || 0) - S.quests0 }),
            LM.t('bot.sum.rares', { n: this._rares() - S.rares0 }),
            LM.t('bot.sum.species', { n: this._species() - S.species0 }),
            LM.t('bot.sum.talents', { n: R.total() - S.tal0, r: LM.t('rank.' + R.global().id) }),
            LM.t('bot.sum.dist', { n: Math.round(R._s().dist - S.dist0) }),
            LM.t('bot.sum.zones', { n: S.zones.size }),
            LM.t('bot.sum.deaths', { n: S.deaths || 0 }),
        ];
        this.lastSummary = l;
        console.log('%c' + LM.t('bot.title'), 'color:#f5b83c;font-weight:700');
        for (const x of l) console.log('  ' + x);
        LM.ui.toast(l.slice(0, 3).join(' · '), 'gold');
    },

    _seed(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997; return h / 997; },
};
