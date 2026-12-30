import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/index';
import { logger } from '../utils/log';
import { db } from './driver';

export async function runMigrations(): Promise<string[]> {
    await db.init();
    const driver = db.getDriver();
    const suffix = driver === 'mysql' ? '.sql' : '.sqlite.sql';

    const files = fs
        .readdirSync(config.paths.migrationsDir)
        .filter((f) => (driver === 'mysql' ? f.endsWith('.sql') && !f.endsWith('.sqlite.sql') : f.endsWith('.sqlite.sql')))
        .sort();

    if (files.length === 0) {
        throw new Error(`No ${driver} schema files in ${config.paths.migrationsDir}. The download is incomplete: unzip it again.`);
    }

    // Ensure migrations table exists before checking executed migrations
    if (driver === 'mysql') {
        await db.execRaw(`
            CREATE TABLE IF NOT EXISTS \`migrations\` (
                \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
                \`migration\` VARCHAR(255) NOT NULL UNIQUE,
                \`batch\` INT UNSIGNED NOT NULL DEFAULT 1,
                \`executed_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `);
    } else {
        await db.execRaw(`
            CREATE TABLE IF NOT EXISTS migrations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                migration TEXT NOT NULL UNIQUE,
                batch INTEGER NOT NULL DEFAULT 1,
                executed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);
    }

    const existingRows = await db.query<{ migration: string }>('SELECT migration FROM migrations');
    const executed = new Set(existingRows.map((r) => r.migration));

    // An earlier empty or partial schema file can be recorded as done with no tables made.
    if (driver === 'sqlite' && executed.size > 0) {
        const users = await db.queryOne("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'");
        if (!users) {
            logger.info('Tables are missing, applying the schema again');
            await db.execute('DELETE FROM migrations');
            executed.clear();
        }
    }
    const maxBatchRow = await db.queryOne<{ max_batch: number | null }>('SELECT MAX(batch) AS max_batch FROM migrations');
    const nextBatch = (maxBatchRow?.max_batch || 0) + 1;

    const ran: string[] = [];
    for (const file of files) {
        const migrationName = file.replace(suffix, '');
        if (executed.has(migrationName)) {
            continue;
        }
        const sql = fs.readFileSync(path.join(config.paths.migrationsDir, file), 'utf8');
        logger.info('Executing database migration', { migration: migrationName, driver });
        if (!sql.trim()) {
            throw new Error(`Schema file ${file} is empty. Unzip the download again.`);
        }
        await db.execRaw(sql);
        await db.execute('INSERT INTO migrations (migration, batch) VALUES (?, ?)', [migrationName, nextBatch]);
        ran.push(migrationName);
    }

    return ran;
}
