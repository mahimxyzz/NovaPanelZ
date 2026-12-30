/* Overview dashboard, command bar, log viewer and player tools. */
(function () {
    'use strict';
    const LINKS = [
        ['YouTube', 'https://www.youtube.com/@mahimxyz', 'yt', 'M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.2 3.6z'],
        ['Discord', 'https://discord.gg/5tKr4ECx9j', 'dc', 'M20.3 4.4A19.8 19.8 0 0 0 15.4 2.9l-.6 1.3a18.3 18.3 0 0 0-5.5 0l-.6-1.3a19.7 19.7 0 0 0-4.9 1.5C.5 9 -.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2.1a13 13 0 0 1-1.9-.9l.4-.3a14.2 14.2 0 0 0 12.2 0l.4.3c-.6.4-1.2.7-1.9.9l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.6-13.7zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z'],
    ];
    const social = () => { const n = document.createElement('div'); n.className = 'np-social';
        for (const [text, href, c, d] of LINKS) {
            const link = Object.assign(document.createElement('a'), { href, className: c, target: '_blank', rel: 'noopener noreferrer' });
            link.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="' + d + '"/></svg><span>' + text + '</span>';
            n.append(link);
        }
        return n; };
    // The login page is a prebuilt bundle, so the sign-up link is added under its form.
    function signupLink() {
        const form = location.pathname === '/auth/login' && document.querySelector('#app form');
        const old = document.querySelector('.np-signup');
        if (!form) { if (old) old.remove(); return; }
        if (old) return;
        const p = Object.assign(document.createElement('p'), { className: 'np-signup', textContent: 'New here? ' });
        p.append(Object.assign(document.createElement('a'), { href: '/auth/register', textContent: 'Create an account' }));
        form.after(p);
    }
    if (!window.PterodactylUser) {
        const n = social(); n.classList.add('np-float'); document.body.append(n);
        if (window.SiteConfiguration && window.SiteConfiguration.registration) {
            new MutationObserver(signupLink).observe(document.body, { childList: true, subtree: true });
            signupLink();
        }
        return;
    }
    const h = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
    const btn = (text, onclick) => h('button', { type: 'button', className: 'nv-btn', textContent: text, onclick });
    const token = () => decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/) || [])[1] || '');
    async function call(url, body) {
        const r = await fetch('/api/client' + url, { method: body ? 'POST' : 'GET', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token() }, body: body && JSON.stringify(body) });
        if (!r.ok) throw new Error('Request failed (' + r.status + ')');
        return r;
    }

    const note = (m) => { const n = h('div', { className: 'nv-toast', textContent: m }); document.body.append(n); setTimeout(() => n.remove(), 3000); };
    const attempt = (p, ok) => p.then(() => note(ok)).catch((e) => note(e.message));
    const power = (id, signal) => call('/servers/' + id + '/power', { signal });
    const hour = new Date().getHours();
    const hero = h('div', { className: 'np-panel np-hero' }, h('h2', { textContent: (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening') + ', ' + window.PterodactylUser.username }),
        h('small', { textContent: 'Follow MahimXYZ for updates and join the Discord for help.' }), social());
    const dash = h('div', { className: 'np-dash' }, hero);

    const COMMANDS = ['list', 'say ', 'save-all', 'stop', 'op ', 'deop ', 'kick ', 'ban ', 'pardon ', 'whitelist add ', 'whitelist remove ',
        'gamemode survival ', 'gamemode creative ', 'time set day', 'weather clear', 'tp ', 'give ', 'difficulty ', 'gamerule keepInventory true'];
    document.body.append(h('datalist', { id: 'np-commands' }, ...COMMANDS.map((c) => h('option', { value: c }))));

    let win, timer;
    const close = () => { clearInterval(timer); if (win) win.remove(); win = null; };
    function logs(id, send) {
        close();
        let text = '';
        const pre = h('pre', { className: 'np-log' });
        const find = h('input', { className: 'np-cmd', placeholder: 'Filter lines', oninput: () => draw() });
        const level = h('select', { className: 'nv-btn', onchange: () => draw() }, ...['All', 'Warnings', 'Errors'].map((t) => h('option', { textContent: t })));
        const players = h('div', { className: 'np-bar' });
        function draw() {
            const bottom = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 40;
            const lines = text.split('\n').slice(-1500).map((l) => [l, /ERROR|FATAL|Exception/.test(l) ? 'e' : /WARN/.test(l) ? 'w' : ''])
                .filter(([l, c]) => l.toLowerCase().includes(find.value.toLowerCase()) && (level.value === 'All' || c === 'e' || (c === 'w' && level.value === 'Warnings')));
            pre.replaceChildren(...lines.map(([l, c]) => h('div', { className: c, textContent: l })));
            if (bottom) pre.scrollTop = pre.scrollHeight;
        }
        async function load() {
            try { text = await (await call('/servers/' + id + '/files/contents?file=' + encodeURIComponent('/logs/latest.log'))).text(); }
            catch (e) { text = 'No log yet. Start the server first. ' + e.message; }
            // Anchored to the log prefix so chat messages cannot fake a join.
            const on = new Set();
            for (const m of text.matchAll(/^\[[^\]]*\](?: \[[^\]]*\])?: (\w{1,16}) (joined|left) the game\r?$/gm)) on[m[2] === 'joined' ? 'add' : 'delete'](m[1]);
            players.replaceChildren(h('b', { textContent: 'Players online: ' + on.size }), ...[...on].map((p) => h('span', { className: 'np-bar' }, p,
                ...['kick', 'op', 'ban'].map((a) => btn(a, () => { if (confirm(a + ' ' + p + '?')) send(a + ' ' + p); })))));
            draw();
        }
        win = h('div', { className: 'np-win' }, h('div', { className: 'np-bar' }, find, level, btn('Download', () => {
            const a = h('a', { href: URL.createObjectURL(new Blob([text])), download: 'latest.log' }); a.click(); URL.revokeObjectURL(a.href);
        }), btn('Close', close)), players, pre);
        document.body.append(win);
        load(); timer = setInterval(load, 4000);
    }

    async function dailyRestart(id) {
        const hour = prompt('Restart every day at which hour? (0-23, server time)', '4');
        if (hour === null || !/^([01]?\d|2[0-3])$/.test(hour.trim())) return;
        try {
            const base = '/servers/' + id + '/schedules';
            const made = await (await call(base, { name: 'Daily restart', minute: '0', hour: hour.trim(), only_when_online: true })).json();
            const tasks = base + '/' + made.attributes.id + '/tasks';
            await call(tasks, { action: 'command', payload: 'say Server restarts in 1 minute', time_offset: 0 });
            await call(tasks, { action: 'power', payload: 'restart', time_offset: 60 });
            alert('Daily restart added. Edit or remove it under Schedules.');
        } catch (e) { alert(e.message); }
    }
    function graph(id) {
        close();
        const points = [];
        const label = h('b', { textContent: 'Loading…' });
        const canvas = h('canvas', { width: 900, height: 300, className: 'np-log' });
        async function load() {
            try {
                const a = (await (await call('/servers/' + id + '/resources')).json()).attributes;
                points.push([a.resources.cpu_absolute, a.resources.memory_bytes / 1048576]);
                if (points.length > 120) points.shift();
                const c = canvas.getContext('2d');
                c.clearRect(0, 0, 900, 300);
                ['#cfae70', '#6fc3df'].forEach((colour, k) => {
                    const max = Math.max(k ? 512 : 100, ...points.map((p) => p[k]));
                    c.strokeStyle = colour; c.lineWidth = 2; c.beginPath();
                    points.forEach((p, i) => c.lineTo(i * (900 / 119), 295 - (p[k] / max) * 285));
                    c.stroke();
                });
                const last = points[points.length - 1];
                label.textContent = 'CPU ' + Math.round(last[0]) + '% (gold) · Memory ' + Math.round(last[1]) + ' MB (blue)';
            } catch (e) { label.textContent = e.message; }
        }
        win = h('div', { className: 'np-win' }, h('div', { className: 'np-bar' }, label, btn('Close', close)), canvas);
        document.body.append(win);
        load(); timer = setInterval(load, 3000);
    }

    const read = async (id, file) => (await call('/servers/' + id + '/files/contents?file=' + encodeURIComponent(file))).text();
    const field = (placeholder, value = '') => h('input', { className: 'np-cmd', placeholder, value });
    function tools(id, send) {
        close();
        const body = h('div', { className: 'np-scroll' });
        const tabs = {
            async Settings() {
                const text = await read(id, '/server.properties');
                const inputs = {};
                const keys = ['motd', 'max-players', 'difficulty', 'gamemode', 'pvp', 'online-mode', 'white-list', 'view-distance', 'simulation-distance', 'spawn-protection', 'allow-flight'];
                body.replaceChildren(...keys.map((k) => h('label', { className: 'np-bar np-row' }, h('span', { className: 'np-name', textContent: k }),
                    (inputs[k] = field('default', (text.match(new RegExp('^' + k + '=(.*)$', 'm')) || [])[1] || '')))),
                    btn('Save (restart to apply)', () => {
                        let out = text;
                        for (const [k, i] of Object.entries(inputs)) {
                            const re = new RegExp('^' + k + '=.*$', 'm'), line = k + '=' + i.value;
                            if (re.test(out)) out = out.replace(re, () => line); else if (i.value) out += '\n' + line;
                        }
                        attempt(fetch('/api/client/servers/' + id + '/files/write?file=%2Fserver.properties', { method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-CSRF-Token': token() }, body: out })
                            .then((r) => { if (!r.ok) throw new Error('Save failed'); }), 'Saved');
                    }));
            },
            Plugins() {
                const q = field('Search Modrinth plugins'), ver = field('Minecraft version, e.g. 1.21.4'), out = h('div', {});
                const get = async (path) => (await fetch('https://api.modrinth.com/v2' + path)).json();
                async function install(p) {
                    let path = '/project/' + p.project_id + '/version?loaders=' + encodeURIComponent('["paper","spigot","bukkit"]');
                    if (ver.value) path += '&game_versions=' + encodeURIComponent(JSON.stringify([ver.value.trim()]));
                    const v = (await get(path))[0];
                    if (!v) throw new Error('No compatible version found');
                    const file = v.files.find((f) => f.primary) || v.files[0];
                    if (!confirm('Install ' + file.filename + ' into /plugins?')) throw new Error('Cancelled');
                    await call('/servers/' + id + '/files/pull', { url: file.url, directory: '/plugins', filename: file.filename });
                }
                const search = async () => {
                    const r = await get('/search?limit=15&facets=' + encodeURIComponent('[["project_type:plugin"]]') + '&query=' + encodeURIComponent(q.value));
                    out.replaceChildren(...r.hits.map((p) => h('div', { className: 'np-bar np-row' }, h('span', { className: 'np-name', textContent: p.title + ': ' + p.description }),
                        btn('Install', () => attempt(install(p), 'Installed. Restart the server.')))));
                };
                q.onkeydown = (e) => { if (e.key === 'Enter') search().catch((x) => note(x.message)); };
                body.replaceChildren(h('div', { className: 'np-bar' }, q, ver), h('small', { textContent: 'Press Enter to search. For Paper, Spigot and Bukkit servers.' }), out);
            },
            World() {
                const name = field('Player name');
                const cmd = (label, c) => btn(label, () => { send(c); note('Sent: ' + c); });
                const forPlayer = (label, c) => btn(label, () => {
                    const n = name.value.trim();
                    if (!/^\w{1,16}$/.test(n)) return note('Enter a valid player name');
                    send(c + ' ' + n); note('Sent: ' + c + ' ' + n);
                });
                body.replaceChildren(h('b', { textContent: 'Time and weather' }), h('div', { className: 'np-bar' }, cmd('Day', 'time set day'), cmd('Night', 'time set night'), cmd('Clear', 'weather clear'), cmd('Rain', 'weather rain'), cmd('Save world', 'save-all')),
                    h('b', { textContent: 'Game rules' }), h('div', { className: 'np-bar' }, cmd('Keep inventory on', 'gamerule keepInventory true'), cmd('Keep inventory off', 'gamerule keepInventory false'), cmd('Peaceful', 'difficulty peaceful'), cmd('Hard', 'difficulty hard')),
                    h('b', { textContent: 'Player actions' }), name, h('div', { className: 'np-bar' }, forPlayer('Whitelist', 'whitelist add'), forPlayer('Op', 'op'), forPlayer('Deop', 'deop'), forPlayer('Unban', 'pardon')));
            },
            async Lists() {
                const parts = await Promise.all([['Operators', 'ops'], ['Whitelist', 'whitelist'], ['Banned', 'banned-players']].map(async ([title, f]) => {
                    let names = [];
                    try { names = JSON.parse(await read(id, '/' + f + '.json')).map((x) => x.name); } catch {}
                    return h('div', { className: 'np-panel' }, h('b', { textContent: title + ' (' + names.length + ')' }), h('small', { textContent: names.join(', ') || 'None found' }));
                }));
                body.replaceChildren(...parts);
            },
            Automation() {
                const time = field('', '04:00'); time.type = 'time';
                async function daily(action) {
                    const [hour, minute] = time.value.split(':');
                    const made = await (await call('/servers/' + id + '/schedules', { name: 'Daily ' + action, minute, hour, day_of_month: '*', month: '*', day_of_week: '*', is_active: true, only_when_online: action === 'restart' })).json();
                    const base = '/servers/' + id + '/schedules/' + made.attributes.id + '/tasks';
                    if (action === 'restart') {
                        await call(base, { action: 'command', payload: 'say Restarting in 60 seconds', time_offset: 0 });
                        await call(base, { action: 'power', payload: 'restart', time_offset: 60 });
                    } else await call(base, { action: 'backup', payload: '', time_offset: 0 });
                }
                body.replaceChildren(h('b', { textContent: 'Run every day at (panel server time)' }), time,
                    btn('Add daily restart', () => attempt(daily('restart'), 'Schedule added')), btn('Add daily backup', () => attempt(daily('backup'), 'Schedule added')),
                    h('b', { textContent: 'Restart now with a warning' }),
                    btn('Restart in 1 minute', () => { send('say Restarting in 60 seconds'); note('Keep this tab open'); setTimeout(() => attempt(power(id, 'restart'), 'Restarting'), 60000); }));
            },
            Notes() {
                const key = 'nova:note:' + id, area = h('textarea', { className: 'np-log', placeholder: 'Notes saved in this browser only' });
                try { area.value = localStorage.getItem(key) || ''; } catch {}
                area.oninput = () => { try { localStorage.setItem(key, area.value); } catch {} };
                body.replaceChildren(area);
            },
        };
        const open = (name) => { body.textContent = 'Loading…'; Promise.resolve(tabs[name]()).catch((e) => { body.textContent = e.message; }); };
        win = h('div', { className: 'np-win' }, h('div', { className: 'np-bar' }, ...Object.keys(tabs).map((n) => btn(n, () => open(n))), btn('Close', close)), body);
        document.body.append(win);
        open('Settings');
    }

    function enhance() {
        const card = document.querySelector('a[class*="ServerRow__StatusIndicatorBox"]');
        if (location.pathname === '/' && card && dash.parentElement !== card.parentElement) { card.parentElement.prepend(dash); }
        const m = location.pathname.match(/^\/server\/([^/]+)\/?$/);
        if (!m) { if (win) close(); return; }
        const dock = document.querySelector('.nv-dock');
        if (!dock || dock.querySelector('.np-cmd')) return;
        const id = m[1], past = [];
        let at = 0;
        const send = (command) => call('/servers/' + id + '/command', { command }).catch((e) => alert(e.message));
        const input = h('input', { className: 'np-cmd', placeholder: 'Command (suggestions + ↑ history)', onkeydown: (e) => {
            if (e.key === 'Enter' && input.value.trim()) { past.push(input.value); at = past.length; send(input.value.trim()); input.value = ''; }
            else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && past.length) {
                e.preventDefault(); at = Math.max(0, Math.min(past.length, at + (e.key === 'ArrowUp' ? -1 : 1))); input.value = past[at] || '';
            }
        } });
        input.setAttribute('list', 'np-commands');
        dock.prepend(input, btn('Logs & players', () => logs(id, send)), btn('Server tools', () => tools(id, send)), btn('Performance', () => graph(id)),
            btn('Backup now', () => call('/servers/' + id + '/backups', { name: 'Quick backup ' + new Date().toLocaleString() })
                .then(() => alert('Backup started.')).catch((e) => alert(e.message))),
            btn('Daily restart', () => dailyRestart(id)));
    }
    new MutationObserver(enhance).observe(document.body, { childList: true, subtree: true });
    enhance();
})();
