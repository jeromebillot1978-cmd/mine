// ============================================================
// LorenMine — succès et défis quotidiens (Phase 2)
// Les compteurs vivent dans game.stats (sauvegardés automatiquement) :
//   stats.achv      : succès débloqués { id: true }
//   stats.bossKills : boss vaincus { key: n }
//   stats.oreFound  : minerais trouvés { key: n }
//   stats.daily     : progression du jour { date, ores, kills, sold, done: {} }
// ============================================================
'use strict';

LM.ACHIEVEMENTS = [
    { id: 'first_ore',   test: s => s.ores >= 1 },
    { id: 'ores_100',    test: s => s.ores >= 100 },
    { id: 'kills_25',    test: s => s.kills >= 25 },
    { id: 'nights_5',    test: s => s.nights >= 5 },
    { id: 'coins_1000',  test: s => s.coinsEarned >= 1000 },
    { id: 'boss_golem',  test: s => (s.bossKills || {}).stone_golem >= 1 },
    { id: 'boss_spider', test: s => (s.bossKills || {}).spider_queen >= 1 },
    { id: 'boss_magma',  test: s => (s.bossKills || {}).magma_king >= 1 },
    { id: 'lorenite',    test: s => (s.oreFound || {}).lorenite >= 1 },
    { id: 'first_diamond', test: s => (s.oreFound || {}).diamond >= 1 },
    { id: 'depth_4',      test: s => (s.maxDepth || 0) >= 56 },
    { id: 'kills_100',    test: s => s.kills >= 100 },
    { id: 'craft_1',      test: s => (s.crafted || 0) >= 1 },
    { id: 'chests_5',     test: s => (s.chests || 0) >= 5 },
    { id: 'animals_10',   test: s => (s.animals || 0) >= 10 },
    { id: 'nights_20',    test: s => s.nights >= 20 },
    { id: 'coins_10000',  test: s => s.coinsEarned >= 10000 },
    { id: 'events_1',     test: s => Object.keys(s.badges || {}).length >= 1 },
    { id: 'mined_1000',   test: s => s.mined >= 1000 },
    { id: 'placed_500',   test: s => s.placed >= 500 },
];

// Défis : 3 tirés au sort chaque jour parmi ce tableau
LM.CHALLENGE_POOL = [
    { id: 'c_mine',   metric: 'ores',     target: 30,  reward: 40 },
    { id: 'c_kill',   metric: 'kills',    target: 5,   reward: 30 },
    { id: 'c_sell',   metric: 'sold',     target: 100, reward: 50 },
    { id: 'c_place',  metric: 'placed',   target: 40,  reward: 30 },
    { id: 'c_iron',   metric: 'ore:iron', target: 10,  reward: 60 },
    { id: 'c_kill15', metric: 'kills',    target: 15,  reward: 70 },
];

LM.progress = {
    _today() { return new Date().toISOString().slice(0, 10); },

    // Tirage déterministe des 3 défis du jour (même liste pour tous les joueurs ce jour-là)
    _pick(date) {
        let h = 0;
        for (let i = 0; i < date.length; i++) h = (h * 31 + date.charCodeAt(i)) >>> 0;
        const rnd = () => { h = (h * 1664525 + 1013904223) >>> 0; return h / 4294967296; };
        const ids = LM.CHALLENGE_POOL.map(c => c.id);
        for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = ids[i]; ids[i] = ids[j]; ids[j] = t; }
        const out = [], metrics = new Set();
        for (const id of ids) {
            const c = LM.CHALLENGE_POOL.find(x => x.id === id);
            if (metrics.has(c.metric)) continue;
            metrics.add(c.metric);
            out.push(id);
            if (out.length === 3) break;
        }
        return out;
    },

    // Défis du jour (objets complets), en créant la liste si elle manque
    todays(game) {
        const d = this._daily(game);
        if (!d.list) d.list = this._pick(d.date);
        return d.list.map(id => LM.CHALLENGE_POOL.find(c => c.id === id)).filter(Boolean);
    },

    // Semaine en cours (lundi = début) et événement associé
    _weekKey() {
        const d = new Date();
        const day = (d.getDay() + 6) % 7;           // lundi = 0
        const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
        return monday.toISOString().slice(0, 10);
    },
    currentEvent(game) {
        const week = this._weekKey();
        const idx = Math.floor(new Date(week).getTime() / 604800000) % LM.EVENTS.length;
        const ev = LM.EVENTS[((idx % LM.EVENTS.length) + LM.EVENTS.length) % LM.EVENTS.length];
        const s = game.stats;
        if (!s.evt || s.evt.week !== week || s.evt.id !== ev.id) s.evt = { week, id: ev.id, p: 0, done: false };
        return { ev, st: s.evt };
    },

    // Progression de l'événement de la semaine ; metric = 'ore:<clé>' | 'kill' | 'boss'
    eventBump(game, metric, n) {
        if (game.mode !== 'survival') return;
        const { ev, st } = this.currentEvent(game);
        if (st.done || ev.metric !== metric) return;
        st.p += n;
        if (st.p < ev.target) return;
        st.done = true;
        game.addCoins(ev.reward.coins);
        game.stats.badges = game.stats.badges || {};
        game.stats.badges[ev.reward.badge] = true;
        LM.ui.toast(LM.t('evt.done', { name: LM.t('evt.' + ev.id) }), 'gold');
    },


    _daily(game) {
        const s = game.stats;
        const today = this._today();
        if (!s.daily || s.daily.date !== today) s.daily = { date: today, ores: 0, kills: 0, sold: 0, done: {}, list: this._pick(today) };
        return s.daily;
    },

    // Ajoute n à un compteur du jour, puis vérifie les défis et les succès
    bump(game, metric, n) {
        if (game.mode !== 'survival' || !n) return;
        const d = this._daily(game);
        d[metric] = (d[metric] || 0) + n;
        for (const c of this.todays(game)) {
            if (d.done[c.id] || c.metric !== metric || d[metric] < c.target) continue;
            d.done[c.id] = true;
            game.addCoins(c.reward);
            LM.ui.toast(LM.t('chal.done', { name: LM.t('chal.' + c.id), n: c.reward }), 'gold');
        }
        this.checkAchievements(game);
    },

    checkAchievements(game) {
        const s = game.stats;
        s.achv = s.achv || {};
        for (const a of LM.ACHIEVEMENTS) {
            if (s.achv[a.id] || !a.test(s)) continue;
            s.achv[a.id] = true;
            LM.audio.play('quest');
            LM.ui.toast(LM.t('ach.unlocked', { name: LM.t('ach.' + a.id) }), 'gold');
        }
    },
};
