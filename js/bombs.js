// ============================================================
// LorenMine — bombes lancées (bombe et dynamite)
// Une bombe part en arc depuis les yeux du joueur, rebondit sur les blocs,
// puis explose à la fin de sa mèche : dégâts aux créatures, au joueur s'il est trop près,
// et destruction des blocs selon leur dureté (LM.BOMBS).
// Les kamikazes du champ de bataille utilisent la même explosion.
// ============================================================
'use strict';

LM.bombs = {
    scene: null,
    list: [],              // bombes en vol
    fx: [],                // éclairs d'explosion (sphère qui grandit et disparaît)
    GRAVITY: 22,

    init(scene) {
        this.scene = scene;
        this._geo = {};
        this._mat = {};
        this._sparkMat = new THREE.MeshBasicMaterial({ color: 0xffc040 });
        this._flashGeo = new THREE.SphereGeometry(1, 12, 8);
        this._flashMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
        this.reset();
    },

    reset() {
        if (this.list) for (const b of this.list) this.scene.remove(b.group);
        if (this.fx) for (const f of this.fx) this.scene.remove(f.mesh);
        this.list = [];
        this.fx = [];
    },

    _body(key, cfg) {
        const k = 'b' + key;
        if (!this._geo[k]) this._geo[k] = new THREE.BoxGeometry(cfg.size, cfg.size, cfg.size);
        if (!this._mat[k]) this._mat[k] = new THREE.MeshLambertMaterial({ color: cfg.color });
        return new THREE.Mesh(this._geo[k], this._mat[k]);
    },

    // ---------------- Lancer ----------------
    // origin : position des yeux · dir : direction du regard (vecteur unitaire)
    throwBomb(key, origin, dir) {
        const cfg = LM.BOMBS[key];
        if (!cfg) return false;
        const group = new THREE.Group();
        group.add(this._body(key, cfg));
        const spark = new THREE.Mesh(this._sparkGeo || (this._sparkGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1)), this._sparkMat);
        spark.position.y = cfg.size * 0.8;
        group.add(spark);
        group.position.copy(origin).addScaledVector(dir, 0.7);
        this.scene.add(group);
        this.list.push({
            group, spark, key, cfg,
            vel: dir.clone().multiplyScalar(cfg.throw).add(new THREE.Vector3(0, 2.4, 0)),
            fuse: cfg.fuse, spin: Math.random() * 6,
        });
        LM.audio.play('throwBomb');
        return true;
    },

    // ---------------- Boucle ----------------
    update(dt) {
        const W = LM.world;
        for (let i = this.list.length - 1; i >= 0; i--) {
            const b = this.list[i];
            const p = b.group.position;
            b.vel.y -= this.GRAVITY * dt;
            // Déplacement axe par axe : la bombe rebondit sur les blocs au lieu de les traverser
            for (const ax of ['x', 'y', 'z']) {
                const step = b.vel[ax] * dt;
                if (!step) continue;
                const nx = p.x + (ax === 'x' ? step : 0), ny = p.y + (ax === 'y' ? step : 0), nz = p.z + (ax === 'z' ? step : 0);
                if (W.isSolid(nx, ny, nz)) {
                    b.vel[ax] *= -0.32;
                    if (ax === 'y') { b.vel.x *= 0.7; b.vel.z *= 0.7; }     // amortie au sol
                } else p[ax] += step;
            }
            b.spin += dt * 5;
            b.group.rotation.set(b.spin * 0.7, b.spin, 0);
            b.fuse -= dt;
            b.spark.visible = (b.fuse * 8) % 1 > 0.4;                      // mèche qui clignote de plus en plus vite
            b.spark.scale.setScalar(1 + (1 - b.fuse / b.cfg.fuse) * 1.5);
            if (p.y < LM.CFG.Y_MIN - 5) { this.scene.remove(b.group); this.list.splice(i, 1); continue; }
            if (b.fuse <= 0) {
                this.scene.remove(b.group);
                this.list.splice(i, 1);
                this.explode(p.x, p.y, p.z, b.cfg, 'player');
            }
        }
        for (let i = this.fx.length - 1; i >= 0; i--) {
            const f = this.fx[i];
            f.t += dt;
            const k = f.t / f.dur;
            if (k >= 1) { this.scene.remove(f.mesh); f.mesh.material.dispose(); this.fx.splice(i, 1); continue; }
            f.mesh.scale.setScalar(f.r * (0.35 + k * 0.9));
            f.mesh.material.opacity = 0.8 * (1 - k);
        }
    },

    // ---------------- Explosion ----------------
    // cfg : { damage, radius, dig, maxHard } · from : 'player' (bombe lancée) ou 'mob' (kamikaze)
    explode(x, y, z, cfg, from) {
        const g = LM.game;
        this._flash(x, y, z, cfg.radius);
        LM.audio.play('boom');
        if (LM.danger) { LM.danger._shake = Math.max(LM.danger._shake || 0, 0.5); LM.danger._shakeAmp = 0.18; }
        if (g && g._particles) g._particles(LM.BLOCK_ID.lava);
        this._hitMonsters(x, y, z, cfg, from);
        this._hitPlayer(x, y, z, cfg, from);
        this._digBlocks(x, y, z, cfg);
    },

    _flash(x, y, z, r) {
        const mesh = new THREE.Mesh(this._flashGeo, this._flashMat.clone());
        mesh.position.set(x, y, z);
        this.scene.add(mesh);
        this.fx.push({ mesh, t: 0, dur: 0.45, r });
    },

    _hitMonsters(x, y, z, cfg, from) {
        const g = LM.game, E = LM.entities;
        // Un kamikaze ne blesse pas les autres tueurs : seules les bombes du joueur touchent les créatures
        if (from === 'mob') return;
        for (const m of E.monsters.slice()) {
            if (m.dead) continue;
            const p = m.group.position, s = LM.MONSTERS[m.type].size;
            const d = Math.hypot(p.x - x, p.y + s - y, p.z - z);
            if (d > cfg.radius) continue;
            const dmg = Math.max(1, Math.round(cfg.damage * (1 - d / cfg.radius)));
            g._floatText('-' + dmg, 'hit');
            if (E.hitMonster(m, dmg, { x, y, z })) g._onKill(m);
        }
        for (const a of E.animals.slice()) {
            if (a.remove) continue;
            const p = a.group.position;
            const d = Math.hypot(p.x - x, p.y - y, p.z - z);
            if (d > cfg.radius) continue;
            const dmg = Math.max(1, Math.round(cfg.damage * (1 - d / cfg.radius)));
            if (E.hitAnimal(a, dmg, { x, y, z })) g._onAnimalKill(a);
        }
        if (g._updateBossBar) g._updateBossBar();
    },

    _hitPlayer(x, y, z, cfg, from) {
        const g = LM.game, P = LM.player.pos;
        const d = Math.hypot(P.x - x, P.y + 0.9 - y, P.z - z);
        if (d > cfg.radius) return;
        // Sa propre bombe fait moitié moins mal : on peut miner au pied du mur sans se tuer
        const k = from === 'player' ? 0.5 : 1;
        const dmg = Math.max(1, Math.round(cfg.damage * (1 - d / cfg.radius) * k));
        g.hurt(dmg, 'bomb');
    },

    // Destruction des blocs : seulement ceux assez tendres ; un minerai résiste si la pioche est trop faible
    _digBlocks(x, y, z, cfg) {
        const g = LM.game, W = LM.world, R = Math.ceil(cfg.dig);
        const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
        const pickTier = g.mode === 'survival' ? g.currentPickaxe().tier : 99;
        const keep = new Set([LM.BLOCK_ID.bedrock, LM.BLOCK_ID.trader, LM.BLOCK_ID.lava, LM.BLOCK_ID.chest, LM.BLOCK_ID.relic]);
        let broken = 0;
        for (let dx = -R; dx <= R; dx++) for (let dy = -R; dy <= R; dy++) for (let dz = -R; dz <= R; dz++) {
            const d = Math.hypot(dx, dy, dz);
            if (d > cfg.dig) continue;
            const bx = cx + dx, by = cy + dy, bz = cz + dz;
            const id = W.get(bx, by, bz);
            if (!id || keep.has(id)) continue;
            const def = LM.BLOCKS[id];
            if (!def || def.hard === Infinity || def.hard > cfg.maxHard) continue;
            if (def.ore && def.tier > pickTier) continue;                 // le minerai tient bon sans la bonne pioche
            if (def.ore) g._break({ x: bx, y: by, z: bz, id }, def);      // minerai : butin, Mineraidex et quêtes normaux
            else if (W.set(bx, by, bz, 0)) { if (g.mode === 'creative') { const back = def.door || def.stairs ? def.drop : def.key; if (back && LM.BLOCK_ID[back]) g.addItem(back, 1); } else g.stats.mined++; }
            broken++;
        }
        if (broken) { g._worldDirty = true; g._refreshHud(); g._saveSoon(); }
    },
};
