// ============================================================
// LorenMine — sauvegarde (réglages, partie Survival, partie Creative)
// Reprend automatiquement l'ancienne sauvegarde « lorenmine_v8 »
// dans le mode Creative : les constructions existantes ne sont pas perdues.
// ============================================================
'use strict';

LM.save = {
    KEYS: {
        settings: 'lorenmine_settings',
        survival: 'lorenmine_survival',
        survivalWorld: 'lorenmine_survival_world',
        // 3.0 : le mode « creative » est devenu le Monde plat → nouvelles clés.
        // L'ancien monde Créatif reste intact dans 'lorenmine_creative' / 'lorenmine_creative_world'.
        creative: 'lorenmine_flat',
        creativeWorld: 'lorenmine_flat_world',
        oldCreative: 'lorenmine_creative',
        oldCreativeWorld: 'lorenmine_creative_world',
        legacy: 'lorenmine_v8',
        legacyWorld: 'lorenmine_v8_world',
        migrated: 'lorenmine_migrated_v8',
        login: 'lorenmine_login',
        daily: 'lorenmine_daily',
    },

    _read(key) {
        const raw = LM.platform.storage.get(key);
        if (!raw) return null;
        try { return JSON.parse(raw); } catch (e) { return null; }
    },
    _write(key, obj) { return LM.platform.storage.set(key, JSON.stringify(obj)); },

    defaultSettings() {
        const touch = LM.platform.isTouch;
        return {
            lang: null,
            volume: 0.8,
            music: true,
            sensitivity: 8,
            renderDistance: touch ? 64 : 96,
            quality: touch ? 'low' : 'medium',
            showFps: false,
            flySpeed: 14,
            creativeDamage: false,
            mode: 'survival',
            hintSeen: false,
            muted: false,
        };
    },

    loadSettings() {
        const s = Object.assign(this.defaultSettings(), this._read(this.KEYS.settings) || {});
        if (!['survival', 'creative'].includes(s.mode)) s.mode = 'survival';
        return s;
    },
    saveSettings(s) { this._write(this.KEYS.settings, s); },

    // ---------- Partie ----------
    loadGame(mode) {
        this.migrateLegacy();
        return this._read(mode === 'creative' ? this.KEYS.creative : this.KEYS.survival);
    },
    loadWorld(mode) {
        const w = this._read(mode === 'creative' ? this.KEYS.creativeWorld : this.KEYS.survivalWorld);
        return (w && w.modifications) || {};
    },
    saveGame(mode, data) { this._write(mode === 'creative' ? this.KEYS.creative : this.KEYS.survival, data); },

    saveWorld(mode, mods) {
        const key = mode === 'creative' ? this.KEYS.creativeWorld : this.KEYS.survivalWorld;
        let ok = this._write(key, { v: 1, modifications: mods });
        if (!ok) {
            // Stockage plein : on garde les 20 000 modifications les plus récentes
            const keys = Object.keys(mods);
            const kept = {};
            for (let i = Math.max(0, keys.length - 20000); i < keys.length; i++) kept[keys[i]] = mods[keys[i]];
            ok = this._write(key, { v: 1, modifications: kept });
        }
        return ok;
    },

    resetMode(mode) {
        LM.platform.storage.remove(mode === 'creative' ? this.KEYS.creative : this.KEYS.survival);
        LM.platform.storage.remove(mode === 'creative' ? this.KEYS.creativeWorld : this.KEYS.survivalWorld);
    },

    // ---------- Reprise de l'ancienne version (v8) ----------
    // L'ancien jeu était un bac à sable : il devient la partie Creative.
    // Les anciens blocs étaient dessinés centrés : décalage de +0,5 de la position du joueur.
    migrateLegacy() {
        if (LM.platform.storage.get(this.KEYS.migrated)) return false;
        const old = this._read(this.KEYS.legacy);
        const oldWorld = this._read(this.KEYS.legacyWorld);
        LM.platform.storage.set(this.KEYS.migrated, '1');
        if (!old && !oldWorld) return false;
        if (!this._read(this.KEYS.oldCreative)) {
            const p = (old && old.player) || {};
            const oldWeapon = old && old.equipped && LM.WEAPONS[old.equipped.key] ? old.equipped.key : 'wood_sword';
            this._write(this.KEYS.oldCreative, {
                v: 1,
                pos: [(p.x ?? 0.5) + 0.5, (p.y ?? 30) - 0.35, (p.z ?? 0.5) + 0.5],
                yaw: 0, pitch: 0,
                flying: p.isFlying !== undefined ? !!p.isFlying : true,
                selected: p.selectedBlock && LM.BLOCK_ID[p.selectedBlock] ? p.selectedBlock : 'dirt',
                weapon: oldWeapon,
                dayTime: old && old.settings && typeof old.settings.dayTime === 'number' ? old.settings.dayTime : LM.CFG.START_TIME,
                cycleAuto: old && old.settings && old.settings.cycleAuto !== undefined ? !!old.settings.cycleAuto : true,
                migrated: true,
            });
        }
        if (oldWorld && oldWorld.modifications && !this._read(this.KEYS.oldCreativeWorld)) {
            this._write(this.KEYS.oldCreativeWorld, { v: 1, modifications: oldWorld.modifications });
        }
        // Les anciens réglages utiles sont repris
        if (old && old.settings) {
            const s = this.loadSettings();
            if (typeof old.settings.renderDistance === 'number') s.renderDistance = Math.max(48, Math.min(192, old.settings.renderDistance));
            if (typeof old.settings.flySpeed === 'number') s.flySpeed = Math.max(4, Math.min(24, old.settings.flySpeed));
            if (old.settings.quality) s.quality = old.settings.quality;
            this.saveSettings(s);
        }
        this.migratedNow = true;
        return true;
    },
};
