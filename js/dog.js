// =============================================================
// LorenMine 2.5 — Les 6 étoiles et le chien fidèle
//  - 6 étoiles dorées sont cachées autour du camp (mêmes places pour tout le monde, de 25 à 100 blocs)
//  - on les ramasse en passant dessus ; elles apparaissent sur la mini-carte
//  - à la 6e, un chien rejoint le joueur : il le suit partout et attaque les créatures proches
//  - le chien peut être blessé ; s'il tombe, il revient seul au bout de 5 minutes,
//    ou tout de suite avec une pub récompensée (jamais imposée)
// Sauvegarde (mode Survival) : stats.stars = [indices ramassés], stats.dog = { alive, hp, backAt }
// =============================================================
window.LM = window.LM || {};

LM.DOG = { headColor: 0x8a5528, color: 0xb5793a, size: 0.62, shape: 'quad', glow: 0x1a1a1a, hp: 30, damage: 3, cooldown: 0.8, range: 9, speed: 5.5, reviveMs: 5 * 60 * 1000 };

LM.dog = {
    STARS: 6,

    init(scene) {
        this.scene = scene;
        this._stars = [];
        this.mesh = null;
        // Étoile à 5 branches en relief, dorée et lumineuse
        const sh = new THREE.Shape();
        for (let i = 0; i < 10; i++) {
            const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.22 : 0.5;
            if (i === 0) sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); else sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        this._starGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: false });
        this._starGeo.translate(0, 0, -0.07);
        this._starMat = new THREE.MeshBasicMaterial({ color: 0xffd23a });
        this._beamGeo = new THREE.CylinderGeometry(0.06, 0.18, 14, 6, 1, true);
        this._beamGeo.translate(0, 7, 0);
        this._beamMat = new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    },

    // Positions fixes des étoiles (graine du monde) : une par direction, à des distances croissantes
    starPositions() {
        if (this._pos) return this._pos;
        const W = LM.world, out = [];
        const dist = [26, 38, 52, 66, 82, 98];
        for (let i = 0; i < this.STARS; i++) {
            const a = i / this.STARS * Math.PI * 2 + W.hash2(i, 7, 4242) * 0.8;
            const d = dist[[0, 3, 1, 4, 2, 5][i]];        // distances mélangées : une étoile proche, une lointaine…
            const x = Math.floor(Math.cos(a) * d), z = Math.floor(Math.sin(a) * d);
            out.push({ i, x: x + 0.5, z: z + 0.5, bx: x, bz: z });
        }
        return (this._pos = out);
    },

    // Début de partie : étoiles restantes et chien
    start() {
        for (const s of this._stars) { this.scene.remove(s.mesh); this.scene.remove(s.beam); }
        this._stars = [];
        this._pos = null;
        this._removeDog();
        const g = LM.game;
        if (g.mode !== 'survival') return this._chip();
        if (!Array.isArray(g.stats.stars)) g.stats.stars = [];
        g.stats.stars = g.stats.stars.filter(i => i >= 0 && i < this.STARS);
        for (const p of this.starPositions()) {
            if (g.stats.stars.includes(p.i)) continue;
            const mesh = new THREE.Mesh(this._starGeo, this._starMat);
            const beam = new THREE.Mesh(this._beamGeo, this._beamMat);
            mesh.visible = beam.visible = false;
            this.scene.add(mesh); this.scene.add(beam);
            this._stars.push({ p, mesh, beam, y: null });
        }
        const d = g.stats.dog;
        if (d && !d.alive && d.backAt && Date.now() >= d.backAt) { d.alive = true; d.hp = LM.DOG.hp; }
        if (d && d.alive) this._spawnDog(false);
        this._chip();
    },

    update(dt) {
        const g = LM.game, P = LM.player.pos;
        if (g.mode !== 'survival') return;
        this._t = (this._t || 0) + dt;
        // Étoiles : posées au sol quand la zone est chargée, tournent et flottent
        for (let k = this._stars.length - 1; k >= 0; k--) {
            const s = this._stars[k];
            const dx = s.p.x - P.x, dz = s.p.z - P.z, d = Math.hypot(dx, dz);
            if (s.y === null) {
                if (d > 100 || !LM.world.isLoaded(s.p.x, s.p.z)) continue;
                s.y = LM.world.surfaceHeight(s.p.bx, s.p.bz) + 1;
                const top = LM.world.groundAt(s.p.x, s.p.z, s.y + 12);   // au-dessus d'un arbre ou d'une construction
                if (top !== null && top > s.y && top - s.y < 8) s.y = top;
            }
            const vis = d < 120;
            s.mesh.visible = s.beam.visible = vis;
            if (!vis) continue;
            s.mesh.position.set(s.p.x, s.y + 1 + Math.sin(this._t * 2 + k) * 0.15, s.p.z);
            s.mesh.rotation.y += dt * 2;
            s.beam.position.set(s.p.x, s.y, s.p.z);
            if (d < 1.6 && Math.abs(P.y + 0.8 - (s.y + 1)) < 2.4) this._collect(k);
        }
        // Retour du chien après 5 minutes
        const ds = g.stats.dog;
        if (ds && !ds.alive && ds.backAt && Date.now() >= ds.backAt) this.revive(false);
        this._dogTick(dt);
        this._chipT = (this._chipT || 0) - dt;
        if (this._chipT <= 0) { this._chipT = 0.5; this._chip(); }
    },

    _collect(k) {
        const g = LM.game, s = this._stars[k];
        this.scene.remove(s.mesh); this.scene.remove(s.beam);
        this._stars.splice(k, 1);
        g.stats.stars.push(s.p.i);
        const n = g.stats.stars.length;
        LM.audio.play('quest');
        if (LM.decor && LM.decor.puff) LM.decor.puff(s.p.x, s.y + 1, s.p.z, 12);
        LM.platform.track('star_found', { count: n });
        if (n >= this.STARS) {
            g.stats.dog = { alive: true, hp: LM.DOG.hp, backAt: 0 };
            this._spawnDog(true);
            LM.ui.toast(LM.t('dog.joined'), 'gold');
            LM.platform.track('dog_joined', {});
        } else LM.ui.toast(LM.t('dog.star', { n, t: this.STARS }), 'gold');
        this._chip();
        g._saveSoon();
    },

    // ---------------- Le chien ----------------
    _spawnDog(arrive) {
        this._removeDog();
        const parts = LM.entities._createBeastMesh(LM.DOG);
        parts.hpSprite.visible = false;
        const s = LM.DOG.size, collar = new THREE.Mesh(new THREE.BoxGeometry(s * 0.56, s * 0.14, s * 0.2), new THREE.MeshBasicMaterial({ color: 0xd8262b }));
        collar.position.set(0, s * 0.62, s * 0.74);      // collier rouge : on le distingue d'un loup
        parts.group.add(collar);
        const P = LM.player.pos;
        parts.group.position.set(P.x - 1.5, P.y, P.z + 1.5);
        this.scene.add(parts.group);
        this.mesh = Object.assign(parts, { cd: 0, walk: 0, hurtCd: 0, hp: (LM.game.stats.dog && LM.game.stats.dog.hp) || LM.DOG.hp, maxHp: LM.DOG.hp, regen: 0 });
        if (arrive) { parts.group.scale.setScalar(0.01); this._grow = 0; if (LM.decor && LM.decor.puff) LM.decor.puff(P.x, P.y, P.z, 20); }
    },
    _removeDog() {
        if (!this.mesh) return;
        this.scene.remove(this.mesh.group);
        this.mesh = null;
    },
    _dogTick(dt) {
        const d = this.mesh, g = LM.game, ds = g.stats.dog;
        if (!d || !ds || !ds.alive) return;
        const P = LM.player.pos, cp = d.group.position, D = LM.DOG;
        if (this._grow !== undefined) { this._grow = Math.min(1, this._grow + dt * 1.5); d.group.scale.setScalar(this._grow); if (this._grow >= 1) delete this._grow; }
        // Cible : la créature la plus proche du joueur ou du chien
        let target = null, best = D.range;
        for (const m of LM.entities.monsters) {
            if (m.dead) continue;
            const mp = m.group.position;
            const dd = Math.min(mp.distanceTo(cp), Math.hypot(mp.x - P.x, mp.z - P.z));
            if (dd < best && Math.abs(mp.y - P.y) < 5) { best = dd; target = m; }
        }
        let tx, tz;
        if (target) { tx = target.group.position.x; tz = target.group.position.z; }
        else { const ang = LM.player.yaw + Math.PI * 0.72; tx = P.x + Math.sin(ang) * 3; tz = P.z + Math.cos(ang) * 3; }   // un peu devant, sur le côté : on le voit
        const dx = tx - cp.x, dz = tz - cp.z, dist = Math.hypot(dx, dz);
        // Trop loin (téléportation du joueur, chute) : il le rejoint d'un bond
        if (Math.hypot(P.x - cp.x, P.z - cp.z) > 24 || Math.abs(P.y - cp.y) > 8) { cp.set(P.x - 1, P.y, P.z - 1); }
        const stop = target ? 1.2 : 0.4;
        let moving = false;
        if (dist > stop) {
            const sp = Math.min(dist - stop, D.speed * (target ? 1.15 : (dist > 5 ? 1.2 : 0.8)) * dt);
            cp.x += dx / dist * sp; cp.z += dz / dist * sp;
            moving = true;
            d.group.rotation.y = Math.atan2(dx, dz);
        }
        const gy = LM.world.groundAt(cp.x, cp.z, Math.floor(P.y + 2));
        if (gy !== null) cp.y += (gy - cp.y) * Math.min(1, dt * 12);
        // Pattes
        d.walk += dt * (moving ? 14 : 0);
        const sw = moving ? Math.sin(d.walk) * 0.6 : 0;
        d.armL.rotation.x = sw; d.legR.rotation.x = sw; d.armR.rotation.x = -sw; d.legL.rotation.x = -sw;
        // Combat : morsure, et coups reçus des créatures au contact
        d.cd -= dt; d.hurtCd -= dt;
        if (target && dist < 1.7) {
            if (d.cd <= 0) {
                d.cd = D.cooldown;
                d.group.position.y += 0.15;
                if (LM.entities.hitMonster(target, D.damage, cp)) g._onKill(target);
            }
            if (d.hurtCd <= 0) {
                d.hurtCd = 1.2;
                this.hurt(Math.max(1, Math.round((target.damage || 2) * (target.boss ? 0.8 : 0.5))));
            }
            d.regen = 0;
        } else {
            d.regen += dt;
            if (d.regen > 3 && d.hp < d.maxHp) { d.regen = 0; d.hp++; ds.hp = d.hp; }
        }
        // Barre de vie au-dessus du chien quand il est blessé
        d.hpSprite.visible = d.hp < d.maxHp;
        if (d.hpSprite.visible && d._hpShown !== d.hp) {
            d._hpShown = d.hp;
            const c = d.hpCanvas.getContext('2d');
            c.fillStyle = '#300'; c.fillRect(0, 0, 64, 8);
            c.fillStyle = '#5dd36b'; c.fillRect(0, 0, 64 * d.hp / d.maxHp, 8);
            d.hpTex.needsUpdate = true;
        }
    },
    hurt(n) {
        const d = this.mesh, g = LM.game;
        if (!d) return;
        d.hp = Math.max(0, d.hp - n);
        g.stats.dog.hp = d.hp;
        d.bodyMat.emissive.setHex(0x550000);
        setTimeout(() => d.bodyMat && d.bodyMat.emissive.setHex(0x110000), 150);
        if (d.hp <= 0) this._die();
    },
    _die() {
        const g = LM.game, ds = g.stats.dog;
        ds.alive = false; ds.hp = 0;
        ds.backAt = Date.now() + LM.DOG.reviveMs;
        const grp = this.mesh.group;
        grp.rotation.z = Math.PI / 2;            // le chien tombe
        if (LM.decor && LM.decor.puff) LM.decor.puff(grp.position.x, grp.position.y, grp.position.z, 10);
        setTimeout(() => { if (!g.stats.dog.alive) this._removeDog(); }, 1500);
        LM.audio.play('hurt');
        LM.platform.track('dog_down', {});
        // Proposition : attendre 5 min (gratuit) ou le relever tout de suite avec une pub
        LM.rewards.offer({ kind: 'dog', title: LM.t('dog.down'), dogRevive: true, placement: 'dog_revive' });
        g._saveSoon();
    },
    revive(now) {
        const g = LM.game, ds = g.stats.dog;
        if (!ds) return;
        ds.alive = true; ds.hp = LM.DOG.hp; ds.backAt = 0;
        this._spawnDog(true);
        LM.ui.toast(LM.t(now ? 'dog.revivedAd' : 'dog.back'), 'gold');
        if (LM.rewards.current && LM.rewards.current.kind === 'dog') LM.rewards._next();
        g._saveSoon();
    },

    // ---------------- Affichage ----------------
    _chip() {
        const el = document.getElementById('pet-chip');
        if (!el) return;
        const g = LM.game;
        if (g.mode !== 'survival') { el.hidden = true; return; }
        el.hidden = false;
        const ds = g.stats.dog;
        if (ds && ds.alive) el.textContent = LM.t('dog.chipHp', { hp: this.mesh ? this.mesh.hp : ds.hp, max: LM.DOG.hp });
        else if (ds && !ds.alive) {
            const s = Math.max(0, Math.ceil((ds.backAt - Date.now()) / 1000));
            el.textContent = LM.t('dog.chipDown', { t: Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') });
        } else el.textContent = LM.t('dog.chipStars', { n: (g.stats.stars || []).length, t: this.STARS });
        el.classList.toggle('dog', !!ds);
    },
    // Pour la mini-carte : étoiles restantes et chien
    minimapMarks() {
        return { stars: this._stars.map(s => s.p), dog: this.mesh && LM.game.stats.dog && LM.game.stats.dog.alive ? this.mesh.group.position : null };
    },
};
