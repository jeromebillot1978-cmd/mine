// ============================================================
// LorenMine — champ de bataille et cachettes
//  · Le champ de bataille est un lieu unique du monde (voir world.js, type « battlefield »).
//    En y entrant, le joueur déclenche des vagues de tueurs, puis le Chef de guerre.
//  · Cachettes : sous un toit avec des murs autour (bunkers, tranchées couvertes, maison du joueur),
//    les tueurs perdent la trace du joueur et fouillent sa dernière position connue.
//    Rester caché quelques secondes arme une embuscade : le coup suivant fait le double de dégâts.
// ============================================================
'use strict';

LM.battle = {
    state: 'idle',          // idle → pending (entrée dans l'arène) → fight → idle
    wave: 0,
    kills: 0,
    bossDead: false,
    cool: 0,
    hidden: false,          // le joueur est caché depuis assez longtemps : les tueurs ne le voient plus
    ambush: false,          // embuscade armée : prochain coup doublé
    hideT: 0,

    init(scene) {
        this.scene = scene;
        this.reset();
    },

    reset() {
        this.state = 'idle';
        this.wave = 0; this.kills = 0; this.spawnT = 0; this.bossDead = false;
        this.cool = 0; this.hidden = false; this.ambush = false; this.hideT = 0; this._poi = undefined;
        this._warned = false;
        if (LM.ui.renderBattle) { LM.ui.renderBattle(null); LM.ui.renderHide(false, false); }
    },

    // Lieu du champ de bataille (il n'y en a qu'un par monde ; cherché une seule fois)
    place() {
        if (this._poi === undefined) {
            this._poi = (LM.world.mode === 'survival' ? LM.world.allPois() : []).find(p => p.type === 'battlefield') || null;
        }
        return this._poi;
    },
    // Distance du joueur au centre du champ de bataille (null : pas de champ de bataille dans ce monde)
    distance() {
        const p = this.place();
        if (!p) return null;
        const P = LM.player.pos;
        return Math.hypot(P.x - p.x, P.z - p.z);
    },
    fighting() { return this.state === 'fight'; },

    // ---------------- Cachettes ----------------
    // Un abri = un toit au-dessus de la tête et des murs sur au moins deux côtés.
    // Le verre ne cache pas (on voit à travers), les torches et les portes ouvertes ne comptent pas.
    _solid(x, y, z) {
        const id = LM.world.get(x, y, z);
        if (!id) return false;
        const def = LM.BLOCKS[id];
        return !!def && !def.passable && def.render !== 'torch' && def.render !== 'glass';
    },
    sheltered() {
        const P = LM.player.pos;
        const x = Math.floor(P.x), y = Math.floor(P.y), z = Math.floor(P.z);
        let roof = false;
        for (let dy = 2; dy <= 4 && !roof; dy++) roof = this._solid(x, y + dy, z);
        if (!roof) return false;
        let walls = 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (this._solid(x + dx, y, z + dz) || this._solid(x + dx, y + 1, z + dz) || this._solid(x + dx * 2, y + 1, z + dz * 2)) walls++;
        }
        return walls >= 2;
    },
    _hideTick(dt) {
        const g = LM.game, B = LM.BATTLE;
        const ok = g.mode === 'survival' && !g.dead && this.sheltered();
        this.hideT = ok ? this.hideT + dt : 0;
        const hidden = this.hideT >= B.HIDE_LOSE;
        const ambush = this.hideT >= B.AMBUSH_AFTER;
        if (hidden !== this.hidden || ambush !== this.ambush || ok !== this._shown) {
            this._shown = ok;
            this.hidden = hidden;
            this.ambush = ambush;
            if (ambush && !this._ambushSound) { this._ambushSound = true; LM.audio.play('quest'); }
            if (!ambush) this._ambushSound = false;
            LM.ui.renderHide(ok, hidden, ambush);
        }
    },
    // Appelé par le coup du joueur : consomme l'embuscade (il faut se recacher pour la rearmer)
    useAmbush() {
        this.hideT = 0;
        this.hidden = false;
        this.ambush = false;
        this._ambushSound = false;
        LM.ui.renderHide(false, false, false);
    },

    // ---------------- Boucle ----------------
    update(dt) {
        const g = LM.game, B = LM.BATTLE;
        this._hideTick(dt);
        if (g.mode !== 'survival') { if (this.state !== 'idle') this._stop(false); return; }
        if (this.cool > 0) this.cool = Math.max(0, this.cool - dt);
        const d = this.distance();
        if (d === null) return;
        if (this.state === 'idle') {
            if (g.dead || d > B.ARENA || this.cool > 0) return;
            if (LM.danger.tier() < 1) {                       // trop tôt dans l'aventure : on prévient une fois
                if (!this._warned) { this._warned = true; LM.ui.toast(LM.t('battle.tooEarly'), 'warn'); }
                return;
            }
            this.state = 'pending';
            this._t = B.START_DELAY;
            LM.ui.toast(LM.t('battle.enter'), 'warn');
            LM.ui.renderBattle({ wave: 0, total: B.WAVES.length, left: 0, pending: true });
            return;
        }
        if (g.dead || d > B.LEAVE) { this._stop(true); return; }
        if (this.state === 'pending') {
            this._t -= dt;
            if (this._t <= 0) this._startWave(0);
            return;
        }
        const wave = B.WAVES[this.wave];
        const alive = LM.entities.monsters.filter(m => m.battle && !m.dead).length;
        if (this.kills >= wave.kills && (!wave.boss || this.bossDead)) {
            if (this.wave + 1 >= B.WAVES.length) this._win();
            else this._startWave(this.wave + 1);
            return;
        }
        this._artillery(dt);
        this.spawnT -= dt;
        const missing = wave.kills - this.kills - alive;
        if (this.spawnT <= 0 && alive < B.MAX_ALIVE && missing > 0) {
            this.spawnT = B.SPAWN_EVERY;
            this._spawn(wave);
        }
    },

    _startWave(n) {
        const B = LM.BATTLE, w = B.WAVES[n];
        this.state = 'fight';
        this.wave = n; this.kills = 0; this.spawnT = 0.5; this.bossDead = false;
        this.shellT = B.SHELL_EVERY[0];
        this._callAllies(B.ALLIES[n] || 2);
        if (w.boss) this._spawnBoss(w.boss);
        LM.ui.toast(LM.t('battle.wave', { n: n + 1, total: B.WAVES.length }), 'warn');
        LM.audio.play('quest');
        this._render();
        LM.platform.track('battle_wave', { wave: n + 1 });
    },

    // 3.8 — Renforts : des soldats alliés arrivent du côté du joueur à chaque vague
    _callAllies(n) {
        const poi = this.place(), W = LM.world, E = LM.entities, P = LM.player.pos;
        const base = Math.atan2(P.z - poi.z, P.x - poi.x);
        let sent = 0;
        for (let i = 0; i < n * 4 && sent < n; i++) {
            const a = base + (Math.random() - 0.5) * 1.2, r = 8 + Math.random() * 7;
            const x = Math.floor(poi.x + Math.cos(a) * r) + 0.5, z = Math.floor(poi.z + Math.sin(a) * r) + 0.5;
            if (!W.isLoaded(x, z)) continue;
            const gy = W.groundAt(x, z);
            if (gy === null || !E._free(x, gy, z)) continue;
            E.spawnAlly(x, gy, z);
            sent++;
        }
        if (sent) LM.ui.toast(LM.t('battle.allies', { n: sent }), 'gold');
    },

    // 3.8 — Artillerie : un obus siffle, un cercle marque le point de chute, puis tout saute
    _artillery(dt) {
        const B = LM.BATTLE, poi = this.place();
        this.shellT = (this.shellT === undefined ? B.SHELL_EVERY[0] : this.shellT) - dt;
        if (this.shellT > 0) return;
        const [lo, hi] = B.SHELL_EVERY;
        this.shellT = lo + Math.random() * (hi - lo);
        const P = LM.player.pos;
        // la moitié des obus tombe au hasard dans l'arène, l'autre moitié vise large autour du joueur
        const onMe = Math.random() < 0.5;
        const a = Math.random() * Math.PI * 2, r = onMe ? 4 + Math.random() * 7 : Math.random() * 15;
        const x = (onMe ? P.x : poi.x) + Math.cos(a) * r, z = (onMe ? P.z : poi.z) + Math.sin(a) * r;
        const gy = LM.world.groundAt(x, z);
        if (gy === null) return;
        LM.audio.play('bow');
        this._mark(x, gy, z, B.SHELL_WARN);
        setTimeout(() => {
            if (this.state !== 'fight') return;
            LM.bombs.explode(x, gy + 0.4, z, B.SHELL, 'mob');
        }, B.SHELL_WARN * 1000);
    },
    _mark(x, y, z, dur) {
        if (!this._ringGeo) {
            this._ringGeo = new THREE.RingGeometry(1.4, 2.4, 20);
            this._ringGeo.rotateX(-Math.PI / 2);
        }
        const mat = new THREE.MeshBasicMaterial({ color: 0xff5a2a, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
        const ring = new THREE.Mesh(this._ringGeo, mat);
        ring.position.set(x, y + 0.06, z);
        this.scene.add(ring);
        const t0 = performance.now();
        const tick = () => {
            const k = (performance.now() - t0) / (dur * 1000);
            if (k >= 1) { this.scene.remove(ring); mat.dispose(); return; }
            ring.scale.setScalar(1.6 - k * 0.6);
            mat.opacity = 0.35 + 0.5 * (Math.sin(k * 26) > 0 ? 1 : 0.2);
            requestAnimationFrame(tick);
        };
        tick();
    },

    _spawn(wave) {
        const poi = this.place(), W = LM.world, E = LM.entities;
        const type = wave.types[Math.floor(Math.random() * wave.types.length)];
        for (let t = 0; t < 14; t++) {
            const a = Math.random() * Math.PI * 2, r = 13 + Math.random() * 9;
            const x = Math.floor(poi.x + Math.cos(a) * r) + 0.5, z = Math.floor(poi.z + Math.sin(a) * r) + 0.5;
            if (!W.isLoaded(x, z)) continue;
            const gy = W.groundAt(x, z);
            if (gy === null || !E._free(x, gy, z)) continue;
            const m = E.spawnMonster(type, x, gy, z, { persist: true });
            m.battle = true;
            return m;
        }
        return null;
    },

    _spawnBoss(key) {
        const b = LM.BOSSES[key], poi = this.place(), W = LM.world;
        const x = poi.x + 0.5, z = poi.z + 7.5;
        const gy = W.groundAt(x, z);
        const y = gy === null ? poi.y + 1 : gy;
        const boss = LM.entities.spawnMonster(b.monster, x, y, z, {
            boss: true, key, hp: b.hp, scale: b.scale, damage: b.damage, speed: b.speed, tint: b.tint, persist: true,
        });
        boss.battle = true;
        boss.anchor = { x, z, r: b.arena };
        LM.game._setArena(x, y, z, b.arena);
        LM.game._updateBossBar();
        LM.ui.toast(LM.t('boss.warn', { name: LM.t('boss.' + key) }), 'warn');
    },

    // Créature vaincue (appelé par game._onKill)
    onKill(m) {
        if (this.state !== 'fight' || !m || !m.battle) return;
        this.kills++;
        if (m.boss) this.bossDead = true;
        this._render();
    },

    _win() {
        const B = LM.BATTLE, g = LM.game;
        this.state = 'idle';
        this.wave = 0; this.kills = 0;
        this.cool = B.COOLDOWN;
        for (const a of LM.entities.allies) a.remove = true;
        g.stats.battles = (g.stats.battles || 0) + 1;
        LM.ui.renderBattle(null);
        LM.ui.toast(LM.t('battle.won'), 'gold');
        LM.rewards.offer({ kind: 'battle', title: LM.t('battle.reward'), coins: B.REWARD.coins, items: B.REWARD.items, placement: 'battle_win' });
        LM.platform.track('battle_won', {});
        g._saveSoon();
    },

    // Fin de bataille sans victoire : mort du joueur ou arène quittée
    _stop(notify) {
        const had = this.state === 'fight' || this.state === 'pending';
        for (const m of LM.entities.monsters) if (m.battle && !m.dead) m.remove = true;
        for (const a of LM.entities.allies) a.remove = true;
        if (LM.game._clearArena) LM.game._clearArena();
        this.state = 'idle';
        this.wave = 0; this.kills = 0; this.bossDead = false;
        this.cool = Math.max(this.cool, 30);
        LM.ui.renderBattle(null);
        if (had && notify) LM.ui.toast(LM.t('battle.leftArena'), 'warn');
    },

    _render() {
        const B = LM.BATTLE, wave = B.WAVES[this.wave];
        const alive = LM.entities.monsters.filter(m => m.battle && !m.dead).length;
        LM.ui.renderBattle({
            wave: this.wave + 1, total: B.WAVES.length,
            left: Math.max(0, wave.kills - this.kills), alive,
            boss: !!wave.boss && !this.bossDead,
            pct: Math.min(1, this.kills / wave.kills),
        });
    },
};
