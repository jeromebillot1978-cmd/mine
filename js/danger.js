// =============================================================
// LorenMine 2.3 — Tension et récompenses
//  - niveau de danger selon la progression (tier 0 à 3 : rien d'agressif de jour au tout début)
//  - dangers des galeries : chutes de pierres, sol fragile, puits cachés, gaz toxique, lave
//  - événements aléatoires (même de jour) : éboulement, tempête, attaque, tremblement de terre, invasion
//  - récompense de survie toutes les 2 minutes (Réclamer ou pub récompensée ×2)
//  - cartes de récompense (bonus de survie, quêtes, coffres spéciaux, invasions) : la pub n'est jamais imposée
// =============================================================
window.LM = window.LM || {};

// ---------------- Cartes de récompense (file d'attente, ne bloquent pas le jeu) ----------------
LM.rewards = {
    queue: [],
    current: null,
    AUTO_CLAIM: 45,            // s : réclamée automatiquement (jamais perdue)

    // r = { kind, title, coins, items: { key: n }, placement }
    offer(r) {
        this.queue.push(r);
        if (!this.current) this._next();
    },
    _next() {
        this.current = this.queue.shift() || null;
        this._t = this.AUTO_CLAIM;
        LM.ui.renderReward(this.current);
        if (this.current) LM.audio.play('quest');
    },
    tick(dt) {
        if (!this.current || this._busy) return;
        this._t -= dt;
        if (this._t <= 0) this.claim(false);
    },
    describe(r, mult) {
        const parts = [];
        if (r.coins) parts.push((r.coins * mult) + ' ' + LM.t('ui.coins'));
        for (const k in (r.items || {})) parts.push((r.items[k] * mult) + ' ' + LM.t('item.' + k));
        if (r.unlock) for (const k of r.unlock.slice(0, mult)) parts.push(LM.t('item.' + k));
        return parts.join(' · ');
    },
    // Donne la récompense ; le surplus de minerais qui ne rentre pas dans le sac est vendu automatiquement
    _grant(r, mult) {
        const g = LM.game;
        if (r.unlock) {     // Monde plat : blocs débloqués (+16 chacun) et caisse de construction
            g.unlockCreative(r.unlock.slice(0, mult));
            for (const k in (r.items || {})) g.addItem(k, r.items[k] * mult);
            LM.ui.renderHotbar(); if (LM.ui.isOpen('panel-bag')) LM.ui.renderBag();
            g._saveSoon(); return;
        }
        if (r.dogRevive) { if (mult > 1) LM.dog.revive(true); return; }          // chien : pub = tout de suite, sinon il revient seul
        let sold = 0;
        if (r.coins) g.addCoins(r.coins * mult);
        for (const k in (r.items || {})) {
            const n = r.items[k] * mult;
            if (k === 'arrow') { g.ammo += n; continue; }
            if (LM.BOMBS && LM.BOMBS[k]) { g.addBombs(k, n); continue; }      // 3.5 : bombes gagnées
            if (LM.MATS && LM.MATS.includes(k)) { g.mats[k] = (g.mats[k] || 0) + n; continue; }
            const got = g.addItem(k, n) || 0;
            if (got < n && LM.ORES[k]) sold += g.oreValue(k, n - got);
        }
        if (sold) { g.addCoins(sold); LM.ui.toast(LM.t('reward.packFull', { n: sold }), 'warn'); }
        g._refreshHud(); LM.ui.renderHotbar();
        g._saveSoon();
    },
    async claim(withAd) {
        const r = this.current;
        if (!r || this._busy) return;
        let mult = 1;
        if (withAd) {
            if (!LM.platform.active) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); return; }
            this._busy = true;
            LM.ui.renderReward(r, true);
            const ok = await LM.platform.rewarded(r.placement || 'survival_bonus');
            this._busy = false;
            if (!ok) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); LM.ui.renderReward(r); return; }   // la carte reste : on peut encore réclamer
            mult = 2;
            LM.platform.track('reward_doubled', { kind: r.kind });
        }
        this._grant(r, mult);
        if (r.dogRevive) { if (this.current === r) this._next(); return; }
        LM.ui.toast(LM.t(r.unlock && r.unlock.length ? 'reward.unlocked' : mult > 1 ? 'reward.gotDouble' : 'reward.got', { r: this.describe(r, mult) }), 'gold');
        this._next();
    },
    clear() { this.queue = []; this.current = null; this._busy = false; LM.ui.renderReward(null); },
};

LM.danger = {
    // ---------------- Niveau de danger ----------------
    // 0 : début du jeu (pas de créatures de jour ni d'événements) → 3 : fin de jeu
    tier() {
        const g = LM.game;
        if (!g || g.mode !== 'survival') return 0;
        const q = g.questIndex || 0;
        let t = q < 3 ? 0 : q < 7 ? 1 : q < 12 ? 2 : 3;
        if ((g.stats.maxDepth || 0) > 70 || g.nightCount >= 6) t = Math.max(t, 2);
        return Math.min(3, t);
    },
    underground() {
        const P = LM.player.pos;
        return P.y < LM.world.surfaceHeight(Math.floor(P.x), Math.floor(P.z)) - 4;
    },

    // ---------------- État ----------------
    reset() {
        this.event = null;
        this._eventT = LM.DANGER.EVENT_FIRST;
        this._fragile = null;
        this._rockT = 25 + Math.random() * 20;
        this._toxT = 0; this._lavaT = 0; this._poison = null;
        this._shake = 0;
        this._survT = 0;
        if (this._rocks) for (const r of this._rocks) this.scene.remove(r.mesh);
        this._rocks = [];
        if (this._bolts) for (const b of this._bolts) { this.scene.remove(b.ring); if (b.beam) this.scene.remove(b.beam); }
        this._bolts = [];
        this._safe = null;
        LM.ui.renderEvent(null);
        document.body.classList.remove('toxic', 'poisoned');
    },
    init(scene) {
        this.scene = scene;
        this._rockGeo = new THREE.DodecahedronGeometry(0.42, 0);
        this._rockMat = new THREE.MeshLambertMaterial({ color: 0x77736e });
        this._ringGeo = new THREE.RingGeometry(1.2, 1.9, 24); this._ringGeo.rotateX(-Math.PI / 2);
        this._ringMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
        this._beamGeo = new THREE.CylinderGeometry(0.18, 0.35, 60, 6, 1, true); this._beamGeo.translate(0, 30, 0);
        this._beamMat = new THREE.MeshBasicMaterial({ color: 0xdfe8ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
        this.reset();
    },

    // ---------------- Boucle (mode Survival, jeu non en pause) ----------------
    update(dt) {
        const g = LM.game, P = LM.player.pos;
        if (g.mode !== 'survival') return;
        LM.rewards.tick(dt);
        if (g.dead) return;
        const ug = this.underground();
        this._trackSafe(dt, P);
        this._hazards(dt, P, ug);
        this._updateRocks(dt, P);
        this._updateBolts(dt, P);
        this._events(dt, P, ug);
        this._survival(dt);
        if (this._shake > 0) this._shake = Math.max(0, this._shake - dt);
    },
    // Décalage de caméra (tremblement de terre, éboulement)
    shakeOffset() {
        if (!this._shake) return null;
        const k = Math.min(1, this._shake) * (this._shakeAmp || 0.12);
        return [(Math.random() - 0.5) * k, (Math.random() - 0.5) * k * 0.6, (Math.random() - 0.5) * k];
    },

    // Dernière position sûre (pour se relever hors de la lave, d'un gaz ou d'un puits)
    _trackSafe(dt, P) {
        this._safeT = (this._safeT || 0) - dt;
        if (this._safeT > 0) return;
        this._safeT = 1;
        const W = LM.world, below = W.get(P.x, P.y - 0.2, P.z);
        if (!below || below === LM.BLOCK_ID.lava || below === LM.BLOCK_ID.fragile_stone) return;
        if (W.toxicAt(Math.floor(P.x), Math.floor(P.y), Math.floor(P.z), 5)) return;
        if (LM.game.health < LM.game.maxHealth() * 0.3) return;
        this._safe = [P.x, P.y, P.z];
    },
    safePos() { return this._safe; },

    // ---------------- Dangers des galeries ----------------
    _hazards(dt, P, ug) {
        const W = LM.world, ID = LM.BLOCK_ID, g = LM.game;
        const fx = Math.floor(P.x), fy = Math.floor(P.y - 0.15), fz = Math.floor(P.z);
        const under = W.get(fx, fy, fz);
        // Sol fragile : craque puis s'effondre après un court instant
        if (under === ID.fragile_stone && LM.player.onGround !== false) {
            const k = fx + ',' + fy + ',' + fz;
            if (!this._fragile || this._fragile.k !== k) {
                this._fragile = { k, x: fx, y: fy, z: fz, t: 0.55 };
                LM.audio.play('dig');
                g._msg('fragile', LM.t('danger.fragile'), 'warn', 6);
                if (LM.decor && LM.decor.puff) LM.decor.puff(fx + 0.5, fy + 1, fz + 0.5, 8);
            }
        }
        if (this._fragile) {
            this._fragile.t -= dt;
            if (this._fragile.t <= 0) {
                const f = this._fragile; this._fragile = null;
                if (W.get(f.x, f.y, f.z) === ID.fragile_stone) {
                    W.set(f.x, f.y, f.z, 0); g._worldDirty = true;
                    LM.audio.play('break');
                    if (LM.decor && LM.decor.puff) LM.decor.puff(f.x + 0.5, f.y + 0.5, f.z + 0.5, 14);
                }
            }
        }
        // Lave : brûle quand on marche dessus
        this._lavaT -= dt;
        if (under === ID.lava && this._lavaT <= 0) {
            this._lavaT = 0.5;
            g.hurt(3, 'lava');
            g._msg('lava', LM.t('danger.lava'), 'warn', 4);
        }
        // Gaz toxique : dégâts lents tant qu'on reste dans la poche (signalée par la roche verte)
        const tox = ug && W.toxicAt(fx, Math.floor(P.y + 1), fz, 4.6);
        document.body.classList.toggle('toxic', !!tox);
        if (tox) {
            this._toxT -= dt;
            if (this._toxT <= 0) { this._toxT = 1.4; g.hurt(1, 'toxic'); g._msg('toxic', LM.t('danger.toxic'), 'warn', 5); }
            this._gasPuff(P, dt);
        } else this._toxT = 0.6;
        // Poison (scorpions, araignées géantes)
        if (this._poison) {
            this._poison.t -= dt; this._poison.tick -= dt;
            if (this._poison.tick <= 0) { this._poison.tick = 1.2; g.hurt(1, 'poison'); }
            if (this._poison.t <= 0) this._poison = null;
        }
        document.body.classList.toggle('poisoned', !!this._poison);
        // Chutes de pierres : sous un plafond, en galerie
        if (ug) {
            this._rockT -= dt * (P.y < -40 ? 1.6 : P.y < 0 ? 1.25 : 1);
            if (this._rockT <= 0) {
                this._rockT = 28 + Math.random() * 30;
                if (this.tier() >= 1 && this._ceiling(P) !== null) this.dropRock(P.x, P.z, 1.1, 3);
            }
        }
    },
    poisonFrom(mob) {
        const t = LM.MONSTERS[mob.type];
        if (!t || !t.poison) return;
        this._poison = { t: t.poison * 1.4, tick: 1.2 };
        LM.game._msg('poison', LM.t('danger.poison'), 'warn', 6);
    },
    _gasPuff(P, dt) {
        if (!LM.decor || !LM.decor._amb) return;
        this._gasAcc = (this._gasAcc || 0) + dt * 6;
        while (this._gasAcc >= 1) {
            this._gasAcc -= 1;
            LM.decor._spawn(LM.decor._amb.soft, (p) => {
                p.kind = 4; p.max = 2.5; p.x = P.x + (Math.random() - 0.5) * 5; p.y = P.y + Math.random() * 2; p.z = P.z + (Math.random() - 0.5) * 5;
                p.vx = (Math.random() - 0.5) * 0.2; p.vy = 0.15; p.vz = (Math.random() - 0.5) * 0.2; p.s = 0.3; p.r = 0.45; p.g = 0.85; p.b = 0.2; p.a = 0.35;
            });
        }
    },
    // Hauteur du plafond au-dessus du joueur (null : ciel ouvert ou trop haut)
    _ceiling(P) {
        for (let dy = 2; dy <= 6; dy++) if (LM.world.isSolid(P.x, P.y + dy, P.z)) return Math.floor(P.y + dy);
        return null;
    },

    // ---------------- Pierres qui tombent (mesh, ne modifient pas le monde) ----------------
    // Un nuage de poussière prévient, puis la pierre tombe là où était la cible
    dropRock(x, z, warn, dmg) {
        const P = LM.player.pos;
        const top = this._ceiling({ x, y: P.y, z }) ?? Math.floor(P.y + 9);
        const mesh = new THREE.Mesh(this._rockGeo, this._rockMat);
        mesh.position.set(x, top - 0.2, z);
        mesh.scale.setScalar(0.7 + Math.random() * 0.6);
        mesh.visible = false;
        this.scene.add(mesh);
        this._rocks.push({ mesh, x, z, warn, vy: 0, dmg, ground: (LM.world.groundAt(x, z, Math.floor(P.y + 1)) ?? P.y), life: 4 });
        if (LM.decor && LM.decor.puff) LM.decor.puff(x, top - 0.5, z, 6);
        LM.audio.play('drop');
    },
    _updateRocks(dt, P) {
        for (let i = this._rocks.length - 1; i >= 0; i--) {
            const r = this._rocks[i];
            r.life -= dt;
            if (r.warn > 0) { r.warn -= dt; if (r.warn <= 0) r.mesh.visible = true; continue; }
            r.vy -= 22 * dt;
            r.mesh.position.y += r.vy * dt;
            r.mesh.rotation.x += dt * 4;
            if (r.mesh.position.y <= r.ground + 0.3 && !r.landed) {
                r.landed = true; r.mesh.position.y = r.ground + 0.3; r.life = Math.min(r.life, 1.2);
                LM.audio.play('break');
                if (LM.decor && LM.decor.puff) LM.decor.puff(r.x, r.ground + 0.2, r.z, 10);
                if (Math.hypot(P.x - r.x, P.z - r.z) < 1.0 && Math.abs(P.y - r.ground) < 2.2) { LM.game.hurt(r.dmg, 'rock'); LM.game._msg('rock', LM.t('danger.rock'), 'warn', 3); }
            }
            if (r.life <= 0) { this.scene.remove(r.mesh); this._rocks.splice(i, 1); }
        }
    },

    // ---------------- Éclairs (tempête) ----------------
    _strike(x, z) {
        const g = LM.world.groundAt(x, z);
        if (g === null) return;
        const ring = new THREE.Mesh(this._ringGeo, this._ringMat.clone());
        ring.position.set(x, g + 0.05, z);
        this.scene.add(ring);
        this._bolts.push({ ring, x, z, y: g, t: 1.3, beam: null });
    },
    _updateBolts(dt, P) {
        for (let i = this._bolts.length - 1; i >= 0; i--) {
            const b = this._bolts[i];
            b.t -= dt;
            if (!b.beam) {
                b.ring.material.opacity = 0.35 + 0.35 * Math.abs(Math.sin(b.t * 12));
                if (b.t <= 0) {
                    b.beam = new THREE.Mesh(this._beamGeo, this._beamMat);
                    b.beam.position.set(b.x, b.y, b.z);
                    this.scene.add(b.beam);
                    b.t = 0.25;
                    LM.game._flash = 0.25;
                    LM.audio.play('thunder');
                    if (Math.hypot(P.x - b.x, P.z - b.z) < 2.2 && !this.underground()) { LM.game.hurt(4, 'lightning'); LM.game._msg('bolt', LM.t('danger.bolt'), 'warn', 3); }
                }
            } else if (b.t <= 0) { this.scene.remove(b.ring); this.scene.remove(b.beam); this._bolts.splice(i, 1); }
        }
    },

    // ---------------- Événements aléatoires ----------------
    // 3.5 : deux événements de tueurs, possibles dès le début de l'aventure —
    // l'assaut quand le joueur est au camp, le raid quand il est parti au loin.
    EVENTS: {
        camp_raid: { dur: 90, ok: (c) => c.nearCamp },
        raid:      { dur: 75, ok: (c) => !c.nearCamp },
        cavein:  { dur: 7,  ok: (c) => c.ug && c.tier >= 1 && !c.nearCamp },
        storm:   { dur: 75, ok: (c) => !c.ug && c.tier >= 1 && !c.nearCamp },
        attack:  { dur: 60, ok: (c) => c.tier >= 1 && !c.nearCamp },
        quake:   { dur: 9,  ok: (c) => c.tier >= 2 && !c.nearCamp },
        invasion:{ dur: 70, ok: (c) => c.tier >= 2 && !c.ug && !c.nearCamp },
    },
    _events(dt, P, ug) {
        const g = LM.game;
        if (this.event) { this._runEvent(dt, P, ug); return; }
        this._eventT -= dt;
        if (this._eventT > 0) return;
        const nearCamp = g.distToBase() < LM.CFG.BASE_SAFE_RADIUS + 8;
        const ctx = { ug, tier: this.tier(), nearCamp };
        const list = Object.keys(this.EVENTS).filter(k => this.EVENTS[k].ok(ctx));
        if (!list.length || g.paused) { this._eventT = 30; return; }
        const [a, b] = LM.DANGER.EVENT_EVERY;
        this._eventT = a + Math.random() * (b - a);
        this.start(list[Math.floor(Math.random() * list.length)]);
    },
    start(key) {
        const E = this.EVENTS[key];
        this.event = { key, t: E.dur, dur: E.dur, step: 0, mobs: [], killsAtStart: LM.game.stats.kills };
        LM.platform.track('danger_event', { id: key, tier: this.tier() });
        LM.audio.play('thunder');
        const ev = this.event;
        if (key === 'storm') { this._prevWeather = LM.game.weather; LM.game.weather = 'storm'; LM.game.weatherTimer = E.dur + 5; ev.bolt = 3; }
        if (key === 'quake' || key === 'cavein') { this._shake = E.dur; this._shakeAmp = key === 'quake' ? 0.22 : 0.12; ev.rock = 1.2; }
        if (key === 'attack') this._spawnPack(3 + this.tier());
        if (key === 'raid') this._spawnRaid();
        if (key === 'camp_raid') this._spawnCampRaid();
        if (key === 'invasion') ev.spawn = 0;
        LM.ui.renderEvent(ev);
    },
    _ctx() {
        const g = LM.game;
        return { player: LM.player, isNight: g.isNight(), nightCount: g.nightCount, tier: this.tier(), safe: (x, z) => Math.hypot(x, z) < LM.CFG.BASE_SAFE_RADIUS };
    },
    _spawnPack(n) {
        const ctx = this._ctx(), ug = this.underground();
        for (let i = 0; i < n; i++) {
            const type = LM.entities.pickFromRules(ug ? 'cave' : 'surface', Object.assign({}, ctx, { tier: Math.max(1, ctx.tier) }), LM.player.pos.y) || 'zombie';
            const m = LM.entities.spawnNear(type, ctx, { cave: ug, persist: true, event: this.event.key, rMin: ug ? 5 : 10, rMax: ug ? 11 : 16 });
            if (m) this.event.mobs.push(m);
        }
    },
    // 3.5 — Escouade de tueurs : ils traquent le joueur où qu'il soit (surface ou galerie)
    _spawnRaid() {
        const tier = Math.min(3, this.tier()), ctx = this._ctx(), ug = this.underground();
        const n = LM.RAID.count[tier], types = LM.RAID.types[tier];
        for (let i = 0; i < n; i++) {
            const type = types[Math.floor(Math.random() * types.length)];
            const m = LM.entities.spawnNear(type, ctx, { cave: ug, persist: true, event: 'raid', rMin: ug ? 5 : 12, rMax: ug ? 11 : 20 });
            if (m) this.event.mobs.push(m);
        }
        LM.ui.toast(LM.t('event.raid.warn'), 'warn');
    },

    // 3.5 — Assaut du camp : les tueurs arrivent par l'extérieur et entrent dans le camp.
    // Hors assaut, le camp reste un refuge où aucune créature ne met les pieds.
    _spawnCampRaid() {
        const tier = Math.min(3, this.tier()), B = LM.world.base;
        const n = LM.RAID.count[tier] + (tier ? 1 : 0), types = LM.RAID.types[tier];   // un seul assaillant au tout début
        for (let i = 0; i < n; i++) {
            const type = types[Math.floor(Math.random() * types.length)];
            for (let tries = 0; tries < 12; tries++) {
                const a = Math.random() * Math.PI * 2, r = LM.CFG.BASE_SAFE_RADIUS + 2 + Math.random() * 6;
                const x = Math.floor(B.x + Math.cos(a) * r) + 0.5, z = Math.floor(B.z + Math.sin(a) * r) + 0.5;
                if (!LM.world.isLoaded(x, z)) continue;
                const gy = LM.world.groundAt(x, z);
                if (gy === null || !LM.entities._free(x, gy, z)) continue;
                const m = LM.entities.spawnMonster(type, x, gy, z, { persist: true, event: 'camp_raid', assault: true });
                this.event.mobs.push(m);
                break;
            }
        }
        LM.ui.toast(LM.t('event.camp_raid.warn'), 'warn');
        LM.audio.play('thunder');
    },

    _runEvent(dt, P, ug) {
        const ev = this.event, g = LM.game;
        ev.t -= dt;
        switch (ev.key) {
            case 'storm':
                ev.bolt -= dt;
                if (ev.bolt <= 0) {
                    ev.bolt = 3.5 + Math.random() * 3;
                    const onMe = Math.random() < 0.3, a = Math.random() * 6.28, r = onMe ? 0 : 4 + Math.random() * 9;
                    this._strike(P.x + Math.cos(a) * r, P.z + Math.sin(a) * r);
                }
                break;
            case 'quake': case 'cavein':
                ev.rock -= dt;
                if (ev.rock <= 0) {
                    ev.rock = ev.key === 'cavein' ? 0.45 : 0.9;
                    if (ug || ev.key === 'cavein') { const a = Math.random() * 6.28, r = Math.random() < 0.35 ? 0.3 : 1 + Math.random() * 4; this.dropRock(P.x + Math.cos(a) * r, P.z + Math.sin(a) * r, 0.9, 2); }
                    else if (Math.random() < 0.5 && LM.decor && LM.decor.puff) LM.decor.puff(P.x + (Math.random() - 0.5) * 10, P.y - 1, P.z + (Math.random() - 0.5) * 10, 10);
                }
                break;
            case 'invasion':
                ev.spawn -= dt;
                if (ev.spawn <= 0 && ev.t > 8) {
                    ev.spawn = 6;
                    const alive = ev.mobs.filter(m => !m.dead && LM.entities.monsters.includes(m)).length;
                    if (alive < 6) this._spawnPack(2);
                }
                break;
        }
        // Attaque : terminée quand tous les assaillants sont vaincus (ou partis)
        const alive = ev.mobs.filter(m => !m.dead && LM.entities.monsters.includes(m)).length;
        const squad = ev.key === 'attack' || ev.key === 'raid' || ev.key === 'camp_raid';
        if (squad && ev.mobs.length && alive === 0) return this._endEvent(true);
        if (ev.t <= 0) return this._endEvent(!squad || alive === 0);
        LM.ui.renderEvent(ev, alive);
    },
    _endEvent(won) {
        const ev = this.event, g = LM.game, tier = this.tier();
        this.event = null;
        this._shake = 0;
        if (ev.key === 'storm') { g.weather = this._prevWeather === 'storm' ? 'rain' : (this._prevWeather || 'clear'); g.weatherTimer = 60 + Math.random() * 60; }
        for (const m of ev.mobs) { m.event = null; m.assault = false; }   // les survivants quittent le camp et redeviennent des créatures normales
        LM.ui.renderEvent(null);
        if (!won) { LM.ui.toast(LM.t('event.over'), ''); return; }
        // Récompense : pièces (attaque, tempête…) ou coffre spécial (invasion)
        if (ev.key === 'invasion') {
            const loot = g.rollChestLoot(3);
            LM.rewards.offer({ kind: 'invasion', title: LM.t('reward.invasion'), coins: loot.coins, items: loot.items, placement: 'special_chest' });
        } else {
            const squadEv = ev.key === 'raid' || ev.key === 'camp_raid';
            const coins = { raid: LM.RAID.coins, camp_raid: LM.RAID.coins + 20, attack: 30, storm: 25, quake: 20, cavein: 20 }[ev.key] + tier * (squadEv ? 20 : 15);
            const items = squadEv ? { bomb: 1 } : {};
            LM.rewards.offer({ kind: ev.key, title: LM.t('reward.event', { e: LM.t('event.' + ev.key) }), coins, items, placement: 'survival_bonus' });
        }
    },

    // ---------------- Récompense de survie (toutes les 2 minutes de vie) ----------------
    _survival(dt) {
        const g = LM.game;
        if (LM.rewards.current && LM.rewards.current.kind === 'survival') return;    // en attente : le compteur patiente
        this._survT += dt;
        if (this._survT < LM.DANGER.SURVIVAL_EVERY) return;
        this._survT = 0;
        g.stats.survivalRewards = (g.stats.survivalRewards || 0) + 1;
        LM.rewards.offer(this.survivalReward(g.stats.survivalRewards));
    },
    survivalLeft() { return Math.max(0, LM.DANGER.SURVIVAL_EVERY - this._survT); },
    // Tour à tour : pièces, minerais (de la couche la plus profonde atteinte), cristaux
    survivalReward(n) {
        const tier = this.tier(), g = LM.game, k = n % 3;
        const r = { kind: 'survival', title: LM.t('reward.survival', { m: Math.round(this.lifeTime() / 60) }), coins: 0, items: {}, placement: 'survival_bonus' };
        if (k === 1) r.coins = 40 + tier * 30 + Math.min(10, n) * 5;
        else if (k === 2) {
            const depth = -(g.stats.maxDepth || 0);
            const ores = LM.ORE_GEN.filter(o => depth <= o.maxY).map(o => { const b = LM.BLOCKS[LM.BLOCK_ID[o.block]]; return b.drop || b.key; });
            const ore = ores.length ? ores[Math.max(0, ores.length - 1 - Math.floor(Math.random() * 2))] : 'coal';
            const price = LM.ORES[ore].price;
            r.items[ore] = Math.max(2, Math.min(30, Math.round((60 + tier * 40) / price)));
        } else r.items.crystal = 2 + tier;
        return r;
    },
    lifeTime() { const L = LM.game.stats.life; return L ? L.t : 0; },
};
