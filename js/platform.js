// ============================================================
// LorenMine (version CatJer) — couche plateforme : Playgama Bridge SDK
// Tout ce qui dépend de la plateforme passe par ce fichier :
// type d'appareil, langue, pause et son imposés, publicités,
// chargement, et stockage (uniquement via bridge.storage).
// Hors plateforme (test local), le Bridge fournit une plateforme
// « mock » : le jeu fonctionne normalement.
// ============================================================
'use strict';

LM.platform = {
    ready: false,
    device: 'desktop',      // 'desktop' | 'tablet' | 'mobile'
    locale: null,
    adPlaying: false,       // vrai quand la plateforme met le jeu en pause (pub, onglet caché…)
    audioAllowed: true,     // faux quand la plateforme coupe le son
    onAdStart: null,        // fourni par le jeu : pause + relâchement des commandes
    onAdEnd: null,
    onAudioChange: null,

    get hasBridge() { return typeof window.bridge !== 'undefined'; },
    get active() { return this.ready; },

    // Le Bridge est initialisé avant tout chargement du jeu.
    async init(storageKeys) {
        if (this.hasBridge) {
            try { await bridge.initialize(); this.ready = true; } catch (e) { this.ready = false; }
        }
        if (this.ready) {
            const type = bridge.device && bridge.device.type;
            this.device = type === 'mobile' ? 'mobile' : type === 'tablet' ? 'tablet' : 'desktop';
            this.locale = bridge.platform.language || null;
            this.audioAllowed = bridge.platform.isAudioEnabled !== false;
            bridge.platform.on(bridge.EVENT_NAME.AUDIO_STATE_CHANGED, (on) => {
                this.audioAllowed = !!on;
                if (this.onAudioChange) this.onAudioChange();
            });
            bridge.platform.on(bridge.EVENT_NAME.PAUSE_STATE_CHANGED, (p) => this._setPlatformPause(!!p));
            try { if (bridge.advertisement.interstitialState === 'opened') this._setPlatformPause(true); } catch (e) {}
            this._initPayments();
        }
        await this.storage.preload(storageKeys || []);
        return this;
    },

    _setPlatformPause(p) {
        // Une pause « pub » n'est acceptée que pendant une pub ou quand la plateforme le demande ;
        // elle est toujours levée à la fermeture de la pub (voir _adFinished).
        if (p === this.adPlaying) return;
        this.adPlaying = p;
        if (p) { if (this.onAdStart) this.onAdStart(); }
        else if (this.onAdEnd) this.onAdEnd();
    },

    get isTouch() { return this.device === 'mobile' || this.device === 'tablet'; },

    // --------- Chargement et événements ---------
    progress(p) { this._call(() => bridge.setGameLoadingProgress(Math.max(0, Math.min(100, Math.round(p * 100))))); },
    gameReady() { this._call(() => bridge.platform.sendMessage('game_ready')); },
    loadingStart() {},
    loadingStop() {},
    gameplayStart() {},
    gameplayStop() {},
    happytime() { this._call(() => bridge.platform.sendMessage('player_got_achievement')); },
    message(id) { this._call(() => bridge.platform.sendMessage(id)); },

    _call(fn) {
        if (!this.ready) return;
        try { fn(); } catch (e) { /* le jeu continue */ }
    },

    // --------- Publicités ---------
    // Pub ouverte en ce moment (suivie par le jeu, indépendamment des événements de pause)
    _adOpen: false,
    _adOpened() { this._adOpen = true; this._setPlatformPause(true); },
    // Fin de pub : le jeu reprend toujours, même si la plateforme n'envoie pas « pause = false ».
    _adFinished() {
        this._adOpen = false;
        setTimeout(() => { if (!this._adOpen) this._setPlatformPause(false); }, 250);
    },
    // Filet de sécurité : si le jeu est resté en pause « pub » alors qu'aucune pub n'est ouverte,
    // le premier clic, toucher ou touche du joueur le débloque.
    clearStalePause() {
        if (!this.adPlaying || this._adOpen) return;
        let open = false;
        try {
            const ad = bridge.advertisement;
            open = ad.interstitialState === 'opened' || ad.rewardedState === 'opened' || ad.rewardedState === 'rewarded';
        } catch (e) {}
        if (!open) this._setPlatformPause(false);
    },
    // Interstitiel aux pauses naturelles. Le Bridge décide de la fréquence :
    // un appel trop tôt est ignoré (état « failed ») et le jeu continue aussitôt.
    midgame() {
        return new Promise((resolve) => {
            if (!this.ready || !bridge.advertisement.isInterstitialSupported) { resolve(false); return; }
            let done = false, opened = false;
            const finish = (ok) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                try { bridge.advertisement.off(bridge.EVENT_NAME.INTERSTITIAL_STATE_CHANGED, onState); } catch (e) {}
                if (opened) this._adFinished();
                resolve(ok);
            };
            const onState = (st) => {
                if (st === 'opened') {
                    opened = true; this._adOpened();
                    // Sécurité : une pub qui ne se ferme jamais ne bloque pas le jeu plus d'une minute
                    clearTimeout(timer); timer = setTimeout(() => finish(true), 60000);
                }
                if (st === 'closed') finish(true);
                if (st === 'failed') finish(false);
            };
            // Sécurité : sans pub ouverte au bout de 8 s, le jeu continue.
            // 3.22 : 3 s coupait des régies lentes sur mobile avant qu'elles aient rempli.
            let timer = setTimeout(() => { if (!opened) finish(false); }, 8000);
            try {
                bridge.advertisement.on(bridge.EVENT_NAME.INTERSTITIAL_STATE_CHANGED, onState);
                bridge.advertisement.showInterstitial();
            } catch (e) { finish(false); }
        });
    },
    get rewardedSupported() { return this.ready && !!bridge.advertisement.isRewardedSupported; },
    // Vidéo récompensée : résout true uniquement dans l'état « rewarded ».
    rewarded(placement) {
        return new Promise((resolve) => {
            if (!this.rewardedSupported) { resolve(false); return; }
            let rewarded = false, opened = false, done = false, timer = null;
            const finish = () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                try { bridge.advertisement.off(bridge.EVENT_NAME.REWARDED_STATE_CHANGED, onState); } catch (e) {}
                if (opened) this._adFinished();
                resolve(rewarded);
            };
            const onState = (st) => {
                if (st === 'opened') {
                    opened = true; this._adOpened();
                    // Sécurité : une vidéo qui ne se ferme jamais ne bloque pas le jeu plus de 2 minutes
                    clearTimeout(timer); timer = setTimeout(finish, 120000);
                }
                if (st === 'rewarded') rewarded = true;
                if (st === 'closed' || st === 'failed') finish();
            };
            // Sécurité : sans vidéo ouverte au bout de 15 s, le jeu continue (pub indisponible).
            // 3.26 : 5 s ne suffisaient pas. Une regie met souvent 8 a 12 s a remplir sur mobile
            // ou au premier appel : le jeu abandonnait, affichait « pub indisponible », et il ne
            // restait au joueur que la reapparition payante. Remonte par un joueur.
            timer = setTimeout(() => { if (!opened) finish(); }, 15000);
            try {
                bridge.advertisement.on(bridge.EVENT_NAME.REWARDED_STATE_CHANGED, onState);
                bridge.advertisement.showRewarded(placement);
            } catch (e) { finish(); }
        });
    },


    // --------- Classements (Bridge SaaS, déclarés dans playgama-bridge-config.json) ---------
    get leaderboardsReady() {
        if (!this.ready) return false;
        try { return !!bridge.leaderboards && bridge.leaderboards.type !== 'not_available'; } catch (e) { return false; }
    },
    submitScore(board, score) {
        if (!this.leaderboardsReady) return;
        try { const p = bridge.leaderboards.setScore(board, Math.floor(score)); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignoré */ }
    },
    getBoard(board) {
        return new Promise((resolve) => {
            if (!this.leaderboardsReady) { resolve(null); return; }
            try {
                Promise.resolve(bridge.leaderboards.getEntries(board))
                    .then(e => resolve(Array.isArray(e) ? e : (e && e.entries) || null))
                    .catch(() => resolve(null));
            } catch (e) { resolve(null); }
        });
    },

    // --------- Bannières (écrans qui restent ouverts : écran de mort) ---------
    showBanner(placement) {
        if (!this.ready) return;
        try { if (bridge.advertisement.isBannerSupported) bridge.advertisement.showBanner('bottom', placement); } catch (e) { /* ignoré */ }
    },
    hideBanner() {
        if (!this.ready) return;
        try { bridge.advertisement.hideBanner(); } catch (e) { /* ignoré */ }
    },

    // --------- Achats in-app ---------
    // Actifs seulement si Playgama les propose pour ce jeu (bridge.payments.isSupported).
    paymentsSupported: false,
    catalog: [],
    owned: {},
    _initPayments() {
        let pay = null;
        try { pay = bridge.payments; } catch (e) { pay = null; }
        if (!pay || !pay.isSupported) return;
        this.paymentsSupported = true;
        try {
            // L'onglet Premium n'apparaît que si le catalogue de la console contient nos produits
            this.paymentsSupported = false;
            pay.getCatalog().then((items) => {
                this.catalog = items || [];
                this.paymentsSupported = this.catalog.some(it => it && LM.PRODUCTS[it.id]);
            }).catch(() => { this.paymentsSupported = false; });
            pay.getPurchases().then((list) => {
                for (const p of list || []) if (LM.PRODUCTS[p.id] && LM.PRODUCTS[p.id].type === 'permanent') this.owned[p.id] = true;
            }).catch(() => {});
        } catch (e) { this.paymentsSupported = false; }
    },
    priceOf(id) {
        const it = this.catalog.find(x => x.id === id);
        return it ? it.price : null;
    },
    async purchase(id) {
        if (!this.paymentsSupported) return false;
        try {
            await bridge.payments.purchase(id);
            if (LM.PRODUCTS[id].type === 'consumable') {
                try { await bridge.payments.consumePurchase(id); } catch (e) { /* déjà consommé */ }
            } else this.owned[id] = true;
            return true;
        } catch (e) { return false; }
    },
    owns(id) { return !!this.owned[id]; },

    // --------- Télémétrie (événements de progression bornés, voir le guide Playgama) ---------
    track(name, data) {
        if (!this.ready) return;
        try { if (bridge.analytics && bridge.analytics.send) bridge.analytics.send(name, data || {}); } catch (e) { /* ignoré */ }
    },

    // --------- Stockage (Bridge uniquement) ---------
    // Le jeu lit et écrit de façon synchrone dans un cache chargé au démarrage
    // (un seul storage.get pour toutes les clés). Les écritures sont regroupées
    // en un seul storage.set, quelques secondes après le dernier changement,
    // et envoyées tout de suite quand la page est cachée ou mise en pause.
    storage: {
        MAX_VALUE_LENGTH: 2000000,
        _cache: {},
        _dirty: new Set(),
        _timer: null,

        async preload(keys) {
            if (!keys.length || !LM.platform.ready) return;
            try {
                const values = await bridge.storage.get(keys);
                keys.forEach((k, i) => {
                    let v = Array.isArray(values) ? values[i] : (values ? values[k] : null);
                    if (v !== null && v !== undefined && typeof v !== 'string') v = JSON.stringify(v);
                    if (v !== null && v !== undefined) this._cache[k] = v;
                });
            } catch (e) {}
        },
        get(key) { return Object.prototype.hasOwnProperty.call(this._cache, key) ? this._cache[key] : null; },
        set(key, value) {
            value = String(value);
            if (value.length > this.MAX_VALUE_LENGTH) return false;   // l'appelant réduit la donnée
            if (this._cache[key] === value) return true;
            this._cache[key] = value;
            this._dirty.add(key);
            this._schedule();
            return true;
        },
        remove(key) {
            delete this._cache[key];
            this._dirty.delete(key);
            if (LM.platform.ready) { try { bridge.storage.delete([key]).catch(() => {}); } catch (e) {} }
        },
        // 3.3.1 : écriture au plus tard 3 s après la PREMIÈRE modification. Avant, chaque nouvelle
        // modification repoussait l'écriture : en jouant sans arrêt (minage, faim qui baisse),
        // rien n'était jamais envoyé à Playgama (signalé par l'outil de test « Game Saves »).
        _schedule() {
            if (this._timer) return;
            this._timer = setTimeout(() => this.flush(true), 1200);
        },
        // now = true : la Bridge transmet tout de suite à la plateforme (sinon elle regroupe sur 5 s)
        flush(now) {
            if (this._timer) { clearTimeout(this._timer); this._timer = null; }
            // 3.21.4 : si le pont n'est pas encore prêt, on GARDE les clés en attente et on
            // réessaie. Avant, elles étaient effacées : la progression partait à la poubelle
            // en silence pendant les premières secondes de la partie.
            if (!LM.platform.ready) { if (this._dirty.size) this._schedule(); return; }
            if (!this._dirty.size) return;
            const keys = [...this._dirty];
            const values = keys.map(k => this._cache[k]);
            this._dirty.clear();
            try {
                const p = bridge.storage.set(keys, values);
                if (now && bridge.storage.flush) Promise.resolve(p).then(() => bridge.storage.flush()).catch(() => {});
                else if (p && p.catch) p.catch(() => {});
            } catch (e) {}
        },
        // 3.3.2 : marque la session (lancement, pause) : la plateforme voit toujours une sauvegarde
        touch(reason) {
            const k = 'lorenmine_session';
            let n = 0; try { n = (JSON.parse(this._cache[k] || '{}').n || 0); } catch (e) {}
            this.set(k, JSON.stringify({ t: Date.now(), n: n + (reason === 'start' ? 1 : 0), r: reason }));
            this.flush(true);
        },
    },
};
