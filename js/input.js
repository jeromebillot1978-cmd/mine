// ============================================================
// LorenMine — commandes : clavier, souris (capture du pointeur), tactile
// Les touches sont lues par position physique (e.code) : WASD sur QWERTY,
// ZQSD sur AZERTY fonctionnent automatiquement.
// ============================================================
'use strict';

LM.input = {
    keys: Object.create(null),
    primary: false,          // miner / attaquer (maintenu)
    lookDX: 0, lookDY: 0,    // mouvement de caméra accumulé depuis la dernière image
    joy: { x: 0, y: 0 },
    touchJump: false,
    touchDown: false,
    touchPrimary: false,
    pointerLocked: false,
    dragLook: false,         // repli si la capture de la souris est refusée
    _mouseDown: false,
    _handlers: {},

    on(name, fn) { this._handlers[name] = fn; },
    _emit(name, arg) { if (this._handlers[name]) this._handlers[name](arg); },

    // Déplacement voulu (-1..1)
    get move() {
        // 3.21 : pendant le Mode Observateur, le clavier et le joystick humains sont ignorés.
        // Le bot écrit dans joy et touchJump comme le ferait une main.
        if (this.botLock) return { mx: this.joy.x, mz: this.joy.y };
        const k = this.keys;
        let mx = 0, mz = 0;
        if (k.KeyW || k.ArrowUp) mz += 1;
        if (k.KeyS || k.ArrowDown) mz -= 1;
        if (k.KeyA || k.ArrowLeft) mx -= 1;
        if (k.KeyD || k.ArrowRight) mx += 1;
        if (Math.abs(this.joy.x) > 0.12 || Math.abs(this.joy.y) > 0.12) { mx += this.joy.x; mz -= this.joy.y; }
        return { mx: Math.max(-1, Math.min(1, mx)), mz: Math.max(-1, Math.min(1, mz)) };
    },
    get jump() { return this.botLock ? !!this.touchJump : !!(this.keys.Space || this.touchJump); },
    get down() { return !!(this.keys.ShiftLeft || this.keys.ShiftRight || this.keys.ControlLeft || this.touchDown); },
    get mining() { return this.botLock ? !!this.touchPrimary : (this.primary || this.touchPrimary); },

    consumeLook() { const d = [this.lookDX, this.lookDY]; this.lookDX = 0; this.lookDY = 0; return d; },

    // Relâche tout (perte de focus, pause) : plus de joueur qui avance tout seul
    releaseAll() {
        for (const k in this.keys) this.keys[k] = false;
        this.primary = false; this.touchPrimary = false; this.touchJump = false; this.touchDown = false;
        this.joy.x = 0; this.joy.y = 0;
        this.lookDX = 0; this.lookDY = 0;
        this._resetJoystick && this._resetJoystick();
    },

    init(canvas) {
        this.canvas = canvas;
        // ----- Clavier -----
        document.addEventListener('keydown', (e) => {
            if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
            if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
            const first = !this.keys[e.code];
            this.keys[e.code] = true;
            if (first) this._emit('key', e.code);
        });
        document.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
        window.addEventListener('blur', () => this.releaseAll());
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.releaseAll(); });

        // ----- Souris -----
        canvas.addEventListener('click', () => this._emit('canvasClick'));
        document.addEventListener('pointerlockchange', () => {
            this.pointerLocked = document.pointerLockElement === canvas;
            if (!this.pointerLocked) { this.primary = false; this._emit('unlock'); }
            else { this._clickFails = 0; this._emit('lock'); }
        });
        // Échec de capture : on ne passe en « glisser pour regarder » que si le joueur
        // l'a demandée lui-même par un clic (sinon c'est juste un geste manquant).
        document.addEventListener('pointerlockerror', () => {
            if (this._lockFromClick) {
                this._clickFails = (this._clickFails || 0) + 1;
                if (this._clickFails >= 1) this.dragLook = true;   // capture refusée (iframe) : le jeu démarre quand même au premier clic
            }
            this._emit('lockError');
        });
        document.addEventListener('mousemove', (e) => {
            if (this.pointerLocked) { this.lookDX += e.movementX || 0; this.lookDY += e.movementY || 0; }
            else if (this.dragLook && this._mouseDown) { this.lookDX += e.movementX || 0; this.lookDY += e.movementY || 0; }
        });
        canvas.addEventListener('mousedown', (e) => {
            this._mouseDown = true;
            if (!this.pointerLocked && !this.dragLook) return;
            if (e.button === 0) this.primary = true;
            if (e.button === 2) this._emit('secondary');
        });
        document.addEventListener('mouseup', (e) => { this._mouseDown = false; if (e.button === 0) this.primary = false; });
        document.addEventListener('contextmenu', (e) => e.preventDefault());
        document.addEventListener('wheel', (e) => {
            if (!this.pointerLocked && !this.dragLook) return;
            const dir = Math.sign(e.deltaY);
            if (dir) this._emit('wheel', dir);
        }, { passive: true });
        // Une vraie souris utilisée : retour à l'interface PC
        document.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') this._emit('mouseUsed'); });

        this._initTouch();
    },

    requestLock(fromClick) {
        if (this.pointerLocked || this.dragLook) return;
        this._lockFromClick = !!fromClick;
        try {
            const p = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
            if (p && p.catch) p.catch(() => {});
        } catch (e) {
            this._emit('lockError');
        }
    },
    exitLock() { if (document.pointerLockElement) document.exitPointerLock(); },

    // ----- Tactile : chaque doigt est suivi par son identifiant -----
    _initTouch() {
        const joy = document.getElementById('joystick');
        const knob = document.getElementById('joystick-knob');
        let joyId = null, joyCx = 0, joyCy = 0;
        let lookId = null, lastX = 0, lastY = 0;
        const maxR = () => joy.getBoundingClientRect().width * 0.4;

        this._resetJoystick = () => { joyId = null; lookId = null; knob.style.transform = 'translate(-50%, -50%)'; };

        joy.addEventListener('touchstart', (e) => {
            e.preventDefault();
            this._emit('touchUsed');
            const t = e.changedTouches[0];
            const r = joy.getBoundingClientRect();
            joyId = t.identifier;
            joyCx = r.left + r.width / 2;
            joyCy = r.top + r.height / 2;
            moveJoy(t);
        }, { passive: false });
        const moveJoy = (t) => {
            let dx = t.clientX - joyCx, dy = t.clientY - joyCy;
            const m = maxR(), len = Math.hypot(dx, dy);
            if (len > m) { dx = dx / len * m; dy = dy / len * m; }
            knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
            this.joy.x = dx / m;
            this.joy.y = dy / m;
        };

        // Regard : glisser n'importe où sur l'écran de jeu
        this.canvas.addEventListener('touchstart', (e) => {
            this._emit('touchUsed');
            for (const t of e.changedTouches) {
                if (lookId === null) { lookId = t.identifier; lastX = t.clientX; lastY = t.clientY; }
            }
        }, { passive: true });

        document.addEventListener('touchmove', (e) => {
            for (const t of e.changedTouches) {
                if (t.identifier === joyId) moveJoy(t);
                else if (t.identifier === lookId) {
                    this.lookDX += (t.clientX - lastX) * 2.2;
                    this.lookDY += (t.clientY - lastY) * 2.2;
                    lastX = t.clientX; lastY = t.clientY;
                }
            }
        }, { passive: true });
        const end = (e) => {
            for (const t of e.changedTouches) {
                if (t.identifier === joyId) { joyId = null; this.joy.x = 0; this.joy.y = 0; knob.style.transform = 'translate(-50%, -50%)'; }
                if (t.identifier === lookId) lookId = null;
            }
        };
        document.addEventListener('touchend', end);
        document.addEventListener('touchcancel', end);

        // Boutons : maintenus (miner, sauter, descendre) ou appui simple
        const hold = (id, prop) => {
            const el = document.getElementById(id);
            el.addEventListener('touchstart', (e) => { e.preventDefault(); this._emit('touchUsed'); this[prop] = true; el.classList.add('pressed'); }, { passive: false });
            const up = (e) => { e.preventDefault(); this[prop] = false; el.classList.remove('pressed'); };
            el.addEventListener('touchend', up, { passive: false });
            el.addEventListener('touchcancel', up, { passive: false });
        };
        hold('tb-action', 'touchPrimary');
        hold('tb-jump', 'touchJump');
        hold('tb-down', 'touchDown');
        const tap = (id, evt) => {
            const el = document.getElementById(id);
            el.addEventListener('touchstart', (e) => { e.preventDefault(); this._emit('touchUsed'); el.classList.add('pressed'); this._emit(evt); }, { passive: false });
            const up = () => el.classList.remove('pressed');
            el.addEventListener('touchend', up);
            el.addEventListener('touchcancel', up);
            // Clic souris sur ces boutons (PC tactile utilisé à la souris)
            el.addEventListener('click', (e) => { if (e.pointerType !== 'touch' && e.detail !== 0) this._emit(evt); });
        };
        tap('tb-place', 'secondary');
        tap('tb-weapon', 'cycleWeapon');
        tap('tb-bag', 'bag');
        tap('tb-fly', 'fly');
        tap('tb-shop', 'shop');
    },
};
