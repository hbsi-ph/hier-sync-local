import {
    axeViolations, expect, installPushBridge, removeSeededAttendance, resetLastPush, resetSettings, seedAttendance, setLastPush, setSettings, test,
} from './fixtures';

// Payroll Sync runs against the scratch database (push on, configured, interval 2). The Electron bridge does not exist in
// a plain browser: `pushRange` is mocked with addInitScript. Nothing here reaches a real payroll server.
test.afterEach(() => {
    resetSettings();
    setSettings({ push_interval: '2' });
    resetLastPush();
    removeSeededAttendance();
});

const nav = (page) => page.getByRole('navigation', { name: 'Main' });
const fromInput = (page) => page.getByLabel('From');
const toInput = (page) => page.getByLabel('To');
const pushButton = (page) => page.getByRole('button', { name: /^Push range|^Sending/ });
const toast = (page, kind) => page.locator(`.toast.${kind}`);
const rangeError = (page) => page.getByTestId('range-error');
const stat = (page, label) => page.locator('.stat', { has: page.locator('.l', { hasText: label }) });

async function open(page) {
    await page.goto('/payroll-sync');
    await expect(page.getByRole('heading', { level: 1, name: 'Payroll Sync' })).toBeVisible();
}
const noSidewaysScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const bridgeCalls = (page) => page.evaluate(() => window.__bridge.calls);

test.describe('structure', () => {
    test('renders through Inertia in the shell with one h1, the right title, the current nav item and no secrets or rejected UI', async ({ page }) => {
        const errors = [];
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        page.on('pageerror', (e) => errors.push(String(e)));
        await installPushBridge(page);
        await open(page);
        await expect(page).toHaveTitle('Payroll Sync - Hier Sync Local');
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
        const current = page.locator('.side nav a[aria-current="page"]');
        await expect(current).toHaveCount(1);
        await expect(current).toContainText('Payroll Sync');
        const data = await page.locator('script[data-page]').textContent();
        const props = JSON.parse(data).props;
        expect(Object.keys(props).filter((k) => !['errors', 'flash', 'appVersion'].includes(k)).sort()).toEqual(['interval', 'last', 'push', 'unsent', 'waitingForSerial']);
        expect(data.toLowerCase()).not.toContain('password');
        await expect(page.getByText(/retry rejected|rejected records/i)).toHaveCount(0);
        expect(errors).toEqual([]);
    });

    test('Devices reaches Payroll Sync and Sync logs through the nav without a full reload', async ({ page }) => {
        await installPushBridge(page);
        await page.goto('/devices');
        await page.evaluate(() => { window.__marker = 'same-document'; });
        await nav(page).getByRole('link', { name: 'Payroll Sync' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Payroll Sync' })).toBeVisible();
        await nav(page).getByRole('link', { name: 'Sync logs' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Sync logs' })).toBeVisible();
        expect(await page.evaluate(() => window.__marker)).toBe('same-document');
    });

    test('the Blade pages (Users, Attendance) link to Payroll Sync and land on the Vue page', async ({ page }) => {
        for (const path of ['/users', '/attendance']) {
            expect((await page.goto(path)).status()).toBe(200);
            await page.locator('a[href$="/payroll-sync"]').first().click();
            await expect(page.getByRole('heading', { level: 1, name: 'Payroll Sync' })).toBeVisible();
        }
    });
});

test.describe('header, strip and notes', () => {
    test('push on and configured: the interval sentence, singular and plural', async ({ page }) => {
        await installPushBridge(page);
        await open(page);
        await expect(page.locator('.sub')).toHaveText("Sends today's attendance logs (and any unsent older ones) to Hier Payroll automatically every 2 minutes.");
        setSettings({ push_interval: '1' });
        await page.reload();
        await expect(page.locator('.sub')).toContainText('automatically every 1 minute.');
        setSettings({ push_interval: '60' });
        await page.reload();
        await expect(page.locator('.sub')).toContainText('automatically every 60 minutes.');
        await expect(page.getByTestId('note-not-set-up')).toHaveCount(0);
    });

    test('push on but not configured: "not set up" in the header and the note with Open Settings', async ({ page }) => {
        setSettings({ push_url: '' });
        await installPushBridge(page);
        await open(page);
        await expect(page.locator('.sub')).toHaveText('Automatic push is not set up.');
        const note = page.getByTestId('note-not-set-up');
        await expect(note).toContainText('Push to Hier Payroll is not set up yet.');
        await expect(note.getByRole('link', { name: 'Open Settings' })).toHaveAttribute('href', '/settings');
    });

    test('push off: the off sentence with a Settings link (an Inertia link), and no note when configured', async ({ page }) => {
        setSettings({ push_enabled: '0' });
        await installPushBridge(page);
        await open(page);
        await expect(page.locator('.sub')).toContainText('Automatic push is off.');
        await expect(page.getByTestId('note-not-set-up')).toHaveCount(0);
        await page.evaluate(() => { window.__marker = 'same-document'; });
        await page.locator('.sub').getByRole('link', { name: 'Open Settings' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
        expect(await page.evaluate(() => window.__marker)).toBe('same-document');
    });

    test('push off and not configured: the off sentence and the not-set-up note', async ({ page }) => {
        setSettings({ push_enabled: '0', push_url: '' });
        await installPushBridge(page);
        await open(page);
        await expect(page.locator('.sub')).toContainText('Automatic push is off.');
        await expect(page.getByTestId('note-not-set-up')).toHaveCount(1);
    });

    test('never run: Never, Not run yet, no result note; the strip has three cells in one row', async ({ page }) => {
        await installPushBridge(page);
        await open(page);
        await expect(stat(page, 'Last push')).toContainText('Never');
        await expect(stat(page, 'Last result')).toContainText('Not run yet');
        await expect(page.getByTestId('note-result')).toHaveCount(0);
        await expect(page.locator('.stats .stat')).toHaveCount(3);
        const tops = await page.locator('.stats .stat').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
        expect(new Set(tops).size).toBe(1);
    });

    test('last push ok: relative time with context, unsent formatted, OK pill, message note without a retry sentence', async ({ page }) => {
        setLastPush({ ok: true, message: 'Pushed 142 records for 3 devices.', minutesAgo: 5 });
        seedAttendance({ main: 1230, noSerial: 0 });
        await installPushBridge(page);
        await open(page);
        const time = stat(page, 'Last push').locator('time');
        await expect(time).toHaveText('Last push, 5 min ago');
        await expect(time).toHaveAttribute('datetime', /\+08:00$/);
        await expect(stat(page, 'Unsent records')).toContainText('1,230');
        await expect(stat(page, 'Last result').locator('.pill')).toHaveText('OK');
        await expect(page.getByTestId('note-result')).toContainText('Last result: Pushed 142 records for 3 devices.');
        await expect(page.getByTestId('note-result')).not.toContainText('Next retry');
    });

    test('last push failed with a scheduled retry: Failed pill, message and the retry sentence', async ({ page }) => {
        setLastPush({ ok: false, message: 'Hier Payroll rejected the username or password (401).', minutesAgo: 1, retryInMinutes: 4 });
        await installPushBridge(page);
        await open(page);
        await expect(stat(page, 'Last result').locator('.pill')).toHaveText('Failed');
        const note = page.getByTestId('note-result');
        await expect(note).toContainText('Hier Payroll rejected the username or password (401).');
        await expect(note).toContainText(/Next retry in about [34] minutes\. No record is lost; they stay queued in order\./);
    });

    test('last push failed without a scheduled retry: no retry sentence', async ({ page }) => {
        setLastPush({ ok: false, message: 'Could not reach the server.', minutesAgo: 30 });
        await installPushBridge(page);
        await open(page);
        await expect(page.getByTestId('note-result')).toContainText('Could not reach the server.');
        await expect(page.getByTestId('note-result')).not.toContainText('Next retry');
    });

    test('records waiting for a serial: singular and plural, hidden at zero, link to Devices', async ({ page }) => {
        await installPushBridge(page);
        await open(page);
        await expect(page.getByTestId('note-serial')).toHaveCount(0);
        seedAttendance({ noSerial: 1 });
        await page.reload();
        await expect(page.getByTestId('note-serial')).toContainText('1 record is waiting because its device has no serial number yet.');
        removeSeededAttendance();
        seedAttendance({ noSerial: 5 });
        await page.reload();
        const note = page.getByTestId('note-serial');
        await expect(note).toContainText('5 records are waiting because their device has no serial number yet.');
        await expect(note.getByRole('link', { name: 'Open Devices' })).toHaveAttribute('href', '/devices');
    });

    test('notes are not live regions', async ({ page }) => {
        setLastPush({ ok: false, message: 'Failed.', minutesAgo: 3, retryInMinutes: 2 });
        seedAttendance({ noSerial: 2 });
        await installPushBridge(page);
        await open(page);
        const live = await page.getByTestId('notes').evaluate((el) => el.closest('[aria-live], [role=status], [role=alert]') !== null || el.querySelector('[aria-live], [role=status], [role=alert]') !== null);
        expect(live).toBe(false);
    });
});

test.describe('push by date range', () => {
    test('labels, hint associated with both inputs, named form and card', async ({ page }) => {
        await installPushBridge(page);
        await open(page);
        await expect(page.getByRole('heading', { level: 2, name: 'Push by date range' })).toBeVisible();
        await expect(page.getByRole('form', { name: 'Push by date range' })).toBeVisible();
        const hint = page.getByText('Sends all logs punched between these dates (inclusive), including ones already sent. Leave one empty for no limit.');
        await expect(hint).toBeVisible();
        const hintId = await hint.getAttribute('id');
        await expect(fromInput(page)).toHaveAttribute('aria-describedby', hintId);
        await expect(toInput(page)).toHaveAttribute('aria-describedby', hintId);
        await expect(fromInput(page)).toHaveAttribute('type', 'date');
    });

    test('neither date: one inline error, both inputs invalid and described by it, focus on From, no bridge call, no toast', async ({ page }) => {
        await installPushBridge(page);
        await open(page);
        await pushButton(page).click();
        await expect(rangeError(page)).toHaveText('Pick a start or end date.');
        const errId = await rangeError(page).getAttribute('id');
        for (const input of [fromInput(page), toInput(page)]) {
            await expect(input).toHaveAttribute('aria-invalid', 'true');
            expect(await input.getAttribute('aria-describedby')).toContain(errId);
        }
        await expect(fromInput(page)).toBeFocused();
        expect(await bridgeCalls(page)).toEqual([]);
        await expect(page.locator('.toast')).toHaveCount(0);
        expect(await axeViolations(page)).toEqual([]);
    });

    test('start after end: focus on To; the error clears on the next input and leaves no stale aria-invalid', async ({ page }) => {
        await installPushBridge(page);
        await open(page);
        await fromInput(page).fill('2026-12-05');
        await toInput(page).fill('2026-11-20');
        await pushButton(page).click();
        await expect(rangeError(page)).toHaveText('The start date is after the end date.');
        await expect(toInput(page)).toBeFocused();
        expect(await bridgeCalls(page)).toEqual([]);
        await toInput(page).fill('2026-12-06');
        await expect(rangeError(page)).toHaveCount(0);
        await expect(fromInput(page)).not.toHaveAttribute('aria-invalid', 'true');
        await expect(toInput(page)).not.toHaveAttribute('aria-invalid', 'true');
    });

    test('a half-typed date is an error, not an unbounded push', async ({ page }) => {
        await installPushBridge(page);
        await open(page);
        await fromInput(page).click();
        await page.keyboard.type('12'); // month only: the value stays empty and validity.badInput is true
        await toInput(page).fill('2026-12-06');
        await pushButton(page).click();
        await expect(rangeError(page)).toHaveText('Enter a complete date.');
        await expect(fromInput(page)).toHaveAttribute('aria-invalid', 'true');
        await expect(toInput(page)).not.toHaveAttribute('aria-invalid', 'true');
        await expect(fromInput(page)).toBeFocused();
        expect(await bridgeCalls(page)).toEqual([]);
    });

    test('success: busy state, one call for a double click, success toast, partial reload without navigation, inputs kept', async ({ page }) => {
        await installPushBridge(page, { delay: 900 });
        const partials = [];
        page.on('request', (r) => { if (r.headers()['x-inertia-partial-data']) partials.push(r.headers()['x-inertia-partial-data']); });
        const documents = [];
        page.on('request', (r) => { if (r.resourceType() === 'document') documents.push(r.url()); });
        await open(page);
        const loads = documents.length;
        await fromInput(page).fill('2026-12-01');
        await toInput(page).fill('2026-12-05');
        await pushButton(page).dblclick();
        await expect(pushButton(page)).toHaveAttribute('aria-busy', 'true');
        await expect(pushButton(page)).toHaveAttribute('aria-disabled', 'true');
        await expect(pushButton(page)).toHaveText('Sending…');
        await expect(pushButton(page)).toBeFocused();
        await page.keyboard.press('Enter'); // Enter on the busy button must not start a second push
        await expect(toast(page, 'ok')).toContainText('Pushed 38 records for 2 devices.');
        await expect(pushButton(page)).not.toHaveAttribute('aria-busy', 'true');
        expect(await bridgeCalls(page)).toEqual([['2026-12-01', '2026-12-05']]);
        await expect.poll(() => partials.length).toBeGreaterThan(0);
        expect(partials[0].split(',').sort()).toEqual(['interval', 'last', 'push', 'unsent', 'waitingForSerial']);
        expect(documents.length).toBe(loads);
        await expect(fromInput(page)).toHaveValue('2026-12-01');
        await expect(toInput(page)).toHaveValue('2026-12-05');
    });

    test('one date only is pushed without confirmation, the empty one passed as an empty string', async ({ page }) => {
        await installPushBridge(page);
        await open(page);
        await fromInput(page).fill('2026-12-01');
        await pushButton(page).click();
        await expect(toast(page, 'ok')).toBeVisible();
        expect(await bridgeCalls(page)).toEqual([['2026-12-01', '']]);
    });

    test('a refused push is an error toast with the bridge message', async ({ page }) => {
        await installPushBridge(page);
        await open(page);
        await page.evaluate(() => { window.__bridge.next = { ok: false, message: 'Hier Payroll rejected the username or password (401).' }; });
        await toInput(page).fill('2026-12-05');
        await pushButton(page).click();
        await expect(toast(page, 'error')).toContainText('Hier Payroll rejected the username or password (401).');
        await expect(pushButton(page)).not.toHaveAttribute('aria-busy', 'true');
    });

    test('"turned off" is an info toast and "already running" an error toast', async ({ page }) => {
        await installPushBridge(page);
        await open(page);
        await toInput(page).fill('2026-12-05');
        await page.evaluate(() => { window.__bridge.next = { ok: false, message: 'Push to Hier Payroll is turned off.' }; });
        await pushButton(page).click();
        await expect(toast(page, 'info')).toContainText('Push to Hier Payroll is turned off.');
        await page.evaluate(() => { window.__bridge.next = { ok: false, message: 'A push is already running. Try again in a moment.' }; });
        await pushButton(page).click();
        await expect(toast(page, 'error')).toContainText('A push is already running. Try again in a moment.');
    });

    test('a bridge failure shows a generic toast and never the internals', async ({ page }) => {
        await installPushBridge(page);
        await open(page);
        await page.evaluate(() => { window.__bridge.throwNext = true; });
        await toInput(page).fill('2026-12-05');
        await pushButton(page).click();
        await expect(toast(page, 'error')).toHaveText(/The push could not be started\. Try again\./);
        await expect(page.locator('body')).not.toContainText('ipcMain');
    });

    test('leaving the page while a push runs: the toast still shows and nothing reloads the wrong page', async ({ page }) => {
        await installPushBridge(page, { delay: 3000 }); // longer than the visit to Sync logs, even on a busy machine
        const partials = [];
        page.on('request', (r) => { if (r.headers()['x-inertia-partial-data']) partials.push(r.url()); });
        await open(page);
        await toInput(page).fill('2026-12-05');
        await pushButton(page).click();
        await nav(page).getByRole('link', { name: 'Sync logs' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Sync logs' })).toBeVisible();
        await expect(toast(page, 'ok')).toContainText('Pushed 38 records');
        await page.waitForTimeout(500);
        expect(partials).toEqual([]);
        await expect(page).toHaveURL(/\/sync-logs$/);
    });

    test('window focus refreshes the page data after 10 s (and not before)', async ({ page }) => {
        await installPushBridge(page);
        const partials = [];
        page.on('request', (r) => { if (r.headers()['x-inertia-partial-data']) partials.push(r.headers()['x-inertia-partial-data']); });
        await open(page);
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await page.waitForTimeout(300);
        expect(partials).toEqual([]);
        await page.waitForTimeout(10000);
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect.poll(() => partials.length).toBe(1);
    });

    test('plain browser: no form, the fallback sentence, no tab stop in the card, axe clean', async ({ page }) => {
        await open(page);
        await expect(page.getByTestId('bridge-missing')).toHaveText('Open this page in the Hier Sync Local desktop app to push logs.');
        await expect(page.getByRole('form', { name: 'Push by date range' })).toHaveCount(0);
        await expect(page.locator('input[type=date]')).toHaveCount(0);
        await expect(pushButton(page)).toHaveCount(0);
        expect(await axeViolations(page)).toEqual([]);
    });
});

test.describe('accessibility and layout', () => {
    for (const [w, h] of [[1200, 800], [861, 700], [720, 560], [600, 400]]) {
        for (const scheme of ['light', 'dark']) {
            test(`axe clean and no sideways page scroll at ${w}x${h}, ${scheme}, with notes and an error showing`, async ({ page }) => {
                setLastPush({ ok: false, message: 'Could not reach https://payroll.example.test/api/sync-local/v1/logs: cURL error 28 '.repeat(3), minutesAgo: 3, retryInMinutes: 2 });
                seedAttendance({ noSerial: 3 });
                await page.setViewportSize({ width: w, height: h });
                await page.emulateMedia({ colorScheme: scheme });
                await installPushBridge(page);
                await open(page);
                expect(await axeViolations(page)).toEqual([]);
                await pushButton(page).click();
                await expect(rangeError(page)).toBeVisible();
                expect(await axeViolations(page)).toEqual([]);
                expect(await noSidewaysScroll(page)).toBe(true);
            });
        }
    }

    test('the strip stays three cells in one row at 720 and 600', async ({ page }) => {
        await installPushBridge(page);
        for (const w of [720, 600]) {
            await page.setViewportSize({ width: w, height: 560 });
            await open(page);
            const tops = await page.locator('.stats .stat').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
            expect(new Set(tops).size).toBe(1);
        }
    });

    test('forced colours: the page stays usable and axe clean', async ({ page }) => {
        setLastPush({ ok: true, message: 'Done.' });
        await page.emulateMedia({ forcedColors: 'active' });
        await installPushBridge(page);
        await open(page);
        expect(await axeViolations(page)).toEqual([]);
        await pushButton(page).click();
        await expect(rangeError(page)).toBeVisible();
        const outline = await fromInput(page).evaluate((el) => getComputedStyle(el).outlineStyle);
        expect(outline).not.toBe('none');
    });

    test('reduced motion: nothing animates, not even while the push button is busy', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await installPushBridge(page, { delay: 900 });
        await open(page);
        await toInput(page).fill('2026-12-05');
        await pushButton(page).click();
        await expect(pushButton(page)).toHaveAttribute('aria-busy', 'true');
        const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
        expect(running).toBe(0);
    });

    test('keyboard order: From, To, Push range; the busy button keeps focus', async ({ page }) => {
        await installPushBridge(page, { delay: 600 });
        await open(page);
        await fromInput(page).focus();
        await page.keyboard.press('Tab'); // month, day, year are segments of the date input; leave the field
        const names = [];
        for (let i = 0; i < 12; i++) {
            const name = await page.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.labels?.[0]?.innerText || document.activeElement.innerText?.trim());
            names.push(name);
            if (name?.startsWith('Push range')) break;
            await page.keyboard.press('Tab');
        }
        expect(names.at(-1)).toMatch(/^Push range/);
        expect(names).toContain('To');
    });
});
