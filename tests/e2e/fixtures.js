import { test as base, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Shared fixtures. Device status and action endpoints are always mocked (no terminal exists in CI):
 *  - GET  /devices/{id}/status       -> { connected: true } (override with `status`)
 *  - POST /devices/{id}/actions      -> 202 { id } (override with `actions.start`)
 *  - GET  /devices/{id}/actions/{id} -> the next entry of `actions.polls` (last one repeats), default ok
 */
export const test = base.extend({
    mocks: [async ({ page }, use) => {
        const state = {
            connected: true,
            start: (route) => route.fulfill({ status: 202, json: { id: '11111111-1111-4111-8111-111111111111' } }),
            polls: [{ status: 'ok', message: 'Pulled 4 record(s).' }],
            calls: [],
            polled: [],
        };
        await page.route(/\/devices\/\d+\/status$/, (route) => route.fulfill({ json: { connected: state.connected } }));
        await page.route(/\/devices\/\d+\/actions$/, (route) => {
            state.calls.push(route.request().postDataJSON());
            return state.start(route);
        });
        await page.route(/\/devices\/\d+\/actions\/[0-9a-f-]+$/, (route) => {
            state.polled.push(route.request().url().split('/').pop());
            const next = state.polls.length > 1 ? state.polls.shift() : state.polls[0];
            return route.fulfill({ json: next });
        });
        await use(state);
    }, { auto: true }],
});

export { expect };

/** WCAG 2.2 AA scan; returns the violations (empty when clean). */
export async function axeViolations(page, { include } = {}) {
    let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
    if (include) builder = builder.include(include);
    const { violations } = await builder.analyze();
    return violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
}

export const card = (page, name) => page.locator('article.card.dev', { has: page.getByRole('heading', { name, exact: false }) });

/** Open the Devices page and wait until all three seeded devices and their connection probes settled. */
export async function openDevices(page) {
    await page.goto('/devices');
    await expect(page.getByRole('heading', { level: 1, name: 'Devices' })).toBeVisible();
    await expect(page.locator('article.card.dev')).toHaveCount(3);
    await expect(page.getByText('Checking…')).toHaveCount(0);
}

/**
 * Change settings rows directly in the SCRATCH database (never the real one) to reach page states such as
 * "push off" or "not configured". Always restore with `resetSettings()`.
 */
const SCRATCH_DB = path.join(os.tmpdir(), 'hier-sync-e2e', 'e2e.sqlite'); // same path as playwright.config.mjs

const DEFAULT_SETTINGS = { push_enabled: '1', push_url: 'https://payroll.example.test', push_username: 'sync-user', auto_sync_enabled: '1', auto_sync_minutes: '90' };
export function setSettings(values) {
    const db = new DatabaseSync(SCRATCH_DB);
    try {
        const stmt = db.prepare('INSERT INTO settings ("key", "value") VALUES (?, ?) ON CONFLICT("key") DO UPDATE SET "value" = excluded."value"');
        for (const [k, v] of Object.entries(values)) stmt.run(k, String(v));
    } finally {
        db.close();
    }
}
export const resetSettings = () => setSettings(DEFAULT_SETTINGS);

/* ---------------------------------------------------------------------------------------------------------------
   Phase 3 helpers (Payroll Sync and Sync logs). All of them write to the SCRATCH database only.
   --------------------------------------------------------------------------------------------------------------- */
function withDb(fn) {
    const db = new DatabaseSync(SCRATCH_DB);
    try {
        return fn(db);
    } finally {
        db.close();
    }
}
const wall = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}`;
/** A Manila wall-clock string (what the app stores) for `ms` epoch milliseconds. */
export const manilaWall = (ms) => wall(new Date(ms + 8 * 3600e3));

const LOG_TEMPLATES = [
    ['push', 'success', 'Main entrance', 'CJDE204860123', 142, 1830, 'Pushed 142 records to Hier Payroll.'],
    ['device_sync', 'success', 'Main entrance', 'CJDE204860123', 87, 4210, 'Pulled 87 logs from the device.'],
    ['device_sync', 'info', 'Main entrance', 'CJDE204860123', 0, 960, 'No new logs on the device.'],
    ['push', 'error', 'Back office', null, null, 410, 'Unknown device.'],
    ['pull_users', 'warning', 'Back office', null, 0, 2890, 'The device returned no users.'],
    ['test', 'success', null, null, null, 240, 'Connection OK. Credentials accepted.'],
    ['skipped', 'info', null, null, null, null, 'Push skipped: no password is saved on this PC.'],
    ['settings', 'info', null, null, null, null, 'Payroll sync settings saved.'],
];

/**
 * Insert `count` extra sync log rows (newest first by id), prefixed "E2E " in the message so `removeSeededLogs`
 * can take them out again. The newest row can carry hostile text (`options.hostile`).
 */
export function seedSyncLogs(count, { hostile = false, startMinutesAgo = 5 } = {}) {
    withDb((db) => {
        const deviceIds = Object.fromEntries(db.prepare('SELECT id, name FROM devices').all().map((d) => [d.name, d.id]));
        const insert = db.prepare('INSERT INTO sync_logs (type, level, device_id, device_name, device_serial, message, records, duration_ms, created_at) VALUES (?,?,?,?,?,?,?,?,?)');
        const now = Date.now();
        for (let i = count - 1; i >= 0; i--) {
            const t = LOG_TEMPLATES[i % LOG_TEMPLATES.length];
            const name = t[2] === 'Back office' ? 'Back office' : t[2];
            const message = hostile && i === 0 ? `E2E =cmd|'/C calc'!A0 <b>not bold</b> ${'ABCDEFGHIJ'.repeat(60)}` : `E2E ${t[6]} #${i + 1}`;
            insert.run(t[0], t[1], name ? deviceIds[name] ?? null : null, name, t[3], message, t[4], t[5], manilaWall(now - (startMinutesAgo + i * 90) * 60000));
        }
    });
}
export const removeSeededLogs = () => withDb((db) => db.exec("DELETE FROM sync_logs WHERE message LIKE 'E2E %'"));

/** Empty the log table; returns the function that puts the rows back. */
export function emptySyncLogs() {
    return withDb((db) => {
        const rows = db.prepare('SELECT * FROM sync_logs').all();
        db.exec('DELETE FROM sync_logs');
        return () => withDb((d) => {
            for (const r of rows) {
                const cols = Object.keys(r);
                d.prepare(`INSERT INTO sync_logs (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => r[c]));
            }
        });
    });
}

/** Unsent attendance rows: `main` for Main entrance (has a serial), `noSerial` for Back office (waiting for a serial). */
export function seedAttendance({ main = 0, noSerial = 0 } = {}) {
    withDb((db) => {
        const id = (name) => db.prepare('SELECT id FROM devices WHERE name = ?').get(name)?.id;
        const insert = db.prepare("INSERT INTO attendance_logs (device_id, enroll_number, punched_at, verify_mode, in_out_mode, work_code, created_at, updated_at) VALUES (?,?,?,?,?,?,datetime('now'),datetime('now'))");
        const base = Date.now() - 3600e3;
        for (let i = 0; i < main; i++) insert.run(id('Main entrance'), `E2E${i}`, manilaWall(base - i * 60000), 1, 0, 0);
        for (let i = 0; i < noSerial; i++) insert.run(id('Back office'), `E2B${i}`, manilaWall(base - i * 60000), 1, 0, 0);
    });
}
export const removeSeededAttendance = () => withDb((db) => db.exec("DELETE FROM attendance_logs WHERE enroll_number LIKE 'E2E%' OR enroll_number LIKE 'E2B%'"));

/** Last push state shown on Payroll Sync (`ok` null = never run). Times are relative to now. */
export function setLastPush({ ok = null, message = null, minutesAgo = 5, retryInMinutes = null } = {}) {
    withDb((db) => {
        const put = db.prepare('INSERT INTO settings ("key", "value") VALUES (?, ?) ON CONFLICT("key") DO UPDATE SET "value" = excluded."value"');
        const del = db.prepare('DELETE FROM settings WHERE "key" = ?');
        for (const k of ['push_last_at', 'push_last_ok', 'push_last_message', 'push_next_attempt_at']) del.run(k);
        if (ok === null) return;
        put.run('push_last_at', manilaWall(Date.now() - minutesAgo * 60000));
        put.run('push_last_ok', ok ? '1' : '0');
        if (message) put.run('push_last_message', message);
        if (retryInMinutes !== null) put.run('push_next_attempt_at', String(Math.floor(Date.now() / 1000) + retryInMinutes * 60));
    });
}
export const resetLastPush = () => setLastPush({ ok: null });

/** Mock `window.hierSync.pushRange` before the page scripts run. `window.__bridge` records calls and sets the next answer. */
export async function installPushBridge(page, { delay = 0 } = {}) {
    await page.addInitScript((ms) => {
        const state = { calls: [], next: { ok: true, message: 'Pushed 38 records for 2 devices.' }, throwNext: false };
        window.__bridge = state;
        window.hierSync = {
            pushRange: async (from, to) => {
                state.calls.push([from, to]);
                if (ms) await new Promise((r) => setTimeout(r, ms));
                if (state.throwNext) throw new Error('Internal bridge error: ipcMain handler failed at main.js:412');
                return state.next;
            },
        };
    }, delay);
}

/**
 * Put the sync log table back to the three rows the global setup seeds (earlier specs add rows of their own: device
 * actions, settings saves). Sync logs tests count rows, so they start from this baseline.
 */
export function resetSyncLogsToBaseline() {
    withDb((db) => {
        db.exec('DELETE FROM sync_logs');
        const id = (like) => db.prepare('SELECT id FROM devices WHERE name LIKE ?').get(like)?.id ?? null;
        const insert = db.prepare('INSERT INTO sync_logs (type, level, reason, device_id, device_name, message, records, created_at) VALUES (?,?,?,?,?,?,?,?)');
        const ago = (min) => manilaWall(Date.now() - min * 60000);
        insert.run('push', 'success', null, id('Main entrance'), 'Main entrance', 'Pushed 37 records.', 37, ago(20));
        insert.run('push', 'error', null, id('Warehouse gate%'), 'Warehouse gate', 'Payroll rejected the batch because the employee code was not found. '.repeat(3), 0, ago(45));
        insert.run('push', 'error', 'not_registered', id('Back office'), 'Back office', 'Unknown device.', 0, ago(120));
    });
}

/* ---------------------------------------------------------------------------------------------------------------
   Phase 4 helpers (Users). SCRATCH database only. Seeded people are marked by a name or display name starting "E2E".
   --------------------------------------------------------------------------------------------------------------- */
/**
 * Insert people on a seeded device. `users` is [{ device: 'Main entrance', enroll, name, display_name, card, enabled }].
 * `bulk` adds that many filler people ("E2E Filler n") on Main entrance with enroll numbers 1000+.
 */
export function seedUsers(users = [], bulk = 0) {
    withDb((db) => {
        const id = (name) => db.prepare('SELECT id FROM devices WHERE name = ?').get(name)?.id;
        const insert = db.prepare("INSERT INTO device_users (device_id, enroll_number, name, display_name, card_number, enabled, privilege, created_at, updated_at) VALUES (?,?,?,?,?,?,0,datetime('now'),datetime('now'))");
        for (const u of users) insert.run(id(u.device ?? 'Main entrance'), String(u.enroll), u.name ?? '', u.display_name ?? null, u.card ?? null, u.enabled === false ? 0 : 1);
        const main = id('Main entrance');
        for (let i = 0; i < bulk; i++) insert.run(main, String(1000 + i), `E2E Filler ${i + 1}`, null, i % 3 === 0 ? null : String(5000000 + i), 1);
    });
}
export const removeSeededUsers = () => withDb((db) => db.exec('DELETE FROM device_users'));
export const userRow = (enroll, device = 'Main entrance') => withDb((db) => db.prepare('SELECT u.* FROM device_users u JOIN devices d ON d.id = u.device_id WHERE u.enroll_number = ? AND d.name = ?').get(String(enroll), device));

/**
 * Answer `PUT /users/{id}` without a terminal: the scratch row is updated (as the server would after a device write) and the
 * reply is the same Inertia page object the real redirect would give, with the flash message. `mode`: 'ok' | 'error'.
 * Returns the recorded request bodies.
 */
export async function mockUserSave(page, { mode = 'ok', message = null, delayMs = 0, change = {} } = {}) {
    const calls = [];
    await page.route(/\/users\/\d+$/, async (route) => {
        const request = route.request();
        if (request.method() !== 'PUT') return route.fallback();
        const body = request.postDataJSON();
        calls.push(body);
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
        const userId = Number(request.url().split('/').pop());
        if (mode === 'ok') {
            withDb((db) => {
                const sets = { name: body.name || undefined, card_number: /^0*$/.test(body.card_number ?? '') ? null : body.card_number, enabled: body.enabled ? 1 : 0, ...change };
                for (const [k, v] of Object.entries(sets)) if (v !== undefined) db.prepare(`UPDATE device_users SET ${k} = ? WHERE id = ?`).run(v, userId);
            });
        }
        const referer = new URL(request.headers().referer ?? `${new URL(request.url()).origin}/users`);
        const inertia = await route.fetch({ method: 'GET', url: referer.href, headers: { ...request.headers(), 'content-type': undefined, 'x-http-method-override': undefined } });
        const pageObject = await inertia.json();
        pageObject.props.flash = mode === 'ok' ? { ok: message ?? 'Updated.' } : { error: message ?? 'Device unreachable.' };
        return route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'x-inertia': 'true', vary: 'X-Inertia' }, body: JSON.stringify(pageObject) });
    });
    return calls;
}

/* ---------------------------------------------------------------------------------------------------------------
   Phase 5 helpers (Attendance). SCRATCH database only. The Attendance specs own the whole attendance_logs table.
   --------------------------------------------------------------------------------------------------------------- */
/** The Manila calendar date (Y-m-d) `daysAgo` days before today. */
export const manilaDay = (daysAgo = 0) => manilaWall(Date.now() - daysAgo * 86400e3).slice(0, 10);
/**
 * Insert punches. `punches` is [{ device: 'Main entrance', enroll, at: 'Y-m-d H:i:s' | minutesAgo (number), mode, verify }].
 * `bulk` adds that many filler punches ("1000"+) on Main entrance, one per minute, starting `bulkStartDays` days ago.
 */
export function seedPunches(punches = [], bulk = 0, bulkStartDays = 10) {
    withDb((db) => {
        const id = (name) => db.prepare('SELECT id FROM devices WHERE name = ?').get(name)?.id;
        const insert = db.prepare("INSERT INTO attendance_logs (device_id, enroll_number, punched_at, verify_mode, in_out_mode, work_code, created_at, updated_at) VALUES (?,?,?,?,?,?,datetime('now'),datetime('now'))");
        for (const p of punches) {
            const at = typeof p.at === 'number' ? manilaWall(Date.now() - p.at * 60000) : p.at;
            insert.run(id(p.device ?? 'Main entrance'), String(p.enroll), at, p.verify ?? 1, p.mode ?? 0, 0);
        }
        const main = id('Main entrance');
        const start = Date.now() - bulkStartDays * 86400e3;
        for (let i = 0; i < bulk; i++) insert.run(main, String(1000 + i), manilaWall(start - i * 60000), 1, i % 2, 0);
    });
}
export const removeSeededPunches = () => withDb((db) => db.exec('DELETE FROM attendance_logs'));
