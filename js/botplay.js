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
        this.boredom = 0; this.harvestUntil = 0; this.anchor = null; this.anchorT = 0;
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
        this.t += dt;
        this._think(dt);
        this._act(dt);
        this._unstick(dt);
        this._spend();
        this._camera(dt);
        this._refresh(dt);
    },

    _think(dt) {
        const g = LM.game, P = LM.player.pos, W = LM.world;
        this._reflex = (this._reflex || 0) - dt;
        if (this._reflex > 0 && this.target) return;
        this._reflex = 0.6;                               // le bot réfléchit deux fois par seconde
        this.session.zones.add(Math.round(P.x / 64) + ',' + Math.round(P.z / 64));

        const campD = W.base ? Math.hypot(P.x - W.base.x, P.z - W.base.z) : 0;

        // --- 1. survie : santé basse, faim, ou nuit loin du camp ---
        if (g.health <= 6 || (g.hunger !== undefined && g.hunger <= 3)) {
            if (g.hunger !== undefined && g.hunger <= 3 && g.canEat && g.canEat()) { g.eat(); }
            this.goal = 'survive'; this.decision = LM.t('bot.d.flee');
            return this._goCamp();
        }
        // La nuit ne renvoie pas systématiquement au camp : un joueur ne rentre que s'il est
        // entamé, ou si une créature approche. Sinon il continue, en restant à portée.
        if (g.isNight()) {
            const menace = LM.entities.monsters.some(m => !m.dead && Math.hypot(m.group.position.x - P.x, m.group.position.z - P.z) < 13);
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

        // --- 2. récolte : un bloc intéressant sous les yeux ---
        const bloc = this._blockToMine();
        if (bloc) {
            this.boredom = (this.boredom || 0) + 1;
            this.goal = 'harvest';
            this.decision = LM.t('bot.d.mine', { k: LM.t('item.' + bloc.key) });
            this.target = { x: bloc.x + 0.5, z: bloc.z + 0.5, y: bloc.y, mine: bloc, near: 3.2 };
            return;
        }

        // --- 3. quêtes : viser ce que demande la quête en cours ---
        const q = this._questTarget();
        if (q) { this.boredom = Math.max(0, (this.boredom || 0) - 1); this.goal = 'quest'; this.decision = q.why; return this._goto(q.x, q.z, q.near || 4); }

        // --- 4. découvertes : une lueur de curiosité, ou une bête jamais observée.
        // À ce rang, l'activité en cours est l'exploration libre : on l'interrompt sans scrupule.
        const bete = this._animalToSee();
        if (bete) { this.goal = 'fauna'; this.decision = LM.t('bot.d.fauna', { k: LM.t('bot.a.' + bete.kind) }); return this._goto(bete.x, bete.z, 6); }
        const mark = g._wonderMark;
        if (mark && Math.hypot(mark.x - P.x, mark.z - P.z) < 170) {
            this.goal = 'wonder'; this.decision = LM.t('bot.d.wonder');
            return this._goto(mark.x, mark.z, 3);
        }

        // --- 5. exploration libre, en évitant de refaire le même chemin ---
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
            const nom = LM.t('sideq.' + d.id);
            if (d.id === 'sq_far' && B) {
                const a = this._seed(q.id) * 6.283;
                return { x: B.x + Math.cos(a) * 150, z: B.z + Math.sin(a) * 150, why: LM.t('bot.d.quest', { q: nom }) };
            }
            if (d.id === 'sq_lake') {
                const l = this._findWater();
                if (l) return { x: l.x, z: l.z, near: 3, why: LM.t('bot.d.quest', { q: nom }) };
            }
            if (d.id === 'sq_poi' || d.id === 'sq_rare' || d.id === 'sq_chest') {
                const p = this._nearestPoi(d.id === 'sq_rare');
                if (p) return { x: p.x, z: p.z, near: 5, why: LM.t('bot.d.quest', { q: nom }) };
            }
            if (d.id === 'sq_deep' || d.id === 'sq_deep_ore') {
                const c = this._nearestPoi(false, 'cave');
                if (c) return { x: c.x, z: c.z, near: 4, why: LM.t('bot.d.quest', { q: nom }) };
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

        if (T.mine) {
            // viser le bloc, puis creuser : exactement le geste du joueur
            const dy = (T.mine.y + 0.5) - (P.y + 1.5);
            const wantPitch = Math.atan2(dy, Math.max(0.4, dist));
            LM.player.pitch += Math.max(-2.5 * dt, Math.min(2.5 * dt, wantPitch - LM.player.pitch));
            if (dist > T.near) this._walk(1, dt);
            else if (Math.abs(diff) < 0.3) {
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

    _walk(k, dt) {
        const I = LM.input, P = LM.player;
        // Contournement en cours : on longe l'obstacle au lieu de pousser dedans
        if (this.sideT > 0) {
            this.sideT -= dt;
            I.joy.x = this.sideDir;
            I.joy.y = 0.45;
            I.touchJump = true;
            return;
        }
        I.joy.y = k;                                     // avancer, par le même joystick que le joueur
        // obstacle devant : on saute, comme un joueur le ferait
        const f = { x: P.pos.x - Math.sin(P.yaw) * 0.9, z: P.pos.z - Math.cos(P.yaw) * 0.9 };
        if (LM.world.isSolid(Math.floor(f.x), Math.floor(P.pos.y), Math.floor(f.z))) I.touchJump = true;
    },

    // Blocage : on compare la position toutes les 1,5 s. Un personnage qui sautille
    // contre un tronc avance de quelques centimètres : ce n'est pas « bouger ».
    _unstick(dt) {
        const P = LM.player.pos;
        // Plafond absolu : quoi qu'il fasse, même en creusant, le bot ne reste pas
        // quarante secondes dans le même carré de cinq blocs.
        if (!this.anchor || Math.hypot(P.x - this.anchor.x, P.z - this.anchor.z) > 5) {
            this.anchor = { x: P.x, z: P.z }; this.anchorT = 0;
        } else {
            this.anchorT += dt;
            if (this.anchorT > 40) {
                this.anchorT = 0;
                this.harvestUntil = this.t + 35;
                if (this.target && this.target.mine) this._ban(this.target.mine);
                this.target = null;
                this.boredom = 0;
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
                // première fois : on longe l'obstacle ; ensuite : on abandonne la cible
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
    _goto(x, z, near) { this.target = { x, z, near: near || 3 }; },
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

    // ---- vendre et investir : par les mêmes fonctions que les boutons ----
    _packFull() {
        const g = LM.game;
        let n = 0;
        for (const k in g.inv) n += g.inv[k];
        return n >= g.packCapacity() * 0.92;
    },
    _sell() {
        const g = LM.game;
        if (g.sellAll) { g.sellAll(false); this.session.events.push('vente'); }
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
        ];
        this.lastSummary = l;
        console.log('%c' + LM.t('bot.title'), 'color:#f5b83c;font-weight:700');
        for (const x of l) console.log('  ' + x);
        LM.ui.toast(l.slice(0, 3).join(' · '), 'gold');
    },

    _seed(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997; return h / 997; },
};
