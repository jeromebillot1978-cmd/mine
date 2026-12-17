// =============================================================
// LorenMine 2.2 — Monde vivant : décor instancié, eau animée, lieux visibles de loin
// et ambiance (poussière, feuilles, papillons, lucioles, fumée, braises, étincelles).
//
// Performances :
//  - tout le petit décor est dessiné avec quelques InstancedMesh (1 appel de rendu par type) ;
//  - seul le décor à moins de R blocs du joueur est envoyé au GPU (culling par distance) ;
//  - l'herbe et les fleurs ont une distance plus courte que les rochers et arbustes (LOD) ;
//  - le décor d'une zone est calculé une seule fois à son chargement (ou après une modification) ;
//  - les repères lointains (tour, arbre géant, cristal géant…) n'ont qu'une silhouette simple au-delà du brouillard.
// Le décor ne touche jamais aux blocs : il n'a aucun effet sur les sauvegardes.
// =============================================================
window.LM = window.LM || {};

LM.decor = (function () {
    const C = LM.CFG;
    const CS = C.CHUNK, YMIN = C.Y_MIN, LAYER = CS * CS;
    const ID = LM.BLOCK_ID;
    const uTime = { value: 0 };            // horloge partagée par toutes les animations de shader
    const N_TILES = 10;                    // tuiles de plantes (voir _plantTexture)
    const T = { tallGrass: 0, grass: 1, red: 2, yellow: 3, blue: 4, white: 5, mushRed: 6, mushBrown: 7, fern: 8, deadBush: 9 };

    // Géométrie simple faite de boîtes colorées (chariot cassé, panneau)
    // 3.6 — Boîtes inclinées : même principe que boxesGeometry, mais chaque pièce peut tourner
    // (piquets brisés, boucliers tombés : rien d'aligné sur la grille).
    function tiltedBoxes(parts) {
        const pos = [], nor = [], col = [], o = new THREE.Object3D();
        for (const p of parts) {
            o.position.set(p.x, p.y, p.z);
            o.rotation.set(p.rx || 0, p.ry || 0, p.rz || 0);
            o.scale.set(p.w, p.h, p.d);
            o.updateMatrix();
            const g = new THREE.BoxGeometry(1, 1, 1).applyMatrix4(o.matrix);
            const gp = g.attributes.position.array, gn = g.attributes.normal.array;
            const idx = g.index.array, c = new THREE.Color(p.c);
            for (let i = 0; i < idx.length; i++) {
                const v = idx[i] * 3;
                pos.push(gp[v], gp[v + 1], gp[v + 2]);
                nor.push(gn[v], gn[v + 1], gn[v + 2]);
                const k = gn[v + 1] > 0.5 ? 1 : gn[v + 1] < -0.5 ? 0.55 : 0.8;
                col.push(c.r * k, c.g * k, c.b * k);
            }
            g.dispose();
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        return g;
    }

    function boxesGeometry(parts) {
        const pos = [], nor = [], col = [];
        const F = [[[1, 0, 0], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]]], [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
            [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
            [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]]];
        for (const p of parts) {
            const c = new THREE.Color(p.c);
            for (const [n, q] of F) {
                const k = n[1] > 0 ? 1 : n[1] < 0 ? 0.55 : 0.8;
                for (const t of [0, 1, 2, 0, 2, 3]) {
                    const v = q[t];
                    pos.push(p.x + v[0] * p.w - p.w / 2, p.y + v[1] * p.h, p.z + v[2] * p.d - p.d / 2);
                    nor.push(n[0], n[1], n[2]);
                    col.push(c.r * k, c.g * k, c.b * k);
                }
            }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        return g;
    }

    // Balancement au vent (herbe, fleurs, feuillages) : déplacement continu selon la position dans le monde
    function addSway(mat, amount, opts) {
        opts = opts || {};
        mat.onBeforeCompile = (sh) => {
            sh.uniforms.uTime = uTime;
            sh.vertexShader = 'uniform float uTime;\n' + (opts.tile ? 'attribute float aTile;\n' : '') + sh.vertexShader
                .replace('#include <uv_vertex>', '#include <uv_vertex>\n' + (opts.tile ? `#ifdef USE_UV\n vUv.x = (vUv.x + aTile) / ${N_TILES}.0;\n#endif` : ''))
                .replace('#include <begin_vertex>', `#include <begin_vertex>
                    #ifdef USE_INSTANCING
                    vec3 ip = instanceMatrix[3].xyz;
                    #else
                    vec3 ip = vec3(0.0);
                    #endif
                    float hgt = ${opts.byHeight ? 'clamp(position.y, 0.0, 1.0)' : '1.0'};
                    float w = sin(uTime * 1.6 + ip.x * 0.35 + ip.z * 0.27) + 0.45 * sin(uTime * 2.9 + ip.x * 0.8 - ip.z * 0.5);
                    transformed.x += w * ${amount.toFixed(3)} * hgt;
                    transformed.z += w * ${(amount * 0.6).toFixed(3)} * hgt;`);
        };
        mat.customProgramCacheKey = () => 'sway' + amount + (opts.tile ? 't' : '') + (opts.byHeight ? 'h' : '');
        return mat;
    }

    return {
        R: 52,                 // rayon du décor (blocs)
        enabled: true,
        meshes: {},
        _ready: false,
        _dirty: true,
        _last: null,
        _rebuildT: 0,
        _portals: new Map(),
        _landmarks: [],
        _emitters: { lava: [], vents: [], crystals: [] },

        init(scene) {
            this.scene = scene;
            if (this._ready) return;
            this._ready = true;
            const M = this.meshes;
            const lam = (o) => new THREE.MeshLambertMaterial(o);
            const inst = (geo, mat, max, colors) => {
                const m = new THREE.InstancedMesh(geo, mat, max);
                m.count = 0;
                m.frustumCulled = false;           // les instances sont réparties partout : culling fait à la main (distance)
                m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
                if (colors) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
                scene.add(m);
                return m;
            };
            // Plantes : deux plans croisés, normales vers le haut (éclairées comme le sol)
            const pg = new THREE.BufferGeometry();
            const P = [], U = [], Nn = [], I = [];
            for (let k = 0; k < 2; k++) {
                const a = k * Math.PI / 2 + Math.PI / 4, cx = Math.cos(a) * 0.5, cz = Math.sin(a) * 0.5, b = P.length / 3;
                P.push(-cx, 0, -cz, cx, 0, cz, cx, 1, cz, -cx, 1, -cz);
                U.push(0, 0, 1, 0, 1, 1, 0, 1);
                Nn.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
                I.push(b, b + 1, b + 2, b, b + 2, b + 3);
            }
            pg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
            pg.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
            pg.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
            pg.setIndex(I);
            this._maxPlants = 7000;
            pg.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(this._maxPlants), 1).setUsage(THREE.DynamicDrawUsage));
            M.plants = inst(pg, addSway(lam({ map: this._plantTexture(), alphaTest: 0.5, side: THREE.DoubleSide }), 0.11, { tile: true, byHeight: true }), this._maxPlants);

            const rockG = new THREE.DodecahedronGeometry(0.5, 0); rockG.translate(0, 0.3, 0);
            M.rocks = inst(rockG, lam({}), 1200, true);
            const bushG = new THREE.IcosahedronGeometry(0.55, 0); bushG.translate(0, 0.45, 0);
            M.bushes = inst(bushG, addSway(lam({}), 0.05, { byHeight: true }), 800, true);
            // 3.13 — Arbres : tronc évasé du pied (racines apparentes), branches visibles,
            // et trois couches de feuillage au lieu d'une seule boule.
            const trunkG = new THREE.CylinderGeometry(0.085, 0.3, 1, 6); trunkG.translate(0, 0.5, 0);
            M.trunks = inst(trunkG, lam({ color: 0x6b4a2b }), 600);
            const branchG = new THREE.CylinderGeometry(0.04, 0.085, 1, 4); branchG.translate(0, 0.5, 0);
            M.branches = inst(branchG, lam({ color: 0x5d4425 }), 1400);
            const crownG = new THREE.IcosahedronGeometry(1, 0);
            M.crowns = inst(crownG, addSway(lam({}), 0.07), 4200, true);
            const stumpG = new THREE.CylinderGeometry(0.28, 0.36, 0.45, 7); stumpG.translate(0, 0.225, 0);
            M.stumps = inst(stumpG, lam({ color: 0x7a5530 }), 300);
            // Cristaux : couleur pure qui scintille (indépendante de la nuit)
            const crG = new THREE.OctahedronGeometry(0.35, 0); crG.scale(1, 2.6, 1); crG.translate(0, 0.7, 0);
            const crMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
            crMat.onBeforeCompile = (sh) => {
                sh.uniforms.uTime = uTime;
                sh.vertexShader = 'uniform float uTime;\nvarying float vTw;\n' + sh.vertexShader.replace('#include <begin_vertex>',
                    '#include <begin_vertex>\n#ifdef USE_INSTANCING\nvTw = 0.5 + 0.5 * sin(uTime * 2.4 + instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 1.3 + position.y * 2.0);\n#else\nvTw = 0.5;\n#endif');
                sh.fragmentShader = 'varying float vTw;\n' + sh.fragmentShader.replace('#include <fog_fragment>', 'gl_FragColor.rgb *= 0.72 + 0.45 * vTw;\n#include <fog_fragment>');
            };
            crMat.customProgramCacheKey = () => 'crystal-twinkle';
            M.crystals = inst(crG, crMat, 700, true);
            M.carts = inst(boxesGeometry([
                { x: 0, y: 0.15, z: 0, w: 1.1, h: 0.08, d: 0.7, c: '#5a4632' },
                { x: 0, y: 0.23, z: 0.33, w: 1.1, h: 0.45, d: 0.06, c: '#6e553b' },
                { x: 0.1, y: 0.23, z: -0.33, w: 0.8, h: 0.3, d: 0.06, c: '#6e553b' },
                { x: 0.53, y: 0.23, z: 0, w: 0.06, h: 0.4, d: 0.7, c: '#5a4632' },
                { x: -0.4, y: 0, z: 0.36, w: 0.25, h: 0.25, d: 0.06, c: '#3a3a3e' },
                { x: 0.4, y: 0, z: 0.36, w: 0.25, h: 0.25, d: 0.06, c: '#3a3a3e' },
                { x: -0.7, y: 0, z: -0.2, w: 0.25, h: 0.06, d: 0.25, c: '#3a3a3e' },   // roue tombée
                { x: 0.9, y: 0, z: 0.6, w: 1.4, h: 0.05, d: 0.08, c: '#4b4b50' },      // bout de rail
            ]), lam({ vertexColors: true }), 60);
            // 3.6 — Épaves de guerre semées dans le paysage : palissade brisée, bouclier tombé,
            // roue cassée et planches noircies. Rien n'est aligné : tout penche.
            M.wrecks = inst(tiltedBoxes([
                { x: -0.35, y: 0.45, z: 0.1, w: 0.14, h: 1.1, d: 0.14, rz: 0.42, c: '#5a4228' },
                { x: 0.3, y: 0.38, z: -0.25, w: 0.13, h: 0.95, d: 0.13, rz: -0.3, rx: 0.22, c: '#4e3a24' },
                { x: 0.05, y: 0.52, z: 0.35, w: 0.12, h: 0.6, d: 0.12, rz: 0.9, c: '#53402a' },
                { x: 0.62, y: 0.1, z: 0.4, w: 0.62, h: 0.09, d: 0.62, rx: 0.18, rz: 0.5, c: '#6e2626' },   // bouclier tombé
                { x: 0.62, y: 0.16, z: 0.4, w: 0.2, h: 0.07, d: 0.2, rx: 0.18, rz: 0.5, c: '#9aa0ab' },
                { x: -0.7, y: 0.22, z: -0.4, w: 0.08, h: 0.52, d: 0.52, rx: 0.35, c: '#3f3f45' },          // roue cassée
                { x: -0.1, y: 0.05, z: -0.6, w: 0.9, h: 0.08, d: 0.22, ry: 0.6, c: '#2f2a26' },            // planches noircies
                { x: 0.25, y: 0.05, z: -0.75, w: 0.7, h: 0.07, d: 0.18, ry: -0.3, c: '#38322c' },
            ]), lam({ vertexColors: true }), 120);
            // 3.11 — Trois autres restes de vie, pour que même une clairière calme raconte quelque chose.
            // Caisses et tonneaux abandonnés
            M.wreckB = inst(tiltedBoxes([
                { x: -0.2, y: 0.3, z: 0, w: 0.6, h: 0.6, d: 0.6, ry: 0.3, c: '#7a5a32' },
                { x: -0.2, y: 0.62, z: 0, w: 0.62, h: 0.06, d: 0.62, ry: 0.3, c: '#5d4425' },      // couvercle
                { x: 0.5, y: 0.26, z: 0.35, w: 0.5, h: 0.52, d: 0.5, ry: -0.5, rz: 0.12, c: '#6b4a28' },
                { x: 0.5, y: 0.26, z: 0.35, w: 0.54, h: 0.1, d: 0.54, ry: -0.5, rz: 0.12, c: '#8a6a3a' },
                { x: 0.3, y: 0.08, z: -0.5, w: 0.7, h: 0.14, d: 0.4, ry: 0.9, rx: 0.1, c: '#4e3a22' },   // caisse éventrée
                { x: -0.6, y: 0.05, z: 0.45, w: 0.5, h: 0.08, d: 0.16, ry: 0.4, c: '#3f2f1c' },
                { x: -0.05, y: 0.72, z: 0.18, w: 0.16, h: 0.16, d: 0.16, ry: 0.6, c: '#9aa0ab' },        // ferraille dessus
            ]), lam({ vertexColors: true }), 110);
            // Pan de vieux mur écroulé et ses gravats
            M.wreckC = inst(tiltedBoxes([
                { x: -0.3, y: 0.55, z: 0, w: 1.0, h: 1.1, d: 0.3, rz: 0.06, c: '#7d4a3a' },
                { x: 0.35, y: 0.28, z: 0.05, w: 0.5, h: 0.56, d: 0.3, rz: -0.14, c: '#6d4034' },
                { x: -0.95, y: 0.16, z: 0.3, w: 0.34, h: 0.3, d: 0.34, ry: 0.5, rz: 0.3, c: '#5f382e' },
                { x: 0.75, y: 0.1, z: -0.45, w: 0.3, h: 0.2, d: 0.3, ry: 0.8, c: '#6a4236' },
                { x: 0.1, y: 0.06, z: 0.55, w: 0.8, h: 0.12, d: 0.5, ry: 0.2, c: '#4a3a30' },            // gravats
                { x: -0.5, y: 0.05, z: -0.55, w: 0.45, h: 0.1, d: 0.35, ry: -0.4, c: '#43342b' },
                { x: 0.95, y: 0.5, z: 0.4, w: 0.1, h: 0.95, d: 0.1, rz: -0.35, c: '#4e3a24' },           // poutre restée debout
            ]), lam({ vertexColors: true }), 110);
            // Chantier de bûcheron abandonné : souche, bûches et hache plantée
            M.wreckD = inst(tiltedBoxes([
                { x: 0, y: 0.22, z: 0, w: 0.72, h: 0.44, d: 0.72, c: '#6b4a2b' },                        // souche
                { x: 0, y: 0.45, z: 0, w: 0.74, h: 0.06, d: 0.74, c: '#9a7445' },
                { x: 0.06, y: 0.66, z: -0.02, w: 0.06, h: 0.46, d: 0.06, rz: 0.5, c: '#4e3a24' },        // manche
                { x: 0.22, y: 0.86, z: -0.02, w: 0.1, h: 0.22, d: 0.26, rz: 0.5, c: '#9aa0ab' },         // fer de hache
                { x: -0.75, y: 0.14, z: 0.3, w: 0.28, h: 0.28, d: 0.9, ry: 0.25, c: '#5d4425' },         // bûches
                { x: -0.72, y: 0.14, z: -0.3, w: 0.26, h: 0.26, d: 0.8, ry: -0.1, c: '#67502c' },
                { x: -0.74, y: 0.4, z: 0.02, w: 0.26, h: 0.26, d: 0.7, ry: 0.1, c: '#5d4425' },
                { x: 0.7, y: 0.04, z: 0.5, w: 0.5, h: 0.08, d: 0.3, ry: 0.7, c: '#4a3a24' },             // copeaux
            ]), lam({ vertexColors: true }), 110);
            // 3.5 — Bannières de guerre : mât, toile sombre déchirée et pique plantée au pied
            M.banners = inst(boxesGeometry([
                { x: 0, y: 0, z: 0, w: 0.1, h: 2.4, d: 0.1, c: '#4a3524' },             // mât
                { x: 0.42, y: 1.55, z: 0, w: 0.75, h: 0.85, d: 0.05, c: '#7a1f1f' },    // toile
                { x: 0.42, y: 1.02, z: 0, w: 0.62, h: 0.22, d: 0.05, c: '#5e1818' },    // bas déchiré
                { x: 0.2, y: 1.95, z: 0, w: 0.42, h: 0.1, d: 0.06, c: '#2f2a26' },      // traverse
                { x: -0.5, y: 0.35, z: 0.2, w: 0.06, h: 1.5, d: 0.06, c: '#6b6b74' },   // pique plantée
                { x: -0.5, y: 1.15, z: 0.2, w: 0.14, h: 0.34, d: 0.07, c: '#9aa0ab' },  // fer de pique
                { x: 0.3, y: 0.06, z: -0.4, w: 0.5, h: 0.12, d: 0.34, c: '#3a3a3e' },   // casque abandonné
            ]), lam({ vertexColors: true }), 140);
            M.signs = inst(boxesGeometry([
                { x: 0, y: 0, z: 0, w: 0.12, h: 1.3, d: 0.12, c: '#6b4a2b' },
                { x: 0.25, y: 0.9, z: 0, w: 0.8, h: 0.32, d: 0.07, c: '#b8894f' },
                { x: 0.72, y: 0.94, z: 0, w: 0.18, h: 0.24, d: 0.07, c: '#b8894f' },    // pointe de flèche
                { x: 0.2, y: 1.04, z: 0.045, w: 0.5, h: 0.04, d: 0.01, c: '#5a3c1e' },
            ]), lam({ vertexColors: true }), 60);

            // Eau animée : une seule géométrie (quads des zones d'eau proches), vagues dans le shader
            this._maxWater = 5000;
            const wg = new THREE.BufferGeometry();
            wg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this._maxWater * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage));
            wg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this._maxWater * 4 * 3).fill(0).map((v, i) => (i % 3 === 1 ? 1 : 0)), 3));
            // 3.17 : profondeur sous chaque sommet — l'eau peu profonde est claire, le large est sombre
            wg.setAttribute('aDepth', new THREE.BufferAttribute(new Float32Array(this._maxWater * 4), 1).setUsage(THREE.DynamicDrawUsage));
            const wi = new Uint32Array(this._maxWater * 6);
            for (let q = 0; q < this._maxWater; q++) { const b = q * 4; wi.set([b, b + 2, b + 1, b, b + 3, b + 2], q * 6); }
            wg.setIndex(new THREE.BufferAttribute(wi, 1));
            wg.setDrawRange(0, 0);
            // Le ciel est injecté chaque image : l'eau prend la couleur du moment (aube, midi, nuit)
            const uSky = { value: new THREE.Color(0x9fd0ff) };
            this._uSky = uSky;
            const wm = new THREE.MeshLambertMaterial({ color: 0x3b8fd8, transparent: true, opacity: 0.82, depthWrite: false, emissive: 0x0a2440 });
            wm.onBeforeCompile = (sh) => {
                sh.uniforms.uTime = uTime;
                sh.uniforms.uSky = uSky;
                sh.vertexShader = 'uniform float uTime;\nattribute float aDepth;\nvarying vec2 vWp;\nvarying float vD;\n' + sh.vertexShader.replace('#include <begin_vertex>',
                    // La vague ne descend JAMAIS sous le niveau du quad : sinon elle passait sous
                    // le sable et laissait des bandes de fond nu (c'était le « trou » dans les lacs).
                    '#include <begin_vertex>\nvWp = position.xz;\nvD = aDepth;\n'
                    + 'float w1 = sin(uTime * 1.4 + position.x * 0.7 + position.z * 0.45);\n'
                    + 'float w2 = sin(uTime * 0.9 - position.x * 0.33 + position.z * 0.61);\n'
                    + 'transformed.y += (w1 * 0.55 + w2 * 0.45 + 1.0) * 0.035;');
                sh.fragmentShader = 'uniform float uTime;\nuniform vec3 uSky;\nvarying vec2 vWp;\nvarying float vD;\n' + sh.fragmentShader.replace('#include <fog_fragment>',
                    // profondeur : du turquoise des bords au bleu profond du large
                      'float dp = clamp(vD * 0.55, 0.0, 1.0);\n'
                    + 'gl_FragColor.rgb = mix(gl_FragColor.rgb * 1.22 + vec3(0.02, 0.07, 0.06), gl_FragColor.rgb * 0.7, dp);\n'
                    // reflet du ciel, plus marqué là où c'est peu profond
                    + 'gl_FragColor.rgb = mix(gl_FragColor.rgb, uSky, 0.3 - dp * 0.12);\n'
                    // ondulations croisées + éclat lumineux qui glisse sur l\'eau
                    + 'float rip = sin(vWp.x * 2.1 + uTime * 1.8) * sin(vWp.y * 1.7 - uTime * 1.3);\n'
                    + 'gl_FragColor.rgb += vec3(0.10, 0.14, 0.18) * smoothstep(0.55, 1.0, rip);\n'
                    + 'float gl = sin(vWp.x * 0.42 + vWp.y * 0.31 + uTime * 0.6);\n'
                    + 'gl_FragColor.rgb += uSky * 0.22 * smoothstep(0.86, 1.0, gl);\n'
                    + 'gl_FragColor.a = mix(0.58, 0.92, dp);\n'
                    + '#include <fog_fragment>');
            };
            wm.customProgramCacheKey = () => 'water-anim';
            M.water = new THREE.Mesh(wg, wm);
            M.water.frustumCulled = false;
            M.water.renderOrder = 1;
            scene.add(M.water);

            // Voile des portails anciens
            this._portalGeo = new THREE.PlaneGeometry(3, 5);
            this._portalMat = new THREE.ShaderMaterial({
                uniforms: { uTime },
                transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
                vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
                fragmentShader: `uniform float uTime; varying vec2 vUv;
                    void main(){ vec2 p = vUv - 0.5;
                    // léger gauchissement : le centre tire la matière, le bord ondule
                    float wob = sin(p.y * 9.0 + uTime * 1.7) * 0.022 + sin(p.x * 7.0 - uTime * 2.3) * 0.018;
                    p += vec2(wob, wob * 0.6);
                    float r = length(p * vec2(1.0, 0.6)); float a = atan(p.y, p.x);
                    float s = sin(a * 5.0 + r * 18.0 - uTime * 3.0) * 0.5 + 0.5;
                    float edge = smoothstep(0.5, 0.15, r);
                    float core = smoothstep(0.26, 0.0, r);                       // cœur incandescent
                    vec3 col = mix(vec3(0.85, 0.22, 0.03), vec3(1.0, 0.72, 0.25), s);
                    col = mix(col, vec3(1.0, 0.95, 0.8), core * 0.75);
                    gl_FragColor = vec4(col * edge, edge * (0.6 + 0.32 * s)); }`,
            });

            this._initLandmarks();
            this._initAmbient();
        },

        // ---------------- Texture des plantes (pixel art 16 px, comme les blocs) ----------------
        _plantTexture() {
            const S = 16, cv = document.createElement('canvas');
            cv.width = S * N_TILES; cv.height = S;
            const g = cv.getContext('2d');
            let seed = 4242;
            const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
            const px = (t, x, y, c) => { if (x < 0 || x >= S || y < 0 || y >= S) return; g.fillStyle = c; g.fillRect(t * S + x, S - 1 - y, 1, 1); };
            const blade = (t, x0, h, lean, c1, c2) => { for (let y = 0; y < h; y++) px(t, Math.round(x0 + lean * y * y / (h * 1.6)), y, y > h * 0.6 ? c2 : c1); };
            // 0 herbe haute, 1 herbe courte
            for (let i = 0; i < 9; i++) blade(T.tallGrass, 1 + i * 1.6, 9 + Math.floor(rnd() * 6), (rnd() - 0.5) * 4, '#4f9a33', '#7ccc4c');
            for (let i = 0; i < 7; i++) blade(T.grass, 2 + i * 2, 4 + Math.floor(rnd() * 4), (rnd() - 0.5) * 3, '#559f37', '#86d055');
            // 2-5 fleurs
            const flower = (t, petal, heart) => {
                for (let k = 0; k < 3; k++) {
                    const x = 3 + k * 5, h = 6 + Math.floor(rnd() * 5);
                    blade(t, x, h, 0, '#3f8a2a', '#3f8a2a');
                    px(t, x - 1, 3, '#4f9a33'); px(t, x + 1, 4, '#4f9a33');
                    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1]]) px(t, x + dx, h + dy, petal);
                    px(t, x, h, heart);
                }
            };
            flower(T.red, '#e8413a', '#ffd34d'); flower(T.yellow, '#ffd23f', '#e07a1f'); flower(T.blue, '#5a8dff', '#ffffff'); flower(T.white, '#f4f4f4', '#ffcf3a');
            // 6-7 champignons
            const mush = (t, cap, dots) => {
                for (let y = 0; y < 4; y++) { px(t, 7, y, '#efe6d2'); px(t, 8, y, '#ddd2bb'); }
                for (let y = 4; y < 7; y++) for (let x = 4 + (y - 4); x <= 11 - (y - 4); x++) px(t, x, y, cap);
                for (let x = 3; x <= 12; x++) px(t, x, 4, cap);
                if (dots) { px(t, 6, 5, '#ffffff'); px(t, 9, 6, '#ffffff'); px(t, 10, 4, '#ffffff'); px(t, 4, 4, '#ffffff'); }
                for (let y = 0; y < 2; y++) { px(t, 2, y, '#efe6d2'); px(t, 1, 2, cap); px(t, 2, 2, cap); px(t, 3, 2, cap); }
            };
            mush(T.mushRed, '#d6322c', true); mush(T.mushBrown, '#9a6a3c', false);
            // 8 fougère
            for (let y = 0; y < 13; y++) { px(T.fern, 8, y, '#3c7f2a'); if (y > 2 && y % 2 === 0) for (let k = 1; k <= Math.min(5, 14 - y); k++) { px(T.fern, 8 - k, y + (k >> 1), '#4f9a33'); px(T.fern, 8 + k, y + (k >> 1), '#5aa83a'); } }
            // 9 buisson mort (désert, volcan)
            const twig = (x, y, dx, n) => { for (let i = 0; i < n; i++) px(T.deadBush, x + Math.round(dx * i), y + i, '#8a6a42'); };
            twig(8, 0, 0, 5); twig(8, 4, -0.8, 6); twig(8, 4, 0.9, 6); twig(8, 2, -0.4, 9); twig(8, 3, 0.4, 8);
            const tex = new THREE.CanvasTexture(cv);
            tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
            tex.generateMipmaps = false;
            return tex;
        },

        // ---------------- Calcul du décor d'une zone (une fois, à partir des vrais blocs) ----------------
        _gen(ch) {
            const W = LM.world, h2 = W.hash2, h3 = W.hash3, S = C.SEED;
            const WRECKS = ['wrecks', 'wreckB', 'wreckC', 'wreckD'];
            const out = { plants: [], rocks: [], bushes: [], trees: [], stumps: [], crystals: [], carts: [], signs: [], banners: [], wrecks: [], wreckB: [], wreckC: [], wreckD: [], water: [], canopy: [], deadwood: [] };
            const lava = [], vents = [], crys = [];
            const data = ch.data, bx = ch.cx * CS, bz = ch.cz * CS;
            const survival = W.mode === 'survival';
            const yTop = Math.min(C.Y_MAX - 1, ch.yHi);
            const surfaces = new Set([ID.grass, ID.sand, ID.snow, ID.stone, ID.basalt, ID.dirt, ID.lava]);
            const nz = W.mode === 'creative' ? 0 : CS;     // 3.0 : Monde plat sans décor (herbes, arbres, rochers)
            const WTOP = 6 + W.heightOffset;               // 3.17 : niveau unique de toutes les eaux
            for (let lz = 0; lz < nz; lz++) for (let lx = 0; lx < CS; lx++) {
                const x = bx + lx, z = bz + lz;
                let y = yTop, id = 0;
                for (; y > YMIN; y--) { id = data[(y - YMIN) * LAYER + lz * CS + lx]; if (id) break; }
                if (!surfaces.has(id)) {
                    // 3.13 — Les arbres du monde restent les mêmes blocs ; on pose seulement des
                    // touffes de feuilles arrondies par-dessus, pour casser la silhouette cubique.
                    if ((id === ID.leaves || id === ID.apple_leaves) && h3(x, y, z, S + 9301) > 0.72) {
                        const apple = id === ID.apple_leaves;
                        const v = h3(x, y + 1, z, S + 9302);               // teinte propre à chaque touffe
                        const sz = 1.2 + h3(x, y + 2, z, S + 9303) * 1.6;
                        out.canopy.push(
                            x + 0.15 + h3(x, y, z, S + 9304) * 0.7, y + 0.1 + h3(x, y, z, S + 9305) * 0.55, z + 0.15 + h3(x, y, z, S + 9306) * 0.7,
                            h3(x, y, z, S + 9307) * 6.283, sz,
                            (apple ? 0.34 : 0.1) + v * 0.14, (apple ? 0.3 : 0.32) + v * 0.2, (apple ? 0.1 : 0.09) + v * 0.08);
                    }
                    continue;
                }
                const top = y + 1;
                const r = h2(x, z, S + 9100), r2 = h2(x, z, S + 9101), rot = h2(x, z, S + 9102) * 6.283;
                const ox = x + 0.25 + h2(x, z, S + 9103) * 0.5, oz = z + 0.25 + h2(x, z, S + 9104) * 0.5;
                const d2 = x * x + z * z;
                if (survival && d2 < 49) continue;                     // le comptoir reste dégagé
                const nearCamp = survival && d2 < 15 * 15;             // place libre pour les bâtiments du camp
                const zone = W.getZone(x, z);
                if (id === ID.lava) { if (r < 0.05) lava.push(x + 0.5, top, z + 0.5); continue; }
                if (id === ID.basalt) {
                    // Terre brûlée : les restes y sont deux fois plus nombreux (ancienne zone de combat)
                    if (!nearCamp && h3(x, 11, z, S + 9110) > 0.991) { out[WRECKS[(x * 5 + z * 11 & 3)]].push(ox, top, oz, rot, 1); continue; }
                    if (r < 0.05) out.rocks.push(ox, top - 0.1, oz, rot, 0.5 + r2 * 0.9, 0.16, 0.14, 0.15);
                    else if (r < 0.065) out.plants.push(ox, top, oz, rot, 0.8 + r2 * 0.5, T.deadBush);
                    else if (r < 0.071) vents.push(x + 0.5, top, z + 0.5);
                    continue;
                }
                // 3.12 — Éclats de Lorenite : or en fusion. Ils poussent avec l'avancée du joueur
                // (part du décor seulement : le sol enregistré ne change pas).
                if ((id === ID.stone || id === ID.corrupted_stone) && (zone === 'crystal' || id === ID.corrupted_stone)) {
                    const grow = 1 + (LM.danger ? LM.danger.tier() : 0) * 0.22;
                    if (r < 0.06 + (id === ID.corrupted_stone ? 0.1 : 0)) {
                        const pal = [[1, 0.72, 0.26], [1, 0.52, 0.12], [1, 0.88, 0.55]][Math.floor(r2 * 3)];
                        out.crystals.push(ox, top - 0.15, oz, rot, (0.6 + r2 * 0.9) * grow, pal[0], pal[1], pal[2]);
                        if (r < 0.02) crys.push(ox, top + 0.8, oz);
                    } else if (r < 0.08) out.rocks.push(ox, top - 0.1, oz, rot, 0.4 + r2 * 0.6, 0.45, 0.5, 0.6);
                    continue;
                }
                const biome = W.getBiome(x, z);
                if (id === ID.sand) {
                    const raw = top - 1 - W.heightOffset;
                    if (W.isWater(x, z, raw)) {
                        // 3.17 — Un lac a UNE surface, pas une marche par colonne : toutes les nappes
                        // d'un monde sont au même niveau, et le fond passe dessous. Rien n'est posé
                        // là où le terrain dépasse ce niveau : ce sont les berges et les îlots.
                        if (top <= WTOP) {
                            const rr = W.fbm(x * 0.015, z * 0.015, S + 777, 3);
                            const dep = Math.max(0, Math.min(3.5, Math.max((0.32 - rr) * 9, 5 - raw)));
                            out.water.push(x, WTOP + 0.12, z, dep);
                        }
                        continue;
                    }
                    if (biome === 'desert') {
                        if (r < 0.025 && !nearCamp) out.rocks.push(ox, top - 0.1, oz, rot, 0.35 + r2 * 0.7, 0.86, 0.74, 0.42);   // pierres jaunes
                        else if (r < 0.045) out.plants.push(ox, top, oz, rot, 0.7 + r2 * 0.6, T.deadBush);
                    }
                    continue;
                }
                if (id === ID.snow) { if (r < 0.015 && !nearCamp) out.rocks.push(ox, top - 0.1, oz, rot, 0.4 + r2 * 0.8, 0.82, 0.86, 0.92); continue; }
                // 3.11 : restes de vie — assez fréquents pour qu'aucune zone ne paraisse vide,
                // assez espacés pour ne pas gêner. La variante dépend de la position.
                if (!nearCamp) {
                    const w = h3(x, 11, z, S + 9110);
                    if (w > 0.9958) { out[WRECKS[(x * 7 + z * 13 & 3)]].push(ox, top, oz, rot, 1); continue; }
                }
                if (id !== ID.grass) continue;
                // Herbe : densité selon le biome
                const forest = biome === 'forest', plains = biome === 'plains';
                // 3.17 — Le camp est un lieu piétiné : l'herbe y est deux fois moins dense et plus
                // rase, sinon elle cache les habitants, les animaux et les objets du quotidien.
                const tondu = survival && W.base
                    && (x - W.base.x) * (x - W.base.x) + (z - W.base.z) * (z - W.base.z) < 18 * 18;
                const pGrass = (forest ? 0.34 : plains ? 0.22 : 0.13) * (tondu ? 0.4 : 1);
                const pFlower = (plains ? 0.09 : forest ? 0.025 : 0.03) * (tondu ? 0.6 : 1);
                let acc = pGrass;
                if (r < acc) { out.plants.push(ox, top, oz, rot, (0.75 + r2 * 0.55) * (tondu ? 0.6 : 1), tondu || r2 >= 0.55 ? T.grass : T.tallGrass); continue; }
                acc += pFlower;
                if (r < acc) { out.plants.push(ox, top, oz, rot, 0.6 + r2 * 0.3, [T.red, T.yellow, T.blue, T.white][Math.floor(h2(x, z, S + 9105) * 4)]); continue; }
                acc += forest ? 0.05 : 0;
                if (r < acc) { out.plants.push(ox, top, oz, rot, 0.8 + r2 * 0.5, T.fern); continue; }
                acc += forest ? 0.022 : 0.006;
                if (r < acc) { out.plants.push(ox, top, oz, rot, 0.45 + r2 * 0.3, r2 < 0.4 ? T.mushRed : T.mushBrown); continue; }
                if (nearCamp) continue;
                // 3.17 — Berges : roseaux et galets là où la terre touche l'eau, pour que la
                // transition ne soit plus une arête nette entre herbe et nappe bleue.
                if (top - 1 - W.heightOffset < 9 && !zone && !tondu) {
                    let bord = false;
                    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]) {
                        const hh = W.terrainHeight(x + dx, z + dz);
                        if (W.isWater(x + dx, z + dz, hh)) { bord = true; break; }
                    }
                    if (bord) {
                        if (r < 0.3) { out.plants.push(ox, top, oz, rot, 1.05 + r2 * 0.7, T.tallGrass); continue; }
                        if (r < 0.42) { out.rocks.push(ox, top, oz, rot, 0.3 + r2 * 0.35, 0.42, 0.42, 0.4); continue; }
                    }
                }
                acc += forest ? 0.03 : 0.012;
                if (r < acc) { const g = 0.6 + r2 * 0.35; out.bushes.push(ox, top - 0.05, oz, rot, 0.7 + r2 * 0.7, 0.22 * g, 0.55 * g, 0.18 * g); continue; }
                acc += forest ? 0.016 : plains ? 0.004 : 0.002;
                if (r < acc) {   // arbres de tailles variées (non solides) ; un sur quarante est un géant
                    const autumn = h2(x, z, S + 9106) < 0.12;
                    const g = 0.75 + r2 * 0.3;
                    const giant = h3(x, 21, z, S + 9107) > 0.975 && d2 > 32 * 32;
                    const hgt = giant ? 6.5 + r2 * 3.5 : 1.4 + r2 * 2.2;
                    out.trees.push(ox, top, oz, rot, hgt, autumn ? 0.85 * g : 0.25 * g, autumn ? 0.45 * g : 0.6 * g, autumn ? 0.12 : 0.2 * g);
                    continue;
                }
                acc += forest ? 0.008 : 0.003;
                if (r < acc) { out.stumps.push(ox, top, oz, rot, 0.8 + r2 * 0.6); continue; }
                // 3.13 — Sous-bois : branches mortes au sol (troncs couchés, très plats)
                acc += forest ? 0.012 : 0.003;
                if (r < acc) { out.deadwood.push(ox, top + 0.1, oz, rot, 0.5 + r2 * 0.85); continue; }
                acc += biome === 'hills' || biome === 'mountains' ? 0.025 : 0.006;
                if (r < acc) out.rocks.push(ox, top - 0.12, oz, rot, 0.4 + r2 * 1.1, 0.55, 0.55, 0.56);
            }
            // Objets liés aux lieux rares : chariots cassés, panneaux de direction, voile des portails
            const inChunk = (x, z) => x >= bx && x < bx + CS && z >= bz && z < bz + CS;
            const groundY = (x, z) => {
                const lx = Math.floor(x) - bx, lz = Math.floor(z) - bz;
                for (let y = yTop; y > YMIN; y--) if (data[(y - YMIN) * LAYER + lz * CS + lx]) return y + 1;
                return null;
            };
            for (const p of this._poiProps) {
                if (!inChunk(p.x, p.z)) continue;
                const y = groundY(p.x, p.z);
                if (y === null) continue;
                const dest = p.kind === 'cart' ? out.carts : p.kind === 'banner' ? out.banners
                    : p.kind === 'crate' ? out.wreckB : p.kind === 'logs' ? out.wreckD : out.signs;
                dest.push(p.x, y, p.z, p.rot, 1);
            }
            // 3.17 — Les colonnes d'eau d'une même ligne sont fusionnées en bandes. Un grand lac
            // passe ainsi de plusieurs milliers de quads à quelques centaines : il reste entièrement
            // rempli jusqu'au bord du rendu, au lieu d'être tronqué par le plafond de quads.
            const w = out.water, fus = [];
            for (let k = 0; k < w.length; k += 4) {
                const n = fus.length;
                if (n && fus[n - 5] + fus[n - 1] === w[k] && fus[n - 3] === w[k + 2]) {
                    fus[n - 1] += 1;                                   // la bande s'allonge d'un bloc
                    fus[n - 2] = Math.max(fus[n - 2], w[k + 3]);       // on garde la plus grande profondeur
                } else {
                    fus.push(w[k], w[k + 1], w[k + 2], w[k + 3], 1);
                }
            }
            out.water = fus;
            ch.decor = out;
            ch.emit = { lava, vents, crys };
        },

        // Panneaux et chariots : positions fixes calculées une fois à partir des lieux rares
        _initProps() {
            const W = LM.world;
            this._poiProps = [];
            const pois = W.allPois();
            for (const p of pois) {
                if (p.type === 'ruin' || p.type === 'cave' || p.type === 'camp_ruin' || p.type === 'tower') {
                    const a = W.hash2(p.x, p.z, 51) * 6.283;
                    this._poiProps.push({ kind: 'cart', x: p.x + Math.cos(a) * 7 + 0.5, z: p.z + Math.sin(a) * 7 + 0.5, rot: a });
                }
            }
            // 3.11 — Le camp vit : caisses, tonneaux et bois empilés autour de la plateforme
            for (const [cx, cz, r] of [[6.5, 2.5, 0.4], [-6.5, 1.5, 2.2], [5.5, -5.5, 1.1], [-5.5, -4.5, 3.4], [1.5, 6.5, 0.8]]) {
                this._poiProps.push({ kind: 'crate', x: cx, z: cz, rot: r });
            }
            this._poiProps.push({ kind: 'logs', x: -2.5, z: 6.5, rot: 1.6 });
            // 3.15 — Le camp n'est pas une place d'armes : les bannières de guerre (pique plantée,
            // casque abandonné) ne cernent plus le camp. Elles restent autour des lieux lointains,
            // là où le monde est réellement dangereux.
            for (const p of pois) {
                if (p.type === 'chest') continue;
                const a = W.hash2(p.x, p.z, 73) * 6.283;
                const n = p.type === 'battlefield' ? 12 : 2;
                for (let k = 0; k < n; k++) {
                    const b = a + k * (6.283 / n);
                    const r = p.type === 'battlefield' ? 19 + (k % 3) * 7 : 9;
                    this._poiProps.push({ kind: 'banner', x: p.x + Math.cos(b) * r + 0.5, z: p.z + Math.sin(b) * r + 0.5, rot: -b });
                }
            }
            // Panneaux autour du camp, chacun pointé vers un des lieux remarquables les plus proches
            const sel = pois.filter(p => p.type !== 'chest').sort((a, b) => (a.x * a.x + a.z * a.z) - (b.x * b.x + b.z * b.z)).slice(0, 5);
            for (const p of sel) {
                const a = Math.atan2(p.z, p.x);
                const sx = Math.cos(a) * 19 + 0.5, sz = Math.sin(a) * 19 + 0.5;
                this._poiProps.push({ kind: 'sign', x: sx, z: sz, rot: -a });
                // et un second panneau à mi-chemin
                const d = Math.hypot(p.x, p.z);
                if (d > 70) this._poiProps.push({ kind: 'sign', x: Math.cos(a) * d * 0.55 + 0.5, z: Math.sin(a) * d * 0.55 + 0.5, rot: -a });
            }
        },

        onChunk(ch, ev) {
            if (!this._ready) return;
            if (ev === 'unload') { this._removePortal(ch); this._dirty = true; return; }
            if (!this._poiProps) this._initProps();
            this._gen(ch);
            if (ev === 'load') this._addPortals(ch);
            this._dirty = true;
        },

        _addPortals(ch) {
            const bx = ch.cx * CS, bz = ch.cz * CS;
            for (const p of LM.world.poisNear(bx + CS / 2, bz + CS / 2, CS / 2)) {
                if (p.type !== 'portal' || this._portals.has(p.id)) continue;
                if (Math.floor(p.x / CS) !== ch.cx || Math.floor(p.z / CS) !== ch.cz) continue;
                const m = new THREE.Mesh(this._portalGeo, this._portalMat);
                m.position.set(p.x + 0.5, p.y + 3.5, p.z + 0.5);
                m.rotation.y = (p.rot % 2) ? Math.PI / 2 : 0;
                m.userData.chunk = ch;
                this.scene.add(m);
                this._portals.set(p.id, m);
            }
        },
        // 3.11 — Une lumière unique suit le portail le plus proche et bat comme une forge.
        _updatePortalFx(dt, P) {
            if (!this._portalLight) {
                this._portalLight = new THREE.PointLight(0xff8a2a, 0, 18, 1.7);
                this.scene.add(this._portalLight);
            }
            let best = null, bd = 34;
            for (const m of this._portals.values()) {
                const d = Math.hypot(m.position.x - P.x, m.position.z - P.z);
                if (d < bd) { bd = d; best = m; }
            }
            this._nearPortal = best;
            const l = this._portalLight;
            if (!best) { l.intensity = 0; return; }
            this._pfxT = (this._pfxT || 0) + dt;
            l.position.set(best.position.x, best.position.y - 1.2, best.position.z);
            l.intensity = 2.2 + Math.sin(this._pfxT * 2.6) * 0.5 + Math.sin(this._pfxT * 7.3) * 0.2;
        },

        _removePortal(ch) {
            for (const [k, m] of this._portals) if (m.userData.chunk === ch) { this.scene.remove(m); this._portals.delete(k); }
        },

        // ---------------- Envoi au GPU du décor proche ----------------
        _rebuild(px, pz) {
            const M = this.meshes, R = this.R, R2 = R * R, Rp2 = (R * 0.7) * (R * 0.7);
            const cnt = { plants: 0, rocks: 0, bushes: 0, trunks: 0, crowns: 0, stumps: 0, crystals: 0, carts: 0, signs: 0, banners: 0, wrecks: 0, wreckB: 0, wreckC: 0, wreckD: 0, branches: 0 };
            let wq = 0;
            const wpos = M.water.geometry.attributes.position.array;
            const wdep = M.water.geometry.attributes.aDepth.array;
            const tile = M.plants.geometry.attributes.aTile.array;
            const em = this._emitters; em.lava.length = 0; em.vents.length = 0; em.crystals.length = 0;
            // Pose inclinée : même rôle que put, mais l'objet peut pencher (arbres, branches)
            const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
            const putTilt = (mesh, key, x, y, z, rot, tilt, sx, sy, sz) => {
                const i = cnt[key];
                if (i >= mesh.instanceMatrix.count) return -1;
                _e.set(Math.sin(rot) * tilt, rot, Math.cos(rot) * tilt, 'YXZ');
                _q.setFromEuler(_e);
                _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
                _m.toArray(mesh.instanceMatrix.array, i * 16);
                cnt[key] = i + 1;
                return i;
            };
            const put = (mesh, key, x, y, z, rot, sx, sy, sz) => {
                const i = cnt[key];
                if (i >= mesh.instanceMatrix.count) return -1;
                const a = mesh.instanceMatrix.array, o = i * 16, c = Math.cos(rot), s = Math.sin(rot);
                a[o] = c * sx; a[o + 1] = 0; a[o + 2] = -s * sx; a[o + 3] = 0;
                a[o + 4] = 0; a[o + 5] = sy; a[o + 6] = 0; a[o + 7] = 0;
                a[o + 8] = s * sz; a[o + 9] = 0; a[o + 10] = c * sz; a[o + 11] = 0;
                a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
                cnt[key] = i + 1;
                return i;
            };
            const color = (mesh, i, r, g, b) => { if (i < 0) return; const a = mesh.instanceColor.array; a[i * 3] = r; a[i * 3 + 1] = g; a[i * 3 + 2] = b; };
            const cr = Math.ceil(R / CS) + 1, pcx = Math.floor(px / CS), pcz = Math.floor(pz / CS);
            for (let dz = -cr; dz <= cr; dz++) for (let dx = -cr; dx <= cr; dx++) {
                const ch = LM.world.chunks.get((pcx + dx) + ',' + (pcz + dz));
                if (!ch || !ch.decor) continue;
                const D = ch.decor;
                let A = D.plants;
                for (let k = 0; k < A.length; k += 6) {
                    const ex = A[k] - px, ez = A[k + 2] - pz;
                    if (ex * ex + ez * ez > Rp2) continue;
                    const i = put(M.plants, 'plants', A[k], A[k + 1], A[k + 2], A[k + 3], A[k + 4], A[k + 4], A[k + 4]);
                    if (i >= 0) tile[i] = A[k + 5];
                }
                const solid = (arr, mesh, key, stride, shape) => {
                    for (let k = 0; k < arr.length; k += stride) {
                        const ex = arr[k] - px, ez = arr[k + 2] - pz;
                        if (ex * ex + ez * ez > R2) continue;
                        shape(arr, k);
                    }
                };
                solid(D.rocks, M.rocks, 'rocks', 8, (a, k) => color(M.rocks, put(M.rocks, 'rocks', a[k], a[k + 1], a[k + 2], a[k + 3], a[k + 4], a[k + 4] * 0.7, a[k + 4] * 0.85), a[k + 5], a[k + 6], a[k + 7]));
                solid(D.bushes, M.bushes, 'bushes', 8, (a, k) => color(M.bushes, put(M.bushes, 'bushes', a[k], a[k + 1], a[k + 2], a[k + 3], a[k + 4], a[k + 4] * 0.8, a[k + 4]), a[k + 5], a[k + 6], a[k + 7]));
                solid(D.trees, null, '', 8, (a, k) => {
                    const x = a[k], y = a[k + 1], z = a[k + 2], rot = a[k + 3], hgt = a[k + 4];
                    const cr = a[k + 5], cg = a[k + 6], cb = a[k + 7];
                    // Inclinaison : tirée de la position, donc toujours la même pour un arbre donné
                    const tilt = (((x * 7.13 + z * 3.77) % 1) - 0.5) * 0.3;
                    const lean = Math.sin(tilt) * hgt;
                    const lx = Math.cos(rot) * lean * 0.55, lz = Math.sin(rot) * lean * 0.55;
                    putTilt(M.trunks, 'trunks', x, y, z, rot, tilt, 0.9 + hgt * 0.06, hgt, 0.9 + hgt * 0.06);
                    // Deux branches qui partent du haut du tronc
                    const bn = hgt > 3.2 ? 3 : 2;
                    for (let b = 0; b < bn; b++) {
                        const ba = rot + b * 2.2 + hgt;
                        const by = y + hgt * (0.58 + b * 0.13);
                        putTilt(M.branches, 'branches', x + lx * 0.6 + Math.cos(ba) * 0.12, by, z + lz * 0.6 + Math.sin(ba) * 0.12,
                            ba, 1.0 - b * 0.12, 1, hgt * (0.3 + (b % 2) * 0.08), 1);
                    }
                    // Trois couches de feuillage : large et sombre en bas, petite et claire en haut
                    // teinte, rayon, hauteur, décalage vertical — le feuillage commence bien
                    // au-dessus du sol pour que le tronc reste visible et la vue dégagée
                    const layers = [
                        [0.74, 0.46, 0.34, 0.14],
                        [1.0, 0.37, 0.3, 0.34],
                        [1.22, 0.26, 0.22, 0.52],
                    ];
                    for (let i = 0; i < layers.length; i++) {
                        const [tint, rad, radY, up] = layers[i];
                        const sx = 0.22 + hgt * rad, sy = 0.24 + hgt * radY;
                        const ox = lx + Math.cos(rot + i * 2.4) * hgt * 0.07;
                        const oz = lz + Math.sin(rot + i * 2.4) * hgt * 0.07;
                        const idx2 = put(M.crowns, 'crowns', x + ox, y + hgt * (0.86 + up) + 0.1, z + oz, rot + i * 1.9, sx, sy, sx);
                        // Un géant planté sur le joueur masquerait tout : on les tient à distance du camp
                        color(M.crowns, idx2, Math.min(1, cr * tint), Math.min(1, cg * tint), Math.min(1, cb * tint));
                    }
                });
                // Branches mortes couchées au sol
                solid(D.deadwood || [], null, '', 5, (a, k) => {
                    putTilt(M.branches, 'branches', a[k], a[k + 1], a[k + 2], a[k + 3], 1.53, 1, a[k + 4] * 1.6, 1);
                });
                solid(D.canopy || [], null, '', 8, (a, k) => {
                    const sx = a[k + 4];
                    color(M.crowns, put(M.crowns, 'crowns', a[k], a[k + 1], a[k + 2], a[k + 3], sx, sx * 0.72, sx), a[k + 5], a[k + 6], a[k + 7]);
                });
                solid(D.stumps, M.stumps, 'stumps', 5, (a, k) => put(M.stumps, 'stumps', a[k], a[k + 1], a[k + 2], a[k + 3], a[k + 4], a[k + 4], a[k + 4]));
                solid(D.crystals, M.crystals, 'crystals', 8, (a, k) => color(M.crystals, put(M.crystals, 'crystals', a[k], a[k + 1], a[k + 2], a[k + 3], a[k + 4], a[k + 4], a[k + 4]), a[k + 5], a[k + 6], a[k + 7]));
                solid(D.carts, M.carts, 'carts', 5, (a, k) => put(M.carts, 'carts', a[k], a[k + 1], a[k + 2], a[k + 3], 1, 1, 1));
                solid(D.signs, M.signs, 'signs', 5, (a, k) => put(M.signs, 'signs', a[k], a[k + 1], a[k + 2], a[k + 3], 1, 1, 1));
                solid(D.banners, M.banners, 'banners', 5, (a, k) => put(M.banners, 'banners', a[k], a[k + 1], a[k + 2], a[k + 3], 1, 1, 1));
                for (const key of ['wrecks', 'wreckB', 'wreckC', 'wreckD']) {
                    solid(D[key], M[key], key, 5, (a, k) => put(M[key], key, a[k], a[k + 1], a[k + 2], a[k + 3], 1, 1, 1));
                }
                if (ch.emit) {
                    const ex = ch.cx * CS + 8 - px, ez = ch.cz * CS + 8 - pz;
                    if (ex * ex + ez * ez < 40 * 40) {
                        for (const v of ch.emit.lava) em.lava.push(v);
                        for (const v of ch.emit.vents) em.vents.push(v);
                        for (const v of ch.emit.crys) em.crystals.push(v);
                    }
                }
            }
            // 3.17 — Passe de l'eau : elle a sa propre portée. Le décor s'arrête à 40-64 blocs
            // (densité des herbes et des cailloux), mais un lac doit rester rempli jusqu'au bout
            // du terrain visible, sinon on voit son fond de sable au loin.
            const WR = LM.world.renderDistance + CS, WR2 = WR * WR, wcr = Math.ceil(WR / CS) + 1;
            for (let dz = -wcr; dz <= wcr && wq < this._maxWater; dz++) {
                for (let dx = -wcr; dx <= wcr && wq < this._maxWater; dx++) {
                    const ch = LM.world.chunks.get((pcx + dx) + ',' + (pcz + dz));
                    if (!ch || !ch.decor) continue;
                    const A = ch.decor.water;
                    for (let k = 0; k < A.length && wq < this._maxWater; k += 5) {
                        const wd = A[k + 4];
                        const ex = A[k] + wd * 0.5 - px, ez = A[k + 2] + 0.5 - pz;
                        if (ex * ex + ez * ez > WR2) continue;
                        const x = A[k], y = A[k + 1], z = A[k + 2], o = wq * 12, od = wq * 4;
                        wpos[o] = x; wpos[o + 1] = y; wpos[o + 2] = z;
                        wpos[o + 3] = x + wd; wpos[o + 4] = y; wpos[o + 5] = z;
                        wpos[o + 6] = x + wd; wpos[o + 7] = y; wpos[o + 8] = z + 1;
                        wpos[o + 9] = x; wpos[o + 10] = y; wpos[o + 11] = z + 1;
                        wdep[od] = wdep[od + 1] = wdep[od + 2] = wdep[od + 3] = A[k + 3];
                        wq++;
                    }
                }
            }
            for (const key in cnt) {
                const mesh = M[key];
                mesh.count = cnt[key];
                mesh.instanceMatrix.needsUpdate = true;
                if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
            }
            M.plants.geometry.attributes.aTile.needsUpdate = true;
            M.water.geometry.attributes.position.needsUpdate = true;
            M.water.geometry.attributes.aDepth.needsUpdate = true;
            M.water.geometry.setDrawRange(0, wq * 6);
        },

        // Qualité : rayon du décor et densité de l'ambiance
        setQuality(q, touch) {
            this.R = q === 'low' ? 30 : q === 'high' ? 64 : 48;
            if (touch) this.R = Math.min(this.R, 40);
            this._ambScale = q === 'low' ? 0.4 : q === 'high' ? 1 : 0.75;
            this._dirty = true;
        },

        // ---------------- 3.12 : monuments d'horizon ----------------
        // Des silhouettes énormes, purement décoratives, posées sur une grille lâche :
        // dans n'importe quelle direction, il y a quelque chose à voir au loin.
        // Six formes fusionnées en six géométries, une instance par monument : six appels de dessin.
        HZ_STEP: 118,
        _hzShapes() {
            const k = [];
            // 0 — tour abandonnée, éventrée en haut
            k.push([
                { x: 0, y: 11, z: 0, w: 7, h: 22, d: 7, c: '#6b5a4a' },
                { x: 0, y: 23, z: -1.6, w: 7.4, h: 3, d: 3.6, c: '#5d4d3f' },
                { x: -2.4, y: 24.5, z: 2, w: 2.2, h: 5, d: 2.6, rz: 0.12, c: '#6b5a4a' },
                { x: 4.6, y: 4, z: 1.5, w: 2.4, h: 8, d: 2.4, rz: -0.18, c: '#5a4a3c' },
                { x: 0, y: 0.6, z: 0, w: 10, h: 1.2, d: 10, c: '#4e4036' },
            ]);
            // 1 — arche rocheuse
            k.push([
                { x: -7, y: 8, z: 0, w: 5, h: 16, d: 6, rz: 0.1, c: '#6e5a48' },
                { x: 7, y: 9, z: 0, w: 5.5, h: 18, d: 6, rz: -0.08, c: '#6e5a48' },
                { x: 0, y: 17.5, z: 0, w: 12, h: 4, d: 5.5, c: '#73604d' },
                { x: -1, y: 20, z: 0, w: 6, h: 2.5, d: 5, rz: 0.06, c: '#6a5745' },
            ]);
            // 2 — cheminée industrielle et son bâti
            k.push([
                { x: 0, y: 16, z: 0, w: 4.4, h: 32, d: 4.4, c: '#5a4a44' },
                { x: 0, y: 31, z: 0, w: 5.4, h: 2, d: 5.4, c: '#4a3c38' },
                { x: 5, y: 3.5, z: 2, w: 9, h: 7, d: 8, c: '#4e4440' },
                { x: 5, y: 7.6, z: 2, w: 9.6, h: 1, d: 8.6, rz: 0.04, c: '#3f3733' },
                { x: -4.5, y: 2, z: -3, w: 4, h: 4, d: 4, ry: 0.5, c: '#514540' },
            ]);
            // 3 — statue oubliée, bras cassé
            k.push([
                { x: 0, y: 2, z: 0, w: 9, h: 4, d: 9, c: '#5f5349' },
                { x: 0, y: 11, z: 0, w: 4.5, h: 14, d: 3.4, c: '#6d6054' },
                { x: 0, y: 19.5, z: 0, w: 3.4, h: 3.4, d: 3.4, c: '#75685b' },
                { x: -3.6, y: 14, z: 0, w: 2, h: 7, d: 2, rz: 0.55, c: '#6d6054' },
                { x: 4.2, y: 4.5, z: 1, w: 2, h: 5, d: 2, rz: 1.25, c: '#60544a' },   // bras tombé au sol
            ]);
            // 4 — pont suspendu cassé
            k.push([
                { x: -11, y: 9, z: 0, w: 4, h: 18, d: 4, c: '#5c4c42' },
                { x: 11, y: 9, z: 0, w: 4, h: 18, d: 4, c: '#5c4c42' },
                { x: -8, y: 15.5, z: 0, w: 9, h: 1.2, d: 4.5, rz: -0.05, c: '#4a3c30' },
                { x: 8.5, y: 15.2, z: 0, w: 8, h: 1.2, d: 4.5, rz: 0.07, c: '#4a3c30' },
                { x: -4.2, y: 13.4, z: 0, w: 3.5, h: 1, d: 4, rz: -0.5, c: '#44382d' },
                { x: -11, y: 18.5, z: 0, w: 5, h: 1.6, d: 5, c: '#50423a' },
                { x: 11, y: 18.5, z: 0, w: 5, h: 1.6, d: 5, c: '#50423a' },
            ]);
            // 5 — forteresse écroulée
            k.push([
                { x: -9, y: 7, z: 0, w: 6, h: 14, d: 6, c: '#63534a' },
                { x: 9, y: 5, z: 1, w: 5.5, h: 10, d: 6, rz: 0.06, c: '#5d4e45' },
                { x: 0, y: 4, z: 0, w: 14, h: 8, d: 5, c: '#5a4b43' },
                { x: 0, y: 8.6, z: 0, w: 14.6, h: 1.4, d: 5.6, c: '#4d4038' },
                { x: -9, y: 14.6, z: 0, w: 6.6, h: 1.4, d: 6.6, c: '#4d4038' },
                { x: 2, y: 10.5, z: -0.5, w: 3, h: 5, d: 3, rz: -0.3, c: '#58494a' },
            ]);
            return k;
        },
        _initHorizon() {
            const shapes = this._hzShapes();
            this._hz = shapes.map((parts) => {
                const m = new THREE.InstancedMesh(tiltedBoxes(parts),
                    new THREE.MeshLambertMaterial({ vertexColors: true, fog: false, emissive: 0x6b5e52, emissiveIntensity: 0.62 }), 18);
                m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
                m.frustumCulled = false;
                m.count = 0;
                m.renderOrder = -2;
                this.scene.add(m);
                return m;
            });
            this._hzCell = null;
        },
        _updateHorizon(P, fog) {
            if (!this._hz) this._initHorizon();
            const W = LM.world, STEP = this.HZ_STEP;
            const ci = Math.round(P.x / STEP), cj = Math.round(P.z / STEP);
            if (this._hzCell !== ci + ',' + cj) {
                this._hzCell = ci + ',' + cj;
                const counts = this._hz.map(() => 0);
                const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
                for (let i = ci - 3; i <= ci + 3; i++) for (let j = cj - 3; j <= cj + 3; j++) {
                    const pick = W.hash2(i, j, C.SEED + 8801);
                    if (pick > 0.62) continue;                                  // 3.13 : horizon mieux peuplé
                    const kind = Math.floor(W.hash3(i, j, 1, C.SEED + 8802) * this._hz.length) % this._hz.length;
                    const x = i * STEP + (W.hash2(i, j, C.SEED + 8803) - 0.5) * STEP * 0.6;
                    const z = j * STEP + (W.hash2(j, i, C.SEED + 8804) - 0.5) * STEP * 0.6;
                    if (Math.hypot(x, z) < 90) continue;                        // on laisse le camp dégagé
                    if (Math.abs(x) > C.WORLD_RADIUS || Math.abs(z) > C.WORLD_RADIUS) continue;
                    const mesh = this._hz[kind];
                    if (counts[kind] >= 18) continue;
                    const y = W.terrainHeight(Math.round(x), Math.round(z)) + W.heightOffset;
                    const s = 0.95 + W.hash2(i + 5, j - 3, C.SEED + 8805) * 1.35;   // 3.13 : tailles plus variées
                    q.setFromAxisAngle(v.set(0, 1, 0), W.hash2(i - 2, j + 7, C.SEED + 8806) * 6.283);
                    m4.compose(v.set(x, y - 2, z), q, sc.set(s, s * (0.85 + W.hash2(i, j, C.SEED + 8807) * 0.5), s));
                    mesh.setMatrixAt(counts[kind]++, m4);
                }
                this._hz.forEach((mesh, i) => { mesh.count = counts[i]; mesh.instanceMatrix.needsUpdate = true; });
            }
            // Les monuments se fondent dans la brume du moment : ils appartiennent au décor, pas au premier plan
            for (const mesh of this._hz) mesh.material.color.setHex(0xffffff).lerp(fog, 0.62);   // 3.13 : silhouettes plus lisibles, mais fondues dans le lointain
        },

        // ---------------- 3.11 : feu de camp ----------------
        // Le camp est le seul endroit du monde avec un vrai foyer : pierres, bûches,
        // flammes qui vacillent, lumière chaude et braises. Il n'existe qu'en Survie.
        _initCampfire() {
            this._fire = null;
            if (LM.world.mode !== 'survival') return;
            const W = LM.world, B = W.base;
            const fx = B.x - 4.5, fz = B.z + 4.5;
            const gy = W.groundAt(fx, fz);
            if (gy === null) return;                       // le camp n'est pas encore chargé : on réessaiera
            const g = new THREE.Group();
            g.position.set(fx, gy, fz);
            const lam = (c) => new THREE.MeshLambertMaterial({ color: c });
            // cercle de pierres
            for (let i = 0; i < 9; i++) {
                const a = i * 0.698, r = 0.82;
                const st = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.3), lam(i % 2 ? 0x6b6b70 : 0x56565c));
                st.position.set(Math.cos(a) * r, 0.1, Math.sin(a) * r);
                st.rotation.y = a; g.add(st);
            }
            // bûches croisées
            for (let i = 0; i < 4; i++) {
                const a = i * 0.785 + 0.3;
                const lg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1.15), lam(i % 2 ? 0x4e3a24 : 0x3b2c1b));
                lg.position.set(Math.cos(a) * 0.1, 0.2, Math.sin(a) * 0.1);
                lg.rotation.set(0.22, a, 0); g.add(lg);
            }
            // flammes : trois lames additives qui vacillent
            const flames = [];
            for (let i = 0; i < 3; i++) {
                const m = new THREE.Mesh(new THREE.ConeGeometry(0.3 - i * 0.07, 0.8 + i * 0.3, 6),
                    new THREE.MeshBasicMaterial({ color: i === 0 ? 0xfff0a0 : i === 1 ? 0xffa02a : 0xff5a18,
                        transparent: true, opacity: 0.85 - i * 0.2, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
                m.position.y = 0.45 + i * 0.12;
                g.add(m); flames.push(m);
            }
            const light = new THREE.PointLight(0xff9a3c, 1.35, 11, 1.9);
            light.position.y = 1;
            g.add(light);
            this.scene.add(g);
            this._fire = { g, flames, light, x: fx, y: gy, z: fz, t: 0 };
        },
        // 3.13 — Vie du camp : caisses, tonneaux, sacs, linge tendu, outils, et quelques poules
        // qui marchent. Décor pur : rien de solide, aucune collision, aucun effet de jeu.
        // 3.13 — Cristaux géants : des repères de Lorenite de 10 à 20 blocs, posés sur une grille
        // large dans les zones cristallines. Ce sont des décors (aucun bloc, aucune sauvegarde touchée).
        GC_STEP: 96,
        _initGiant() {
            const parts = [];
            const shard = (x, z, w, h, rx, rz) => parts.push({ x, y: h / 2, z, w, h, d: w, rx, rz, c: '#e7a63c' });
            shard(0, 0, 1.0, 3.4, 0, 0);
            shard(0.5, 0.3, 0.62, 2.3, 0.05, -0.16);
            shard(-0.55, 0.15, 0.5, 1.8, -0.04, 0.2);
            shard(0.1, -0.55, 0.42, 1.4, 0.18, 0.06);
            const geo = tiltedBoxes(parts);
            const mat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xc07a1c, emissiveIntensity: 0.5 });
            this._gc = new THREE.InstancedMesh(geo, mat, 10);
            this._gc.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            this._gc.frustumCulled = false;
            this._gc.count = 0;
            this.scene.add(this._gc);
            this._gcLight = new THREE.PointLight(0xffb43c, 0, 26, 1.7);
            this.scene.add(this._gcLight);
            this._gcList = [];
            this._gcCell = null;
        },
        _updateGiant(dt, P) {
            if (!this._gc) this._initGiant();
            const W = LM.world, STEP = this.GC_STEP;
            const ci = Math.round(P.x / STEP), cj = Math.round(P.z / STEP);
            if (this._gcCell !== ci + ',' + cj) {
                this._gcCell = ci + ',' + cj;
                const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
                let n = 0; this._gcList.length = 0;
                for (let i = ci - 2; i <= ci + 2 && n < 10; i++) for (let j = cj - 2; j <= cj + 2 && n < 10; j++) {
                    const x = Math.round(i * STEP + (W.hash2(i, j, C.SEED + 8901) - 0.5) * STEP * 0.7);
                    const z = Math.round(j * STEP + (W.hash2(j, i, C.SEED + 8902) - 0.5) * STEP * 0.7);
                    if (Math.hypot(x, z) < 70) continue;                       // pas au camp
                    if (W.getZone(x, z) !== 'crystal') continue;               // uniquement en terre de Lorenite
                    if (W.isWater && W.isWater(x, z)) continue;
                    const y = W.terrainHeight(x, z) + W.heightOffset;
                    const s = 3.0 + W.hash2(i + 3, j - 1, C.SEED + 8903) * 3.2;   // ~10 à 20 blocs de haut
                    q.setFromAxisAngle(v.set(0, 1, 0), W.hash2(i - 4, j + 2, C.SEED + 8904) * 6.283);
                    m4.compose(v.set(x, y - 1.5, z), q, sc.set(s * 0.8, s, s * 0.8));
                    this._gc.setMatrixAt(n++, m4);
                    this._gcList.push(x, y + s * 2.2, z);
                }
                this._gc.count = n;
                this._gc.instanceMatrix.needsUpdate = true;
            }
            // Pulsation : la lumière suit le cristal le plus proche et respire lentement
            const L = this._gcLight, list = this._gcList;
            let bd = 1e9, bi = -1;
            for (let k = 0; k < list.length; k += 3) {
                const d = Math.hypot(list[k] - P.x, list[k + 2] - P.z);
                if (d < bd) { bd = d; bi = k; }
            }
            this._gcT = (this._gcT || 0) + dt;
            if (bi >= 0 && bd < 46) {
                L.position.set(list[bi], list[bi + 1] - 2, list[bi + 2]);
                L.intensity = (1.5 + Math.sin(this._gcT * 1.6) * 0.75) * Math.max(0, 1 - bd / 46);
            } else L.intensity = 0;
            if (this._gc.material.emissiveIntensity !== undefined)
                this._gc.material.emissiveIntensity = 0.42 + Math.sin(this._gcT * 1.6) * 0.16;
        },
        // 3.15 — Objets du quotidien : ce qui fait un village de pionniers plutôt qu'un poste militaire
        // 3.24 — Étagère à trophées : les trouvailles du jour se posent ici, visibles au camp.
        // En vue première personne le joueur ne se voit pas, donc une récompense qu'on ne peut
        // pas regarder ne vaut rien : c'est le camp qui sert de vitrine.
        // Les douze socles sont construits une fois ; seule leur visibilité suit la collection.
        _trophyShelf(g, B, lam, box, at) {
            const dx = 2.2, dz = -4.6, y = at(dx, dz), X = B.x + dx, Z = B.z + dz;
            for (const sx of [-1.15, 1.15]) box(0.12, 1.5, 0.12, 0x6b4a2b, X + sx, y + 0.75, Z, 0);   // montants
            for (let r = 0; r < 3; r++) box(2.5, 0.07, 0.34, 0x8a6338, X, y + 0.52 + r * 0.42, Z, 0);  // planches
            const mesh = (geo, col, emi) => new THREE.Mesh(geo, new THREE.MeshLambertMaterial(
                emi ? { color: col, emissive: col, emissiveIntensity: 0.55 } : { color: col }));
            const T = THREE;
            const forme = {
                frost_lantern: () => mesh(new T.BoxGeometry(0.13, 0.19, 0.13), 0x8fd8ea, 1),
                old_compass: () => mesh(new T.CylinderGeometry(0.1, 0.1, 0.04, 10), 0xb98b46),
                miner_bell: () => mesh(new T.ConeGeometry(0.1, 0.18, 8), 0xa8761f),
                cave_fossil: () => mesh(new T.BoxGeometry(0.19, 0.04, 0.14), 0xd6cdb4),
                carved_rune: () => mesh(new T.BoxGeometry(0.1, 0.22, 0.05), 0x8d939b),
                glass_float: () => mesh(new T.SphereGeometry(0.1, 10, 8), 0x6fae92),
                copper_key: () => mesh(new T.BoxGeometry(0.05, 0.21, 0.05), 0xc07a3e),
                star_shard: () => mesh(new T.OctahedronGeometry(0.11), 0xf5c542, 1),
                wolf_totem: () => mesh(new T.BoxGeometry(0.12, 0.26, 0.12), 0x5d4733),
                clay_whistle: () => mesh(new T.CylinderGeometry(0.06, 0.08, 0.17, 7), 0xb5643f),
                iron_cog: () => mesh(new T.CylinderGeometry(0.11, 0.11, 0.05, 9), 0x6a6f78),
                amber_drop: () => mesh(new T.SphereGeometry(0.1, 9, 7), 0xd98a1f, 1),
            };
            this._trophies = [];
            LM.FINDS.forEach((id, i) => {
                const r = Math.floor(i / 4), c = i % 4;
                const m = (forme[id] || forme.iron_cog)();
                m.position.set(X - 0.86 + c * 0.57, y + 0.56 + r * 0.42 + 0.1, Z);
                m.visible = false;
                g.add(m);
                this._trophies.push({ id, m });
            });
            this._syncTrophies();
        },
        // Accorde l'étagère à la collection ; appelée au départ puis une fois par seconde
        _syncTrophies() {
            if (!this._trophies || !LM.finds || !LM.game || !LM.game.stats) return;
            for (const t of this._trophies) t.m.visible = LM.finds.has(LM.game, t.id);
        },
        _campComfort(g, B, lam, box, at) {
            this._trophyShelf(g, B, lam, box, at);
            // banc près du feu
            const by = at(-3.2, 5.6);
            box(1.5, 0.12, 0.42, 0x8a6338, B.x - 3.2, by + 0.45, B.z + 5.6, 0.25);
            for (const dx of [-0.55, 0.55]) {
                box(0.14, 0.42, 0.34, 0x6b4a2b, B.x - 3.2 + dx * 0.95, by + 0.22, B.z + 5.6 + dx * 0.25, 0.25);
            }
            // séchoir à herbes : un cadre de bois et des bottes suspendues
            const hy = at(4.4, -6.2);
            for (const dx of [-0.9, 0.9]) box(0.1, 1.5, 0.1, 0x6b4a2b, B.x + 4.4 + dx, hy + 0.75, B.z - 6.2, 0);
            box(2, 0.08, 0.08, 0x7a5430, B.x + 4.4, hy + 1.45, B.z - 6.2, 0);
            for (let i = 0; i < 4; i++) {
                const hb = box(0.16, 0.42, 0.1, i % 2 ? 0x6f7a46 : 0x867a3c, B.x + 3.7 + i * 0.5, hy + 1.2, B.z - 6.2, 0);
                hb.userData.sway = 4 + i;
            }
            // seau d'eau et tonnelet de réserve
            const wy = at(-1.6, 6.8);
            const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.3, 8), lam(0x7a5430));
            bucket.position.set(B.x - 1.6, wy + 0.15, B.z + 6.8); g.add(bucket);
            const water = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 8), lam(0x3f6b86));
            water.position.set(B.x - 1.6, wy + 0.29, B.z + 6.8); g.add(water);
            // tas de bois coupé
            const ly = at(2.6, 6.4);
            for (let r = 0; r < 3; r++) for (let i = 0; i < 3 - r; i++) {
                const lg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.9, 7), lam(r % 2 ? 0x7a5430 : 0x6b4a2b));
                lg.rotation.z = Math.PI / 2;
                lg.position.set(B.x + 2.6 + (i - (2 - r) / 2) * 0.24, ly + 0.11 + r * 0.21, B.z + 6.4);
                g.add(lg);
            }
        },
        _initCampLife() {
            this._camp = null;
            if (LM.world.mode !== 'survival') return;
            const W = LM.world, B = W.base;
            const gy = W.groundAt(B.x, B.z);
            if (gy === null) return;
            const g = new THREE.Group();
            const lam = (c) => new THREE.MeshLambertMaterial({ color: c });
            const box = (w, h, d, c, x, y, z, ry) => {
                const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lam(c));
                m.position.set(x, y, z); if (ry) m.rotation.y = ry; g.add(m); return m;
            };
            const at = (dx, dz) => { const y = W.groundAt(B.x + dx, B.z + dz); return y === null ? gy : y; };
            // caisses et tonneaux empilés contre l'atelier
            const crates = [[5.5, -3.5, 0.3], [6.3, -3.1, 0.9], [5.8, -4.4, 0.1], [-6.2, 2.6, 0.5], [-5.4, 3.3, 1.1]];
            for (const [dx, dz, r] of crates) {
                const y = at(dx, dz), h = 0.55 + (r % 0.3);
                box(0.72, h, 0.72, 0x8a6338, B.x + dx, y + h / 2, B.z + dz, r);
                box(0.76, 0.07, 0.12, 0x5f4426, B.x + dx, y + h * 0.62, B.z + dz, r);
            }
            for (const [dx, dz] of [[6.9, -4.6], [-6.8, 1.6], [4.2, 5.4]]) {
                const y = at(dx, dz);
                const b = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.32, 0.86, 8), lam(0x7a5430));
                b.position.set(B.x + dx, y + 0.43, B.z + dz); g.add(b);
                const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.08, 8), lam(0x4a4a50));
                ring.position.set(B.x + dx, y + 0.6, B.z + dz); g.add(ring);
            }
            // sacs de toile affaissés
            for (const [i, [dx, dz]] of [[5.1, 4.6], [5.6, 5.2], [-4.6, -5.2]].entries()) {
                const y = at(dx, dz);
                box(0.52, 0.46, 0.4, 0xa88c60, B.x + dx, y + 0.23, B.z + dz, i * 0.6);        // ballot
                box(0.3, 0.16, 0.26, 0x967b53, B.x + dx, y + 0.53, B.z + dz, i * 0.6 + 0.3);  // col replié
            }
            // outils appuyés : une pelle et une hache
            const tool = (dx, dz, a, c) => {
                const y = at(dx, dz);
                const t = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 1.3, 5), lam(0x6b4a2b));
                t.position.set(B.x + dx, y + 0.62, B.z + dz); t.rotation.z = a; g.add(t);
                const hd = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 0.08), lam(c));
                hd.position.set(B.x + dx - Math.sin(a) * 0.62, y + 1.2, B.z + dz); hd.rotation.z = a; g.add(hd);
            };
            tool(-5.9, -2.4, 0.22, 0x9aa0a8); tool(-6.3, -1.7, -0.18, 0x8d939b);
            // linge tendu entre deux piquets
            const lx = B.x - 2.6, lz = B.z - 6.4, ly = at(-2.6, -6.4);
            for (const dx of [-2.2, 2.2]) box(0.12, 2.1, 0.12, 0x6b4a2b, lx + dx, ly + 1.05, lz, 0);
            box(4.4, 0.04, 0.04, 0x8a7b5e, lx, ly + 2.0, lz, 0);
            const clothC = [0xb4603a, 0x7d8a6a, 0xa89363, 0x6f6f7d];
            for (let i = 0; i < 4; i++) {
                const c = box(0.62, 0.72 + (i % 2) * 0.2, 0.03, clothC[i], lx - 1.5 + i * 1.0, ly + 1.62 - (i % 2) * 0.1, lz, 0);
                c.userData.sway = i;
            }
            this._campComfort(g, B, lam, box, at);
            // poules : un corps, une tête, une crête ; elles marchent en petits cercles
            const hens = [];
            for (let i = 0; i < 4; i++) {
                const h = new THREE.Group();
                const skin = i === 3 ? 0xd8c9a8 : 0xefe6d4;
                const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.24), lam(skin)); h.add(body);
                const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.16), lam(skin));
                tail.position.set(-0.2, 0.08, 0); tail.rotation.z = 0.5; h.add(tail);
                const head = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.15), lam(skin));
                head.position.set(0.2, 0.19, 0); h.add(head);
                for (const sgn of [-1, 1]) {
                    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.05), lam(0xe0a63a));
                    leg.position.set(0.02, -0.19, sgn * 0.07); h.add(leg);
                }
                const comb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.04), lam(0xcc3a2a));
                comb.position.set(0.2, 0.31, 0); h.add(comb);
                const beak = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.05), lam(0xe0a63a));
                beak.position.set(0.31, 0.17, 0); h.add(beak);
                g.add(h);
                hens.push({ g: h, a: i * 1.6, r: 2.2 + i * 0.7, sp: 0.32 + i * 0.07, cx: B.x + 3.5 - i * 2.2, cz: B.z + 5.0 - i * 1.4 });
            }
            this.scene.add(g);
            this._camp = { g, hens, cloth: g.children.filter(c => c.userData.sway !== undefined), t: 0, base: B, gy };
        },
        _updateCampLife(dt, P) {
            if (this._camp === undefined || (this._camp === null && (this._campRetry = (this._campRetry || 0) + dt) > 2)) {
                this._campRetry = 0; this._initCampLife();
            }
            const c = this._camp;
            if (!c) return;
            const near = Math.hypot(P.x - c.base.x, P.z - c.base.z) < 56;
            c.g.visible = near;
            if (!near) return;
            // 3.24 : l'étagère suit la collection, vérifiée une fois par seconde
            this._trophyT = (this._trophyT || 0) + dt;
            if (this._trophyT > 1) { this._trophyT = 0; this._syncTrophies(); }
            c.t += dt;
            for (const cl of c.cloth) cl.rotation.x = Math.sin(c.t * 1.1 + cl.userData.sway) * 0.16;
            const W = LM.world;
            // 3.17 — Si le marchand jette du grain, les poules accourent et picorent sur place
            const grain = LM.npc && LM.npc.feeding;
            for (const h of c.hens) {
                h.st = (h.st || 0) - dt;
                if (h.st <= 0) {                                  // changement d'occupation
                    h.st = 2 + Math.random() * 5;
                    h.act = grain ? 'grain' : ['marche', 'picore', 'gratte', 'marche'][Math.floor(Math.random() * 4)];
                }
                if (grain) h.act = 'grain';
                else if (h.act === 'grain') { h.act = 'marche'; h.st = 1 + Math.random() * 3; }   // le grain est fini
                let x, z;
                if (h.act === 'grain') {
                    // elle se rapproche du grain, puis picore vite
                    const dx = grain.x - (h.px === undefined ? h.cx : h.px), dz = grain.z - (h.pz === undefined ? h.cz : h.pz);
                    const d = Math.hypot(dx, dz) || 1;
                    const sp = d > 1.2 ? 1.4 : 0;
                    h.px = (h.px === undefined ? h.cx : h.px) + dx / d * sp * dt;
                    h.pz = (h.pz === undefined ? h.cz : h.pz) + dz / d * sp * dt;
                    x = h.px; z = h.pz;
                    h.g.rotation.y = Math.atan2(dx, dz);
                    h.g.children[2].rotation.z = Math.abs(Math.sin(c.t * 9 + h.a)) * 0.9;
                } else if (h.act === 'marche') {
                    h.a += dt * h.sp;
                    x = h.px = h.cx + Math.cos(h.a) * h.r; z = h.pz = h.cz + Math.sin(h.a) * h.r;
                    h.g.rotation.y = -h.a - 1.57;
                    h.g.children[2].rotation.z = Math.sin(c.t * 3 + h.a) * 0.25;
                } else {
                    x = h.px === undefined ? h.cx + Math.cos(h.a) * h.r : h.px;
                    z = h.pz === undefined ? h.cz + Math.sin(h.a) * h.r : h.pz;
                    if (h.act === 'picore') h.g.children[2].rotation.z = Math.abs(Math.sin(c.t * 7)) * 0.85;
                    else {                                        // elle gratte le sol d'une patte
                        h.g.children[2].rotation.z = 0.3;
                        h.g.rotation.y += Math.sin(c.t * 5) * 0.02;
                        h.g.children[3].rotation.x = Math.sin(c.t * 11) * 0.7;
                    }
                }
                const gy = W.groundAt(x, z);
                const saut = h.act === 'marche' || h.act === 'grain' ? Math.abs(Math.sin(c.t * 7 + h.a)) * 0.04 : 0;
                h.g.position.set(x, (gy === null ? c.gy : gy) + 0.33 + saut, z);
            }
        },
        _updateCampfire(dt, P) {
            if (this._fire === undefined || (this._fire === null && (this._fireRetry = (this._fireRetry || 0) + dt) > 2)) {
                this._fireRetry = 0; this._initCampfire();
            }
            const f = this._fire;
            if (!f) return;
            const d = Math.hypot(P.x - f.x, P.z - f.z);
            const on = d < 70;
            f.g.visible = on;
            if (!on) { f.light.intensity = 0; return; }
            f.t += dt;
            // vacillement : chaque lame respire à son rythme, la lumière suit
            for (let i = 0; i < f.flames.length; i++) {
                const k = 1 + Math.sin(f.t * (7 + i * 2.5) + i) * 0.16 + Math.sin(f.t * 3.1 + i * 2) * 0.08;
                f.flames[i].scale.set(k, k * 1.1, k);
                f.flames[i].rotation.y = f.t * (0.7 + i * 0.3);
            }
            f.light.intensity = d < 26 ? 1.25 + Math.sin(f.t * 9) * 0.22 + Math.sin(f.t * 21) * 0.1 : 0;
        },

        // ---------------- 3.10 : poussière dans l'air ----------------
        // Une poignée de grains qui dérivent autour du joueur. Ils suivent une boîte glissante :
        // dès qu'un grain sort du cube, il réapparaît de l'autre côté — le champ paraît infini
        // pour 160 points mis à jour par image.
        _initDust() {
            const N = 160, R = 13;
            const pos = new Float32Array(N * 3), sp = new Float32Array(N * 2);
            for (let i = 0; i < N; i++) {
                pos[i * 3] = (Math.random() - 0.5) * 2 * R;
                pos[i * 3 + 1] = (Math.random() - 0.5) * 2 * R;
                pos[i * 3 + 2] = (Math.random() - 0.5) * 2 * R;
                sp[i * 2] = 0.1 + Math.random() * 0.25;            // vitesse de chute
                sp[i * 2 + 1] = Math.random() * 6.283;             // phase du balancement
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            const mat = new THREE.PointsMaterial({
                size: 0.075, color: 0xffd7a2, transparent: true, opacity: 0.42,
                depthWrite: false, sizeAttenuation: true, fog: true,
            });
            this._dust = new THREE.Points(geo, mat);
            this._dust.frustumCulled = false;
            this._dustSp = sp;
            this._dustR = R;
            this.scene.add(this._dust);
        },
        _updateDust(dt, P, night) {
            if (!this._dust) this._initDust();
            const d = this._dust, R = this._dustR, sp = this._dustSp;
            const arr = d.geometry.attributes.position.array;
            this._dustT = (this._dustT || 0) + dt;
            for (let i = 0; i < arr.length; i += 3) {
                const k = (i / 3) * 2;
                arr[i] += Math.sin(this._dustT * 0.6 + sp[k + 1]) * dt * 0.35;      // balancement
                arr[i + 1] -= sp[k] * dt;                                           // chute lente
                arr[i + 2] += Math.cos(this._dustT * 0.5 + sp[k + 1]) * dt * 0.3;
                // boîte glissante centrée sur le joueur
                if (arr[i] - P.x > R) arr[i] -= 2 * R; else if (arr[i] - P.x < -R) arr[i] += 2 * R;
                if (arr[i + 1] - P.y > R) arr[i + 1] -= 2 * R; else if (arr[i + 1] - P.y < -R) arr[i + 1] += 2 * R;
                if (arr[i + 2] - P.z > R) arr[i + 2] -= 2 * R; else if (arr[i + 2] - P.z < -R) arr[i + 2] += 2 * R;
            }
            d.geometry.attributes.position.needsUpdate = true;
            d.material.opacity = night ? 0.22 : 0.42;
        },

        // ---------------- 3.8 : l'armée au loin (deux lignes qui s'affrontent) ----------------
        // Des centaines de combattants dessinés en quelques appels : ils n'ont pas d'intelligence,
        // ils donnent la masse de la bataille autour de l'arène où le joueur se bat vraiment.


        // ---------------- Repères visibles de loin ----------------
        _initLandmarks() {
            const W = LM.world;
            const basic = (c, extra) => new THREE.MeshBasicMaterial(Object.assign({ color: c, fog: false }, extra || {}));
            for (const p of W.allPois()) {
                const g = new THREE.Group();
                let near = null;      // partie toujours visible (cristal géant), sinon silhouette lointaine seulement
                let smoke = null;     // 3.5 : fumée de guerre, visible de près comme de loin
                const base = new THREE.Color();
                switch (p.type) {
                    case 'tower': { const m = new THREE.Mesh(new THREE.BoxGeometry(5, 19, 5), basic(0x6f7066)); m.position.y = 9.5; g.add(m); base.set(0x6f7066); break; }
                    case 'giant_tree': {
                        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 15, 6), basic(0x5a3f25)); t.position.y = 7.5; g.add(t);
                        const c = new THREE.Mesh(new THREE.IcosahedronGeometry(6.5, 0), basic(0x3c7a2c)); c.position.y = 16; g.add(c);
                        base.set(0x3c7a2c); break;
                    }
                    case 'ruin': { const m = new THREE.Mesh(new THREE.BoxGeometry(9, 3, 9), basic(0x6d7466)); m.position.y = 1.5; g.add(m); base.set(0x6d7466); break; }
                    case 'giant_crystal': {
                        near = new THREE.Group();
                        const mat = basic(0xffb347, { fog: false });
                        const parts = [[0, 0, 0, 2.2, 13, 0], [2.2, 0, 1, 1.2, 7, 0.35], [-2, 0, -0.8, 1.3, 8, -0.3], [0.6, 0, -2, 0.9, 5, 0.25], [-1, 0, 2, 0.8, 4.5, -0.2]];
                        // les 5 pointes sont fusionnées en une seule géométrie (1 appel de rendu)
                        const pos = [];
                        for (const [x, y, z, r, h, tilt] of parts) {
                            const o = new THREE.Object3D();
                            o.scale.set(r, h / 2, r); o.position.set(x, y + h / 2 - 0.5, z); o.rotation.z = tilt; o.rotation.y = tilt * 3; o.updateMatrix();
                            const g = new THREE.OctahedronGeometry(1, 0).applyMatrix4(o.matrix);
                            pos.push(...g.attributes.position.array); g.dispose();
                        }
                        const geo = new THREE.BufferGeometry();
                        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
                        near.add(new THREE.Mesh(geo, mat));
                        g.add(near); base.set(0xffb347);
                        break;
                    }
                    // 3.5 — Champ de bataille et camps détruits : colonne de fumée visible de très loin
                    case 'battlefield': case 'camp_ruin': {
                        const big = p.type === 'battlefield';
                        smoke = new THREE.Group();
                        for (let i = 0; i < (big ? 3 : 2); i++) {
                            const h = (big ? 30 : 16) + i * (big ? 12 : 7);
                            const r0 = (big ? 1.5 : 0.8) + i * (big ? 1 : 0.5);
                            const col = new THREE.Mesh(new THREE.CylinderGeometry(r0 * 1.6, r0, h, 6, 1, true),
                                basic(0x2a2622, { transparent: true, opacity: (big ? 0.2 : 0.16) - i * 0.045, depthWrite: false, side: THREE.DoubleSide }));
                            col.position.set(i * 1.3, (big ? 7 : 4) + h / 2, -i * 0.9);
                            smoke.add(col);
                        }
                        g.add(smoke);
                        if (big) { const m = new THREE.Mesh(new THREE.BoxGeometry(26, 2, 26), basic(0x332e2b)); m.position.y = 1; g.add(m); base.set(0x332e2b); }
                        break;
                    }
                    default: break;
                }
                // Faisceau lumineux au-dessus des grottes spéciales et des portails (visible de très loin, surtout la nuit)
                let beam = null;
                if (p.type === 'cave' || p.type === 'portal') {
                    beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 70, 6, 1, true),
                        basic(p.type === 'cave' ? 0xffd27a : 0xff9a3c, { transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
                    beam.position.y = 35 + (p.type === 'cave' ? 5 : 7);
                    g.add(beam);
                }
                if (!g.children.length) continue;
                g.position.set(p.x + 0.5, p.y + 1, p.z + 0.5);
                if (p.type === 'giant_tree') g.position.x += 0.5, g.position.z += 0.5;
                g.visible = false;
                this.scene.add(g);
                this._landmarks.push({ p, g, near, beam, smoke, base, mats: g.children.filter(m => m !== beam && m !== near && m !== smoke).map(m => m.material) });
            }
        },
        _updateLandmarks(px, pz, fog, night) {
            const rd = LM.world.renderDistance;
            for (const L of this._landmarks) {
                const d = Math.hypot(L.p.x - px, L.p.z - pz);
                const far = d > rd * 0.85;
                L.g.visible = d < 330;
                if (!L.g.visible) continue;
                const haze = Math.min(0.75, Math.max(0, (d - rd * 0.6) / 300));
                for (const m of L.mats) { m.visible = far; m.color.copy(L.base).lerp(fog, haze + 0.15); }
                if (L.near) { for (const m of L.near.children) m.material.color.setRGB(0.62, 0.95, 1).lerp(fog, haze * 0.7); }
                if (L.beam) { L.beam.material.opacity = (night ? 0.32 : 0.12) * (d < 12 ? d / 12 : 1); L.beam.rotation.y += 0.004; }
                if (L.smoke) {       // la fumée tourne lentement et se fond dans la brume au loin
                    L.smoke.rotation.y += 0.0012;
                    for (const m of L.smoke.children) m.material.color.setHex(0x2a2622).lerp(fog, haze * 0.6);
                }
            }
        },
        // Lieu remarquable le plus proche (pour le Mineraidex / guide éventuel)
        nearestLandmark(px, pz) {
            let best = null, bd = 1e9;
            for (const L of this._landmarks) { const d = Math.hypot(L.p.x - px, L.p.z - pz); if (d < bd) { bd = d; best = L.p; } }
            return best;
        },

        // ---------------- Ambiance : particules autour du joueur ----------------
        _initAmbient() {
            const make = (n, additive) => {
                const g = new THREE.BufferGeometry();
                const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), al = new Float32Array(n), sz = new Float32Array(n);
                g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
                g.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
                g.setAttribute('alpha', new THREE.BufferAttribute(al, 1).setUsage(THREE.DynamicDrawUsage));
                g.setAttribute('size', new THREE.BufferAttribute(sz, 1).setUsage(THREE.DynamicDrawUsage));
                const mat = new THREE.ShaderMaterial({
                    uniforms: { uScale: { value: 300 } },
                    transparent: true, depthWrite: false, vertexColors: true,
                    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
                    vertexShader: `uniform float uScale; attribute float alpha; attribute float size; varying vec3 vC; varying float vA;
                        void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0);
                        gl_PointSize = size * uScale / max(0.5, -mv.z); gl_Position = projectionMatrix * mv; }`,
                    fragmentShader: `varying vec3 vC; varying float vA;
                        void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vC, vA * smoothstep(0.5, 0.1, d)); }`,
                });
                const pts = new THREE.Points(g, mat);
                pts.frustumCulled = false;
                pts.renderOrder = 3;
                this.scene.add(pts);
                const parts = [];
                for (let i = 0; i < n; i++) parts.push({ life: 0, max: 1, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, s: 0.1, ph: Math.random() * 6.28, r: 1, g: 1, b: 1, a: 0, kind: 0 });
                return { pts, g, pos, col, al, sz, parts, n, mat };
            };
            this._amb = {
                soft: make(220, false),     // poussière, feuilles, fumée, papillons
                glow: make(160, true),      // lucioles, braises, étincelles de cristal
            };
            this._ambScale = this._ambScale || 0.75;
        },
        _spawn(pool, init) {
            for (let k = 0; k < pool.n; k++) {
                const i = (pool._next = ((pool._next || 0) + 1) % pool.n);
                const p = pool.parts[i];
                if (p.life > 0) continue;
                init(p);
                p.life = p.max;
                return p;
            }
            return null;
        },
        _updateAmbient(dt, P, ctx) {
            const A = this._amb, sc = this._ambScale;
            const rnd = Math.random;
            const night = ctx.night, day = ctx.day;
            const W = LM.world;
            const biome = W.getBiome(Math.floor(P.x), Math.floor(P.z)), zone = W.getZone(Math.floor(P.x), Math.floor(P.z));
            const outside = P.y > W.surfaceHeight(Math.floor(P.x), Math.floor(P.z)) - 3;
            const em = this._emitters;
            const ground = (x, z) => { const g = W.groundAt(x, z, P.y + 12); return g === null ? P.y - 1.6 : g; };
            // Apparitions par seconde (accumulateur par type)
            this._acc = this._acc || {};
            const emit = (key, perSec, pool, init) => {
                this._acc[key] = (this._acc[key] || 0) + perSec * sc * dt;
                while (this._acc[key] >= 1) { this._acc[key] -= 1; this._spawn(pool, init); }
            };
            // Poussière dorée (jour) ou dans les galeries
            emit('dust', outside ? 4 * day + 1 : 6, A.soft, (p) => {
                p.kind = 0; p.max = 5 + rnd() * 4;
                p.x = P.x + (rnd() - 0.5) * 22; p.y = P.y - 1 + rnd() * 5; p.z = P.z + (rnd() - 0.5) * 22;
                p.vx = (rnd() - 0.5) * 0.2; p.vy = (rnd() - 0.3) * 0.08; p.vz = (rnd() - 0.5) * 0.2;
                p.s = 0.05 + rnd() * 0.05; const w = outside ? 0.95 : 0.8; p.r = w; p.g = w * 0.93; p.b = w * 0.78; p.a = 0.45;
            });
            if (outside) {
                // Feuilles qui tombent en forêt
                if (biome === 'forest' && !zone) emit('leaf', 5, A.soft, (p) => {
                    p.kind = 1; p.max = 6 + rnd() * 3;
                    p.x = P.x + (rnd() - 0.5) * 26; p.z = P.z + (rnd() - 0.5) * 26; p.y = P.y + 4 + rnd() * 6;
                    p.vx = 0.3 + rnd() * 0.3; p.vy = -0.55 - rnd() * 0.3; p.vz = (rnd() - 0.5) * 0.3;
                    p.s = 0.13 + rnd() * 0.06; const au = rnd() < 0.35; p.r = au ? 0.85 : 0.35; p.g = au ? 0.5 : 0.62; p.b = 0.15; p.a = 0.95;
                });
                // Papillons le jour (plaines, forêts)
                // 3.20 — Récompense du rang Seigneur des Mines : une poussière de Lorenite
                // accompagne le joueur. Discrète, et sans aucun effet de jeu.
                if (LM.ranks && LM.ranks.hasAura && LM.ranks.hasAura()) emit('aura', 5, A.glow, (p) => {
                    p.kind = 0; p.max = 1.6 + rnd() * 1.1;
                    p.x = P.x + (rnd() - 0.5) * 1.5; p.z = P.z + (rnd() - 0.5) * 1.5; p.y = P.y - 1.1 + rnd() * 1.6;
                    p.vx = (rnd() - 0.5) * 0.2; p.vy = 0.3 + rnd() * 0.35; p.vz = (rnd() - 0.5) * 0.2;
                    p.s = 0.055 + rnd() * 0.05; p.r = 1; p.g = 0.78; p.b = 0.34; p.a = 0.75;
                });
                // 3.13 — Pollen : de fines poussières dorées montent dans les rais de lumière, le jour.
                if (day > 0.35 && (biome === 'forest' || biome === 'plains') && !zone) emit('pollen', 7, A.glow, (p) => {
                    p.kind = 0; p.max = 5 + rnd() * 4;
                    p.x = P.x + (rnd() - 0.5) * 22; p.z = P.z + (rnd() - 0.5) * 22; p.y = P.y - 1 + rnd() * 5;
                    p.vx = (rnd() - 0.5) * 0.25; p.vy = 0.1 + rnd() * 0.22; p.vz = (rnd() - 0.5) * 0.25;
                    p.s = 0.045 + rnd() * 0.04; p.r = 1; p.g = 0.88; p.b = 0.5; p.a = 0.5 * day;
                });
                // 3.13 — Terres de Lorenite : poussière d'or en suspension et éclats qui montent
                if (zone === 'crystal') {
                    emit('gdust', 9, A.glow, (p) => {
                        p.kind = 0; p.max = 6 + rnd() * 4;
                        p.x = P.x + (rnd() - 0.5) * 24; p.z = P.z + (rnd() - 0.5) * 24; p.y = P.y - 2 + rnd() * 7;
                        p.vx = (rnd() - 0.5) * 0.3; p.vy = 0.12 + rnd() * 0.3; p.vz = (rnd() - 0.5) * 0.3;
                        p.s = 0.06 + rnd() * 0.06; p.r = 1; p.g = 0.76; p.b = 0.3; p.a = 0.75;
                    });
                    emit('gshard', 2.2, A.glow, (p) => {
                        p.kind = 0; p.max = 7 + rnd() * 3;
                        p.x = P.x + (rnd() - 0.5) * 18; p.z = P.z + (rnd() - 0.5) * 18; p.y = P.y + rnd() * 4;
                        p.vx = (rnd() - 0.5) * 0.12; p.vy = 0.18 + rnd() * 0.16; p.vz = (rnd() - 0.5) * 0.12;
                        p.s = 0.17 + rnd() * 0.1; p.r = 1; p.g = 0.84; p.b = 0.42; p.a = 0.9;
                    });
                }
                if (day > 0.5 && (biome === 'plains' || biome === 'forest') && !zone) emit('bfly', 0.9, A.soft, (p) => {
                    p.kind = 2; p.max = 10 + rnd() * 6;
                    p.x = P.x + (rnd() - 0.5) * 24; p.z = P.z + (rnd() - 0.5) * 24; p.y = ground(p.x, p.z) + 0.6 + rnd() * 1.2; p.by = p.y;
                    const a = rnd() * 6.28; p.vx = Math.cos(a) * 0.9; p.vz = Math.sin(a) * 0.9; p.vy = 0;
                    const pal = [[1, 0.85, 0.2], [1, 1, 1], [0.4, 0.7, 1], [1, 0.5, 0.15]][Math.floor(rnd() * 4)];
                    p.r = pal[0]; p.g = pal[1]; p.b = pal[2]; p.a = 1; p.s = 0.16;
                });
                // Lucioles la nuit
                if (night && !zone && biome !== 'desert') emit('fly', 10, A.glow, (p) => {
                    p.kind = 3; p.max = 5 + rnd() * 4;
                    p.x = P.x + (rnd() - 0.5) * 30; p.z = P.z + (rnd() - 0.5) * 30; p.y = ground(p.x, p.z) + 0.4 + rnd() * 2.2;
                    p.vx = (rnd() - 0.5) * 0.5; p.vy = (rnd() - 0.5) * 0.2; p.vz = (rnd() - 0.5) * 0.5;
                    p.r = 0.8; p.g = 1; p.b = 0.4; p.a = 1; p.s = 0.17;
                });
                // Volcan : cendres et braises
                if (zone === 'volcano') emit('ash', 6, A.soft, (p) => {
                    p.kind = 0; p.max = 6; p.x = P.x + (rnd() - 0.5) * 26; p.z = P.z + (rnd() - 0.5) * 26; p.y = P.y + rnd() * 7;
                    p.vx = 0.25; p.vy = -0.15; p.vz = 0.1; p.s = 0.06; p.r = p.g = p.b = 0.25; p.a = 0.7;
                });
            }
            // Fumée des torches proches, de la lave et des cheminées du volcan ; braises ; étincelles des cristaux
            this._torchT = (this._torchT || 0) - dt;
            if (this._torchT <= 0) {
                this._torchT = 1;
                const t = W.allTorches(), near = [];
                for (const v of t) { const dx = v[0] - P.x, dz = v[2] - P.z; if (dx * dx + dz * dz < 18 * 18) near.push(v); }
                this._nearTorches = near.slice(0, 24);
                this._campSmoke = LM.camp && W.mode === 'survival' ? LM.camp.smokeSources() : [];
            }
            const torches = this._nearTorches || [];
            if (torches.length) emit('tsmoke', Math.min(10, torches.length * 1.2), A.soft, (p) => {
                const v = torches[Math.floor(rnd() * torches.length)];
                p.kind = 4; p.max = 2.2 + rnd(); p.x = v[0] + 0.5 + (rnd() - 0.5) * 0.1; p.y = v[1] + 0.95; p.z = v[2] + 0.5;
                p.vx = (rnd() - 0.5) * 0.1; p.vy = 0.7 + rnd() * 0.3; p.vz = (rnd() - 0.5) * 0.1; p.s = 0.08; p.r = p.g = p.b = 0.55; p.a = 0.45;
            });
            // 3.11 — Feu de camp : braises qui montent et fumée au-dessus du foyer
            const fire = this._fire;
            if (fire && Math.hypot(P.x - fire.x, P.z - fire.z) < 34) {
                emit('cfember', 7, A.glow, (p) => {
                    p.kind = 0; p.max = 1.6 + rnd() * 1.2;
                    p.x = fire.x + (rnd() - 0.5) * 0.5; p.y = fire.y + 0.7; p.z = fire.z + (rnd() - 0.5) * 0.5;
                    p.vx = (rnd() - 0.5) * 0.5; p.vy = 1.5 + rnd() * 1.4; p.vz = (rnd() - 0.5) * 0.5;
                    p.s = 0.07; p.r = 1; p.g = 0.6 + rnd() * 0.3; p.b = 0.18; p.a = 1;
                });
                emit('cfsmoke', 4, A.soft, (p) => {
                    p.kind = 4; p.max = 3 + rnd() * 1.5;
                    p.x = fire.x + (rnd() - 0.5) * 0.4; p.y = fire.y + 1.2; p.z = fire.z + (rnd() - 0.5) * 0.4;
                    p.vx = (rnd() - 0.5) * 0.18; p.vy = 0.8 + rnd() * 0.4; p.vz = (rnd() - 0.5) * 0.18;
                    p.s = 0.13; p.r = p.g = p.b = 0.45; p.a = 0.4;
                });
            }
            // 3.11 — Portail : braises aspirées vers l'anneau et fumée lourde au sol
            const pt = this._nearPortal;
            if (pt) {
                emit('pember', 12, A.glow, (p) => {
                    p.kind = 0; p.max = 1.8 + rnd();
                    const a = rnd() * 6.283, r = 1.4 + rnd() * 1.4;
                    p.x = pt.position.x + Math.cos(a) * r; p.z = pt.position.z + Math.sin(a) * r;
                    p.y = pt.position.y - 2.4 + rnd() * 2;
                    p.vx = -Math.cos(a) * 0.7; p.vz = -Math.sin(a) * 0.7; p.vy = 1.1 + rnd() * 0.9;
                    p.s = 0.08; p.r = 1; p.g = 0.5 + rnd() * 0.35; p.b = 0.12; p.a = 1;
                });
                emit('psmoke', 5, A.soft, (p) => {
                    p.kind = 4; p.max = 3.4;
                    p.x = pt.position.x + (rnd() - 0.5) * 3; p.z = pt.position.z + (rnd() - 0.5) * 1.2;
                    p.y = pt.position.y - 3;
                    p.vx = (rnd() - 0.5) * 0.3; p.vy = 0.35 + rnd() * 0.3; p.vz = (rnd() - 0.5) * 0.3;
                    p.s = 0.17; p.r = 0.4; p.g = 0.3; p.b = 0.26; p.a = 0.4;
                });
            }
            const cs = this._campSmoke || [];
            // 3.17 — Atelier du forgeron : une vraie colonne de fumée et quelques braises,
            // visibles dès l'arrivée au camp.
            const forge = LM.npc && LM.npc.anvil;
            if (forge && Math.hypot(P.x - forge.x, P.z - forge.z) < 44) {
                emit('fsmoke', 9, A.soft, (p) => {
                    p.kind = 0; p.max = 3.4 + rnd() * 2.2;
                    p.x = forge.x + (rnd() - 0.5) * 0.7; p.z = forge.z + (rnd() - 0.5) * 0.7; p.y = forge.y + 0.2;
                    p.vx = (rnd() - 0.5) * 0.25; p.vy = 0.75 + rnd() * 0.5; p.vz = (rnd() - 0.5) * 0.25;
                    p.s = 0.2 + rnd() * 0.22; p.r = 0.42; p.g = 0.4; p.b = 0.38; p.a = 0.5;
                });
                emit('fember', 4, A.glow, (p) => {
                    p.kind = 0; p.max = 1.2 + rnd();
                    p.x = forge.x + (rnd() - 0.5) * 0.5; p.z = forge.z + (rnd() - 0.5) * 0.5; p.y = forge.y + 0.1;
                    p.vx = (rnd() - 0.5) * 0.5; p.vy = 0.8 + rnd() * 0.7; p.vz = (rnd() - 0.5) * 0.5;
                    p.s = 0.05 + rnd() * 0.05; p.r = 1; p.g = 0.6; p.b = 0.22; p.a = 0.95;
                });
            }
            // 3.25.2 — Le four du camp fume en permanence et crache des braises quand une
            // fournée cuit. Sans ça le bloc ne se remarque pas, et le joueur ne voit pas non
            // plus que sa fonte tourne.
            const WB = LM.world.base;
            if (WB && Math.hypot(P.x - (WB.x - 2), P.z - (WB.z + 1)) < 40) {
                const fx = WB.x - 2, fz = WB.z + 1, fy = WB.floor + 2;
                const cuit = LM.smelt && LM.game && LM.smelt.busy(LM.game);
                emit('smsmoke', cuit ? 7 : 3, A.soft, (p) => {
                    p.kind = 0; p.max = 2.6 + rnd() * 1.8;
                    p.x = fx + (rnd() - 0.5) * 0.5; p.z = fz + (rnd() - 0.5) * 0.5; p.y = fy + 0.1;
                    p.vx = (rnd() - 0.5) * 0.2; p.vy = 0.6 + rnd() * 0.4; p.vz = (rnd() - 0.5) * 0.2;
                    p.s = 0.16 + rnd() * 0.18; p.r = 0.46; p.g = 0.44; p.b = 0.42; p.a = cuit ? 0.55 : 0.32;
                });
                if (cuit) emit('smember', 3, A.glow, (p) => {
                    p.kind = 0; p.max = 1 + rnd() * 0.8;
                    p.x = fx + (rnd() - 0.5) * 0.4; p.z = fz + (rnd() - 0.5) * 0.4; p.y = fy;
                    p.vx = (rnd() - 0.5) * 0.4; p.vy = 0.7 + rnd() * 0.6; p.vz = (rnd() - 0.5) * 0.4;
                    p.s = 0.05 + rnd() * 0.04; p.r = 1; p.g = 0.58; p.b = 0.2; p.a = 0.95;
                });
            }
            if (cs.length && Math.hypot(P.x, P.z) < 60) emit('csmoke', cs.length, A.soft, (p) => {        // cheminées du camp
                const i = Math.floor(rnd() * (cs.length / 3)) * 3;
                p.kind = 4; p.max = 3.5 + rnd(); p.x = cs[i] + (rnd() - 0.5) * 0.2; p.y = cs[i + 1]; p.z = cs[i + 2] + (rnd() - 0.5) * 0.2;
                p.vx = 0.12; p.vy = 0.8 + rnd() * 0.3; p.vz = (rnd() - 0.5) * 0.1; p.s = 0.16; p.r = p.g = p.b = 0.62; p.a = 0.5;
            });
            const pick = (arr) => { const i = Math.floor(rnd() * (arr.length / 3)) * 3; return [arr[i], arr[i + 1], arr[i + 2]]; };
            const smokeSrc = em.vents.length + em.lava.length;
            if (smokeSrc) emit('vsmoke', Math.min(14, smokeSrc * 0.6), A.soft, (p) => {
                const v = pick(em.vents.length && rnd() < 0.6 ? em.vents : (em.lava.length ? em.lava : em.vents));
                p.kind = 4; p.max = 4 + rnd() * 2; p.x = v[0] + (rnd() - 0.5) * 0.5; p.y = v[1]; p.z = v[2] + (rnd() - 0.5) * 0.5;
                p.vx = 0.15 + (rnd() - 0.5) * 0.2; p.vy = 1 + rnd() * 0.6; p.vz = (rnd() - 0.5) * 0.2; p.s = 0.25; p.r = p.g = p.b = 0.3; p.a = 0.5;
            });
            if (em.lava.length) emit('ember', Math.min(12, em.lava.length * 0.8), A.glow, (p) => {
                const v = pick(em.lava);
                p.kind = 5; p.max = 1.5 + rnd(); p.x = v[0] + (rnd() - 0.5); p.y = v[1]; p.z = v[2] + (rnd() - 0.5);
                p.vx = (rnd() - 0.5) * 0.6; p.vy = 1.5 + rnd() * 1.5; p.vz = (rnd() - 0.5) * 0.6; p.r = 1; p.g = 0.45 + rnd() * 0.3; p.b = 0.1; p.a = 1; p.s = 0.07;
            });
            if (em.crystals.length) emit('spark', Math.min(12, em.crystals.length * 0.7), A.glow, (p) => {
                const v = pick(em.crystals);
                p.kind = 6; p.max = 1.2 + rnd(); p.x = v[0] + (rnd() - 0.5) * 0.8; p.y = v[1] + (rnd() - 0.5) * 0.8; p.z = v[2] + (rnd() - 0.5) * 0.8;
                p.vx = 0; p.vy = 0.15; p.vz = 0; p.r = 0.6; p.g = 0.95; p.b = 1; p.a = 1; p.s = 0.09;
            });
            // Mouvement et envoi au GPU
            const t = uTime.value;
            for (const key in A) {
                const pool = A[key];
                for (let i = 0; i < pool.n; i++) {
                    const p = pool.parts[i], o = i * 3;
                    if (p.life <= 0) { pool.al[i] = 0; pool.pos[o + 1] = -9999; continue; }
                    p.life -= dt;
                    const k = p.life / p.max;           // 1 → 0
                    let a = p.a * Math.min(1, (1 - k) * 4, k * 3), s = p.s;
                    switch (p.kind) {
                        case 1: p.x += Math.sin(t * 2 + p.ph) * 0.8 * dt; break;                                   // feuille qui virevolte
                        case 2: p.y = p.by + Math.sin(t * 3 + p.ph) * 0.35; s = p.s * (0.45 + 0.55 * Math.abs(Math.sin(t * 16 + p.ph)));   // battement d'ailes
                            if (rnd() < dt * 0.6) { const ang = rnd() * 6.28; p.vx = Math.cos(ang) * 0.9; p.vz = Math.sin(ang) * 0.9; } break;
                        case 3: a *= 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.2 + p.ph * 3)); break;               // luciole qui clignote
                        case 4: s = p.s * (1 + (1 - k) * 4); p.vx *= 0.99; break;                                  // fumée qui grossit
                        case 5: p.vy -= 1.6 * dt; break;                                                             // braise qui retombe
                        case 6: a *= 0.5 + 0.5 * Math.sin(t * 14 + p.ph); break;                                     // étincelle
                    }
                    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
                    pool.pos[o] = p.x; pool.pos[o + 1] = p.y; pool.pos[o + 2] = p.z;
                    pool.col[o] = p.r; pool.col[o + 1] = p.g; pool.col[o + 2] = p.b;
                    pool.al[i] = a; pool.sz[i] = s;
                }
                const at = pool.g.attributes;
                at.position.needsUpdate = at.color.needsUpdate = at.alpha.needsUpdate = at.size.needsUpdate = true;
            }
        },

        // Nuage de poussière (construction d'un bâtiment du camp)
        puff(x, y, z, n) {
            if (!this._amb) return;
            for (let i = 0; i < n; i++) this._spawn(this._amb.soft, (p) => {
                const a = Math.random() * 6.283, r = 0.5 + Math.random() * 1.5;
                p.kind = 4; p.max = 1.2 + Math.random() * 0.8;
                p.x = x + Math.cos(a) * r; p.y = y + Math.random() * 0.6; p.z = z + Math.sin(a) * r;
                p.vx = Math.cos(a) * 1.4; p.vy = 0.6 + Math.random() * 0.8; p.vz = Math.sin(a) * 1.4;
                p.s = 0.22; p.r = 0.72; p.g = 0.62; p.b = 0.48; p.a = 0.7;
            });
        },

        // ---------------- Boucle ----------------
        update(dt, P, ctx) {
            if (!this._ready) return;
            uTime.value += dt;
            this._rebuildT -= dt;
            const moved = !this._last || Math.abs(this._last[0] - P.x) > 5 || Math.abs(this._last[1] - P.z) > 5;
            if ((this._dirty || moved) && this._rebuildT <= 0) {
                this._rebuildT = 0.3;
                this._dirty = false;
                this._last = [P.x, P.z];
                this._rebuild(P.x, P.z);
            }
            this._updateLandmarks(P.x, P.z, ctx.fog, ctx.night);
            if (this._uSky && ctx.sky) this._uSky.value.copy(ctx.sky);   // l'eau reflète le ciel du moment
            if (!ctx.paused) {
                this._updateDust(dt, P, ctx.night);
                this._updateCampfire(dt, P); this._updatePortalFx(dt, P); this._updateCampLife(dt, P); this._updateGiant(dt, P);
                this._updateHorizon(P, ctx.fog);
            }
            const h = window.innerHeight || 720;
            this._amb.soft.mat.uniforms.uScale.value = this._amb.glow.mat.uniforms.uScale.value = h * 0.6;
            if (!ctx.paused) this._updateAmbient(dt, P, ctx);
        },

        // Remise à zéro (changement de mode / nouvelle partie)
        reset() {
            for (const m of this._portals.values()) this.scene.remove(m);
            this._portals.clear();
            for (const L of this._landmarks) this.scene.remove(L.g);
            this._landmarks = [];
            this._poiProps = null;
            if (this._dust) { this.scene.remove(this._dust); this._dust.geometry.dispose(); this._dust.material.dispose(); this._dust = null; }
            if (this._fire) { this.scene.remove(this._fire.g); }
            if (this._camp) { this.scene.remove(this._camp.g); this._camp = undefined; }
            this._fire = undefined;
            if (this._ready) this._initLandmarks();
            this._dirty = true;
        },
    };
})();
