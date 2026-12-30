/* Developer toolkit for Python and Node.js instances: templates, packages, .env, power. */
(function () {
    'use strict';
    const h = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
    const btn = (text, fn) => h('button', { type: 'button', className: 'nv-btn', textContent: text, onclick: () => Promise.resolve(fn()).catch((e) => say(e.message)) });
    const token = () => decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/) || [])[1] || '');
    const status = h('p', {});
    const say = (t) => { status.textContent = t; };
    async function api(url, opts = {}) {
        const r = await fetch('/api/client/servers/' + url, { credentials: 'same-origin', ...opts,
            headers: { Accept: 'application/json', 'X-XSRF-TOKEN': token(), ...opts.headers } });
        if (!r.ok && !(r.status === 404 && !opts.method)) throw new Error('Request failed (' + r.status + ')');
        return r;
    }
    const q = (f) => '?file=' + encodeURIComponent('/' + f);
    const read = async (id, f) => { const r = await api(id + '/files/contents' + q(f)); return r.status === 404 ? '' : r.text(); };
    const write = (id, f, text) => api(id + '/files/write' + q(f), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: text });
    const power = async (id, signal) => { await api(id + '/power', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ signal }) }); say('Sent: ' + signal); };

    const TEMPLATES = {
        python: {
            'Web server': [[], "import os\nfrom http.server import ThreadingHTTPServer, BaseHTTPRequestHandler\n\nclass App(BaseHTTPRequestHandler):\n    def do_GET(self):\n        self.send_response(200)\n        self.end_headers()\n        self.wfile.write(b'Hello from Python')\n\nport = int(os.getenv('PORT', 3000))\nprint('Listening on', port)\nThreadingHTTPServer(('0.0.0.0', port), App).serve_forever()\n"],
            'Flask': [['flask'], "import os\nfrom flask import Flask\n\napp = Flask(__name__)\n\n@app.get('/')\ndef home():\n    return 'Hello from Flask'\n\napp.run(host='0.0.0.0', port=int(os.getenv('PORT', 3000)))\n"],
            'Repeating task': [[], "import time\n\nwhile True:\n    print('Tick', time.strftime('%H:%M:%S'))\n    time.sleep(60)\n"],
        },
        node: {
            'Web server': [[], "import http from 'node:http';\nconst port = process.env.PORT || 3000;\nhttp.createServer((req, res) => res.end('Hello from Node.js'))\n  .listen(port, '0.0.0.0', () => console.log('Listening on', port));\n"],
            'Express': [['express'], "import express from 'express';\nconst app = express();\nconst port = process.env.PORT || 3000;\napp.get('/', (req, res) => res.send('Hello from Express'));\napp.listen(port, '0.0.0.0', () => console.log('Listening on', port));\n"],
            'Repeating task': [[], "setInterval(() => console.log('Tick', new Date().toISOString()), 60000);\n"],
        },
    };

    async function packageJson(id) {
        const text = await read(id, 'package.json');
        const json = text ? JSON.parse(text) : { type: 'module' };
        json.dependencies = json.dependencies || {};
        return json;
    }
    async function listDeps(id, py) {
        if (py) return (await read(id, 'requirements.txt')).split('\n').map((s) => s.trim()).filter(Boolean);
        return Object.entries((await packageJson(id)).dependencies).map(([n, v]) => n + '@' + v);
    }
    async function setDep(id, py, name, remove) {
        if (py) {
            const lines = (await listDeps(id, true)).filter((l) => l !== name);
            if (!remove) lines.push(name);
            return write(id, 'requirements.txt', lines.join('\n') + '\n');
        }
        const json = await packageJson(id);
        const at = name.lastIndexOf('@'), pkg = at > 0 ? name.slice(0, at) : name;
        if (remove) delete json.dependencies[pkg];
        else json.dependencies[pkg] = at > 0 ? name.slice(at + 1) : 'latest';
        return write(id, 'package.json', JSON.stringify(json, null, 2) + '\n');
    }

    async function open(id, py, main) {
        const list = h('div', {}), name = h('input', { placeholder: py ? 'Package, e.g. requests==2.32.3' : 'Package, e.g. axios@1.7.9' });
        const env = h('textarea', { rows: 5, placeholder: 'KEY=value' });
        async function refresh() {
            const deps = await listDeps(id, py);
            list.replaceChildren(...deps.map((d) => btn(d + '  ✕', async () => { await setDep(id, py, d, true); await refresh(); say('Removed. Restart to apply.'); })));
        }
        const templates = Object.entries(TEMPLATES[py ? 'python' : 'node']).map(([label, [deps, code]]) => btn(label, async () => {
            if (!confirm('Replace ' + main + ' with the ' + label + ' template?')) return;
            for (const d of deps) await setDep(id, py, d);
            await write(id, main, code); await refresh(); say('Template saved. Restart to run it.');
        }));
        const dialog = h('dialog', { className: 'nv-dev' },
            h('h2', { textContent: (py ? 'Python' : 'Node.js') + ' toolkit' }),
            h('h3', { textContent: 'Starter templates' }), h('div', {}, ...templates),
            h('h3', { textContent: 'Packages (installed on next start)' }), list,
            h('div', {}, name, btn('Add', async () => {
                const v = name.value.trim();
                if (!/^[@A-Za-z0-9][\w.\-\/@\[\]=<>~^,]*$/.test(v)) return say('That is not a valid package name.');
                await setDep(id, py, v); name.value = ''; await refresh(); say('Added. Restart to install.');
            })),
            h('h3', { textContent: 'Environment variables (.env)' }), env,
            h('div', {}, btn('Save .env', async () => { await write(id, '.env', env.value); say('Saved. Restart to apply.'); })),
            h('div', {}, btn('Start', () => power(id, 'start')), btn('Restart', () => power(id, 'restart')), btn('Stop', () => power(id, 'stop')), btn('Close', () => dialog.close())),
            status);
        if (py) env.placeholder = 'KEY=value (load it in code with python-dotenv)';
        dialog.addEventListener('close', () => dialog.remove());
        document.body.append(dialog); say(''); dialog.showModal();
        try { env.value = await read(id, '.env'); await refresh(); } catch (e) { say(e.message); }
    }

    const cache = {};
    async function enhance() {
        const m = location.pathname.match(/^\/server\/([^/]+)\/?$/), dock = document.querySelector('.nv-dock');
        if (!m || !dock || dock.querySelector('.nv-devbtn')) return;
        const id = m[1];
        cache[id] = cache[id] || api(id).then((r) => r.json()).then((j) => j.attributes).catch(() => null);
        const a = await cache[id];
        const type = a && a.software_type;
        if (!/^app-(python|discord-python|node|discord-node)$/.test(type || '') || dock.querySelector('.nv-devbtn')) return;
        const py = type.includes('python');
        const main = (String(a.invocation || '').match(/^run\s+([^{}]+)$/) || [])[1] || (type === 'app-discord-python' ? 'bot.py' : py ? 'main.py' : 'index.js');
        const b = btn(py ? 'Python toolkit' : 'Node.js toolkit', () => open(id, py, main));
        b.classList.add('nv-devbtn'); dock.append(b);
    }
    document.head.append(h('style', { textContent: '.nv-dev{width:min(560px,92vw);max-height:85vh;padding:1.25rem;border-radius:14px;border:1px solid rgba(var(--a),.35);background:rgb(var(--n800));color:rgb(var(--n100))}.nv-dev::backdrop{background:#0009}.nv-dev div{display:flex;flex-wrap:wrap;gap:.5rem;margin:.5rem 0}.nv-dev h3{margin-top:1rem}.nv-dev input,.nv-dev textarea{flex:1;width:100%;padding:.5rem;border-radius:8px;background:rgb(var(--n900));color:inherit;border:1px solid rgb(var(--n600))}' }));
    new MutationObserver(enhance).observe(document.body, { childList: true, subtree: true });
    enhance();
})();
