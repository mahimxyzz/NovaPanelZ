// PM2 process definition. Start with: pm2 start ecosystem.config.cjs
module.exports = {
    apps: [
        {
            name: 'novapanel',
            script: 'app.ts',
            interpreter: process.env.NOVA_NODE || 'node',
            cwd: __dirname,
            node_args: ['--import', 'tsx', '--disable-warning=ExperimentalWarning'],
            // Give running Minecraft servers time to save before PM2 kills the panel.
            kill_timeout: 30000,
            min_uptime: 10000,
            max_restarts: 10,
            exp_backoff_restart_delay: 200,
            env: { NODE_ENV: 'production' },
        },
    ],
};
