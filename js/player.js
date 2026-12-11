// ============================================================
// LorenMine — physique du joueur (pas fixe de 1/60 s : identique à 60, 144 ou 165 Hz)
// La position est celle des PIEDS, au centre de la boîte de collision.
// ============================================================
'use strict';

LM.player = {
    pos: null,
    vel: null,
    yaw: 0,
    pitch: 0,
    onGround: false,
    flying: false,
    jumpLatch: false,
    coyote: 0,
    stepSmooth: 0,      // lissage de la caméra lors d'une marche montée
    accum: 0,
    walkSpeed: 5,
    flySpeed: 14,
    _walkDist: 0,

    init() {
        this.pos = new THREE.Vector3(0.5, 30, 0.5);
        this.vel = new THREE.Vector3();
    },

    get eyeY() { return this.pos.y + LM.CFG.PLAYER_EYE; },

    // Directions de la caméra
    forward(out) {
        const cp = Math.cos(this.pitch);
        return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    },

    look(dx, dy) {
        this.yaw -= dx;
        this.pitch -= dy;
        const lim = Math.PI / 2 - 0.01;
        this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
    },

    // Collision : la boîte du joueur chevauche-t-elle un bloc solide ?
    _collides(x, y, z) {
        const r = LM.CFG.PLAYER_RADIUS, h = LM.CFG.PLAYER_HEIGHT, e = 1e-4;
        const x0 = Math.floor(x - r + e), x1 = Math.floor(x + r - e);
        const y0 = Math.floor(y + e), y1 = Math.floor(y + h - e);
        const z0 = Math.floor(z - r + e), z1 = Math.floor(z + r - e);
        for (let bx = x0; bx <= x1; bx++)
            for (let by = y0; by <= y1; by++)
                for (let bz = z0; bz <= z1; bz++)
                    if (this._solid(bx, by, bz)) return true;
        return false;
    },

    _solid(x, y, z) {
        const id = LM.world.get(x, y, z);
        if (!id) return false;
        const d = LM.BLOCKS[id];
        return d.render !== 'torch' && !d.passable;   // on passe à travers les torches et les portes ouvertes
    },

    // Avance la simulation. input = { mx, mz (déplacement -1..1), jump, down }
    // Renvoie les événements : { landedSpeed } quand le joueur touche le sol
    update(delta, input) {
        const events = {};
        this.accum += delta;
        let steps = 0;
        while (this.accum >= LM.CFG.FIXED_DT && steps < 5) {
            this._step(LM.CFG.FIXED_DT, input, events);
            this.accum -= LM.CFG.FIXED_DT;
            steps++;
        }
        if (steps >= 5) this.accum = 0;
        this.stepSmooth *= Math.exp(-delta * 14);
        if (Math.abs(this.stepSmooth) < 0.001) this.stepSmooth = 0;
        return events;
    },

    _step(dt, input, events) {
        const C = LM.CFG;
        // Direction horizontale selon le regard
        const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
        let wx = -sin * input.mz + cos * input.mx;
        let wz = -cos * input.mz - sin * input.mx;
        const len = Math.hypot(wx, wz);
        if (len > 1) { wx /= len; wz /= len; }
        // 3.19 : le talent Explorateur rend la marche plus vive (le vol n'est pas concerné)
        const speed = this.flying ? this.flySpeed : this.walkSpeed * (LM.talents ? LM.talents.moveMul() : 1);
        const accel = this.flying ? 12 : (this.onGround ? 18 : 6);
        this.vel.x += (wx * speed - this.vel.x) * Math.min(1, accel * dt);
        this.vel.z += (wz * speed - this.vel.z) * Math.min(1, accel * dt);

        if (this.flying) {
            const up = (input.jump ? 1 : 0) - (input.down ? 1 : 0);
            this.vel.y += (up * speed - this.vel.y) * Math.min(1, 12 * dt);
        } else {
            if (this.onGround) this.coyote = 0.1; else this.coyote = Math.max(0, this.coyote - dt);
            if (input.jump && !this.jumpLatch && this.coyote > 0) {
                this.vel.y = C.JUMP;
                this.jumpLatch = true;
                this.coyote = 0;
                this.onGround = false;
            }
            if (!input.jump) this.jumpLatch = false;
            this.vel.y = Math.max(C.MAX_FALL, this.vel.y - C.GRAVITY * dt);
        }

        // Déplacement axe par axe, avec montée automatique d'un bloc
        const p = this.pos;
        const tryAxis = (axis, amount) => {
            if (!amount) return;
            const nx = p.x + (axis === 0 ? amount : 0);
            const nz = p.z + (axis === 2 ? amount : 0);
            if (!this._collides(nx, p.y, nz)) { p.x = nx; p.z = nz; return; }
            // Marche : monter si le bloc fait 1 de haut et qu'il y a la place au-dessus
            if (!this.flying && this.onGround) {
                const top = Math.floor(p.y) + 1;
                if (top - p.y <= 1.01 && !this._collides(nx, top, nz) && !this._collides(p.x, top, p.z)) {
                    this.stepSmooth -= (top - p.y);
                    p.y = top; p.x = nx; p.z = nz;
                    return;
                }
            }
            if (axis === 0) this.vel.x = 0; else this.vel.z = 0;
        };
        tryAxis(0, this.vel.x * dt);
        tryAxis(2, this.vel.z * dt);

        // Vertical
        const dy = this.vel.y * dt;
        const wasGround = this.onGround;
        this.onGround = false;
        if (dy !== 0) {
            const ny = p.y + dy;
            if (!this._collides(p.x, ny, p.z)) {
                p.y = ny;
            } else if (dy < 0) {
                // Pose exacte sur le dessus du bloc
                const landedSpeed = -this.vel.y;
                p.y = Math.floor(ny) + 1;
                if (this._collides(p.x, p.y, p.z)) p.y = Math.ceil(p.y - 1e-6);
                this.vel.y = 0;
                this.onGround = true;
                if (!wasGround) events.landedSpeed = Math.max(events.landedSpeed || 0, landedSpeed);
            } else {
                p.y = Math.floor(ny + C.PLAYER_HEIGHT) - C.PLAYER_HEIGHT - 1e-3;
                this.vel.y = 0;
            }
        }
        if (!this.onGround && !this.flying && this.vel.y <= 0 && this._collides(p.x, p.y - 0.02, p.z)) this.onGround = true;

        // Bord du monde : mur invisible (plus de chute sans fin)
        const lim = C.WORLD_RADIUS - 0.5;
        if (p.x < -lim) { p.x = -lim; this.vel.x = 0; }
        if (p.x > lim) { p.x = lim; this.vel.x = 0; }
        if (p.z < -lim) { p.z = -lim; this.vel.z = 0; }
        if (p.z > lim) { p.z = lim; this.vel.z = 0; }
        if (p.y < C.Y_MIN - 10) {
            const g = LM.world.groundAt(p.x, p.z);
            p.y = g !== null ? g : 40;
            this.vel.set(0, 0, 0);
        }
        if (p.y > C.Y_MAX + 40) { p.y = C.Y_MAX + 40; this.vel.y = Math.min(0, this.vel.y); }

        // Distance parcourue au sol (bruit de pas)
        if (this.onGround && !this.flying) {
            this._walkDist += Math.hypot(this.vel.x, this.vel.z) * dt;
            if (this._walkDist > 2.2) { this._walkDist = 0; events.step = true; }
        }
    },

    // Pose le joueur sur le sol (début de partie, réapparition)
    snapToGround() {
        const g = LM.world.groundAt(this.pos.x, this.pos.z);
        if (g !== null) {
            this.pos.y = g;
            let guard = 0;
            while (this._collides(this.pos.x, this.pos.y, this.pos.z) && guard++ < 80) this.pos.y += 1;
            this.vel.set(0, 0, 0);
            this.onGround = true;
            return true;
        }
        return false;
    },

    // Le bloc (x,y,z) chevauche-t-il le joueur ? (interdit de poser dessus)
    overlapsBlock(x, y, z) {
        const r = LM.CFG.PLAYER_RADIUS, h = LM.CFG.PLAYER_HEIGHT, p = this.pos;
        return x + 1 > p.x - r && x < p.x + r && y + 1 > p.y && y < p.y + h && z + 1 > p.z - r && z < p.z + r;
    },
};
