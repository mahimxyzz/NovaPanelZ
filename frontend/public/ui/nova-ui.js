/* NovaPanel interface. Adds features beside the React app without editing its component tree. */
(function () {
    'use strict';
    var THEMES = window.NovaThemes || [];
    var user = window.PterodactylUser;
    var servers = [], states = {};

    function store(key, val) {
        try {
            if (val === undefined) return JSON.parse(localStorage.getItem(key));
            localStorage.setItem(key, JSON.stringify(val));
        } catch (e) { return null; }
    }
    function el(tag, attrs, kids) {
        var n = document.createElement(tag);
        for (var k in attrs || {}) {
            if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
            else n.setAttribute(k, attrs[k]);
        }
        [].concat(kids || []).forEach(function (c) { n.append(c); });
        return n;
    }
    function toast(msg) {
        var t = el('div', { class: 'nv-toast', role: 'status' }, msg);
        document.body.append(t);
        setTimeout(function () { t.remove(); }, 2600);
    }
    function csrf() {
        var m = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]+)/);
        var meta = document.querySelector('meta[name="csrf-token"]');
        return m ? decodeURIComponent(m[1]) : meta ? meta.content : '';
    }
    function api(url, body) {
        return fetch(url, {
            method: body ? 'POST' : 'GET',
            credentials: 'same-origin',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() },
            body: body ? JSON.stringify(body) : undefined,
        }).then(function (r) {
            if (r.status === 204) return null;
            return r.json().then(function (j) {
                if (!r.ok) throw new Error((j.errors && j.errors[0] && j.errors[0].detail) || 'Request failed (' + r.status + ')');
                return j;
            });
        });
    }
    function copy(text, label) {
        var done = function () { toast('Copied ' + (label || text)); };
        if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(done);
        var a = el('textarea'); a.value = text; document.body.append(a); a.select();
        document.execCommand('copy'); a.remove(); done();
    }

    /* ----- Look ----- */
    var Nova = window.Nova;
    function currentTheme() { return document.documentElement.getAttribute('data-theme'); }
    function setTheme(id) { Nova.theme(id); }

    var overlay = null, lastFocus = null;
    function closeOverlay() {
        if (!overlay) return;
        overlay.remove(); overlay = null;
        if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
    function openOverlay(label, kids) {
        // Redrawing the same dialog must not replay the fade-in or lose where focus came from.
        var redraw = !!overlay && overlay.firstChild.getAttribute('aria-label') === label, from = lastFocus;
        closeOverlay();
        lastFocus = redraw ? from : document.activeElement;
        overlay = el('div', { class: 'nv-overlay', onmousedown: function (e) { if (e.target === overlay) closeOverlay(); } },
            el('div', { class: 'nv-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, kids));
        if (redraw) overlay.firstChild.style.animation = 'none';
        document.body.append(overlay);
    }
    function segmented(label, key, options) {
        return el('div', { class: 'nv-field' }, [el('span', {}, label), el('div', { class: 'nv-seg', role: 'group', 'aria-label': label }, options.map(function (o) {
            return el('button', { type: 'button', 'aria-pressed': String(Nova.prefs[key] === o[0]),
                onclick: function () { Nova.set(key, o[0]); appearance(tab); } }, o[1]);
        }))]);
    }
    function onOff(label, key, before) {
        return el('div', { class: 'nv-field' }, [el('span', {}, label), el('button', { type: 'button', class: 'nv-switch', role: 'switch',
            'aria-checked': String(!!Nova.prefs[key]), 'aria-label': label,
            onclick: function () { var v = !Nova.prefs[key]; if (before) before(v); Nova.set(key, v); appearance(tab); } }, el('i'))]);
    }
    var tab = 'Themes';
    function appearance(which) {
        tab = which || tab;
        var scrolled = overlay && overlay.querySelector('.nv-body'), top = scrolled ? scrolled.scrollTop : 0;
        var body;
        if (tab === 'Themes') {
            body = [el('div', { class: 'nv-themes' }, THEMES.map(function (t) {
                var sw = el('div', { class: 'nv-swatch' }, [el('i'), el('div', {}, [el('i'), el('i')])]);
                sw.style.background = t.bg;
                sw.firstChild.style.background = t.surface;
                var bars = sw.lastChild.children;
                bars[0].style.cssText = 'height:20px;background:' + t.surface;
                bars[1].style.cssText = 'height:12px;width:55%;margin-top:8px;background:' + t.accent;
                return el('button', { type: 'button', class: 'nv-theme', title: t.blurb, 'aria-pressed': String(t.id === currentTheme()),
                    onclick: function () { setTheme(t.id); appearance(); } }, [sw, el('b', {}, t.name)]);
            }))];
        } else if (tab === 'Style') {
            var picker = el('input', { type: 'color', value: Nova.prefs.accent || '#34d399', 'aria-label': 'Accent colour' });
            picker.addEventListener('change', function () { Nova.set('accent', picker.value); appearance(); });
            body = [
                el('div', { class: 'nv-field' }, [el('span', {}, 'Accent colour'), el('div', { class: 'nv-inline' }, [picker,
                    el('button', { type: 'button', class: 'nv-btn', onclick: function () { Nova.set('accent', ''); appearance(); } }, 'Theme colour')])]),
                segmented('Background', 'bg', [['none', 'Plain'], ['aurora', 'Aurora'], ['grid', 'Grid'], ['dots', 'Dots']]),
                segmented('Cards', 'cards', [['solid', 'Solid'], ['glass', 'Glass']]),
                segmented('Corners', 'corners', [['sharp', 'Sharp'], ['rounded', 'Rounded'], ['soft', 'Soft']]),
                segmented('Text size', 'text', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']]),
                segmented('Spacing', 'density', [['comfortable', 'Comfortable'], ['compact', 'Compact']]),
            ];
        } else {
            var code = el('textarea', { rows: '3', class: 'nv-code', placeholder: 'Paste a settings code here, then press Import', 'aria-label': 'Settings code' });
            body = [
                onOff('Follow system light or dark', 'system'),
                segmented('Animations', 'motion', [['on', 'On'], ['off', 'Off']]),
                segmented('Server list', 'view', [['grid', 'Cards'], ['list', 'Rows']]),
                onOff('Alert me when a server changes state', 'alerts', function (v) {
                    if (v && window.Notification && Notification.permission === 'default') Notification.requestPermission();
                }),
                onOff('Show sidebar (Ctrl+B)', 'sidebar'),
                code,
                el('div', { class: 'nv-inline' }, [
                    el('button', { type: 'button', class: 'nv-btn', onclick: function () { copy(Nova.exportSettings(), 'settings code'); } }, 'Copy my settings'),
                    el('button', { type: 'button', class: 'nv-btn', onclick: function () {
                        try { Nova.importSettings(code.value); toast('Settings imported'); appearance(); } catch (e) { toast('That settings code is not valid.'); }
                    } }, 'Import'),
                    el('button', { type: 'button', class: 'nv-btn', onclick: function () { Nova.reset(); appearance(); toast('Back to panel defaults'); } }, 'Reset everything'),
                ]),
            ];
        }
        openOverlay('Appearance', [
            el('h2', {}, 'Appearance'),
            el('div', { class: 'nv-tabs', role: 'tablist' }, ['Themes', 'Style', 'Behaviour'].map(function (n) {
                return el('button', { type: 'button', role: 'tab', 'aria-selected': String(n === tab), onclick: function () { appearance(n); } }, n);
            })),
            el('div', { class: 'nv-body' }, body),
            el('div', { class: 'nv-actions' }, el('button', { type: 'button', class: 'nv-btn', onclick: closeOverlay }, 'Done')),
        ]);
        overlay.querySelector('.nv-body').scrollTop = top;
    }
    function shortcuts() {
        var rows = [['Ctrl / Cmd + K', 'Quick actions'], ['Ctrl / Cmd + B', 'Show or hide sidebar'], ['/', 'Search servers'], ['g then d', 'Dashboard'],
            ['g then a', 'Account'], ['t', 'Next theme'], ['?', 'This list'], ['Esc', 'Close or leave focus mode']];
        openOverlay('Keyboard shortcuts', [el('h2', {}, 'Keyboard shortcuts'), el('ul', { class: 'nv-list' }, rows.map(function (r) {
            return el('li', {}, [el('span', {}, r[1]), el('small', {}, r[0])]);
        }))]);
    }

    /* ----- Servers ----- */
    function pins() { return store('nova:pins:' + (user && user.uuid)) || []; }
    function togglePin(id) {
        var p = pins(), i = p.indexOf(id);
        i < 0 ? p.push(id) : p.splice(i, 1);
        store('nova:pins:' + user.uuid, p);
        renderServers(); decorate();
    }
    function sorted() {
        var p = pins();
        return servers.slice().sort(function (a, b) { return (p.indexOf(b.identifier) > -1) - (p.indexOf(a.identifier) > -1); });
    }
    function address(s) {
        var list = s.relationships.allocations.data.map(function (x) { return x.attributes; });
        var d = list.filter(function (x) { return x.is_default; })[0] || list[0];
        return d ? (d.ip_alias || d.ip) + ':' + d.port : '';
    }
    function power(s, signal) {
        if (signal !== 'start' && !window.confirm((signal === 'stop' ? 'Stop ' : 'Restart ') + s.name + '? Players will be disconnected.')) return;
        api('/api/client/servers/' + s.identifier + '/power', { signal: signal })
            .then(function () { toast('Sent ' + signal + ' to ' + s.name); setTimeout(poll, 1500); })
            .catch(function (e) { toast(e.message); });
    }
    function powerAll(signal) {
        if (!window.confirm((signal === 'start' ? 'Start' : 'Stop') + ' all ' + servers.length + ' servers?')) return;
        Promise.all(servers.map(function (s) {
            return api('/api/client/servers/' + s.identifier + '/power', { signal: signal }).then(function () { return 0; }, function () { return 1; });
        })).then(function (r) {
            var failed = r.reduce(function (a, b) { return a + b; }, 0);
            toast(failed ? failed + ' server(s) did not accept the request' : 'Sent ' + signal + ' to all servers');
            setTimeout(poll, 1500);
        });
    }
    var railList = null;
    function renderServers() {
        if (!railList) return;
        var p = pins();
        railList.replaceChildren(el('div', { class: 'nv-head' }, servers.length ? 'Your servers' : ''));
        sorted().forEach(function (s) {
            var on = p.indexOf(s.identifier) > -1;
            railList.append(el('div', { class: 'nv-row' }, [
                el('a', { class: 'nv-item', href: '/server/' + s.identifier }, [el('i', { class: 'nv-dot', 'data-s': states[s.identifier] || '' }), el('span', {}, s.name)]),
                el('button', { type: 'button', class: 'nv-pin', 'aria-pressed': String(on), 'aria-label': (on ? 'Unpin ' : 'Pin ') + s.name,
                    onclick: function () { togglePin(s.identifier); } }, on ? '★' : '☆'),
            ]));
        });
    }
    function alertState(name, state) {
        var msg = name + (state === 'running' ? ' is online' : ' went offline');
        toast(msg);
        if (window.Notification && Notification.permission === 'granted') new Notification('NovaPanel', { body: msg });
    }
    function poll() {
        if (document.hidden && !Nova.prefs.alerts) return;
        servers.slice(0, 20).forEach(function (s) {
            api('/api/client/servers/' + s.identifier + '/resources').then(function (r) {
                var now = r.attributes.current_state, was = states[s.identifier];
                if (was !== now) {
                    states[s.identifier] = now; renderServers(); filterCards();
                    if (was && Nova.prefs.alerts && (now === 'running' || now === 'offline')) alertState(s.name, now);
                }
            }).catch(function () {});
        });
    }

    /* ----- Command palette ----- */
    function commands() {
        var out = [];
        sorted().forEach(function (s) {
            var go = function (path) { return function () { location.href = '/server/' + s.identifier + path; }; };
            out.push({ t: 'Open ' + s.name, h: 'Console', run: go('') });
            out.push({ t: s.name + ': files', h: 'Files', run: go('/files') });
            out.push({ t: s.name + ': backups', h: 'Backups', run: go('/backups') });
            ['start', 'restart', 'stop'].forEach(function (sig) {
                out.push({ t: sig[0].toUpperCase() + sig.slice(1) + ' ' + s.name, h: 'Power', run: function () { power(s, sig); } });
            });
            if (address(s)) out.push({ t: 'Copy address of ' + s.name, h: address(s), run: function () { copy(address(s)); } });
        });
        out.push({ t: 'All servers', h: 'Page', run: function () { location.href = '/'; } });
        out.push({ t: 'Account settings', h: 'Page', run: function () { location.href = '/account'; } });
        if (user.root_admin) out.push({ t: 'Admin area', h: 'Page', run: function () { location.href = '/admin'; } });
        out.push({ t: 'Change appearance', h: 'Theme', run: function () { appearance('Themes'); } });
        out.push({ t: 'Keyboard shortcuts', h: '?', run: shortcuts });
        out.push({ t: 'Show or hide sidebar', h: 'View', run: toggleSidebar });
        if (servers.length > 1) ['start', 'stop'].forEach(function (sig) {
            out.push({ t: (sig === 'start' ? 'Start' : 'Stop') + ' all servers', h: 'Power', run: function () { powerAll(sig); } });
        });
        THEMES.forEach(function (t) { out.push({ t: 'Theme: ' + t.name, h: t.mode, run: function () { setTheme(t.id); } }); });
        return out;
    }
    function palette() {
        var all = commands(), shown = [], at = 0;
        var input = el('input', { type: 'text', placeholder: 'Search servers and actions', 'aria-label': 'Search servers and actions' });
        var list = el('ul', { class: 'nv-list', role: 'listbox' });
        function run(c) { closeOverlay(); c.run(); }
        function draw() {
            var words = input.value.toLowerCase().split(/\s+/);
            shown = all.filter(function (c) { return words.every(function (w) { return (c.t + ' ' + c.h).toLowerCase().indexOf(w) > -1; }); }).slice(0, 40);
            at = Math.max(0, Math.min(at, shown.length - 1));
            list.replaceChildren.apply(list, shown.length ? shown.map(function (c, i) {
                return el('li', { role: 'option', 'aria-selected': String(i === at), onclick: function () { run(c); } }, [el('span', {}, c.t), el('small', {}, c.h)]);
            }) : [el('li', {}, 'No matches. Try a server name or "theme".')]);
            var sel = list.querySelector('[aria-selected="true"]');
            if (sel) sel.scrollIntoView({ block: 'nearest' });
        }
        input.addEventListener('input', function () { at = 0; draw(); });
        input.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at += e.key === 'ArrowDown' ? 1 : -1; draw(); }
            else if (e.key === 'Enter' && shown[at]) { e.preventDefault(); run(shown[at]); }
        });
        openOverlay('Command palette', [input, list]);
        draw(); input.focus();
    }
    function toggleSidebar() { Nova.set('sidebar', !Nova.prefs.sidebar); window.dispatchEvent(new Event('resize')); }
    function nextTheme() {
        var i = THEMES.map(function (t) { return t.id; }).indexOf(currentTheme()), t = THEMES[(i + 1) % THEMES.length];
        setTheme(t.id); toast(t.name);
    }
    var goKey = 0;
    document.addEventListener('keydown', function (e) {
        if (!user) return;
        var mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
        if (mod && key === 'k') { e.preventDefault(); e.stopPropagation(); overlay ? closeOverlay() : palette(); return; }
        if (e.key === 'Escape') { if (overlay) closeOverlay(); else setFocus(false); return; }
        // Single-key shortcuts must never fire while someone is typing (console, forms, file editor).
        var t = e.target;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || (t.closest && t.closest('.ace_editor, .cm-editor, .CodeMirror, .terminal')))) return;
        if (mod && key === 'b') { e.preventDefault(); toggleSidebar(); return; }
        if (mod || e.altKey || overlay) return;
        if (goKey && Date.now() - goKey < 1200 && (key === 'd' || key === 'a')) { location.href = key === 'd' ? '/' : '/account'; return; }
        goKey = key === 'g' ? Date.now() : 0;
        if (e.key === '?') shortcuts();
        else if (key === 't') nextTheme();
        else if (e.key === '/') { var box = document.querySelector('.nv-tools input'); if (box) { e.preventDefault(); box.focus(); } }
    }, true);

    /* ----- Console dock: quick commands + focus mode ----- */
    var dock = null, dockFor = null;
    function setFocus(on) {
        if (document.body.classList.contains('nv-focus') === on) return;
        document.body.classList.toggle('nv-focus', on);
        window.dispatchEvent(new Event('resize')); // lets xterm refit
        if (dockFor) buildDock(dockFor);
    }
    function buildDock(id) {
        if (dock) dock.remove();
        var key = 'nova:cmds:' + id;
        var cmds = store(key) || ['list', 'save-all', 'say Server restarting soon'];
        var send = function (c) {
            api('/api/client/servers/' + id + '/command', { command: c })
                .then(function () { toast('Sent: ' + c); }).catch(function (e) { toast(e.message); });
        };
        dock = el('div', { class: 'nv-dock' }, cmds.map(function (c) {
            return el('button', { type: 'button', class: 'nv-btn', title: 'Send to console. Right-click to remove.',
                onclick: function () { send(c); },
                oncontextmenu: function (e) { e.preventDefault(); store(key, cmds.filter(function (x) { return x !== c; })); buildDock(id); } }, c);
        }));
        var presets = el('select', { class: 'nv-btn', 'aria-label': 'Run a preset command' }, [['', 'Presets'], ['list', 'Who is online'], ['save-all', 'Save world'],
            ['time set day', 'Set day'], ['time set night', 'Set night'], ['weather clear', 'Clear weather'], ['difficulty peaceful', 'Peaceful'],
            ['difficulty normal', 'Normal difficulty'], ['whitelist on', 'Whitelist on'], ['whitelist off', 'Whitelist off'], ['tps', 'Show TPS (Paper)']
        ].map(function (p) { return el('option', { value: p[0] }, p[1]); }));
        presets.addEventListener('change', function () { if (presets.value) send(presets.value); presets.value = ''; });
        dock.append(
            presets,
            el('button', { type: 'button', class: 'nv-btn', onclick: function () {
                var c = (window.prompt('Command to save as a button (without the leading /)') || '').trim();
                if (c) { store(key, cmds.concat(c)); buildDock(id); }
            } }, '+ Add command'),
            el('span', { class: 'nv-spacer' }),
            el('button', { type: 'button', class: 'nv-btn', 'aria-pressed': String(document.body.classList.contains('nv-focus')),
                onclick: function () { setFocus(!document.body.classList.contains('nv-focus')); } }, 'Focus console')
        );
        document.body.append(dock);
    }
    function syncDock() {
        var m = location.pathname.match(/^\/server\/([^/]+)\/?$/);
        var id = m && document.querySelector('.terminal') ? m[1] : null;
        if (id === dockFor) return;
        dockFor = id;
        if (dock) { dock.remove(); dock = null; }
        if (id) buildDock(id); else setFocus(false);
    }

    /* ----- Block meters + pinned card order ----- */
    var UNIT = { bytes: 1, kib: 1024, mib: 1048576, gib: 1073741824, tib: 1099511627776, '%': 1 };
    function quantity(text) {
        var m = /([\d.]+)\s*(Bytes|KiB|MiB|GiB|TiB|%)/i.exec(text || '');
        return m ? parseFloat(m[1]) * UNIT[m[2].toLowerCase()] : null;
    }
    function meter(node, used, limit) {
        var u = quantity(used), l = quantity(limit);
        if (u === null || !l) { node.classList.remove('nv-meter'); return; }
        var r = Math.min(1, u / l), v = (Math.ceil(r * 10) / 10).toFixed(1);
        node.classList.add('nv-meter');
        if (node.style.getPropertyValue('--use') !== v) node.style.setProperty('--use', v);
        node.toggleAttribute('data-hot', r >= 0.9);
    }
    function decorate() {
        var p = pins();
        document.querySelectorAll('a[class*="ServerRow__StatusIndicatorBox"]').forEach(function (card) {
            var order = p.indexOf((card.getAttribute('href') || '').split('/').pop()) > -1 ? '-1' : '0';
            if (card.style.order !== order) card.style.order = order;
            card.querySelectorAll(':scope > div:nth-child(3) > div').forEach(function (cell) {
                var ps = cell.querySelectorAll('p');
                if (ps.length === 2) meter(cell, ps[0].textContent, ps[1].textContent);
            });
        });
        document.querySelectorAll('p.font-header + div.truncate').forEach(function (value) {
            var box = value.parentElement.parentElement, parts = value.textContent.split('/');
            box.classList.add('nv-stat');
            if (parts.length === 2) meter(box, parts[0], parts[1]);
        });
        if (user) { syncDock(); dashboard(); }
        if (document.querySelector('[class*="LoginFormContainer__Container"]') && !document.querySelector('.nv-terrain')) drawTerrain(true);
    }

    /* ----- Dashboard search and status filter ----- */
    var filter = { q: '', state: 'all' };
    function cards() { return document.querySelectorAll('a[class*="ServerRow__StatusIndicatorBox"]'); }
    function filterCards() {
        var list = cards(), count = { all: list.length, running: 0, offline: 0 };
        list.forEach(function (card) {
            var state = states[(card.getAttribute('href') || '').split('/').pop()];
            var group = state === 'running' ? 'running' : 'offline';
            count[group]++;
            var show = (filter.state === 'all' || group === filter.state) && card.textContent.toLowerCase().indexOf(filter.q) > -1;
            card.classList.toggle('nv-hidden', !show);
        });
        document.querySelectorAll('.nv-tools [data-f]').forEach(function (b) {
            var label = { all: 'All', running: 'Online', offline: 'Offline' }[b.getAttribute('data-f')] + ' ' + count[b.getAttribute('data-f')];
            if (b.textContent !== label) b.textContent = label;
            b.setAttribute('aria-pressed', String(filter.state === b.getAttribute('data-f')));
        });
    }
    function dashboard() {
        var first = cards()[0], bar = document.querySelector('.nv-tools');
        if (!first) { if (bar) bar.remove(); return; }
        if (bar && bar.parentElement === first.parentElement) return;
        if (bar) bar.remove();
        var input = el('input', { type: 'search', placeholder: 'Search servers  ( / )', 'aria-label': 'Search servers', value: filter.q });
        input.addEventListener('input', function () { filter.q = input.value.toLowerCase(); filterCards(); });
        first.parentElement.insertBefore(el('div', { class: 'nv-tools' }, [input].concat(['all', 'running', 'offline'].map(function (f) {
            return el('button', { type: 'button', class: 'nv-btn', 'data-f': f, onclick: function () { filter.state = f; filterCards(); } });
        }))), first);
        filterCards();
    }

    /* Blocky hills behind the sign-in form, coloured by the theme. */
    function drawTerrain(create) {
        var old = document.querySelector('.nv-terrain');
        if (!old && !create) return;
        if (old) return; // fills are CSS variables, so a theme change needs no redraw
        var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('class', 'nv-terrain'); svg.setAttribute('viewBox', '0 0 480 100');
        svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
        [[0.22, 5.1, 2.0, 46], [0.55, 3.3, 0.4, 66], [1, 4.2, 4.1, 82]].forEach(function (layer) {
            var d = 'M0 100';
            for (var x = 0; x < 48; x++) {
                var y = Math.round((layer[3] + Math.sin(x / layer[1] + layer[2]) * 14 + Math.sin(x / 2.1 + layer[2]) * 5) / 6) * 6;
                d += 'V' + y + 'H' + (x + 1) * 10;
            }
            var path = document.createElementNS(ns, 'path');
            path.setAttribute('d', d + 'V100Z');
            path.style.fill = 'rgb(var(--a))'; path.style.opacity = String(layer[0] * 0.32);
            svg.append(path);
        });
        document.body.append(svg);
    }

    function start() {
        var queued = false;
        new MutationObserver(function () {
            if (queued) return;
            queued = true;
            requestAnimationFrame(function () { queued = false; decorate(); });
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
        decorate();
        if (!user) return;
        railList = el('nav', { class: 'nv-servers', 'aria-label': 'Your servers' });
        document.body.append(el('button', { type: 'button', class: 'nv-show', 'aria-label': 'Show sidebar', onclick: toggleSidebar }, '☰'));
        document.body.append(railList, el('div', { class: 'nv-foot' }, [
            el('button', { type: 'button', class: 'nv-item', onclick: palette }, [el('span', {}, 'Quick actions'), el('kbd', {}, /Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K')]),
            el('button', { type: 'button', class: 'nv-item', onclick: function () { appearance('Themes'); } }, el('span', {}, 'Appearance')),
        ]));
        api('/api/client?per_page=100').then(function (r) {
            servers = r.data.map(function (d) { return d.attributes; });
            renderServers(); poll(); setInterval(poll, 20000);
        }).catch(function () {});
    }
    start();
})();
