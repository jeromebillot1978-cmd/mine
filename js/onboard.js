// =============================================================
// LorenMine 2.4 — Premières secondes et raisons de revenir
//  - message d'accueil « Construis un camp pour survivre » (non bloquant)
//  - coffre de bienvenue gratuit, visible devant le joueur dès l'arrivée (une seule fois)
//  - un loup sauvage dès les premières minutes de chaque session (affaibli, avec une prime)
//  - paliers de session : coffre spécial à 6 min, gros coffre à 10 min (Réclamer ou pub ×2)
//  - production du camp pendant l'absence (8 h max), et annonce du bonus de demain
// Rien ici n'impose de publicité : la pub ×2 reste toujours un choix.
// =============================================================
window.LM = window.LM || {};

LM.onboard = {
    MILESTONES: [{ t: 360, rolls: 3, key: 'm6' }, { t: 600, rolls: 5, key: 'm10' }],
    WOLF_AT: 50,                // s de session avant le loup (s'il est hors du camp)
    OFFLINE_MIN: 10 * 60,       // absence minimale (s) pour une production
    OFFLINE_MAX: 8 * 3600,      // production plafonnée à 8 h

    // Appelé à chaque début de partie Survival (après le chargement de la sauvegarde)
    start(scene) {
        this.scene = scene;
        const g = LM.game;
        this._sess = 0;
        this._done = {};
        this._wolf = null;
        this._wolfDone = false;
        if (this._beam) { scene.remove(this._beam); this._beam = null; }
        if (g.mode !== 'survival') { this._title(null); return; }
        this._offline();
        this._placeWelcomeChest();
        const built = LM.BUILDING_KEYS.reduce((a, k) => a + LM.camp.level(k), 0);
        document.getElementById('btn-camp').classList.toggle('pulse', !built);
        if (LM.tutorial && LM.tutorial.active()) return;     // 2.6 : le tutoriel fait l'accueil
        // Message d'accueil : objectif clair dès la première seconde
        this._title(built ? LM.t('onb.welcomeBack') : LM.t('onb.title'),
            this._chestPending() ? LM.t('onb.subChest') : built ? LM.t('onb.subBack') : LM.t('onb.subCamp'));
        // 2.5 : juste après, la quête des étoiles (tant que le chien n'a pas été gagné)
        clearTimeout(this._starT);
        if (!g.stats.dog) {
            const n = (g.stats.stars || []).length;
            this._starT = setTimeout(() => {
                if (LM.game.mode !== 'survival' || LM.game.stats.dog) return;
                this._title(LM.t('onb.starsTitle'), LM.t(n ? 'onb.starsSubN' : 'onb.starsSub', { n, t: LM.dog.STARS }), 'stars');
            }, 5600);
        }
    },

    update(dt) {
        const g = LM.game;
        if (g.mode !== 'survival' || g.dead) return;
        this._sess += dt;
        // Faisceau au-dessus du coffre de bienvenue
        if (this._beam) {
            this._beam.rotation.y += dt;
            if (!this._chestPending()) { this.scene.remove(this._beam); this._beam = null; }
        }
        this._introWolf();
        // 3.4 : vers 3 min, rappel de ce qui attend le joueur demain (une fois par session)
        if (!this._done.tomorrow && this._sess >= 180 && !LM.ui.openPanel) {
            this._done.tomorrow = true;
            this._title(LM.t('onb.comeBack'), this.tomorrowText(), 'stars');
            LM.platform.track('come_back_hint', {});
        }
        // Paliers de session (indépendants des morts)
        for (const m of this.MILESTONES) {
            if (this._done[m.key] || this._sess < m.t) continue;
            this._done[m.key] = true;
            const loot = g.rollChestLoot(m.rolls);
            LM.rewards.offer({ kind: 'milestone', title: LM.t('onb.milestone', { m: Math.round(m.t / 60) }), coins: loot.coins, items: loot.items, placement: 'special_chest' });
            LM.platform.track('session_milestone', { minutes: Math.round(m.t / 60) });
        }
    },
    // Prochain palier (pour le bandeau) : { t restant, minutes } ou null
    nextMilestone() {
        const m = this.MILESTONES.find(x => !this._done[x.key]);
        return m ? { left: Math.max(0, m.t - this._sess), min: Math.round(m.t / 60) } : null;
    },

    // ---------------- Message d'accueil ----------------
    _title(title, sub, kind) {
        const el = document.getElementById('onb-title');
        if (!el) return;
        clearTimeout(this._titleT);
        if (!title) { el.hidden = true; return; }
        el.classList.toggle('stars', kind === 'stars');
        el.querySelector('.ot-main').textContent = title;
        el.querySelector('.ot-sub').textContent = sub || '';
        el.hidden = false;
        el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
        this._titleT = setTimeout(() => { el.hidden = true; }, kind === 'stars' ? 6500 : 5200);
    },

    // ---------------- Coffre de bienvenue ----------------
    _chestPending() {
        const s = LM.game.stats;
        return s.welcomeChest === 'placed' && Array.isArray(s.welcomeAt);
    },
    _placeWelcomeChest() {
        const g = LM.game, s = g.stats, W = LM.world;
        if (!W.base) return;
        if (s.welcomeChest === 'opened') return;
        const f = W.base.floor + 1, ID = LM.BLOCK_ID;
        if (this._chestPending()) {
            const [x, y, z] = s.welcomeAt;
            if (W.get(x, y, z) !== ID.chest) { s.welcomeChest = 'opened'; return; }   // déjà pris d'une autre façon
        } else {
            // Juste devant le joueur à l'arrivée (il apparaît face au comptoir)
            const spots = [[1, -1], [-1, -1], [1, 0], [-1, 0], [2, 0], [-2, 0]];
            const spot = spots.find(([x, z]) => W.get(x, f, z) === 0 && W.get(x, f + 1, z) === 0 && W.isSolid(x + 0.5, f - 0.5, z + 0.5));
            if (!spot) { s.welcomeChest = 'opened'; return; }
            W.set(spot[0], f, spot[1], ID.chest);
            g._worldDirty = true;
            s.welcomeChest = 'placed';
            s.welcomeAt = [spot[0], f, spot[1]];
        }
        const [x, y, z] = s.welcomeAt;
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.2, 7, 6, 1, true),
            new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        beam.position.set(x + 0.5, y + 4.6, z + 0.5);       // part du dessus du coffre
        this.scene.add(beam);
        this._beam = beam;
    },
    // Appelé par openChest : vrai si c'est le coffre de bienvenue
    tryWelcomeChest(hit) {
        const s = LM.game.stats;
        if (!this._chestPending()) return false;
        const [x, y, z] = s.welcomeAt;
        if (hit.x !== x || hit.y !== y || hit.z !== z) return false;
        s.welcomeChest = 'opened';
        LM.world.set(x, y, z, 0);
        LM.game._worldDirty = true;
        LM.audio.play('coin');
        LM.rewards.offer({ kind: 'welcome', title: LM.t('onb.chest'), coins: 40, items: { torch: 6, cooked_meat: 2, arrow: 10 }, placement: 'special_chest' });
        LM.platform.track('welcome_chest', {});
        LM.game._saveSoon();
        return true;
    },

    // ---------------- Loup des premières minutes ----------------
    _introWolf() {
        const g = LM.game, P = LM.player.pos;
        if (this._wolfDone || this._sess < this.WOLF_AT) return;
        if (LM.tutorial && LM.tutorial.blocksWolf()) return;           // pas pendant la 1re étape du tutoriel
        if (Math.hypot(P.x, P.z) < LM.CFG.BASE_SAFE_RADIUS + 3) return;      // attend que le joueur sorte du camp
        if (LM.danger.underground()) return;
        this._wolfDone = true;
        const ctx = { player: LM.player, safe: (x, z) => Math.hypot(x, z) < LM.CFG.BASE_SAFE_RADIUS };
        const m = LM.entities.spawnNear('wolf', ctx, { persist: true, rMin: 9, rMax: 14 });
        if (!m) return;
        m.intro = true;
        m.damage = 2; m.hp = m.maxHp = 6;            // jeune loup : dangereux mais à la portée d'un débutant
        this._wolf = m;
        LM.audio.play('thunder');
        LM.ui.toast(LM.t('onb.wolf'), 'warn');
        LM.platform.track('intro_wolf', {});
    },
    onKill(m) {
        if (!m.intro) return;
        LM.game.addCoins(15);
        LM.ui.toast(LM.t('onb.wolfKilled', { n: 15 }), 'gold');
    },

    // ---------------- Production du camp pendant l'absence ----------------
    // 10 pièces/h de base + 6 pièces/h par niveau de bâtiment, minerais avec l'Entrepôt, 8 h maximum
    _offline() {
        const g = LM.game, s = g.stats;
        const last = s.lastSeen;
        if (!last) return;
        const sec = Math.min(this.OFFLINE_MAX, (Date.now() - last) / 1000);
        if (sec < this.OFFLINE_MIN) return;
        const h = sec / 3600;
        const levels = LM.BUILDING_KEYS.reduce((a, k) => a + LM.camp.level(k), 0);
        const coins = Math.round(h * (10 + levels * 6));
        const items = {};
        const wh = LM.camp.level('warehouse');
        if (wh) items.coal = Math.round(h * wh * 3);
        if (LM.camp.level('lab') >= 3) items.crystal = Math.max(1, Math.round(h * 0.5));
        if (coins < 5) return;
        const hh = Math.floor(h), mm = Math.round((h - hh) * 60);
        LM.rewards.offer({ kind: 'offline', title: LM.t('onb.offline', { t: hh ? hh + ' h ' + String(mm).padStart(2, '0') : mm + ' min' }), coins, items, placement: 'offline_bonus' });
        LM.platform.track('offline_reward', { hours: Math.round(h * 10) / 10, levels });
    },

    // Bonus de demain (affiché dans le menu pause et sur l'écran de mort)
    tomorrowText() {
        let st = null;
        try { st = JSON.parse(LM.platform.storage.get('lorenmine_login') || 'null'); } catch (e) { st = null; }
        const day = st ? (st.day % LM.LOGIN_REWARDS.length) + 1 : 1;
        const streak = st ? (st.streak || st.day || 1) : 0;
        return LM.t('onb.tomorrow', { n: LM.LOGIN_REWARDS[day - 1], day, total: LM.LOGIN_REWARDS.length }) + (streak ? ' ' + LM.t('daily.streak', { n: streak }) : '');
    },
};
