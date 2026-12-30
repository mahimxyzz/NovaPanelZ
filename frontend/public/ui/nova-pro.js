/* Server overview extras: host gauges, runtimes, instance shortcuts, notes, report. */
(function () {
    'use strict';
    const user = window.PterodactylUser;
    if (!user) return;
    const h = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
    const btn = (text, onclick) => h('button', { type: 'button', className: 'nv-btn', textContent: text, onclick });
    const get = async (url) => { const r = await fetch('/api/client' + url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
        if (!r.ok) throw new Error('Request failed (' + r.status + ')'); return r.json(); };
    const gb = (n) => (n / 1073741824).toFixed(1) + ' GB';
    const span = (s) => Math.floor(s / 86400) + 'd ' + Math.floor(s % 86400 / 3600) + 'h ' + Math.floor(s % 3600 / 60) + 'm';
    function gauge(label, ratio, detail) {
        const pct = Math.round(Math.min(1, ratio || 0) * 100);
        const ring = h('div', { className: 'pro-ring' + (pct >= 90 ? ' hot' : ''), textContent: pct + '%' });
        ring.style.setProperty('--p', pct);
        return h('div', { className: 'pro-gauge' }, ring, h('div', {}, h('b', { textContent: label }), h('small', { textContent: detail })));
    }
    const gauges = h('div', { className: 'pro-grid' }), runtimes = h('div', { className: 'pro-chips' }), status = h('small', {});

    async function report() {
        try {
            const list = (await get('?per_page=100')).data;
            const rows = [['Name', 'State', 'CPU %', 'Memory', 'Disk', 'Uptime']];
            for (const { attributes: a } of list) {
                const s = (await get('/servers/' + a.identifier + '/resources')).attributes, r = s.resources;
                rows.push([a.name, s.current_state, r.cpu_absolute.toFixed(1), gb(r.memory_bytes), gb(r.disk_bytes), span((r.uptime || 0) / 1000)]);
            }
            // Quote every cell and neutralise spreadsheet formulas.
            const csv = rows.map((r) => r.map((c) => '"' + String(c).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"').join(',')).join('\n');
            const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: 'server-report.csv' });
            a.click(); URL.revokeObjectURL(a.href);
        } catch (e) { alert(e.message); }
    }
    const notes = h('textarea', { className: 'pro-notes', rows: 3, placeholder: 'Notes for yourself (saved in this browser)', ariaLabel: 'Notes' });
    const key = 'nova:notes:' + user.uuid;
    try { notes.value = localStorage.getItem(key) || ''; } catch (e) {}
    notes.oninput = () => { try { localStorage.setItem(key, notes.value); } catch (e) {} };

    const actions = h('div', { className: 'pro-chips' }, btn('Download CSV report', report),
        btn('Full screen', () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()));
    if (user.root_admin) actions.prepend(...['Python', 'Node.js'].map((name) => btn('New ' + name + ' instance', () => {
        alert('On the next page, choose the "Apps & Bots" category, then "' + name + '".');
        location.href = '/admin/servers/new';
    })));
    const panel = h('section', { className: 'np-panel pro' }, h('b', { textContent: 'Host overview' }), gauges, runtimes, status, actions, notes);

    async function refresh() {
        if (!panel.isConnected || document.hidden) return;
        try {
            const s = await get('/system');
            gauges.replaceChildren(
                gauge('CPU load', s.load / s.cores, s.load.toFixed(2) + ' on ' + s.cores + ' cores'),
                gauge('Memory', (s.memTotal - s.memFree) / s.memTotal, gb(s.memTotal - s.memFree) + ' of ' + gb(s.memTotal)),
                gauge('Disk', s.diskTotal ? (s.diskTotal - s.diskFree) / s.diskTotal : 0, gb(s.diskFree) + ' free'));
            runtimes.replaceChildren(h('span', { textContent: 'Node.js ' + s.node }),
                h('span', { textContent: s.python || 'Python not installed (run: bash novapanel.sh languages)' }),
                h('span', { textContent: 'Host up ' + span(s.uptime) }));
            status.textContent = 'Updated ' + new Date().toLocaleTimeString();
        } catch (e) { status.textContent = 'Host data unavailable: ' + e.message + '. Retrying.'; }
    }
    function attach() {
        const dash = document.querySelector('.np-dash');
        if (dash && panel.parentElement !== dash) { dash.insertBefore(panel, dash.children[1] || null); refresh(); }
    }
    new MutationObserver(attach).observe(document.body, { childList: true, subtree: true });
    setInterval(refresh, 10000);
    attach();
})();
