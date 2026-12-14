import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

// The e2e suite runs the real Laravel app against a SCRATCH SQLite database in the OS temp folder.
// It never touches database/database.sqlite or the user's AppData. Device status/action endpoints are mocked
// in the tests, so no terminal is needed. Browser: the installed Microsoft Edge (Chromium, like Electron).
const PORT = Number(process.env.E2E_PORT ?? 8765);
export const SCRATCH_DIR = path.join(os.tmpdir(), 'hier-sync-e2e');
export const SCRATCH_DB = path.join(SCRATCH_DIR, 'e2e.sqlite');

export const APP_ENV = {
    APP_ENV: 'testing',
    // Throwaway key for the scratch run only (the repo has no .env to read one from).
    APP_KEY: `base64:${Buffer.alloc(32, 'hier-sync-e2e').toString('base64')}`,
    APP_DEBUG: 'false',
    DB_CONNECTION: 'sqlite',
    DB_DATABASE: SCRATCH_DB,
    SESSION_DRIVER: 'cookie',
    CACHE_STORE: 'array',
    QUEUE_CONNECTION: 'sync',
    LOG_CHANNEL: 'stderr',
    LOG_LEVEL: 'error',
};

export default defineConfig({
    testDir: 'tests/e2e',
    testMatch: '**/*.spec.js',
    globalSetup: './tests/e2e/global-setup.mjs',
    fullyParallel: false,
    workers: 1, // one scratch database, one single-threaded PHP server
    retries: 0,
    timeout: 30000,
    expect: { timeout: 7000 },
    reporter: [['list']],
    outputDir: path.join(SCRATCH_DIR, 'results'),
    use: {
        baseURL: `http://127.0.0.1:${PORT}`,
        channel: 'msedge',
        headless: true,
        viewport: { width: 1200, height: 800 },
        timezoneId: 'UTC', // the UI must still show Asia/Manila
        locale: 'en-US',
        trace: 'off',
    },
    webServer: {
        // cwd must be public/: Laravel's server.php router requires getcwd()/index.php (the root cause of the first run's blank pages).
        command: `php -S 127.0.0.1:${PORT} -t . ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php`,
        cwd: 'public',
        url: `http://127.0.0.1:${PORT}/up`,
        reuseExistingServer: false,
        timeout: 60000,
        env: { ...APP_ENV, PHP_CLI_SERVER_WORKERS: '1' },
    },
});
