// =============================================================
// MERVEILLES (3.18) — événements rares, toujours agréables
//
// Un événement par session environ : une migration, un vol de corbeaux, une
// pluie d'étoiles de Lorenite, une nuit très claire, un filon affleurant…
// Règles de conception :
//   - jamais de malus : une merveille n'enlève rien, ne blesse personne,
//     ne gêne pas la construction et n'interrompt pas ce que fait le joueur ;
//   - toujours visible : si l'on ne voit rien, l'événement n'a pas lieu ;
//   - rare : une attente d'au moins trois minutes, puis quatre à huit minutes
//     entre deux, et jamais deux en même temps.
//
// Rien n'est écrit dans la sauvegarde : un événement en cours est simplement
// oublié si l'on quitte, et le monde revient à son état normal.
// =============================================================
LM.wonders = (function () {
    const FIRST = 170;              // attente avant la première merveille (s)
    const EVERY = [240, 480];       // écart entre deux merveilles (s)

    // Chaque entrée : sa durée, et si elle demande le jour ou la nuit
    const LIST = [
        { key: 'migration', dur: 46, when: 'day' },
        { key: 'crows', dur: 30, when: 'any' },
        { key: 'meteors', dur: 52, when: 'night' },
        { key: 'brightnight', dur: 120, when: 'night' },
        { key: 'vein', dur: 150, when: 'day' },
        { key: 'calm', dur: 90, when: 'day' },
    ];

    return {
        _ready: false,
        active: null,

        init(scene) {
            this.scene = scene;
            this._ready = true;
            this._build();
            this.reset();
        },
        reset() {
            this.active = null;
            this.t = 0;
            this.next = FIRST;
            this._hideAll();
            this.vein = null;
            this._rares = null;
            this._seen = new Set();
        },

        _build() {
            // --- vol en V : un seul InstancedMesh pour tous les oiseaux migrateurs ---
            const g = new THREE.BufferGeometry();
            const w = 0.9, h = 0.1;
            g.setAttribute('position', new THREE.Float32BufferAttribute([
                -w, 0, 0, 0, h, -0.18, 0, h, 0.18,
                w, 0, 0, 0, h, 0.18, 0, h, -0.18,
            ], 3));
            g.computeVertexNormals();
            const mat = new THREE.MeshLambertMaterial({ color: 0x2f3440, emissive: 0x262b35, emissiveIntensity: 0.5, side: THREE.DoubleSide, fog: true });
            this.flock = new THREE.InstancedMesh(g, mat, 42);
            this.flock.frustumCulled = false;
            this.flock.count = 0;
            this.scene.add(this.flock);

            // --- étoiles filantes de Lorenite ---
            const sg = new THREE.BufferGeometry();
            sg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -7, -2.4, 0], 3));
            this.trails = [];
            this.trailGroup = new THREE.Group();
            const tm = new THREE.LineBasicMaterial({ color: 0xffb648, transparent: true, opacity: 0.9, fog: false });
            for (let i = 0; i < 7; i++) {
                const l = new THREE.Line(sg, tm.clone());
                l.visible = false;
                l.frustumCulled = false;
                this.trailGroup.add(l);
                this.trails.push({ l, t: 0 });
            }
            this.scene.add(this.trailGroup);

            // --- colonne de lueur posée sur ce qui mérite le détour (§ curiosité) ---
            const cg = new THREE.CylinderGeometry(0.5, 1.5, 26, 10, 1, true);
            this.beam = new THREE.Mesh(cg, new THREE.ShaderMaterial({
                transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending,
                uniforms: { uT: { value: 0 }, uA: { value: 0 }, uC: { value: new THREE.Color(0xffb648) } },
                vertexShader: 'varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
                fragmentShader: 'uniform float uT; uniform float uA; uniform vec3 uC; varying float vY;'
                    + 'void main(){ float f = pow(1.0 - vY, 2.0) * (0.55 + 0.45 * sin(uT * 1.6 + vY * 7.0));'
                    + ' gl_FragColor = vec4(uC, f * uA * 0.5); }',
            }));
            this.beam.visible = false;
            this.beam.frustumCulled = false;
            this.scene.add(this.beam);
            this.beamLight = new THREE.PointLight(0xffb648, 0, 18, 1.8);
            this.scene.add(this.beamLight);

            this._m = new THREE.Matrix4();
            this._q = new THREE.Quaternion();
            this._e = new THREE.Euler();
            this._v = new THREE.Vector3();
            this._s = new THREE.Vector3(1, 1, 1);
        },

        _hideAll() {
            if (this.flock) this.flock.count = 0;
            if (this.trails) for (const t of this.trails) { t.l.visible = false; t.t = 0; }
        },

        // ---------------------------------------------------------
        update(dt, P, ctx) {
            if (!this._ready || ctx.paused || LM.world.mode !== 'survival') return;
            this.t += dt;

            this._curiosity(dt, P);
            this._updateBeam(dt, P);
            if (!this.active) {
                this.next -= dt;
                if (this.next <= 0) this._tryStart(P, ctx);
                return;
            }
            this.active.left -= dt;
            this._run(this.active, dt, P, ctx);
            if (this.active.left <= 0) this._stop(ctx);
        },

        // Curiosité (§ détecteur) : quand un lieu d'exception est dans les parages et que le
        // joueur n'y est pas encore allé, une lueur se devine à l'horizon dans sa direction.
        // Elle ne dit pas ce que c'est, et s'éteint dès qu'on arrive : la découverte reste entière.
        _curiosity(dt, P) {
            this._curT = (this._curT || 0) - dt;
            if (this._curT > 0) return;
            this._curT = 3;
            if (LM.game._wonderMark) return;                       // une merveille occupe déjà la lueur
            if (!this._rares) {
                this._rares = LM.world.allPois().filter(p => p.type === 'mine' || p.type === 'altar' || p.type === 'meteor');
                this._seen = this._seen || new Set();
            }
            let best = null, bd = 150 + LM.talents.beamBonus();
            for (const p of this._rares) {
                const k = p.x + ',' + p.z;
                const d = Math.hypot(p.x - P.x, p.z - P.z);
                if (d < 14) { this._seen.add(k); continue; }        // trouvé : plus besoin de signal
                if (this._seen.has(k) || d > bd) continue;
                bd = d; best = p;
            }
            if (!best) return;
            const y = LM.world.groundAt(best.x, best.z);
            this.mark(best.x, y === null ? 30 : y, best.z, 4, best.type === 'meteor' ? 0xffb648 : 0xcfe3ff);
        },

        // La lueur ne montre pas le secret : elle pose une question. Elle s'éteint
        // doucement quand on arrive dessus, pour ne pas gêner la fouille.
        _updateBeam(dt, P) {
            const m = LM.game._wonderMark;
            if (!m) { if (this.beam.visible) { this.beam.visible = false; this.beamLight.intensity = 0; } return; }
            m.t -= dt;
            if (m.t <= 0) { LM.game._wonderMark = null; this.beam.visible = false; this.beamLight.intensity = 0; return; }
            const d = Math.hypot(m.x - P.x, m.z - P.z);
            if (d > 170 + LM.talents.beamBonus()) { this.beam.visible = false; this.beamLight.intensity = 0; return; }
            const proche = Math.max(0, Math.min(1, (d - 7) / 16));          // invisible une fois sur place
            const loin = Math.max(0, Math.min(1, (170 - d) / 60));
            this.beam.visible = true;
            this.beam.position.set(m.x + 0.5, m.y + 12, m.z + 0.5);
            this.beam.material.uniforms.uT.value += dt;
            this.beam.material.uniforms.uA.value = proche * loin;
            this.beamLight.position.set(m.x + 0.5, m.y + 1.5, m.z + 0.5);
            this.beamLight.intensity = proche * 1.4 * (0.8 + Math.sin(this.t * 2) * 0.2);
        },

        // Pose un signal sur un point du monde (lieu rare, filon, météorite)
        mark(x, y, z, duree, couleur) {
            LM.game._wonderMark = { x, y, z, t: duree || 200 };
            if (couleur !== undefined) this.beam.material.uniforms.uC.value.setHex(couleur);
        },

        _tryStart(P, ctx) {
            const nuit = ctx.night;
            const ok = LIST.filter(e => e.when === 'any' || (e.when === 'night') === !!nuit);
            if (!ok.length) { this.next = 20; return; }                 // mauvais moment : on retente plus tard
            const e = ok[Math.floor(Math.random() * ok.length)];
            if (e.key === 'vein' && !this._placeVein(P)) { this.next = 30; return; }
            this.active = { key: e.key, left: e.dur, t: 0 };
            if (e.key === 'migration' || e.key === 'crows') this._startFlock(P, e.key);
            if (e.key === 'brightnight') LM.game._wonderNight = 1;
            if (e.key === 'calm') LM.game.weather = 'clear';
            LM.ui.toast(LM.t('wonder.' + e.key), 'gold');
            LM.sidequests && LM.sidequests.onWonder(e.key);
        },

        _stop(ctx) {
            const k = this.active.key;
            this.active = null;
            this.next = EVERY[0] + Math.random() * (EVERY[1] - EVERY[0]);
            if (k === 'brightnight') LM.game._wonderNight = 0;
            this._hideAll();
            // Le filon reste sur place : c'est une récompense, pas un décor qui s'évapore
        },

        // --- vol groupé : migration en V, ou envol de corbeaux ---
        _startFlock(P, kind) {
            const n = kind === 'migration' ? 26 : 14;
            const a = Math.random() * 6.283;
            this._flock = {
                kind, n,
                x: P.x - Math.cos(a) * 130, z: P.z - Math.sin(a) * 130,
                y: (LM.world.groundAt(P.x, P.z) || 30) + (kind === 'migration' ? 26 : 12),
                dir: a, sp: kind === 'migration' ? 7.5 : 5.5,
            };
            this.flock.material.color.setHex(kind === 'migration' ? 0x37404f : 0x1e1f24);
        },

        _run(ev, dt, P, ctx) {
            ev.t += dt;
            if (ev.key === 'migration' || ev.key === 'crows') {
                const f = this._flock;
                if (!f) return;
                f.x += Math.cos(f.dir) * f.sp * dt;
                f.z += Math.sin(f.dir) * f.sp * dt;
                let n = 0;
                for (let i = 0; i < f.n; i++) {
                    // migration : deux branches d'un V ; corbeaux : nuée désordonnée
                    let ox, oz, oy;
                    if (f.kind === 'migration') {
                        const side = i % 2 ? 1 : -1, rank = Math.floor(i / 2);
                        ox = -rank * 2.3; oz = side * rank * 1.9;
                        oy = Math.sin(ev.t * 1.2 + rank * 0.4) * 0.6;
                    } else {
                        ox = Math.sin(i * 2.7 + ev.t * 0.8) * 7 - i * 0.7;
                        oz = Math.cos(i * 1.9 + ev.t * 0.7) * 7;
                        oy = Math.sin(ev.t * 1.6 + i) * 1.8;
                    }
                    const cx = Math.cos(f.dir), sz = Math.sin(f.dir);
                    const x = f.x + ox * cx - oz * sz, z = f.z + ox * sz + oz * cx;
                    this._e.set(0, -f.dir + Math.PI / 2, Math.sin(ev.t * 7 + i) * 0.5, 'YXZ');
                    this._q.setFromEuler(this._e);
                    this._m.compose(this._v.set(x, f.y + oy, z), this._q, this._s);
                    this._m.toArray(this.flock.instanceMatrix.array, n * 16);
                    n++;
                }
                this.flock.count = n;
                this.flock.instanceMatrix.needsUpdate = true;
                return;
            }

            if (ev.key === 'meteors') {
                // une étoile filante toutes les deux ou trois secondes, teintée Lorenite
                ev.cd = (ev.cd || 0) - dt;
                if (ev.cd <= 0) {
                    ev.cd = 1.6 + Math.random() * 2.2;
                    const free = this.trails.find(t => !t.l.visible);
                    if (free) {
                        const a = Math.random() * 6.283, d = 60 + Math.random() * 70;
                        free.l.position.set(P.x + Math.cos(a) * d, P.y + 46 + Math.random() * 26, P.z + Math.sin(a) * d);
                        free.l.rotation.set(0, Math.random() * 6.283, -0.5 - Math.random() * 0.5);
                        free.l.scale.setScalar(1.4 + Math.random() * 1.6);
                        free.l.visible = true; free.t = 1.1;
                        free.vx = (Math.random() - 0.5) * 26; free.vy = -26 - Math.random() * 14; free.vz = (Math.random() - 0.5) * 26;
                    }
                }
                for (const t of this.trails) {
                    if (!t.l.visible) continue;
                    t.t -= dt;
                    t.l.position.x += t.vx * dt; t.l.position.y += t.vy * dt; t.l.position.z += t.vz * dt;
                    t.l.material.opacity = Math.max(0, Math.min(1, t.t)) * 0.9;
                    if (t.t <= 0) t.l.visible = false;
                }
            }
        },

        // --- filon affleurant : un petit gisement riche apparaît à portée de marche ---
        _placeVein(P) {
            const W = LM.world;
            for (let k = 0; k < 24; k++) {
                const a = Math.random() * 6.283, d = 26 + Math.random() * 30;
                const x = Math.round(P.x + Math.cos(a) * d), z = Math.round(P.z + Math.sin(a) * d);
                if (Math.hypot(x - W.base.x, z - W.base.z) < 20) continue;      // pas dans le camp
                if (!W.isLoaded(x, z)) continue;
                const h = W.terrainHeight(x, z);
                if (W.isWater(x, z, h)) continue;
                const y = W.groundAt(x, z);
                if (y === null) continue;
                // trois à cinq blocs de minerai posés en tas, visibles de loin grâce à leur halo
                const ore = Math.random() < 0.35 ? 'lorenite_ore' : Math.random() < 0.5 ? 'gold_ore' : 'iron_ore';
                const id = LM.BLOCK_ID[ore];
                if (!id) continue;
                const cells = [[0, 0, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [-1, 0, 0], [0, 0, -1]];
                const n = 3 + Math.floor(Math.random() * 3);
                for (let i = 0; i < n; i++) {
                    const [dx, dy, dz] = cells[i];
                    if (W.get(x + dx, y + dy, z + dz)) continue;
                    W.set(x + dx, y + dy, z + dz, id);
                }
                this.vein = { x, z, ore };
                LM.game._wonderMark = { x, y: y + 2, z, t: 150 };               // la lueur qui donne envie d'aller voir
                return true;
            }
            return false;
        },
    };
})();
