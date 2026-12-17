// ============================================================
// LorenMine — interface : HUD, barre d'objets, panneaux, boutique, quêtes, mini-carte
// Aucun texte en dur : tout passe par LM.t().
// ============================================================
'use strict';

LM.ui = {
    // Icônes SVG (Playgama : pas d'emoji comme icône) ; l'icône vidéo signale une pub récompensée
    ICON_VIDEO: '<svg class="svg-ico btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/></svg>',
    ICON_SUN: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/></svg>',
    ICON_MOON: '<svg class="svg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/></svg>',

    $: (id) => document.getElementById(id),
    openPanel: null,
    _layoutMap: null,
    _toastTimers: [],
    _minimapColors: new Map(),
    _shopTab: 'sell',

    init() {
        // Icônes pixel dans tout le HTML
        document.querySelectorAll('img[data-icon]').forEach(img => { img.src = LM.tex.icon(img.dataset.icon); });
        this.$('version').textContent = LM.VERSION;
        // Disposition du clavier (pour afficher ZQSD ou WASD)
        if (navigator.keyboard && navigator.keyboard.getLayoutMap) {
            navigator.keyboard.getLayoutMap().then(m => { this._layoutMap = m; this.renderHints(); }).catch(() => {});
        }
        // Fermeture des panneaux
        document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => this.close()));
        this.$('modal-backdrop').addEventListener('click', () => { if (this.openPanel && this.openPanel !== 'panel-pause' && this.openPanel !== 'screen-death') this.close(); });
        // Onglets de la boutique
        document.querySelectorAll('#panel-shop .tab').forEach(tab => tab.addEventListener('click', () => {
            this._shopTab = tab.dataset.tab;
            document.querySelectorAll('#panel-shop .tab').forEach(t => t.classList.toggle('active', t === tab));
            this.renderShop();
            LM.audio.play('click');
        }));
        // Onglets du camp (Camp / Mineraidex)
        document.querySelectorAll('#panel-camp .tab').forEach(tab => tab.addEventListener('click', () => {
            this._campTab = tab.dataset.ctab;
            this.renderCamp();
            LM.audio.play('click');
        }));
        // 2.3 : la carte de récompense passe au-dessus du HUD, des commandes tactiles et de l'écran « Clique pour jouer »
        document.body.appendChild(this.$('reward-card'));
        this.$('hint-close').addEventListener('click', () => this.hideHint());
        this.$('btn-eat').addEventListener('click', () => LM.game.eat());
    },

    // ---------------- Panneaux ----------------
    open(id) {
        if (this.openPanel) this.$(this.openPanel).classList.remove('open');
        this.openPanel = id;
        this.$(id).classList.add('open');
        this.$('modal-backdrop').classList.add('open');
        LM.input.releaseAll();
        LM.input.exitLock();
        LM.game.onPanelChange();
    },
    close() {
        if (!this.openPanel) return;
        const was = this.openPanel;
        LM.platform.hideBanner();
        this.$(was).classList.remove('open');
        if (was === 'panel-shop' || was === 'panel-camp') setTimeout(() => LM.game.naturalBreakAd(was === 'panel-shop' ? 'shop' : 'camp'), 300);
        this.openPanel = null;
        this.$('modal-backdrop').classList.remove('open');
        // Les sous-panneaux du menu pause reviennent au menu pause
        if (['panel-settings', 'panel-controls', 'panel-stats', 'panel-goals'].includes(was) && LM.game.pauseRequested) { this.open('panel-pause'); return; }
        LM.game.onPanelChange();
    },
    isOpen(id) { return this.openPanel === id; },

    confirm(text, onOk) {
        const prev = this.openPanel;
        this.$('confirm-text').textContent = text;
        this.open('dialog-confirm');
        const ok = this.$('confirm-ok'), cancel = this.$('confirm-cancel');
        const done = (yes) => {
            ok.onclick = null; cancel.onclick = null;
            this.close();
            if (prev) this.open(prev);
            if (yes) onOk();
        };
        ok.onclick = () => done(true);
        cancel.onclick = () => done(false);
    },

    // ---------------- Messages ----------------
    toast(text, kind) {
        const box = this.$('toasts');
        const el = document.createElement('div');
        el.className = 'toast ' + (kind || '');
        el.textContent = text;
        box.appendChild(el);
        while (box.children.length > 3) box.removeChild(box.firstChild);
        setTimeout(() => el.classList.add('out'), 2200);
        setTimeout(() => el.remove(), 2700);
    },
    prompt(text) {
        const el = this.$('prompt');
        if (text) { el.textContent = text; el.classList.add('show'); } else el.classList.remove('show');
    },
    flashDamage() {
        const el = this.$('damage-flash');
        el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    },
    showItemName(text) {
        const el = this.$('item-name');
        el.textContent = text;
        el.classList.add('show');
        clearTimeout(this._itemTimer);
        this._itemTimer = setTimeout(() => el.classList.remove('show'), 1400);
    },

    // ---------------- Touches selon le clavier ----------------
    keyLabel(code) {
        if (this._layoutMap && this._layoutMap.get(code)) return this._layoutMap.get(code).toUpperCase();
        const special = { Space: LM.t('key.space'), ShiftLeft: 'Shift', Escape: 'Esc', Tab: 'Tab' };
        if (special[code]) return special[code];
        if (code.startsWith('Key')) {
            // Repli : disposition AZERTY supposée pour le français
            if (LM.i18n.lang === 'fr') { const az = { KeyW: 'Z', KeyA: 'Q', KeyQ: 'A', KeyZ: 'W' }; if (az[code]) return az[code]; }
            return code.slice(3);
        }
        if (code.startsWith('Digit')) return code.slice(5);
        return code;
    },
    moveKeys() { return ['KeyW', 'KeyA', 'KeyS', 'KeyD'].map(c => this.keyLabel(c)).join(''); },

    // ---------------- Aide de démarrage ----------------
    renderHints() {
        const list = this.$('hint-list');
        list.innerHTML = '';
        const items = LM.game.touchMode
            ? [['touch.stick', 'hint.move'], ['touch.drag', 'hint.look'], ['touch.holdMine', 'hint.mine'], ['touch.tapPlace', 'hint.place'], ['touch.jumpBtn', 'hint.jump']]
            : [[this.moveKeys(), 'hint.move'], ['hint.mouse', 'hint.look'], ['hint.holdLeft', 'hint.mine'], ['hint.right', 'hint.place'], [this.keyLabel('Space'), 'hint.jump'], [this.keyLabel('KeyE'), 'hint.bag']];
        for (const [k, v] of items) {
            const li = document.createElement('li');
            const kb = document.createElement('kbd');
            kb.textContent = k.includes('.') ? LM.t(k) : k;
            const sp = document.createElement('span');
            sp.textContent = LM.t(v);
            li.append(kb, sp);
            list.appendChild(li);
        }
        this.renderControls();
    },
    showHint() { this.renderHints(); this.$('hint-overlay').classList.add('show'); clearTimeout(this._hintTimer); this._hintTimer = setTimeout(() => this.hideHint(), 7000); },
    hideHint() {
        if (!this.$('hint-overlay').classList.contains('show')) return;
        this.$('hint-overlay').classList.remove('show');
        LM.game.settings.hintSeen = true;
        LM.save.saveSettings(LM.game.settings);
    },

    renderControls() {
        const list = this.$('controls-list');
        list.innerHTML = '';
        const rows = [
            [this.moveKeys(), 'hint.move'], ['hint.mouse', 'hint.look'], ['hint.holdLeft', 'hint.mine'], ['hint.right', 'hint.place'],
            [this.keyLabel('Space'), 'hint.jump'], ['1–9 / ' + LM.t('hint.wheel'), 'ctl.select'], [this.keyLabel('KeyE'), 'hint.bag'],
            [this.keyLabel('KeyR'), 'ctl.weapon'], [this.keyLabel('KeyB'), 'ctl.shop'], [this.keyLabel('KeyC'), 'ctl.camp'], [this.keyLabel('KeyH'), 'ctl.home'],
            [this.keyLabel('KeyT'), 'ctl.torch'], [this.keyLabel('KeyF'), 'ctl.fly'], [this.keyLabel('KeyG'), 'ctl.eat'], ['Shift', 'ctl.down'], [this.keyLabel('KeyP'), 'ctl.pause'],
        ];
        for (const [k, v] of rows) {
            const li = document.createElement('li');
            const kb = document.createElement('kbd');
            kb.textContent = k.includes('.') ? LM.t(k) : k;
            const sp = document.createElement('span');
            sp.textContent = LM.t(v);
            li.append(kb, sp);
            list.appendChild(li);
        }
    },

    // ---------------- HUD ----------------
    updateCoins(n) { this.$('coins-value').textContent = n; },
    updateHealth(h, max) {
        const pct = Math.max(0, h / max) * 100;
        const fill = this.$('health-fill');
        fill.style.width = pct + '%';
        fill.classList.toggle('low', pct <= 30);
        this.$('health-text').textContent = Math.ceil(h);
    },
    // 3.3 : barre de faim (cachée hors Survie)
    updateHunger(h) {
        const el = this.$('hunger');
        if (!el) return;
        el.style.display = h === null || h === undefined ? 'none' : '';
        if (h === null || h === undefined) return;
        const pct = Math.max(0, h / LM.CFG.HUNGER_MAX) * 100;
        const fill = this.$('hunger-fill');
        fill.style.width = pct + '%';
        fill.classList.toggle('low', h <= 6);
        this.$('hunger-text').textContent = Math.ceil(h);
    },
    updatePack(used, cap, creative) {
        this.$('pack').style.display = creative ? 'none' : '';
        if (creative) return;
        const pct = Math.min(100, used / cap * 100);
        const fill = this.$('pack-fill');
        fill.style.width = pct + '%';
        fill.classList.toggle('full', used >= cap);
        this.$('pack-text').textContent = used + '/' + cap;
    },
    updateWeapon(key, ammo, creative) {
        const icon = LM.tex.icon(key || 'hand');
        this.$('weapon-icon').src = icon;
        this.$('tb-weapon-icon').src = icon;
        // Munitions : flèches pour l'arc et l'arbalète, nombre de bombes pour les bombes
        const w = key ? LM.WEAPONS[key] : null;
        const stock = w && w.type === 'bomb' ? (LM.game.weapons[key] || 0) : null;
        this.$('ammo-text').textContent = stock !== null ? (creative ? '∞' : String(stock))
            : (w && w.type === 'ranged') ? (creative ? '∞' : String(ammo)) : '';
    },
    updateTime(dayTime, isNight) {
        const totalMin = Math.floor(dayTime * 24 * 60);
        const h = Math.floor(totalMin / 60), m = totalMin % 60;
        this.$('time-value').textContent = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
        if (this._lastNight !== isNight) { this._lastNight = isNight; this.$('time-icon').innerHTML = isNight ? this.ICON_MOON : this.ICON_SUN; }
        this.$('chip-time').classList.toggle('night', isNight);
    },
    setMiningProgress(p) {
        const ring = this.$('mine-ring');
        const len = 2 * Math.PI * 14;
        ring.style.strokeDasharray = len;
        ring.style.strokeDashoffset = len * (1 - Math.max(0, Math.min(1, p)));
        this.$('crosshair').classList.toggle('mining', p > 0);
    },
    setFps(text) { this.$('fps').textContent = text; },

    // Barre d'objets : 9 cases sur PC, 6 en tactile (la dernière ouvre le sac si besoin)
    renderHotbar() {
        const g = LM.game;
        const bar = this.$('hotbar');
        bar.innerHTML = '';
        const items = g.hotbarItems();
        const max = g.touchMode ? 6 : (g.mode === 'creative' ? 12 : 9);
        const shown = items.length > max ? items.slice(0, max - 1) : items;
        shown.forEach((key, i) => {
            const slot = document.createElement('button');
            slot.className = 'slot' + (key === g.selected ? ' active' : '');
            slot.title = LM.t('item.' + key);
            const img = document.createElement('img');
            img.src = LM.tex.icon(key);
            img.alt = '';
            slot.appendChild(img);
            if (!g.touchMode && i < 9) { const n = document.createElement('span'); n.className = 'num'; n.textContent = i + 1; slot.appendChild(n); }
            { const c = document.createElement('span'); c.className = 'count'; c.textContent = g.inv[key] || 0; slot.appendChild(c); }
            const pick = (e) => { e.preventDefault(); e.stopPropagation(); g.selectItem(key); };
            slot.addEventListener('click', pick);
            slot.addEventListener('touchstart', pick, { passive: false });
            bar.appendChild(slot);
        });
        if (items.length > max) {
            const more = document.createElement('button');
            more.className = 'slot more';
            more.textContent = '+' + (items.length - shown.length);
            const openBag = (e) => { e.preventDefault(); e.stopPropagation(); g.toggleBag(); };
            more.addEventListener('click', openBag);
            more.addEventListener('touchstart', openBag, { passive: false });
            bar.appendChild(more);
        }
        if (items.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'hotbar-empty';
            empty.textContent = LM.t('hotbar.empty');
            bar.appendChild(empty);
        }
    },

    // ---------------- Quête ----------------
    renderQuest(q, progress, done) {
        const card = this.$('quest-card');
        if (!q) {
            this.$('quest-icon').src = LM.tex.icon('lorenite_ore');
            this.$('quest-title').textContent = LM.t('quest.allDone');
            this.$('quest-text').textContent = LM.t('quest.allDoneText');
            this.$('quest-fill').style.width = '100%';
            card.classList.add('complete');
            return;
        }
        card.classList.toggle('complete', !!done);
        const iconKey = q.targets ? q.targets[q.targets.length - 1] : q.target || (q.type === 'sell' || q.type === 'earn' ? 'coin' : 'heart');
        this.$('quest-icon').src = LM.tex.icon(q.type === 'survive_night' ? 'heart' : iconKey);
        this.$('quest-title').textContent = LM.t('quest.label') + ' ' + (LM.QUESTS.indexOf(q) + 1) + '/' + LM.QUESTS.length;
        this.$('quest-text').textContent = LM.t('quest.' + q.id, { n: q.count }) + '  ' + Math.min(progress, q.count) + '/' + q.count;
        this.$('quest-fill').style.width = Math.min(100, progress / q.count * 100) + '%';
    },
    renderDaily(c, cur) {
        const card = this.$('quest-card');
        card.classList.remove('complete');
        this.$('quest-icon').src = LM.tex.icon('coin');
        this.$('quest-title').textContent = LM.t('quest.daily');
        this.$('quest-text').textContent = LM.t('chal.' + c.id) + '  ' + Math.min(cur, c.target) + '/' + c.target;
        this.$('quest-fill').style.width = Math.min(100, cur / c.target * 100) + '%';
    },
    pulseQuest() { const c = this.$('quest-card'); c.classList.remove('pulse'); void c.offsetWidth; c.classList.add('pulse'); },

    // ---------------- Sac ----------------
    renderBag() {
        const g = LM.game;
        const creative = g.mode === 'creative';
        this.$('bag-capacity').textContent = creative ? LM.t('bag.creative') : LM.t('bag.capacity', { used: g.packUsed(), cap: g.packCapacity() });
        const eq = this.$('bag-equipment');
        eq.innerHTML = '';
        const pick = g.currentPickaxe();
        eq.appendChild(this._card(pick.key, LM.t('item.' + pick.key), LM.t('bag.tier', { n: pick.tier }), false));
        const weapons = creative ? LM.WEAPON_KEYS : Object.keys(g.weapons);
        weapons.forEach(k => {
            const w = LM.WEAPONS[k];
            const sub = creative ? '' : LM.t('bag.durability', { n: Math.ceil(g.weapons[k] / w.durability * 100) });
            const card = this._card(k, LM.t('item.' + k), sub, g.weapon === k);
            card.addEventListener('click', () => { g.equipWeapon(k); this.renderBag(); });
            eq.appendChild(card);
        });
        const list = this.$('bag-items');
        list.innerHTML = '';
        const keys = creative ? g.flatBlocks() : Object.keys(g.inv).filter(k => g.inv[k] > 0);
        // 3.0 — Monde plat : bouton pub « kit complet » en haut de la liste
        const adOk = creative && LM.platform.rewardedSupported;
        if (adOk) {
            const kit = document.createElement('button');
            kit.className = 'btn ad flat-kit';
            kit.textContent = LM.t('flat.kitBtn', { n: LM.FLAT_KIT_AD });
            kit.addEventListener('click', () => g.flatAd(null));
            list.appendChild(kit);
        }
        if (!keys.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = LM.t('bag.empty'); list.appendChild(p); }
        keys.forEach(k => {
            const placeable = !!LM.BLOCK_ID[k];
            const sub = creative ? '×' + (g.inv[k] || 0) : '×' + g.inv[k] + (LM.ORES[k] ? ' · ' + LM.t('shop.each', { n: LM.ORES[k].price }) : '');
            const card = this._card(k, LM.t('item.' + k), sub, g.selected === k);
            if (placeable) card.addEventListener('click', () => { g.selectItem(k); this.renderBag(); });
            else card.classList.add('static');
            if (creative && !(g.inv[k] > 0)) card.classList.add('empty');
            if (adOk) {     // pastille « pub +64 » sur chaque bloc
                const a = document.createElement('span');
                a.className = 'flat-ad'; a.textContent = LM.t('flat.packBtn', { n: LM.FLAT_PACK });
                a.addEventListener('click', (e) => { e.stopPropagation(); g.flatAd(k); });
                card.appendChild(a);
            }
            list.appendChild(card);
        });
        this.$('btn-home').style.display = creative ? 'none' : '';
    },

    _card(icon, title, sub, active) {
        const b = document.createElement('button');
        b.className = 'card' + (active ? ' active' : '');
        const img = document.createElement('img');
        img.src = LM.tex.icon(icon); img.alt = '';
        const t = document.createElement('span'); t.className = 'card-title'; t.textContent = title;
        b.append(img, t);
        if (sub) { const s = document.createElement('span'); s.className = 'card-sub'; s.textContent = sub; b.appendChild(s); }
        return b;
    },

    // ---------------- Boutique ----------------
    renderShop() {
        // Pas d'onglet vide : « Premium » n'apparaît que si la plateforme propose les achats
        const prem = document.querySelector('#panel-shop .tab[data-tab="premium"]');
        if (prem) prem.hidden = !LM.platform.paymentsSupported;
        if (this._shopTab === 'premium' && !LM.platform.paymentsSupported) this._shopTab = 'sell';
        const g = LM.game;
        const box = this.$('shop-content');
        box.innerHTML = '';
        const row = (icon, title, desc, label, enabled, onClick, owned) => {
            const r = document.createElement('div');
            r.className = 'shop-row' + (owned ? ' owned' : '');
            const img = document.createElement('img'); img.src = LM.tex.icon(icon); img.alt = '';
            const txt = document.createElement('div'); txt.className = 'shop-txt';
            const t = document.createElement('div'); t.className = 'shop-title'; t.textContent = title;
            const d = document.createElement('div'); d.className = 'shop-desc'; d.textContent = desc;
            txt.append(t, d);
            const btn = document.createElement('button');
            btn.className = 'btn small' + (enabled ? ' primary' : '');
            btn.disabled = !enabled;
            btn.innerHTML = '';
            if (typeof label === 'number') {
                const ci = document.createElement('img'); ci.src = LM.tex.icon('coin'); ci.className = 'ico'; ci.alt = '';
                btn.append(ci, document.createTextNode(' ' + label));
            } else btn.textContent = label;
            btn.addEventListener('click', () => { onClick(); });
            r.append(img, txt, btn);
            box.appendChild(r);
        };
        if (this._shopTab === 'sell') {
            const total = g.sellValue();
            const head = document.createElement('div');
            head.className = 'sell-head';
            head.textContent = total > 0 ? LM.t('shop.sellTotal', { n: total }) : LM.t('shop.nothingToSell');
            box.appendChild(head);
            LM.ORE_KEYS.forEach(k => {
                const n = g.inv[k] || 0;
                if (!n) return;
                row(k, LM.t('item.' + k) + ' ×' + n, LM.t('shop.each', { n: g.oreValue(k, 1) }), g.oreValue(k, n), true, () => g.sell(k));
            });
            if (total > 0) {
                const all = document.createElement('button');
                all.className = 'btn primary wide';
                all.textContent = LM.t('shop.sellAll', { n: total });
                all.addEventListener('click', () => g.sellAll(false));
                box.appendChild(all);
                if (LM.platform.active) {
                    const dbl = document.createElement('button');
                    dbl.className = 'btn wide reward';
                    dbl.innerHTML = this.ICON_VIDEO + '<span></span>';
                    dbl.lastChild.textContent = LM.t('shop.sellDouble', { n: total * 2 });
                    dbl.addEventListener('click', () => g.sellAll(true));
                    box.appendChild(dbl);
                }
            }
            if (LM.platform.active) {
                const boost = document.createElement('button');
                boost.className = 'btn wide reward';
                boost.innerHTML = this.ICON_VIDEO + '<span></span>';
                boost.lastChild.textContent = LM.t('shop.boost');
                boost.addEventListener('click', () => g.boostMining());
                box.appendChild(boost);
            }
        } else if (this._shopTab === 'premium' && LM.platform.paymentsSupported) {
            if (!LM.platform.paymentsSupported) {
                const note = document.createElement('p'); note.className = 'muted'; note.textContent = LM.t('pay.unavailable'); box.appendChild(note);
            } else {
                for (const id of Object.keys(LM.PRODUCTS)) {
                    const pr = LM.PRODUCTS[id];
                    const owned = pr.type === 'permanent' && (g.stats.vip || LM.platform.owns(id));
                    const price = LM.platform.priceOf(id) || '—';
                    const desc = pr.coins ? LM.t('prod.' + id + '.desc', { n: pr.coins }) : LM.t('prod.' + id + '.desc', { n: Math.round(pr.vipBonus * 100) });
                    row(id, LM.t('prod.' + id), desc, owned ? LM.t('shop.owned') : price, !owned, () => g.buyProduct(id), owned);
                }
            }
        } else if (this._shopTab === 'craft') {
            let station = null;
            // 3.24 : état de la file de fonte, en tête quand le joueur consulte son four
            if (this._stationFilter === 'furnace' && LM.smelt.st(g)) {
                const h = document.createElement('div');
                h.className = 'shop-sub';
                h.textContent = LM.t('shop.station.furnace');
                box.appendChild(h);
                const pret = LM.smelt.ready(g), rcq = LM.smelt.recipe(g);
                const keyq = rcq && (rcq.bomb || rcq.mat || rcq.out);
                row('furnace', LM.t('smelt.title'), LM.smelt.text(g),
                    LM.t('smelt.collect'), pret > 0, () => { LM.smelt.collect(g); this.renderShop(); }, false);
                if (keyq) { /* l'icône de la ligne reste le four : le contenu est dit dans le texte */ }
            }
            for (const rc of LM.RECIPES) {
                if (this._stationFilter && rc.station !== this._stationFilter && rc.station !== 'hand') continue;
                if (rc.station !== station) {
                    station = rc.station;
                    const h = document.createElement('div');
                    h.className = 'shop-sub';
                    h.textContent = LM.t('shop.station.' + station);
                    box.appendChild(h);
                }
                const cost = Object.keys(rc.inputs).map(k => rc.inputs[k] + ' ' + LM.t('item.' + k)).join(', ');
                const ok = Object.keys(rc.inputs).every(k => g._stock(k) >= rc.inputs[k]);
                const stKey = rc.station === 'bench' ? 'workbench' : rc.station;
                const near = rc.station === 'hand' || g._nearStation(stKey);
                const key = rc.weapon || rc.bomb || rc.mat || rc.out || (rc.pick !== undefined ? LM.PICKAXES[rc.pick].key : 'armor');
                const owned = (rc.weapon && g.weapons[rc.weapon] !== undefined) || (rc.pick !== undefined && g.pickaxe >= rc.pick) || (rc.armor && g.armor)
                    || (rc.bomb && (g.weapons[rc.bomb] || 0) >= LM.WEAPONS[rc.bomb].stack);
                const plain = rc.weapon || rc.pick !== undefined || rc.armor;
                const title = plain ? LM.t('item.' + key) : (rc.qty + ' × ' + LM.t('item.' + key));
                const desc = LM.t('shop.craftCost', { cost }) + (near ? '' : ' · ' + LM.t('shop.needStation', { name: LM.t('item.' + stKey) }));
                row(key, title, desc, owned ? LM.t('shop.owned') : LM.t('shop.craftBtn'), ok && !owned && near, () => g.craft(rc), owned);
                // 3.24 : au four, une seconde ligne permet d'enfourner une série qui cuit hors-ligne
                if (rc.station === 'furnace' && !owned) {
                    const n = LM.SMELT_BATCH;
                    const assez = Object.keys(rc.inputs).every(k => g._stock(k) >= rc.inputs[k] * n);
                    const libre = !LM.smelt.st(g);
                    row(key, LM.t('smelt.row', { n: (rc.qty || 1) * n, item: LM.t('item.' + key) }),
                        LM.t('smelt.rowDesc', { t: LM.smelt._mmss(n * LM.SMELT_MS), cost: Object.keys(rc.inputs).map(k => rc.inputs[k] * n + ' ' + LM.t('item.' + k)).join(', ') }),
                        LM.t('smelt.queue'), assez && near && libre,
                        () => { LM.smelt.queue(g, rc, n); this.renderShop(); }, false);
                }
            }
        } else if (this._shopTab === 'upgrades') {
            LM.PICKAXES.forEach((p, i) => {
                if (i === 0) return;
                const owned = g.pickaxe >= i;
                const prevOk = g.pickaxe >= i - 1;
                row(p.key, LM.t('item.' + p.key), LM.t('shop.pickDesc', { n: p.tier, ore: LM.t('item.' + this._oreForTier(p.tier)) }),
                    owned ? LM.t('shop.owned') : LM.camp.price(p.price), !owned && prevOk && g.coins >= LM.camp.price(p.price), () => g.buyPickaxe(i), owned);
            });
            const hasComp = !!g.stats.companion;
            row('companion', LM.t('shop.companion'), LM.t('shop.companionDesc'), hasComp ? LM.t('shop.owned') : LM.camp.price(LM.COMPANION.price), !hasComp && g.coins >= LM.camp.price(LM.COMPANION.price), () => g.buyCompanion(), hasComp);
            const bpNext = LM.BACKPACK[g.backpack + 1];
            if (bpNext) row('backpack', LM.t('shop.backpack', { n: g.backpack + 2 }), LM.t('shop.backpackDesc', { n: bpNext.capacity }), LM.camp.price(bpNext.price), g.coins >= LM.camp.price(bpNext.price), () => g.buyBackpack());
            else row('backpack', LM.t('shop.backpack', { n: g.backpack + 1 }), LM.t('shop.maxed'), LM.t('shop.owned'), false, () => {}, true);
            const hpNext = LM.MAX_HEALTH_UPGRADES[g.healthLevel + 1];
            if (hpNext) row('heart', LM.t('shop.health'), LM.t('shop.healthDesc', { n: hpNext.max }), LM.camp.price(hpNext.price), g.coins >= LM.camp.price(hpNext.price), () => g.buyHealth());
            else row('heart', LM.t('shop.health'), LM.t('shop.maxed'), LM.t('shop.owned'), false, () => {}, true);
            const note = document.createElement('p');
            note.className = 'muted';
            note.textContent = LM.t('shop.moreSoon');
            box.appendChild(note);
        } else {
            LM.WEAPON_KEYS.forEach(k => {
                const w = LM.WEAPONS[k];
                const bomb = w.type === 'bomb';
                const owned = g.weapons[k] !== undefined;
                // Les bombes se rachètent par paquets tant qu'on n'a pas atteint le maximum porté
                const full = bomb ? (g.weapons[k] || 0) >= w.stack : owned && g.weapons[k] >= w.durability;
                const title = bomb ? LM.t('shop.pack', { n: w.durability, item: LM.t('item.' + k) }) : LM.t('item.' + k);
                const desc = bomb ? LM.t('shop.bombDesc', { n: LM.BOMBS[k].damage, r: LM.BOMBS[k].dig })
                    : LM.t(w.type === 'ranged' ? 'shop.bowDesc' : 'shop.swordDesc', { n: w.damage });
                row(k, title, desc, full ? LM.t('shop.owned') : LM.camp.price(w.price),
                    !full && g.coins >= LM.camp.price(w.price), () => g.buyWeapon(k), full);
            });
            LM.SHOP_GOODS.forEach(s => {
                row(s.item, LM.t('shop.pack', { n: s.qty, item: LM.t('item.' + s.item) }), LM.t('shop.goods.' + s.id), LM.camp.price(s.price), g.coins >= LM.camp.price(s.price), () => g.buyGoods(s));
            });
        }
    },
    _oreForTier(t) { return ({ 1: 'copper', 2: 'iron', 3: 'gold', 4: 'diamond', 5: 'lorenite' })[t] || 'coal'; },

    // ---------------- Statistiques ----------------
    // Écran des défis du jour et des succès
    renderGoals() {
        const g = LM.game;
        const chal = this.$('goals-challenges'), ach = this.$('goals-achievements');
        chal.innerHTML = ''; ach.innerHTML = '';
        const add = (ul, left, right) => {
            const li = document.createElement('li');
            const a = document.createElement('span'); a.textContent = left;
            const b = document.createElement('kbd'); b.textContent = right;
            li.append(a, b); ul.appendChild(li);
        };
        const d = g.stats.daily && g.stats.daily.date === LM.progress._today() ? g.stats.daily : null;
        for (const c of LM.progress.todays(g)) {
            const cur = d ? (d[c.metric] || 0) : 0;
            const done = d && d.done[c.id];
            add(chal, LM.t('chal.' + c.id) + ' (+' + c.reward + ')', done ? LM.t('goals.done') : Math.min(cur, c.target) + ' / ' + c.target);
        }
        const { ev, st } = LM.progress.currentEvent(g);
        add(chal, LM.t('evt.' + ev.id), (st.done ? LM.t('goals.done') : Math.min(st.p, ev.target) + ' / ' + ev.target));
        const badges = Object.keys(g.stats.badges || {}).map(b => LM.t('badge.' + b));
        add(ach, LM.t('goals.badges'), badges.length ? badges.join(', ') : LM.t('goals.none'));
        this._renderRewards(g);
        this.$('goals-board-wrap').hidden = !LM.platform.active;
        this.$('btn-board').onclick = () => this.showBoard();
        const got = g.stats.achv || {};
        for (const a of LM.ACHIEVEMENTS) {
            add(ach, LM.t('ach.' + a.id) + ' — ' + LM.t('achd.' + a.id), got[a.id] ? LM.t('goals.done') : LM.t('goals.locked'));
        }
    },

    _renderRewards(g) {
        const box = this.$('goals-rewards');
        box.innerHTML = '';
        if (!LM.platform.active || g.mode !== 'survival') return;
        const mk = (label, fn) => {
            const b = document.createElement('button');
            b.className = 'btn small reward';
            b.innerHTML = this.ICON_VIDEO + '<span></span>';
            b.lastChild.textContent = label;
            b.addEventListener('click', fn);
            box.appendChild(b);
        };
        if (g.stats.dailyDouble) mk(LM.t('goals.doubleDaily', { n: g.stats.dailyDouble.amount }), () => g.claimDailyDouble());
        if (g.stats.bonusChest) mk(LM.t('goals.bossChest', { n: g.stats.bonusChest }), () => g.claimBonusChest());
    },

    async showBoard() {
        const list = this.$('goals-board');
        list.innerHTML = '';
        const entries = await LM.platform.getBoard(LM.LEADERBOARDS.depth);
        if (!entries || !entries.length) {
            const li = document.createElement('li');
            li.textContent = LM.t('goals.boardNone');
            list.appendChild(li);
            return;
        }
        entries.slice(0, 10).forEach((e, i) => {
            const li = document.createElement('li');
            const a = document.createElement('span');
            a.textContent = (i + 1) + '. ' + (e.name || e.playerName || e.player || '—');
            const b = document.createElement('kbd');
            b.textContent = e.score != null ? e.score : (e.value != null ? e.value : '');
            li.append(a, b);
            list.appendChild(li);
        });
    },

    // Ouvre la boutique sur l'onglet Fabriquer, filtrée sur une station (établi ou four)
    openStation(key) {
        this._stationFilter = key === 'workbench' ? 'bench' : key;
        this._shopTab = 'craft';
        document.querySelectorAll('#panel-shop .tab').forEach(t => t.classList.toggle('active', t.dataset.tab === 'craft'));
        this.renderShop();
        this.open('panel-shop');
    },

    // Bouton de repas (mobile et PC) : visible s'il reste de la viande cuite
    renderEat() {
        const btn = this.$('btn-eat');
        if (!btn) return;
        const g = LM.game;
        const n = g && g.mode === 'survival' && !g.dead && g.mats ? g.foodCount() : 0;     // 3.3 : toute la nourriture
        btn.hidden = !n;
        const img = btn.querySelector('img');
        if (img && !img.getAttribute('src')) img.src = LM.tex.icon('food');
        btn.querySelector('span').textContent = n;
        btn.title = LM.t('ctl.eat');
    },

    // =========================================================
    // CAMP DE BASE / MINERAIDEX
    // =========================================================
    _campTab: 'camp',
    BUILDING_ICONS: { house: 'planks', forge: 'furnace', warehouse: 'chest', watchtower: 'oak_wood', lab: 'glass' },
    _campFx(k, L) {
        const F = LM.CAMP_FX;
        if (!L) return LM.t('camp.fx.none');
        switch (k) {
            case 'house': return LM.t('camp.fx.house', { hp: L * F.houseHealth, npc: 2 + Math.floor(L / F.houseNpcEvery) });
            case 'forge': return LM.t('camp.fx.forge', { s: Math.round(L * F.forgeSpeed * 100), d: +(L * F.forgeDiscount * 100).toFixed(1) });
            case 'warehouse': return LM.t('camp.fx.warehouse', { n: L * F.warehouseSlots });
            case 'watchtower': {
                const t = ['rare'].concat(L >= 4 ? ['epic'] : [], L >= 7 ? ['legendary'] : []).map(r => LM.t('rarity.' + r)).join(', ');
                return LM.t('camp.fx.watchtower', { t, r: F.towerRadius[0] + F.towerRadius[1] * L });
            }
            case 'lab': {
                const p = (L >= F.labPassives[0] ? LM.t('camp.lab.p3') : '') + (L >= F.labPassives[1] ? LM.t('camp.lab.p6') : '') + (L >= F.labPassives[2] ? LM.t('camp.lab.p9') : '');
                return LM.t('camp.fx.lab', { c: +(L * F.labRareChance * 100).toFixed(1), p });
            }
        }
        return '';
    },
    // 3.20 — Écran des rangs : le parcours du joueur d'un seul coup d'œil.
    _renderRanks(box, el) {
        const R = LM.ranks;
        const g = R.global(), nx = R.nextGlobal(), pct = R.globalPct();

        // --- rang global, en tête ---
        const head = el('div', 'rank-hero');
        const t = el('div', 'rank-name', LM.t('rank.' + g.id));
        t.style.color = g.color;
        head.appendChild(t);
        head.appendChild(el('div', 'rank-sub', LM.t('rank.total', { n: R.total() })));
        const bar = el('div', 'rank-bar');
        const fillEl = el('i'); fillEl.style.width = pct + '%'; fillEl.style.background = g.color;
        bar.appendChild(fillEl);
        head.appendChild(bar);
        head.appendChild(el('div', 'rank-next', nx
            ? LM.t('rank.toNext', { name: LM.t('rank.' + nx.id), n: nx.min - R.total(), p: pct })
            : LM.t('rank.maxed')));
        box.appendChild(head);

        // --- les trois branches ---
        const rows = el('div', 'rank-rows');
        const ligne = (titre, valeur, detail) => {
            const r = el('div', 'rank-row');
            r.append(el('div', 'rank-row-k', titre), el('div', 'rank-row-v', valeur));
            if (detail) r.appendChild(el('div', 'rank-row-d', detail));
            rows.appendChild(r);
        };
        for (const k of ['miner', 'explorer']) {
            const id = R.branch(k), L = LM.talents.level(k);
            ligne(LM.t('talent.' + k), id ? LM.t('title.' + id) : LM.t('rank.none'),
                L + ' / ' + LM.TALENT_MAX);
        }
        const cr = R.camp(), cn = R.nextCamp();
        ligne(LM.t('talent.camp'), LM.t('title.' + cr.id),
            R.campLevels() + ' / 50' + (cn ? ' · ' + LM.t('rank.toNextShort', { n: cn.min - R.campLevels() }) : ''));
        box.appendChild(rows);

        // --- titres spéciaux : obtenus en clair, à obtenir en grisé ---
        box.appendChild(el('h3', 'tal-sub', LM.t('rank.titles')));
        const tw = el('div', 'rank-titles');
        for (const def of LM.TITLES) {
            const ok = R.has(def.id);
            const chip = el('span', 'rank-chip' + (ok ? ' on' : ''), LM.t('title.' + def.id));
            chip.title = LM.t('title.' + def.id + '.how');
            tw.appendChild(chip);
        }
        box.appendChild(tw);

        // --- récompenses visuelles ---
        box.appendChild(el('h3', 'tal-sub', LM.t('rank.rewards')));
        const rw = el('div', 'rank-rows');
        const recompenses = [
            ['rank.rw.color', R.total() >= 3],
            ['rank.rw.bag', R.total() >= 10],
            ['rank.rw.pick', R.hasGoldPick()],
            ['rank.rw.aura', R.hasAura()],
            ['rank.rw.badge', R.showsBadge()],
        ];
        for (const [k, ok] of recompenses) {
            const r = el('div', 'rank-row' + (ok ? ' got' : ''));
            r.append(el('div', 'rank-row-k', LM.t(k)), el('div', 'rank-row-v', LM.t(ok ? 'rank.got' : 'rank.locked')));
            rw.appendChild(r);
        }
        box.appendChild(rw);

        // --- parcours chiffré ---
        box.appendChild(el('h3', 'tal-sub', LM.t('rank.journey')));
        const s2 = R.summary();
        const grid = el('div', 'rank-stats');
        const cases = [
            ['rank.s.talents', s2.talents], ['rank.s.quests', s2.quests],
            ['rank.s.meteors', s2.meteors], ['rank.s.mines', s2.mines],
            ['rank.s.altars', s2.altars], ['rank.s.animals', s2.animals],
            ['rank.s.species', s2.species + ' / 5'], ['rank.s.relics', s2.relics + ' / 4'],
            ['rank.s.mined', s2.mined], ['rank.s.dist', s2.dist + ' m'],
        ];
        for (const [k, v] of cases) {
            const c = el('div', 'rank-stat');
            c.append(el('b', '', String(v)), el('span', '', LM.t(k)));
            grid.appendChild(c);
        }
        box.appendChild(grid);
    },

    // 3.19 — Arbre de progression : trois branches, et les quêtes courtes en cours.
    // Le camp est déjà une branche à part entière (cinq bâtiments, dix niveaux) :
    // l'arbre la montre et renvoie vers son onglet plutôt que de la dupliquer.
    _renderTalents(box, el) {
        const g = LM.game;
        const head = el('div', 'tal-head');
        const rg = LM.ranks.global();
        const badge = el('div', 'tal-rank', LM.t('rank.' + rg.id));
        badge.style.color = rg.color;
        badge.style.borderColor = rg.color;
        badge.addEventListener('click', () => { this._campTab = 'ranks'; this.renderCamp(); });
        head.appendChild(badge);
        head.appendChild(el('div', 'tal-shards', LM.t('talent.shards', { n: LM.talents.shards() })));
        head.appendChild(el('p', 'camp-intro', LM.t('talent.intro')));
        box.appendChild(head);

        // --- les deux branches à éclats ---
        for (const k of ['miner', 'explorer']) {
            const L = LM.talents.level(k), max = L >= LM.TALENT_MAX, c = LM.talents.cost(k);
            const ok = c !== null && LM.talents.shards() >= c;
            const card = el('div', 'bld' + (max ? ' maxed' : ok ? ' ready' : ''));
            const ico = el('img', 'bld-ico');
            ico.src = LM.tex.icon(LM.TALENTS[k].icon); ico.alt = '';
            const info = el('div');
            const name = el('div', 'bld-name', LM.t('talent.' + k));
            name.appendChild(el('span', 'bld-lvl', L ? LM.t('camp.level', { n: L }) : LM.t('talent.lvl0')));
            const pips = el('div', 'bld-pips');
            for (let i = 1; i <= LM.TALENT_MAX; i++) pips.appendChild(el('i', i <= L ? 'on' : ''));
            info.append(name, pips);
            info.appendChild(el('div', 'bld-desc', LM.t('talent.' + k + '.desc')));
            const fx = el('div', 'bld-fx');
            fx.appendChild(el('div', '', LM.t('camp.now', { fx: L ? LM.talents.describe(k, L) : LM.t('talent.none') })));
            if (!max) fx.appendChild(el('div', 'next', LM.t('camp.next', { fx: LM.talents.describe(k, L + 1) })));
            info.appendChild(fx);
            const btn = el('button', 'btn small' + (ok ? ' primary' : ''),
                max ? LM.t('camp.max') : LM.t('talent.buy', { n: c }));
            btn.disabled = !ok;
            btn.addEventListener('click', () => { if (LM.talents.upgrade(k)) this.renderCamp(); });
            card.append(ico, info, btn);
            box.appendChild(card);
        }

        // --- la branche Camp, résumée ---
        let niv = 0;
        for (const b of LM.BUILDING_KEYS) niv += LM.camp.level(b);
        const camp = el('div', 'bld');
        const cico = el('img', 'bld-ico'); cico.src = LM.tex.icon('planks'); cico.alt = '';
        const cinfo = el('div');
        const cname = el('div', 'bld-name', LM.t('talent.camp'));
        cname.appendChild(el('span', 'bld-lvl', LM.t('talent.campLvl', { n: niv, max: LM.BUILDING_KEYS.length * LM.CAMP_MAX })));
        cinfo.append(cname, el('div', 'bld-desc', LM.t('talent.camp.desc')));
        const cbtn = el('button', 'btn small', LM.t('talent.open'));
        cbtn.addEventListener('click', () => { this._campTab = 'camp'; this.renderCamp(); });
        camp.append(cico, cinfo, cbtn);
        box.appendChild(camp);

        // --- quêtes courtes en cours ---
        box.appendChild(el('h3', 'tal-sub', LM.t('sideq.title')));
        for (const q of LM.sidequests.list()) {
            const d = LM.sidequests.def(q.id);
            const row = el('div', 'sq-row');
            const t = el('div', 'sq-txt', LM.t('sideq.' + d.id));
            t.appendChild(el('span', 'sq-fam', LM.t('sideq.fam.' + d.fam)));
            const bar = el('div', 'sq-bar');
            const fillEl = el('i'); fillEl.style.width = Math.round(q.p / d.goal * 100) + '%';
            bar.appendChild(fillEl);
            row.append(t, bar,
                el('div', 'sq-num', q.p + ' / ' + d.goal),
                el('div', 'sq-rew', LM.t('sideq.reward', { c: d.coins, s: d.shards })));
            box.appendChild(row);
        }
    },

    renderCamp() {
        const g = LM.game, box = this.$('camp-content');
        if (!box || !g.buildings) return;
        document.querySelectorAll('#panel-camp .tab').forEach(t => t.classList.toggle('active', t.dataset.ctab === this._campTab));
        box.innerHTML = '';
        const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
        if (this._campTab === 'dex') return this._renderDex(box, el);
        if (this._campTab === 'missions') return this._renderMissions(box, el);
        if (this._campTab === 'talents') return this._renderTalents(box, el);
        if (this._campTab === 'ranks') return this._renderRanks(box, el);
        box.appendChild(el('p', 'camp-intro', LM.t('camp.intro')));
        for (const k of LM.BUILDING_KEYS) {
            const L = LM.camp.level(k), max = L >= LM.CAMP_MAX;
            const c = max ? null : LM.camp.cost(k, L + 1);
            const ok = c && LM.camp.canAfford(c);
            const card = el('div', 'bld' + (max ? ' maxed' : ok ? ' ready' : ''));
            card.dataset.b = k;
            const ico = el('img', 'bld-ico'); ico.src = LM.tex.icon(this.BUILDING_ICONS[k]); ico.alt = '';
            const head = el('div');
            const name = el('div', 'bld-name', LM.t('camp.b.' + k));
            name.appendChild(el('span', 'bld-lvl', L ? LM.t('camp.level', { n: L }) : LM.t('camp.notBuilt')));
            const pips = el('div', 'bld-pips');
            for (let i = 1; i <= LM.CAMP_MAX; i++) pips.appendChild(el('i', i <= L ? 'on' : ''));
            head.append(name, pips);
            const btn = el('button', 'btn small' + (ok ? ' primary' : ''), max ? LM.t('camp.max') : L ? LM.t('camp.upgrade') : LM.t('camp.build'));
            btn.disabled = !ok;
            btn.addEventListener('click', () => {
                if (LM.camp.upgrade(k)) {
                    this.renderCamp();
                    const nc = box.querySelector('.bld[data-b="' + k + '"]');
                    if (nc) nc.classList.add('flash');
                }
            });
            const desc = el('div', 'bld-desc', LM.t('camp.d.' + k));
            const fx = el('div', 'bld-fx');
            fx.appendChild(el('div', '', LM.t('camp.now', { fx: this._campFx(k, L) })));
            if (!max) fx.appendChild(el('div', 'next', LM.t('camp.next', { fx: this._campFx(k, L + 1) })));
            card.append(ico, head, btn, desc, fx);
            if (c) {
                const cost = el('div', 'bld-cost');
                const chip = (icon, need, have) => {
                    const ch = el('span', 'cost-chip' + (have < need ? ' miss' : ''));
                    const im = el('img'); im.src = LM.tex.icon(icon); im.alt = '';
                    ch.append(im, document.createTextNode(icon === 'coin' ? String(need) : (have + '/' + need)));
                    ch.title = icon === 'coin' ? LM.t('ui.coins') : LM.t('item.' + icon);
                    cost.appendChild(ch);
                };
                chip('coin', c.coins, g.coins);
                for (const [o, n] of c.ores) chip(o, n, g.inv[o] || 0);
                card.appendChild(cost);
            }
            box.appendChild(card);
        }
    },
    _renderDex(box, el) {
        const g = LM.game;
        const n = LM.camp.discovered(g), t = LM.ORE_KEYS.length, pct = LM.camp.collectionPct(g);
        const head = el('div', 'dex-head');
        const line = el('div', 'dex-progress-txt');
        line.appendChild(el('span', '', LM.t('dex.progress', { n, t, p: pct })));
        if (g.collectionProgress.title) line.appendChild(el('span', 'dex-badge', LM.t('dex.titleBadge')));
        const bar = el('div', 'dex-bar'), fill = el('div');
        fill.style.width = pct + '%';
        bar.appendChild(fill);
        for (const r of LM.DEX_REWARDS) if (r.pct < 100) { const m = el('span', 'mark'); m.style.left = r.pct + '%'; bar.appendChild(m); }
        head.append(line, bar);
        box.appendChild(head);
        box.appendChild(el('h3', '', LM.t('dex.rewards')));
        const rw = el('div', 'dex-rewards');
        for (const r of LM.DEX_REWARDS) {
            const on = g.collectionProgress.rewards.includes(r.pct);
            const c = el('div', 'dex-rw' + (on ? ' on' : ''));
            c.appendChild(el('b', '', r.pct + ' %'));
            c.appendChild(el('div', '', LM.t('dex.r.' + r.id)));
            c.appendChild(el('div', 'st', on ? LM.t('dex.unlocked') : LM.t('dex.locked', { p: r.pct })));
            rw.appendChild(c);
        }
        box.appendChild(rw);
        for (const rar of LM.RARITIES) {
            const keys = LM.ORE_KEYS.filter(k => LM.DEX[k] && LM.DEX[k].rarity === rar);
            if (!keys.length) continue;
            const h = el('div', 'dex-cat', LM.t('rarity.' + rar));
            h.style.color = LM.RARITY_COLORS[rar];
            box.appendChild(h);
            const grid = el('div', 'dex-grid');
            for (const k of keys) {
                const d = LM.DEX[k], e = g.mineraiDex[k], known = !!(e && e.n > 0);
                const card = el('div', 'dex-ore' + (known ? '' : ' unknown'));
                card.style.setProperty('--rc', LM.RARITY_COLORS[rar]);
                const im = el('img'); im.src = LM.tex.icon(k); im.alt = '';
                card.append(im, el('div', 'nm', known ? LM.t('item.' + k) : LM.t('dex.unknown')), el('div', 'rr', LM.t('rarity.' + rar)));
                const dl = el('dl');
                const row = (a, b) => { dl.append(el('dt', '', a), el('dd', '', b)); };
                const where = LM.t('dex.where.' + d.where, { min: d.minY, max: d.maxY });
                row(LM.t('dex.depth'), known ? where : '???');
                row(LM.t('dex.extracted'), known ? String(e.n) : '???');
                row(LM.t('dex.value'), known ? String(g.oreValue(k, 1)) : '???');
                if (known) { const ci = el('img'); ci.src = LM.tex.icon('coin'); ci.alt = ''; dl.lastChild.appendChild(ci); }
                card.appendChild(dl);
                if (known && e.minY !== null && e.maxY !== null) card.title = LM.t('dex.found', { a: e.minY, b: e.maxY });
                grid.appendChild(card);
            }
            box.appendChild(grid);
        }
    },
    // 2.8 — Missions par monde et objets cachés
    _renderMissions(box, el) {
        const g = LM.game, M = LM.missions, st = M.st();
        const P = LM.player.pos, here = M.worldAt(P.x, P.y, P.z);
        const head = el('div', 'dex-head');
        const line = el('div', 'dex-progress-txt');
        line.appendChild(el('span', '', LM.t('mis.total', { n: M.doneCount(), t: LM.WORLD_KEYS.length * 3 })));
        line.appendChild(el('span', '', LM.t('mis.here', { w: LM.t('world.' + here) })));
        const bar = el('div', 'dex-bar'), fill = el('div');
        fill.style.width = Math.round(M.doneCount() / (LM.WORLD_KEYS.length * 3) * 100) + '%';
        bar.appendChild(fill); head.append(line, bar); box.appendChild(head);
        // Objets cachés
        box.appendChild(el('h3', '', LM.t('relic.title')));
        const rl = el('div', 'dex-rewards');
        for (const r of Object.keys(LM.RELICS)) {
            const has = M.has(r), c = el('div', 'dex-rw' + (has ? ' on' : ''));
            const im = el('img'); im.src = LM.tex.icon(LM.RELICS[r].icon); im.alt = ''; im.style.width = im.style.height = '26px';
            if (!has) im.style.filter = 'brightness(0) opacity(.6)';
            c.appendChild(im);
            c.appendChild(el('div', '', has ? LM.t('relic.' + r) : '????'));
            c.appendChild(el('div', 'st', has ? LM.t('relic.' + r + '.fx') : LM.t('relic.where', { w: LM.t('world.' + LM.RELICS[r].world) })));
            rl.appendChild(c);
        }
        box.appendChild(rl);
        // Mondes
        for (const w of LM.WORLD_KEYS) {
            const W = LM.WORLDS[w], s = st[w], m = W.missions[s.i];
            const card = el('div', 'bld' + (!m ? ' maxed' : w === here ? ' ready' : ''));
            const ico = el('img', 'bld-ico'); ico.src = LM.tex.icon(W.icon); ico.alt = '';
            const h = el('div');
            const name = el('div', 'bld-name', LM.t('world.' + w));
            name.appendChild(el('span', 'bld-lvl', LM.t('mis.count', { n: Math.min(3, s.i), t: 3 }) + (w === here ? ' · ' + LM.t('mis.youAreHere') : '')));
            const pips = el('div', 'bld-pips');
            for (let i = 0; i < 3; i++) pips.appendChild(el('i', i < s.i ? 'on' : ''));
            h.append(name, pips);
            card.append(ico, h, el('span', ''));
            if (m) {
                card.appendChild(el('div', 'bld-desc', LM.t('mis.type.' + m.type) + ' · ' + M.label(m)));
                const fx = el('div', 'bld-fx');
                if (m.n > 1) {
                    const pb = el('div', 'dex-bar'), pf = el('div'); pf.style.width = Math.round(s.p / m.n * 100) + '%'; pb.appendChild(pf);
                    fx.append(el('div', '', s.p + ' / ' + m.n), pb);
                }
                fx.appendChild(el('div', 'next', LM.t('mis.reward', { n: m.coins }) + (m.chest ? ' · ' + LM.t('tuto.rChest') : '') + (m.type === 'relic' ? ' · ' + LM.t('relic.' + m.relic) : '')));
                card.appendChild(fx);
                // Aide par pub (jamais imposée) : indice pour un objet caché, ou terminer une mission longue
                if (M.adHelpOk(w, m) && (m.type === 'relic' || (s.t || 0) >= 120)) {
                    const ab = el('button', 'btn small ad', LM.t(m.type === 'relic' ? 'mis.adHint' : 'mis.adFinish'));
                    ab.addEventListener('click', () => M.adHelp(w));
                    card.appendChild(ab);
                } else if (m.type === 'relic' && M.hinted(m.relic)) {
                    const hb = el('button', 'btn small', LM.t('mis.whereBtn'));
                    hb.addEventListener('click', () => M.sayWhere(m.relic));
                    card.appendChild(hb);
                }
            } else card.appendChild(el('div', 'bld-desc', LM.t('mis.allDone')));
            box.appendChild(card);
        }
    },

    // Bandeau animé d'une récompense de collection (ne bloque pas le jeu)
    showDexReward(r) {
        const el = this.$('dex-reward');
        if (!el) return;
        const master = r.id === 'title';
        el.classList.toggle('master', master);
        el.querySelector('.dr-kicker').textContent = LM.t('dex.rewardTitle') + ' · ' + r.pct + ' %';
        el.querySelector('.dr-title').textContent = master ? LM.t('dex.masterTitle') : LM.t('dex.r.' + r.id);
        el.querySelector('.dr-text').textContent = master ? LM.t('dex.masterText') : LM.t('dex.progress', { n: LM.camp.discovered(LM.game), t: LM.ORE_KEYS.length, p: r.pct });
        const conf = el.querySelector('.dr-confetti');
        conf.innerHTML = '';
        const colors = ['#ffb020', '#f5b83c', '#e2622a', '#ffd98a', '#c87a38', '#fff2b0'];   // 3.10 : confettis aux teintes du jeu
        for (let i = 0; i < (master ? 70 : 26); i++) {
            const c = document.createElement('i');
            const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * (master ? 260 : 150);
            c.style.setProperty('--dx', Math.cos(a) * d + 'px'); c.style.setProperty('--dy', Math.sin(a) * d + 'px');
            c.style.setProperty('--rot', (Math.random() * 720 - 360) + 'deg');
            c.style.background = colors[i % colors.length];
            c.style.animationDelay = (Math.random() * 0.25) + 's';
            conf.appendChild(c);
        }
        el.hidden = false;
        el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
        // relance les animations CSS
        el.querySelectorAll('.dr-card, .dr-burst').forEach(n => { n.style.animation = 'none'; void n.offsetWidth; n.style.animation = ''; });
        LM.audio.play('quest');
        clearTimeout(this._drT);
        this._drT = setTimeout(() => { el.hidden = true; }, master ? 6500 : 4200);
    },

    // =========================================================
    // 2.3 — CARTE DE RÉCOMPENSE et BANDEAU D'ÉVÉNEMENT (ne bloquent pas le jeu)
    // =========================================================
    renderReward(r, busy) {
        const el = this.$('reward-card');
        if (!el) return;
        if (!r) { el.hidden = true; return; }
        el.hidden = false;
        el.dataset.kind = r.kind;
        el.querySelector('.rw-kicker').textContent = r.title;
        const loot = el.querySelector('.rw-loot');
        loot.innerHTML = '';
        const add = (icon, n) => {
            const s = document.createElement('span'); s.className = 'rw-item';
            const im = document.createElement('img'); im.src = LM.tex.icon(icon); im.alt = '';
            const b = document.createElement('b'); b.textContent = n;
            const x2 = document.createElement('i'); x2.textContent = '→ ' + n * 2;
            s.append(im, b, x2); loot.appendChild(s);
        };
        if (r.coins) add('coin', r.coins);
        for (const k in (r.items || {})) add(k, r.items[k]);
        if (r.dogRevive) {          // chien blessé
            const s = document.createElement('span'); s.className = 'rw-item rw-block';
            const im = document.createElement('img'); im.src = LM.tex.icon('heart'); im.alt = '';
            const b = document.createElement('b'); b.textContent = LM.t('dog.downText');
            s.append(im, b); loot.appendChild(s);
        }
        // Créatif : nouveau(x) bloc(s) — le second seulement avec la pub
        (r.unlock || []).forEach((k, i) => {
            const s = document.createElement('span'); s.className = 'rw-item rw-block' + (i ? ' rw-bonus' : '');
            const im = document.createElement('img'); im.src = LM.tex.icon(k); im.alt = '';
            const b = document.createElement('b'); b.textContent = LM.t('item.' + k);
            s.append(im, b);
            if (i) { const x2 = document.createElement('i'); x2.textContent = LM.t('reward.withAd'); s.appendChild(x2); }
            loot.appendChild(s);
        });
        const keys = !LM.game.touchMode;
        el.querySelector('.rw-claim-txt').textContent = (r.dogRevive ? LM.t('dog.wait') : LM.t('reward.claim')) + (keys ? ' [' + this.keyLabel('KeyV') + ']' : '');
        const ad = this.$('reward-ad');
        ad.disabled = !!busy || !LM.platform.active;
        el.querySelector('.rw-ad-txt').textContent = !LM.platform.active ? LM.t('death.adUnavailable') : (r.dogRevive ? LM.t('dog.adRevive') : LM.t('reward.ad')) + (keys ? ' [' + this.keyLabel('KeyX') + ']' : '');
        this.$('reward-claim').disabled = !!busy;
        // barre de temps avant réclamation automatique
        const bar = el.querySelector('.rw-timer div');
        bar.style.transition = 'none'; bar.style.width = '100%'; void bar.offsetWidth;
        if (!busy) { bar.style.transition = 'width ' + LM.rewards._t + 's linear'; bar.style.width = '0%'; }
    },
    renderEvent(ev, alive) {
        const el = this.$('event-banner');
        if (!el) return;
        if (!ev) { el.hidden = true; return; }
        el.hidden = false;
        el.dataset.ev = ev.key;
        el.querySelector('.ev-title').textContent = LM.t('event.' + ev.key);
        let txt = LM.t('event.' + ev.key + '.text');
        if ((ev.key === 'attack' || ev.key === 'invasion' || ev.key === 'raid' || ev.key === 'camp_raid') && alive !== undefined) txt += ' · ' + LM.t('event.alive', { n: alive });
        el.querySelector('.ev-text').textContent = txt;
        el.querySelector('.ev-bar div').style.width = Math.max(0, ev.t / ev.dur * 100) + '%';
    },

    // 3.5 — Bandeau du champ de bataille : vague en cours, tueurs restants
    renderBattle(b) {
        const el = this.$('battle-banner');
        if (!el) return;
        if (!b) { el.hidden = true; return; }
        el.hidden = false;
        el.classList.toggle('boss', !!b.boss);
        el.querySelector('.bt-title').textContent = b.pending
            ? LM.t('battle.title')
            : LM.t('battle.waveTitle', { n: b.wave, total: b.total });
        el.querySelector('.bt-text').textContent = b.pending
            ? LM.t('battle.ready')
            : b.boss ? LM.t('battle.bossLeft') : LM.t('battle.left', { n: b.left });
        el.querySelector('.bt-bar div').style.width = Math.round((b.pct || 0) * 100) + '%';
    },
    // 3.5 — Témoin « caché » : à l'abri, caché, puis embuscade prête
    renderHide(shelter, hidden, ambush) {
        const el = this.$('hide-chip');
        if (!el) return;
        if (!shelter) { el.hidden = true; return; }
        el.hidden = false;
        el.classList.toggle('ambush', !!ambush);
        el.querySelector('.hc-txt').textContent = LM.t(ambush ? 'hide.ambush' : hidden ? 'hide.hidden' : 'hide.cover');
    },

    renderStats() {
        const s = LM.game.stats;
        const list = this.$('stats-list');
        list.innerHTML = '';
        const rows = [
            ['stats.mined', s.mined], ['stats.ores', s.ores], ['stats.placed', s.placed], ['stats.kills', s.kills],
            ['stats.coins', s.coinsEarned], ['stats.nights', s.nights], ['stats.deaths', s.deaths],
            ['stats.time', Math.floor(s.playTime / 60) + ' min'],
        ];
        const g = LM.game;
        if (g.mode === 'survival' && g.mineraiDex) {
            rows.push(['stats.dex', LM.camp.discovered(g) + '/' + LM.ORE_KEYS.length], ['stats.camp', g.camp.built]);
            const mm = (s) => Math.floor(s / 60) + ' min';
            rows.push(['stats.life', mm(g.stats.life ? g.stats.life.t : 0)], ['stats.bestLife', mm(g.stats.bestLife || 0)]);
            if (s.battles) rows.push(['stats.battles', s.battles]);        // 3.5 : champs de bataille remportés
            if (g.collectionProgress.title) rows.push(['stats.title', LM.t('dex.masterTitle')]);
        }
        for (const [k, v] of rows) {
            const li = document.createElement('li');
            const a = document.createElement('span'); a.textContent = LM.t(k);
            const b = document.createElement('kbd'); b.textContent = v;
            li.append(a, b);
            list.appendChild(li);
        }
    },

    // ---------------- Mini-carte ----------------
    drawMinimap(px, py, pz, yaw, monsters, base) {
        const cv = this.$('minimap');
        const ctx = cv.getContext('2d');
        const S = cv.width, half = S / 2, range = 64, scale = S / (range * 2);
        ctx.fillStyle = '#0b0b16';
        ctx.fillRect(0, 0, S, S);
        const CS = LM.CFG.CHUNK;
        const pcx = Math.floor(px / CS), pcz = Math.floor(pz / CS);
        const cr = Math.ceil(range / CS) + 1;
        for (let dz = -cr; dz <= cr; dz++) for (let dx = -cr; dx <= cr; dx++) {
            const cx = pcx + dx, cz = pcz + dz;
            const key = cx + ',' + cz;
            if (!LM.world.chunks.has(key)) continue;
            let color = this._minimapColors.get(key);
            if (!color) {
                const b = LM.world.getBiome(cx * CS + 8, cz * CS + 8);
                color = LM.world.mode === 'creative' ? '#4f7f3a' : { plains: '#4f7f3a', forest: '#2f5f2f', hills: '#6f6a3c', mountains: '#8a8a8a' }[b];   // 3.0 : Monde plat tout vert
                if (LM.world.mode === 'survival') this._minimapColors.set(key, color);
            }
            ctx.fillStyle = color;
            const sx = half + (cx * CS - px) * scale, sz = half + (cz * CS - pz) * scale;
            ctx.fillRect(sx, sz, CS * scale + 0.5, CS * scale + 0.5);
        }
        // Base du marchand
        if (base) {
            let bx = half + (base.x + 0.5 - px) * scale, bz = half + (base.z + 0.5 - pz) * scale;
            const out = bx < 6 || bx > S - 6 || bz < 6 || bz > S - 6;
            bx = Math.max(6, Math.min(S - 6, bx)); bz = Math.max(6, Math.min(S - 6, bz));
            ctx.fillStyle = '#f2c12e';
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.rect(bx - 4, bz - 4, 8, 8); ctx.fill(); ctx.stroke();
            if (!out) { ctx.fillStyle = '#5a3a12'; ctx.fillRect(bx - 1, bz - 1, 2, 2); }
        }
        // 2.5 : étoiles à trouver (sur le bord quand elles sont loin) et chien
        const marks = LM.dog && LM.game.mode === 'survival' ? LM.dog.minimapMarks() : { stars: [] };
        for (const st of marks.stars) {
            let sx = half + (st.x - px) * scale, sz = half + (st.z - pz) * scale;
            sx = Math.max(6, Math.min(S - 6, sx)); sz = Math.max(6, Math.min(S - 6, sz));
            ctx.fillStyle = '#ffe14a'; ctx.strokeStyle = '#5a3a00'; ctx.lineWidth = 1;
            ctx.beginPath();
            for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 2.2 : 5; ctx.lineTo(sx + Math.cos(a) * r, sz + Math.sin(a) * r); }
            ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        // 2.8 : zones de recherche des objets cachés (cercle violet, sur le bord quand elles sont loin)
        for (const a of (LM.missions ? LM.missions.activeHunts() : [])) {
            let sx = half + (a.x - px) * scale, sz = half + (a.z - pz) * scale;
            const inside = sx > 0 && sx < S && sz > 0 && sz < S;
            sx = Math.max(8, Math.min(S - 8, sx)); sz = Math.max(8, Math.min(S - 8, sz));
            if (a.exact) {   // indice : losange violet plein à l'emplacement exact
                ctx.fillStyle = '#c77dff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.moveTo(sx, sz - 6); ctx.lineTo(sx + 5, sz); ctx.lineTo(sx, sz + 6); ctx.lineTo(sx - 5, sz); ctx.closePath(); ctx.fill(); ctx.stroke();
                continue;
            }
            ctx.strokeStyle = '#c77dff'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
            ctx.beginPath(); ctx.arc(sx, sz, inside ? Math.max(6, a.r * scale) : 6, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = '#e8c8ff'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('?', sx, sz + 3.5);
        }
        if (marks.dog) {
            const sx = half + (marks.dog.x - px) * scale, sz = half + (marks.dog.z - pz) * scale;
            ctx.fillStyle = '#c98a4a'; ctx.beginPath(); ctx.arc(sx, sz, 3, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#ff4040';
        for (const m of monsters) {
            if (m.dead) continue;
            const p = m.group.position;
            const sx = half + (p.x - px) * scale, sz = half + (p.z - pz) * scale;
            if (sx < 0 || sx > S || sz < 0 || sz > S) continue;
            ctx.beginPath(); ctx.arc(sx, sz, 2.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.save();
        ctx.translate(half, half);
        ctx.rotate(-yaw);
        ctx.fillStyle = '#FFD700';
        ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(-5, 5); ctx.lineTo(5, 5); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#000'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.restore();
        this.$('minimap-coords').textContent = Math.floor(px) + ', ' + Math.floor(py) + ', ' + Math.floor(pz);
    },

    // ---------------- Réglages ----------------
    bindSettings() {
        const g = LM.game, s = g.settings;
        const range = (id, valId, get, set, fmt) => {
            const el = this.$(id), val = this.$(valId);
            el.value = get();
            val.textContent = fmt ? fmt(get()) : get();
            el.oninput = () => { set(+el.value); val.textContent = fmt ? fmt(+el.value) : el.value; g.applySettings(); LM.save.saveSettings(s); };
        };
        range('set-volume', 'set-volume-val', () => Math.round(s.volume * 100), v => { s.volume = v / 100; }, v => v + '%');
        range('set-sens', 'set-sens-val', () => s.sensitivity, v => { s.sensitivity = v; });
        range('set-distance', 'set-distance-val', () => s.renderDistance, v => { s.renderDistance = v; });
        range('set-fly', 'set-fly-val', () => s.flySpeed, v => { s.flySpeed = v; });
        const q = this.$('set-quality');
        q.value = s.quality;
        q.onchange = () => { s.quality = q.value; g.applySettings(); LM.save.saveSettings(s); };
        const fps = this.$('set-fps');
        fps.checked = s.showFps;
        fps.onchange = () => { s.showFps = fps.checked; g.applySettings(); LM.save.saveSettings(s); };
        const dmg = this.$('set-damage');
        dmg.checked = s.creativeDamage;
        dmg.onchange = () => { s.creativeDamage = dmg.checked; LM.save.saveSettings(s); };
        const mus = this.$('set-music');
        mus.checked = s.music !== false;
        mus.onchange = () => { s.music = mus.checked; g.applySettings(); LM.save.saveSettings(s); };
        document.querySelectorAll('[data-lang]').forEach(b => {
            b.classList.toggle('active', b.dataset.lang === LM.i18n.lang);
            b.onclick = () => {
                s.lang = b.dataset.lang;
                LM.save.saveSettings(s);
                LM.i18n.set(s.lang);
                g.refreshTexts();
                this.bindSettings();
            };
        });
    },
};
