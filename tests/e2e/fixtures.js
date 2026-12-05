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
