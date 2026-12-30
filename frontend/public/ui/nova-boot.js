// Runs before first paint: apply this viewer's saved look, falling back to the panel default.
(function () {
    var root = document.documentElement;
    var DEFAULTS = { density: 'comfortable', bg: 'aurora', cards: 'solid', corners: 'rounded', text: 'normal', motion: 'on',
        accent: '', system: false, view: 'grid', alerts: false, sidebar: true };
    var dark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

    function read(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
    function write(key, v) { try { v === null ? localStorage.removeItem(key) : localStorage.setItem(key, v); } catch (e) {} }

    var prefs = {};
    try { prefs = JSON.parse(read('nova:prefs')) || {}; } catch (e) {}
    for (var k in DEFAULTS) if (!(k in prefs)) prefs[k] = DEFAULTS[k];
    if (read('nova:density')) prefs.density = read('nova:density');

    function themeInfo(id) { return (window.NovaThemes || []).filter(function (t) { return t.id === id; })[0]; }
    function themeId() {
        var chosen = read('nova:theme') || window.NovaDefaultTheme || 'deepslate';
        if (!prefs.system || !dark) return chosen;
        var want = dark.matches ? 'dark' : 'light', info = themeInfo(chosen);
        if (info && info.mode === want) return chosen;
        return read('nova:theme:' + want) || (want === 'dark' ? 'deepslate' : 'snow');
    }
    function accent(hex) {
        var names = ['--a', '--as', '--al', '--oa'];
        if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return names.forEach(function (n) { root.style.removeProperty(n); });
        var c = [1, 3, 5].map(function (i) { return parseInt(hex.substr(i, 2), 16); });
        var toward = function (to, t) { return c.map(function (v) { return Math.round(v + (to - v) * t); }).join(', '); };
        var luma = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
        root.style.setProperty('--a', c.join(', '));
        root.style.setProperty('--as', toward(0, 0.18));
        root.style.setProperty('--al', toward(255, 0.3));
        root.style.setProperty('--oa', luma > 0.55 ? '12, 14, 18' : '255, 255, 255');
    }
    function apply() {
        root.setAttribute('data-theme', themeId());
        ['density', 'bg', 'cards', 'corners', 'text', 'motion', 'view'].forEach(function (k) { root.setAttribute('data-' + k, prefs[k]); });
        root.setAttribute('data-sidebar', prefs.sidebar ? 'shown' : 'hidden');
        accent(prefs.accent);
    }
    if (dark && dark.addEventListener) dark.addEventListener('change', apply);

    window.Nova = {
        prefs: prefs,
        apply: apply,
        set: function (key, value) {
            prefs[key] = value;
            if (key === 'density') write('nova:density', value);
            write('nova:prefs', JSON.stringify(prefs));
            apply();
        },
        theme: function (id) {
            write('nova:theme', id);
            var info = themeInfo(id);
            if (info) write('nova:theme:' + info.mode, id);
            apply();
        },
        exportSettings: function () { return JSON.stringify({ theme: read('nova:theme'), prefs: prefs }); },
        importSettings: function (text) {
            var data = JSON.parse(text), inp = data && data.prefs;
            if (!inp) throw new Error('Not a NovaPanel settings code.');
            // Only accept known keys with the expected type.
            for (var k in DEFAULTS) if (typeof inp[k] === typeof DEFAULTS[k]) prefs[k] = inp[k];
            write('nova:prefs', JSON.stringify(prefs));
            write('nova:density', prefs.density);
            if (themeInfo(data.theme)) write('nova:theme', data.theme);
            apply();
        },
        reset: function () {
            ['nova:theme', 'nova:theme:dark', 'nova:theme:light', 'nova:prefs', 'nova:density'].forEach(function (k) { write(k, null); });
            for (var k in DEFAULTS) prefs[k] = DEFAULTS[k];
            apply();
        },
    };
    apply();
})();
