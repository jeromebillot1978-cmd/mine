// LorenMine — 3.2 : nouvelles pubs récompensées (toujours au choix du joueur)
//   - Roue de la chance : 1 tour gratuit par jour, puis jusqu'à 3 tours avec une pub (placement wheel_spin)
//   - Coffre doré au camp : apparaît toutes les 5 min de jeu près du comptoir, s'ouvre avec une pub (golden_chest)
//   - Torche protectrice : la nuit, quand des monstres approchent, une pub les tient à distance 1 min (night_ward)
window.LM = window.LM || {};

LM.adOffers = {
    WHEEL_AD_SPINS: 3,
    GOLD_EVERY: 300,        // s de jeu entre deux coffres dorés
    WARD_TIME: 60,          // s de protection
    WARD_COOLDOWN: 180,     // s avant de pouvoir reproposer la torche
    // Cases de la roue (dans l'ordre d'affichage) ; w = poids du tirage
    PRIZES: [
        { coins: 60, w: 22, color: '#3b6fb6' },
        { items: { coal: 12 }, w: 14, color: '#4a4a4a' },
        { coins: 150, w: 18, color: '#2f8f5b' },
        { items: { iron: 6 }, w: 12, color: '#8d6e63' },
        { coins: 350, w: 8, color: '#b5651d' },
        { items: { gold: 4 }, w: 8, color: '#c9a227' },
        { chest: 3, w: 6, color: '#7b3fb6' },
        { coins: 900, w: 2, color: '#c0392b', jackpot: true },
    ],

    // ---------------- État ----------------
    _today() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); },
    wheel() {
        const g = LM.game, t = this._today();
        if (!g.stats) return { d: t, free: 1, ads: this.WHEEL_AD_SPINS };   // partie pas encore chargée
        if (!g.stats.wheel || g.stats.wheel.d !== t) g.stats.wheel = { d: t, free: 0, ads: 0 };
        return g.stats.wheel;
    },
    freeSpin() { return LM.game.mode === 'survival' && !this.wheel().free; },
    adSpinsLeft() { return Math.max(0, this.WHEEL_AD_SPINS - this.wheel().ads); },
    _adOk() { return LM.platform.rewardedSupported; },
    _scale() { return 1 + 0.5 * (LM.game.pickaxe || 0); },   // les gains suivent la progression

    init(scene) {
        this.scene = scene;
        this.goldT = 0; this.goldReady = false;
        this.wardT = 0; this.wardCd = 0;
        this._wheelAngle = 0;
        this._toldWheel = false;
        document.getElementById('btn-wheel').addEventListener('click', () => this.openWheel());
        document.getElementById('wheel-spin').addEventListener('click', () => this.spin());
        this._buildWheel();
    },
    reset() {     // changement de mode
        this.goldT = 0; this._hideChest(); this.goldReady = false;
        this.wardT = 0; this.wardCd = 0; this._wardLight(false);
        this._renderChips();
    },

    // ---------------- Roue de la chance ----------------
    _buildWheel() {
        const el = document.getElementById('wheel-disc');
        const n = this.PRIZES.length, step = 360 / n;
        el.style.background = 'conic-gradient(' + this.PRIZES.map((p, i) => p.color + ' ' + (i * step) + 'deg ' + ((i + 1) * step) + 'deg').join(',') + ')';
        el.innerHTML = '';
        this.PRIZES.forEach((p, i) => {
            const lab = document.createElement('div');
            lab.className = 'wheel-label';
            lab.style.transform = 'rotate(' + (i * step + step / 2) + 'deg)';
            lab.textContent = p.chest ? '🎁' : p.jackpot ? '💰 ' + p.coins : p.coins ? p.coins : Object.values(p.items)[0] + ' ' + LM.t('item.' + Object.keys(p.items)[0]);
            el.appendChild(lab);
        });
    },
    openWheel() {
        if (LM.game.mode !== 'survival') return;
        this._buildWheel();
        this._renderWheel();
        LM.ui.open('panel-wheel');
    },
    _renderWheel(res) {
        const btn = document.getElementById('wheel-spin'), info = document.getElementById('wheel-info');
        const free = this.freeSpin(), left = this.adSpinsLeft();
        btn.disabled = !!this._spinning || (!free && (!left || !this._adOk()));
        btn.classList.toggle('ad', !free);
        btn.textContent = free ? LM.t('wheel.free') : left ? LM.t('wheel.ad', { n: left }) : LM.t('wheel.none');
        info.textContent = res || (free ? LM.t('wheel.freeInfo') : left ? LM.t('wheel.adInfo') : LM.t('wheel.tomorrow'));
    },
    async spin() {
        if (this._spinning || LM.game.mode !== 'survival') return;
        const w = this.wheel(), free = !w.free;
        if (!free) {
            if (!this.adSpinsLeft()) return;
            if (!this._adOk()) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); return; }
            this._spinning = true; this._renderWheel();
            const ok = await LM.platform.rewarded('wheel_spin');
            if (!ok) { this._spinning = false; this._renderWheel(); LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); return; }
            w.ads++;
        } else w.free = 1;
        this._spinning = true;
        LM.game._saveSoon();
        // Tirage, puis la roue tourne jusqu'à la case gagnée (la flèche est en haut)
        const total = this.PRIZES.reduce((a, p) => a + p.w, 0);
        let r = Math.random() * total, idx = 0;
        for (; idx < this.PRIZES.length - 1; idx++) { if ((r -= this.PRIZES[idx].w) < 0) break; }
        const step = 360 / this.PRIZES.length;
        const target = 360 - (idx * step + step / 2) + (Math.random() - 0.5) * step * 0.6;
        this._wheelAngle += 360 * 5 + ((target - this._wheelAngle % 360) + 360) % 360;
        document.getElementById('wheel-disc').style.transform = 'rotate(' + this._wheelAngle + 'deg)';
        LM.audio.play('click');
        this._renderWheel(LM.t('wheel.spinning'));
        LM.platform.track('wheel_spin', { free, prize: idx });
        setTimeout(() => this._win(idx), 4200);
    },
    _win(idx) {
        const p = this.PRIZES[idx], s = this._scale();
        let r;
        if (p.chest) r = LM.game.rollChestLoot(p.chest);
        else r = { coins: p.coins ? Math.round(p.coins * s) : 0, items: p.items ? Object.fromEntries(Object.entries(p.items).map(([k, n]) => [k, Math.round(n * s)])) : {} };
        LM.rewards._grant(r, 1);
        const txt = LM.rewards.describe(r, 1);
        LM.audio.play(p.jackpot || p.chest ? 'quest' : 'pickup');
        LM.ui.toast(LM.t(p.jackpot ? 'wheel.jackpot' : 'wheel.won', { r: txt }), 'gold');
        this._spinning = false;
        this._renderWheel(LM.t('wheel.won', { r: txt }));
        this._renderChips();
    },

    // ---------------- Coffre doré au camp ----------------
    _chestPos() {
        const b = LM.world.base;
        if (!b) return null;
        const x = b.x + 3.5, z = b.z + 4.5;
        return { x, z, y: LM.world.surfaceHeight(Math.floor(x), Math.floor(z)) + 1.3 };
    },
    _showChest() {
        const p = this._chestPos();
        if (!p || this._chest) return;
        const grp = new THREE.Group();
        const gold = new THREE.MeshLambertMaterial({ color: 0xffc83d, emissive: 0x7a4f00 });
        const dark = new THREE.MeshLambertMaterial({ color: 0x6b3d12, emissive: 0x2a1500 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 0.6), gold); body.position.y = -0.1;
        const lid = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.25, 0.64), gold); lid.position.y = 0.3;
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.08, 0.66), dark); band.position.y = 0.17;
        const lock = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.05), dark); lock.position.set(0, 0.1, 0.33);
        const halo = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.85, 24), new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
        halo.rotation.x = -Math.PI / 2; halo.position.y = -1.0;
        grp.add(body, lid, band, lock, halo);
        grp.position.set(p.x, p.y, p.z);
        this.scene.add(grp);
        this._chest = grp; this._chestBase = p.y;
    },
    _hideChest() { if (this._chest) { this.scene.remove(this._chest); this._chest = null; } },
    _nearChest() {
        if (!this._chest) return false;
        const P = LM.player.pos, c = this._chest.position;
        return Math.hypot(P.x - c.x, P.z - c.z) < 4.5 && Math.abs(P.y - c.y) < 4;
    },
    async openChest() {
        if (!this.goldReady || this._busy) return;
        if (!this._adOk()) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); return; }
        this._busy = true; this._renderChips();
        const ok = await LM.platform.rewarded('golden_chest');
        this._busy = false;
        if (!ok) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); this._renderChips(); return; }
        const r = LM.game.rollChestLoot(3);
        r.coins = (r.coins || 0) + Math.round(80 * this._scale());
        LM.rewards._grant(r, 1);
        LM.audio.play('quest');
        LM.ui.toast(LM.t('gold.got', { r: LM.rewards.describe(r, 1) }), 'gold');
        LM.platform.track('golden_chest', {});
        this.goldReady = false; this.goldT = 0; this._hideChest();
        this._renderChips();
    },

    // ---------------- Torche protectrice ----------------
    _threat() {
        const P = LM.player.pos;
        return LM.entities.monsters.some(m => !m.dead && !m.boss && Math.hypot(m.group.position.x - P.x, m.group.position.z - P.z) < 16);
    },
    _wardOffer() {
        const g = LM.game;
        return g.mode === 'survival' && !g.dead && g.isNight() && this.wardT <= 0 && this.wardCd <= 0
            && g.distToBase() > LM.CFG.BASE_SAFE_RADIUS && this._threat() && !(LM.tutorial && LM.tutorial.active());
    },
    async ward() {
        if (this._busy || this.wardT > 0) return;
        if (!this._adOk()) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); return; }
        this._busy = true; this._renderChips();
        const ok = await LM.platform.rewarded('night_ward');
        this._busy = false;
        if (!ok) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); this._renderChips(); return; }
        this.wardT = this.WARD_TIME;
        this._wardLight(true);
        LM.audio.play('quest');
        LM.ui.toast(LM.t('ward.on', { n: this.WARD_TIME }), 'gold');
        LM.platform.track('night_ward', {});
        this._renderChips();
    },
    _wardLight(on) {
        if (on && !this._light) { this._light = new THREE.PointLight(0xffa040, 1.4, 14); this.scene.add(this._light); }
        if (!on && this._light) { this.scene.remove(this._light); this._light = null; }
    },

    // ---------------- Boucle ----------------
    update(dt) {
        const g = LM.game;
        if (!g.started) return;
        const surv = g.mode === 'survival' && !g.dead;
        // Coffre doré
        if (surv && !(LM.tutorial && LM.tutorial.active())) {
            if (!this.goldReady) {
                this.goldT += dt;
                if (this.goldT >= this.GOLD_EVERY) { this.goldReady = true; this._showChest(); LM.ui.toast(LM.t('gold.ready'), 'gold'); }
            } else if (!this._chest) this._showChest();
        }
        if (this._chest) {
            const t = performance.now() / 1000;
            this._chest.position.y = this._chestBase + Math.sin(t * 2) * 0.12;
            this._chest.rotation.y = t * 0.8;
        }
        // Torche
        if (this.wardT > 0) {
            this.wardT -= dt;
            const P = LM.player.pos;
            for (const m of LM.entities.monsters) {
                if (m.dead || m.boss) continue;
                if (Math.hypot(m.group.position.x - P.x, m.group.position.z - P.z) < 16) m.backOff = Math.max(m.backOff || 0, 0.6);
            }
            if (this._light) this._light.position.set(P.x, P.y + 1.6, P.z);
            if (this.wardT <= 0) { this.wardT = 0; this.wardCd = this.WARD_COOLDOWN; this._wardLight(false); LM.ui.toast(LM.t('ward.off'), 'warn'); }
        } else if (this.wardCd > 0) this.wardCd -= dt;
        // Roue : on rappelle le tour gratuit une fois par session
        if (surv && !this._toldWheel && this.freeSpin() && (g._sessionPlay || 0) > 60 && !(LM.tutorial && LM.tutorial.active())) {
            this._toldWheel = true;
            LM.ui.toast(LM.t('wheel.remind'), 'gold');
        }
        this._chipT = (this._chipT || 0) + dt;
        if (this._chipT > 0.5) { this._chipT = 0; this._renderChips(); }
    },

    // Boutons d'offre (sous le bonus de temps de jeu) et pastille de la roue
    _renderChips() {
        const box = document.getElementById('ad-offers');
        if (!box) return;
        const g = LM.game, adOk = this._adOk();
        const want = [];
        if (this.goldReady && this._nearChest() && adOk) want.push(['gold', this._busy ? LM.t('ad.loading') : LM.t('gold.open')]);
        if (this.wardT > 0) want.push(['wardOn', LM.t('ward.left', { n: Math.ceil(this.wardT) })]);
        else if (adOk && this._wardOffer()) want.push(['ward', this._busy ? LM.t('ad.loading') : LM.t('ward.offer')]);
        const sig = want.map(w => w.join(':')).join('|');
        if (sig !== this._sig) {
            this._sig = sig;
            box.innerHTML = '';
            for (const [k, label] of want) {
                const b = document.createElement('button');
                b.className = 'ad-offer ' + k; b.textContent = label;
                if (k === 'gold') b.addEventListener('click', () => this.openChest());
                if (k === 'ward') b.addEventListener('click', () => this.ward());
                box.appendChild(b);
            }
        }
        const wb = document.getElementById('btn-wheel');
        const dispo = g.mode === 'survival' && this.freeSpin();
        if (wb) wb.classList.toggle('has-free', dispo);
        // 3.22 : la pastille rouge seule passait inaperçue (34 sessions sur 849 ont lancé la roue).
        // On le dit une fois par session, quand le joueur est posé au camp.
        if (dispo && !this._spinHinted && g.started && !g.dead && LM.world.base
            && Math.hypot(LM.player.pos.x - LM.world.base.x, LM.player.pos.z - LM.world.base.z) < 20) {
            this._spinHinted = true;
            LM.ui.toast(LM.t('wheel.freeHint'), 'gold');
        }
    },
};
