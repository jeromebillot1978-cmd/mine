// ============================================================
// LorenMine — boucle de jeu, modes Survival / Creative, minage, combat,
// marchand, quêtes, jour/nuit, météo, sauvegarde automatique.
// ============================================================
'use strict';

LM.game = {
    mode: 'survival',
    settings: null,
    touchMode: false,
    started: false,
    dead: false,
    pauseRequested: false,

    // ---- État de la partie ----
    coins: 0, health: 20, healthLevel: 0, backpack: 0, pickaxe: 0,
    inv: {}, weapons: {}, weapon: null, ammo: 0, selected: null,
    questIndex: 0, questProgress: 0,
    stats: null,
    dayTime: LM.CFG.START_TIME, cycleAuto: true, weather: 'clear', weatherTimer: 90,
    nightCount: 0, wasNight: false, lastHome: -1e9,
    attackCd: 0, damageCd: 0, sinceDamage: 99, regenTimer: 0,
    mining: { key: null, progress: 0, soundT: 0 },
    _msgCooldown: {},
    _saveTimer: 0, _worldDirty: false, _worldSaveTimer: 0,
    _minimapT: 0, _lightsT: 0, _fpsFrames: 0, _fpsT: 0, _questT: 0,
    _target: null,
    time: 0,

    // =========================================================
    // DÉMARRAGE
    // =========================================================
    async boot() {
        const fill = document.getElementById('load-fill');
        // Ordre imposé par Playgama : Bridge initialisé (rien du jeu n'est affiché),
        // puis chargement avec progression, puis game_ready sur la première image jouable.
        await LM.platform.init(Object.values(LM.save.KEYS));
        document.body.classList.remove('booting');
        const progress = (p) => {
            fill.style.width = Math.round(p * 100) + '%';
            LM.platform.progress(p);
            return new Promise(r => requestAnimationFrame(() => r()));
        };
        await progress(0.05);
        LM.platform.loadingStart();
        this.settings = LM.save.loadSettings();
        LM.i18n.set(LM.i18n.detect(this.settings.lang, LM.platform.locale));
        await progress(0.1);
        await LM.audio.preload((f) => { fill.style.width = Math.round((0.1 + f * 0.25) * 100) + '%'; LM.platform.progress(0.1 + f * 0.25); });
        await progress(0.35);

        if (!this._initRenderer()) return;
        LM.tex.build();
        LM.audio.init();
        LM.ui.init();
        LM.entities.init(this.scene);
        LM.danger.init(this.scene);       // 2.3 : dangers, événements, récompenses de survie
        LM.dog.init(this.scene);          // 2.5 : étoiles et chien fidèle
        LM.adOffers.init(this.scene);     // 3.2 : roue, coffre doré, torche (pubs au choix)
        LM.bombs.init(this.scene);        // 3.5 : bombes lancées
        LM.battle.init(this.scene);       // 3.5 : champ de bataille et cachettes
        LM.player.init();
        LM.input.init(this.renderer.domElement);
        this._bindInput();
        this._bindButtons();
        // Pause imposée par la plateforme (pub, onglet caché…) : jeu figé, son coupé, sauvegarde.
        LM.platform.onAdStart = () => {
            // 3.3.3 : on retient si la souris était capturée pour la reprendre seule après la pub
            this._relockAfterAd = !this.touchMode && LM.input.pointerLocked;
            LM.input.releaseAll(); LM.input.exitLock(); LM.audio.refresh(); this.saveAll(); LM.platform.storage.flush();
        };
        // Fin de pub : le clavier revient au jeu (la fenêtre de pub de la plateforme garde souvent le focus,
        // ce qui laissait la caméra fonctionner mais plus les déplacements), commandes remises à zéro.
        LM.platform.onAdEnd = () => {
            LM.input.releaseAll(); this._focusGame(); LM.audio.refresh();
            this._resumeAfterAd();
        };
        LM.platform.onAudioChange = () => LM.audio.refresh();
        // Jeu resté figé après une pub (pause jamais levée par la plateforme) : le premier geste le débloque
        ['pointerdown', 'touchstart', 'keydown'].forEach(ev => document.addEventListener(ev, () => LM.platform.clearStalePause(), { capture: true, passive: true }));
        // Chaque clic ou toucher dans le jeu lui redonne le clavier
        ['pointerdown', 'touchstart'].forEach(ev => document.addEventListener(ev, () => this._focusGame(), { capture: true, passive: true }));
        this.setTouchMode(LM.platform.isTouch);
        await progress(0.6);

        this.startMode(this.settings.mode);
        this.applySettings();
        await progress(1);

        document.body.classList.remove('is-loading');
        document.getElementById('screen-loading').classList.add('hidden');
        LM.platform.loadingStop();
        this.started = true;
        // Première image jouable à l'écran : on prévient la plateforme.
        requestAnimationFrame(() => requestAnimationFrame(() => LM.platform.gameReady()));
        if (LM.save.migratedNow) setTimeout(() => LM.ui.toast(LM.t('msg.migrated'), 'gold'), 800);

        window.addEventListener('resize', () => this._onResize());
        window.addEventListener('pagehide', () => { this.saveAll(); LM.platform.storage.flush(true); });
        LM.telemetry.init();     // 3.1 : étape où le joueur quitte la page
        // 3.3.1 : première sauvegarde envoyée à Playgama peu après le lancement (la plateforme vérifie
        // que le jeu enregistre la progression, même si le joueur n'a pas encore cliqué pour jouer)
        setTimeout(() => { this.saveAll(); LM.platform.storage.touch('start'); }, 2500);
        document.addEventListener('visibilitychange', () => { if (document.hidden) { this.saveAll(); LM.platform.storage.flush(true); } });
        this.clock = new THREE.Clock();
        this._loop();
    },

    _initRenderer() {
        try {
            const test = document.createElement('canvas');
            if (!(test.getContext('webgl2') || test.getContext('webgl'))) throw new Error('no webgl');
            this.renderer = new THREE.WebGLRenderer({ antialias: !LM.platform.isTouch, powerPreference: 'high-performance' });
        } catch (e) {
            document.getElementById('screen-loading').classList.add('hidden');
            document.getElementById('screen-error').classList.add('open');
            return false;
        }
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.domElement.id = 'game-canvas';
        this.renderer.domElement.tabIndex = -1;            // focusable : le clavier peut lui revenir après une pub
        this.renderer.domElement.style.outline = 'none';
        document.body.insertBefore(this.renderer.domElement, document.body.firstChild);
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x87CEEB);
        this.scene.fog = new THREE.Fog(0x87CEEB, 40, 96);
        this._buildSky();
        this._buildBirds();
        this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 400);
        this.camera.rotation.order = 'YXZ';
        // Lumières
        this.ambient = new THREE.AmbientLight(0xc0c0d8, 0.35);
        this.hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 0.5);
        this.sun = new THREE.DirectionalLight(0xffffff, 0.9);
        this.scene.add(this.ambient, this.hemi, this.sun, this.sun.target);
        // Lumières des torches : nombre fixe (évite les recompilations de shaders)
        this.torchLights = [];
        for (let i = 0; i < LM.CFG.MAX_TORCH_LIGHTS; i++) {
            const l = new THREE.PointLight(0xffaa44, 0, 10, 1.6);
            this.scene.add(l);
            this.torchLights.push(l);
        }
        // Contour du bloc visé
        const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004));
        this.highlight = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55 }));
        this.highlight.visible = false;
        this.scene.add(this.highlight);
        // Pluie
        const count = LM.platform.isTouch ? 350 : 800;
        const pos = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) { pos[i * 3] = (Math.random() - 0.5) * 50; pos[i * 3 + 1] = Math.random() * 30; pos[i * 3 + 2] = (Math.random() - 0.5) * 50; }
        const rg = new THREE.BufferGeometry();
        rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        this.rain = new THREE.Points(rg, new THREE.PointsMaterial({ color: 0xaaddff, size: 0.12, transparent: true, opacity: 0.6, depthWrite: false }));
        this.rain.visible = false;
        this.scene.add(this.rain);
        return true;
    },

    _onResize() {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
    },

    // =========================================================
    // MODES
    // =========================================================
    startMode(mode, fresh) {
        if (this.started) this.saveAll();
        LM.platform.gameplayStop();
        LM.world.clear();
        LM.entities.clear();
        this.bossQueue = [];
        this.bossCooldown = 0;
        this._clearArena();
        this.mode = mode;
        this.settings.mode = mode;
        LM.telemetry.reset();
        if (LM.adOffers.scene) LM.adOffers.reset();
        LM.platform.track('mode_started', { mode: mode === 'creative' ? 'flat' : 'survival', fresh: !!fresh });
        LM.save.saveSettings(this.settings);
        document.body.classList.toggle('creative', mode === 'creative');
        document.body.classList.toggle('survival', mode === 'survival');

        const data = fresh ? null : LM.save.loadGame(mode);
        const mods = fresh ? {} : LM.save.loadWorld(mode);
        LM.world.renderDistance = this.settings.renderDistance;
        LM.world.init(this.scene, mode, mods);
        if (LM.ui._minimapColors) LM.ui._minimapColors.clear();     // 3.0 : couleurs de la mini-carte propres à chaque monde
        if (!LM.decor._ready) LM.decor.init(this.scene); else LM.decor.reset();   // décor vivant (après le monde : lieux rares)
        if (!LM.npc._ready) LM.npc.init(this.scene); else LM.npc.reset();         // 3.14 : habitants du camp (décor pur)
        if (!LM.fauna._ready) LM.fauna.init(this.scene); else LM.fauna.reset();   // 3.17 : faune sauvage (décor pur)
        if (!LM.wonders._ready) LM.wonders.init(this.scene); else LM.wonders.reset();  // 3.18 : merveilles
        this._resetState(mode);
        if (data) this._applySave(data);
        LM.danger.reset();
        LM.bombs.reset();                      // 3.5 : plus aucune bombe en vol d'un monde à l'autre
        LM.battle.reset();
        LM.rewards.clear();                    // avant le bonus du jour : sa carte (coffre quotidien) doit rester
        if (!fresh) this._dailyBonus();

        const P = LM.player;
        let placed = false;
        if (data && Array.isArray(data.pos)) {
            P.pos.set(data.pos[0], data.pos[1], data.pos[2]);
            P.yaw = data.yaw || 0; P.pitch = data.pitch || 0;
            placed = true;
        } else {
            this._spawnPoint();
        }
        LM.camp.applyEffects();
        LM.camp.buildScene(this.scene);
        LM.world.loadAround(P.pos.x, P.pos.z, 1);
        if (!placed || P._collides(P.pos.x, P.pos.y, P.pos.z)) P.snapToGround();
        P.vel.set(0, 0, 0);
        this.dead = false;
        this.wasNight = this.isNight();
        this._worldDirty = false;
        LM.tutorial.start();                   // 2.6 : tutoriel des nouveaux joueurs (avant l'accueil)
        LM.onboard.start(this.scene);          // 2.4 : accueil, coffre de bienvenue, production hors-ligne
        LM.dog.start();                        // 2.5 : étoiles restantes et chien

        this.applySettings();
        LM.ui.updateCoins(this.coins);
        this._refreshHud();
        this.refreshQuest();
        LM.ui.renderHotbar();
        this._checkQuestAuto();
    },

    _resetState(mode) {
        const P = LM.player;
        this.coins = 0;
        this.healthLevel = 0;
        this.health = LM.CFG.START_HEALTH;
        this.hunger = LM.CFG.HUNGER_MAX; this._starveT = 0;      // 3.3 : barre de faim
        this.backpack = 0;
        this.pickaxe = 0;
        this.inv = {};
        this.mats = {};
        this.armor = false;
        this.weapons = { wood_sword: LM.WEAPONS.wood_sword.durability, bomb: 2 };   // 3.5 : deux bombes pour commencer
        this.weapon = 'wood_sword';
        this.ammo = 0;
        this.selected = mode === 'creative' ? 'dirt' : null;
        this.questIndex = 0;
        this.questProgress = 0;
        this.stats = { mined: 0, ores: 0, placed: 0, kills: 0, coinsEarned: 0, nights: 0, deaths: 0, playTime: 0, crafted: 0, chests: 0, animals: 0, maxDepth: 0, life: { t: 0, kills: 0, ores: 0 } };
        Object.assign(this, LM.camp.defaults());       // camp, buildings, mineraiDex, collectionProgress
        Object.assign(this, LM.talents.defaults());   // 3.19 : talents et éclats
        LM.sidequests.load(this, null);               // 3.19 : trois quêtes courtes dès le départ
        this.creativeUnlocks = [];
        this._creaT = 0;
        if (mode === 'creative') this.inv = Object.assign({}, LM.FLAT_KIT);   // 3.0 : kit de départ du Monde plat
        this.dayTime = LM.CFG.START_TIME;
        this.cycleAuto = true;
        this.weather = 'clear';
        this.weatherTimer = 90 + Math.random() * 90;
        this.nightCount = 0;
        this.lastHome = -1e9;
        this.sinceDamage = 99;
        P.flying = mode === 'creative';
        P.yaw = 0; P.pitch = 0;
    },

    _applySave(d) {
        const num = (v, def) => (typeof v === 'number' && Number.isFinite(v) ? v : def);
        if (this.mode === 'survival') {
            this.coins = Math.max(0, Math.floor(num(d.coins, 0)));
            this.healthLevel = Math.max(0, Math.min(LM.MAX_HEALTH_UPGRADES.length - 1, num(d.healthLevel, 0)));
            this.backpack = Math.max(0, Math.min(LM.BACKPACK.length - 1, num(d.backpack, 0)));
            this.pickaxe = Math.max(0, Math.min(LM.PICKAXES.length - 1, num(d.pickaxe, 0)));
            this.inv = {};
            if (d.inv) for (const k in d.inv) if (d.inv[k] > 0 && (LM.BLOCK_ID[k] || LM.ORES[k])) this.inv[k] = Math.floor(d.inv[k]);
            this.mats = {};
            if (d.mats) for (const k in d.mats) if (LM.MATS.includes(k)) this.mats[k] = Math.floor(num(d.mats[k], 0));
            this.armor = !!d.armor;
            this.weapons = {};
            if (d.weapons) for (const k in d.weapons) if (LM.WEAPONS[k]) this.weapons[k] = num(d.weapons[k], LM.WEAPONS[k].durability);
            this.weapon = d.weapon && this.weapons[d.weapon] !== undefined ? d.weapon : (Object.keys(this.weapons)[0] || null);
            this.ammo = Math.max(0, Math.floor(num(d.ammo, 0)));
            this.selected = d.selected && this.inv[d.selected] > 0 ? d.selected : null;
            if (d.quest) { this.questIndex = num(d.quest.i, 0); this.questProgress = num(d.quest.p, 0); }
            if (d.stats) Object.assign(this.stats, d.stats);
            if (!this.stats.life || typeof this.stats.life.t !== 'number') this.stats.life = { t: 0, kills: 0, ores: 0 };   // 2.3
            this.nightCount = num(d.nightCount, 0);
            LM.camp.load(this, d);          // 2.2 : clés absentes des anciennes sauvegardes → valeurs par défaut
            LM.talents.load(this, d);       // 3.19 : talents permanents et éclats
            LM.sidequests.load(this, d);    // 3.19 : quêtes courtes en cours
            LM.camp.backfill(this);         // le Mineraidex reprend les minerais déjà trouvés
            const max = this.maxHealth();
            this.health = num(d.health, max);
            if (this.health <= 0 || this.health > max) this.health = max;     // plus de partie à 0 PV
            this.hunger = Math.max(0, Math.min(LM.CFG.HUNGER_MAX, num(d.hunger, LM.CFG.HUNGER_MAX)));   // 3.3
        } else {
            // 2.3 : blocs débloqués en Créatif (clé absente des anciennes sauvegardes → aucun)
            this.creativeUnlocks = Array.isArray(d.creativeUnlocks) ? d.creativeUnlocks.filter(k => LM.CREATIVE_UNLOCKS.includes(k)) : [];
            this.inv = {};
            if (d.inv) for (const k in d.inv) if (d.inv[k] > 0 && LM.BLOCK_ID[k]) this.inv[k] = Math.floor(d.inv[k]);
            else if (!d.inv) this.inv = Object.assign({}, LM.FLAT_KIT);
            this.selected = d.selected && this.inv[d.selected] > 0 ? d.selected : (this.hotbarItems()[0] || null);
            this.weapon = d.weapon && LM.WEAPONS[d.weapon] ? d.weapon : 'wood_sword';
            LM.player.flying = d.flying !== undefined ? !!d.flying : true;
        }
        this.dayTime = num(d.dayTime, LM.CFG.START_TIME) % 1;
        this.cycleAuto = d.cycleAuto !== undefined ? !!d.cycleAuto : true;
        this.weather = ['clear', 'rain', 'storm', 'dust', 'ash', 'cloudy', 'fog'].includes(d.weather) ? d.weather : 'clear';
    },

    _spawnPoint() {
        const P = LM.player;
        const b = this.mode === 'survival' && this.stats && this.stats.bed;
        if (b && LM.world.get(b[0], b[1], b[2]) === LM.BLOCK_ID.bed) {      // 3.3 : on se réveille à son lit
            LM.world.loadAround(b[0], b[2], 1);
            P.pos.set(b[0] + 0.5, b[1] + 1, b[2] + 0.5);
            return;
        }
        if (this.mode === 'survival' && LM.world.base) {
            P.pos.set(0.5, LM.world.base.floor + 1, 2.5);
            P.yaw = 0; P.pitch = -0.18;
        } else {
            P.pos.set(0.5, LM.world.surfaceHeight(0, 0) + 1, 0.5);
        }
    },

    _serialize() {
        const P = LM.player;
        const base = { v: 1, pos: [P.pos.x, P.pos.y, P.pos.z], yaw: P.yaw, pitch: P.pitch, dayTime: this.dayTime, cycleAuto: this.cycleAuto, weather: this.weather, selected: this.selected, weapon: this.weapon };
        if (this.mode === 'creative') return Object.assign(base, { flying: P.flying, creativeUnlocks: this.creativeUnlocks || [], inv: this.inv });
        return Object.assign(base, {
            coins: this.coins, health: this.dead ? this.maxHealth() : this.health, healthLevel: this.healthLevel, hunger: Math.round((this.hunger ?? 20) * 10) / 10,
            backpack: this.backpack, pickaxe: this.pickaxe, inv: this.inv, mats: this.mats, armor: this.armor, weapons: this.weapons, ammo: this.ammo,
            quest: { i: this.questIndex, p: this.questProgress }, stats: Object.assign(this.stats, { lastSeen: Date.now() }), nightCount: this.nightCount,
        }, LM.camp.serialize(this), LM.talents.serialize(this), LM.sidequests.serialize(this));
    },

    saveGame() { if (this.started) LM.save.saveGame(this.mode, this._serialize()); },
    saveWorld() { if (this.started) { LM.save.saveWorld(this.mode, LM.world.exportMods()); this._worldDirty = false; } },
    saveAll() { this.saveGame(); if (this._worldDirty) this.saveWorld(); },
    _saveSoon() { this._saveTimer = Math.min(this._saveTimer, 1); },

    // =========================================================
    // RÉGLAGES
    // =========================================================
    applySettings() {
        const s = this.settings;
        LM.audio.setVolume(s.volume);
        LM.audio.musicOn = s.music !== false;
        LM.audio.setMuted(!!s.muted);
        const dpr = window.devicePixelRatio || 1;
        const ratio0 = s.quality === 'low' ? Math.min(dpr, 1) * 0.8 : s.quality === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1.25);
        const ratio = LM.platform.isTouch ? Math.min(ratio0, 1) : ratio0;
        if (this.renderer) this.renderer.setPixelRatio(ratio);
        LM.world.renderDistance = s.renderDistance;
        LM.world._queueCenter = null;
        if (this.scene) {
            this.scene.fog.near = s.renderDistance * 0.45;
            this.scene.fog.far = s.renderDistance;
            this.camera.far = Math.max(s.renderDistance * 1.6, 340);     // repères lointains (tour, cristal géant…)
            // Le dôme du ciel (rayon 300) doit rester dans le champ de la caméra, sinon le dégradé n'est jamais visible
            if (this.skyDome) this.skyDome.scale.setScalar(Math.min(1, this.camera.far * 0.92 / 300));
            this.camera.updateProjectionMatrix();
        }
        LM.player.flySpeed = s.flySpeed;
        const lim = { low: [5, 6], medium: [8, 10], high: [10, 14] }[s.quality] || [8, 10];
        LM.entities.maxMonsters = lim[0];
        LM.entities.maxAnimals = lim[1];
        document.body.classList.toggle('show-fps', !!s.showFps);
        LM.decor.setQuality(s.quality, LM.platform.isTouch);
    },

    refreshTexts() {
        LM.ui.renderHotbar();
        this.refreshQuest();
        LM.ui.renderHints();
        if (LM.ui.isOpen('panel-bag')) LM.ui.renderBag();
        if (LM.ui.isOpen('panel-shop')) LM.ui.renderShop();
        if (LM.ui.isOpen('panel-stats')) LM.ui.renderStats();
        this._refreshHud();
    },

    setTouchMode(on) {
        if (this.touchMode === on && document.body.classList.contains('touch') === on) return;
        this.touchMode = on;
        document.body.classList.toggle('touch', on);
        if (on) LM.input.exitLock();
        if (this.started) { LM.ui.renderHotbar(); LM.ui.renderHints(); }
    },

    // =========================================================
    // ÉTAT DE PAUSE
    // =========================================================
    get needClick() { return !this.touchMode && !LM.input.pointerLocked && !LM.input.dragLook; },
    get paused() {
        return !this.started || this.dead || !!LM.ui.openPanel || LM.platform.adPlaying || document.hidden || this.needClick;
    },
    onPanelChange() {
        if (!LM.ui.openPanel) {
            this.pauseRequested = false;
            if (!this.touchMode && !this.dead) LM.input.requestLock(false);
        }
    },
    openPause(noAd) {
        if (this.dead || !this.started) return;
        this.pauseRequested = true;
        LM.ui.open('panel-pause');
        this._refreshPauseMenu();
        if (!noAd) this.naturalBreakAd('pause');  // pause naturelle : le joueur a lui-même arrêté de jouer
    },
    resume() {
        this.pauseRequested = false;
        LM.ui.close();
    },
    _refreshPauseMenu() {
        const tm = document.getElementById('pause-tomorrow');
        // 3.24 : la file de fonte passe avant le bonus de demain — c'est le rendez-vous que le
        // joueur s'est donné lui-même, donc la raison de revenir la plus forte.
        if (tm) {
            tm.hidden = this.mode !== 'survival';
            const four = LM.smelt.text(this), trouve = LM.finds.text(this);
            tm.textContent = [four, trouve, LM.onboard.tomorrowText()].filter(Boolean).join(' · ');
        }
        document.getElementById('btn-mode-survival').classList.toggle('active', this.mode === 'survival');
        document.getElementById('btn-mode-creative').classList.toggle('active', this.mode === 'creative');
        document.getElementById('btn-cycle').classList.toggle('active', this.cycleAuto);
    },

    // =========================================================
    // ENTRÉES
    // =========================================================
    _bindInput() {
        const I = LM.input;
        I.on('key', (code) => {
            // 3.3.3 : écran « Clique pour jouer » affiché, une touche (sauf Échap) suffit à reprendre
            if (code !== 'Escape' && this.started && this.needClick && !LM.ui.openPanel && !this.dead && !LM.platform.adPlaying) I.requestLock(true);
            this._onKey(code);
        });
        I.on('canvasClick', () => { if (!this.touchMode && !LM.ui.openPanel && !this.dead) I.requestLock(true); });
        I.on('unlock', () => {
            // Échap pendant le jeu : menu pause (et non un écran figé)
            if (this.started && !LM.ui.openPanel && !this.dead && !this.touchMode && !LM.platform.adPlaying) this.openPause(true);   // souris libérée (changement d'onglet…) : pas de pub
        });
        I.on('secondary', () => { if (!this.paused) this.useSecondary(); });
        I.on('wheel', (dir) => { if (!this.paused) this.cycleItem(dir); });
        I.on('cycleWeapon', () => { if (!this.paused) this.cycleWeapon(); });
        I.on('bag', () => this.toggleBag());
        I.on('fly', () => this.toggleFly());
        I.on('shop', () => this.tryOpenShop());
        I.on('touchUsed', () => { if (!this.touchMode) this.setTouchMode(true); });
        I.on('mouseUsed', () => { if (this.touchMode && LM.platform.device === 'desktop') this.setTouchMode(false); });
        document.getElementById('click-to-play').addEventListener('click', () => { if (!this.touchMode) I.requestLock(true); });
    },

    _onKey(code) {
        const ui = LM.ui;
        if (ui.isOpen('panel-tuto') && (code === 'Enter' || code === 'Space' || code === 'NumpadEnter')) { LM.tutorial.closeWindow(); this._lockAfterWindow(); return; }
        if (code === 'Escape') {
            if (ui.isOpen('panel-pause')) this.resume();
            else if (ui.openPanel && !ui.isOpen('screen-death')) ui.close();
            else if (this.touchMode || LM.input.dragLook) this.openPause();
            return;
        }
        if (code === 'KeyG' && !ui.openPanel) { this.eat(); return; }
        // 2.3 : carte de récompense — V réclamer, X pub ×2
        if (LM.rewards.current && !ui.openPanel && !this.dead) {
            if (code === 'KeyV') { LM.rewards.claim(false); return; }
            if (code === 'KeyX') { LM.rewards.claim(true); return; }
        }
        if (code === 'KeyP') { if (ui.isOpen('panel-pause')) this.resume(); else if (!ui.openPanel) this.openPause(); return; }
        if (code === 'KeyE') { this.toggleBag(); return; }
        if (code === 'KeyC' && this.mode === 'survival') { if (ui.isOpen('panel-camp')) ui.close(); else this.openCamp(); return; }
        if (code === 'KeyB') { if (ui.isOpen('panel-shop')) ui.close(); else this.tryOpenShop(true); return; }
        if (this.paused) return;
        if (code === 'KeyF') this.toggleFly();
        else if (code === 'KeyR') this.cycleWeapon();
        else if (code === 'KeyH') this.goHome();
        else if (code === 'KeyT') this.placeTorch();
        else if (code.startsWith('Digit')) {
            const n = parseInt(code.slice(5), 10);
            const items = this.hotbarItems();
            if (n >= 1 && n <= items.length) this.selectItem(items[n - 1]);
        }
        ui.hideHint();
    },

    _bindButtons() {
        const $ = (id) => document.getElementById(id);
        $('btn-pause').addEventListener('click', () => this.openPause());
        $('btn-sound').addEventListener('click', (e) => {
            e.stopPropagation();
            this.settings.muted = !this.settings.muted;
            LM.audio._unlocked = true;
            LM.audio.setMuted(this.settings.muted);
            LM.save.saveSettings(this.settings);
            LM.audio.play('click');
        });
        $('btn-resume').addEventListener('click', () => this.resume());
        $('btn-settings').addEventListener('click', () => { LM.ui.bindSettings(); LM.ui.open('panel-settings'); });
        $('btn-controls').addEventListener('click', () => { LM.ui.renderControls(); LM.ui.open('panel-controls'); });
        $('btn-stats').addEventListener('click', () => { LM.ui.renderStats(); LM.ui.open('panel-stats'); });
        $('btn-camp-menu').addEventListener('click', () => this.openCamp());
        $('btn-camp').addEventListener('click', () => { if (LM.ui.isOpen('panel-camp')) LM.ui.close(); else this.openCamp(); });
        $('btn-goals').addEventListener('click', () => { LM.ui.renderGoals(); LM.ui.open('panel-goals'); });
        const bb = $('btn-bot');
        if (bb) bb.addEventListener('click', () => {
            LM.bot.toggle();
            bb.textContent = LM.t(LM.bot.on ? 'bot.stop' : 'bot.start');
            if (LM.bot.on) LM.ui.close();
        });
        $('btn-mode-survival').addEventListener('click', () => { if (this.mode !== 'survival') { this.startMode('survival'); this._refreshPauseMenu(); LM.ui.toast(LM.t('msg.modeSurvival')); } });
        $('btn-mode-creative').addEventListener('click', () => { if (this.mode !== 'creative') { this.startMode('creative'); this._refreshPauseMenu(); LM.ui.toast(LM.t('msg.modeCreative')); } });
        $('btn-day').addEventListener('click', () => this.setTime(0.5));
        $('btn-night').addEventListener('click', () => this.setTime(0.95));
        $('btn-cycle').addEventListener('click', () => { this.cycleAuto = !this.cycleAuto; this._refreshPauseMenu(); this._saveSoon(); });
        $('play-bonus').addEventListener('click', () => this.claimPlayBonus());
        $('btn-weather').addEventListener('click', () => { const o = ['clear', 'cloudy', 'fog', 'dust', 'rain', 'ash', 'storm']; this.weather = o[(o.indexOf(this.weather) + 1) % o.length]; LM.ui.toast(LM.t('weather.' + this.weather)); });
        $('btn-reset').addEventListener('click', () => {
            LM.ui.confirm(LM.t('pause.resetConfirm', { mode: LM.t('mode.' + this.mode) }), () => {
                LM.save.resetMode(this.mode);
                this.startMode(this.mode, true);
                this.pauseRequested = false;
                LM.ui.close();
                LM.ui.toast(LM.t('msg.reset'));
            });
        });
        $('btn-home').addEventListener('click', () => this.goHome());
        // 2.3 : « Continuer l'aventure ? » — se relever ici (gratuit toutes les 10 min, sinon pub récompensée) ou réapparaître au camp
        $('btn-revive').addEventListener('click', () => this.revive());
        $('btn-respawn').addEventListener('click', async () => {
            if (!this.dead || this._respawning) return;
            this._respawning = true;
            await this.naturalBreakAd('respawn');      // pause naturelle : entre la mort et la réapparition au camp
            this._respawning = false;
            if (this.dead) this.respawn();
        });
        $('reward-claim').addEventListener('click', () => LM.rewards.claim(false));
        $('reward-ad').addEventListener('click', () => LM.rewards.claim(true));
        $('tuto-continue').addEventListener('click', () => { LM.tutorial.closeWindow(); this._lockAfterWindow(); });
    },

    // =========================================================
    // INVENTAIRE
    // =========================================================
    // 2.2 : la Maison ajoute des PV max, l'Entrepôt des places dans le sac
    // 3.27 — Protection du joueur mal equipe. Les tueurs frappent a 7 et les brutes a 11
    // sur 20 points de vie : trois coups, deux coups. Ils sont calibres pour un joueur arme
    // et blinde, mais ils arrivent des les premieres minutes. On reduit leur morsure tant que
    // le joueur n'a pas de quoi repondre, et on la rend entiere des qu'il est equipe.
    // Remonte par un joueur, et confirme par la telemetrie : 70 % des morts viennent des tueurs.
    _damageGuard() {
        if (this.mode !== 'survival') return 1;
        if (!(this.stats && this.stats.tutorial && this.stats.tutorial.done)) return 0.4;
        let s = 0;
        if (this.armor) s += 2;
        for (const k in this.weapons) {
            const w = LM.WEAPONS[k];
            if (w && w.type !== 'bomb' && this.weapons[k] > 0) { s += 2; break; }
        }
        if ((this.pickaxe || 0) >= 2) s += 1;
        if ((this.healthLevel || 0) >= 1) s += 1;
        return s >= 5 ? 1 : s >= 3 ? 0.75 : s >= 1 ? 0.6 : 0.5;
    },
    maxHealth() { return LM.MAX_HEALTH_UPGRADES[this.healthLevel].max + (this.mode === 'survival' ? LM.camp.healthBonus() + LM.missions.healthBonus() : 0); },
    packCapacity() { return LM.BACKPACK[this.backpack].capacity + (this.mode === 'survival' ? LM.camp.packBonus() + LM.missions.bagBonus() + LM.talents.packBonus() : 0); },   // 2.8 : Cœur de golem, Sac du géant ; 3.19 : talent Explorateur
    refreshPack() { if (LM.ui && LM.ui.renderBag) LM.ui.renderBag(); },
    packUsed() { let n = 0; for (const k in this.inv) n += this.inv[k]; return n; },
    currentPickaxe() { return this.mode === 'creative' ? LM.PICKAXES[LM.PICKAXES.length - 1] : LM.missions.pick(LM.PICKAXES[this.pickaxe]); },   // 2.8 : Pioche céleste
    weaponDef() { return this.weapon ? LM.WEAPONS[this.weapon] : LM.FIST; },

    hotbarItems() {
        if (this.mode === 'creative') return this.flatBlocks().filter(k => this.inv[k] > 0);   // 3.0 : seulement les blocs qu'on a
        return LM.CREATIVE_BLOCKS.filter(k => this.inv[k] > 0);
    },

    // 3.0 — Monde plat : blocs disponibles (les 3 derniers débloqués en premier)
    flatBlocks() { const u = this.creativeUnlocks || []; return u.slice(-3).reverse().concat(LM.CREATIVE_BLOCKS, u.slice(0, -3)); },
    // Pub récompensée : +64 d'un bloc, ou le kit complet (+32 de chaque bloc de base)
    async flatAd(key) {
        if (this.mode !== 'creative' || this._flatBusy) return;
        if (!LM.platform.rewardedSupported) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); return; }
        this._flatBusy = true;
        const ok = await LM.platform.rewarded(key ? 'build_pack' : 'build_kit');
        this._flatBusy = false;
        if (!ok) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); return; }
        const add = key ? { [key]: LM.FLAT_PACK } : Object.fromEntries(LM.CREATIVE_BLOCKS.map(k => [k, LM.FLAT_KIT_AD]));
        for (const k in add) this.addItem(k, add[k]);
        if (key) this.selected = key;
        LM.platform.track(key ? 'build_pack' : 'build_kit', { block: key || 'all' });
        LM.ui.toast(key ? LM.t('flat.gotPack', { n: LM.FLAT_PACK, item: LM.t('item.' + key) }) : LM.t('flat.gotKit', { n: LM.FLAT_KIT_AD }), 'gold');
        LM.audio.play('pickup');
        LM.ui.renderHotbar();
        if (LM.ui.isOpen('panel-bag')) LM.ui.renderBag();
        this.saveGame();
    },

    // Craft : consomme les ingrédients et donne le résultat ; rien n'est pris si le sac est plein
    craft(recipe) {
        if (this.mode !== 'survival' || this.dead) return false;
        const fail = (msg) => { LM.audio.play('deny'); LM.ui.toast(msg, 'warn'); return false; };
        if (recipe.station && recipe.station !== 'hand') {
            const st = recipe.station === 'bench' ? 'workbench' : recipe.station;
            if (!this._nearStation(st)) return fail(LM.t('msg.needStation', { name: LM.t('item.' + st) }));
        }
        if (recipe.weapon && this.weapons[recipe.weapon] !== undefined) return fail(LM.t('msg.alreadyOwned'));
        if (recipe.bomb && (this.weapons[recipe.bomb] || 0) >= LM.WEAPONS[recipe.bomb].stack) return fail(LM.t('msg.bombsFull'));
        if (recipe.armor && this.armor) return fail(LM.t('msg.alreadyOwned'));
        if (recipe.pick !== undefined) {
            if (this.pickaxe >= recipe.pick) return fail(LM.t('msg.alreadyOwned'));
            if (this.pickaxe !== recipe.pick - 1) return fail(LM.t('msg.pickOrder'));
        }
        for (const k in recipe.inputs) if (this._stock(k) < recipe.inputs[k]) return fail(LM.t('msg.notEnoughItems'));
        const toInv = recipe.out && recipe.out !== 'arrow';
        if (toInv) {
            const invCost = Object.keys(recipe.inputs).filter(k => !LM.MATS.includes(k)).reduce((a, k) => a + recipe.inputs[k], 0);
            const free = this.packCapacity() - this.packUsed() + invCost;
            if (free < recipe.qty) { this._msg('full', LM.t('msg.packFull'), 'warn', 3); return false; }
        }
        for (const k in recipe.inputs) this._take(k, recipe.inputs[k]);
        let label;
        if (recipe.weapon) { this.weapons[recipe.weapon] = LM.WEAPONS[recipe.weapon].durability; label = recipe.weapon; }
        else if (recipe.bomb) { this.addBombs(recipe.bomb, recipe.qty); label = recipe.bomb; }
        else if (recipe.pick !== undefined) { this.pickaxe = recipe.pick; label = LM.PICKAXES[recipe.pick].key; }
        else if (recipe.armor) { this.armor = true; label = 'armor'; }
        else if (recipe.mat) { this.mats[recipe.mat] = (this.mats[recipe.mat] || 0) + recipe.qty; label = recipe.mat; }
        else if (recipe.out === 'arrow') { this.ammo += recipe.qty; label = 'arrow'; }
        else { this.addItem(recipe.out, recipe.qty); label = recipe.out; }
        this.stats.crafted = (this.stats.crafted || 0) + 1;
        this.questEvent('craft', recipe.id, 1);
        LM.progress.checkAchievements(this);
        LM.audio.play('pickup');
        LM.ui.toast(LM.t('msg.crafted', { n: recipe.qty || 1, item: LM.t('item.' + label) }), 'gold');
        this._refreshHud();
        this._saveSoon();
        return true;
    },

    // 3.5 — Bombes : le stock est rangé avec les armes (sauvegarde, barre d'armes et touche R inchangées)
    addBombs(key, n) {
        const w = LM.WEAPONS[key];
        if (!w || w.type !== 'bomb') return 0;
        const had = this.weapons[key] || 0;
        const got = Math.min(n, w.stack - had);
        if (got <= 0) return 0;
        this.weapons[key] = had + got;
        if (!this.weapon || !LM.WEAPONS[this.weapon]) this.weapon = key;
        LM.tutorial.onEvent('weapon', key);
        this._refreshHud();
        return got;
    },

    addItem(key, n) {
        if (this.mode === 'creative') {      // 3.0 : Monde plat, pas de limite de sac
            if (!LM.BLOCK_ID[key]) return n;
            const had = this.inv[key] > 0;
            this.inv[key] = (this.inv[key] || 0) + n;
            if (!this.selected) this.selected = key;
            if (!had) LM.ui.renderHotbar(); else this._hotbarDirty = true;
            return n;
        }
        const free = this.packCapacity() - this.packUsed();
        const add = Math.min(n, free);
        if (add <= 0) { this._msg('full', LM.t('msg.packFull'), 'warn', 3); return 0; }
        const hadPlaceable = !!this.inv[key];
        this.inv[key] = (this.inv[key] || 0) + add;
        if (LM.BLOCK_ID[key] && !this.selected) this.selected = key;
        if (!hadPlaceable && LM.BLOCK_ID[key]) LM.ui.renderHotbar();
        else this._hotbarDirty = true;
        return add;
    },

    removeItem(key, n) {
        if ((this.inv[key] || 0) < n) return false;
        this.inv[key] -= n;
        if (this.inv[key] <= 0) {
            delete this.inv[key];
            if (this.selected === key) this.selected = this.hotbarItems()[0] || null;
            LM.ui.renderHotbar();
        } else this._hotbarDirty = true;
        return true;
    },

    selectItem(key) {
        if (!(this.inv[key] > 0)) return;
        this.selected = key;
        LM.ui.renderHotbar();
        LM.ui.showItemName(LM.t('item.' + key));
        LM.audio.play('click');
    },

    cycleItem(dir) {
        const items = this.hotbarItems();
        if (!items.length) return;
        let i = items.indexOf(this.selected);
        i = (i + dir + items.length) % items.length;
        this.selectItem(items[i]);
    },

    equipWeapon(key) {
        if (this.mode === 'survival' && this.weapons[key] === undefined) return;
        this.weapon = key;
        this._refreshHud();
        LM.ui.showItemName(LM.t('item.' + key));
        LM.audio.play('click');
    },

    cycleWeapon() {
        const list = this.mode === 'creative' ? LM.WEAPON_KEYS.slice() : Object.keys(this.weapons);
        if (!list.length) { LM.ui.toast(LM.t('msg.noWeapon')); return; }
        const i = list.indexOf(this.weapon);
        this.equipWeapon(list[(i + 1) % list.length]);
    },

    // Camp de base / Mineraidex (touche C, bouton du HUD, menu pause)
    openCamp(tab) {
        if (this.mode !== 'survival' || this.dead) return;
        if (tab) LM.ui._campTab = tab;
        LM.ui.open('panel-camp');
        LM.ui.renderCamp();
        document.getElementById('btn-camp').classList.remove('pulse');
    },

    toggleBag() {
        if (LM.ui.isOpen('panel-bag')) { LM.ui.close(); return; }
        if (LM.ui.openPanel || this.dead) return;
        LM.ui.renderBag();
        LM.ui.open('panel-bag');
        LM.ui.hideHint();
    },

    toggleFly() {
        if (this.mode !== 'creative') return;
        LM.player.flying = !LM.player.flying;
        LM.player.vel.set(0, 0, 0);
        LM.ui.toast(LM.t(LM.player.flying ? 'msg.flyOn' : 'msg.flyOff'));
    },

    // =========================================================
    // MINAGE ET POSE
    // =========================================================
    _eye(out) { const P = LM.player; return out.set(P.pos.x, P.eyeY, P.pos.z); },

    _updateTarget() {
        const P = LM.player;
        const dir = P.forward(this._dir || (this._dir = new THREE.Vector3()));
        const eye = this._eye(this._eyeV || (this._eyeV = new THREE.Vector3()));
        const hit = LM.world.raycast(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, LM.CFG.REACH);
        this._target = hit;
        if (hit) {
            this.highlight.visible = true;
            this.highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
        } else this.highlight.visible = false;
        return hit;
    },

    _updateActions(dt) {
        const hit = this._target;
        const I = LM.input;
        this.attackCd -= dt;
        if (!I.mining) { this._resetMining(); return; }
        LM.ui.hideHint();
        const w = this.weaponDef();
        const eye = this._eyeV, dir = this._dir;
        if (w.type === 'ranged') { this._resetMining(); this._shoot(); return; }
        if (w.type === 'bomb') { this._resetMining(); this._throwBomb(); return; }
        const mob = LM.entities.findTarget(eye, dir, w.range);
        if (mob && (!hit || hit.dist > mob.group.position.distanceTo(eye) - 0.5)) {
            this._resetMining();
            if (this.attackCd <= 0) this._attack(mob);
            return;
        }
        if (!hit) { this._resetMining(); return; }
        this._mine(hit, dt);
    },

    _resetMining() {
        if (this.mining.key !== null || this.mining.progress) { this.mining.key = null; this.mining.progress = 0; LM.ui.setMiningProgress(0); }
    },

    _mine(hit, dt) {
        const def = LM.BLOCKS[hit.id];
        const key = hit.x + ',' + hit.y + ',' + hit.z;
        if (this.mining.key !== key) { this.mining.key = key; this.mining.progress = 0; this.mining.soundT = 0; }
        if (def.key === 'trader') { this.tryOpenShop(true); LM.input.primary = false; LM.input.touchPrimary = false; return; }
        if (this.mode === 'creative') {
            if (def.hard === Infinity) { this._msg('unbreak', LM.t('msg.unbreakable'), 'warn', 2); return; }   // socle du Monde plat
            // Comme l'ancien jeu : casse immédiate (cadence limitée quand on maintient)
            this.mining.progress += dt;
            if (this.mining.progress === dt || this.mining.progress > 0.22) { this.mining.progress = 0.0001; this._break(hit, def); }
            return;
        }
        if (def.hard === Infinity) { this._msg('unbreak', LM.t('msg.unbreakable'), 'warn', 2); return; }
        const pick = this.currentPickaxe();
        if (pick.tier < def.tier) {
            const need = LM.PICKAXES.find(p => p.tier >= def.tier);
            this._msg('tier' + def.tier, LM.t('msg.needPick', { pick: LM.t('item.' + need.key) }), 'warn', 2.5);
            return;
        }
        const boost = this.time < (this.boostUntil || 0) ? 1.5 : 1;   // bonus de minage (pub récompensée)
        this.mining.progress += dt * pick.speed * boost * LM.camp.speedMul() * LM.talents.speedMul() / def.hard;   // + Forge, Laboratoire, Mineraidex, talent Mineur
        this.mining.soundT -= dt;
        if (this.mining.soundT <= 0) { this.mining.soundT = 0.22; LM.audio.play('dig'); }
        LM.ui.setMiningProgress(this.mining.progress);
        if (this.mining.progress >= 1) { this._break(hit, def); this._resetMining(); }
    },

    _break(hit, def) {
        if (!LM.world.set(hit.x, hit.y, hit.z, 0)) return;
        if (def.door) {      // 3.3 : la porte entière disparaît
            const oy = def.top ? hit.y - 1 : hit.y + 1, o = LM.world.get(hit.x, oy, hit.z);
            if (o && LM.BLOCKS[o].door) LM.world.set(hit.x, oy, hit.z, 0);
            if (def.top) def = LM.BLOCKS[LM.BLOCK_ID.door];      // le haut rend la porte comme le bas
        }
        if (def.key === 'lava' && this.mode === 'survival') { this.hurt(4, 'lava'); LM.ui.toast(LM.t('msg.lavaBurn'), 'warn'); }
        this._worldDirty = true;
        this._particles(hit.id);
        if (def.light) this._lightsT = 0;
        if (this.mode === 'creative') {      // 3.0 : le bloc cassé revient dans le sac
            LM.audio.play('break');
            const back = def.door || def.stairs ? def.drop : def.key;
            if (back && LM.BLOCK_ID[back]) this.addItem(back, 1);
            return;
        }
        this.stats.mined++;
        LM.finds.onMine(this);              // 3.24 : progression vers la trouvaille du jour
        if (-hit.y > (this.stats.maxDepth || 0)) {
            this.stats.maxDepth = -hit.y;
            LM.progress.checkAchievements(this);
            LM.platform.submitScore(LM.LEADERBOARDS.depth, this.stats.maxDepth);
        }
        const drop = def.drop === undefined ? def.key : def.drop;
        if (def.key === 'leaves' && Math.random() < 0.15) { this.addItem('berries', 1); LM.ui.toast(LM.t('msg.berries'), 'gold'); }   // 3.3
        if (def.ore) {
            this.stats.ores++;
            if (this.stats.life) this.stats.life.ores++;
            const drop0 = def.drop || def.key;
            this.stats.oreFound = this.stats.oreFound || {};
            this.stats.oreFound[drop0] = (this.stats.oreFound[drop0] || 0) + 1;
            if (drop0 === 'lorenite') LM.platform.submitScore(LM.LEADERBOARDS.lorenite, this.stats.oreFound.lorenite);
            LM.progress.bump(this, 'ores', 1);
            LM.progress.bump(this, 'ore:' + drop0, 1);
            LM.progress.eventBump(this, 'ore:' + drop0, 1);
            const ev = LM.progress.currentEvent(this).ev;
            if (ev.bonusOre && Math.random() < ev.bonusChance) {
                this.addItem(ev.bonusOre, 1);
                this._floatText('+1 ' + LM.t('item.' + ev.bonusOre), 'loot');
            }
            LM.audio.play('ore');
            this._combo();
        } else LM.audio.play('break');
        if (drop) {
            const got = this.addItem(drop, 1);
            if (got) {
                if (def.ore) this._floatText('+1 ' + LM.t('item.' + drop), 'loot');
                LM.audio.play('pickup');
            }
        }
        LM.camp.onBreak(def, hit.y);      // Mineraidex, minerai bonus (Laboratoire, récompense 75 %)
        this.questEvent('mine', def.key, 1);
        this._refreshHud();
        this._saveSoon();
    },

    // Coffre : ouvert une seule fois (il disparaît après le butin)
    openChest(hit) {
        LM.world.set(hit.x, hit.y, hit.z, 0);
        this._worldDirty = true;
        LM.audio.play('pickup');
        if (this.mode !== 'survival') { LM.ui.toast(LM.t('msg.chestCreative'), 'gold'); return; }
        if (LM.onboard.tryWelcomeChest(hit)) return;        // 2.4 : coffre de bienvenue
        // 2.3 : coffre d'un lieu rare = coffre spécial (3 tirages, pub ×2 facultative)
        if (LM.world.poisNear(hit.x, hit.z, 26).some(p => Math.hypot(p.x - hit.x, p.z - hit.z) < 26)) {
            const loot = this.rollChestLoot(3);
            this.stats.chests = (this.stats.chests || 0) + 1;
            LM.sidequests.onChest();
            LM.rewards.offer({ kind: 'chest', title: LM.t('reward.chest'), coins: loot.coins, items: loot.items, placement: 'special_chest' });
            LM.progress.checkAchievements(this);
            this._saveSoon();
            return;
        }
        const got = this._rollChest();
        LM.ui.toast(LM.t('msg.chestLoot', { items: got.join(', ') || '—' }), 'gold');
        this._refreshHud();
        this._saveSoon();
    },

    // Tirage de butin d'un coffre (deux tirages pondérés) ; renvoie les gains affichés
    _rollChest() {
        const rnd = (a) => a[0] + Math.floor(Math.random() * (a[1] - a[0] + 1));
        const total = LM.CHEST_LOOT.reduce((a, e) => a + e.w, 0);
        const got = [];
        for (let i = 0; i < 2; i++) {
            let r = Math.random() * total;
            const e = LM.CHEST_LOOT.find(x => (r -= x.w) < 0) || LM.CHEST_LOOT[0];
            if (e.coins) { const c = rnd(e.coins); this.addCoins(c); got.push(c + ' ' + LM.t('item.coins')); continue; }
            const n = rnd(e.qty);
            let add;
            if (e.item === 'arrow') { this.ammo += n; add = n; } else add = this.addItem(e.item, n);
            if (add) got.push(add + ' ' + LM.t('item.' + e.item));
        }
        this.stats.chests = (this.stats.chests || 0) + 1;
        LM.progress.checkAchievements(this);
        return got;
    },

    // 2.3 — Tirage sans rien donner (pour les cartes de récompense)
    rollChestLoot(rolls) {
        const rnd = (a) => a[0] + Math.floor(Math.random() * (a[1] - a[0] + 1));
        const total = LM.CHEST_LOOT.reduce((a, e) => a + e.w, 0);
        const out = { coins: 0, items: {} };
        for (let i = 0; i < rolls; i++) {
            let r = Math.random() * total;
            const e = LM.CHEST_LOOT.find(x => (r -= x.w) < 0) || LM.CHEST_LOOT[0];
            if (e.coins) out.coins += rnd(e.coins);
            else out.items[e.item] = (out.items[e.item] || 0) + rnd(e.qty);
        }
        return out;
    },

    // Manger de la viande cuite (touche G) : +4 PV
    // 3.3 : manger remplit la barre de faim (et soigne un peu). On mange d'abord le moins nourrissant ;
    // barre pleine mais PV bas : on mange ce qui soigne.
    foodCount() { return LM.FOODS.reduce((a, f) => a + this._stock(f.key), 0); },
    eat() {
        if (this.mode !== 'survival' || this.dead || this.paused) return;
        const have = LM.FOODS.filter(f => this._stock(f.key) > 0);
        if (!have.length) { LM.audio.play('deny'); LM.ui.toast(LM.t('msg.noFood'), 'warn'); return; }
        const H = LM.CFG.HUNGER_MAX, hungry = this.hunger < H - 0.5, hurt = this.health < this.maxHealth();
        let f = null;
        if (hungry) f = have[0];
        else if (hurt) f = have.find(x => x.hp > 0);
        if (!f) { LM.ui.toast(LM.t('msg.fullFood'), 'warn'); return; }
        this._take(f.key, 1);
        this.hunger = Math.min(H, this.hunger + f.hunger);
        this.health = Math.min(this.maxHealth(), this.health + f.hp);
        LM.audio.play('pickup');
        LM.ui.toast(LM.t('msg.ate', { food: LM.t('item.' + f.key), n: f.hunger }), 'gold');
        this._hungerWarned = false;
        this._refreshHud();
        this._saveSoon();
    },
    // Faim : baisse avec le temps de jeu ; à 0, on perd 1 PV toutes les 10 s sans jamais mourir
    _hungerTick(dt) {
        const C = LM.CFG, before = this.hunger;
        this.hunger = Math.max(0, this.hunger - dt / C.HUNGER_SECS);
        if (before > 6 && this.hunger <= 6) LM.ui.toast(LM.t('hunger.low'), 'warn');
        if (this.hunger <= 0) {
            this._starveT = (this._starveT || 0) + dt;
            if (this._starveT >= C.STARVE_SECS) {
                this._starveT = 0;
                if (this.health > 1) { this.health -= 1; LM.ui.flashDamage && LM.ui.flashDamage(); }
                if (!this._hungerWarned) { this._hungerWarned = true; LM.ui.toast(LM.t('hunger.starving'), 'warn'); }
                this._refreshHud();
            }
        } else this._starveT = 0;
        this._hungerHudT = (this._hungerHudT || 0) + dt;
        if (this._hungerHudT > 1) { this._hungerHudT = 0; LM.ui.updateHunger(this.hunger); }
    },

    _stock(k) { return LM.MATS.includes(k) ? (this.mats[k] || 0) : (this.inv[k] || 0); },
    _take(k, n) {
        if (LM.MATS.includes(k)) { this.mats[k] = (this.mats[k] || 0) - n; if (this.mats[k] <= 0) delete this.mats[k]; }
        else this.removeItem(k, n);
    },

    // Butin des animaux de la ferme (laine, cuir, viande)
    _animalDrops(a) {
        const drops = LM.ANIMALS[a.type].drops || {};
        const got = [];
        for (const k in drops) {
            const [lo, hi] = drops[k];
            const n = lo + Math.floor(Math.random() * (hi - lo + 1));
            this.mats[k] = (this.mats[k] || 0) + n;
            got.push('+' + n + ' ' + LM.t('item.' + k));
        }
        this.stats.animals = (this.stats.animals || 0) + 1;
        if (got.length) this._floatText(got.join('  '), 'loot');
        LM.progress.checkAchievements(this);
    },

    // Bonus à doubler après le bonus de connexion (pub récompensée, optionnelle)
    async claimDailyDouble() {
        const d = this.stats.dailyDouble;
        if (!d) return;
        const ok = await LM.platform.rewarded('daily_double');
        if (!ok) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); return; }
        if (!this.stats.dailyDouble) return;
        delete this.stats.dailyDouble;
        this.addCoins(d.amount);
        LM.ui.toast(LM.t('msg.doubled', { n: d.amount }), 'gold');
        this._saveSoon();
        LM.ui.renderGoals();
    },

    // Coffre bonus après un boss (pub récompensée, optionnelle)
    async claimBonusChest() {
        if (!this.stats.bonusChest) return;
        const ok = await LM.platform.rewarded('bonus_chest');
        if (!ok) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); return; }
        if (!this.stats.bonusChest) return;
        this.stats.bonusChest -= 1;
        const got = this._rollChest();
        LM.ui.toast(LM.t('msg.chestLoot', { items: got.join(', ') || '—' }), 'gold');
        this._refreshHud();
        this._saveSoon();
        LM.ui.renderGoals();
    },

    // Une station (établi ou four) est utilisable si elle est à 4 blocs ou moins du joueur
    _nearStation(key) {
        const P = LM.player.pos;
        const cx = Math.floor(P.x), cy = Math.floor(P.y), cz = Math.floor(P.z);
        const id = LM.BLOCK_ID[key];
        for (let dx = -4; dx <= 4; dx++) for (let dy = -2; dy <= 3; dy++) for (let dz = -4; dz <= 4; dz++) {
            if (LM.world.get(cx + dx, cy + dy, cz + dz) === id) return true;
        }
        return false;
    },

    useSecondary() {
        const hit = this._target;
        if (hit && LM.BLOCKS[hit.id].key === 'trader') { this.tryOpenShop(true); return; }
        if (hit && LM.BLOCKS[hit.id].key === 'chest') { this.openChest(hit); return; }
        if (hit && this.mode === 'survival' && (LM.BLOCKS[hit.id].key === 'workbench' || LM.BLOCKS[hit.id].key === 'furnace')) { LM.ui.openStation(LM.BLOCKS[hit.id].key); return; }
        if (hit && LM.BLOCKS[hit.id].door) { this.toggleDoor(hit); return; }      // 3.3
        if (hit && LM.BLOCKS[hit.id].bed) { this.sleep(hit); return; }
        if (!this.selected) { this._msg('noplace', LM.t(this.mode === 'creative' ? 'flat.empty' : 'msg.nothingToPlace'), 'warn', 3); return; }
        this.placeBlock(this.selected);
    },

    // 3.3 — ouvrir / fermer une porte (les deux moitiés)
    toggleDoor(hit) {
        const def = LM.BLOCKS[hit.id], by = def.top ? hit.y - 1 : hit.y;
        const bottom = LM.BLOCKS[LM.world.get(hit.x, by, hit.z)];
        if (!bottom || !bottom.door) return;
        const name = 'door' + (bottom.door === 'ew' ? '_ew' : '') + (bottom.open ? '' : '_o');
        if (bottom.open && (LM.player.overlapsBlock(hit.x, by, hit.z) || LM.player.overlapsBlock(hit.x, by + 1, hit.z))) { this._msg('door', LM.t('door.blocked'), 'warn', 2); return; }
        LM.world.set(hit.x, by, hit.z, LM.BLOCK_ID[name]);
        LM.world.set(hit.x, by + 1, hit.z, LM.BLOCK_ID[name + '_top']);
        this._worldDirty = true;
        LM.audio.play('click');
    },
    // 3.3 — dormir : enregistre le point de réapparition ; la nuit, passe au matin (sans monstre proche)
    sleep(hit) {
        if (this.mode !== 'survival' || this.dead) return;
        this.stats.bed = [hit.x, hit.y, hit.z];
        if (!this.isNight()) { LM.ui.toast(LM.t('bed.spawnSet'), 'gold'); this._saveSoon(); return; }
        const P = LM.player.pos;
        if (LM.entities.monsters.some(m => !m.dead && Math.hypot(m.group.position.x - P.x, m.group.position.z - P.z) < 10)) { LM.ui.toast(LM.t('bed.monsters'), 'warn'); return; }
        this.setTime(LM.CFG.NIGHT_END + 0.02);
        this.health = this.maxHealth();
        this.hunger = Math.max(0, this.hunger - 3);
        LM.audio.play('quest');
        LM.ui.toast(LM.t('bed.slept'), 'gold');
        LM.platform.track('milestone', { milestone_id: 'slept' });
        this._refreshHud();
        this.saveGame();
    },

    placeTorch() {
        if (!(this.inv.torch > 0)) { this._msg('notorch', LM.t(this.mode === 'creative' ? 'flat.empty' : 'msg.noTorch'), 'warn', 2); return; }
        this.placeBlock('torch');
    },

    placeBlock(key) {
        const hit = this._target;
        if (!hit) return false;
        if (!(this.inv[key] > 0)) return false;
        const x = hit.x + hit.nx, y = hit.y + hit.ny, z = hit.z + hit.nz;
        if (LM.world.get(x, y, z) !== 0) return false;
        let id = LM.BLOCK_ID[key];
        // 3.3 : la porte et l'escalier se tournent selon le regard du joueur
        const P = LM.player, fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), alongZ = Math.abs(fz) >= Math.abs(fx);
        if (key === 'stairs') id = LM.BLOCK_ID[alongZ ? (fz < 0 ? 'stairs' : 'stairs_s') : (fx > 0 ? 'stairs_e' : 'stairs_w')];
        if (key === 'door' && !alongZ) id = LM.BLOCK_ID.door_ew;
        if (LM.BLOCKS[id].render !== 'torch' && LM.player.overlapsBlock(x, y, z)) return false;
        if (y < LM.CFG.Y_MIN + 1 || y > LM.CFG.Y_MAX) return false;
        if (key === 'door') {     // une porte fait 2 blocs de haut
            if (y + 1 > LM.CFG.Y_MAX || LM.world.get(x, y + 1, z) !== 0 || LM.player.overlapsBlock(x, y + 1, z)) { this._msg('door', LM.t('door.noRoom'), 'warn', 2); return false; }
            if (!LM.world.set(x, y, z, id)) return false;
            LM.world.set(x, y + 1, z, LM.BLOCK_ID[LM.BLOCKS[id].key + '_top']);
        } else if (!LM.world.set(x, y, z, id)) return false;
        this._worldDirty = true;
        this.removeItem(key, 1);
        LM.audio.play('place');
        if (LM.BLOCKS[id].light) this._lightsT = 0;
        if (this.mode === 'survival') {
            this.stats.placed++;
            LM.progress.bump(this, 'placed', 1);
            this.questEvent('place', key, 1);
            this._refreshHud();
        }
        return true;
    },

    // =========================================================
    // COMBAT
    // =========================================================
    _attack(mob) {
        const w = this.weaponDef();
        this.attackCd = w.cooldown;
        LM.audio.play('hit');
        // 3.5 — Embuscade : sortir d'une cachette double les dégâts du coup suivant
        const ambush = LM.battle && LM.battle.ambush;
        let dmg = w.damage;
        if (ambush) { dmg *= 2; LM.battle.useAmbush(); }
        this._floatText((ambush ? LM.t('hide.hit') + ' ' : '') + '-' + dmg, 'hit');
        this._wearWeapon();
        if (mob.isAnimal) {
            if (LM.entities.hitAnimal(mob, dmg, LM.player.pos)) this._onAnimalKill(mob);
            return;
        }
        if (LM.entities.hitMonster(mob, dmg, LM.player.pos)) this._onKill(mob);
        // 3.5 — Masse de guerre : le coup touche aussi les créatures autour de la cible
        if (w.aoe) {
            const c = mob.group.position;
            for (const o of LM.entities.monsters.slice()) {
                if (o === mob || o.dead) continue;
                if (o.group.position.distanceTo(c) > w.aoe) continue;
                const side = Math.max(1, Math.round(dmg * 0.6));
                if (LM.entities.hitMonster(o, side, LM.player.pos)) this._onKill(o);
            }
        }
        this._updateBossBar();
    },

    // 3.5 — Lancer une bombe (arme de type « bomb ») : elle part en arc et explose après sa mèche
    _throwBomb() {
        if (this.attackCd > 0) return;
        const key = this.weapon, w = this.weaponDef();
        if (this.mode === 'survival' && !(this.weapons[key] > 0)) { this._msg('nobomb', LM.t('msg.noBombs'), 'warn', 2); return; }
        this.attackCd = w.cooldown;
        LM.bombs.throwBomb(key, this._eyeV, this._dir);
        this._wearWeapon();
        this._refreshHud();
    },

    _shoot() {
        if (this.attackCd > 0) return;
        const w = this.weaponDef();
        if (this.mode === 'survival') {
            if (this.ammo <= 0) { this._msg('noarrow', LM.t('msg.noArrows'), 'warn', 2); return; }
            this.ammo--;
        }
        this.attackCd = w.cooldown;
        LM.entities.fireArrow(this._eyeV, this._dir, w.damage);
        LM.audio.play('bow');
        this._wearWeapon();
        this._refreshHud();
    },

    _wearWeapon() {
        if (this.mode !== 'survival' || !this.weapon) return;
        const bomb = this.weaponDef().type === 'bomb';
        this.weapons[this.weapon] -= 1;
        if (this.weapons[this.weapon] <= 0) {
            // Une bombe lancée n'est pas « cassée » : il n'y en a plus
            LM.ui.toast(bomb ? LM.t('msg.noBombs') : LM.t('msg.weaponBroke', { w: LM.t('item.' + this.weapon) }), 'warn');
            delete this.weapons[this.weapon];
            this.weapon = Object.keys(this.weapons)[0] || null;
        }
        this._refreshHud();
    },

    _onAnimalKill(a) {
        LM.audio.play('kill');
        if (this.mode !== 'survival') return;
        this._animalDrops(a);
        const range = LM.ANIMALS[a.type].coins;
        const coins = Math.round((range[0] + Math.floor(Math.random() * (range[1] - range[0] + 1))) * this.eventMultiplier());
        this.stats.kills++;
        LM.progress.bump(this, 'kills', 1);
        this.addCoins(coins);
        this._floatText('+' + coins, 'coin');
        this._saveSoon();
    },

    _onKill(mob) {
        const t = LM.MONSTERS[mob.type];
        LM.audio.play('kill');
        if (this.mode !== 'survival') return;
        LM.missions.onEvent('kill', mob.type, 1);
        LM.battle.onKill(mob);          // 3.5 : progression des vagues du champ de bataille
        this.stats.kills++;
        if (this.stats.life) this.stats.life.kills++;
        LM.onboard.onKill(mob);
        LM.progress.bump(this, 'kills', 1);
        LM.progress.eventBump(this, 'kill', 1);
        if (mob.boss) {
            LM.progress.eventBump(this, 'boss', 1);
            this.stats.bossKills = this.stats.bossKills || {};
            this.stats.bossKills[mob.bossKey] = (this.stats.bossKills[mob.bossKey] || 0) + 1;
        }
        const range = mob.boss ? LM.BOSSES[mob.bossKey].coins : t.coins;
        const coins = Math.round((range[0] + Math.floor(Math.random() * (range[1] - range[0] + 1))) * this.eventMultiplier());
        this.addCoins(coins);
        this._floatText('+' + coins, 'coin');
        this._saveSoon();
        if (mob.boss) {
            LM.ui.toast(LM.t('boss.defeated', { n: coins }), 'gold');
            this._updateBossBar();
            this.stats.bonusChest = (this.stats.bonusChest || 0) + 1;
            this.questEvent('boss', null, 1);
            LM.platform.track('milestone', { milestone_id: 'boss_defeated', boss_id: mob.bossKey || 'boss' });
            LM.telemetry.complete('boss', mob.bossKey || 'boss', this.nightCount || 0);
            this.bossCooldown = 8;   // pause avant le boss suivant de la file
            setTimeout(() => this.naturalBreakAd('boss'), 3500);   // 3.2 : moment de victoire = pause naturelle
            this._clearArena();
        }
    },


    // Annonce, au lever du jour, le boss de la nuit suivante (objectif visible à l'avance)
    _announceBoss() {
        const n = this.nightCount + 1;
        for (const key of Object.keys(LM.BOSSES)) {
            const b = LM.BOSSES[key];
            if (n >= b.fromNight && (n - b.fromNight) % b.everyNights === 0) {
                setTimeout(() => LM.ui.toast(LM.t('boss.tomorrow', { name: LM.t('boss.' + key) }), 'warn'), 2500);
                return;
            }
        }
    },

    // Combo : des minerais enchaînés à moins de COMBO_WINDOW s rapportent des pièces en plus
    _combo() {
        const now = this.time;
        this._comboN = now - (this._comboT || -99) <= LM.CFG.COMBO_WINDOW ? (this._comboN || 1) + 1 : 1;
        this._comboT = now;
        if (this._comboN < 2) return;
        const bonus = Math.min(this._comboN - 1, LM.CFG.COMBO_MAX);
        this.addCoins(bonus);
        this._floatText(LM.t('combo', { n: this._comboN, c: bonus }), 'coin');
        LM.audio.play('coin');
    },

    // Flèche de guidage : vers le minerai demandé par la quête, ou vers la base pour vendre ou acheter
    _updateGuide() {
        const el = document.getElementById('quest-arrow');
        if (!el) return;
        const P = LM.player;
        let tx = null, ty = 0, tz = 0;
        const q = this.currentQuest();
        if (this.mode === 'survival' && q && !this.dead) {
            if ((q.type === 'sell' || q.type === 'buy') && !this.nearBase()) {
                tx = LM.world.base.x; ty = P.pos.y; tz = LM.world.base.z;
            } else if (q.type === 'mine' && q.targets && q.targets.every(k => LM.BLOCKS[LM.BLOCK_ID[k]] && LM.BLOCKS[LM.BLOCK_ID[k]].ore)) {
                // minerai le plus proche dans un rayon de 20 blocs (recherche limitée, une fois par seconde)
                const ids = new Set(q.targets.map(k => LM.BLOCK_ID[k]));
                const px = Math.floor(P.pos.x), py = Math.floor(P.pos.y), pz = Math.floor(P.pos.z);
                let best = Infinity;
                for (let dy = -14; dy <= 6; dy++) for (let dx = -20; dx <= 20; dx++) for (let dz = -20; dz <= 20; dz++) {
                    const d2 = dx * dx + dz * dz + dy * dy * 1.5;
                    if (d2 >= best) continue;
                    if (ids.has(LM.world.get(px + dx, py + dy, pz + dz))) { best = d2; tx = px + dx + 0.5; ty = py + dy + 0.5; tz = pz + dz + 0.5; }
                }
            }
        }
        // 3.5 : sans objectif de quête, la flèche mène au champ de bataille quand il est à portée
        if (tx === null && this.mode === 'survival' && !this.dead && LM.danger.tier() >= 1) {
            const b = LM.battle.place();
            if (b && Math.hypot(b.x - P.pos.x, b.z - P.pos.z) < 140) { tx = b.x + 0.5; ty = b.y + 1; tz = b.z + 0.5; }
        }
        if (tx === null) { el.hidden = true; this._guide = null; return; }
        const dist = Math.hypot(tx - P.pos.x, tz - P.pos.z);
        if (dist < 2.5 && Math.abs(ty - P.pos.y) < 3) { el.hidden = true; this._guide = null; return; }
        this._guide = { x: tx, y: ty, z: tz };
        el.hidden = false;
        const dyTxt = ty < P.pos.y - 3 ? ' · ' + LM.t('arrow.below') : ty > P.pos.y + 4 ? ' · ' + LM.t('arrow.above') : '';
        document.getElementById('quest-arrow-txt').textContent = Math.round(Math.hypot(tx - P.pos.x, ty - P.pos.y, tz - P.pos.z)) + ' m' + dyTxt;
    },
    // Rotation de la flèche à chaque image (suit la caméra)
    _orientGuide() {
        if (!this._guide) return;
        const P = LM.player, g = this._guide;
        const target = Math.atan2(-(g.x - P.pos.x), -(g.z - P.pos.z));
        const rel = target - P.yaw;
        document.getElementById('quest-arrow-ico').style.transform = 'rotate(' + (-rel) + 'rad)';
    },

    // Boss : les boss dus cette nuit sont mis en file, puis apparaissent un par un
    _maybeSpawnBoss() {
        if (this.mode !== 'survival' || this.dead) return;
        this.bossQueue = this.bossQueue || [];
        for (const key of Object.keys(LM.BOSSES)) {
            const b = LM.BOSSES[key];
            const n = this.nightCount;
            if (n < b.fromNight || (n - b.fromNight) % b.everyNights !== 0) continue;
            if (!this.bossQueue.includes(key)) this.bossQueue.push(key);
        }
        this._spawnNextBoss();
    },

    // Fait apparaître le premier boss de la file, seulement si aucun boss n'est en vie
    _spawnNextBoss() {
        this.bossQueue = this.bossQueue || [];
        if (!this.bossQueue.length || this.dead) return;
        if (LM.entities.monsters.some(m => m.boss && !m.dead)) return;
        const key = this.bossQueue[0];
        const b = LM.BOSSES[key];
        const P = LM.player.pos;
        for (let tries = 0; tries < 8; tries++) {
            const ang = Math.random() * Math.PI * 2;
            const x = Math.floor(P.x + Math.cos(ang) * 24) + 0.5;
            const z = Math.floor(P.z + Math.sin(ang) * 24) + 0.5;
            const g = LM.world.groundAt(x, z);
            if (g === null) continue;
            this.bossQueue.shift();
            const boss = LM.entities.spawnMonster(b.monster, x, g, z, { boss: true, key, hp: b.hp, scale: b.scale, damage: b.damage, speed: b.speed, tint: b.tint });
            boss.anchor = { x, z, r: b.arena || 16 };
            this._setArena(x, g, z, boss.anchor.r);
            LM.ui.toast(LM.t('boss.warn', { name: LM.t('boss.' + key) }), 'warn');
            this._updateBossBar();
            return;
        }
    },

    // Comportements propres aux boss (invocations, etc.)
    // Pub interstitielle du lever du jour : jamais en pleine action (règle Playgama).
    // Elle est mise en attente et montrée à la prochaine pause naturelle :
    // fermeture de la boutique ou pause demandée par le joueur. Espacée d'au moins 3 minutes.
    // 2.7 : pub plein écran (interstitiel) uniquement aux PAUSES NATURELLES — jamais en pleine action :
    //   réapparition au camp, retour au camp (H), ouverture du menu pause, fermeture de la boutique ou du camp.
    // Règles : la fréquence est celle de la Bridge (pas de délai maison), rien pendant le tutoriel
    // de jeu ni pendant le tutoriel, et le Bridge Playgama peut encore refuser un appel trop rapproché.
    _midgameAd() {},
    _canBreakAd() {
        // 3.3.2 : plus de délai maison entre deux pubs — la Bridge Playgama décide de la fréquence
        // (règle 7 du SDK). Le jeu choisit seulement les moments : pas pendant le tutoriel.
        if (!LM.platform.active || !this.started) return false;
        // 3.21.5 : on ne teste plus document.hasFocus(). Sur Playgama le jeu tourne dans une
        // iframe : un clic sur la page autour lui retire le focus, et la pub était refusée
        // alors que le joueur est bien là. visibilityState suffit pour l'onglet caché.
        if (document.visibilityState !== 'visible') return false;
        // 3.21.5 : seule la toute première étape du tutoriel interdit une coupure publicitaire.
        // Avant, les trois étapes la bloquaient, et un testeur en début de partie ne pouvait
        // jamais en déclencher une (relevé par l'outil de certification).
        if (LM.tutorial && LM.tutorial.active() && LM.tutorial.st && LM.tutorial.st().step === 0) return false;
        return true;
    },
    // Lance la pub si c'est permis ; la promesse se résout quand le jeu peut continuer
    async naturalBreakAd(reason) {
        if (!this._canBreakAd() || this._breakBusy) return false;
        this._breakBusy = true;
        this._lastMidgameAd = Date.now();
        LM.platform.track('interstitial_break', { reason: reason || 'pause', mode: this.mode });
        const shown = await LM.platform.midgame();
        this._breakBusy = false;
        return shown;
    },

    // Événement du week-end : pièces ×1,5 sur les monstres et les ventes (samedi et dimanche)
    eventMultiplier() {
        const day = new Date().getDay();
        let m = (day === 0 || day === 6) ? 1.5 : 1;
        m *= LM.progress.currentEvent(this).ev.coinMul || 1;     // événement de la semaine
        if (this.stats.vip || LM.platform.owns('vip_pass')) m *= 1 + LM.PRODUCTS.vip_pass.vipBonus;   // Pass VIP (achat unique)
        m *= LM.camp.coinMul();                                  // Mineraidex 25 %, Laboratoire niveau 6
        return m;
    },

    // Achat in-app : donne la récompense une fois la transaction validée par la plateforme
    async buyProduct(id) {
        if (this.mode !== 'survival' || !LM.platform.paymentsSupported) return;
        if (LM.PRODUCTS[id].type === 'permanent' && (this.stats.vip || LM.platform.owns(id))) return;
        const ok = await LM.platform.purchase(id);
        if (!ok) { LM.ui.toast(LM.t('pay.failed'), 'warn'); return; }
        if (LM.PRODUCTS[id].coins) this.addCoins(LM.PRODUCTS[id].coins);
        if (id === 'vip_pass') this.stats.vip = true;
        LM.audio.play('buy');
        LM.ui.toast(LM.t('pay.thanks'), 'gold');
        this._refreshHud();
        this._saveSoon();
    },

    buyCompanion() {
        if (this.mode !== 'survival' || this.stats.companion) return;
        if (!this._pay(LM.camp.price(LM.COMPANION.price))) return;
        this.stats.companion = true;
        LM.entities.spawnCompanion();
        LM.audio.play('buy');
        LM.ui.toast(LM.t('msg.companionBought'), 'gold');
        this._refreshHud();
        this._saveSoon();
    },

    _companionTick(dt) {
        const c = LM.entities.companion;
        if (c) c.group.visible = !!this.stats.companion && this.mode === 'survival';
        if (!this.stats.companion || this.mode !== 'survival') return;
        if (!c) { LM.entities.spawnCompanion(); return; }
        const P = LM.player.pos;
        // Suit le joueur à environ 2 blocs derrière
        const ang = LM.player.yaw + Math.PI;
        const tx = P.x + Math.sin(ang) * 2, tz = P.z + Math.cos(ang) * 2;
        const cp = c.group.position;
        cp.x += (tx - cp.x) * Math.min(1, dt * 4);
        cp.z += (tz - cp.z) * Math.min(1, dt * 4);
        const g = LM.world.groundAt(cp.x, cp.z);
        if (g !== null) cp.y = g;
        c.cd = (c.cd || 0) - dt;
        if (c.cd > 0) return;
        const target = LM.entities.monsters.find(m => !m.dead && m.group.position.distanceTo(cp) < LM.COMPANION.range);
        if (!target) return;
        c.cd = LM.COMPANION.cooldown;
        if (LM.entities.hitMonster(target, LM.COMPANION.damage, cp)) this._onKill(target);
    },

    _bossTick(dt) {
        if (this.bossCooldown > 0) {
            this.bossCooldown -= dt;
            if (this.bossCooldown <= 0) this._spawnNextBoss();
        } else if (this.bossQueue && this.bossQueue.length && !LM.entities.monsters.some(m => m.boss && !m.dead)) {
            this._spawnNextBoss();
        }
        const boss = LM.entities.monsters.find(m => m.boss && !m.dead);
        if (!boss) { this._clearArena(); return; }
        this._leashBoss(boss);
        const cfg = LM.BOSSES[boss.bossKey];
        if (!cfg.summon) return;
        boss.summonTimer = (boss.summonTimer === undefined ? cfg.summon.every : boss.summonTimer) - dt;
        if (boss.summonTimer > 0) return;
        boss.summonTimer = cfg.summon.every;
        const alive = LM.entities.monsters.filter(m => !m.dead && !m.boss).length;
        const room = Math.min(cfg.summon.count, cfg.summon.max - alive);
        const p = boss.group.position;
        for (let i = 0; i < room; i++) {
            const x = Math.floor(p.x + (Math.random() * 6 - 3)) + 0.5;
            const z = Math.floor(p.z + (Math.random() * 6 - 3)) + 0.5;
            const g = LM.world.groundAt(x, z);
            if (g === null || !LM.entities._free(x, g, z)) continue;
            LM.entities.spawnMonster(cfg.summon.monster, x, g, z);
        }
    },

    // Arène : anneau rouge au sol, le boss est ramené dans le cercle s'il s'en éloigne
    _setArena(x, y, z, r) {
        this._clearArena();
        const ring = new THREE.Mesh(
            new THREE.RingGeometry(r - 0.4, r, 64),
            new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(x, y + 0.05, z);
        LM.entities.scene.add(ring);
        this._arenaRing = ring;
    },

    _clearArena() {
        if (!this._arenaRing) return;
        LM.entities.scene.remove(this._arenaRing);
        this._arenaRing.geometry.dispose();
        this._arenaRing.material.dispose();
        this._arenaRing = null;
    },

    _leashBoss(boss) {
        const a = boss.anchor;
        if (!a) return;
        const p = boss.group.position;
        const dx = p.x - a.x, dz = p.z - a.z, d = Math.hypot(dx, dz);
        if (d > a.r) { p.x = a.x + dx / d * a.r; p.z = a.z + dz / d * a.r; }
    },

    _updateBossBar() {
        const bar = document.getElementById('boss-bar');
        if (!bar) return;
        const boss = LM.entities.monsters.find(m => m.boss && !m.dead);
        bar.hidden = !boss;
        if (!boss) return;
        document.getElementById('boss-name').textContent = LM.t('boss.' + boss.bossKey);
        document.getElementById('boss-fill').style.width = Math.max(0, boss.hp / boss.maxHp * 100) + '%';
    },

    addCoins(n) {
        this.coins += n;
        this.stats.coinsEarned += n;
        LM.ui.updateCoins(this.coins);
        if (this.mode === 'survival') LM.progress.checkAchievements(this);
        LM.audio.play('coin');
        this.questEvent('earn', null, n);
    },

    _damageEnabled() { return this.mode === 'survival' || this.settings.creativeDamage; },

    hurt(amount, source) {
        if (!this._damageEnabled() || this.dead || this.damageCd > 0) return;
        this.damageCd = 0.5;
        if (this.armor) amount = Math.max(1, Math.round(amount * 0.75));
        this.health = Math.max(0, this.health - amount);
        this.sinceDamage = 0;
        LM.ui.flashDamage();
        LM.audio.play('hurt');
        this._refreshHud();
        if (this.health <= 0) this.die(source);
    },

    // 2.3 — Mort : animation, puis « Continuer l'aventure ? ». Une partie des pièces est perdue,
    // rendue si le joueur se relève sur place. Le sac, les outils et la progression sont conservés.
    die(source) {
        if (this.dead) return;
        this.dead = true;
        LM.audio.play('death');
        LM.input.releaseAll();
        const P = LM.player.pos, survival = this.mode === 'survival', D = LM.DANGER;
        const L = this.stats.life || { t: 0, kills: 0, ores: 0 };
        const loss = survival ? Math.min(D.DEATH_COIN_CAP, Math.floor(this.coins * D.DEATH_COIN_LOSS)) : 0;
        this._death = { cause: source || 'mob', depth: Math.max(0, -Math.floor(P.y)), life: L.t, kills: L.kills, ores: L.ores, loss, best: false };
        if (survival) {
            this.stats.deaths++;
            if (L.t > (this.stats.bestLife || 0)) { this.stats.bestLife = L.t; this._death.best = L.t > 60; }
            this.coins -= loss;            // appliqué tout de suite (rendu si on se relève)
            LM.ui.updateCoins(this.coins);
            LM.telemetry.death(this._death.cause);
            { const q = this.currentQuest(); LM.telemetry.fail('quest', q ? q.id : 'all_done', this.questIndex + 1, { night: this.isNight(), cause: this._death.cause, life_s: Math.round(L.t) }); }
            LM.telemetry.onDeath(this._death.cause);
        }
        // Animation de mort (la caméra tombe, l'écran rougit), puis l'écran de choix
        this._deathAnim = 0;
        document.body.classList.add('dying');
        clearTimeout(this._deathTimer);
        this._deathTimer = setTimeout(() => { if (this.dead) this._showDeath(); }, 1400);
        this.saveGame();
    },
    freeReviveLeft() { return Math.max(0, LM.DANGER.FREE_REVIVE_MS - (Date.now() - (this.stats.freeReviveAt || 0))); },
    _showDeath() {
        const d = this._death, $ = (id) => document.getElementById(id), survival = this.mode === 'survival';
        const mmss = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
        const causeKey = 'death.cause.' + d.cause;
        const cause = LM.MONSTERS[d.cause] ? LM.t('death.cause.mobName', { m: LM.t('mob.' + d.cause) }) : (LM.t(causeKey) !== causeKey ? LM.t(causeKey) : LM.t('death.cause.mob'));
        $('death-cause').textContent = cause;
        const st = $('death-stats');
        st.innerHTML = '';
        st.hidden = !survival;
        if (survival) {
            const rows = [['death.s.life', mmss(d.life) + (d.best ? ' ★' : '')], ['death.s.depth', d.depth ? 'Y −' + d.depth : LM.t('death.s.surface')],
                ['death.s.kills', d.kills], ['death.s.ores', d.ores], ['death.s.best', mmss(this.stats.bestLife || 0)]];
            for (const [k, v] of rows) { const c = document.createElement('div'); c.innerHTML = '<span></span><b></b>'; c.firstChild.textContent = LM.t(k); c.lastChild.textContent = v; st.appendChild(c); }
        }
        const free = this.freeReviveLeft() <= 0;
        const rv = $('btn-revive');
        rv.hidden = !survival;
        rv.classList.toggle('reward', !free);
        rv.classList.toggle('free', free);
        rv.disabled = !free && !LM.platform.active;
        $('btn-revive-txt').textContent = free ? LM.t('death.reviveFree') : (LM.platform.active ? LM.t('death.reviveAd') : LM.t('death.adUnavailable'));
        const left = Math.ceil(this.freeReviveLeft() / 1000);
        // 3.22 : quand le gratuit est en recharge, on dit ce que la pub apporte au lieu de ne
        // montrer que le compte à rebours — la pub n'était choisie que dans 58 relances sur 265.
        $('revive-note').textContent = survival
            ? (free ? LM.t('death.reviveFreeNote')
                    : LM.t('death.reviveAdNote') + ' · ' + LM.t('death.reviveNext', { t: mmss(left) }))
            : '';
        $('btn-respawn-txt').textContent = d.loss > 0 ? LM.t('death.respawnLoss', { n: d.loss }) : LM.t('death.respawn');
        LM.ui.open('screen-death');
        document.body.classList.remove('dying');
    },
    // Se relever sur place : gratuit une fois toutes les 10 minutes, sinon pub récompensée (jamais imposée)
    async revive() {
        if (!this.dead || this._reviving || this.mode !== 'survival') return;
        const free = this.freeReviveLeft() <= 0;
        if (!free) {
            if (!LM.platform.active) return;
            this._reviving = true;
            // 3.26 : l'attente peut durer une dizaine de secondes le temps que la regie
            // remplisse. Sans retour a l'ecran, le joueur croit que le bouton est casse.
            const rv = document.getElementById('btn-revive'), tx = document.getElementById('btn-revive-txt');
            const avant = tx ? tx.textContent : '';
            if (tx) tx.textContent = LM.t('death.reviveLoading');
            if (rv) rv.disabled = true;
            const ok = await LM.platform.rewarded('revive');
            this._reviving = false;
            if (tx) tx.textContent = avant;
            if (rv) rv.disabled = false;
            if (!ok) { LM.ui.toast(LM.t('msg.adRetry'), 'warn'); return; }
        } else this.stats.freeReviveAt = Date.now();
        LM.platform.track('revive', { free, cause: this._death.cause });
        this.coins += this._death.loss;                    // les pièces perdues sont rendues
        LM.ui.updateCoins(this.coins);
        this.dead = false;
        // 3.22 : se relever par la pub rend toute la vie et protège plus longtemps, se relever
        // gratuitement reste à 60 %. La pub devient un vrai choix, pas un lot de consolation —
        // et le gratuit n'est pas durci, pour ne pas abîmer la rétention.
        this.health = free ? Math.max(1, Math.ceil(this.maxHealth() * LM.DANGER.REVIVE_HEALTH)) : this.maxHealth();
        this.damageCd = free ? 3 : 8;                        // secondes d'invincibilité
        this.sinceDamage = 0;
        const P = LM.player, safe = LM.danger.safePos();
        if (['lava', 'toxic', 'fall', 'rock'].includes(this._death.cause) && safe) P.pos.set(safe[0], safe[1], safe[2]);
        P.vel.set(0, 0, 0);
        LM.danger._poison = null;
        for (const m of LM.entities.monsters) {             // onde de choc : les créatures proches reculent
            const p = m.group.position, d = Math.hypot(p.x - P.pos.x, p.z - P.pos.z);
            if (d < 7 && !m.boss) for (let k = 0; k < 4; k++) LM.entities._move(m, (p.x - P.pos.x) / (d || 1) * 0.8, (p.z - P.pos.z) / (d || 1) * 0.8, 0);
        }
        LM.ui.close();
        this._focusGame();
        this._refreshHud();
        LM.ui.toast(LM.t('death.revived'), 'gold');
        this.saveGame();
    },

    // Redonne le focus clavier au jeu (iframe du portail)
    // 3.3.3 : après une pub, la souris est recapturée sans clic. La capture avait été rendue par le jeu
    // lui-même (exitPointerLock), ce que les navigateurs acceptent ; si l'un d'eux refuse, la première
    // touche du clavier relance le jeu (voir _bindInput).
    // 3.4 : fermeture d'une fenêtre par un clic ou une touche → on reprend la souris dans ce même geste
    _lockAfterWindow() {
        if (this.touchMode || LM.ui.openPanel || this.dead || LM.input.pointerLocked || LM.input.dragLook) return;
        LM.input.requestLock(true);
    },
    _resumeAfterAd() {
        if (!this._relockAfterAd) return;
        const tryLock = () => {
            if (LM.platform.adPlaying || LM.ui.openPanel || this.dead || this.touchMode || LM.input.pointerLocked) return;
            LM.input.requestLock(false);
        };
        tryLock();
        setTimeout(tryLock, 300);      // l'iframe de pub peut garder le focus quelques instants
        setTimeout(() => { if (LM.input.pointerLocked || LM.platform.adPlaying) this._relockAfterAd = false; }, 1500);
    },
    _focusGame() {
        try { window.focus(); } catch (e) {}
        try { this.renderer.domElement.focus({ preventScroll: true }); } catch (e) {}
    },

    respawn() {
        clearTimeout(this._deathTimer);
        document.body.classList.remove('dying');
        this._focusGame();
        this.dead = false;
        if (this.mode === 'survival') {
            this.stats.life = { t: 0, kills: 0, ores: 0 };    // nouvelle vie : le compteur de survie repart
            LM.danger._survT = 0;
            LM.danger._poison = null;
            if (LM.danger.event) LM.danger._endEvent(false);
        }
        this.health = this.maxHealth();
        this.hunger = Math.max(this.hunger || 0, 14);      // 3.3 : on se relève avec de quoi tenir
        this.sinceDamage = 99;
        LM.entities.clear();
        LM.bombs.reset();                  // 3.5 : les bombes en vol et la bataille ne survivent pas à la mort
        LM.battle._stop(false);
        if (this.mode === 'survival') this._spawnPoint();
        else LM.player.pos.y = (LM.world.groundAt(LM.player.pos.x, LM.player.pos.z) || LM.player.pos.y);
        LM.world.loadAround(LM.player.pos.x, LM.player.pos.z, 1);
        LM.player.snapToGround();
        LM.ui.close();
        this._refreshHud();
        this.saveGame();
    },

    // =========================================================
    // BASE, MARCHAND
    // =========================================================
    distToBase() {
        const b = LM.world.base;
        if (!b) return Infinity;
        const P = LM.player.pos;
        return Math.hypot(P.x - (b.x + 0.5), P.z - (b.z + 0.5));
    },
    nearBase() { return this.mode === 'survival' && this.distToBase() <= LM.CFG.TRADE_RADIUS + 0.5 && Math.abs(LM.player.pos.y - (LM.world.base.floor + 1)) < 4; },

    tryOpenShop(fromKey) {
        if (this.mode !== 'survival' || this.dead) return;
        if (LM.ui.openPanel && !LM.ui.isOpen('panel-shop')) return;
        if (!this.nearBase()) { if (fromKey) this._msg('far', LM.t('msg.shopFar', { key: LM.ui.keyLabel('KeyH') }), 'warn', 2); return; }
        LM.ui._stationFilter = null;
        LM.ui.renderShop();
        LM.ui.open('panel-shop');
    },

    goHome() {
        if (this.mode !== 'survival' || this.dead) return;
        const wait = Math.ceil(LM.CFG.HOME_COOLDOWN - (this.time - this.lastHome));
        if (wait > 0) { LM.ui.toast(LM.t('msg.homeCooldown', { s: wait }), 'warn'); return; }
        this.lastHome = this.time;
        if (LM.ui.openPanel) LM.ui.close();
        const go = () => {
            this._spawnPoint();
            LM.world.loadAround(LM.player.pos.x, LM.player.pos.z, 1);
            LM.player.snapToGround();
            LM.player.vel.set(0, 0, 0);
            LM.ui.toast(LM.t('msg.home'));
            this._saveSoon();
        };
        this.naturalBreakAd('home').then(go);      // pause naturelle : retour au camp
    },

    // Bonus de minage +50 % pendant 5 minutes, débloqué par une pub récompensée
    async boostMining() {
        if (this._busyAd) return;
        this._busyAd = true;
        const ok = await LM.platform.rewarded('mining_boost');
        this._busyAd = false;
        if (!ok) return;
        this.boostUntil = this.time + 300;
        LM.audio.play('pickup');
        LM.ui.toast(LM.t('msg.boost'), 'gold');
    },

    // Bonus quotidien : une fois par jour (jour local), en Survival
    // Bonus de connexion : 7 jours de récompenses croissantes ; un jour manqué est pardonné, deux jours manqués remettent à zéro
    _dailyBonus() {
        if (this.mode !== 'survival') return;
        const today = new Date().toISOString().slice(0, 10);
        const key = 'lorenmine_login';
        let st = null;
        try { st = JSON.parse(LM.platform.storage.get(key) || 'null'); } catch (e) { st = null; }
        if (st && st.last === today) return;
        const gap = st && st.last ? Math.round((new Date(today) - new Date(st.last)) / 86400000) : 99;
        const day = st && gap <= 2 ? (st.day % LM.LOGIN_REWARDS.length) + 1 : 1;
        // 2.6 : série de jours consécutifs (un jour de battement toléré) et coffre quotidien gratuit
        const streak = st && gap <= 2 ? (st.streak || st.day || 1) + 1 : 1;
        LM.platform.storage.set(key, JSON.stringify({ last: today, day, streak }));
        const coins = LM.LOGIN_REWARDS[day - 1];
        this.addCoins(coins);
        this.stats.dailyDouble = { amount: coins };
        LM.ui.toast(LM.t('msg.loginDay', { n: coins, day, total: LM.LOGIN_REWARDS.length }), 'gold');
        if (st) {      // joueur qui revient : coffre du jour (Réclamer ou pub ×2) et message de retour
            const loot = this.rollChestLoot(Math.min(4, 1 + Math.floor(streak / 2)));
            LM.rewards.offer({ kind: 'daily', title: LM.t('daily.chest', { n: streak }), coins: loot.coins, items: loot.items, placement: 'daily_double' });
            setTimeout(() => LM.ui.toast(LM.t('daily.back', { n: streak }), 'gold'), 1500);
        }
        this._saveSoon();
    },

    // Valeur de vente : prix du minerai × bonus de collection / Laboratoire
    oreValue(k, n) { return Math.round(n * LM.ORES[k].price * (this.mode === 'survival' ? LM.camp.coinMul() : 1)); },
    sellValue() { let t = 0; for (const k of LM.ORE_KEYS) t += this.oreValue(k, this.inv[k] || 0); return t; },

    sell(key) {
        const n = this.inv[key] || 0;
        if (!n) return;
        const value = this.oreValue(key, n);
        delete this.inv[key];
        this.addCoins(value);
        LM.progress.bump(this, 'sold', value);
        LM.audio.play('sell');
        this.questEvent('sell', key, 1);
        this._afterShop();
    },
    // Vente de tous les minerais ; avec double = true, une pub récompensée doit être vue avant la vente
    async sellAll(double) {
        if (double) {
            if (this._busyAd) return;
            this._busyAd = true;
            const ok = await LM.platform.rewarded('sell_double');
            this._busyAd = false;
            if (!ok) return;
        }
        const base = this.sellValue();
        if (!base) return;
        const total = double ? base * 2 : base;
        for (const k of LM.ORE_KEYS) delete this.inv[k];
        this.addCoins(total);
        LM.progress.bump(this, 'sold', total);
        LM.audio.play('sell');
        LM.ui.toast(LM.t('msg.sold', { n: total }), 'gold');
        this.questEvent('sell', null, 1);
        this._afterShop();
    },

    _pay(price) {
        if (this.coins < price) { LM.audio.play('deny'); LM.ui.toast(LM.t('msg.notEnough'), 'warn'); return false; }
        this.coins -= price;
        LM.ui.updateCoins(this.coins);
        return true;
    },
    _afterShop() { LM.ui.renderShop(); LM.ui.renderHotbar(); this._refreshHud(); this.saveGame(); },

    buyPickaxe(i) {
        const p = LM.PICKAXES[i];
        if (!p || this.pickaxe >= i || this.pickaxe < i - 1) return;
        if (!this._pay(LM.camp.price(p.price))) return;
        this.pickaxe = i;
        LM.audio.play('buy');
        LM.ui.toast(LM.t('msg.bought', { item: LM.t('item.' + p.key) }), 'gold');
        this.questEvent('buy', p.key, 1);
        this._afterShop();
    },
    buyBackpack() {
        const next = LM.BACKPACK[this.backpack + 1];
        if (!next || !this._pay(LM.camp.price(next.price))) return;
        this.backpack++;
        LM.audio.play('buy');
        LM.ui.toast(LM.t('msg.backpackUp', { n: next.capacity }), 'gold');
        this._afterShop();
    },
    buyHealth() {
        const next = LM.MAX_HEALTH_UPGRADES[this.healthLevel + 1];
        if (!next || !this._pay(LM.camp.price(next.price))) return;
        this.healthLevel++;
        this.health = this.maxHealth();
        LM.audio.play('buy');
        LM.ui.toast(LM.t('msg.healthUp', { n: next.max }), 'gold');
        this._afterShop();
    },
    buyWeapon(key) {
        const w = LM.WEAPONS[key];
        // 3.5 : les bombes s'achètent par paquets et s'ajoutent au stock (maximum w.stack)
        if (w.type === 'bomb') {
            if ((this.weapons[key] || 0) >= w.stack) return;
            if (!this._pay(LM.camp.price(w.price))) return;
            this.addBombs(key, w.durability);
            LM.audio.play('buy');
            LM.ui.toast(LM.t('msg.bought', { item: w.durability + ' × ' + LM.t('item.' + key) }), 'gold');
            this._afterShop();
            return;
        }
        if (this.weapons[key] !== undefined && this.weapons[key] >= w.durability) return;
        if (!this._pay(LM.camp.price(w.price))) return;
        this.weapons[key] = w.durability;
        this.weapon = key;
        LM.tutorial.onEvent('weapon', key);
        LM.audio.play('buy');
        LM.ui.toast(LM.t('msg.bought', { item: LM.t('item.' + key) }), 'gold');
        this._afterShop();
    },
    buyGoods(s) {
        if (s.item !== 'arrow') {
            const free = this.packCapacity() - this.packUsed();
            if (free < s.qty) { LM.audio.play('deny'); LM.ui.toast(LM.t('msg.packFull'), 'warn'); return; }
        }
        if (!this._pay(LM.camp.price(s.price))) return;
        if (s.item === 'arrow') this.ammo += s.qty;
        else this.addItem(s.item, s.qty);
        LM.audio.play('buy');
        LM.ui.toast(LM.t('msg.bought', { item: s.qty + ' × ' + LM.t('item.' + s.item) }), 'gold');
        this._afterShop();
    },

    // =========================================================
    // QUÊTES
    // =========================================================
    currentQuest() { return this.mode === 'survival' ? LM.QUESTS[this.questIndex] || null : null; },

    questEvent(type, key, amount) {
        LM.tutorial.onEvent(type, key, amount);      // 2.6 : objectifs du tutoriel
        LM.missions.onEvent(type, key, amount);      // 2.8 : missions par monde
        const q = this.currentQuest();
        if (!q || q.type !== type) return;
        if (q.targets && !q.targets.includes(key)) return;
        if (q.target && q.target !== key) return;
        this.questProgress += amount;
        if (this.questProgress >= q.count) this._completeQuest();
        else this.refreshQuest();
    },

    _completeQuest() {
        const q = this.currentQuest();
        if (!q) return;
        const r = q.reward || {};
        LM.telemetry.complete('quest', q.id, this.questIndex + 1);
        this.questIndex++;
        this.questProgress = 0;
        LM.audio.play('quest');
        LM.platform.happytime();
        // 2.3 : la récompense passe par une carte (Réclamer, ou pub récompensée ×2)
        const offer = { kind: 'quest', title: LM.t('reward.quest'), coins: r.coins || 0, items: Object.assign({}, r.items || {}), placement: 'quest_reward' };
        LM.ui.toast(LM.t('msg.questDone', { r: '+' + LM.rewards.describe(offer, 1) }), 'gold');
        LM.rewards.offer(offer);
        LM.ui.pulseQuest();
        LM.ui.renderHotbar();
        this._refreshHud();
        this.refreshQuest();
        this.saveGame();
        this._checkQuestAuto();
    },

    // Quête déjà remplie (ex. pioche achetée avant) : validée tout de suite
    _checkQuestAuto() {
        const q = this.currentQuest();
        if (!q) return;
        if (q.type === 'buy') {
            const i = LM.PICKAXES.findIndex(p => p.key === q.target);
            if (i >= 0 && this.pickaxe >= i) setTimeout(() => this._completeQuest(), 600);
        }
    },

    refreshQuest() {
        const card = document.getElementById('quest-card');
        if (this.mode !== 'survival') { card.classList.add('hidden'); return; }
        card.classList.remove('hidden');
        const q = this.currentQuest();
        if (!q) {
            // Toutes les quêtes finies : le prochain défi du jour reste affiché (objectif toujours visible)
            const d = LM.progress._daily(this);
            const c = LM.progress.todays(this).find(x => !d.done[x.id]);
            if (c) { LM.ui.renderDaily(c, d[c.metric] || 0); return; }
        }
        LM.ui.renderQuest(q, this.questProgress, false);
        // Guidage vers la base quand la quête s'y passe
        if (q && (q.type === 'sell' || q.type === 'buy') && !this.nearBase()) {
            const d = Math.round(this.distToBase());
            document.getElementById('quest-text').textContent += ' · ' + LM.t('quest.baseDist', { n: d });
        }
    },

    // =========================================================
    // TEMPS, MÉTÉO, LUMIÈRE
    // =========================================================
    isNight() { return this.dayTime >= LM.CFG.NIGHT_START || this.dayTime < LM.CFG.NIGHT_END; },
    setTime(t) { this.dayTime = ((t % 1) + 1) % 1; this.wasNight = this.isNight(); this._saveSoon(); },

    _updateTime(dt) {
        // La toute première journée d'un nouveau joueur passe moins vite : le temps de comprendre la base avant la nuit
        const firstDay = this.mode === 'survival' && !this.stats.nights && !this.nightCount && !this.isNight();
        if (this.cycleAuto || this.mode === 'survival') this.dayTime = (this.dayTime + dt * (firstDay ? LM.CFG.FIRST_DAY_RATE : 1) / LM.CFG.DAY_LENGTH) % 1;
        const night = this.isNight();
        if (night && !this.wasNight) {
            this.nightCount++;
            if (this.mode === 'survival') {
                LM.ui.toast(LM.t('msg.nightFalls'), 'warn');
                this._maybeSpawnBoss();
            }
        } else if (!night && this.wasNight && this.mode === 'survival' && !this.dead) {
            this.stats.nights++;
            if (this.stats.nights <= 3) LM.platform.track('milestone', { milestone_id: 'night_survived', step_index: this.stats.nights });
            LM.progress.checkAchievements(this);
            this._midgameAd();      // au lever du jour : pub interstitielle, espacée
            LM.ui.toast(LM.t('msg.morning'), 'gold');
            this._announceBoss();
            this.questEvent('survive_night', null, 1);
        }
        this.wasNight = night;
        // Météo automatique
        this.weatherTimer -= dt;
        if (this.weatherTimer <= 0) {
            this.weatherTimer = 90 + Math.random() * 150;
            const r = Math.random();
            // 3.11 : le monde est sec et brûlé — la poussière et les cendres sont aussi fréquentes que la pluie
            // 3.13 : la brume ne tombe qu'au petit matin ; sinon ciel clair, couvert, poussière, pluie…
            const dawn = this.dayTime > 0.2 && this.dayTime < 0.33;
            this.weather = dawn && r < 0.45 ? 'fog'
                : r < 0.34 ? 'clear' : r < 0.52 ? 'cloudy' : r < 0.65 ? 'dust'
                : r < 0.78 ? 'rain' : r < 0.9 ? 'ash' : 'storm';
        }
    },

    // Ciel en dégradé (dôme qui suit le joueur) et nuages qui dérivent lentement
    _buildSky() {
        const geo = new THREE.SphereGeometry(300, 24, 14);
        geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
        this._domeGeo = geo;
        this.skyDome = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
        this.skyDome.renderOrder = -1;
        this.scene.add(this.skyDome);
        // Nuages : toutes les parties dans un seul InstancedMesh (1 appel de dessin au lieu de ~64)
        // 3.13 : un nuage vu par en dessous restait noir (Lambert sans lumière au-dessous).
        // L'émissif garde le volume du dessus tout en éclairant la face cachée.
        this._cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.72, transparent: true, opacity: 0.92, fog: false });
        this._cloudData = [];
        const parts = [];
        for (let i = 0; i < 26; i++) {
            const high = i % 4 === 0;                      // quelques nuages plus hauts et plus fins
            const n = high ? 2 + Math.floor(Math.random() * 2) : 3 + Math.floor(Math.random() * 4);
            const list = [];
            for (let k = 0; k < n; k++) {
                list.push({ sx: 6 + Math.random() * 6, sy: 3 + Math.random() * 1.5, sz: 4 + Math.random() * 4,
                            x: k * 4 - n * 2 + Math.random() * 2, y: Math.random() * 0.8, z: Math.random() * 2 });
            }
            if (high) list.forEach(q => { q.sy *= 0.5; q.sx *= 1.1; q.sz *= 1.1; });
            parts.push(...list);
            this._cloudData.push({ parts: list, high, ox: (Math.random() * 2 - 1) * 130, oz: (Math.random() * 2 - 1) * 130,
                                   y: high ? 74 + Math.random() * 10 : 56 + Math.random() * 12 });
        }
        this.clouds = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this._cloudMat, parts.length);
        this.clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.clouds.frustumCulled = false;
        this._m4 = new THREE.Matrix4();
        this.scene.add(this.clouds);
        this._buildStars();
        this._buildSunMoon();
    },

    // 3.13 — Étoiles : un champ fixe sur la voûte, plus dense le long d'une bande
    // (Voie lactée) ; elles scintillent par petits groupes, sans coût de calcul notable.
    _buildStars() {
        const n = LM.platform.isTouch ? 420 : 900;
        const pos = new Float32Array(n * 3), siz = new Float32Array(n);
        const R = 285;
        for (let i = 0; i < n; i++) {
            // 45 % des étoiles suivent la bande de la Voie lactée
            const band = i % 100 < 45;
            let v, u = Math.random() * Math.PI * 2;
            if (band) {
                const t = Math.random() * Math.PI * 2;
                const w = (Math.random() + Math.random() + Math.random() - 1.5) * 0.17;   // bande floue
                const x = Math.cos(t), z = Math.sin(t) * 0.75, y = Math.sin(t) * 0.55 + w * 2.4;
                const l = Math.hypot(x, y + w, z) || 1;
                pos[i * 3] = x / l * R; pos[i * 3 + 1] = Math.abs((y + w) / l) * R * 0.9 + 12; pos[i * 3 + 2] = z / l * R;
                siz[i] = 0.5 + Math.random() * 1.1;
            } else {
                v = Math.acos(Math.random() * 0.97);            // au-dessus de l'horizon
                pos[i * 3] = Math.sin(v) * Math.cos(u) * R;
                pos[i * 3 + 1] = Math.cos(v) * R * 0.92 + 10;
                pos[i * 3 + 2] = Math.sin(v) * Math.sin(u) * R;
                siz[i] = 0.7 + Math.random() * 1.9;
            }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('aSize', new THREE.BufferAttribute(siz, 1));
        const mat = new THREE.ShaderMaterial({
            uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 } },
            transparent: true, depthWrite: false, fog: false,
            blending: THREE.AdditiveBlending,
            vertexShader: `attribute float aSize; uniform float uTime; varying float vT;
                void main() {
                    vec4 mv = modelViewMatrix * vec4(position, 1.0);
                    // scintillement : chaque étoile a sa propre phase, tirée de sa position
                    float ph = position.x * 0.7 + position.z * 1.3;
                    vT = 0.62 + 0.38 * sin(uTime * 1.7 + ph);
                    gl_PointSize = aSize * (1.0 + vT * 0.55) * 2.2;
                    gl_Position = projectionMatrix * mv;
                }`,
            fragmentShader: `uniform float uOpacity; varying float vT;
                void main() {
                    vec2 d = gl_PointCoord - 0.5;
                    float a = smoothstep(0.5, 0.06, length(d));
                    gl_FragColor = vec4(vec3(1.0, 0.97, 0.92), a * vT * uOpacity);
                }`,
        });
        this.stars = new THREE.Points(g, mat);
        this.stars.renderOrder = -1;
        this.stars.frustumCulled = false;
        this.scene.add(this.stars);
    },

    // Soleil et lune visibles dans le ciel, accrochés à la course du jour
    _buildSunMoon() {
        const disc = (r, seg) => new THREE.CircleGeometry(r, seg);
        this.sunDisc = new THREE.Mesh(disc(11, 20), new THREE.MeshBasicMaterial({ color: 0xfff1c0, fog: false, transparent: true, depthWrite: false }));
        this.sunGlow = new THREE.Mesh(disc(26, 20), new THREE.MeshBasicMaterial({ color: 0xffc766, fog: false, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
        // Lune : disque clair plus quelques cratères posés dessus
        const moon = new THREE.Group();
        moon.add(new THREE.Mesh(disc(8.5, 20), new THREE.MeshBasicMaterial({ color: 0xe8e4d8, fog: false, transparent: true, depthWrite: false })));
        const crater = new THREE.MeshBasicMaterial({ color: 0xc3bfb2, fog: false, transparent: true, depthWrite: false });
        [[-2.4, 1.8, 2.1], [2.2, 2.6, 1.3], [1.1, -2.4, 1.7], [-3.1, -2.2, 1.0], [3.4, -0.6, 0.9]].forEach(([x, y, r]) => {
            const c = new THREE.Mesh(disc(r, 10), crater);
            c.position.set(x, y, 0.1);
            moon.add(c);
        });
        this.moonDisc = moon;
        this.moonGlow = new THREE.Mesh(disc(19, 18), new THREE.MeshBasicMaterial({ color: 0x9fb4d8, fog: false, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }));
        for (const o of [this.sunGlow, this.sunDisc, this.moonGlow, this.moonDisc]) { o.renderOrder = -1; o.frustumCulled = false; this.scene.add(o); }
    },

    // Oiseaux qui tournent autour du joueur ; yeux rouges la nuit
    _buildBirds() {
        // 4 InstancedMesh pour les 12 oiseaux (corps+tête, ailes gauche et droite, yeux) : 4 appels de dessin au lieu de 72.
        // Plumage clair et bec orange : de vrais oiseaux, plus des blocs noirs qui flottent.
        const N = 12;
        this._birdEyeMat = new THREE.MeshBasicMaterial({ color: 0x111111, fog: false });
        // 3.13 : vus d'en dessous, les oiseaux restaient noirs (face non éclairée). L'émissif
        // leur garde un ventre clair, comme pour les nuages.
        const bodyMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, emissive: 0x9aa3b2, emissiveIntensity: 0.65 });
        const wingMat = new THREE.MeshLambertMaterial({ color: 0xc9ced8, side: THREE.DoubleSide, emissive: 0x8f98a8, emissiveIntensity: 0.6 });
        // corps + tête + bec fusionnés en une géométrie à couleurs par sommet
        const parts = [
            [new THREE.BoxGeometry(0.5, 0.35, 0.9), 0, 0, 0, 0xe9ecf2],
            [new THREE.BoxGeometry(0.32, 0.3, 0.3), 0, 0.1, 0.55, 0xf4f5f8],
            [new THREE.BoxGeometry(0.12, 0.08, 0.22), 0, 0.06, 0.78, 0xf0a030],
        ];
        const pos = [], nor = [], col = [];
        const c = new THREE.Color();
        for (const [g, x, y, z, hex] of parts) {
            const ng = g.toNonIndexed(); ng.translate(x, y, z); c.setHex(hex);
            pos.push(...ng.attributes.position.array); nor.push(...ng.attributes.normal.array);
            for (let k = 0; k < ng.attributes.position.count; k++) col.push(c.r, c.g, c.b);
        }
        const bodyG = new THREE.BufferGeometry();
        bodyG.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        bodyG.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        bodyG.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        const wingG = new THREE.BoxGeometry(1.1, 0.05, 0.45);
        const eyeG = new THREE.BoxGeometry(0.1, 0.1, 0.06);
        const mk = (g, m, n) => { const im = new THREE.InstancedMesh(g, m, n); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; return im; };
        this._birdBody = mk(bodyG, bodyMat, N);
        this._birdWingL = mk(wingG, wingMat, N);
        this._birdWingR = mk(wingG, wingMat, N);
        this._birdEyes = mk(eyeG, this._birdEyeMat, N * 2);
        this.birds = new THREE.Group();
        this.birds.add(this._birdBody, this._birdWingL, this._birdWingR, this._birdEyes);
        this._birds = [];
        for (let i = 0; i < N; i++) {
            this._birds.push({ s: 1.3 + Math.random() * 0.3, a: Math.random() * Math.PI * 2, r: 22 + Math.random() * 40, y: 6 + Math.random() * 12, sp: 0.2 + Math.random() * 0.25, dir: Math.random() < 0.5 ? 1 : -1, ph: Math.random() * 10 });
        }
        this._bm = { base: new THREE.Matrix4(), part: new THREE.Matrix4(), rot: new THREE.Matrix4(), out: new THREE.Matrix4(), q: new THREE.Quaternion(), v: new THREE.Vector3(), sc: new THREE.Vector3(), e: new THREE.Euler() };
        this.scene.add(this.birds);
    },

    _updateBirds(dt, P, day) {
        this._birdT = (this._birdT || 0) + dt;
        const t = this._birdT;
        // Yeux : noirs le jour, rouges et qui pulsent la nuit
        const night = Math.max(0, Math.min(1, 1 - day * 2));
        const pulse = 0.85 + 0.15 * Math.sin(t * 3);
        this._birdEyeMat.color.setRGB(0.07 + night * pulse * 0.93, 0.07 * (1 - night), 0.07 * (1 - night));
        this.birds.visible = this.weather !== 'storm';
        if (!this.birds.visible) return;
        const M = this._bm;
        this._birds.forEach((b, i) => {
            b.a += b.sp * b.dir * dt;
            M.v.set(P.x + Math.cos(b.a) * b.r, P.y + b.y + Math.sin(t * 0.8 + b.ph) * 1.2, P.z + Math.sin(b.a) * b.r);
            // Orientation : le bec suit la tangente du cercle
            M.q.setFromEuler(M.e.set(0, b.dir > 0 ? -b.a : Math.PI - b.a, 0));
            M.base.compose(M.v, M.q, M.sc.set(b.s, b.s, b.s));
            this._birdBody.setMatrixAt(i, M.base);
            const flap = Math.sin(t * 10 + b.ph) * 0.7;
            // aile = oiseau × pivot à l'épaule × battement × décalage de l'aile
            for (const [im, sx, sign] of [[this._birdWingL, -0.25, 1], [this._birdWingR, 0.25, -1]]) {
                M.out.copy(M.base).multiply(M.part.makeTranslation(sx, 0.1, 0)).multiply(M.rot.makeRotationZ(flap * sign)).multiply(M.part.makeTranslation(sx * 2.2, 0, 0));
                im.setMatrixAt(i, M.out);
            }
            for (let k = 0; k < 2; k++) {
                M.out.copy(M.base).multiply(M.part.makeTranslation(k ? 0.12 : -0.12, 0.14, 0.7));
                this._birdEyes.setMatrixAt(i * 2 + k, M.out);
            }
        });
        for (const im of [this._birdBody, this._birdWingL, this._birdWingR, this._birdEyes]) im.instanceMatrix.needsUpdate = true;
    },

    _updateSkyDome(horizon, P, dt) {
        this.skyDome.position.copy(P);
        const top = this._zenith || (this._zenith = new THREE.Color());
        top.copy(horizon).multiplyScalar(0.58);
        const pos = this._domeGeo.attributes.position, col = this._domeGeo.attributes.color;
        const c = this._tmpC || (this._tmpC = new THREE.Color());
        for (let i = 0; i < pos.count; i++) {
            const t = Math.max(0, Math.min(1, pos.getY(i) / 300));
            c.copy(horizon).lerp(top, Math.pow(t, 0.55));
            col.setXYZ(i, c.r, c.g, c.b);
        }
        col.needsUpdate = true;
        // Nuages teintés par le ciel (plus sombres la nuit, plus gris sous la pluie)
        const heavy = this.weather === 'cloudy' || this.weather === 'rain' || this.weather === 'storm' || this.weather === 'fog';
        this._cloudMat.color.copy(horizon).lerp(this._white || (this._white = new THREE.Color(0xffffff)), heavy ? 0.5 : 0.75);
        this._cloudMat.opacity += ((heavy ? 0.97 : 0.86) - this._cloudMat.opacity) * Math.min(1, dt);
        this._cloudMat.emissive.copy(this._cloudMat.color);
        this._cloudMat.emissiveIntensity = 0.62 + (this._dayF || 0) * 0.18;
        const wind = (this.weather === 'storm' ? 4 : 2) * dt;
        let n = 0;
        const m = this._m4;
        for (const d of this._cloudData) {
            d.ox += d.high ? wind * 1.5 : wind;
            if (d.ox > 130) d.ox -= 260;
            const cx = P.x + d.ox, cz = P.z + d.oz;
            for (const p of d.parts) {
                m.makeScale(p.sx, p.sy, p.sz).setPosition(cx + p.x, d.y + p.y, cz + p.z);
                this.clouds.setMatrixAt(n++, m);
            }
        }
        this.clouds.instanceMatrix.needsUpdate = true;
        this._updateSunMoon(P, dt);
    },

    // Place le soleil et la lune sur leur arc, règle leur éclat et celui des étoiles
    _updateSunMoon(P, dt) {
        const angle = (this.dayTime - 0.25) * Math.PI * 2;
        const sunH = Math.sin(angle), day = this._dayF || 0;
        const R = 250, cam = this.camera;
        const place = (o, a) => {
            o.position.set(P.x + Math.cos(a) * R, P.y + Math.sin(a) * R * 0.78, P.z + 60);
            o.lookAt(cam.position);
        };
        place(this.sunDisc, angle); place(this.sunGlow, angle);
        place(this.moonDisc, angle + Math.PI); place(this.moonGlow, angle + Math.PI);
        // Couvert nuageux : le disque s'estompe derrière les nuages
        const veil = this.weather === 'storm' ? 0.08 : this.weather === 'rain' ? 0.3
            : this.weather === 'cloudy' ? 0.42 : this.weather === 'fog' ? 0.5
            : this.weather === 'ash' || this.weather === 'dust' ? 0.45 : 1;
        const vis = Math.max(0, Math.min(1, sunH * 3 + 0.35));
        this.sunDisc.material.opacity = vis * veil;
        this.sunGlow.material.opacity = vis * veil * 0.38;
        // Au ras de l'horizon, le soleil rougit
        this.sunDisc.material.color.setHSL(0.11 - (1 - Math.min(1, Math.max(0, sunH * 4))) * 0.08, 0.6, 0.78);
        this.sunGlow.material.color.copy(this.sunDisc.material.color);
        this.sunDisc.visible = this.sunGlow.visible = vis > 0.01;
        const mv = Math.max(0, Math.min(1, -sunH * 3 + 0.35));
        this.moonDisc.visible = this.moonGlow.visible = mv > 0.01;
        this.moonDisc.children.forEach(c => { c.material.opacity = mv * Math.max(0.25, veil); });
        this.moonGlow.material.opacity = mv * 0.2 * veil;
        if (this.stars) {
            const u = this.stars.material.uniforms;
            u.uTime.value += dt;
            u.uOpacity.value += (Math.max(0, 1 - day * 2.1) * (0.35 + veil * 0.65) - u.uOpacity.value) * Math.min(1, dt * 2);
            this.stars.position.copy(P);
            this.stars.visible = u.uOpacity.value > 0.01;
        }
    },

    _updateSky(dt) {
        const P = LM.player.pos;
        const angle = (this.dayTime - 0.25) * Math.PI * 2;
        const sunH = Math.sin(angle);
        const day = Math.max(0, Math.min(1, sunH * 1.6 + 0.15));
        this._dayF = day;
        const lune = this._wonderNight ? 1 : 0;
        this._luneF = (this._luneF || 0) + (lune - (this._luneF || 0)) * Math.min(1, dt * 0.4);
        const wf = this.weather === 'storm' ? 0.55 : this.weather === 'rain' ? 0.75
            : this.weather === 'dust' ? 0.7 : this.weather === 'ash' ? 0.8
            : this.weather === 'cloudy' ? 0.82 : this.weather === 'fog' ? 0.78 : 1;
        this.sun.position.set(P.x + Math.cos(angle) * 80, P.y + sunH * 80, P.z + 30);
        this.sun.target.position.set(P.x, P.y, P.z);
        this.sun.intensity = (0.05 + day * 0.5) * wf;
        this.sun.color.setHSL(0.1, 0.45 * (1 - day), 0.55 + day * 0.45);
        // Nuit assez claire pour rester jouable sur mobile, jour sans surexposition
        this.ambient.intensity = (0.27 + day * 0.1) * (0.85 + wf * 0.15);
        this.hemi.intensity = (0.08 + day * 0.22) * wf;
        const sky = this._skyColor || (this._skyColor = new THREE.Color());
        if (sunH > 0.05) sky.setHSL(0.58, 0.62 * wf, (0.36 + day * 0.32) * (0.7 + wf * 0.3));
        else if (sunH > -0.18) sky.setHSL(0.05, 0.5, 0.3);
        else sky.setHSL(0.03, 0.5, 0.075);      // 3.5 : nuits de braise plutôt que bleu nuit
        // 3.5 — Ciel de guerre : pendant un assaut, un raid ou une bataille, le ciel et la brume
        // virent au rouge sombre et la lumière baisse. Le changement se fait en douceur (2 s).
        const war = this.mode === 'survival' && !this.dead
            && ((LM.danger.event && (LM.danger.event.key === 'raid' || LM.danger.event.key === 'camp_raid'))
                || (LM.battle && LM.battle.fighting()));
        this._warF = Math.max(0, Math.min(1, (this._warF || 0) + (war ? dt : -dt) / 2));
        LM.audio.warDrums(war && !this.paused);      // tambours de guerre tant que l'affrontement dure
        if (this._warF > 0.001) {
            const blood = this._warC || (this._warC = new THREE.Color());
            blood.setHSL(0.015, 0.68, 0.1 + day * 0.14);
            sky.lerp(blood, this._warF * (0.85 - day * 0.18));     // moins écrasant en plein jour
            this.sun.color.lerp(blood.clone().setHSL(0.04, 0.6, 0.55), this._warF * 0.7);
            this.ambient.intensity *= 1 - this._warF * 0.2;
            this.hemi.intensity *= 1 - this._warF * 0.3;
        }
        // 3.18 — Nuit particulièrement lumineuse : la lune porte loin, on y voit presque comme
        // au crépuscule. Aucun effet sur les monstres ni sur le jeu, seulement sur la lumière.
        if (this._luneF > 0.01) {
            const k = this._luneF * (1 - day);
            this.ambient.intensity += k * 0.3;
            this.hemi.intensity += k * 0.26;
            if (this.moonGlow) this.moonGlow.material.opacity *= 1 + k * 1.6;
        }
        // Éclair pendant l'orage
        if (this.weather === 'storm' && !this.paused) {
            this._flashT = (this._flashT || 8) - dt;
            if (this._flashT <= 0) { this._flashT = 6 + Math.random() * 10; this._flash = 0.25; setTimeout(() => LM.audio.play('thunder'), 400 + Math.random() * 900); }
        }
        if (this._flash > 0) { this._flash -= dt; sky.lerp(this._white || (this._white = new THREE.Color(0xdde6ff)), 0.6); this.ambient.intensity += 0.6; }
        // 3.11 — Teinte de zone : chaque région colore l'air près du joueur, donc chaque capture
        // d'écran du jeu a la même signature chaude. Le ciel, lui, garde sa couleur.
        this.scene.background.copy(sky);
        const zone = LM.world.getZone(P.x, P.z);
        const haze = this._haze || (this._haze = new THREE.Color());
        const fog = this.scene.fog.color.copy(sky);
        // 3.13 — Brume : l'air blanchit et se referme, mais jamais au point de cacher un ennemi proche
        const rd = this.settings.renderDistance;
        const mist = this.weather === 'fog' ? 1 : this.weather === 'cloudy' ? 0.3 : 0;
        this._mistF = (this._mistF || 0) + (mist - (this._mistF || 0)) * Math.min(1, dt * 0.5);
        if (this._mistF > 0.01) {
            fog.lerp(this._mistC || (this._mistC = new THREE.Color(0xcdbfa8)), this._mistF * 0.5);
            this.scene.fog.near = rd * (0.45 - this._mistF * 0.24);
            this.scene.fog.far = rd * (1 - this._mistF * 0.38);
        } else { this.scene.fog.near = rd * 0.45; this.scene.fog.far = rd; }
        if (zone === 'volcano') { haze.setHex(0x6b2a10); fog.lerp(haze, 0.55); }
        else if (zone === 'crystal') { haze.setHex(0xb07020); fog.lerp(haze, 0.42); }   // air chargé de Lorenite
        else if (P.y < LM.world.surfaceHeight(P.x, P.z) - 6) { haze.setHex(0x2a1b10); fog.lerp(haze, 0.45); }   // sous terre
        else { haze.setHex(0x8a5a30); fog.lerp(haze, 0.14 + this._warF * 0.2); }
        this._updateSkyDome(sky, P, dt);
        this._updateBirds(dt, P, day);
        // Pluie autour du joueur
        const wet = this.weather === 'rain' || this.weather === 'storm';
        const dry = this.weather === 'dust' || this.weather === 'ash';
        this.rain.visible = wet || dry;
        if (this.rain.visible) {
            this.rain.position.set(P.x, P.y - 8, P.z);
            const pos = this.rain.geometry.attributes.position;
            // La pluie tombe droit et vite ; la poussière et les cendres descendent lentement en dérivant.
            const sp = (this.weather === 'storm' ? 26 : wet ? 16 : this.weather === 'ash' ? 2.2 : 3.4) * dt;
            const drift = dry ? (this.weather === 'dust' ? 5.5 : 1.4) * dt : 0;
            for (let i = 0; i < pos.count; i++) {
                let y = pos.getY(i) - sp;
                if (y < 0) y += 30;
                pos.setY(i, y);
                if (drift) {
                    let x = pos.getX(i) + drift;
                    if (x > 15) x -= 30;
                    pos.setX(i, x);
                }
            }
            pos.needsUpdate = true;
            const m = this.rain.material;
            m.color.setHex(this.weather === 'dust' ? 0xd8a46a : this.weather === 'ash' ? 0xb9b2a8 : 0xaac4e8);
            m.opacity = dry ? 0.5 : 0.65;
            m.size = dry ? 0.1 : (m.userData.base || (m.userData.base = m.size));
        }
    },

    _updateTorchLights() {
        const P = LM.player.pos;
        const torches = LM.world.allTorches();
        torches.sort((a, b) => ((a[0] - P.x) ** 2 + (a[2] - P.z) ** 2 + (a[1] - P.y) ** 2) - ((b[0] - P.x) ** 2 + (b[2] - P.z) ** 2 + (b[1] - P.y) ** 2));
        this.torchLights.forEach((l, i) => {
            const t = torches[i];
            if (t && (t[0] - P.x) ** 2 + (t[2] - P.z) ** 2 < 40 * 40) {
                l.position.set(t[0] + 0.5, t[1] + 0.7, t[2] + 0.5);
                l.userData.base = 1.3;
                l.userData.ph = (t[0] * 1.7 + t[2] * 0.9) % 6.283;     // phase propre à chaque torche
            } else { l.intensity = 0; l.userData.base = 0; }
        });
    },

    // 3.17 — Les flammes ne sont plus fixes : chaque lanterne vacille à son rythme, un peu plus
    // la nuit. Rien n'est recalculé ici, on ne fait que moduler des lumières déjà placées.
    _flickerTorches(dt) {
        const t = this.time || 0, nuit = 1 - (this._dayF === undefined ? 1 : this._dayF);
        for (const l of this.torchLights) {
            const b = l.userData.base || 0;
            if (!b) continue;
            const ph = l.userData.ph || 0;
            const f = Math.sin(t * 7.3 + ph) * 0.5 + Math.sin(t * 13.1 + ph * 2.3) * 0.3 + Math.sin(t * 3.1 + ph * 0.7) * 0.2;
            l.intensity = b * (1 + f * (0.1 + nuit * 0.14));
        }
    },

    // =========================================================
    // HUD, MESSAGES, PARTICULES
    // =========================================================
    // Bonus de temps de jeu : compte à rebours visible, puis bouton à récupérer
    // Bonus à chaque connexion : le compteur repart de zéro à chaque chargement du jeu (non sauvegardé)

    // performance_sample (contrat Playgama) : une mesure agrégée toutes les ~30 s de jeu actif et visible
    _perfSample(rawDt) {
        if (!LM.platform.ready) return;
        const P = this._perf || (this._perf = { t: [], active: 0, start: performance.now() });
        if (this.paused || document.hidden) { P.start = performance.now() - P.active; return; }
        P.t.push(rawDt * 1000); P.active += rawDt * 1000;
        if (P.active < 30000) return;
        const t = P.t.slice().sort((a, b) => a - b), n = t.length;
        const q = (p) => t[Math.min(n - 1, Math.floor(n * p))];
        const fps = t.map(x => 1000 / Math.max(1, x)).sort((a, b) => a - b);
        const over = (ms) => t.filter(x => x > ms).length;
        LM.platform.track('performance_sample', {
            target_fps: 60, window_ms: Math.round(performance.now() - P.start), active_ms: Math.round(P.active), frame_count: n,
            fps_avg: Math.round(n / (P.active / 1000) * 10) / 10, fps_p10: Math.round(fps[Math.floor(n * 0.1)] * 10) / 10,
            frame_time_p50_ms: Math.round(q(0.5) * 10) / 10, frame_time_p95_ms: Math.round(q(0.95) * 10) / 10, frame_time_p99_ms: Math.round(q(0.99) * 10) / 10,
            frame_time_max_ms: Math.round(t[n - 1]), frames_over_50ms: over(50), frames_over_100ms: over(100), frames_over_250ms: over(250),
            frames_over_500ms: over(500), frames_over_1000ms: over(1000), game_version: LM.VERSION, device: this.touchMode ? 'touch' : 'desktop',
        });
        this._perf = { t: [], active: 0, start: performance.now() };
    },

    _bonusStepDef() { return LM.CFG.PLAY_BONUS_STEPS[this._bonusStep || 0] || null; },
    _playBonusLeft() { const st = this._bonusStepDef(); return st ? Math.max(0, st.sec - (this._sessionPlay || 0)) : Infinity; },

    // 2.3 : l'ancien bonus de temps de jeu devient la RÉCOMPENSE DE SURVIE (toutes les 2 min de vie, voir danger.js).
    // Le bandeau affiche le temps restant ; un clic réclame la récompense en attente.
    _checkPlayBonus(dt) {
        this._sessionPlay = (this._sessionPlay || 0) + dt;
        this._bonusT = (this._bonusT || 0) - dt;
        if (this._bonusT > 0) return;
        this._bonusT = 0.5;
        this._renderPlayBonus();
    },
    claimPlayBonus() { if (LM.rewards.current) LM.rewards.claim(false); },
    // 2.3 — Créatif : toutes les 2 minutes, un nouveau bloc à débloquer (Réclamer = 1, pub récompensée = 2)
    _creativeLeft() { return LM.rewards.current ? 0 : Math.max(0, LM.CREATIVE_UNLOCK_EVERY - this._creaT); },   // 3.0 : la caisse revient toujours
    _creativeReward(dt) {
        LM.rewards.tick(dt);
        const next = LM.CREATIVE_UNLOCKS.filter(k => !this.creativeUnlocks.includes(k));
        if (LM.rewards.current) return;
        this._creaT += dt;
        if (this._creaT < LM.CREATIVE_UNLOCK_EVERY) return;
        this._creaT = 0;
        // 3.0 : caisse de construction = 1 nouveau bloc (+16) et 16 de 3 blocs ; la pub double tout
        const pool = this.flatBlocks();
        const items = {};
        for (let i = 0; i < 3; i++) items[pool[Math.floor(Math.random() * pool.length)]] = LM.FLAT_CRATE;
        LM.rewards.offer({ kind: 'creative', title: LM.t('reward.creative'), unlock: next.slice(0, 2), items, placement: 'creative_unlock' });
    },
    unlockCreative(list) {
        for (const k of list) { if (!this.creativeUnlocks.includes(k)) this.creativeUnlocks.push(k); this.addItem(k, LM.FLAT_CRATE); }
        if (list.length) this.selected = list[list.length - 1];      // le nouveau bloc est tout de suite en main
        LM.ui.renderHotbar();
        if (LM.ui.isOpen('panel-bag')) LM.ui.renderBag();
        this.saveGame();
    },
    _renderPlayBonus() {
        const el = document.getElementById('play-bonus');
        if (!el) return;
        if (this.mode === 'creative') {
            const left = this._creativeLeft();
            el.hidden = left === null;
            if (left === null) return;
            const ready = !!LM.rewards.current;
            el.classList.toggle('ready', ready);
            const t = Math.ceil(left), keys = this.touchMode ? '' : ' ' + LM.t('bonus.keys', { v: LM.ui.keyLabel('KeyV'), x: LM.ui.keyLabel('KeyX') });
            document.getElementById('play-bonus-text').textContent = ready ? (this.touchMode ? LM.t('bonus.creativeReady') : LM.t('bonus.creativeReadyPc') + keys)
                : LM.t('bonus.creative', { t: Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'), n: this.creativeUnlocks.length, total: LM.CREATIVE_UNLOCKS.length });
            return;
        }
        if (this.mode !== 'survival') { el.hidden = true; return; }
        el.hidden = false;
        const ready = !!(LM.rewards.current && LM.rewards.current.kind === 'survival');
        el.classList.toggle('ready', ready);
        const t = Math.ceil(LM.danger.survivalLeft());
        const life = Math.floor(LM.danger.lifeTime());
        const mmss = (s) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
        const keys = this.touchMode ? '' : ' ' + LM.t('bonus.keys', { v: LM.ui.keyLabel('KeyV'), x: LM.ui.keyLabel('KeyX') });
        const ms = LM.onboard.nextMilestone();
        const next = ms ? ' · ' + LM.t('bonus.milestone', { m: ms.min, t: mmss(Math.ceil(ms.left)) }) : '';
        document.getElementById('play-bonus-text').textContent = ready ? (this.touchMode ? LM.t('bonus.ready') : LM.t('bonus.readyPc') + keys) : LM.t('bonus.survival', { t: mmss(t), life: mmss(life) }) + next;
    },

    _refreshHud() {
        LM.ui.renderEat();
        this._renderPlayBonus();
        this._updateBossBar();
        LM.ui.updateHealth(this.health, this.maxHealth());
        LM.ui.updateHunger(this.mode === 'survival' ? this.hunger : null);
        LM.ui.updatePack(this.packUsed(), this.packCapacity(), this.mode === 'creative');
        LM.ui.updateWeapon(this.weapon, this.ammo, this.mode === 'creative');
        const wd = this.weaponDef();
        document.querySelector('#tb-action img').src = LM.tex.icon(
            wd.type === 'ranged' ? (this.weapon || 'bow') : wd.type === 'bomb' ? this.weapon : this.currentPickaxe().key);
        if (this._hotbarDirty) { this._hotbarDirty = false; LM.ui.renderHotbar(); }
    },

    // Message limité dans le temps (évite les répétitions)
    _msg(id, text, kind, every) {
        const now = this.time;
        if (this._msgCooldown[id] && now - this._msgCooldown[id] < every) return;
        this._msgCooldown[id] = now;
        LM.ui.toast(text, kind);
        if (kind === 'warn') LM.audio.play('deny');
    },

    _floatText(text, cls) {
        const el = document.createElement('div');
        el.className = 'float-msg ' + (cls || '');
        el.textContent = text;
        el.style.left = (50 + (Math.random() - 0.5) * 12) + '%';
        el.style.top = (44 + (Math.random() - 0.5) * 6) + '%';
        document.getElementById('hud').appendChild(el);
        setTimeout(() => el.remove(), 1100);
    },

    _blockColor(id) {
        this._colors = this._colors || {};
        if (this._colors[id]) return this._colors[id];
        const def = LM.BLOCKS[id];
        const t = LM.tex.tiles[def.tex.all || def.tex.side];
        const d = LM.tex.canvas.getContext('2d').getImageData(t.col * 16, t.row * 16, 16, 16).data;
        let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
        const c = n ? `rgb(${r / n | 0},${g / n | 0},${b / n | 0})` : '#888';
        this._colors[id] = c;
        return c;
    },

    _particles(id) {
        const color = this._blockColor(id);
        const hud = document.getElementById('hud');
        for (let i = 0; i < 7; i++) {
            const p = document.createElement('div');
            p.className = 'particle';
            p.style.background = color;
            const a = Math.random() * Math.PI * 2, d = 20 + Math.random() * 45;
            p.style.setProperty('--dx', Math.cos(a) * d + 'px');
            p.style.setProperty('--dy', Math.sin(a) * d + 'px');
            hud.appendChild(p);
            setTimeout(() => p.remove(), 800);
        }
    },

    // =========================================================
    // BOUCLE PRINCIPALE
    // =========================================================
    // 3.21 — La boucle est séparée en deux : une image affichée, et un pas de simulation.
    // Le mode Observateur peut ainsi rejouer plusieurs pas par image (×2, ×4, ×8) sans
    // allonger le pas de temps : la physique reste exactement celle d'une partie normale.
    _loop() {
        requestAnimationFrame(() => this._loop());
        this._tick(false);
        const sp = (LM.bot && LM.bot.on && !this.paused) ? Math.max(1, LM.bot.speed | 0) : 1;
        for (let i = 1; i < sp; i++) this._tick(true);
    },

    _tick(extra) {
        const rawDt = extra ? (this._lastRaw || 0.016) : (this._lastRaw = this.clock.getDelta());
        const dt = Math.min(rawDt, 0.1);
        this.time += dt;
        const P = LM.player;
        const paused = this.paused;
        // 3.21.2 : à la mort, le jeu se met en pause et la boucle du bot ne tourne plus.
        // La réapparition doit donc être traitée en dehors de cette garde.
        if (LM.bot && LM.bot.on) LM.bot.deadCheck(dt);
        this._perfSample(rawDt);
        if (paused) LM.platform.gameplayStop(); else LM.platform.gameplayStart();
        if (paused && !this._wasPaused && this.started) { this.saveAll(); LM.platform.storage.touch('pause'); }   // 3.3.1 : on enregistre à chaque pause
        // 3.21.4 — Enregistrement périodique : toutes les quinze secondes de jeu réel, la
        // progression part à la plateforme. Avant, une partie sans pause ni changement de
        // réglage pouvait rester longtemps sans aucune écriture, et l'outil de certification
        // concluait que le jeu ne sauvegardait pas.
        if (!paused && this.started) {
            this._autoSaveT = (this._autoSaveT || 0) + dt;
            if (this._autoSaveT >= 15) {
                this._autoSaveT = 0;
                this.saveAll();
                LM.platform.storage.flush(true);
            }
        }
        this._wasPaused = paused;
        document.getElementById('click-to-play').classList.toggle('show', this.started && this.needClick && !LM.ui.openPanel && !this.dead);

        LM.world.update(P.pos.x, P.pos.z, paused ? 10 : (this.touchMode ? 4 : 6));

        if (!paused) {
            // Aide affichée au premier moment de jeu réel (pas sous l'écran « Clique pour jouer »)
            if (!this.settings.hintSeen && !this._hintShown) { this._hintShown = true; LM.ui.showHint(); }
            if (LM.bot && LM.bot.on) LM.bot.update(dt);        // 3.21 : le bot remplit les entrées
            const [ldx, ldy] = LM.input.consumeLook();
            const k = this.settings.sensitivity * 0.00028;
            P.look(ldx * k, ldy * k);
            const mv = LM.input.move;
            const ev = P.update(dt, { mx: mv.mx, mz: mv.mz, jump: LM.input.jump, down: LM.input.down });
            if (ev.step) LM.audio.play('step');
            if (ev.landedSpeed > LM.CFG.FALL_SAFE_SPEED && this.mode === 'survival') {
                // 3.19 : le talent Explorateur amortit la chute
                this.hurt(Math.max(1, Math.round((ev.landedSpeed - LM.CFG.FALL_SAFE_SPEED) * 0.55 * LM.talents.fallMul())), 'fall');
            }
            if (mv.mx || mv.mz) LM.ui.hideHint();
            this._updateTarget();
            this._updateActions(dt);
            this._bossTick(dt);
            this.damageCd -= dt;
            // Régénération lente après quelques secondes sans dégâts
            this.sinceDamage += dt;
            if (this.sinceDamage > LM.CFG.REGEN_DELAY && this.health < this.maxHealth() && !this.dead && !(this.mode === 'survival' && this.hunger < 6)) {
                this.regenTimer += dt;
                if (this.regenTimer >= LM.CFG.REGEN_INTERVAL * LM.camp.regenMul()) { this.regenTimer = 0; this.health = Math.min(this.maxHealth(), this.health + 1); this._refreshHud(); }
            } else this.regenTimer = 0;
            const ent = LM.entities;
            this._companionTick(dt);
            ent.update(dt, {
                player: P,
                isNight: this.isNight(),
                nightCount: this.nightCount,
                monstersEnabled: true,
                damageEnabled: this._damageEnabled(),
                safe: (x, z) => this.mode === 'survival' && Math.hypot(x, z) < LM.CFG.BASE_SAFE_RADIUS,
                onPlayerHit: (dmg, m) => { this.hurt(Math.max(1, Math.round(dmg * this._damageGuard())), m ? m.type : 'mob'); if (m && this.mode === 'survival') LM.danger.poisonFrom(m); },
                tier: LM.danger.tier(),
                hidden: LM.battle.hidden,        // 3.5 : les tueurs perdent la trace du joueur caché
                danger: this.mode === 'survival' && !this.dead,
                underground: this.mode === 'survival' && LM.danger.underground(),
                onArrowHit: (m, dmg) => { this._floatText('-' + dmg, 'hit'); LM.audio.play('hit'); if (ent.hitMonster(m, dmg, P.pos)) this._onKill(m); },
                onArrowMiss: () => { if (this.mode === 'survival' && Math.random() < 0.5) { this.ammo++; this._refreshHud(); } },
            });
            this._updateTime(dt);
            this.stats.playTime += dt;
            LM.bombs.update(dt);              // 3.5 : bombes en vol et explosions
            LM.battle.update(dt);             // 3.5 : champ de bataille et cachettes
            if (this.mode === 'survival' && !this.dead) { if (this.stats.life) this.stats.life.t += dt; LM.danger.update(dt); LM.onboard.update(dt); LM.dog.update(dt); LM.tutorial.update(dt); LM.missions.update(dt); this._hungerTick(dt); }
            LM.adOffers.update(dt);
            if (this.mode === 'creative') this._creativeReward(dt);
            this._checkPlayBonus(dt);
            // Indication près du comptoir
            const near = this.nearBase();
            document.body.classList.toggle('near-base', near);
            // Invitation à commercer seulement quand c'est utile (minerais à vendre ou quête au comptoir)
            const q = this.currentQuest();
            const useful = near && (this.sellValue() > 0 || (q && (q.type === 'sell' || q.type === 'buy')));
            LM.ui.prompt(!useful ? '' : this.touchMode ? LM.t('prompt.tradeTouch') : LM.t('prompt.trade', { key: LM.ui.keyLabel('KeyB') }));
            this._questT -= dt;
            if (this._questT <= 0) { this._questT = 0.5; this.refreshQuest(); }
            this._guideT = (this._guideT || 0) - dt;
            if (this._guideT <= 0) { this._guideT = 1; this._updateGuide(); }
            this._orientGuide();
            if (this.mode === 'survival') LM.camp.update(dt);        // tour de guet, bâtiments
            // Sauvegarde automatique
            this._saveTimer -= dt;
            if (this._saveTimer <= 0) { this._saveTimer = 15; this.saveGame(); }
            this._worldSaveTimer -= dt;
            if (this._worldDirty && this._worldSaveTimer <= 0) { this._worldSaveTimer = 4; this.saveWorld(); }
        } else {
            LM.input.consumeLook();
            this.highlight.visible = this.highlight.visible && !this.dead;
            LM.ui.prompt('');
            this._resetMining();
        }

        this._updateSky(paused ? 0 : dt);
        LM.decor.update(dt, P.pos, { night: this.isNight(), day: this._dayF === undefined ? 1 : this._dayF, fog: this.scene.fog.color, sky: this.scene.background, paused });
        LM.npc.update(paused ? 0 : dt, P.pos, { night: this.isNight(), paused });
        LM.fauna.update(paused ? 0 : dt, P.pos, { night: this.isNight(), paused });
        LM.wonders.update(paused ? 0 : dt, P.pos, { night: this.isNight(), paused });
        if (!paused) { LM.sidequests.update(dt); LM.ranks.update(dt); }
        this._lightsT -= dt;
        if (this._lightsT <= 0) { this._lightsT = 0.5; this._updateTorchLights(); }
        if (!paused) this._flickerTorches(dt);
        this._hudT = (this._hudT || 0) - dt;
        if (this._hudT <= 0) { this._hudT = 0.25; LM.ui.updateTime(this.dayTime, this.isNight()); if (this._hotbarDirty) this._refreshHud(); }
        this._minimapT -= dt;
        if (this._minimapT <= 0) { this._minimapT = 0.2; LM.ui.drawMinimap(P.pos.x, P.pos.y, P.pos.z, P.yaw, LM.entities.monsters, this.mode === 'survival' ? LM.world.base : null); }

        this.camera.position.set(P.pos.x, P.eyeY + P.stepSmooth, P.pos.z);
        this.camera.rotation.y = P.yaw;
        this.camera.rotation.x = P.pitch;
        this.camera.rotation.z = 0;
        // 2.3 : tremblement de terre / éboulement, et chute de la caméra à la mort
        const sh = LM.danger.shakeOffset && LM.danger.shakeOffset();
        if (sh && !this.paused) { this.camera.position.x += sh[0]; this.camera.position.y += sh[1]; this.camera.position.z += sh[2]; }
        if (this.dead && this._deathAnim !== undefined) {
            this._deathAnim = Math.min(1, this._deathAnim + rawDt / 1.2);
            const e = 1 - Math.pow(1 - this._deathAnim, 3);
            this.camera.position.y -= e * 1.3;
            this.camera.rotation.z = e * 1.1;
            this.camera.rotation.x = P.pitch * (1 - e) - e * 0.3;
        }

        this._fpsFrames++; this._fpsT += dt;
        if (this._fpsT >= 0.5) {
            if (this.settings.showFps) LM.ui.setFps(Math.round(this._fpsFrames / this._fpsT) + ' FPS · ' + LM.world.chunks.size + ' ch · ' + this.renderer.info.render.calls + ' dc');
            this._fpsFrames = 0; this._fpsT = 0;
        }
        if (!extra) this.renderer.render(this.scene, this.camera);   // 3.21 : les pas rejoués ne redessinent pas
    },
};

window.addEventListener('DOMContentLoaded', () => {
    LM.game.boot().catch((e) => {
        console.error(e);
        const err = document.getElementById('screen-error');
        if (err) err.classList.add('open');
    });
});
