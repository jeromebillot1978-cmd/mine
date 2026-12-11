// =============================================================
// FAUNE SAUVAGE (3.17) — lapins, corbeaux, oiseaux, poissons, cerf
//
// Tout est décoratif : aucune de ces bêtes ne se chasse, ne se ramasse, ne donne
// de ressource et n'entre dans une statistique. Aucune sauvegarde n'est touchée,
// aucun bloc n'est posé, la génération du monde est intacte.
//
// Performances : une espèce = un ou deux InstancedMesh, donc une poignée d'appels
// de dessin pour tout le vivant. Les effectifs sont fixes (pooling) : une bête trop
// loin n'est pas détruite, elle est réutilisée ailleurs. L'IA tourne à 10 Hz et
// s'arrête complètement quand le joueur regarde ailleurs depuis longtemps.
// =============================================================
LM.fauna = (function () {
    const AI = 0.1;                   // pas de l'IA (s)
    const C = LM.CFG;

    // effectifs simultanés, réduits sur mobile
    const CAP = { rabbit: 8, crow: 6, bird: 10, fish: 16, deer: 1 };
    const CAP_TOUCH = { rabbit: 5, crow: 4, bird: 6, fish: 10, deer: 1 };

    // Géométrie fusionnée faite de boîtes : une espèce = une seule géométrie
    function boxes(parts) {
        const pos = [], nor = [], col = [], o = new THREE.Object3D(), c = new THREE.Color();
        for (const p of parts) {
            const g = new THREE.BoxGeometry(p.w, p.h, p.d).toNonIndexed();
            o.position.set(p.x, p.y, p.z);
            o.rotation.set(p.rx || 0, p.ry || 0, p.rz || 0);
            o.updateMatrix();
            g.applyMatrix4(o.matrix);
            c.set(p.c);
            pos.push(...g.attributes.position.array);
            nor.push(...g.attributes.normal.array);
            for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        return geo;
    }

    return {
        _ready: false,
        scene: null,
        pools: {},

        init(scene) {
            this.scene = scene;
            this._ready = true;
            this.caps = LM.platform.isTouch ? CAP_TOUCH : CAP;
            this._m = new THREE.Matrix4();
            this._q = new THREE.Quaternion();
            this._e = new THREE.Euler();
            this._v = new THREE.Vector3();
            this._s = new THREE.Vector3();
            this._build();
        },
        reset() {
            for (const k in this.pools) for (const a of this.pools[k].list) a.live = false;
            this._t = 0;
        },

        _mesh(geo, n, extra) {
            const mat = new THREE.MeshLambertMaterial(Object.assign({ vertexColors: true }, extra || {}));
            const m = new THREE.InstancedMesh(geo, mat, n);
            m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            m.frustumCulled = false;
            m.count = 0;
            this.scene.add(m);
            return m;
        },

        _build() {
            const cap = this.caps;
            // --- lapin : corps, tête, deux oreilles, queue blanche ---
            const rabbit = boxes([
                { x: 0, y: 0.17, z: 0, w: 0.34, h: 0.22, d: 0.22, c: '#9c8368' },
                { x: 0.2, y: 0.26, z: 0, w: 0.17, h: 0.17, d: 0.16, c: '#ab917a' },
                { x: 0.18, y: 0.41, z: 0.05, w: 0.05, h: 0.19, d: 0.03, rz: -0.12, c: '#8d7560' },
                { x: 0.18, y: 0.41, z: -0.05, w: 0.05, h: 0.19, d: 0.03, rz: 0.12, c: '#8d7560' },
                { x: -0.2, y: 0.19, z: 0, w: 0.09, h: 0.09, d: 0.09, c: '#efe8dc' },
            ]);
            // --- corbeau : corps noir, bec gris, queue ; les ailes sont un mesh à part ---
            const crow = boxes([
                { x: 0, y: 0.16, z: 0, w: 0.34, h: 0.2, d: 0.18, c: '#23242a' },
                { x: 0.21, y: 0.26, z: 0, w: 0.16, h: 0.16, d: 0.15, c: '#1b1c21' },
                { x: 0.33, y: 0.25, z: 0, w: 0.12, h: 0.05, d: 0.05, c: '#6e6a62' },
                { x: -0.26, y: 0.18, z: 0, w: 0.2, h: 0.05, d: 0.12, c: '#2b2c33' },
                { x: 0, y: 0.03, z: 0, w: 0.06, h: 0.12, d: 0.06, c: '#4a4238' },
            ]);
            const crowWing = boxes([{ x: 0.17, y: 0, z: 0, w: 0.34, h: 0.04, d: 0.14, c: '#2b2c33' }]);
            // --- petit oiseau perché : plus clair, plus menu ---
            const bird = boxes([
                { x: 0, y: 0.1, z: 0, w: 0.19, h: 0.14, d: 0.13, c: '#c8873f' },
                { x: 0.12, y: 0.18, z: 0, w: 0.11, h: 0.11, d: 0.1, c: '#d9a158' },
                { x: 0.2, y: 0.18, z: 0, w: 0.07, h: 0.03, d: 0.03, c: '#e8c05a' },
                { x: -0.14, y: 0.12, z: 0, w: 0.12, h: 0.03, d: 0.08, c: '#a86f33' },
            ]);
            // --- poisson : corps fuselé et nageoire caudale ---
            const fish = boxes([
                { x: 0, y: 0, z: 0, w: 0.28, h: 0.12, d: 0.09, c: '#5d7f9a' },
                { x: 0.14, y: 0.01, z: 0, w: 0.1, h: 0.08, d: 0.07, c: '#6d93b0' },
                { x: -0.17, y: 0.01, z: 0, w: 0.1, h: 0.13, d: 0.03, c: '#49677e' },
            ]);
            // --- cerf : rare, donc on peut lui offrir des bois ---
            const deer = boxes([
                { x: 0, y: 0.95, z: 0, w: 1.05, h: 0.5, d: 0.45, c: '#8a6038' },
                { x: 0.6, y: 1.25, z: 0, w: 0.3, h: 0.5, d: 0.28, rz: 0.25, c: '#8a6038' },
                { x: 0.75, y: 1.48, z: 0, w: 0.3, h: 0.26, d: 0.26, c: '#96693d' },
                { x: 0.9, y: 1.45, z: 0, w: 0.14, h: 0.12, d: 0.14, c: '#6e4b2a' },
                { x: 0.74, y: 1.75, z: 0.1, w: 0.05, h: 0.4, d: 0.05, rz: 0.2, c: '#5e4426' },
                { x: 0.74, y: 1.75, z: -0.1, w: 0.05, h: 0.4, d: 0.05, rz: 0.2, c: '#5e4426' },
                { x: 0.62, y: 1.95, z: 0.22, w: 0.22, h: 0.04, d: 0.04, c: '#5e4426' },
                { x: 0.62, y: 1.95, z: -0.22, w: 0.22, h: 0.04, d: 0.04, c: '#5e4426' },
                { x: -0.58, y: 1.0, z: 0, w: 0.2, h: 0.3, d: 0.2, c: '#7d5632' },
                { x: 0.38, y: 0.45, z: 0.17, w: 0.13, h: 0.72, d: 0.13, c: '#6e4b2a' },
                { x: 0.38, y: 0.45, z: -0.17, w: 0.13, h: 0.72, d: 0.13, c: '#6e4b2a' },
                { x: -0.38, y: 0.45, z: 0.17, w: 0.13, h: 0.72, d: 0.13, c: '#6e4b2a' },
                { x: -0.38, y: 0.45, z: -0.17, w: 0.13, h: 0.72, d: 0.13, c: '#6e4b2a' },
            ]);

            const mk = (geo, n, extra) => ({ mesh: this._mesh(geo, n, extra), list: Array.from({ length: n }, () => ({ live: false })) });
            this.pools = {
                rabbit: mk(rabbit, cap.rabbit),
                crow: mk(crow, cap.crow),
                bird: mk(bird, cap.bird),
                fish: mk(fish, cap.fish, { transparent: true, opacity: 0.85 }),
                deer: mk(deer, cap.deer),
            };
            this._wings = this._mesh(crowWing, cap.crow * 2);
            this._t = 0;
            this._scan = 0;
        },

        // ---------------------------------------------------------
        // Apparition : on cherche un point valable autour du joueur
        // ---------------------------------------------------------
        _spawn(kind, a, P) {
            const W = LM.world;
            for (let tries = 0; tries < 8; tries++) {
                const ang = Math.random() * 6.283;
                const dist = kind === 'deer' ? 42 + Math.random() * 26 : 14 + Math.random() * 30;
                const x = P.x + Math.cos(ang) * dist, z = P.z + Math.sin(ang) * dist;
                if (!W.isLoaded(x, z)) continue;
                const h = W.terrainHeight(x, z), eau = W.isWater(x, z, h), zone = W.getZone(x, z), biome = W.getBiome(x, z);
                const gy = W.groundAt(x, z);
                if (gy === null) continue;

                if (kind === 'fish') {
                    if (!eau) continue;
                    a.x = x; a.z = z; a.y = 6 + W.heightOffset - 0.22 - Math.random() * 0.3;
                } else if (kind === 'rabbit') {
                    if (eau || zone || biome === 'desert') continue;
                    if (biome !== 'forest' && Math.random() < 0.6) continue;
                    a.x = x; a.y = gy; a.z = z;
                } else if (kind === 'crow') {
                    if (eau) continue;
                    if (zone !== 'crystal' && Math.random() < 0.75) continue;   // surtout autour de la Lorenite
                    a.x = x; a.y = gy; a.z = z;
                    a.perch = Math.random() < 0.6;
                    if (!a.perch) a.y = gy + 5 + Math.random() * 5;
                } else if (kind === 'bird') {
                    if (eau || zone) continue;
                    // Perché : groundAt rend déjà le sommet de la colonne, donc un arbre est une
                    // colonne dont le sommet dépasse nettement le niveau du terrain.
                    const sol = h + W.heightOffset + 1;
                    if (gy - sol < 3) continue;
                    a.x = Math.floor(x) + 0.5; a.y = gy + 0.02; a.z = Math.floor(z) + 0.5;
                } else if (kind === 'deer') {
                    if (eau || zone || biome === 'desert') continue;
                    if (Math.hypot(x, z) < 140) continue;              // le cerf ne vient pas près du camp
                    a.x = x; a.y = gy; a.z = z;
                }
                a.live = true; a.t = Math.random() * 6; a.face = Math.random() * 6.283;
                a.tx = a.x; a.tz = a.z; a.flee = 0; a.hop = Math.random() * 6; a.fly = 0;
                a.state = 'idle'; a.hold = 1 + Math.random() * 3; a.vu = false;
                return true;
            }
            return false;
        },

        // ---------------------------------------------------------
        update(dt, P, ctx) {
            if (!this._ready || ctx.paused) return;
            if (LM.world.mode !== 'survival') { for (const k in this.pools) this.pools[k].mesh.count = 0; this._wings.count = 0; return; }
            this._t += dt;

            // Repeuplement progressif : une tentative par espèce et par seconde, pas plus
            this._scan -= dt;
            const repeuple = this._scan <= 0;
            if (repeuple) this._scan = 1;

            const night = ctx.night;
            for (const kind in this.pools) {
                const pool = this.pools[kind], m = pool.mesh;
                let n = 0, wn = 0;
                for (const a of pool.list) {
                    if (!a.live) {
                        // la nuit, les oiseaux et les lapins se font rares
                        if (repeuple && !(night && (kind === 'bird' || kind === 'rabbit')) && Math.random() < 0.5) this._spawn(kind, a, P);
                        if (!a.live) continue;
                    }
                    const d = Math.hypot(a.x - P.x, a.z - P.z);
                    if (d > 78) { a.live = false; continue; }           // trop loin : la place est rendue au pool
                    // 3.19 — Observation : croiser une bête de près fait avancer les quêtes de faune
                    if (d < 13 && !a.vu) { a.vu = true; LM.sidequests && LM.sidequests.onAnimal(kind); }
                    // Loin du joueur, on n'anime qu'une image sur trois : personne ne le voit,
                    // et le coût de la faune lointaine tombe des deux tiers.
                    if (d > 45) {
                        a.skip = (a.skip || 0) + 1;
                        if (a.skip % 3) { if (n < m.instanceMatrix.count) n++; continue; }
                        this._move(kind, a, dt * 3, P, d);
                    } else this._move(kind, a, dt, P, d);
                    // pose
                    this._e.set(0, a.face, kind === 'fish' ? Math.sin(a.t * 6) * 0.12 : 0, 'YXZ');
                    this._q.setFromEuler(this._e);
                    this._m.compose(this._v.set(a.x, a.y + (a.lift || 0), a.z), this._q, this._s.set(1, 1, 1));
                    if (n < m.instanceMatrix.count) { this._m.toArray(m.instanceMatrix.array, n * 16); n++; }
                    // ailes du corbeau en vol
                    if (kind === 'crow' && !a.perch) {
                        const flap = Math.sin(a.t * 14) * 0.7;
                        for (const sgn of [1, -1]) {
                            this._e.set(0, a.face, sgn * flap, 'YXZ');
                            this._q.setFromEuler(this._e);
                            this._m.compose(this._v.set(a.x, a.y + (a.lift || 0) + 0.18, a.z), this._q, this._s.set(1, 1, sgn));
                            if (wn < this._wings.instanceMatrix.count) { this._m.toArray(this._wings.instanceMatrix.array, wn * 16); wn++; }
                        }
                    }
                }
                m.count = n;
                m.instanceMatrix.needsUpdate = true;
                if (kind === 'crow') { this._wings.count = wn; this._wings.instanceMatrix.needsUpdate = true; }
            }
        },

        // Déplacements : simples, sans recherche de chemin, et toujours au ras du sol
        _move(kind, a, dt, P, d) {
            const W = LM.world;
            a.t += dt;
            a.ai = (a.ai || 0) - dt;
            const decide = a.ai <= 0;
            if (decide) a.ai = AI;

            if (kind === 'fish') {
                // petits allers-retours sous la surface, demi-tour si l'on sort de l'eau
                if (decide) {
                    if (Math.random() < 0.04) a.face += (Math.random() - 0.5) * 2;
                    const nx = a.x + Math.cos(a.face) * 0.6, nz = a.z + Math.sin(a.face) * 0.6;
                    if (!W.isWater(nx, nz, W.terrainHeight(nx, nz))) a.face += 2.2 + Math.random();
                }
                const sp = 0.55 + Math.sin(a.t * 2) * 0.2;
                a.x += Math.cos(a.face) * sp * dt; a.z += Math.sin(a.face) * sp * dt;
                a.lift = Math.sin(a.t * 1.6) * 0.1;
                return;
            }

            if (kind === 'crow') {
                if (a.perch) {
                    // posé : il s'envole quand on approche, lui ou un habitant du camp
                    a.lift = 0;
                    if (d < 9) { a.perch = false; a.fly = 4 + Math.random() * 4; a.face = Math.atan2(a.z - P.z, a.x - P.x); }
                    else if (decide && Math.random() < 0.004) { a.perch = false; a.fly = 3 + Math.random() * 4; }
                } else {
                    a.fly -= dt;
                    a.x += Math.cos(a.face) * 3.4 * dt; a.z += Math.sin(a.face) * 3.4 * dt;
                    if (decide) a.gy = W.groundAt(a.x, a.z);
                    const gy = a.gy === undefined ? null : a.gy;
                    const cible = (gy === null ? a.y : gy) + (a.fly > 0 ? 6 + Math.sin(a.t * 0.7) * 1.6 : 0.02);
                    a.y += (cible - a.y) * Math.min(1, dt * 1.6);
                    if (decide && Math.random() < 0.05) a.face += (Math.random() - 0.5) * 0.8;
                    if (a.fly <= 0 && gy !== null && Math.abs(a.y - gy) < 0.2) { a.perch = true; a.y = gy; }
                }
                return;
            }

            if (kind === 'bird') {
                // perché : il pivote, et change d'arbre de temps en temps
                a.lift = Math.sin(a.t * 3) * 0.015;
                if (decide) {
                    if (Math.random() < 0.02) a.face += (Math.random() - 0.5) * 2.4;
                    if (d < 6 || Math.random() < 0.004) { a.live = false; }   // il s'en va : il réapparaîtra ailleurs
                }
                return;
            }

            // lapin et cerf : marche tranquille, fuite si l'on approche
            const peur = kind === 'deer' ? 22 : 8;
            if (d < peur) { a.flee = kind === 'deer' ? 5 : 2.4; a.face = Math.atan2(a.z - P.z, a.x - P.x); }
            if (a.flee > 0) {
                a.flee -= dt;
                const sp = kind === 'deer' ? 6.5 : 4.2;
                this._step(a, sp, dt, W, decide);
                a.lift = kind === 'rabbit' ? Math.abs(Math.sin(a.t * 13)) * 0.3 : Math.abs(Math.sin(a.t * 7)) * 0.12;
                return;
            }
            if (a.state === 'idle') {
                a.hold -= dt;
                a.lift = kind === 'rabbit' ? 0 : Math.sin(a.t * 1.2) * 0.02;
                if (a.hold <= 0) { a.state = 'walk'; a.hold = 1.5 + Math.random() * 4; a.face += (Math.random() - 0.5) * 2.4; }
            } else {
                a.hold -= dt;
                const sp = kind === 'deer' ? 1.3 : 1.5;
                this._step(a, sp, dt, W, decide);
                a.lift = kind === 'rabbit' ? Math.abs(Math.sin(a.t * 7)) * 0.16 : 0;
                if (decide && Math.random() < 0.08) a.face += (Math.random() - 0.5) * 0.6;
                if (a.hold <= 0) { a.state = 'idle'; a.hold = 1 + Math.random() * 4; }
            }
        },

        // Un pas : refusé s'il mène dans l'eau, dans un mur ou dans le vide.
        // Le sol n'est interrogé qu'au pas d'IA (10 Hz) : entre deux, la bête glisse vers
        // la hauteur connue. C'est invisible à l'œil et dix fois moins coûteux.
        _step(a, sp, dt, W, decide) {
            const nx = a.x + Math.cos(a.face) * sp * dt, nz = a.z + Math.sin(a.face) * sp * dt;
            if (decide) {
                const gy = W.groundAt(nx, nz);
                if (gy === null || Math.abs(gy - a.y) > 1.2 || W.isWater(nx, nz, W.terrainHeight(nx, nz))) {
                    a.face += 1.8 + Math.random();
                    return;
                }
                a.gy = gy;
            }
            a.x = nx; a.z = nz;
            if (a.gy !== undefined) a.y += (a.gy - a.y) * Math.min(1, dt * 8);
        },
    };
})();
