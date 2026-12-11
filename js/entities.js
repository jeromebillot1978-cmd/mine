// ============================================================
// LorenMine — monstres, animaux et flèches
// Positions en coordonnées du monde (ils peuvent changer de zone),
// gravité simple, géométries partagées et libérées proprement.
// ============================================================
'use strict';

LM.entities = {
    scene: null,
    monsters: [],
    animals: [],
    npcs: [],
    arrows: [],
    bolts: [],              // 3.5 : carreaux tirés par les tireurs (ils visent le joueur)
    allies: [],             // 3.8 : soldats alliés du champ de bataille
    maxMonsters: 8,
    maxAnimals: 12,
    _geo: {},
    _mat: {},
    _spawnTimer: 3,
    _animalTimer: 2,
    _tmp: null,

    init(scene) {
        this.scene = scene;
        this._tmp = new THREE.Vector3();
        this._arrowGeo = new THREE.BoxGeometry(0.06, 0.06, 0.6);
        this._arrowMat = new THREE.MeshLambertMaterial({ color: 0xdddddd });
        this._boltMat = new THREE.MeshBasicMaterial({ color: 0xffc860 });
    },

    clear() {
        for (const m of this.monsters) this._removeMonster(m);
        for (const a of this.animals) this.scene.remove(a.group);
        for (const p of this.arrows) this.scene.remove(p.mesh);
        for (const p of this.bolts) this.scene.remove(p.mesh);
        for (const a of this.allies) this.scene.remove(a.group);
        for (const n of this.npcs) this.scene.remove(n.group);
        this.npcs = [];
        this.monsters = []; this.animals = []; this.arrows = []; this.bolts = []; this.allies = [];
    },

    _box(w, h, d) {
        const k = w + ',' + h + ',' + d;
        if (!this._geo[k]) this._geo[k] = new THREE.BoxGeometry(w, h, d);
        return this._geo[k];
    },
    _lambert(color) {
        if (!this._mat[color]) this._mat[color] = new THREE.MeshLambertMaterial({ color });
        return this._mat[color];
    },

    // ---------------- Sol sous une entité ----------------
    _ground(x, y, z) {
        const g = LM.world.groundAt(x, z, Math.floor(y + 1.2));
        return g;
    },
    _free(x, y, z) {
        return !LM.world.isSolid(x, y, z) && !LM.world.isSolid(x, y + 1, z);
    },

    // ================= MONSTRES =================
    _createMonsterMesh(type) {
        const t = LM.MONSTERS[type];
        if (t.shape === 'quad' || t.shape === 'scorpion' || t.shape === 'spider') return this._createBeastMesh(t);
        if (t.shape === 'bat') return this._createBatMesh(t);
        const s = t.size;
        const group = new THREE.Group();
        const bodyMat = new THREE.MeshLambertMaterial({ color: t.color, emissive: 0x110000 });
        const body = new THREE.Mesh(this._box(s * 0.9, s * 1.1, s * 0.7), bodyMat);
        body.position.y = s * 0.9;
        group.add(body);
        const head = new THREE.Mesh(this._box(s * 0.7, s * 0.7, s * 0.7), this._lambert(t.color));
        head.position.y = s * 1.75;
        group.add(head);
        const eyeMat = this._eyeMat(t);
        const eyeGeo = this._box(s * 0.15, s * 0.15, s * 0.05);
        for (const sx of [-1, 1]) {
            const eye = new THREE.Mesh(eyeGeo, eyeMat);
            eye.position.set(sx * s * 0.18, s * 1.85, s * 0.36);
            group.add(eye);
        }
        const armGeo = this._box(s * 0.25, s * 0.7, s * 0.25);
        const armL = new THREE.Mesh(armGeo, this._lambert(t.color));
        armL.position.set(-s * 0.55, s * 1.0, 0);
        const armR = new THREE.Mesh(armGeo, this._lambert(t.color));
        armR.position.set(s * 0.55, s * 1.0, 0);
        group.add(armL, armR);
        const legGeo = this._box(s * 0.28, s * 0.45, s * 0.28);
        const legL = new THREE.Mesh(legGeo, this._lambert(t.color));
        legL.position.set(-s * 0.2, s * 0.22, 0);
        const legR = new THREE.Mesh(legGeo, this._lambert(t.color));
        legR.position.set(s * 0.2, s * 0.22, 0);
        group.add(legL, legR);
        if (t.glow && !t.arm) {     // golem corrompu, rampant : veines lumineuses
            const vein = new THREE.Mesh(this._box(s * 0.95, s * 0.12, s * 0.75), this._basic(t.glow));
            vein.position.y = s * 1.05; group.add(vein);
        }
        // 3.5 — Tueurs : casque, plastron sombre et arme tenue dans la main droite
        if (t.helmet) {
            const helm = new THREE.Mesh(this._box(s * 0.78, s * 0.3, s * 0.78), this._lambert(t.helmet));
            helm.position.y = s * 2.0; group.add(helm);
            const visor = new THREE.Mesh(this._box(s * 0.8, s * 0.1, s * 0.06), this._basic(0x14110f));
            visor.position.set(0, s * 1.92, s * 0.37); group.add(visor);
        }
        if (t.arm) this._addArm(armR, t, s);
        const shadow = this._shadow(group, s);
        return Object.assign({ group, body, bodyMat, armL, armR, legL, legR, shadow }, this._hpBar(group, s * 2.4));
    },
    // Arme tenue : elle est accrochée au bras droit, donc elle suit son animation
    _addArm(armR, t, s) {
        const hold = new THREE.Group();
        hold.position.set(0, -s * 0.35, s * 0.1);
        if (t.arm === 'sword') {
            const blade = new THREE.Mesh(this._box(s * 0.09, s * 0.95, s * 0.09), this._lambert(0xd8d8d0));
            blade.position.y = -s * 0.45; blade.rotation.x = -1.2; hold.add(blade);
            const guard = new THREE.Mesh(this._box(s * 0.32, s * 0.08, s * 0.1), this._lambert(0x6b4a2b));
            hold.add(guard);
        } else if (t.arm === 'hammer') {
            const shaft = new THREE.Mesh(this._box(s * 0.09, s * 0.8, s * 0.09), this._lambert(0x6b4a2b));
            shaft.position.y = -s * 0.35; shaft.rotation.x = -1.2; hold.add(shaft);
            const head = new THREE.Mesh(this._box(s * 0.36, s * 0.26, s * 0.3), this._lambert(0x7a7a84));
            head.position.set(0, -s * 0.72, -s * 0.3); hold.add(head);
        } else if (t.arm === 'crossbow') {
            const stock = new THREE.Mesh(this._box(s * 0.1, s * 0.12, s * 0.7), this._lambert(0x6b4a2b));
            stock.position.z = -s * 0.25; hold.add(stock);
            const arms = new THREE.Mesh(this._box(s * 0.7, s * 0.08, s * 0.08), this._lambert(0x4a4a52));
            arms.position.z = -s * 0.5; hold.add(arms);
        } else if (t.arm === 'bomb') {
            const b = new THREE.Mesh(this._box(s * 0.34, s * 0.34, s * 0.34), this._lambert(0x2f2f33));
            b.position.y = -s * 0.4; hold.add(b);
            const spark = new THREE.Mesh(this._box(s * 0.1, s * 0.1, s * 0.1), this._basic(0xffb020));
            spark.position.y = -s * 0.2; hold.add(spark);
        }
        armR.add(hold);
    },
    // ================= 3.8 : SOLDATS ALLIÉS =================
    spawnAlly(x, y, z) {
        const A = LM.ALLY, s = A.size, group = new THREE.Group();
        const bodyMat = new THREE.MeshLambertMaterial({ color: A.color, emissive: 0x001018 });
        const body = new THREE.Mesh(this._box(s * 0.9, s * 1.1, s * 0.7), bodyMat);
        body.position.y = s * 0.9; group.add(body);
        const head = new THREE.Mesh(this._box(s * 0.7, s * 0.7, s * 0.7), this._lambert(0xc49a6c));
        head.position.y = s * 1.75; group.add(head);
        const helm = new THREE.Mesh(this._box(s * 0.8, s * 0.32, s * 0.8), this._lambert(A.helmet));
        helm.position.y = s * 2.02; group.add(helm);
        const plume = new THREE.Mesh(this._box(s * 0.12, s * 0.26, s * 0.4), this._basic(0x2f6fd0));
        plume.position.y = s * 2.3; group.add(plume);                     // plumet bleu : on reconnaît les siens de loin
        const armGeo = this._box(s * 0.25, s * 0.7, s * 0.25);
        const armL = new THREE.Mesh(armGeo, this._lambert(A.color)); armL.position.set(-s * 0.55, s * 1.0, 0);
        const armR = new THREE.Mesh(armGeo, this._lambert(A.color)); armR.position.set(s * 0.55, s * 1.0, 0);
        group.add(armL, armR);
        const legGeo = this._box(s * 0.28, s * 0.45, s * 0.28);
        const legL = new THREE.Mesh(legGeo, this._lambert(0x2b3345)); legL.position.set(-s * 0.2, s * 0.22, 0);
        const legR = new THREE.Mesh(legGeo, this._lambert(0x2b3345)); legR.position.set(s * 0.2, s * 0.22, 0);
        group.add(legL, legR);
        this._addArm(armR, { arm: 'sword' }, s);
        const shield = new THREE.Mesh(this._box(s * 0.12, s * 0.75, s * 0.6), this._lambert(0x6e2626));
        shield.position.set(-s * 0.72, s * 1.0, s * 0.1); group.add(shield);
        this._shadow(group, s);
        group.position.set(x, y, z);
        this.scene.add(group);
        const a = Object.assign({
            group, body, bodyMat, armL, armR, legL, legR, isAlly: true,
            hp: A.hp, maxHp: A.hp, speed: A.speed, damage: A.damage,
            vy: 0, attackCd: 1, walk: 0, hitFlash: 0, dead: false, deathTimer: 0, spawnT: 0.45,
        }, this._hpBar(group, s * 2.5));
        this._updateHp(a);
        this.allies.push(a);
        return a;
    },

    hitAlly(a, damage) {
        if (a.dead) return false;
        a.hp -= damage;
        a.hitFlash = 0.15;
        this._updateHp(a);
        if (a.hp <= 0) { a.dead = true; a.deathTimer = 0.9; a.hpSprite.visible = false; return true; }
        return false;
    },

    // Ennemi le plus proche d'un point (les alliés ne frappent que les créatures hostiles)
    nearestFoe(x, z, max) {
        let best = null, bd = max;
        for (const m of this.monsters) {
            if (m.dead) continue;
            const p = m.group.position, d = Math.hypot(p.x - x, p.z - z);
            if (d < bd) { bd = d; best = m; }
        }
        return best;
    },

    _updateAllies(dt, ctx) {
        const P = ctx.player.pos, A = LM.ALLY;
        for (let i = this.allies.length - 1; i >= 0; i--) {
            const a = this.allies[i], p = a.group.position;
            if (a.dead) {
                a.deathTimer -= dt;
                a.group.rotation.z += dt * 3;
                p.y -= dt * 0.6;
                if (a.deathTimer <= 0) { this.scene.remove(a.group); a.bodyMat.dispose(); a.hpTex.dispose(); a.hpMat.dispose(); this.allies.splice(i, 1); }
                continue;
            }
            if (a.remove || Math.hypot(P.x - p.x, P.z - p.z) > 90) { this.scene.remove(a.group); this.allies.splice(i, 1); continue; }
            if (a.hitFlash > 0) { a.hitFlash -= dt; a.bodyMat.emissive.setHex(a.hitFlash > 0 ? 0xff0000 : 0x001018); }
            a.attackCd -= dt;
            const foe = this.nearestFoe(p.x, p.z, 26);
            let mx = 0, mz = 0;
            if (foe) {
                const fp = foe.group.position, dx = fp.x - p.x, dz = fp.z - p.z, d = Math.hypot(dx, dz);
                if (d > A.range) { mx = dx / (d || 1); mz = dz / (d || 1); }
                else if (a.attackCd <= 0 && Math.abs(fp.y - p.y) < 2.2) {
                    a.attackCd = A.cooldown;
                    a.armR.rotation.x = -1.5;
                    LM.audio.play('hit');
                    if (this.hitMonster(foe, a.damage, p)) LM.game._onKill(foe);
                }
            } else {                                        // sans ennemi : il reste près du joueur
                const dx = P.x - p.x, dz = P.z - p.z, d = Math.hypot(dx, dz);
                if (d > A.guard) { mx = dx / d; mz = dz / d; }
            }
            for (const o of this.allies) {                  // les soldats ne se marchent pas dessus
                if (o === a || o.dead) continue;
                const ox = p.x - o.group.position.x, oz = p.z - o.group.position.z, od = ox * ox + oz * oz;
                if (od < 0.9 && od > 1e-6) { const l = Math.sqrt(od); mx += ox / l * 0.6; mz += oz / l * 0.6; }
            }
            if (mx || mz) {
                const moved = this._move(a, mx * a.speed * dt, mz * a.speed * dt, dt);
                if (!moved && a.onGround) a.vy = 7.5;
                a.group.rotation.y = Math.atan2(mx, mz);
                a.walk += dt * 9;
                a.armL.rotation.x = Math.sin(a.walk) * 0.6;
                if (a.attackCd < A.cooldown * 0.7) a.armR.rotation.x = -Math.sin(a.walk) * 0.6;
                a.legL.rotation.x = -Math.sin(a.walk) * 0.5;
                a.legR.rotation.x = Math.sin(a.walk) * 0.5;
            }
            this._gravity(a, dt);
        }
    },

    // 3.11 — Ombre portée : une tache sombre sous la créature. Elle ancre le personnage au sol
    // et c'est souvent elle qu'on voit en premier dans l'herbe haute ou la nuit.
    _shadow(group, size) {
        if (!this._shadowGeo) {
            this._shadowGeo = new THREE.CircleGeometry(0.5, 12);
            this._shadowGeo.rotateX(-Math.PI / 2);
            this._shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false });
        }
        const sh = new THREE.Mesh(this._shadowGeo, this._shadowMat);
        sh.position.y = 0.04;
        sh.scale.setScalar(size * 1.9);
        sh.renderOrder = -1;
        group.add(sh);
        return sh;
    },

    _basic(color) {
        const k = 'b' + color;
        return this._mat[k] || (this._mat[k] = new THREE.MeshBasicMaterial({ color }));
    },
    _eyeMat(t) { return this._basic(t.glow || 0xff2020); },
    _hpBar(group, y) {
        const hpCanvas = document.createElement('canvas');
        hpCanvas.width = 64; hpCanvas.height = 8;
        const hpTex = new THREE.CanvasTexture(hpCanvas);
        const hpMat = new THREE.SpriteMaterial({ map: hpTex, depthTest: false });
        const hpSprite = new THREE.Sprite(hpMat);
        hpSprite.position.y = y;
        hpSprite.scale.set(1, 0.125, 1);
        hpSprite.visible = false;
        group.add(hpSprite);
        return { hpSprite, hpCanvas, hpTex, hpMat };
    },
    // 2.3 — Quadrupèdes : loup, scorpion (pinces + queue), araignée (8 pattes)
    // armL/armR/legL/legR = pattes animées par la boucle commune
    _createBeastMesh(t) {
        const s = t.size, group = new THREE.Group();
        const bodyMat = new THREE.MeshLambertMaterial({ color: t.color, emissive: 0x110000 });
        const dark = this._lambert(t.headColor || (t.shape === 'quad' ? 0x4a4a4a : t.color));
        const spider = t.shape === 'spider', scorp = t.shape === 'scorpion';
        const bw = spider ? s * 1.0 : s * 0.7, bl = spider ? s * 1.1 : s * 1.3, bh = spider ? s * 0.55 : s * 0.55;
        const body = new THREE.Mesh(this._box(bw, bh, bl), bodyMat);
        body.position.y = s * (spider ? 0.55 : 0.6);
        group.add(body);
        const head = new THREE.Mesh(this._box(s * 0.5, s * 0.45, s * 0.5), dark);
        head.position.set(0, s * (spider ? 0.55 : 0.75), bl / 2 + s * 0.2);
        group.add(head);
        if (t.shape === 'quad') {       // museau et oreilles du loup
            const snout = new THREE.Mesh(this._box(s * 0.25, s * 0.2, s * 0.3), dark); snout.position.set(0, s * 0.68, bl / 2 + s * 0.55); group.add(snout);
            for (const sx of [-1, 1]) { const ear = new THREE.Mesh(this._box(s * 0.12, s * 0.2, s * 0.08), dark); ear.position.set(sx * s * 0.16, s * 1.05, bl / 2 + s * 0.15); group.add(ear); }
            const tail = new THREE.Mesh(this._box(s * 0.14, s * 0.14, s * 0.5), dark); tail.position.set(0, s * 0.75, -bl / 2 - s * 0.2); tail.rotation.x = 0.5; group.add(tail);
        }
        if (scorp) {                     // pinces et queue recourbée avec dard
            for (const sx of [-1, 1]) { const cl = new THREE.Mesh(this._box(s * 0.28, s * 0.18, s * 0.4), dark); cl.position.set(sx * s * 0.4, s * 0.45, bl / 2 + s * 0.45); group.add(cl); }
            let y = s * 0.8, z = -bl / 2;
            for (let i = 0; i < 4; i++) { const seg = new THREE.Mesh(this._box(s * 0.2, s * 0.2, s * 0.22), dark); y += s * 0.2; z -= i < 2 ? s * 0.12 : -s * 0.1; seg.position.set(0, y, z); group.add(seg); }
            const sting = new THREE.Mesh(this._box(s * 0.12, s * 0.22, s * 0.12), this._basic(0xffd040)); sting.position.set(0, y + s * 0.12, z + s * 0.18); group.add(sting);
        }
        const eyeMat = this._eyeMat(t), eyeGeo = this._box(s * 0.1, s * 0.1, s * 0.04);
        for (const sx of (spider ? [-1.5, -0.5, 0.5, 1.5] : [-1, 1])) {
            const eye = new THREE.Mesh(eyeGeo, eyeMat);
            eye.position.set(sx * s * 0.11, s * (spider ? 0.62 : 0.82), bl / 2 + s * 0.46);
            group.add(eye);
        }
        const legs = [];
        const legGeo = spider ? this._box(s * 0.09, s * 0.65, s * 0.09) : this._box(s * 0.16, s * 0.42, s * 0.16);
        const rows = spider ? [-0.38, -0.13, 0.13, 0.38] : [-0.35, 0.35];
        for (const rz of rows) for (const sx of [-1, 1]) {
            const pivot = new THREE.Group();
            pivot.position.set(sx * bw * 0.5, spider ? s * 0.6 : s * 0.42, rz * bl);
            const leg = new THREE.Mesh(legGeo, dark);
            if (spider) { leg.position.set(sx * s * 0.25, -s * 0.15, 0); leg.rotation.z = sx * 0.9; }
            else leg.position.y = -s * 0.21;
            pivot.add(leg);
            group.add(pivot);
            legs.push(pivot);
        }
        // Les 4 groupes de pattes animés par la boucle (les araignées en ont 8 : 2 par groupe)
        const grp = (i) => { const g = { rotation: { _x: 0, get x() { return this._x; }, set x(v) { this._x = v; for (const l of g.list) l.rotation.x = v; } }, list: [] }; return g; };
        const A = grp(), Bg = grp(), Cg = grp(), D = grp();
        legs.forEach((l, i) => [A, Bg, Cg, D][i % 4].list.push(l));
        return Object.assign({ group, body, bodyMat, armL: A, armR: Bg, legL: Cg, legR: D }, this._hpBar(group, s * 1.5));
    },
    // Chauve-souris : corps, oreilles et deux ailes qui battent (armL / armR)
    _createBatMesh(t) {
        const s = t.size, group = new THREE.Group();
        const bodyMat = new THREE.MeshLambertMaterial({ color: t.color, emissive: 0x110000 });
        const body = new THREE.Mesh(this._box(s * 0.45, s * 0.5, s * 0.4), bodyMat);
        group.add(body);
        for (const sx of [-1, 1]) { const ear = new THREE.Mesh(this._box(s * 0.1, s * 0.2, s * 0.06), this._lambert(t.color)); ear.position.set(sx * s * 0.13, s * 0.33, 0); group.add(ear); }
        const eyeGeo = this._box(s * 0.09, s * 0.09, s * 0.04);
        for (const sx of [-1, 1]) { const e = new THREE.Mesh(eyeGeo, this._eyeMat(t)); e.position.set(sx * s * 0.1, s * 0.08, s * 0.21); group.add(e); }
        const wing = (sx) => {
            const pivot = new THREE.Group(); pivot.position.set(sx * s * 0.22, s * 0.1, 0);
            const w = new THREE.Mesh(this._box(s * 0.9, s * 0.05, s * 0.5), this._lambert(0x2a2030)); w.position.x = sx * s * 0.45;
            pivot.add(w); group.add(pivot);
            return { rotation: { set x(v) { pivot.rotation.z = sx * v * 1.4; }, get x() { return pivot.rotation.z * sx / 1.4; } } };
        };
        const dummy = { rotation: { x: 0 } };
        return Object.assign({ group, body, bodyMat, armL: wing(-1), armR: wing(1), legL: dummy, legR: dummy }, this._hpBar(group, s * 0.8));
    },

    _updateHp(m) {
        const ctx = m.hpCanvas.getContext('2d');
        ctx.clearRect(0, 0, 64, 8);
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(0, 0, 64, 8);
        const pct = Math.max(0, m.hp / m.maxHp);
        ctx.fillStyle = pct > 0.5 ? '#4CAF50' : pct > 0.25 ? '#FF9800' : '#F44336';
        ctx.fillRect(1, 1, 62 * pct, 6);
        m.hpTex.needsUpdate = true;
        m.hpSprite.visible = pct < 1;
    },

    spawnMonster(type, x, y, z, opts) {
        const t = LM.MONSTERS[type];
        const mesh = this._createMonsterMesh(type);
        mesh.group.position.set(x, y, z);
        const boss = opts && opts.boss;
        if (boss) mesh.group.scale.setScalar(opts.scale || 2);
        mesh.baseScale = mesh.group.scale.x;        // 3.11 : repère pour les effets d'apparition et de mort
        if (boss && opts.tint) mesh.bodyMat.color.setHex(opts.tint);
        this.scene.add(mesh.group);
        const hp = boss ? opts.hp : t.hp;
        const m = Object.assign(mesh, {
            type, boss: !!boss, bossKey: boss ? opts.key : null,
            persist: !!(opts && opts.persist), fly: !!t.fly, event: (opts && opts.event) || null,
            assault: !!(opts && opts.assault),      // 3.5 : assaillant du camp — le refuge ne le repousse pas
            hp, maxHp: hp, damage: boss ? opts.damage : t.damage, speed: boss ? opts.speed : t.speed,
            vy: 0, attackCd: 1, walk: 0, hitFlash: 0, dead: false, deathTimer: 0,
            wander: new THREE.Vector2(), wanderTimer: 0, soundTimer: 3 + Math.random() * 6,
        });
        this._updateHp(m);
        this.monsters.push(m);
        return m;
    },

    spawnCompanion() {
        if (this.companion) return this.companion;
        const mesh = this._createMonsterMesh('golem');
        mesh.group.scale.setScalar(LM.COMPANION.scale);
        mesh.bodyMat.color.setHex(0x3fbf6a);            // golem vert : compagnon
        mesh.hpSprite.visible = false;
        this.scene.add(mesh.group);
        const P = LM.player.pos;
        mesh.group.position.set(P.x, P.y, P.z);
        this.companion = mesh;
        return mesh;
    },

    _removeMonster(m) {
        this.scene.remove(m.group);
        m.bodyMat.dispose();
        m.hpTex.dispose();
        m.hpMat.dispose();
    },

    _pickMonsterType(nightCount) {
        const types = Object.keys(LM.MONSTERS).filter(k => !LM.MONSTERS[k].fromNight || nightCount >= LM.MONSTERS[k].fromNight);
        let total = 0;
        for (const k of types) total += LM.MONSTERS[k].weight;
        let r = Math.random() * total;
        for (const k of types) { r -= LM.MONSTERS[k].weight; if (r <= 0) return k; }
        return types[0];
    },

    // ================= ANIMAUX =================
    spawnAnimal(type, x, y, z) {
        const t = LM.ANIMALS[type];
        const s = t.size;
        const group = new THREE.Group();
        const body = new THREE.Mesh(this._box(s * 1.4, s * 0.8, s * 0.8), this._lambert(t.body));
        body.position.y = s * 0.85;
        group.add(body);
        const head = new THREE.Mesh(this._box(s * 0.6, s * 0.6, s * 0.6), this._lambert(t.head));
        head.position.set(s * 0.85, s * 1.1, 0);
        group.add(head);
        const legs = [];
        const legGeo = this._box(s * 0.2, s * 0.5, s * 0.2);
        for (const [lx, lz] of [[-0.5, -0.3], [-0.5, 0.3], [0.5, -0.3], [0.5, 0.3]]) {
            const leg = new THREE.Mesh(legGeo, this._lambert(t.head));
            leg.position.set(lx * s, s * 0.25, lz * s);
            group.add(leg);
            legs.push(leg);
        }
        group.position.set(x, y, z);
        this.scene.add(group);
        const a = { group, legs, type, isAnimal: true, hp: t.hp, vy: 0, dir: new THREE.Vector2(), timer: 1 + Math.random() * 3, walking: false, walk: 0, soundTimer: 6 + Math.random() * 12 };
        this.animals.push(a);
        return a;
    },

    // Mouvement commun avec gravité et montée d'un bloc
    _move(e, dx, dz, dt) {
        const p = e.group.position;
        const nx = p.x + dx, nz = p.z + dz;
        if (!LM.world.isLoaded(nx, nz)) return false;
        // 2.3.2 : le camp est un refuge — une créature ne peut pas y entrer (elle peut seulement en sortir)
        if (!e.isAnimal && !e.isCompanion && !e.assault && LM.MONSTERS[e.type] && this._safe && this._safe(nx, nz) && !this._safe(p.x, p.z)) return false;
        const fy = Math.floor(p.y + 0.01);
        if (this._free(nx, fy, nz)) { p.x = nx; p.z = nz; return true; }
        if (e.onGround && this._free(nx, fy + 1, nz) && this._free(p.x, fy + 1, p.z)) { p.x = nx; p.z = nz; p.y = fy + 1; return true; }
        return false;
    },
    _gravity(e, dt) {
        const p = e.group.position;
        e.vy = Math.max(-30, e.vy - 25 * dt);
        const ny = p.y + e.vy * dt;
        if (LM.world.isSolid(p.x, ny, p.z)) {
            p.y = Math.floor(ny) + 1;
            e.vy = 0;
            e.onGround = true;
        } else {
            p.y = ny;
            e.onGround = false;
        }
        if (p.y < LM.CFG.Y_MIN - 5) e.remove = true;
    },

    // ================= MISE À JOUR =================
    update(dt, ctx) {
        this._updateNpcs(dt, ctx);
        // ctx : { player, isNight, nightCount, survival, damageEnabled, safe(x,z) }
        const P = ctx.player.pos;
        this._safe = ctx.safe;
        const playerSafe = ctx.safe(P.x, P.z);
        this._spawnMonsters(dt, ctx);
        this._spawnAnimals(dt, ctx);

        for (let i = this.monsters.length - 1; i >= 0; i--) {
            const m = this.monsters[i];
            const p = m.group.position;
            if (m.dead) {
                m.deathTimer -= dt;
                const k = Math.max(0, m.deathTimer / 0.8);
                m.group.rotation.z += dt * 4.2;
                p.y -= dt * 0.9;
                m.group.scale.setScalar((m.baseScale || 1) * (0.3 + k * 0.7));   // elle s'affaisse et rétrécit
                if (m.bodyMat) { m.bodyMat.emissive.setHex(0x661100); m.bodyMat.opacity = k; m.bodyMat.transparent = true; }
                if (m.deathTimer <= 0) { this._removeMonster(m); this.monsters.splice(i, 1); }
                continue;
            }
            // Apparition : elle sort du sol en grandissant
            if (m.spawnT > 0) {
                m.spawnT -= dt;
                const k = Math.max(0, m.spawnT / 0.45);
                m.group.scale.setScalar((m.baseScale || 1) * (1 - k * 0.55));
            }
            const dx = P.x - p.x, dz = P.z - p.z, dy = P.y - p.y;
            const dist = Math.hypot(dx, dz);
            // Disparition : trop loin, ou de jour hors de vue
            if (dist > 70 || m.remove || (!ctx.isNight && !m.persist && dist > 20 && Math.random() < dt * 0.2)) {
                this._removeMonster(m); this.monsters.splice(i, 1); continue;
            }
            if (m.hitFlash > 0) {
                m.hitFlash -= dt;
                m.bodyMat.emissive.setHex(m.hitFlash > 0 ? 0xff0000 : 0x110000);
            }
            m.attackCd -= dt;
            // 2.3.2 : refuge du camp et abandon de la poursuite
            //  - dans le camp, une créature fuit vers l'extérieur puis disparaît (les boss reculent seulement)
            //  - si le joueur est dans le camp, plus personne ne le poursuit
            //  - après 40 s de poursuite sans le toucher, la créature abandonne pendant 25 s
            const inSafe = !m.boss && !m.assault && ctx.safe(p.x, p.z);
            if (inSafe) {
                m.fleeT = (m.fleeT || 0) + dt;
                if (m.fleeT > 4) { m.remove = true; continue; }
            } else m.fleeT = 0;
            if (m.giveUp > 0) m.giveUp -= dt;
            if (m.backOff > 0) m.backOff -= dt;
            if (m.fly) { this._flyTick(m, dt, ctx, dx, dy, dz, dist, playerSafe || inSafe || m.giveUp > 0); continue; }
            // 3.5 — Tueurs : ils traquent de bien plus loin (hunt), mais perdent la trace du joueur caché
            const T = LM.MONSTERS[m.type];
            const hunt = m.boss ? 40 : (T.hunt || 0);
            const seen = !hunt || !ctx.hidden || dist < 2.5;      // seuls les tueurs perdent la trace du joueur caché
            const reach = Math.max(16, hunt);
            const chasing = (!playerSafe || m.assault) && !inSafe && !(m.giveUp > 0) && !(m.backOff > 0) && seen
                && (dist < reach || (m.event && dist < 40)) && Math.abs(dy) < (hunt ? 14 : 6) && ctx.damageEnabled;
            if (chasing) {
                m.chaseT = (m.chaseT || 0) + dt;
                if (m.chaseT > 40 && !m.boss && !hunt) { m.giveUp = 25; m.chaseT = 0; m.event = null; }
                if (hunt) { m.lastSeen = [P.x, P.z]; m.searchT = (LM.BATTLE && LM.BATTLE.HIDE_SEARCH) || 9; }
            } else if (hunt && m.searchT > 0) m.searchT -= dt;
            // 3.8 — Les tueurs s'en prennent au soldat allié le plus proche quand il est devant eux
            if (this.allies.length && ctx.damageEnabled && !inSafe) {
                let foe = null, bd = 11;
                for (const al of this.allies) {
                    if (al.dead) continue;
                    const ap = al.group.position, d = Math.hypot(ap.x - p.x, ap.z - p.z);
                    if (d < bd) { bd = d; foe = al; }
                }
                if (foe && bd < dist) {
                    const fp = foe.group.position, fx = fp.x - p.x, fz = fp.z - p.z;
                    if (bd > 1.3) {
                        this._move(m, fx / bd * m.speed * dt, fz / bd * m.speed * dt, dt);
                        m.group.rotation.y = Math.atan2(fx, fz);
                        m.walk += dt * 9;
                        m.armL.rotation.x = Math.sin(m.walk) * 0.6;
                        m.legL.rotation.x = -Math.sin(m.walk) * 0.5;
                        m.legR.rotation.x = Math.sin(m.walk) * 0.5;
                    } else if (m.attackCd <= 0) {
                        m.attackCd = 1.0;
                        m.armR.rotation.x = -1.5;
                        if (T.explode) { this._blowUp(m, ctx); continue; }
                        this.hitAlly(foe, m.damage);
                    }
                    this._gravity(m, dt);
                    continue;
                }
            }
            // Fouille : le tueur court à la dernière position connue du joueur caché, puis rôde autour
            const searching = !chasing && hunt && m.searchT > 0 && m.lastSeen && !playerSafe && !inSafe;
            let mx = 0, mz = 0;
            // 3.0.1 : une créature ne reste jamais collée au joueur
            //  - après 3 coups d'affilée, elle recule 3 s (le joueur peut fuir ou riposter)
            //  - une créature qui abandonne (giveUp) ou recule (backOff) s'éloigne au lieu de rester à côté
            //  - le temps de poursuite n'est plus remis à zéro à chaque coup : au bout de 40 s elle abandonne toujours
            const retreat = !m.boss && !inSafe && dist < 9 && (m.backOff > 0 || m.giveUp > 0);
            if (inSafe) { const l = Math.hypot(p.x, p.z) || 1; mx = p.x / l; mz = p.z / l; }      // s'éloigne du comptoir
            else if (retreat) { const l = dist || 1; mx = -dx / l; mz = -dz / l; }
            else if (chasing) {
                // Kamikaze : il se jette sur le joueur et explose. Son corps clignote en approchant : on a le temps de fuir.
                if (T.explode) {
                    m.fuseGlow = (m.fuseGlow || 0) + dt * (dist < 4 ? 16 : 7);
                    if (dist < 8) m.bodyMat.emissive.setHex(Math.sin(m.fuseGlow) > 0 ? 0xff6a00 : 0x110000);
                    if (dist < 2.3 && Math.abs(dy) < 2.2) { this._blowUp(m, ctx); continue; }
                }
                // Tireur : il garde ses distances et tire des carreaux
                if (T.ranged) {
                    const R = T.ranged;
                    m.shootCd = (m.shootCd || R.every) - dt;
                    if (dist < R.min) { mx = -dx / (dist || 1); mz = -dz / (dist || 1); }        // trop près : il recule
                    else if (dist > R.max) { mx = dx / dist; mz = dz / dist; }
                    if (dist >= R.min - 1 && dist <= R.max + 2 && m.shootCd <= 0 && Math.abs(dy) < 6) {
                        m.shootCd = R.every * (0.8 + Math.random() * 0.5);
                        m.armR.rotation.x = -1.4;
                        this.fireBolt(m, ctx, R.damage);
                    }
                } else if (dist > 1.2) { mx = dx / dist; mz = dz / dist; }
                else if (m.attackCd <= 0 && Math.abs(dy) < 1.8) {
                    m.attackCd = 1.0;
                    m.armR.rotation.x = -1.5;
                    ctx.onPlayerHit(m.damage, m);
                    m.hitsInRow = (m.hitsInRow || 0) + 1;
                    if (m.hitsInRow >= 3 && !m.boss) { m.hitsInRow = 0; m.backOff = 3; }
                }
            } else if (searching) {
                const sx = m.lastSeen[0] - p.x, sz = m.lastSeen[1] - p.z, sd = Math.hypot(sx, sz);
                if (sd > 1.5) { mx = sx / sd; mz = sz / sd; }                                    // il court à la dernière position connue
                else { const a = m.searchT * 1.6; mx = Math.cos(a) * 0.6; mz = Math.sin(a) * 0.6; }   // puis il tourne autour
            } else {
                m.wanderTimer -= dt;
                if (m.wanderTimer <= 0) {
                    m.wanderTimer = 2 + Math.random() * 3;
                    if (Math.random() < 0.4) m.wander.set(0, 0);
                    else { const a = Math.random() * Math.PI * 2; m.wander.set(Math.cos(a) * 0.4, Math.sin(a) * 0.4); }
                }
                mx = m.wander.x; mz = m.wander.y;
            }
            if (dist > 2.5) m.hitsInRow = 0;          // le joueur s'est dégagé : on recompte
            for (const o of this.monsters) {          // pas deux créatures au même endroit
                if (o === m || o.dead || o.fly) continue;
                const ox = p.x - o.group.position.x, oz = p.z - o.group.position.z, od = ox * ox + oz * oz;
                if (od < 0.8 && od > 1e-6) { const l = Math.sqrt(od); mx += ox / l * 0.6; mz += oz / l * 0.6; }
            }
            if (mx || mz) {
                const moved = this._move(m, mx * m.speed * dt, mz * m.speed * dt, dt);
                if (!moved && m.onGround && chasing) m.vy = 7.5;         // saute pour franchir un obstacle
                m.group.rotation.y = retreat ? Math.atan2(dx, dz) : Math.atan2(mx, mz);   // recule en faisant face
                m.walk += dt * 9;
                m.armL.rotation.x = Math.sin(m.walk) * 0.6;
                m.armR.rotation.x = m.attackCd > 0.7 ? m.armR.rotation.x : -Math.sin(m.walk) * 0.6;
                m.legL.rotation.x = -Math.sin(m.walk) * 0.5;
                m.legR.rotation.x = Math.sin(m.walk) * 0.5;
            }
            this._gravity(m, dt);
            m.soundTimer -= dt;
            if (m.soundTimer <= 0) {
                m.soundTimer = 6 + Math.random() * 10;
                if (dist < 20) LM.audio.play('mob', { freq: LM.MONSTERS[m.type].sound, wave: LM.MONSTERS[m.type].wave });
            }
        }

        for (let i = this.animals.length - 1; i >= 0; i--) {
            const a = this.animals[i];
            const p = a.group.position;
            const dist = Math.hypot(P.x - p.x, P.z - p.z);
            if (dist > 80 || a.remove) { this.scene.remove(a.group); this.animals.splice(i, 1); continue; }
            a.timer -= dt;
            if (a.timer <= 0) {
                a.timer = 2 + Math.random() * 4;
                a.walking = Math.random() > 0.4;
                const ang = Math.random() * Math.PI * 2;
                a.dir.set(Math.cos(ang), Math.sin(ang));
            }
            if (a.walking) {
                const nx = p.x + a.dir.x * 0.5, nz = p.z + a.dir.y * 0.5;
                const g = this._ground(nx, p.y, nz);
                // Les animaux évitent les chutes de plus d'un bloc
                if (g === null || g < p.y - 1.01) { a.dir.multiplyScalar(-1); }
                else if (!this._move(a, a.dir.x * 1.2 * dt, a.dir.y * 1.2 * dt, dt)) a.dir.multiplyScalar(-1);
                a.group.rotation.y = Math.atan2(a.dir.y, -a.dir.x) + Math.PI;
                a.walk += dt * 8;
                for (let k = 0; k < a.legs.length; k++) a.legs[k].rotation.z = Math.sin(a.walk + k * 1.5) * 0.35;
            }
            this._gravity(a, dt);
        }

        this._updateAllies(dt, ctx);
        this._updateArrows(dt, ctx);
        this._updateBolts(dt, ctx);
    },

    // 2.3 — Vol des chauves-souris : tournent autour du joueur puis piquent ; contournent les blocs
    _flyTick(m, dt, ctx, dx, dy, dz, dist, calm) {
        const p = m.group.position;
        m.walk += dt * 18;
        const flap = Math.sin(m.walk) * 0.7;
        m.armL.rotation.x = flap; m.armR.rotation.x = flap;
        let tx, ty, tz;
        const near = !calm && dist < 18 && Math.abs(dy) < 8 && ctx.damageEnabled;
        if (near) {
            m.swoop = (m.swoop || 0) - dt;
            if (m.swoop <= 0 && m.attackCd <= 0) { tx = ctx.player.pos.x; ty = ctx.player.pos.y + 1.2; tz = ctx.player.pos.z; }
            else { const a = m.walk * 0.05 + (m.ph || (m.ph = Math.random() * 6)); tx = ctx.player.pos.x + Math.cos(a) * 3.5; ty = ctx.player.pos.y + 2.4; tz = ctx.player.pos.z + Math.sin(a) * 3.5; }
            const d3 = Math.hypot(ctx.player.pos.x - p.x, ctx.player.pos.y + 1 - p.y, ctx.player.pos.z - p.z);
            if (d3 < 1.1 && m.attackCd <= 0) { m.attackCd = 1.4; m.swoop = 1.6 + Math.random(); ctx.onPlayerHit(m.damage, m); }
        } else { tx = p.x + Math.sin(m.walk * 0.03) * 2; ty = p.y + Math.sin(m.walk * 0.05) * 0.5; tz = p.z + Math.cos(m.walk * 0.03) * 2; }
        let vx = tx - p.x, vy = ty - p.y, vz = tz - p.z;
        const l = Math.hypot(vx, vy, vz) || 1, sp = m.speed * dt * (near ? 1 : 0.4);
        vx = vx / l * sp; vy = vy / l * sp; vz = vz / l * sp;
        const W = LM.world;
        if (!W.isSolid(p.x + vx, p.y + vy, p.z + vz) && !W.isSolid(p.x + vx, p.y + vy + 0.4, p.z + vz)) { p.x += vx; p.y += vy; p.z += vz; }
        else if (!W.isSolid(p.x, p.y + sp, p.z)) p.y += sp;               // remonte pour passer
        else if (!W.isSolid(p.x, p.y - sp, p.z)) p.y -= sp;
        m.group.rotation.y = Math.atan2(vx, vz);
        if (p.y < LM.CFG.Y_MIN - 5) m.remove = true;
    },

    // 2.3 — Choix d'une créature selon l'endroit (surface / galerie), l'heure, le biome, la profondeur et la progression
    pickFromRules(where, ctx, y) {
        const P = ctx.player.pos, W = LM.world;
        const bx = Math.floor(P.x), bz = Math.floor(P.z);
        const biome = W.getBiome(bx, bz), zone = W.getZone(bx, bz);
        const list = LM.SPAWN.filter(r => {
            if (r.where !== where) return false;
            if (where === 'surface' && r.time === 'night' && !ctx.isNight) return false;
            if ((r.tier || 0) > ctx.tier) return false;
            if (r.fromNight && ctx.nightCount < r.fromNight) return false;
            if (r.maxY !== undefined && y > r.maxY) return false;
            if (r.biomes || r.zones) return (r.biomes && r.biomes.includes(biome)) || (r.zones && r.zones.includes(zone));
            return true;
        });
        let total = 0;
        for (const r of list) total += r.w;
        if (!total) return null;
        let x = Math.random() * total;
        for (const r of list) { x -= r.w; if (x <= 0) return r.type; }
        return list[0].type;
    },
    // Place une créature près d'un point : au sol en surface, ou dans une galerie libre sous terre
    spawnNear(type, ctx, opts) {
        const P = ctx.player.pos, cave = opts && opts.cave;
        const rMin = (opts && opts.rMin) || (cave ? 6 : 16), rMax = (opts && opts.rMax) || (cave ? 14 : 28);
        for (let tries = 0; tries < 10; tries++) {
            const ang = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
            const x = Math.floor(P.x + Math.cos(ang) * r) + 0.5, z = Math.floor(P.z + Math.sin(ang) * r) + 0.5;
            if (ctx.safe(x, z)) continue;
            if (!LM.world.isLoaded(x, z)) continue;
            if (cave) {
                for (let y = Math.floor(P.y) + 4; y >= Math.floor(P.y) - 5; y--) {
                    if (this._free(x, y, z) && (LM.MONSTERS[type].fly || LM.world.isSolid(x, y - 1, z))) return this.spawnMonster(type, x, y, z, opts);
                }
                continue;
            }
            const g = LM.world.groundAt(x, z);
            if (g === null || Math.abs(g - P.y) > 12 || !this._free(x, g, z)) continue;
            return this.spawnMonster(type, x, LM.MONSTERS[type].fly ? g + 2 : g, z, opts);
        }
        return null;
    },

    _spawnMonsters(dt, ctx) {
        this._dangerSpawn(dt, ctx);
        this._spawnTimer -= dt;
        if (this._spawnTimer > 0) return;
        const mul = LM.game && LM.game.mode === 'survival' ? (LM.progress.currentEvent(LM.game).ev.spawnMul || 1) : 1;
        this._spawnTimer = (ctx.isNight ? 2.5 + Math.random() * 3 : 8) / mul;
        if (!ctx.isNight || !ctx.monstersEnabled) return;
        const alive = this.monsters.filter(m => !m.dead).length;
        if (alive >= this.maxMonsters) return;
        const P = ctx.player.pos;
        for (let tries = 0; tries < 6; tries++) {
            const ang = Math.random() * Math.PI * 2;
            const r = 18 + Math.random() * 12;
            const x = Math.floor(P.x + Math.cos(ang) * r) + 0.5;
            const z = Math.floor(P.z + Math.sin(ang) * r) + 0.5;
            if (ctx.safe(x, z)) continue;
            const g = LM.world.groundAt(x, z);
            if (g === null || Math.abs(g - P.y) > 12) continue;
            if (!this._free(x, g, z)) continue;
            const type = this.pickFromRules('surface', ctx, g) || this._pickMonsterType(ctx.nightCount);
            this.spawnMonster(type, x, LM.MONSTERS[type].fly ? g + 2 : g, z);
            return;
        }
    },
    // 2.3 — Dangers de jour en surface et dans les galeries (selon la progression ; rien au tout début)
    _dangerSpawn(dt, ctx) {
        if (!ctx.monstersEnabled || !ctx.danger) return;
        const D = LM.DANGER, P = ctx.player.pos;
        this._daySpawnT = (this._daySpawnT === undefined ? 20 : this._daySpawnT) - dt;
        this._caveSpawnT = (this._caveSpawnT === undefined ? 12 : this._caveSpawnT) - dt;
        const persist = this.monsters.filter(m => !m.dead && m.persist && !m.event).length;
        if (ctx.underground) {
            if (this._caveSpawnT > 0) return;
            const depthBoost = P.y < -40 ? 1.6 : P.y < 0 ? 1.25 : 1;
            this._caveSpawnT = D.CAVE_SPAWN_EVERY / depthBoost * (0.7 + Math.random() * 0.6);
            if (persist >= 2 + ctx.tier) return;
            const type = this.pickFromRules('cave', ctx, P.y);
            if (type) this.spawnNear(type, ctx, { cave: true, persist: true });
            return;
        }
        if (ctx.isNight || ctx.tier < 1 || this._daySpawnT > 0) return;     // la nuit : apparitions normales
        this._daySpawnT = D.DAY_SPAWN_EVERY / (1 + ctx.tier * 0.3) * (0.7 + Math.random() * 0.6);
        if (persist >= 1 + ctx.tier) return;
        const rules = LM.SPAWN.filter(r => r.where === 'surface' && r.time === 'any');
        const type = this.pickFromRules('surface', Object.assign({}, ctx, { isNight: false }), P.y);
        if (type && rules.some(r => r.type === type)) this.spawnNear(type, ctx, { persist: true });
    },

    _spawnAnimals(dt, ctx) {
        this._animalTimer -= dt;
        if (this._animalTimer > 0) return;
        this._animalTimer = 4 + Math.random() * 6;
        if (this.animals.length >= this.maxAnimals || ctx.isNight) return;
        const P = ctx.player.pos;
        const types = Object.keys(LM.ANIMALS);
        for (let tries = 0; tries < 5; tries++) {
            const ang = Math.random() * Math.PI * 2;
            const r = 14 + Math.random() * 20;
            const x = Math.floor(P.x + Math.cos(ang) * r) + 0.5;
            const z = Math.floor(P.z + Math.sin(ang) * r) + 0.5;
            const g = LM.world.groundAt(x, z);
            if (g === null) continue;
            if (LM.world.get(x, g - 1, z) !== LM.BLOCK_ID.grass) continue;
            if (!this._free(x, g, z)) continue;
            this.spawnAnimal(types[Math.floor(Math.random() * types.length)], x, g, z);
            return;
        }
    },

    // ================= PERSONNAGES (villageois qui se promènent et parlent) =================
    _npcLooks: [
        { name: 'Léo', shirt: 0x3b6fd8, hair: 0x4a2f1a, hat: null },
        { name: 'Mila', shirt: 0xd84a7a, hair: 0x1a1a1a, hat: null },
        { name: 'Tom', shirt: 0x7a5a2b, hair: 0xc8a040, hat: 0x5a3a1a },
    ],
    maxNpcs: 2,

    _part(geo, mat, x, y, z) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        return m;
    },

    _createNpcMesh(look) {
        const group = new THREE.Group();
        const skin = this._lambert(0xe0b08c), shirt = this._lambert(look.shirt), pants = this._lambert(0x3a3a4a), hair = this._lambert(look.hair);
        const legs = [], arms = [];
        for (const lx of [-0.15, 0.15]) {
            const leg = new THREE.Mesh(this._box(0.25, 0.8, 0.25), pants);
            leg.position.set(lx, 0.4, 0);
            group.add(leg); legs.push(leg);
        }
        group.add(this._part(this._box(0.6, 0.75, 0.35), shirt, 0, 1.15, 0));
        for (const ax of [-0.42, 0.42]) {
            const arm = new THREE.Mesh(this._box(0.2, 0.7, 0.2), shirt);
            arm.position.set(ax, 1.1, 0);
            group.add(arm); arms.push(arm);
        }
        group.add(this._part(this._box(0.5, 0.5, 0.5), skin, 0, 1.8, 0));
        group.add(this._part(this._box(0.54, 0.18, 0.54), hair, 0, 2.06, 0));
        if (look.hat) group.add(this._part(this._box(0.7, 0.12, 0.7), this._lambert(look.hat), 0, 2.2, 0));
        return { group, legs, arms };
    },

    spawnNpc(x, y, z) {
        const look = this._npcLooks[Math.floor(Math.random() * this._npcLooks.length)];
        const m = this._createNpcMesh(look);
        m.group.position.set(x, y, z);
        this.scene.add(m.group);
        const n = { group: m.group, legs: m.legs, arms: m.arms, name: look.name, home: { x, z }, dir: new THREE.Vector2(0, 1), timer: 2 + Math.random() * 4, walking: false, walk: 0, vy: 0, cd: 0, isNpc: true };
        this.npcs.push(n);
        return n;
    },

    _updateNpcs(dt, ctx) {
        const P = ctx.player.pos;
        this._npcTimer = (this._npcTimer ?? 6) - dt;
        if (this._npcTimer <= 0) {
            this._npcTimer = 25 + Math.random() * 20;
            if (this.npcs.length < this.maxNpcs) this._trySpawnNpc(P);
        }
        this._talkT = Math.max(0, (this._talkT || 0) - dt);
        if (this._talkT === 0 && this._talkEl && !this._talkEl.hidden) this._talkEl.hidden = true;
        for (let i = this.npcs.length - 1; i >= 0; i--) {
            const n = this.npcs[i];
            const p = n.group.position;
            const dx = P.x - p.x, dz = P.z - p.z;
            const dist = Math.hypot(dx, dz);
            if (dist > 60) { this.scene.remove(n.group); this.npcs.splice(i, 1); continue; }
            n.cd = Math.max(0, n.cd - dt);
            n.timer -= dt;
            if (n.timer <= 0) {
                n.walking = Math.random() < 0.6;
                const a = Math.random() * Math.PI * 2;
                n.dir.set(Math.cos(a), Math.sin(a));
                n.timer = 2 + Math.random() * 4;
            }
            // Reste près de son point de départ (8 blocs)
            const hx = n.home.x - p.x, hz = n.home.z - p.z;
            if (Math.hypot(hx, hz) > 8) { n.dir.set(hx, hz).normalize(); n.walking = true; }
            if (n.walking) {
                const moved = this._move(n, n.dir.x * 1.1 * dt, n.dir.y * 1.1 * dt, dt);
                if (!moved) { n.timer = 0; n.walking = false; }
                n.walk += dt * 8;
                const sw = Math.sin(n.walk) * 0.6;
                n.legs[0].rotation.x = sw; n.legs[1].rotation.x = -sw;
                n.arms[0].rotation.x = -sw; n.arms[1].rotation.x = sw;
                n.group.rotation.y = Math.atan2(n.dir.x, n.dir.y);
            } else {
                n.legs[0].rotation.x = 0; n.legs[1].rotation.x = 0; n.arms[0].rotation.x = 0; n.arms[1].rotation.x = 0;
            }
            this._gravity(n, dt);
            // Quand le joueur approche, le villageois le regarde et parle
            if (dist < 4.5) {
                n.group.rotation.y = Math.atan2(dx, dz);
                if (n.cd <= 0 && (this._talkT || 0) <= 0) this._say(n);
            }
        }
    },

    _trySpawnNpc(P) {
        for (let tries = 0; tries < 6; tries++) {
            const ang = Math.random() * Math.PI * 2;
            const r = 16 + Math.random() * 10;
            const x = Math.floor(P.x + Math.cos(ang) * r) + 0.5;
            const z = Math.floor(P.z + Math.sin(ang) * r) + 0.5;
            const g = LM.world.groundAt(x, z);
            if (g === null) continue;
            if (LM.world.get(x, g - 1, z) !== LM.BLOCK_ID.grass) continue;
            if (!this._free(x, g, z)) continue;
            this.spawnNpc(x, g, z);
            return true;
        }
        return false;
    },

    _say(n) {
        n.cd = 14;
        const line = LM.t('npc.line.' + Math.floor(Math.random() * 6));
        if (!this._talkEl) this._talkEl = document.getElementById('npc-talk');
        if (!this._talkEl) return;
        this._talkEl.textContent = n.name + ' : ' + line;
        this._talkEl.hidden = false;
        this._talkT = 4.5;
    },

    // ================= COMBAT =================
    // Monstre visé devant la caméra (cône), le plus proche
    findTarget(origin, dir, range) {
        let best = null, bestDist = range;
        const all = this.monsters.concat(this.animals);
        for (const m of all) {
            if (m.dead || m.remove) continue;
            const p = m.group.position;
            const s = m.isAnimal ? LM.ANIMALS[m.type].size : LM.MONSTERS[m.type].size;
            const tx = p.x - origin.x, ty = p.y + s * 1.0 - origin.y, tz = p.z - origin.z;
            const d = Math.hypot(tx, ty, tz);
            if (d > bestDist) continue;
            const dot = (tx * dir.x + ty * dir.y + tz * dir.z) / (d || 1);
            if (dot > 0.82 || (d < 1.6 && dot > 0.5)) { best = m; bestDist = d; }
        }
        return best;
    },

    hitMonster(m, damage, from) {
        if (m.dead) return false;
        m.hp -= damage;
        m.hitFlash = 0.15;
        this._updateHp(m);
        if (from) {
            const p = m.group.position;
            const kx = p.x - from.x, kz = p.z - from.z, kl = Math.hypot(kx, kz) || 1;
            this._move(m, kx / kl * 0.5, kz / kl * 0.5, 0);
            m.vy = 4;
        }
        if (m.hp <= 0) {
            m.dead = true;
            m.deathTimer = 0.8;
            m.hpSprite.visible = false;
            return true;
        }
        return false;
    },

    // Animal de la ferme frappé : true s'il meurt (retiré à la prochaine mise à jour)
    hitAnimal(a, damage, from) {
        if (a.remove) return false;
        a.hp -= damage;
        if (from) {
            const p = a.group.position;
            const kx = p.x - from.x, kz = p.z - from.z, kl = Math.hypot(kx, kz) || 1;
            this._move(a, kx / kl * 0.6, kz / kl * 0.6, 0);
        }
        if (a.hp <= 0) { a.remove = true; return true; }
        return false;
    },

    // 3.5 — Kamikaze : explosion au contact (il meurt avec son bloc de dégâts)
    _blowUp(m, ctx) {
        const p = m.group.position, e = LM.MONSTERS[m.type].explode;
        m.dead = true; m.deathTimer = 0.05; m.hpSprite.visible = false;
        if (LM.bombs) LM.bombs.explode(p.x, p.y + 0.6, p.z, e, 'mob');
        else ctx.onPlayerHit(e.damage, m);
    },

    // 3.5 — Carreau d'arbalète d'un tireur : il vise le joueur et s'arrête sur les blocs (les sacs de sable protègent)
    fireBolt(m, ctx, damage) {
        const p = m.group.position, P = ctx.player.pos;
        const s = LM.MONSTERS[m.type].size;
        const ox = p.x, oy = p.y + s * 1.7, oz = p.z;
        const tx = P.x - ox, ty = (P.y + 1.2) - oy, tz = P.z - oz;
        const l = Math.hypot(tx, ty, tz) || 1;
        const spread = 0.035;
        const vel = new THREE.Vector3(
            tx / l + (Math.random() - 0.5) * spread,
            ty / l + (Math.random() - 0.5) * spread + l * 0.004,      // léger tir en cloche sur les longues distances
            tz / l + (Math.random() - 0.5) * spread,
        ).multiplyScalar(26);
        const mesh = new THREE.Mesh(this._arrowGeo, this._boltMat);
        mesh.position.set(ox, oy, oz).addScaledVector(vel, 0.03);
        this.scene.add(mesh);
        this.bolts.push({ mesh, vel, life: 3, damage });
        LM.audio.play('bow');
    },

    _updateBolts(dt, ctx) {
        const P = ctx.player.pos;
        for (let i = this.bolts.length - 1; i >= 0; i--) {
            const b = this.bolts[i];
            b.vel.y -= 7 * dt;
            b.mesh.position.addScaledVector(b.vel, dt);
            b.mesh.lookAt(this._tmp.copy(b.mesh.position).add(b.vel));
            b.life -= dt;
            const bp = b.mesh.position;
            let done = b.life <= 0;
            if (!done && Math.abs(bp.x - P.x) < 0.55 && Math.abs(bp.z - P.z) < 0.55 && bp.y > P.y - 0.1 && bp.y < P.y + LM.CFG.PLAYER_HEIGHT) {
                ctx.onPlayerHit(b.damage, null);
                done = true;
            }
            if (!done && LM.world.isSolid(bp.x, bp.y, bp.z)) done = true;
            if (done) { this.scene.remove(b.mesh); this.bolts.splice(i, 1); }
        }
    },

    fireArrow(origin, dir, damage) {
        const mesh = new THREE.Mesh(this._arrowGeo, this._arrowMat);
        mesh.position.copy(origin).addScaledVector(dir, 0.6);
        this.scene.add(mesh);
        this.arrows.push({ mesh, vel: dir.clone().multiplyScalar(32), life: 2.5, damage });
    },

    _updateArrows(dt, ctx) {
        for (let i = this.arrows.length - 1; i >= 0; i--) {
            const a = this.arrows[i];
            a.vel.y -= 9.8 * dt;
            a.mesh.position.addScaledVector(a.vel, dt);
            a.mesh.lookAt(this._tmp.copy(a.mesh.position).add(a.vel));
            a.life -= dt;
            let done = a.life <= 0;
            const ap = a.mesh.position;
            if (!done) {
                for (const m of this.monsters) {
                    if (m.dead) continue;
                    const p = m.group.position, s = LM.MONSTERS[m.type].size;
                    // Boîte de collision du corps entier (et plus seulement les pieds)
                    if (Math.abs(ap.x - p.x) < s * 0.55 && Math.abs(ap.z - p.z) < s * 0.55 && ap.y > p.y && ap.y < p.y + s * 2.1) {
                        ctx.onArrowHit(m, a.damage);
                        done = true;
                        break;
                    }
                }
            }
            if (!done && LM.world.isSolid(ap.x, ap.y, ap.z)) { done = true; ctx.onArrowMiss(); }
            if (done) { this.scene.remove(a.mesh); this.arrows.splice(i, 1); }
        }
    },
};
