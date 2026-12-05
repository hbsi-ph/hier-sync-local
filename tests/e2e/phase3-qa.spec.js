import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const SCRATCH_DB = path.join(os.tmpdir(), 'hier-sync-e2e', 'e2e.sqlite');
import {
    axeViolations, expect, installPushBridge, manilaWall, removeSeededAttendance, removeSeededLogs, resetLastPush, resetSettings,
    resetSyncLogsToBaseline, seedAttendance, seedSyncLogs, setLastPush, setSettings, test,
} from './fixtures';

// Independent QA probes for phase 3 (Payroll Sync and Sync logs). Scratch DB only.
test.beforeEach(() => resetSyncLogsToBaseline());
test.afterEach(() => {
    removeSeededLogs();
    removeSeededAttendance();
    resetLastPush();
    resetSettings();
});

const shots = process.env.QA_SHOTS ?? process.env.TEMP ?? '.';
const noScroll = (page) => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
const LONG = 'Payroll answered with a very long explanation that keeps going '.repeat(5) + 'X'.repeat(120);

for (const [w, h] of [[1600, 900], [1200, 800], [861, 700], [859, 700], [720, 560], [600, 400]]) {
    for (const scheme of ['light', 'dark']) {
        test(`both pages ${w}x${h} ${scheme}: no sideways page scroll, axe clean, no console errors`, async ({ page }) => {
            const errors = [];
            page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
            page.on('pageerror', (e) => errors.push(String(e)));
            seedSyncLogs(130, { hostile: true });
            seedAttendance({ main: 1234, noSerial: 5 });
            setLastPush({ ok: false, message: LONG, minutesAgo: 3, retryInMinutes: 4 });
            await installPushBridge(page);
            await page.emulateMedia({ colorScheme: scheme });
            await page.setViewportSize({ width: w, height: h });
            for (const [path, name] of [['/payroll-sync', 'Payroll Sync'], ['/sync-logs', 'Sync logs']]) {
                await page.goto(path);
                await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
                const s = await noScroll(page);
                expect(s.sw, `${name} scrollWidth`).toBeLessThanOrEqual(s.cw);
                expect(await axeViolations(page), name).toEqual([]);
                await page.screenshot({ path: `${shots}/p3-${name.replace(' ', '')}-${w}-${scheme}.png`, fullPage: true });
            }
            expect(errors).toEqual([]);
        });
    }
}

test('typed invalid filters: never 500, nested errors, first invalid focused, valid filters kept, bad value not echoed, no loop', async ({ page }) => {
    seedSyncLogs(10);
    const cases = [
        ['from=garbage&level=error', 'From', 'level', 'error'],
        ['to=2026-13-45&type=push', 'To', 'type', 'push'],
        ['from=2026-12-10&to=2026-12-01&level=error', 'To', 'level', 'error'],
        ['device_id=abc&type=push', 'Device', 'type', 'push'],
        ['level=x&type=push', 'Level', 'type', 'push'],
        ['type=x&level=error', 'Type', 'level', 'error'],
        ['from[]=1&level=error', 'From', 'level', 'error'],
        ['from=2026-02-30', 'From', null, null],
        ['from=99999-01-01', 'From', null, null],
    ];
    for (const [qs, label, validKey, validVal] of cases) {
        const hops = [];
        page.on('response', (r) => { if (r.status() >= 300 && r.status() < 400) hops.push(r.url()); });
        const res = await page.goto(`/sync-logs?${qs}`);
        expect(res.status(), qs).toBeLessThan(400);
        await expect(page.getByRole('heading', { level: 1, name: 'Sync logs' })).toBeVisible();
        expect(hops.length, `${qs} redirect hops`).toBeLessThanOrEqual(1);
        const final = new URL(page.url());
        expect(final.searchParams.get('from') ?? '', qs).not.toMatch(/garbage|99999|2026-02-30/);
        if (validKey) expect(final.searchParams.get(validKey), qs).toBe(validVal);
        const field = page.getByLabel(label, { exact: true });
        await expect(field, qs).toHaveAttribute('aria-invalid', 'true');
        await expect(field, qs).toBeFocused();
        const desc = await field.getAttribute('aria-describedby');
        expect(desc, qs).toBeTruthy();
        const msg = await page.locator(`#${desc.split(' ')[0]}`).innerText();
        expect(msg.length, qs).toBeGreaterThan(5);
        expect(await page.locator('body').innerHTML(), qs).not.toContain('garbage');
        await expect(field).toHaveValue('');
        page.removeAllListeners('response');
    }
    // the reversed range keeps From (valid) and shows the order message under To
    await page.goto('/sync-logs?from=2026-12-10&to=2026-12-01');
    await expect(page.getByLabel('From')).toHaveValue('2026-12-10');
    await expect(page.getByText("The end date can't be before the start date.")).toBeVisible();
});

test('page clamp: page=999, page=0 and page=abc land on a real page with no error and no 500', async ({ page }) => {
    seedSyncLogs(120);
    for (const q of ['page=999', 'page=0', 'page=abc', 'page=-3']) {
        const res = await page.goto(`/sync-logs?${q}`);
        expect(res.status(), q).toBeLessThan(400);
        await expect(page.locator('.logtable tbody tr').first()).toBeVisible();
        const cap = await page.locator('.logtable caption').innerText();
        expect(cap, q).toMatch(/Page \d+ of 3/);
        expect(cap, q).not.toMatch(/Page (999|0|-3)/);
        await expect(page.locator('[aria-invalid=true]')).toHaveCount(0);
    }
});

test('filters, Filter button, Reset focus, stat label, status line and export href (applied only)', async ({ page }) => {
    seedSyncLogs(60);
    await page.goto('/sync-logs');
    await expect(page.locator('.stat', { hasText: 'Entries' }).first()).toBeVisible();
    await expect(page.locator('.stat .l', { hasText: /^Entries$/ })).toHaveCount(1);
    const exp = page.getByRole('link', { name: 'Export CSV' });
    expect(await exp.getAttribute('href')).toBe('/sync-logs/export');
    expect(await exp.getAttribute('download')).not.toBeNull();
    const before = await page.locator('.logtable tbody tr').count();
    await page.getByLabel('Level').selectOption('error');
    // not applied until Filter
    expect(await page.locator('.logtable tbody tr').count()).toBe(before);
    expect(await exp.getAttribute('href')).toBe('/sync-logs/export');
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(page.locator('.stat .l', { hasText: 'Matching entries' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeFocused();
    expect(await exp.getAttribute('href')).toBe('/sync-logs/export?level=error');
    await expect(page.locator('.thead [role=status]')).toContainText(/entries, page 1 of/);
    const hist = await page.evaluate(() => history.length);
    // edit but do not apply: export unchanged
    await page.getByLabel('Type').selectOption('push');
    expect(await exp.getAttribute('href')).toBe('/sync-logs/export?level=error');
    // combination
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(page).toHaveURL(/level=error/);
    await expect(page).toHaveURL(/type=push/);
    expect(await page.evaluate(() => history.length)).toBe(hist); // replace, not push
    for (const l of await page.locator('.logtable tbody tr td:nth-child(3)').allInnerTexts()) expect(l.trim()).toMatch(/Error/);
    // Reset
    await page.getByRole('button', { name: 'Reset' }).first().click();
    await expect(page.getByLabel('Device')).toBeFocused();
    await expect(page.getByLabel('Type')).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Reset' })).toHaveCount(0);
    await expect(page).toHaveURL(/\/sync-logs$/);
});

test('no entries match: filtered empty state with Reset, and plain empty state', async ({ page }) => {
    await page.goto(`/sync-logs?from=2000-01-01&to=2000-01-02`);
    await expect(page.getByText('No entries match these filters')).toBeVisible();
    await expect(page.locator('.thead [role=status]')).toHaveText(''); // nothing is announced on first load
    await page.locator('.tcard').getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByLabel('Device')).toBeFocused();
    await expect(page.locator('.logtable tbody tr').first()).toBeVisible();
});

test('half-typed date: Filter does not submit and shows the message under the field', async ({ page }) => {
    await page.goto('/sync-logs');
    let requests = 0;
    page.on('request', (r) => { if (r.url().includes('/sync-logs') && r.method() === 'GET' && r.headers()['x-inertia']) requests++; });
    await page.getByLabel('From').click();
    await page.keyboard.type('12');
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(page.getByText('Enter a complete date.')).toBeVisible();
    await expect(page.getByLabel('From')).toBeFocused();
    expect(requests).toBe(0);
});

test('pagination: filters kept, focus on the Log entries h2, status line, Back restores, one nav', async ({ page }) => {
    seedSyncLogs(130);
    await page.goto('/sync-logs?level=success');
    const nav = page.getByRole('navigation', { name: 'Log pages' });
    await expect(nav).toHaveCount(1);
    await nav.getByRole('link', { name: /Next/ }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page).toHaveURL(/level=success/);
    await expect(page.getByRole('heading', { name: 'Log entries', exact: true })).toBeFocused();
    await expect(page.locator('.thead [role=status]')).toContainText('page 2 of');
    await expect(page.getByLabel('Level')).toHaveValue('success');
    expect(await page.getByRole('link', { name: 'Export CSV' }).getAttribute('href')).toBe('/sync-logs/export?level=success');
    await page.goBack();
    await expect(page).not.toHaveURL(/page=2/);
    await expect(page.locator('.logtable caption')).toContainText('Page 1 of');
    // last page: no Next link, focus still on heading
    await page.goto('/sync-logs?level=success&page=999');
    await expect(nav.getByRole('link', { name: /Next/ })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: /Previous/ })).toBeVisible();
});

test('export: valid filters download a neutralised CSV; invalid filters redirect back with the message', async ({ page }) => {
    seedSyncLogs(20, { hostile: true });
    const db = new DatabaseSync(SCRATCH_DB);
    for (const m of ["=cmd|'/C calc'!A0", '+1+1', '-2+3', '@SUM(A1)']) {
        db.prepare("INSERT INTO sync_logs (type, level, message, created_at) VALUES ('test','info',?,?)").run(m, manilaWall(Date.now()));
    }
    db.close();
    await page.goto('/sync-logs');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export CSV' }).click()]);
    expect(dl.suggestedFilename()).toMatch(/\.csv$/);
    const text = fs.readFileSync(await dl.path(), 'utf8');
    expect(text.split('\n')[0]).toMatch(/^Time,Type,Level,Device,Serial,Records,"?Duration ms"?,Message/);
    for (const m of ["'=cmd", "'+1+1", "'-2+3", "'@SUM"]) expect(text).toContain(m);
    expect(text).not.toMatch(/(^|,)"?[=+@]/m);
    expect(text).not.toMatch(/,"?-2\+3/);
    // filtered export
    await page.goto('/sync-logs?level=error');
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export CSV' }).click()]);
    const t2 = fs.readFileSync(await dl2.path(), 'utf8').trim().split('\n').slice(1);
    expect(t2.length).toBeGreaterThan(0);
    for (const line of t2) expect(line).toContain(',error,');
    // invalid export: redirects back to the page with an error, no 500
    const res = await page.goto('/sync-logs/export?from=garbage&level=error');
    expect(res.status()).toBeLessThan(400);
    await expect(page.getByRole('heading', { level: 1, name: 'Sync logs' })).toBeVisible();
    await expect(page.getByLabel('From')).toHaveAttribute('aria-invalid', 'true');
});

test('table at 720x560: scroll region is keyboard reachable and long text wraps', async ({ page }) => {
    seedSyncLogs(8, { hostile: true });
    await page.setViewportSize({ width: 720, height: 560 });
    await page.goto('/sync-logs');
    const region = page.getByRole('region', { name: 'Log entries' });
    await region.focus();
    await expect(region).toBeFocused();
    expect(await region.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => region.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
    const s = await noScroll(page);
    expect(s.sw).toBeLessThanOrEqual(s.cw);
    const msgBox = await page.locator('.logtable tbody tr').first().locator('td').last().boundingBox();
    expect(msgBox.width).toBeLessThanOrEqual(540);
});

test('Payroll Sync header matrix, notes, retry text and last result states', async ({ page }) => {
    await page.goto('/payroll-sync');
    await expect(page.locator('.sub')).toContainText(/automatically every 2 minutes\./);
    setSettings({ push_interval: '1' });
    await page.reload();
    await expect(page.locator('.sub')).toContainText(/every 1 minute\./);
    setSettings({ push_enabled: '0' });
    await page.reload();
    await expect(page.locator('.sub')).toContainText('Automatic push is off.');
    await expect(page.locator('.sub').getByRole('link', { name: /Settings/ })).toBeVisible();
    setSettings({ push_enabled: '1', push_url: '', push_username: '' });
    await page.reload();
    await expect(page.locator('.sub')).toContainText('Automatic push is not set up.');
    await expect(page.getByTestId('note-not-set-up')).toBeVisible();
    await expect(page.getByTestId('note-not-set-up').getByRole('link', { name: 'Open Settings' })).toBeVisible();
    setSettings({ push_enabled: '0' });
    await page.reload();
    await expect(page.locator('.sub')).toContainText('Automatic push is off.');
    await expect(page.getByTestId('note-not-set-up')).toBeVisible();
    resetSettings();
    // last result variants
    setLastPush({ ok: false, message: 'Hier Payroll answered 500.', minutesAgo: 2, retryInMinutes: 4 });
    await page.reload();
    await expect(page.locator('.pill', { hasText: 'Failed' })).toBeVisible();
    await expect(page.getByTestId('note-result')).toContainText(/Next retry in about [34] minutes?\./);
    await expect(page.getByTestId('note-result')).toContainText('No record is lost');
    setLastPush({ ok: false, message: 'Down.', minutesAgo: 2 });
    await page.reload();
    await expect(page.getByTestId('note-result')).not.toContainText('Next retry');
    setLastPush({ ok: true, message: 'Pushed 3.', minutesAgo: 90 });
    await page.reload();
    await expect(page.locator('.pill', { hasText: 'OK' })).toBeVisible();
    resetLastPush();
    await page.reload();
    await expect(page.locator('.pill', { hasText: 'Not run yet' })).toBeVisible();
    await expect(page.locator('.stat time')).toHaveCount(0);
    await expect(page.getByText('Never')).toBeVisible();
    seedAttendance({ main: 3, noSerial: 1 });
    await page.reload();
    await expect(page.getByTestId('note-serial')).toContainText('1 record');
    await expect(page.getByTestId('note-serial').getByRole('link', { name: /Devices/ })).toBeVisible();
    // last push time has context
    setLastPush({ ok: true, message: 'ok', minutesAgo: 5 });
    await page.reload();
    await expect(page.locator('.stat time').first()).toContainText('Last push');
});

test('push range: inline errors and focus, busy, double submit, toasts by kind, partial reload, kept inputs', async ({ page }) => {
    await installPushBridge(page, { delay: 1200 });
    await page.goto('/payroll-sync');
    const push = page.getByRole('button', { name: /^Push range|^Sending/ });
    await push.click();
    await expect(page.getByTestId('range-error')).toHaveText('Pick a start or end date.');
    await expect(page.getByLabel('From')).toBeFocused();
    await expect(page.getByLabel('From')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('To')).toHaveAttribute('aria-invalid', 'true');
    expect(await page.getByLabel('From').getAttribute('aria-describedby')).toContain('-');
    expect(await page.evaluate(() => window.__bridge.calls.length)).toBe(0);
    await expect(page.locator('.toast')).toHaveCount(0);
    await page.getByLabel('From').fill('2026-12-10');
    await page.getByLabel('To').fill('2026-12-01');
    await push.click();
    await expect(page.getByTestId('range-error')).toHaveText('The start date is after the end date.');
    await expect(page.getByLabel('To')).toBeFocused();
    await page.getByLabel('To').fill('2026-12-20');
    await expect(page.getByTestId('range-error')).toHaveCount(0);

    const partial = [];
    page.on('request', (r) => { const h = r.headers(); if (h['x-inertia-partial-data']) partial.push(h['x-inertia-partial-data']); });
    await push.click();
    await expect(push).toHaveAttribute('aria-busy', 'true');
    await expect(push).toHaveAttribute('aria-disabled', 'true');
    await push.click({ force: true });
    await page.getByLabel('To').press('Enter');
    await expect(page.locator('.toast.ok')).toContainText('Pushed 38 records', { timeout: 8000 });
    expect(await page.evaluate(() => window.__bridge.calls)).toEqual([['2026-12-10', '2026-12-20']]);
    await expect.poll(() => partial.length).toBeGreaterThan(0);
    expect(partial[0]).toMatch(/last/);
    expect(partial[0]).toMatch(/unsent/);
    await expect(page.getByLabel('From')).toHaveValue('2026-12-10');
    await expect(page.getByLabel('To')).toHaveValue('2026-12-20');
    await expect(push).not.toHaveAttribute('aria-busy', 'true');

    // kinds
    const kinds = [
        [{ ok: false, message: 'Push to Hier Payroll is turned off.' }, 'info'],
        [{ ok: false, message: 'A push is already running. Try again in a moment.' }, 'error'],
        [{ ok: false, message: 'Hier Payroll rejected the credentials (401).' }, 'error'],
    ];
    for (const [next, kind] of kinds) {
        await page.evaluate((n) => { window.__bridge.next = n; }, next);
        await push.click();
        await expect(page.locator(`.toast.${kind}`).filter({ hasText: next.message })).toBeVisible({ timeout: 8000 });
    }
    await page.evaluate(() => { window.__bridge.throwNext = true; });
    await push.click();
    const generic = page.locator('.toast.error').last();
    await expect(generic).toBeVisible({ timeout: 8000 });
    expect(await generic.innerText()).not.toMatch(/ipcMain|main\.js/);
});

test('push range: window focus refresh is skipped while pushing and works otherwise; bridge absent shows the fallback', async ({ page }) => {
    await installPushBridge(page, { delay: 16000 });
    await page.goto('/payroll-sync');
    const partial = [];
    page.on('request', (r) => { if (r.headers()['x-inertia-partial-data']) partial.push(Date.now()); });
    await page.waitForTimeout(10500); // the refresh is throttled to once per 10 s
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => partial.length, { timeout: 5000 }).toBe(1);
    await page.getByLabel('From').fill('2026-12-01');
    await page.getByRole('button', { name: /^Push range/ }).click();
    await page.waitForTimeout(10500);
    await expect(page.getByRole('button', { name: /^Sending/ })).toBeVisible(); // still pushing
    const n = partial.length;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(500);
    expect(partial.length).toBe(n); // skipped while the push is running
});

test('Payroll Sync without the bridge: no form, fallback sentence, axe clean', async ({ page }) => {
    await page.goto('/payroll-sync');
    await expect(page.getByTestId('bridge-missing')).toHaveText('Open this page in the Hier Sync Local desktop app to push logs.');
    await expect(page.getByRole('button', { name: /Push range/ })).toHaveCount(0);
    await expect(page.locator('input[type=date]')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
});

test('forced colours and reduced motion on both pages', async ({ page }) => {
    seedSyncLogs(30);
    await installPushBridge(page);
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 720, height: 560 });
    for (const path of ['/payroll-sync', '/sync-logs']) {
        await page.goto(path);
        expect(await axeViolations(page)).toEqual([]);
        const s = await noScroll(page);
        expect(s.sw).toBeLessThanOrEqual(s.cw);
        const anim = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => { const c = getComputedStyle(e); return c.animationName !== 'none' && parseFloat(c.animationDuration) > 0.01; }).length);
        expect(anim).toBe(0);
    }
});

test('Blade pages and the Vue pages link to each other; nothing returns 500', async ({ page }) => {
    for (const path of ['/users', '/attendance', '/devices', '/settings', '/payroll-sync', '/sync-logs']) {
        const res = await page.goto(path);
        expect(res.status(), path).toBe(200);
        await expect(page.locator('a[href$="/payroll-sync"]').first()).toBeVisible();
        await expect(page.locator('a[href$="/sync-logs"]').first()).toBeVisible();
    }
    await page.goto('/users');
    await page.locator('a[href$="/sync-logs"]').first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sync logs' })).toBeVisible();
    await page.locator('.side nav a', { hasText: 'Payroll Sync' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Payroll Sync' })).toBeVisible();
    await expect(page.locator('.side nav a[aria-current="page"]')).toHaveText(/Payroll Sync/);
    const gone = await page.request.post('/retry-rejected');
    expect([404, 405]).toContain(gone.status());
    expect([404, 405, 419]).toContain((await page.request.post('/payroll-sync/retry-rejected')).status());
});

test('time cell shows day, month, year and time inside <time datetime>', async ({ page }) => {
    await page.goto('/sync-logs');
    const t = page.locator('.logtable tbody tr').first().locator('time');
    await expect(t).toHaveText(/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}:\d{2}$/);
    expect(await t.getAttribute('datetime')).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(await page.locator('.logtable tbody time[tabindex]').count()).toBe(0);
    expect(manilaWall(Date.now())).toBeTruthy();
});
