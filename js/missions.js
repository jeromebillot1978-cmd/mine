// =============================================================
// LorenMine 2.8 — Missions par monde et objets cachés
//
//  7 mondes (biome où se trouve le joueur, ou les profondeurs sous Y 0), 3 missions chacun, à faire dans l'ordre :
//  construction (poser des blocs dans ce monde), minage, combat, exploration.
//  4 missions finales sont des CHASSES AU TRÉSOR : un objet caché est enfoui sous un cairn de pierres
//  moussues (avec une torche) ; une zone de recherche apparaît sur la mini-carte.
//    - Amulette de chance (forêt)    : +10 % de minerais rares en double
//    - Sac du géant (désert)          : +480 places dans le sac
//    - Cœur de golem (montagnes)      : +10 PV max
//    - Pioche céleste (volcan)        : la meilleure pioche du jeu (vitesse 10, casse tout)
//  Chaque mission terminée donne une carte de récompense (Réclamer ou pub récompensée ×2).
//
// Sauvegarde (Survival) : stats.missions = { monde: { i, p } }, stats.relics = [ 'amulet', … ]
// Les caches sont placées par la génération du monde (même graine = mêmes endroits),
// jamais dans une zone déjà modifiée par une ancienne sauvegarde.
// =============================================================
window.LM = window.LM || {};

LM.RELIC_PICK = { key: 'celestial_pickaxe', tier: 6, speed: 10, color: '#b07cff' };

LM.WORLDS = {
    plains: {
        icon: 'grass', missions: [
            { id: 'pl1', type: 'place', keys: ['planks'], n: 20, coins: 60 },
            { id: 'pl2', type: 'kill', keys: ['wolf'], n: 3, coins: 80 },
            { id: 'pl3', type: 'place', keys: ['torch'], n: 10, coins: 100, chest: 2 },
        ]
    },
    forest: {
        icon: 'oak_wood', missions: [
            { id: 'fo1', type: 'mine', keys: ['oak_wood'], n: 15, coins: 60 },
            { id: 'fo2', type: 'place', keys: ['oak_wood', 'planks'], n: 30, coins: 90 },
            { id: 'fo3', type: 'relic', relic: 'amulet', coins: 120 },
        ]
    },
    desert: {
        icon: 'sand', missions: [
            { id: 'de1', type: 'place', keys: ['sand'], n: 40, coins: 90 },
            { id: 'de2', type: 'kill', keys: ['scorpion'], n: 5, coins: 120 },
            { id: 'de3', type: 'relic', relic: 'giant_bag', coins: 150 },
        ]
    },
    mountains: {
        icon: 'stone', missions: [
            { id: 'mo1', type: 'place', keys: ['bricks', 'rock', 'stone', 'mossy_bricks'], n: 30, coins: 100 },
            { id: 'mo2', type: 'mine', keys: ['iron_ore', 'gold_ore'], n: 10, coins: 150 },
            { id: 'mo3', type: 'relic', relic: 'golem_heart', coins: 180 },
        ]
    },
    deep: {
        icon: 'torch', missions: [
            { id: 'dp1', type: 'place', keys: ['torch'], n: 10, coins: 100 },
            { id: 'dp2', type: 'mine', keys: ['ruby_ore'], n: 8, coins: 200 },
            { id: 'dp3', type: 'kill', keys: ['crawler', 'spider_giant', 'golem_corrupt'], n: 5, coins: 250, chest: 3 },
        ]
    },
    volcano: {
        icon: 'basalt', missions: [
            { id: 'vo1', type: 'visit', n: 1, coins: 100 },
            { id: 'vo2', type: 'place', keys: ['obsidian', 'stone', 'rock', 'bricks', 'basalt'], n: 30, coins: 200 },
            { id: 'vo3', type: 'relic', relic: 'celestial', coins: 300 },
        ]
    },
    crystal: {
        icon: 'crystal_block', missions: [
            { id: 'cr1', type: 'visit', n: 1, coins: 100 },
            { id: 'cr2', type: 'mine', keys: ['crystal_block'], n: 15, coins: 250 },
            { id: 'cr3', type: 'place', keys: ['glass'], n: 20, coins: 300, chest: 4 },
        ]
    },
};
LM.WORLD_KEYS = Object.keys(LM.WORLDS);
// Objets cachés : monde où ils sont enfouis et icône
LM.RELICS = {
    amulet:      { world: 'forest',    biome: 'forest',  icon: 'crystal' },
    giant_bag:   { world: 'desert',    biome: 'desert',  icon: 'backpack' },
    golem_heart: { world: 'mountains', biome: 'mountains', icon: 'heart' },
    celestial:   { world: 'volcano',   zone: 'volcano',  icon: 'celestial_pickaxe' },
};

LM.missions = {
    // ---------------- État ----------------
    st() {
        const s = LM.game.stats;
        if (!s.missions || typeof s.missions !== 'object') s.missions = {};
        for (const w of LM.WORLD_KEYS) {
            const m = s.missions[w];
            if (!m || typeof m.i !== 'number') s.missions[w] = { i: 0, p: 0 };
        }
        if (!Array.isArray(s.relics)) s.relics = [];
        return s.missions;
    },
    has(relic) { const g = LM.game; return g.mode === 'survival' && Array.isArray(g.stats.relics) && g.stats.relics.includes(relic); },
    current(w) { const m = this.st()[w]; return LM.WORLDS[w].missions[m.i] || null; },
    doneCount() { const s = this.st(); return LM.WORLD_KEYS.reduce((a, w) => a + Math.min(s[w].i, 3), 0); },

    // Monde où se trouve un point : profondeurs, zone lointaine, puis biome
    worldAt(x, y, z) {
        const W = LM.world, bx = Math.floor(x), bz = Math.floor(z);
        if (y < 0 && y < W.surfaceHeight(bx, bz) - 6) return 'deep';
        const zone = W.getZone(bx, bz);
        if (zone) return zone;
        const b = W.getBiome(bx, bz);
        return b === 'hills' ? 'mountains' : b;
    },

    // ---------------- Effets des objets cachés ----------------
    pick(base) { return this.has('celestial') ? LM.RELIC_PICK : base; },
    bagBonus() { return this.has('giant_bag') ? 480 : 0; },
    healthBonus() { return this.has('golem_heart') ? 10 : 0; },
    luck() { return this.has('amulet') ? 0.10 : 0; },

    // ---------------- Événements ----------------
    // type : mine | place | kill | craft… ; le monde est celui où se trouve le joueur
    onEvent(type, key, amount) {
        const g = LM.game;
        if (g.mode !== 'survival') return;
        if (type === 'mine' && key === 'relic') return this._foundRelic();
        const P = LM.player.pos, w = this.worldAt(P.x, P.y, P.z);
        const m = this.current(w);
        if (!m || m.type !== type || !(m.keys || []).includes(key)) return;
        this._progress(w, m, amount || 1);
    },
    _progress(w, m, n) {
        const s = this.st()[w];
        s.p = Math.min(m.n, s.p + n);
        if (s.p >= m.n) this._complete(w, m);
        else {
            this._ping = this._ping || {};
            const step = Math.max(1, Math.round(m.n / 4));
            if (s.p % step === 0 && this._ping[m.id] !== s.p) { this._ping[m.id] = s.p; LM.ui.toast(LM.t('mis.progress', { m: this.label(m), p: s.p, n: m.n }), ''); }
            LM.game._saveSoon();
        }
    },
    _complete(w, m) {
        const g = LM.game, s = this.st()[w];
        s.i++; s.p = 0; s.t = 0; s.help = 0;
        const loot = m.chest ? g.rollChestLoot(m.chest) : { coins: 0, items: {} };
        LM.rewards.offer({ kind: 'mission', title: LM.t('mis.done', { w: LM.t('world.' + w) }), coins: m.coins + loot.coins, items: loot.items, placement: 'quest_reward' });
        LM.audio.play('quest');
        LM.platform.track('mission_done', { id: m.id, world: w, total: this.doneCount() });
        LM.telemetry.complete('mission', m.id, this.st()[w].i, { world: w });
        const next = this.current(w);
        this._pendingWin = { kind: 'done', w, m, coins: m.coins + loot.coins };   // fenêtre « mission accomplie » dès que l'écran est libre
        g.saveGame();
        if (LM.ui.isOpen('panel-camp')) LM.ui.renderCamp();
    },
    label(m) {
        if (m.type === 'relic') return LM.t('mis.relic', { r: LM.t('relic.' + m.relic) });
        return LM.t('mis.' + m.id, { n: m.n });
    },

    // Visites et changement de monde (toutes les secondes)
    update(dt) {
        const g = LM.game;
        if (g.mode !== 'survival' || g.dead) return;
        this._t = (this._t || 0) - dt;
        if (this._t > 0) return;
        this._t = 1;
        const P = LM.player.pos, w = this.worldAt(P.x, P.y, P.z);
        const m = this.current(w);
        if (m && m.type === 'visit') this._progress(w, m, 1);
        this._beams(P);
        this._guide(w);
        if (w !== this._world) {
            const first = this._world === undefined;
            this._world = w;
            if (!first) {
                const cur = this.current(w);
                const s = this.st()[w];
                LM.ui.toast(LM.t('mis.enter', { w: LM.t('world.' + w) }) + (cur ? ' · ' + this.label(cur) + (cur.n > 1 ? ' (' + s.p + '/' + cur.n + ')' : '') : ''), 'gold');
            }
        }
    },


    // ---------------- Tutoriel des missions et aide par pub ----------------
    // Toutes les secondes : compte le temps passé sur la mission du monde où l'on est,
    // puis ouvre au bon moment (écran libre depuis quelques secondes) :
    //   1. la présentation des missions (une seule fois, après le tutoriel de départ) ;
    //   2. « Mission accomplie » + explication de la mission suivante ;
    //   3. une aide avec pub si le joueur bloque (objet introuvable, construction pas finie).
    HELP_AFTER: { relic: 150, place: 240, mine: 240, kill: 240 },
    _guide(w) {
        const g = LM.game, ui = LM.ui;
        const calm = !ui.openPanel && !LM.rewards.current && !(LM.tutorial && LM.tutorial.active());
        this._quiet = calm ? (this._quiet || 0) + 1 : 0;
        const s = this.st()[w], m = this.current(w);
        if (calm && m) s.t = (s.t || 0) + 1;
        if (this._quiet < 4) return;
        if (!g.stats.misTuto && (g._sessionPlay || 0) >= 25 && this._quiet >= 8) return this.showIntro();
        if (this._pendingWin) { const pw = this._pendingWin; this._pendingWin = null; return this._showDone(pw); }
        if (m && !s.help && this.HELP_AFTER[m.type] && s.t >= this.HELP_AFTER[m.type] && this.adHelpOk(w, m)) {
            s.help = 1; g._saveSoon();
            this._showHelp(w, m);
        }
    },
    // Une aide par pub est possible : pub disponible, mission pas finie, indice pas déjà donné
    adHelpOk(w, m) {
        if (!LM.platform.rewardedSupported || !m) return false;
        if (m.type === 'relic') return !this.has(m.relic) && !this.hinted(m.relic);
        return m.type === 'place' || m.type === 'mine' || m.type === 'kill';
    },
    hinted(r) { return !!(LM.game.stats.relicHint && LM.game.stats.relicHint[r]); },
    async adHelp(w) {
        const m = this.current(w);
        if (!m || this._adBusy) return;
        if (!LM.platform.active) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); return; }
        this._adBusy = true;
        const ok = await LM.platform.rewarded(m.type === 'relic' ? 'relic_hint' : 'mission_finish');
        this._adBusy = false;
        if (!ok) { LM.ui.toast(LM.t('msg.adUnavailable'), 'warn'); return; }
        if (LM.ui.isOpen('panel-tuto')) LM.tutorial.closeWindow();
        if (m.type === 'relic') {
            const g = LM.game; g.stats.relicHint = g.stats.relicHint || {}; g.stats.relicHint[m.relic] = true;
            LM.platform.track('relic_hint', { relic: m.relic });
            this.sayWhere(m.relic);
            g._saveSoon();
        } else {
            LM.platform.track('mission_finish_ad', { id: m.id });
            this.st()[w].p = m.n;
            this._complete(w, m);
        }
        if (LM.ui.isOpen('panel-camp')) LM.ui.renderCamp();
    },
    // Direction et distance de l'objet (le haut de la mini-carte est le nord)
    sayWhere(r) {
        const p = this.relicPos(r), P = LM.player.pos;
        if (!p) return;
        const dx = p.x + 0.5 - P.x, dz = p.z + 0.5 - P.z, d = Math.round(Math.hypot(dx, dz));
        const dirs = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];
        const dir = dirs[(Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) + 8) % 8];
        LM.ui.toast(LM.t('relic.hintWhere', { r: LM.t('relic.' + r), d, dir: LM.t('dir.' + dir) }), 'gold');
    },

    // Fenêtre néon (même cadre que le tutoriel de départ)
    _win(html, cont, ad) {
        const el = document.getElementById('panel-tuto');
        if (!el) return;
        el.querySelector('.tt-steps').innerHTML = '';
        const box = el.querySelector('.tt-body');
        box.innerHTML = html;
        if (ad) {
            const b = document.createElement('button');
            b.className = 'tt-ad'; b.textContent = ad.label;
            b.addEventListener('click', () => this.adHelp(ad.w));
            box.appendChild(b);
        }
        el.querySelector('.tt-continue').textContent = cont;
        box.classList.remove('tt-in'); void box.offsetWidth; box.classList.add('tt-in');
        LM.tutorial._winWhat = 'mission';
        LM.ui.open('panel-tuto');
    },
    _missionBlock(w, m) {
        const s = this.st()[w];
        return `<div class="tt-kicker">${LM.t('world.' + w)} · ${LM.t('mis.step', { n: s.i + 1 })} · ${LM.t('mis.type.' + m.type)}</div>`
            + `<ul class="tt-goals"><li><span class="tt-box"></span>${this.label(m)}${m.n > 1 ? ` <b>&nbsp;${s.p} / ${m.n}</b>` : ''}</li></ul>`
            + `<p class="tt-tip">${LM.t('mis.hint.' + m.type)}</p>`
            + `<div class="tt-reward">${LM.t('tuto.rewardLabel')} <b>+${m.coins} ${LM.t('ui.coins')}</b>${m.chest ? ' · ' + LM.t('tuto.rChest') : ''}${m.type === 'relic' ? ' · ' + LM.t('relic.' + m.relic) : ''}</div>`;
    },
    showIntro() {
        const g = LM.game; g.stats.misTuto = 1; g._saveSoon();
        const P = LM.player.pos, w = this.worldAt(P.x, P.y, P.z), m = this.current(w);
        let html = `<div class="tt-kicker">${LM.t('mis.introKicker')}</div><h2>${LM.t('mis.introTitle')}</h2><p>${LM.t('mis.introText')}</p>`
            + `<ul class="tt-goals mis-types"><li>🔨 ${LM.t('mis.type.place')}</li><li>⚔️ ${LM.t('mis.type.kill')}</li><li>⛏️ ${LM.t('mis.type.mine')}</li><li>🗺️ ${LM.t('mis.type.visit')}</li><li>💎 ${LM.t('mis.type.relic')}</li></ul>`
            + `<p>${LM.t('mis.introRelics')}</p>`;
        if (m) html += `<h3 class="tt-sub">${LM.t('mis.firstHere', { w: LM.t('world.' + w) })}</h3>` + this._missionBlock(w, m);
        html += `<p class="tt-hint">${LM.t('mis.introTab')}</p>`;
        this._win(html, LM.t('mis.go'));
        LM.platform.track('mission_intro', {});
    },
    _showDone(pw) {
        const next = this.current(pw.w);
        this._adAfterWin = true;      // 3.2 : pub plein écran possible à la fermeture (pause naturelle)
        LM.tutorial._celebrate();
        let html = `<div class="tt-win"><div class="tt-check"></div><div><b>${LM.t('mis.doneTitle')}</b><span>${this.label(pw.m)}</span></div></div>`;
        if (next) {
            html += `<h2>${LM.t('mis.nextTitle')}</h2>` + this._missionBlock(pw.w, next);
        } else {
            const left = LM.WORLD_KEYS.filter(k => this.current(k)).map(k => LM.t('world.' + k));
            html += `<h2>${LM.t('mis.worldDone', { w: LM.t('world.' + pw.w) })}</h2><p>${left.length ? LM.t('mis.goElsewhere', { l: left.join(', ') }) : LM.t('mis.everything')}</p>`;
        }
        this._win(html, LM.t('mis.go'));
    },
    _showHelp(w, m) {
        const s = this.st()[w], relic = m.type === 'relic';
        let html = `<div class="tt-kicker">${LM.t('mis.helpKicker')}</div><h2>${LM.t(relic ? 'mis.helpRelicTitle' : 'mis.helpBuildTitle')}</h2>`
            + `<p>${relic ? LM.t('mis.helpRelicText', { r: LM.t('relic.' + m.relic) }) : LM.t('mis.helpBuildText', { p: s.p, n: m.n })}</p>`
            + this._missionBlock(w, m);
        this._win(html, LM.t('mis.keepTrying'), { w, label: LM.t(relic ? 'mis.adHint' : 'mis.adFinish') });
        LM.platform.track('mission_help_offer', { id: m.id });
    },

    // ---------------- Objets cachés ----------------
    // Emplacement d'une cache : premier point du bon monde en spirale à partir de 45 blocs du camp
    relicPos(r) {
        this._rpos = this._rpos || {};
        const ck = r + '@' + LM.world.heightOffset;          // le relief dépend du mode : une position par mode
        if (this._rpos[ck] !== undefined) return this._rpos[ck];
        const R = LM.RELICS[r], W = LM.world, lim = LM.CFG.WORLD_RADIUS - 16;
        let found = null;
        const start = R.zone ? 140 : 45;
        for (let d = start; d < lim && !found; d += 6) {
            const steps = Math.max(8, Math.floor(d / 3));
            const a0 = W.hash2(d, r.length, 9900) * Math.PI * 2;
            for (let k = 0; k < steps; k++) {
                const a = a0 + k / steps * Math.PI * 2;
                const x = Math.floor(Math.cos(a) * d), z = Math.floor(Math.sin(a) * d);
                if (Math.abs(x) > lim || Math.abs(z) > lim) continue;
                const biome = W.getBiome(x, z), zone = W.getZone(x, z);
                const ok = R.zone ? zone === R.zone : !zone && (biome === R.biome || (R.biome === 'mountains' && biome === 'hills'));
                if (!ok) continue;
                const h = W.surfaceHeight(x, z);
                if (W.isWater(x, z, h - W.heightOffset)) continue;
                found = { x, z, y: h - 2 };
                break;
            }
        }
        this._rpos[ck] = found;
        return found;
    },
    // Appelé par la génération du monde : cairn de pierres moussues + torche, objet enfoui 3 blocs dessous
    buildRelics(bx, bz, set, skip) {
        const W = LM.world, CS = LM.CFG.CHUNK, ID = LM.BLOCK_ID;
        if (W.mode !== 'survival') return;
        for (const r of Object.keys(LM.RELICS)) {
            const p = this.relicPos(r);
            if (!p || p.x < bx || p.x >= bx + CS || p.z < bz || p.z >= bz + CS) continue;
            if (skip) continue;
            const lx = p.x - bx, lz = p.z - bz, h = p.y + 2;
            set(lx, p.y, lz, ID.relic);
            set(lx, h + 1, lz, ID.mossy_bricks);
            set(lx, h + 2, lz, ID.mossy_bricks);
            set(lx, h + 3, lz, ID.torch);
        }
    },
    // Zone de recherche (mini-carte) : centre décalé de la cache, rayon 9
    searchArea(r) {
        const p = this.relicPos(r);
        if (!p) return null;
        const W = LM.world;
        if (this.hinted(r)) return { x: p.x + 0.5, z: p.z + 0.5, r: 1.5, exact: true };   // indice (pub) : point exact
        return { x: p.x + (W.hash2(p.x, p.z, 9910) - 0.5) * 10, z: p.z + (W.hash2(p.z, p.x, 9911) - 0.5) * 10, r: 9 };
    },
    activeHunts() {
        if (LM.game.mode !== 'survival') return [];
        const out = [];
        for (const w of LM.WORLD_KEYS) { const m = this.current(w); if (m && m.type === 'relic' && !this.has(m.relic)) { const a = this.searchArea(m.relic); if (a) out.push(a); } }
        return out;
    },
    // Faisceau violet au-dessus du cairn quand on chasse cet objet et qu'on est à moins de 24 blocs
    // (les cairns de forêt sont souvent cachés sous les arbres)
    _beams(P) {
        this._beamMesh = this._beamMesh || {};
        for (const r of Object.keys(LM.RELICS)) {
            const m = this.current(LM.RELICS[r].world), p = this.relicPos(r);
            const want = !!(p && m && m.type === 'relic' && m.relic === r && !this.has(r) && (this.hinted(r) || Math.hypot(p.x - P.x, p.z - P.z) < 24));
            let b = this._beamMesh[r];
            if (want && !b) {
                b = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.3, 26, 6, 1, true),
                    new THREE.MeshBasicMaterial({ color: 0xc77dff, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
                b.position.set(p.x + 0.5, p.y + 2 + 13, p.z + 0.5);
                LM.game.scene.add(b);
                this._beamMesh[r] = b;
                if (Math.hypot(p.x - P.x, p.z - P.z) < 24) LM.ui.toast(LM.t('relic.near', { r: LM.t('relic.' + r) }), 'gold');
            } else if (!want && b) { LM.game.scene.remove(b); delete this._beamMesh[r]; }
        }
    },
    _foundRelic() {
        const g = LM.game, P = LM.player.pos;
        delete g.inv.relic;                      // le bloc ne va pas dans le sac
        let best = null, bd = 1e9;
        for (const r of Object.keys(LM.RELICS)) {
            const p = this.relicPos(r);
            if (!p) continue;
            const d = Math.hypot(p.x - P.x, p.z - P.z);
            if (d < bd) { bd = d; best = r; }
        }
        if (!best || this.has(best)) return;
        g.stats.relics.push(best);
        const R = LM.RELICS[best];
        LM.audio.play('quest');
        if (LM.onboard) LM.onboard._title(LM.t('relic.found', { r: LM.t('relic.' + best) }), LM.t('relic.' + best + '.fx'), 'stars');
        if (LM.tutorial && LM.tutorial._celebrate) LM.tutorial._celebrate();
        LM.platform.track('relic_found', { relic: best });
        // La mission de chasse de ce monde (si c'est la mission en cours) est validée
        const m = this.current(R.world);
        if (m && m.type === 'relic' && m.relic === best) this._complete(R.world, m);
        g._refreshHud(); LM.ui.renderHotbar();
        g.saveGame();
    },
};
