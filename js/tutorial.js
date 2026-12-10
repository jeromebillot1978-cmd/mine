// =============================================================
// LorenMine 2.6 — Tutoriel de démarrage en 3 étapes (nouveaux joueurs, mode Survival)
//
//  Étape 1 « Premières ressources » : miner 20 blocs de terre ou de pierre      → +50 or
//  Étape 2 « Construire son camp »  : bâtir l'abri (Maison du camp, niveau 1)
//                                     et poser un coffre (offert au début de l'étape) → +100 or + pioche suivante
//  Étape 3 « Survivre à la nuit »   : récupérer de la nourriture, obtenir une arme,
//                                     allumer un feu (torche ou four)            → coffre rare + 200 or
//                                                                                  + Tour de guet niveau 1 (détecteur de minerais rares)
//  Fin : « Tu es désormais un véritable mineur. Demain un coffre gratuit t'attendra. »
//
// Progression sauvegardée dans la partie (stats.tutorial), donc par le stockage de la plateforme
// (Playgama impose son stockage ; localStorage sert de secours hors Playgama).
// Les joueurs qui avaient déjà commencé une partie ne voient pas le tutoriel.
// =============================================================
window.LM = window.LM || {};

LM.tutorial = {
    // Définition des étapes : objectifs { id, n (quantité), test(type, key) → nombre à ajouter }
    STEPS: [
        {
            key: 's1', reward: { coins: 50 },
            goals: [{ id: 'blocks', n: 20, on: (t, k) => t === 'mine' && k !== 'chest' && k !== 'trader' ? 1 : 0 }],      // tout bloc miné compte
        },
        {
            key: 's2', reward: { coins: 100, pick: true },
            goals: [
                { id: 'shelter', n: 1, on: (t, k) => t === 'camp' && k === 'house' ? 1 : 0 },
                { id: 'chest', n: 1, on: (t, k) => t === 'place' && k === 'chest' ? 1 : 0 },
            ],
        },
        {
            key: 's3', reward: { coins: 200, chest: 4, tower: true },
            goals: [
                { id: 'food', n: 1, on: (t) => t === 'food' ? 1 : 0 },
                { id: 'weapon', n: 1, on: (t, k) => (t === 'weapon') || (t === 'craft' && (LM.RECIPES.find(r => r.id === k) || {}).weapon) ? 1 : 0 },
                { id: 'fire', n: 1, on: (t, k) => t === 'place' && (k === 'torch' || k === 'furnace') ? 1 : 0 },
            ],
        },
    ],

    st() { return LM.game.stats.tutorial; },
    active() { const s = LM.game && LM.game.stats && LM.game.stats.tutorial; return !!(s && !s.done && LM.game.mode === 'survival'); },
    step() { return this.active() ? this.STEPS[this.st().step] : null; },
    // Le loup d'introduction attend la fin de l'étape 1
    blocksWolf() { return this.active() && this.st().step === 0; },

    // ---------------- Démarrage (après le chargement de la partie) ----------------
    start() {
        const g = LM.game;
        document.body.classList.remove('tuto');
        if (g.mode !== 'survival') return this._hideTracker();
        let s = g.stats.tutorial;
        if (!s) {
            // Nouveau joueur seulement : partie toute neuve (sinon le tutoriel est marqué comme passé)
            const fresh = (g.questIndex || 0) <= 1 && (g.stats.mined || 0) < 30 && !LM.BUILDING_KEYS.some(k => LM.camp.level(k));
            s = g.stats.tutorial = fresh ? { step: 0, prog: {}, done: false, food0: this._food() } : { done: true, skipped: true };
            g._saveSoon();
        }
        if (s.done) return this._hideTracker();
        document.body.classList.add('tuto');
        this._renderTracker();
        // Fenêtre de l'étape en cours (petit délai : le monde finit de s'afficher)
        clearTimeout(this._openT);
        // 3.4 : l'étape 1 ne bloque plus l'écran : un bandeau + le suivi, le joueur mine tout de suite
        this._openT = setTimeout(() => {
            if (!this.active()) return;
            if (this.st().step === 0) LM.onboard._title(LM.t('tuto.s1.title'), LM.t('tuto.s1.banner'));
            else this.openWindow(this.st().step);
        }, 900);
    },

    // ---------------- Événements du jeu ----------------
    // Appelé par questEvent (mine, place, craft…), le camp (camp) et la boutique (weapon)
    onEvent(type, key, amount) {
        if (!this.active()) return;
        const s = this.st(), step = this.STEPS[s.step];
        let changed = false;
        for (const goal of step.goals) {
            const cur = s.prog[goal.id] || 0;
            if (cur >= goal.n) continue;
            const add = goal.on(type, key) ? (amount || 1) : 0;
            if (!add) continue;
            s.prog[goal.id] = Math.min(goal.n, cur + add);
            changed = true;
            if (s.prog[goal.id] >= goal.n) { this._tick = goal.id; LM.audio.play('coin'); }
        }
        if (!changed) return;
        this._renderTracker();
        if (step.goals.every(gl => (s.prog[gl.id] || 0) >= gl.n)) this._completeStep();
        else LM.game._saveSoon();
    },
    // Nourriture : surveillée en continu (viande, pommes, viande cuite gagnées depuis le début de l'étape 3)
    update(dt) {
        if (!this.active() || this.st().step !== 2) return;
        this._foodT = (this._foodT || 0) - dt;
        if (this._foodT > 0) return;
        this._foodT = 0.5;
        const s = this.st();
        if (s.food0 === undefined) s.food0 = this._food();
        if (this._food() > s.food0) this.onEvent('food');
        else if (this._food() < s.food0) s.food0 = this._food();     // mangé entre-temps : nouvelle référence
    },
    _food() { const g = LM.game, m = g.mats || {}; return (m.raw_meat || 0) + (m.cooked_meat || 0) + (g.inv.apple || 0) + (m.apple || 0) + (g.inv.bread || 0) + (g.inv.berries || 0) + (g.inv.stew || 0); },

    // Prix de l'abri pendant le tutoriel : la Maison niveau 1 ne coûte que des pièces
    tweakCost(k, L, c) {
        if (this.active() && this.st().step === 1 && k === 'house' && L === 1) return { coins: c.coins, ores: [] };
        return c;
    },

    // ---------------- Validation d'une étape ----------------
    _completeStep() {
        const g = LM.game, s = this.st(), step = this.STEPS[s.step], r = step.reward;
        if (r.coins) g.addCoins(r.coins);
        let extra = '';
        if (r.pick && g.pickaxe < LM.PICKAXES.length - 1) {
            g.pickaxe = Math.max(g.pickaxe, 1);
            extra = LM.t('tuto.unlockPick', { p: LM.t('item.' + LM.PICKAXES[g.pickaxe].key) });
        }
        if (r.tower && !LM.camp.level('watchtower')) {
            g.buildings.watchtower = 1; g.camp.built++;
            LM.camp.applyEffects(); LM.camp._refreshBuilding('watchtower', true);
            extra = LM.t('tuto.unlockOres');
        }
        if (r.chest) {
            const loot = g.rollChestLoot(r.chest);
            LM.rewards.offer({ kind: 'tutorial', title: LM.t('tuto.rareChest'), coins: loot.coins, items: loot.items, placement: 'special_chest' });
        }
        LM.audio.play('quest');
        this._celebrate();
        LM.platform.track('tutorial_step', { step: s.step + 1 });
        LM.telemetry.complete('tutorial', 'tuto_' + (s.step + 1), s.step + 1);
        if (s.step + 1 >= this.STEPS.length) LM.platform.track('milestone', { milestone_id: 'tutorial_completed', step_index: this.STEPS.length });
        const done = s.step + 1 >= this.STEPS.length;
        this._result = { step: s.step, coins: r.coins, extra };
        if (done) { s.done = true; document.body.classList.remove('tuto'); }
        else {
            s.step++; s.prog = {};
            if (s.step === 1) this._giveChest();
            if (s.step === 2) s.food0 = this._food();
        }
        g._refreshHud(); LM.ui.renderHotbar();
        g.saveGame();
        this._renderTracker();
        // Fenêtre : récompense de l'étape puis présentation de la suivante (ou fin du tutoriel)
        setTimeout(() => this.openWindow(done ? 'end' : s.step, this._result), 650);
    },
    // Le coffre de l'étape 2 est offert : il suffit de le poser
    _giveChest() {
        const g = LM.game;
        g.addItem('chest', 1);
        g.selected = 'chest';
        LM.ui.renderHotbar();
    },

    // ---------------- Fenêtre du tutoriel ----------------
    // what = 0 | 1 | 2 (présentation d'une étape) ou 'end' ; res = récompense de l'étape qui vient d'être validée
    openWindow(what, res) {
        const el = document.getElementById('panel-tuto');
        if (!el || LM.game.dead) return;
        const box = el.querySelector('.tt-body');
        const n = this.STEPS.length;
        const stepIdx = what === 'end' ? n : what;
        // Pastilles d'étapes (1 — 2 — 3)
        el.querySelector('.tt-steps').innerHTML = this.STEPS.map((_, i) => `<span class="${i < stepIdx ? 'done' : i === stepIdx ? 'cur' : ''}">${i < stepIdx ? '✓' : i + 1}</span>`).join('<i></i>');
        let html = '';
        if (res) {
            html += `<div class="tt-win"><div class="tt-check"></div><div><b>${LM.t('tuto.stepDone', { n: res.step + 1 })}</b><span>+${res.coins} ${LM.t('ui.coins')}${res.extra ? ' · ' + res.extra : ''}</span></div></div>`;
        }
        if (what === 'end') {
            html += `<h2>${LM.t('tuto.endTitle')}</h2><p>${LM.t('tuto.endText')}</p><p class="tt-hint">${LM.t('tuto.endHint')}</p>`;
            el.querySelector('.tt-continue').textContent = LM.t('tuto.play');
        } else {
            const step = this.STEPS[what];
            html += `<div class="tt-kicker">${LM.t('tuto.step', { n: what + 1, t: n })}</div><h2>${LM.t('tuto.' + step.key + '.title')}</h2><p>${LM.t('tuto.' + step.key + '.text')}</p>`;
            html += '<ul class="tt-goals">' + step.goals.map(gl => `<li><span class="tt-box"></span>${LM.t('tuto.goal.' + gl.id, { n: gl.n })}</li>`).join('') + '</ul>';
            const rw = step.reward;
            html += `<div class="tt-reward">${LM.t('tuto.rewardLabel')} <b>+${rw.coins} ${LM.t('ui.coins')}</b>${rw.pick ? ' · ' + LM.t('tuto.rPick') : ''}${rw.chest ? ' · ' + LM.t('tuto.rChest') : ''}${rw.tower ? ' · ' + LM.t('tuto.rOres') : ''}</div>`;
            // 3.4 : étape 2, la fenêtre construit l'abri en un clic (au lieu d'aller chercher le Camp)
            this._buildOnClose = what === 1 && !LM.camp.level('house');
            el.querySelector('.tt-continue').textContent = LM.t(this._buildOnClose ? 'tuto.buildShelter' : 'tuto.continue');
        }
        if (what === 'end' || typeof what !== 'number') this._buildOnClose = false;
        box.innerHTML = html;
        box.classList.remove('tt-in'); void box.offsetWidth; box.classList.add('tt-in');
        this._winWhat = what;
        LM.ui.open('panel-tuto');
    },
    closeWindow() {
        LM.ui.close();
        LM.game._focusGame && LM.game._focusGame();
        if (this._buildOnClose) {
            this._buildOnClose = false;
            if (this.active() && this.st().step === 1 && !LM.camp.level('house') && !LM.camp.upgrade('house')) LM.game.openCamp();
            if (this.active() && this.st().step === 1) setTimeout(() => LM.onboard._title(LM.t('tuto.chestTitle'), LM.t(LM.game.touchMode ? 'tuto.chestSubTouch' : 'tuto.chestSub')), 500);
        }
        // 3.2 : après « mission accomplie », pub plein écran possible (pause naturelle, règles habituelles)
        if (this._winWhat === 'mission' && LM.missions && LM.missions._adAfterWin) { LM.missions._adAfterWin = false; setTimeout(() => LM.game.naturalBreakAd('mission'), 400); }
        // Après la fin : annonce de la quête des étoiles
        if (this._winWhat === 'end' && LM.onboard && !LM.game.stats.dog) {
            setTimeout(() => LM.onboard._title(LM.t('onb.starsTitle'), LM.t('onb.starsSub', { n: 0, t: LM.dog.STARS }), 'stars'), 600);
        }
    },

    // ---------------- Suivi compact pendant le jeu (remplace la carte de quête) ----------------
    _renderTracker() {
        const el = document.getElementById('tuto-tracker');
        if (!el) return;
        if (!this.active()) { el.hidden = true; return; }
        const s = this.st(), step = this.STEPS[s.step];
        const total = step.goals.reduce((a, gl) => a + gl.n, 0);
        const got = step.goals.reduce((a, gl) => a + Math.min(gl.n, s.prog[gl.id] || 0), 0);
        el.hidden = false;
        el.querySelector('.tk-title').textContent = LM.t('tuto.step', { n: s.step + 1, t: this.STEPS.length }) + ' · ' + LM.t('tuto.' + step.key + '.title');
        el.querySelector('.tk-goals').innerHTML = step.goals.map(gl => {
            const v = Math.min(gl.n, s.prog[gl.id] || 0), ok = v >= gl.n;
            return `<li class="${ok ? 'ok' : ''}${this._tick === gl.id ? ' pop' : ''}"><span class="tt-box"></span>${LM.t('tuto.goal.' + gl.id, { n: gl.n })}${gl.n > 1 ? ` <b>${v} / ${gl.n}</b>` : ''}</li>`;
        }).join('');
        this._tick = null;
        el.querySelector('.tk-bar div').style.width = Math.round(got / total * 100) + '%';
    },
    _hideTracker() { const el = document.getElementById('tuto-tracker'); if (el) el.hidden = true; document.body.classList.remove('tuto'); },

    // Célébration : éclat lumineux au centre de l'écran + confettis + poussière dorée autour du joueur
    _celebrate() {
        const fx = document.getElementById('tuto-fx');
        if (fx) {
            fx.innerHTML = '';
            const colors = ['#00f0ff', '#ff2bd6', '#ffe14a', '#7dff6a'];
            for (let i = 0; i < 40; i++) {
                const c = document.createElement('i');
                const a = Math.random() * Math.PI * 2, d = 120 + Math.random() * 260;
                c.style.setProperty('--dx', Math.cos(a) * d + 'px'); c.style.setProperty('--dy', Math.sin(a) * d + 'px');
                c.style.background = colors[i % colors.length];
                c.style.animationDelay = Math.random() * 0.15 + 's';
                fx.appendChild(c);
            }
            fx.classList.remove('go'); void fx.offsetWidth; fx.classList.add('go');
        }
        const P = LM.player.pos;
        if (LM.decor && LM.decor.puff) LM.decor.puff(P.x, P.y + 1, P.z, 20);
    },
};
