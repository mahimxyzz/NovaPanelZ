import http from 'node:http';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import adminRouter from './backend/src/routes/admin.routes';
import applicationRouter from './backend/src/routes/application.routes';
import authRouter from './backend/src/routes/auth.routes';
import clientRouter from './backend/src/routes/client.routes';
import daemonRouter from './backend/src/routes/node.routes';
import spaRouter from './backend/src/routes/web.routes';
import { config } from './backend/src/config/index';
import { db } from './backend/src/database/driver';
import { runMigrations } from './backend/src/database/migrator';
import { runSeeders } from './backend/src/database/seeder';
import { attachSessionUser, csrfProtection } from './backend/src/middleware/session';
import { processManager } from './backend/src/processes/ProcessEngine';
import { startScheduler, stopScheduler } from './backend/src/scheduler/taskRunner';
import { playitManager } from './backend/src/services/playitTunnel';
import { logger } from './backend/src/utils/log';
import { attachWebSocketServer } from './backend/src/websocket/consoleSocket';

async function bootstrap() {
    await db.init();
    await runMigrations();
    await runSeeders();

    const app = express();
    app.set('trust proxy', 1);
    app.set('view engine', 'ejs');
    app.set('views', config.paths.viewsDir);

    app.use(
        helmet({
            contentSecurityPolicy: false,
            crossOriginEmbedderPolicy: false,
            frameguard: false,
        })
    );

    app.use(cookieParser());
    app.use(express.json({ limit: '50mb' }));
    app.use(express.text({ type: 'text/plain', limit: '50mb' }));
    app.use(express.urlencoded({ extended: true, limit: '50mb' }));

    // Serve original Pterodactyl static assets; revalidate JS/CSS via ETag while caching fonts/images long-term
    app.use(
        express.static(config.paths.frontendPublicDir, {
            etag: true,
            lastModified: true,
            index: false,
            setHeaders: (res, filePath) => {
                if (filePath.endsWith('.js') || filePath.endsWith('.css')) {
                    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
                } else if (/\.(woff2?|ttf|eot|svg|png|jpe?g|ico|gif)$/i.test(filePath)) {
                    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
                }
            },
        })
    );

    app.get('/healthz', async (_req, res) => {
        try {
            await db.query('SELECT 1');
            res.json({ ok: true, mode: 'single-node', db: db.getDriver(), version: config.appVersion });
        } catch (err) {
            res.status(500).json({ ok: false, error: (err as Error).message });
        }
    });

    app.use(attachSessionUser);
    app.use(csrfProtection);

    app.use(authRouter);
    app.use('/api/client', clientRouter);
    app.use(applicationRouter);
    app.use(daemonRouter);
    app.use('/admin', adminRouter);
    app.use(spaRouter);

    const httpServer = http.createServer(app);
    httpServer.requestTimeout = 0;
    httpServer.headersTimeout = 60000;
    attachWebSocketServer(httpServer);

    httpServer.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
            logger.error(`Port ${config.port} is already in use. Change PORT in .env, or run: bash novapanel.sh port`);
        } else if (err.code === 'EACCES') {
            logger.error(`No permission to open port ${config.port}. Use a port above 1023, or run: bash novapanel.sh doctor`);
        } else {
            logger.error('HTTP server error', { err: err.stack || String(err) });
        }
        process.exit(1);
    });

    httpServer.listen(config.port, '0.0.0.0', () => {
        logger.info(`NovaPanel listening on http://0.0.0.0:${config.port}`, {
            db: db.getDriver(),
            singleNodeMode: config.singleNodeMode,
        });
        // Start background work only once the port is ours.
        processManager.startMonitor();
        startScheduler();
    });

    let stopping = false;
    const shutdown = async () => {
        if (stopping) return;
        stopping = true;
        logger.info('Graceful shutdown initiated...');
        try {
            stopScheduler();
            processManager.stopMonitor();
            await processManager.stopAllServers();
            await playitManager.stopAllFallbackProcesses();
            httpServer.close();
            await db.close();
        } catch (err) {
            logger.error('Error during shutdown', { err: (err as Error).stack || String(err) });
        }
        process.exit(0);
    };

    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
}

// A failed background task must not take the whole panel down.
process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection', { err: (reason as Error)?.stack || String(reason) });
});

bootstrap().catch((err) => {
    logger.error('Fatal startup error', { err: (err as Error).stack || String(err) });
    process.exit(1);
});
