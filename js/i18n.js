// ============================================================
// LorenMine — traduction (anglais par défaut, français en option)
// Les textes sont dans lang/en.js et lang/fr.js.
// ============================================================
'use strict';

LM.i18n = {
    lang: 'en',
    supported: ['en', 'fr'],

    // Choisit la langue : réglage du joueur > plateforme (Playgama) > navigateur > anglais
    detect(saved, platformLocale) {
        const pick = (code) => {
            if (!code || typeof code !== 'string') return null;
            const short = code.toLowerCase().slice(0, 2);
            return this.supported.includes(short) ? short : null;
        };
        return pick(saved) || pick(platformLocale) || pick(navigator.language) || 'en';
    },

    set(lang) {
        this.lang = this.supported.includes(lang) ? lang : 'en';
        document.documentElement.lang = this.lang;
        this.apply(document);
    },

    // t('key', {n: 3}) → texte traduit avec remplacement de {n}
    t(key, params) {
        const dict = (window.LM_LANG && LM_LANG[this.lang]) || {};
        const fallback = (window.LM_LANG && LM_LANG.en) || {};
        let s = dict[key];
        if (s === undefined) s = fallback[key];
        if (s === undefined) s = key;
        if (params) {
            for (const k in params) s = s.split('{' + k + '}').join(String(params[k]));
        }
        return s;
    },

    // Traduit tous les éléments [data-i18n], [data-i18n-title], [data-i18n-aria]
    apply(root) {
        root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = this.t(el.dataset.i18n); });
        root.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = this.t(el.dataset.i18nTitle); });
        root.querySelectorAll('[data-i18n-aria]').forEach(el => { el.setAttribute('aria-label', this.t(el.dataset.i18nAria)); });
    },
};

LM.t = (key, params) => LM.i18n.t(key, params);
