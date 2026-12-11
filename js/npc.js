// =============================================================
// PNJ DU CAMP (3.14) — décor vivant, rien d'autre
//
// Trois habitants : un forgeron, un explorateur, un marchand ambulant.
// Ils marchent, s'arrêtent, regardent autour d'eux, travaillent et se croisent.
//
// Ce module est volontairement isolé du reste du jeu :
//   - il ne lit ni n'écrit aucune sauvegarde ;
//   - il ne pose ni ne retire un seul bloc (la génération du monde est intacte) ;
//   - il n'ajoute aucune ressource, aucun échange, aucune statistique ;
//   - le joueur ne peut ni les toucher ni les frapper : ce sont des meshes, pas des entités.
//
// Coût : 3 personnages d'une dizaine de boîtes, une charrette, une enclume.
// L'IA ne tourne que dix fois par seconde et seulement si le joueur est près du camp.
// =============================================================
LM.npc = (function () {
    const AI_STEP = 0.1;          // l'IA réfléchit 10 fois par seconde ; le mouvement, lui, est continu
    const SEE = 70;               // au-delà, les PNJ sont masqués et ne coûtent plus rien
    const SPARKS = 26;

    const lam = (c) => new THREE.MeshLambertMaterial({ color: c });
    const box = (w, h, d, mat, x, y, z) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, y, z);
        return m;
    };
    // Membre articulé : le pivot est en haut (épaule ou hanche), la boîte pend en dessous
    const limb = (w, h, d, mat, x, y, z) => {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        g.add(box(w, h, d, mat, 0, -h / 2, 0));
        return g;
    };

    // Points d'intérêt du camp, en coordonnées relatives à la base.
    // 'lit' : éclairé la nuit (feu de camp, perches à lanterne) — les PNJ y restent volontiers.
    const ANCHORS = [
        { x: -5.2, z: -0.6, kind: 'anvil', lit: false },
        { x: -6.1, z: -2.1, kind: 'tools', lit: false },
        { x: 5.7, z: -3.7, kind: 'crates', lit: false },
        { x: 6.9, z: -4.6, kind: 'barrels', lit: false },
        { x: 5.3, z: 4.9, kind: 'sacks', lit: false },
        { x: -4.5, z: 4.5, kind: 'fire', lit: true },
        { x: -2.6, z: -5.6, kind: 'laundry', lit: false },
        { x: 7.4, z: 3.2, kind: 'cart', lit: false },
        { x: -7, z: 5, kind: 'lantern', lit: true },
        { x: 7, z: 5, kind: 'lantern', lit: true },
        { x: -7, z: -6, kind: 'lantern', lit: true },
        { x: 7, z: -6, kind: 'lantern', lit: true },
        { x: 0, z: 7, kind: 'view', lit: true },
        { x: -8.5, z: 1.5, kind: 'view', lit: false },
    ];

    return {
        _ready: false,
        scene: null,
        list: [],

        init(scene) {
            this.scene = scene;
            this._ready = true;
            this._build();
        },
        reset() { this._clear(); this._build(); },

        _clear() {
            if (this.root) { this.scene.remove(this.root); }
            this.root = null; this.list = []; this.sparks = null; this._retry = 0;
        },

        // Construction différée : tant que le camp n'est pas chargé, groundAt ne répond pas
        _build() {
            this.root = null;
            if (!this.scene || LM.world.mode !== 'survival' || !LM.world.base) return;
            const B = LM.world.base;
            const gy = LM.world.groundAt(B.x, B.z);
            if (gy === null) return;

            const root = new THREE.Group();
            this.base = B; this.gy = gy;

            // ---- enclume et billot du forgeron (décor, non solide) ----
            const steel = lam(0x55585f), dark = lam(0x3c3f45), wood = lam(0x6b4a2b);
            const anvil = new THREE.Group();
            anvil.position.set(B.x - 5.2, this._ground(-5.2, -0.6), B.z - 0.6);
            anvil.add(box(0.5, 0.42, 0.5, wood, 0, 0.21, 0));            // billot
            anvil.add(box(0.46, 0.14, 0.26, steel, 0, 0.49, 0));         // table
            anvil.add(box(0.2, 0.1, 0.2, dark, 0, 0.6, 0));              // bigorne
            anvil.add(box(0.26, 0.08, 0.22, steel, 0.3, 0.52, 0));
            root.add(anvil);
            this.anvil = { x: B.x - 5.2, y: anvil.position.y + 0.56, z: B.z - 0.6 };

            // ---- étincelles de la forge : un seul nuage de points réutilisé ----
            const pos = new Float32Array(SPARKS * 3);
            const sg = new THREE.BufferGeometry();
            sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            this.sparks = new THREE.Points(sg, new THREE.PointsMaterial({
                color: 0xffb347, size: 0.09, transparent: true, opacity: 0, depthWrite: false,
                blending: THREE.AdditiveBlending, fog: false,
            }));
            this.sparks.frustumCulled = false;
            this.sparks.visible = false;
            this._sp = [];
            for (let i = 0; i < SPARKS; i++) this._sp.push({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, t: 0 });
            root.add(this.sparks);

            // ---- les trois habitants ----
            this.list = [
                this._smith(), this._scout(), this._trader(),
            ];
            for (const n of this.list) root.add(n.g);

            // ---- le chat du camp et le chien de l'explorateur ----
            this.cat = this._cat(B);
            root.add(this.cat.g);
            this.dog = this._dog(B);
            root.add(this.dog.g);

            // ---- charrette du marchand ----
            this.cart = this._cart();
            root.add(this.cart.g);

            this.scene.add(root);
            this.root = root;
            this._chatCd = 12;
        },

        _ground(dx, dz) {
            const y = LM.world.groundAt(this.base.x + dx, this.base.z + dz);
            return y === null ? this.gy : y;
        },

        // ---------------------------------------------------------
        // Corps : un personnage en boîtes, dans le style du monde
        // ---------------------------------------------------------
        _body(skin, cloth, boots) {
            const g = new THREE.Group();
            const mSkin = lam(skin), mCloth = lam(cloth), mBoot = lam(boots);
            const legL = limb(0.2, 0.72, 0.2, mBoot, 0.13, 0.78, 0);
            const legR = limb(0.2, 0.72, 0.2, mBoot, -0.13, 0.78, 0);
            const torso = box(0.5, 0.62, 0.28, mCloth, 0, 1.09, 0);
            const armL = limb(0.16, 0.6, 0.18, mCloth, 0.33, 1.34, 0);
            const armR = limb(0.16, 0.6, 0.18, mCloth, -0.33, 1.34, 0);
            armL.add(box(0.16, 0.14, 0.18, mSkin, 0, -0.67, 0));         // main
            armR.add(box(0.16, 0.14, 0.18, mSkin, 0, -0.67, 0));
            const head = new THREE.Group();
            head.position.set(0, 1.4, 0);
            head.add(box(0.4, 0.4, 0.38, mSkin, 0, 0.2, 0));
            const eye = lam(0x2a2320);
            head.add(box(0.07, 0.07, 0.03, eye, 0.1, 0.24, 0.2));
            head.add(box(0.07, 0.07, 0.03, eye, -0.1, 0.24, 0.2));
            g.add(legL, legR, torso, armL, armR, head);
            return { g, legL, legR, armL, armR, head, torso };
        },

        _smith() {
            const p = this._body(0xc08a5e, 0x5a4a3a, 0x3f352c);
            // tablier de cuir et bandeau
            p.g.add(box(0.46, 0.5, 0.07, lam(0x7a4a24), 0, 1.02, 0.17));
            p.head.add(box(0.42, 0.1, 0.4, lam(0x8c3b2a), 0, 0.37, 0));
            // marteau dans la main droite
            const h = new THREE.Group();
            h.add(box(0.06, 0.42, 0.06, lam(0x6b4a2b), 0, -0.2, 0));
            h.add(box(0.2, 0.14, 0.14, lam(0x55585f), 0, -0.42, 0));
            h.position.set(0, -0.6, 0.04);
            p.armR.add(h);
            return this._npc('smith', p, 1.05, ['anvil', 'crates', 'tools', 'anvil', 'fire']);
        },

        _scout() {
            const p = this._body(0xd2a176, 0x4a5a46, 0x4a3b2e);
            // sac à dos, gourde, chapeau à larges bords
            p.g.add(box(0.38, 0.44, 0.22, lam(0x6b5a3a), 0, 1.12, -0.24));
            p.g.add(box(0.14, 0.18, 0.14, lam(0x8a6a3a), 0.24, 0.98, -0.22));
            p.head.add(box(0.56, 0.06, 0.56, lam(0x6a5436), 0, 0.38, 0));
            p.head.add(box(0.34, 0.14, 0.34, lam(0x6a5436), 0, 0.45, 0));
            // carte dépliée, cachée tant qu'il ne la consulte pas
            const map = box(0.42, 0.3, 0.02, lam(0xe0d2ab), 0, -0.6, 0.18);
            map.rotation.x = -0.9;
            map.visible = false;
            p.armL.add(map);
            p.map = map;
            return this._npc('scout', p, 1.2, ['view', 'lantern', 'fire', 'view', 'laundry', 'crates']);
        },

        _trader() {
            const p = this._body(0xbb8a62, 0x6a4457, 0x463a30);
            p.g.add(box(0.5, 0.2, 0.3, lam(0x8a6a3a), 0, 0.84, 0));      // ceinture large
            p.g.add(box(0.2, 0.24, 0.14, lam(0x9a7a4a), 0.3, 0.95, 0.1)); // besace
            p.head.add(box(0.44, 0.12, 0.42, lam(0x4a3a56), 0, 0.38, 0)); // toque
            return this._npc('trader', p, 0.9, ['cart', 'sacks', 'barrels', 'sacks', 'fire']);
        },

        _npc(kind, parts, speed, tour) {
            const a = ANCHORS.find(k => k.kind === tour[0]) || ANCHORS[0];
            return {
                kind, parts, g: parts.g, speed, tour, ti: 0,
                x: this.base.x + a.x, z: this.base.z + a.z, y: this._ground(a.x, a.z),
                tx: this.base.x + a.x, tz: this.base.z + a.z,
                face: 0, want: 0, state: 'walk', t: 0, step: 0, ai: Math.random() * AI_STEP,
                headT: 0, headA: 0, work: 0, wander: 0, away: 0,
            };
        },

        // Chat roulé en boule près du feu : il respire, remue la queue, s'étire parfois
        _cat(B) {
            const g = new THREE.Group();
            const lam2 = (c) => new THREE.MeshLambertMaterial({ color: c });
            const fur = 0xb9793f, dark = 0x8e5a2b;
            const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 0.3), lam2(fur));
            body.position.y = 0.11; g.add(body);
            const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.2), lam2(fur));
            head.position.set(0.22, 0.14, 0.02); g.add(head);
            for (const sgn of [-1, 1]) {
                const ear = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.05), lam2(dark));
                ear.position.set(0.22, 0.26, sgn * 0.06); g.add(ear);
            }
            const tail = new THREE.Group();
            tail.position.set(-0.22, 0.1, 0);
            const tm = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 0.07), lam2(dark));
            tm.position.x = -0.15; tail.add(tm);
            g.add(tail);
            const x = B.x - 3.6, z = B.z + 5.2;
            g.position.set(x, this._ground(-3.6, 5.2), z);
            g.rotation.y = 2.1;
            return { g, body, head, tail, t: 0, stretch: 0 };
        },

        // Chien : il suit l'explorateur de loin, et va souvent se coucher près du feu
        _dog(B) {
            const g = new THREE.Group();
            const lam2 = (c) => new THREE.MeshLambertMaterial({ color: c });
            const fur = 0x6f5236, dark = 0x55402a;
            const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.3, 0.3), lam2(fur));
            body.position.y = 0.42; g.add(body);
            const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.24), lam2(fur));
            head.position.set(0.4, 0.56, 0); g.add(head);
            const snout = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.14), lam2(dark));
            snout.position.set(0.55, 0.5, 0); g.add(snout);
            for (const sgn of [-1, 1]) {
                const ear = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.14, 0.1), lam2(dark));
                ear.position.set(0.34, 0.72, sgn * 0.09); g.add(ear);
            }
            const legs = [];
            for (const [lx, lz] of [[0.22, 0.11], [0.22, -0.11], [-0.22, 0.11], [-0.22, -0.11]]) {
                const l = new THREE.Group();
                l.position.set(lx, 0.3, lz);
                l.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.3, 0.1), lam2(dark)).translateY(-0.15));
                g.add(l); legs.push(l);
            }
            const tail = new THREE.Group();
            tail.position.set(-0.32, 0.5, 0);
            tail.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.07), lam2(fur)).translateX(-0.11));
            g.add(tail);
            const x = B.x - 4.8, z = B.z + 4.2;
            return { g, body, head, tail, legs, x, z, y: this._ground(-4.8, 4.2),
                     face: 0, want: 0, state: 'fire', t: 0, hold: 6, step: 0 };
        },

        _cart() {
            const g = new THREE.Group();
            const wood = lam(0x7a5430), dark = lam(0x5a3f24), iron = lam(0x4a4a50);
            g.add(box(1.3, 0.12, 0.8, wood, 0, 0.52, 0));                 // plateau
            for (const [x, z, w, d] of [[0, -0.4, 1.3, 0.08], [0, 0.4, 1.3, 0.08], [-0.65, 0, 0.08, 0.8]])
                g.add(box(w, 0.34, d, dark, x, 0.72, z));                 // ridelles
            for (const sx of [-0.45, 0.45]) {                             // roues
                const w = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 10), iron);
                w.rotation.x = Math.PI / 2; w.position.set(sx, 0.34, 0.45);
                g.add(w);
                const w2 = w.clone(); w2.position.z = -0.45; g.add(w2);
            }
            g.add(box(0.1, 0.08, 0.9, dark, 0.78, 0.62, 0));              // brancards
            // marchandises
            g.add(box(0.4, 0.36, 0.36, lam(0x8a6338), -0.3, 0.76, 0.1));
            g.add(box(0.3, 0.3, 0.3, lam(0x9a7a4a), 0.2, 0.73, -0.12));
            const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.3, 8), lam(0x6a7a5a));
            jar.position.set(0.35, 0.73, 0.2); g.add(jar);
            const wheels = g.children.filter(c => c.geometry && c.geometry.type === 'CylinderGeometry' && c.rotation.x !== 0);
            return { g, wheels, x: this.base.x + 7.4, z: this.base.z + 3.2, face: 0 };
        },

        // ---------------------------------------------------------
        // Mise à jour
        // ---------------------------------------------------------
        update(dt, P, ctx) {
            if (!this._ready) return;
            if (!this.root) {
                if (LM.world.mode !== 'survival') return;
                this._retry = (this._retry || 0) + dt;
                if (this._retry > 2) { this._retry = 0; this._build(); }
                return;
            }
            const near = Math.hypot(P.x - this.base.x, P.z - this.base.z) < SEE;
            this.root.visible = near;
            if (!near || ctx.paused) return;

            this._chatCd -= dt;
            for (const n of this.list) this._tick(n, dt, ctx);
            this._updateCat(dt);
            this._updateDog(dt, ctx);
            this._meet(dt);
            this._updateCart(dt);
            this._updateSparks(dt);
        },

        // --- une seconde d'un PNJ ---
        _tick(n, dt, ctx) {
            n.t += dt;
            n.ai -= dt;
            const decide = n.ai <= 0;
            if (decide) n.ai = AI_STEP;

            if (n.state === 'away') {                     // le marchand est parti sur la route
                n.away -= dt;
                n.g.visible = false;
                if (n.kind === 'trader') this.feeding = null;
                if (n.away <= 0) {
                    n.g.visible = true;
                    n.state = 'walk'; n.t = 0;
                    const a = this._anchor(n, ctx);
                    n.x = this.base.x + Math.cos(n.face) * 26; n.z = this.base.z + Math.sin(n.face) * 26;
                    n.tx = this.base.x + a.x; n.tz = this.base.z + a.z;
                }
                return;
            }

            if (n.state === 'walk') {
                const dx = n.tx - n.x, dz = n.tz - n.z;
                const d = Math.hypot(dx, dz);
                if (d < 0.45) {
                    // arrivé : on observe, et certains lieux appellent un geste de métier
                    n.state = n.kind === 'smith' && n.atKind === 'anvil' ? 'work' : 'idle';
                    n.t = 0; n.hold = 2 + Math.random() * 4;
                    if (n.kind === 'scout' && n.atKind === 'view') n.hold += 3;
                    // le marchand nourrit les poules quand il passe près des sacs
                    if (n.kind === 'trader' && n.atKind === 'sacks' && Math.random() < 0.8) { n.state = 'feed'; n.hold = 7 + Math.random() * 5; }
                    // l'explorateur s'assoit parfois au coin du feu
                    if (n.kind === 'scout' && n.atKind === 'fire' && Math.random() < 0.5) { n.state = 'sit'; n.hold = 8 + Math.random() * 8; }
                } else {
                    // petite oscillation de trajectoire : personne ne marche en ligne droite
                    n.wander += dt * 0.9;
                    n.want = Math.atan2(dz, dx) + Math.sin(n.wander) * 0.18;
                    const sp = n.speed * (n.kind === 'trader' ? 0.8 : 1);
                    const nx = n.x + Math.cos(n.want) * sp * dt, nz = n.z + Math.sin(n.want) * sp * dt;
                    if (decide && this._blocked(nx, nz, n.y)) {
                        // mur, atelier ou caisse devant : on change de but plutôt que de forcer
                        const a = this._anchor(n, ctx);
                        n.tx = this.base.x + a.x; n.tz = this.base.z + a.z; n.atKind = a.kind;
                    } else { n.x = nx; n.z = nz; }
                    n.step += dt * sp * 4.2;
                }
            } else {
                n.hold -= dt;
                if (n.state === 'work') {
                    // forge : une frappe toutes les 4 à 8 secondes
                    n.work -= dt;
                    if (n.work <= 0) { n.work = 4 + Math.random() * 4; n.strike = 0.55; }
                    if (n.strike > 0) {
                        n.strike -= dt;
                        const k = 1 - n.strike / 0.55;
                        n.parts.armR.rotation.x = -2.1 + Math.min(1, k * 2.6) * 2.9;   // lever puis abattre
                        if (n.strike > 0 && n.strike - dt <= 0.16 && !n.hit) { n.hit = true; this._spark(); }
                    } else { n.hit = false; n.parts.armR.rotation.x *= 0.85; }
                    if (n.hold <= 0 && n.strike <= 0) this._next(n, ctx);
                } else if (n.state === 'chat') {
                    if (n.hold <= 0) this._next(n, ctx);
                } else if (n.state === 'feed') {
                    // le marchand jette du grain : un geste du bras toutes les deux secondes
                    n.feedT = (n.feedT || 0) - dt;
                    if (n.feedT <= 0) { n.feedT = 1.6 + Math.random(); n.parts.armR.rotation.x = -1.3; }
                    else n.parts.armR.rotation.x *= 0.88;
                    this.feeding = { x: n.x, z: n.z, t: 4 };
                    if (n.hold <= 0) { this.feeding = null; this._next(n, ctx); }
                } else if (n.state === 'sit') {
                    // l'explorateur assis près du feu : corps abaissé, jambes repliées
                    n.parts.legL.rotation.x = -1.4; n.parts.legR.rotation.x = -1.4;
                    n.sitY = Math.min(0.42, (n.sitY || 0) + dt * 0.8);
                    if (n.hold <= 0) { n.sitY = 0; n.parts.legL.rotation.x = n.parts.legR.rotation.x = 0; this._next(n, ctx); }
                } else {
                    // au repos : il regarde autour de lui, s'étire, consulte sa carte
                    if (n.kind === 'scout' && n.atKind === 'view' && n.hold < 3 && n.parts.map) {
                        n.parts.map.visible = true;
                        n.parts.armL.rotation.x = -1.15;
                        n.parts.armR.rotation.x = -0.95;
                    }
                    if (n.kind === 'smith' && n.hold > 0 && n.hold < 1.2) {            // il s'étire
                        n.parts.armL.rotation.x = n.parts.armR.rotation.x = -2.2;
                    }
                    if (n.hold <= 0) this._next(n, ctx);
                }
            }

            // --- regard : la tête tourne doucement, indépendamment du corps ---
            n.headT -= dt;
            if (n.headT <= 0) { n.headT = 1.4 + Math.random() * 2.6; n.headA = (Math.random() - 0.5) * 1.5; }
            // Le forgeron lève les yeux sur qui passe devant son atelier
            if (n.kind === 'smith') {
                let near = null, nd = 5;
                for (const o of this.list) {
                    if (o === n || !o.g.visible) continue;
                    const dd = Math.hypot(o.x - n.x, o.z - n.z);
                    if (dd < nd) { nd = dd; near = o; }
                }
                if (near) {
                    let a = Math.atan2(near.z - n.z, near.x - n.x) - (-n.face + Math.PI / 2);
                    while (a > Math.PI) a -= 6.283;
                    while (a < -Math.PI) a += 6.283;
                    n.headA = Math.max(-1.2, Math.min(1.2, -a));
                    n.headT = 1.2;
                }
            }
            if (n.kind === 'scout' && n.state === 'idle' && n.atKind === 'view') n.headA = -0.25;   // il regarde le ciel
            n.parts.head.rotation.y += (n.headA - n.parts.head.rotation.y) * Math.min(1, dt * 2.2);
            n.parts.head.rotation.x += ((n.kind === 'scout' && n.atKind === 'view' && n.hold > 2 ? -0.3 : 0) - n.parts.head.rotation.x) * Math.min(1, dt * 2);

            // --- orientation et pose ---
            let diff = (-n.want + Math.PI / 2) - n.face;
            while (diff > Math.PI) diff -= 6.283;
            while (diff < -Math.PI) diff += 6.283;
            n.face += diff * Math.min(1, dt * 4);
            if (decide) {
                const gy = LM.world.groundAt(n.x, n.z);
                if (gy !== null) n.ty = gy;
            }
            n.y += ((n.ty === undefined ? n.y : n.ty) - n.y) * Math.min(1, dt * 6);
            n.g.position.set(n.x, n.y - (n.sitY || 0), n.z);
            n.g.rotation.y = n.face;

            // balancement des membres pendant la marche, bras au repos sinon
            if (n.state === 'walk') {
                const s = Math.sin(n.step) * 0.5;
                n.parts.legL.rotation.x = s; n.parts.legR.rotation.x = -s;
                n.parts.armL.rotation.x = -s * 0.7; n.parts.armR.rotation.x = s * 0.7;
                n.g.position.y += Math.abs(Math.sin(n.step)) * 0.035;
                if (n.parts.map) n.parts.map.visible = false;
            } else if (n.state !== 'work') {
                for (const l of [n.parts.legL, n.parts.legR]) l.rotation.x *= 0.88;
                if (!(n.kind === 'scout' && n.parts.map && n.parts.map.visible) && !(n.kind === 'smith' && n.hold < 1.2 && n.hold > 0)) {
                    n.parts.armL.rotation.x *= 0.9; n.parts.armR.rotation.x *= 0.9;
                }
            }
        },

        // Choix du point suivant : la tournée du métier, avec un détour de temps en temps.
        // La nuit, les PNJ préfèrent nettement les coins éclairés.
        _anchor(n, ctx) {
            const night = ctx && ctx.night;
            if (night && Math.random() < 0.7) {
                const lit = ANCHORS.filter(a => a.lit);
                return lit[Math.floor(Math.random() * lit.length)];
            }
            if (Math.random() < 0.3) return ANCHORS[Math.floor(Math.random() * ANCHORS.length)];
            n.ti = (n.ti + 1) % n.tour.length;
            const k = n.tour[n.ti];
            const same = ANCHORS.filter(a => a.kind === k);
            return same[Math.floor(Math.random() * same.length)] || ANCHORS[0];
        },

        _next(n, ctx) {
            if (n.parts.map) n.parts.map.visible = false;
            // Le marchand repart parfois sur la route, puis revient plus tard
            if (n.kind === 'trader' && Math.random() < 0.16) {
                n.state = 'away'; n.away = 50 + Math.random() * 70;
                n.face = Math.random() * 6.283;
                return;
            }
            const a = this._anchor(n, ctx);
            n.tx = this.base.x + a.x; n.tz = this.base.z + a.z; n.atKind = a.kind;
            n.state = 'walk'; n.t = 0;
        },

        // Un pas est bloqué si un bloc plein se trouve à hauteur de poitrine,
        // ou si l'on sort de la zone du camp. Aucun calcul de chemin : on change de but.
        _blocked(x, z, y) {
            if (Math.hypot(x - this.base.x, z - this.base.z) > 11.5) return true;
            const W = LM.world;
            return W.isSolid(Math.floor(x), Math.floor(y) + 1, Math.floor(z))
                || W.isSolid(Math.floor(x), Math.floor(y), Math.floor(z));
        },

        // Petites scènes : deux PNJ qui se croisent s'arrêtent quelques secondes face à face
        _meet(dt) {
            if (this._chatCd > 0) return;
            for (let i = 0; i < this.list.length; i++) for (let j = i + 1; j < this.list.length; j++) {
                const a = this.list[i], b = this.list[j];
                if (a.state === 'away' || b.state === 'away') continue;
                if (a.state === 'chat' || b.state === 'chat') continue;
                if (Math.hypot(a.x - b.x, a.z - b.z) > 3.2) continue;
                const d = 3 + Math.random() * 3;
                for (const [m, o] of [[a, b], [b, a]]) {
                    m.state = 'chat'; m.hold = d;
                    m.want = Math.atan2(o.z - m.z, o.x - m.x);
                    m.headA = 0;
                }
                this._chatCd = 18 + Math.random() * 22;
                return;
            }
        },

        // La charrette suit le marchand quand il marche, et reste garée sinon
        _updateCart(dt) {
            const c = this.cart, t = this.list.find(n => n.kind === 'trader');
            if (!c || !t) return;
            c.g.visible = t.g.visible;
            if (!c.g.visible) return;
            const bx = t.x - Math.cos(t.want) * 1.5, bz = t.z - Math.sin(t.want) * 1.5;
            const moving = t.state === 'walk';
            const k = Math.min(1, dt * (moving ? 2.2 : 0.8));
            c.x += (bx - c.x) * k; c.z += (bz - c.z) * k;
            const gy = LM.world.groundAt(c.x, c.z);
            c.g.position.set(c.x, gy === null ? this.gy : gy, c.z);
            let diff = (-t.want + Math.PI / 2) - c.face;
            while (diff > Math.PI) diff -= 6.283;
            while (diff < -Math.PI) diff += 6.283;
            c.face += diff * Math.min(1, dt * 3);
            c.g.rotation.y = c.face;
            if (moving) for (const w of c.wheels) w.rotation.y += dt * 4;
        },

        // Le chat dort près du feu : respiration lente, queue qui remue, étirement de temps en temps
        _updateCat(dt) {
            const c = this.cat;
            if (!c) return;
            c.t += dt;
            c.body.scale.y = 1 + Math.sin(c.t * 1.1) * 0.07;           // il respire
            c.tail.rotation.y = Math.sin(c.t * 0.7) * 0.5;
            c.stretch -= dt;
            if (c.stretch < -14) c.stretch = 2.2;                      // étirement toutes les 16 s environ
            if (c.stretch > 0) {
                const k = Math.sin((1 - c.stretch / 2.2) * Math.PI);
                c.body.scale.x = 1 + k * 0.35;
                c.head.position.x = 0.22 + k * 0.12;
                c.head.rotation.z = -k * 0.4;
            } else { c.body.scale.x += (1 - c.body.scale.x) * Math.min(1, dt * 3); c.head.rotation.z *= 0.9; }
        },

        // Le chien accompagne l'explorateur, puis va se coucher près du feu
        _updateDog(dt, ctx) {
            const d = this.dog;
            if (!d) return;
            d.t += dt; d.hold -= dt;
            const scout = this.list.find(n => n.kind === 'scout');
            const feu = { x: this.base.x - 4.5, z: this.base.z + 4.5 };
            if (d.hold <= 0) {
                d.hold = 10 + Math.random() * 18;
                d.state = d.state === 'fire' ? 'follow' : 'fire';      // il alterne : suivre, se coucher
            }
            let tx, tz;
            if (d.state === 'follow' && scout && scout.g.visible) { tx = scout.x - Math.cos(scout.want) * 1.4; tz = scout.z - Math.sin(scout.want) * 1.4; }
            else { tx = feu.x + 1.3; tz = feu.z + 0.9; }
            const dx = tx - d.x, dz = tz - d.z, dist = Math.hypot(dx, dz);
            const couche = d.state === 'fire' && dist < 0.9;
            if (dist > 0.8) {
                d.want = Math.atan2(dz, dx);
                const sp = Math.min(2.6, 0.9 + dist * 0.4);
                d.x += Math.cos(d.want) * sp * dt; d.z += Math.sin(d.want) * sp * dt;
                d.step += dt * sp * 4;
                for (let i = 0; i < 4; i++) d.legs[i].rotation.x = Math.sin(d.step + (i % 2) * 3.14) * 0.5;
                d.body.position.y = 0.42;
                d.head.position.y = 0.56;
            } else if (couche) {
                // couché : le corps s'abaisse, la queue bat doucement
                d.body.position.y += (0.2 - d.body.position.y) * Math.min(1, dt * 2);
                d.head.position.y += (0.3 - d.head.position.y) * Math.min(1, dt * 2);
                for (const l of d.legs) l.rotation.x *= 0.9;
            }
            d.tail.rotation.y = Math.sin(d.t * (couche ? 2.2 : 6)) * (couche ? 0.4 : 0.8);
            d.gyT = (d.gyT || 0) - dt;
            if (d.gyT <= 0) { d.gyT = 0.2; const g = LM.world.groundAt(d.x, d.z); if (g !== null) d.gy = g; }
            if (d.gy !== undefined) d.y += (d.gy - d.y) * Math.min(1, dt * 6);
            d.face += (((-d.want + Math.PI / 2) - d.face + Math.PI * 3) % 6.283 - Math.PI) * Math.min(1, dt * 4);
            d.g.position.set(d.x, d.y, d.z);
            d.g.rotation.y = d.face;
        },

        // Gerbe d'étincelles à chaque coup de marteau
        _spark() {
            const a = this.anvil;
            for (const p of this._sp) {
                if (p.t > 0) continue;
                p.t = 0.45 + Math.random() * 0.35;
                p.x = a.x; p.y = a.y; p.z = a.z;
                p.vx = (Math.random() - 0.5) * 2.4;
                p.vy = 1.2 + Math.random() * 1.8;
                p.vz = (Math.random() - 0.5) * 2.4;
            }
            this.sparks.visible = true;
            this.sparks.material.opacity = 0.95;
        },
        _updateSparks(dt) {
            if (!this.sparks.visible) return;
            const pos = this.sparks.geometry.attributes.position.array;
            let alive = 0;
            for (let i = 0; i < this._sp.length; i++) {
                const p = this._sp[i];
                if (p.t <= 0) { pos[i * 3 + 1] = -999; continue; }
                p.t -= dt; alive++;
                p.vy -= 7 * dt;
                p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
                pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
            }
            this.sparks.geometry.attributes.position.needsUpdate = true;
            this.sparks.material.opacity = Math.max(0, this.sparks.material.opacity - dt * 1.5);
            if (!alive) this.sparks.visible = false;
        },
    };
})();
