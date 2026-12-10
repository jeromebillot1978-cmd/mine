// ============================================================
// LorenMine — son : effets enregistrés (Kenney, CC0) et musique
// (Tanner Helland, CC BY 4.0), en fichiers mp3 dans audio/.
// Silence quand le joueur coupe le son, quand la plateforme le demande,
// pendant une pause plateforme (pub) et quand la page est cachée.
// ============================================================
'use strict';

LM.audio = {
    ctx: null,
    master: null,
    volume: 0.8,
    muted: false,        // coupure demandée par le joueur (bouton son)
    _unlocked: false,
    _buffers: {},
    _music: null,
    _musicIdx: 0,

    SFX: {
        dig: ['impactMining_000', 'impactMining_001', 'impactMining_002'],
        break: ['impactMining_003', 'impactMining_004'],
        ore: ['impactBell_heavy_000'],
        pickup: ['handleSmallLeather'],
        place: ['impactWood_light_000', 'impactWood_light_001', 'impactWood_light_002'],
        coin: ['handleCoins'],
        sell: ['handleCoins2'],
        buy: ['confirmation_002'],
        quest: ['jingles_PIZZI00'],
        hurt: ['impactPunch_heavy_000'],
        hit: ['impactPunch_medium_000', 'impactPunch_medium_001'],
        kill: ['impactSoft_heavy_000', 'impactSoft_heavy_001'],
        bow: ['drawKnife1'],
        deny: ['error_004'],
        click: ['click_002'],
        step: ['footstep_grass_000', 'footstep_grass_001', 'footstep_grass_002', 'footstep_grass_003'],
        death: ['jingles_PIZZI07'],
        thunder: ['impactSoft_medium_000'],
        drop: ['drop_002'],
    },
    VOL: { dig: 0.5, step: 0.35, click: 0.5, pickup: 0.6, thunder: 0.9, ore: 0.5 },
    MUSIC: ['audio/music/forest-awakes.mp3', 'audio/music/daybreak.mp3'],

    // Chargement des fichiers pendant l'écran de chargement (progression 0 → 1)
    async preload(onProgress) {
        try {
            this.ctx = new (window.AudioContext || window.webkitAudioContext)();
            this.master = this.ctx.createGain();
            this.master.connect(this.ctx.destination);
        } catch (e) { this.ctx = null; }
        const names = [...new Set(Object.values(this.SFX).flat())];
        let done = 0;
        await Promise.all(names.map(async (n) => {
            try {
                const res = await fetch('audio/sfx/' + n + '.mp3');
                const arr = await res.arrayBuffer();
                if (this.ctx) this._buffers[n] = await new Promise((ok, ko) => this.ctx.decodeAudioData(arr, ok, ko));
            } catch (e) {}
            done++;
            if (onProgress) onProgress(done / names.length);
        }));
        this._music = new Audio();
        this._music.preload = 'auto';
        this._music.src = this.MUSIC[0];
        this._music.addEventListener('ended', () => {
            this._musicIdx = (this._musicIdx + 1) % this.MUSIC.length;
            this._music.src = this.MUSIC[this._musicIdx];
            this.refresh();
        });
    },

    init() {
        // Le navigateur exige un geste du joueur avant de jouer du son.
        const unlock = () => { this._unlocked = true; this.refresh(); };
        ['click', 'touchend', 'keydown', 'pointerdown'].forEach(ev => document.addEventListener(ev, unlock, { passive: true }));
        document.addEventListener('visibilitychange', () => this.refresh());
        this.refresh();
    },

    musicOn: true,          // réglage « Musique » (Paramètres)

    get silent() {
        return this.muted || this.volume <= 0 || !LM.platform.audioAllowed || LM.platform.adPlaying || document.hidden;
    },

    setVolume(v) { this.volume = Math.max(0, Math.min(1, v)); this.refresh(); },
    setMuted(m) { this.muted = !!m; this.refresh(); },

    refresh() {
        const silent = this.silent;
        if (this.ctx) {
            if (silent) { if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); }
            else if (this._unlocked && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
            if (this.master) this.master.gain.value = this.volume;
        }
        if (this._music) {
            this._music.volume = Math.max(0, Math.min(1, this.volume * 0.45));
            if (silent || !this._unlocked || !this.musicOn) this._music.pause();
            else this._music.play().catch(() => {});
        }
        const btn = document.getElementById('btn-sound');
        if (btn) btn.classList.toggle('off', this.muted);
    },

    // Effets nommés (mêmes noms que dans le reste du jeu)
    play(name) {
        if (!this.ctx || !this._unlocked || this.silent) return;
        const list = this.SFX[name];
        if (!list) return;
        const buf = this._buffers[list[Math.floor(Math.random() * list.length)]];
        if (!buf) return;
        try {
            const src = this.ctx.createBufferSource();
            const g = this.ctx.createGain();
            g.gain.value = this.VOL[name] ?? 0.8;
            src.buffer = buf;
            src.connect(g).connect(this.master);
            src.start();
        } catch (e) {}
    },
};
