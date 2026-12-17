// LorenMine — 3.1 : suivi des étapes clés (guide télémétrie Playgama)
//
// Un seul jeu d'événements, aux noms stables, pour suivre jusqu'où les joueurs vont :
//   progression_started    une étape commence
//   progression_completed  une étape est réussie (avec step_s = durée de l'étape)
//   progression_failed     le joueur meurt pendant l'étape
//   progression_abandoned  le joueur quitte la page pendant l'étape (envoyé au mieux)
// Le champ `track` dit de quel parcours il s'agit :
//   tutorial (tuto_1..tuto_3), quest (q_*), mission (pl1..cr3), boss (stone_golem, spider_queen, magma_king), flat (build)
// Champs ajoutés en 3.22 pour expliquer les abandons :
//   where      zone bornée où le joueur se trouve : camp (≤18 blocs), near (≤60), far
//   deaths     nombre de morts depuis le début de la session
//   last_cause ce qui l'a tué en dernier, au moment où il quitte
//   exit_kind  pagehide (fermeture sûre) ou hidden (page quittée sans retour au bout de 20 s)
// Les identifiants sont tous en nombre fini (jamais un score, un niveau libre ou un texte).
// La session, le temps de jeu et les pubs sont déjà mesurés par le Bridge : on ne les renvoie pas.
LM.telemetry = {
    _cur: {},            // parcours → étape en cours { id, idx, t }
    _sent: new Set(),    // "parcours:étape" déjà annoncés pendant cette session
    _tick: 0,
    _exitSent: false,
    _deaths: 0,          // morts depuis le début de la session
    _lastCause: null,    // ce qui a tué le joueur la dernière fois
    _hideT: null,        // minuterie « la page est cachée »

    // Où le joueur se trouve, en trois zones bornées (jamais une coordonnée)
    _where() {
        const b = LM.world && LM.world.base, P = LM.player && LM.player.pos;
        if (!b || !P) return undefined;
        const d = Math.hypot(P.x - b.x, P.z - b.z);
        return d <= 18 ? 'camp' : d <= 60 ? 'near' : 'far';
    },

    // Appelé une fois par mort, avant les échecs d'étape
    death(cause) { this._deaths++; this._lastCause = cause || 'mob'; },

    _send(name, track, id, idx, extra) {
        const g = LM.game;
        LM.platform.track(name, Object.assign({ track, step_id: id, step_index: idx, mode: g.mode === 'creative' ? 'flat' : 'survival' }, extra || {}));
    },
    _stepSeconds(track, id) {
        const c = this._cur[track];
        return c && c.id === id ? Math.round((performance.now() - c.t) / 1000) : undefined;
    },

    // Une étape devient l'étape en cours (annoncée une seule fois par session)
    start(track, id, idx, extra) {
        const c = this._cur[track];
        if (c && c.id === id) return;
        this._cur[track] = { id, idx, t: performance.now() };
        const k = track + ':' + id;
        if (this._sent.has(k)) return;
        this._sent.add(k);
        this._send('progression_started', track, id, idx, extra);
    },
    complete(track, id, idx, extra) {
        const s = this._stepSeconds(track, id);
        this._send('progression_completed', track, id, idx, Object.assign(s !== undefined ? { step_s: s } : {}, extra));
        if (this._cur[track] && this._cur[track].id === id) delete this._cur[track];
    },
    fail(track, id, idx, extra) {
        const s = this._stepSeconds(track, id);
        // where / deaths : pour savoir si le joueur meurt dans le camp ou au loin, et combien de fois
        this._send('progression_failed', track, id, idx, Object.assign(
            s !== undefined ? { step_s: s } : {}, { where: this._where(), deaths: this._deaths, guard: LM.game._damageGuard ? LM.game._damageGuard() : undefined }, extra));
    },

    // Mort du joueur : échec de l'étape du tutoriel et du boss en cours
    // (l'échec de la quête est envoyé par game.js, comme avant, avec track: 'quest')
    onDeath(cause) {
        const t = this._cur.tutorial, b = this._cur.boss;
        if (t) this.fail('tutorial', t.id, t.idx, { cause });
        if (b) { this.fail('boss', b.id, b.idx, { cause }); this._bossFailed = true; }
    },

    // Appelé à chaque image : regarde une fois par seconde quelle étape est en cours
    update() {
        const g = LM.game;
        if (!g.started || g.dead) return;
        if (g.mode === 'creative') { this.start('flat', 'build', 1); return; }
        if (LM.tutorial && LM.tutorial.active()) {
            const s = LM.tutorial.st().step;
            this.start('tutorial', 'tuto_' + (s + 1), s + 1);
        }
        const q = g.currentQuest();
        if (q) this.start('quest', q.id, g.questIndex + 1);
        if (LM.missions) {
            const P = LM.player.pos, w = LM.missions.worldAt(P.x, P.y, P.z), m = LM.missions.current(w);
            if (m) this.start('mission', m.id, LM.missions.st()[w].i + 1, { world: w });
        }
        const boss = LM.entities.monsters.find(m => m.boss && !m.dead);
        if (boss && !this._boss) {
            this._boss = boss; this._bossFailed = false;
            this._sent.delete('boss:' + boss.bossKey);              // chaque combat compte
            this.start('boss', boss.bossKey, g.nightCount || 0);
        } else if (!boss && this._boss) {
            const b = this._boss; this._boss = null;
            // Boss disparu sans être tué (fin de nuit, joueur parti loin) : échec du combat
            if (!b.dead && !this._bossFailed && this._cur.boss) this.fail('boss', this._cur.boss.id, this._cur.boss.idx, { cause: 'escaped' });
            delete this._cur.boss;
        }
    },

    // Le joueur ferme ou quitte la page : on dit à quelle étape il s'est arrêté.
    // Une seule fois par session ; l'envoi peut se perdre si le navigateur coupe trop vite.
    onExit(kind) {
        if (this._exitSent || !LM.game || !LM.game.started) return;
        this._exitSent = true;
        const c = this._cur, track = c.tutorial ? 'tutorial' : c.boss ? 'boss' : c.quest ? 'quest' : c.flat ? 'flat' : c.mission ? 'mission' : null;
        if (!track) return;
        this._send('progression_abandoned', track, c[track].id, c[track].idx, {
            step_s: this._stepSeconds(track, c[track].id),
            play_s: Math.round(LM.game._sessionPlay || 0),
            exit_kind: kind || 'pagehide',   // pagehide = fermeture sûre, hidden = page quittée sans retour
            where: this._where(),
            deaths: this._deaths,
            last_cause: this._lastCause || undefined,
        });
    },
    // Nouveau monde (Survie ↔ Monde plat) : plus d'étape en cours
    reset() { this._cur = {}; this._boss = null; },
    init() {
        window.addEventListener('pagehide', () => this.onExit('pagehide'));
        // Sur mobile et en iframe, « pagehide » ne part pas toujours : on se rabat sur la
        // page cachée. Un simple changement d'onglet ne compte pas — on n'envoie que si
        // le joueur n'est pas revenu au bout de 20 s, sinon on annule.
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                if (this._hideT === null) this._hideT = setTimeout(() => { this._hideT = null; this.onExit('hidden'); }, 20000);
            } else if (this._hideT !== null) {
                clearTimeout(this._hideT); this._hideT = null;
            }
        });
        // Vérifie l'étape en cours une fois par seconde, même quand une fenêtre est ouverte
        setInterval(() => { try { this.update(1); } catch (e) { /* jamais bloquant */ } }, 1000);
    },
};
