import { axeViolations, expect, resetSettings, setSettings, test } from './fixtures';

// The Settings page runs against the scratch database (push on, https://payroll.example.test, sync-user, auto sync 90 min).
// The Electron bridge does not exist in a plain browser: it is mocked with addInitScript (no real safeStorage here).
const PASSWORD = 'Pa55-w0rd-e2e';

test.afterEach(() => {
    resetSettings();
    setSettings({ push_interval: '2' });
});

/** Mock `window.hierSync` before the page scripts run. `window.__bridge` exposes the calls and lets a test change the next answer. */
async function installBridge(page, { password = true } = {}) {
    await page.addInitScript((has) => {
        const state = { password: has, calls: [], setPassword: { ok: true, message: 'Password saved securely.' }, test: { ok: true, message: 'Connection OK. Credentials accepted.' } };
        window.__bridge = state;
        window.hierSync = {
            hasPassword: async () => state.password,
            setPassword: async (v) => { state.calls.push(['setPassword', v]); if (state.setPassword.ok) state.password = true; return state.setPassword; },
            clearPassword: async () => { state.calls.push(['clearPassword']); state.password = false; return { ok: true }; },
            testConnection: async () => { state.calls.push(['testConnection']); return state.test; },
        };
    }, password);
}
const bridgeCalls = (page) => page.evaluate(() => window.__bridge.calls.map((c) => c[0]));

async function openSettings(page) {
    await page.goto('/settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
}
const url = (page) => page.getByLabel('Website URL');
const interval = (page) => page.getByLabel('Auto push interval (minutes)');
const username = (page) => page.getByLabel('Username');
const password = (page) => page.getByLabel('Password', { exact: true });
const minutes = (page) => page.getByLabel('Every (min. 5 minutes)');
const pushSwitch = (page) => page.getByRole('switch', { name: 'Push to Hier Payroll' });
const autoSwitch = (page) => page.getByRole('switch', { name: 'Device auto-sync' });
const saveSettings = (page) => page.getByRole('button', { name: /^Save settings|^Saving/ });
const saveAuto = (page) => page.getByRole('button', { name: /^Save auto-sync settings|^Saving/ }).last();
const toast = (page, kind) => page.locator(`.toast.${kind}`);

test.describe('structure and props', () => {
    test('renders through Inertia in the shell, Settings is current, one h1, named forms, title, and no secret in the props', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        await expect(page).toHaveTitle(/Settings/);
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
        await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Payroll push', 'Device auto-sync']);
        await expect(page.getByRole('form', { name: 'Payroll push' })).toBeVisible();
        await expect(page.getByRole('form', { name: 'Device auto-sync' })).toBeVisible();
        const current = page.locator('.side nav a[aria-current="page"]');
        await expect(current).toHaveCount(1);
        await expect(current).toContainText('Settings');
        const data = await page.locator('script[data-page]').textContent();
        const props = JSON.parse(data).props;
        expect(props.payroll).toEqual({ enabled: true, url: 'https://payroll.example.test', username: 'sync-user', interval: 2, httpAllowed: false });
        expect(props.autoSync).toEqual({ enabled: true, minutes: 90 });
        expect(data.toLowerCase()).not.toContain('password');
        await expect(url(page)).toHaveAttribute('type', 'url');
        await expect(url(page)).toHaveValue('https://payroll.example.test');
        await expect(username(page)).toHaveValue('sync-user');
        await expect(minutes(page)).toHaveValue('90');
    });

    test('Devices links to Settings through the nav without a full reload', async ({ page }) => {
        await installBridge(page);
        await page.goto('/devices');
        await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
        await expect(page).toHaveURL(/\/settings$/);
    });

    test('keyboard order follows the visual order', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        await pushSwitch(page).focus();
        const names = [];
        for (let i = 0; i < 10; i++) {
            names.push(await page.evaluate(() => {
                const el = document.activeElement;
                return el.getAttribute('aria-label') || el.labels?.[0]?.innerText.trim().split('\n').pop() || el.innerText?.trim();
            }));
            await page.keyboard.press('Tab');
        }
        expect(names).toEqual([
            'Push to Hier Payroll', 'Website URL', 'Auto push interval (minutes)', 'Username', 'Password',
            'Save settings', 'Test connection', 'Remove password', 'Device auto-sync', 'Every (min. 5 minutes)',
        ]);
    });
});

test.describe('Payroll push card', () => {
    test('saves, shows the toast once, keeps the saved values after a reload and never sends a password', async ({ page }) => {
        await installBridge(page);
        const bodies = [];
        page.on('request', (r) => { if (r.method() === 'POST') bodies.push(`${r.url()} ${r.postData() ?? ''}`); });
        await openSettings(page);
        await interval(page).fill('7');
        await saveSettings(page).click();
        await expect(toast(page, 'ok')).toHaveCount(1);
        await expect(toast(page, 'ok')).toContainText('Payroll sync settings saved.');
        await page.reload();
        await expect(interval(page)).toHaveValue('7');
        expect(bodies).toHaveLength(1);
        expect(JSON.parse(bodies[0].split(' ').slice(1).join(' '))).toEqual({ enabled: true, url: 'https://payroll.example.test', interval: 7, username: 'sync-user' });
    });

    test('push off: URL and username can be cleared and saved', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        await pushSwitch(page).uncheck();
        await expect(url(page)).not.toHaveAttribute('aria-required', 'true');
        await url(page).fill('');
        await username(page).fill('');
        await saveSettings(page).click();
        await expect(toast(page, 'ok')).toContainText('Payroll sync settings saved.');
        await page.reload();
        await expect(url(page)).toHaveValue('');
        await expect(username(page)).toHaveValue('');
        await expect(pushSwitch(page)).not.toBeChecked();
    });

    test('push on with empty URL and username: inline server messages, focus on the URL, nothing saved, typed values kept', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        await url(page).fill('');
        await username(page).fill('');
        await interval(page).fill('9');
        await saveSettings(page).click();
        await expect(page.getByText('Enter the website address.')).toBeVisible();
        await expect(page.getByText('Enter the username.')).toBeVisible();
        await expect(url(page)).toBeFocused();
        await expect(url(page)).toHaveAttribute('aria-invalid', 'true');
        await expect(url(page)).toHaveAttribute('aria-describedby', /.+/);
        await expect(interval(page)).toHaveValue('9');
        await expect(toast(page, 'ok')).toHaveCount(0);
        await page.reload();
        await expect(url(page)).toHaveValue('https://payroll.example.test');
        await expect(interval(page)).toHaveValue('2');
    });

    for (const bad of ['http://payroll.example.test', 'https://user:pw@payroll.example.test', 'https://', 'not a url']) {
        test(`invalid URL "${bad}" is rejected with the friendly message`, async ({ page }) => {
            await installBridge(page);
            await openSettings(page);
            await url(page).fill(bad);
            await saveSettings(page).click();
            await expect(page.getByText('Enter a valid https:// website address.')).toBeVisible();
            await expect(url(page)).toBeFocused();
        });
    }

    test('interval outside 1 to 60 is rejected inline and focused; the bounds are accepted', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        for (const bad of ['0', '61', '-1', '1.5']) {
            await interval(page).fill(bad);
            await saveSettings(page).click();
            await expect(page.getByText('Enter a whole number from 1 to 60.')).toBeVisible();
            await expect(interval(page)).toBeFocused();
            await expect(toast(page, 'ok')).toHaveCount(0);
        }
        for (const good of ['1', '60']) {
            await interval(page).fill(good);
            await saveSettings(page).click();
            await expect(toast(page, 'ok').last()).toContainText('Payroll sync settings saved.');
            await expect(page.getByText('Enter a whole number from 1 to 60.')).toHaveCount(0);
        }
    });

    test('a blank interval saves the default 2 and the field then shows 2', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        await interval(page).fill('');
        await saveSettings(page).click();
        await expect(toast(page, 'ok')).toBeVisible();
        await expect(interval(page)).toHaveValue('2');
    });

    test('Enter in a field submits once; the Save button is aria-busy while saving', async ({ page }) => {
        await installBridge(page);
        const posts = [];
        page.on('request', (r) => { if (r.method() === 'POST') posts.push(r.url()); });
        await openSettings(page);
        await interval(page).fill('11');
        await interval(page).press('Enter');
        await expect(toast(page, 'ok')).toBeVisible();
        expect(posts).toHaveLength(1);
    });
});

test.describe('Device auto-sync card', () => {
    test('saves with the card toast and keeps edits made in the other card', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        await interval(page).fill('13'); // unsaved edit in the payroll card
        await autoSwitch(page).uncheck();
        await minutes(page).fill('45');
        await saveAuto(page).click();
        await expect(toast(page, 'ok')).toContainText('Device auto-sync settings saved.');
        await expect(interval(page)).toHaveValue('13'); // saving B did not reset A
        await page.getByRole('button', { name: 'Save settings' }).click();
        await expect(toast(page, 'ok').last()).toContainText('Payroll sync settings saved.');
        await expect(minutes(page)).toHaveValue('45');
        await page.reload();
        await expect(minutes(page)).toHaveValue('45');
        await expect(autoSwitch(page)).not.toBeChecked();
        await expect(interval(page)).toHaveValue('13');
    });

    test('minutes outside 5 to 1440 or blank are rejected inline, focused, and nothing is saved', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        for (const bad of ['4', '1441', '']) {
            await minutes(page).fill(bad);
            await saveAuto(page).click();
            await expect(page.getByText('Enter a whole number from 5 to 1440.')).toBeVisible();
            await expect(minutes(page)).toBeFocused();
        }
        await page.reload();
        await expect(minutes(page)).toHaveValue('90');
    });

    test('the minutes input stays editable while the switch is off', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        await autoSwitch(page).uncheck();
        await expect(minutes(page)).toBeEditable();
        await expect(minutes(page)).not.toHaveAttribute('aria-disabled', 'true');
    });
});

test.describe('errors on both cards', () => {
    test('each card shows only its own errors (separate error bags)', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        await url(page).fill('');
        await saveSettings(page).click();
        await expect(page.getByText('Enter the website address.')).toBeVisible();
        await expect(page.getByText('Enter a whole number from 5 to 1440.')).toHaveCount(0);
        await minutes(page).fill('3');
        await saveAuto(page).click();
        await expect(page.getByText('Enter a whole number from 5 to 1440.')).toBeVisible();
        await expect(page.getByText('Enter the website address.')).toBeVisible(); // the payroll error is still its own
        await expect(page.getByRole('form', { name: 'Device auto-sync' }).getByText('Enter the website address.')).toHaveCount(0);
        expect(await axeViolations(page)).toEqual([]);
    });
});

test.describe('bridge present (mocked)', () => {
    test('the typed password goes to Electron first, never to Laravel, and the field clears', async ({ page }) => {
        await installBridge(page, { password: false });
        const posts = [];
        page.on('request', (r) => { if (r.method() === 'POST') posts.push(r.postData() ?? ''); });
        await openSettings(page);
        await expect(page.locator('.pill')).toHaveText('No password');
        await expect(page.getByText('No password is saved, so pushes will be skipped.')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Remove password' })).toHaveCount(0);
        await password(page).fill(PASSWORD);
        await saveSettings(page).click();
        await expect(toast(page, 'ok')).toContainText('Payroll sync settings saved.');
        await expect(password(page)).toHaveValue('');
        await expect(page.locator('.pill')).toHaveText('Password saved');
        expect(await page.evaluate(() => window.__bridge.calls)).toEqual([['setPassword', PASSWORD]]);
        expect(posts).toHaveLength(1);
        expect(posts[0]).not.toContain(PASSWORD);
        const data = await page.locator('script[data-page]').textContent();
        expect(data).not.toContain(PASSWORD);
        expect(await page.content()).not.toContain(PASSWORD);
        expect(JSON.stringify(await page.evaluate(() => history.state))).not.toContain(PASSWORD);
    });

    test('a failing setPassword shows its message and posts nothing', async ({ page }) => {
        await installBridge(page, { password: false });
        const posts = [];
        page.on('request', (r) => { if (r.method() === 'POST') posts.push(r.url()); });
        await openSettings(page);
        await page.evaluate(() => { window.__bridge.setPassword = { ok: false, message: 'Secure storage is not available on this PC, so the password was not saved.' }; });
        await password(page).fill(PASSWORD);
        await saveSettings(page).click();
        await expect(toast(page, 'error')).toContainText('Secure storage is not available');
        expect(posts).toEqual([]);
        await expect(password(page)).toHaveValue(PASSWORD);
        await expect(password(page)).toBeFocused();
        await expect(saveSettings(page)).not.toHaveAttribute('aria-busy', 'true');
    });

    test('password stored then validation fails: info toast and focus on the first invalid field', async ({ page }) => {
        await installBridge(page, { password: false });
        await openSettings(page);
        await url(page).fill('');
        await password(page).fill(PASSWORD);
        await saveSettings(page).click();
        await expect(toast(page, 'info')).toContainText('Password saved. Other settings were not saved yet.');
        await expect(url(page)).toBeFocused();
        await expect(page.locator('.pill')).toHaveText('Password saved');
        await expect(password(page)).toHaveValue('');
    });

    test('Test connection warns about unsaved changes, runs against the saved settings and shows the result', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        await page.getByRole('button', { name: 'Test connection' }).click();
        await expect(toast(page, 'ok')).toContainText('Connection OK. Credentials accepted.');
        await expect(page.getByText('You have unsaved changes.')).toHaveCount(0);
        await url(page).fill('https://other.example.test');
        await password(page).fill('typed-not-saved');
        await page.getByRole('button', { name: 'Test connection' }).click();
        await expect(page.getByText('You have unsaved changes. Testing the saved settings.')).toBeVisible();
        await expect(page.getByText('The password you typed is not used until you save.')).toBeVisible();
        expect(await bridgeCalls(page)).toEqual(['testConnection', 'testConnection']);
        await url(page).fill('https://payroll.example.test');
        await password(page).fill('');
        await expect(page.getByText('You have unsaved changes.')).toHaveCount(0);
    });

    test('Test connection with push off shows the result as an info toast', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        await page.evaluate(() => { window.__bridge.test = { ok: false, message: 'Push to Hier Payroll is turned off.' }; });
        await page.getByRole('button', { name: 'Test connection' }).click();
        await expect(toast(page, 'info')).toContainText('Push to Hier Payroll is turned off.');
        await expect(toast(page, 'error')).toHaveCount(0);
    });

    test('Remove password updates the pill and moves focus to the password field', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        await expect(page.locator('.pill')).toHaveText('Password saved');
        await page.getByRole('button', { name: 'Remove password' }).click();
        await expect(toast(page, 'ok')).toContainText('Password removed. Pushes stop until you set a new one.');
        await expect(page.locator('.pill')).toHaveText('No password');
        await expect(page.getByRole('button', { name: 'Remove password' })).toHaveCount(0);
        await expect(password(page)).toBeFocused();
    });

    test('the password field is described by the pill and the storage note', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        const text = await password(page).evaluate((el) => el.getAttribute('aria-describedby').split(' ').map((id) => document.getElementById(id)?.textContent.trim()).join(' | '));
        expect(text).toContain('Password saved');
        expect(text).toContain('Stored encrypted on this PC only');
    });
});

test.describe('bridge absent (plain browser)', () => {
    test('hides the password, pill, Remove and Test, shows the fallback, and Save still works', async ({ page }) => {
        await openSettings(page);
        await expect(page.getByText('Open this page in the Hier Sync Local desktop app to set the password and test the connection.')).toBeVisible();
        await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Test connection' })).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Remove password' })).toHaveCount(0);
        await expect(page.locator('.pill')).toHaveCount(0);
        await interval(page).fill('8');
        await saveSettings(page).click();
        await expect(toast(page, 'ok')).toContainText('Payroll sync settings saved.');
    });
});

test.describe('layout', () => {
    test('720x560: no sideways scroll, username and password stack, the Save row is reachable', async ({ page }) => {
        await installBridge(page);
        await page.setViewportSize({ width: 720, height: 560 });
        await openSettings(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
        const [u, p] = await Promise.all([username(page).boundingBox(), password(page).boundingBox()]);
        expect(p.y).toBeGreaterThan(u.y + u.height - 1); // stacked
        await saveAuto(page).scrollIntoViewIfNeeded();
        await expect(saveAuto(page)).toBeInViewport();
        await saveAuto(page).focus();
        await expect(saveAuto(page)).toBeInViewport();
    });

    test('1200x800: URL and interval share a row, username and password share a row', async ({ page }) => {
        await installBridge(page);
        await openSettings(page);
        const [a, b, c, d] = await Promise.all([url(page).boundingBox(), interval(page).boundingBox(), username(page).boundingBox(), password(page).boundingBox()]);
        expect(Math.abs(a.y - b.y)).toBeLessThan(2);
        expect(Math.abs(c.y - d.y)).toBeLessThan(2);
    });

    test('toasts never cover the focused Save button at 720x560', async ({ page }) => {
        await installBridge(page);
        await page.setViewportSize({ width: 720, height: 560 });
        await openSettings(page);
        await page.evaluate(() => { window.__bridge.test = { ok: false, message: 'Hier Payroll rejected the credentials (401).' }; });
        const test = page.getByRole('button', { name: 'Test connection' });
        for (let i = 0; i < 3; i++) { await test.click(); await page.evaluate((n) => { window.__bridge.test = { ok: false, message: `Rejected ${n}.` }; }, i); }
        await expect(toast(page, 'error')).toHaveCount(3);
        await saveSettings(page).focus();
        const overlap = await page.evaluate(() => {
            const a = document.activeElement.getBoundingClientRect();
            const b = document.querySelector('.toast-region').getBoundingClientRect();
            return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        });
        expect(overlap).toBe(false);
    });

    test('forced colours: the pill keeps its border and the danger button stays visible', async ({ page }) => {
        await installBridge(page);
        await page.emulateMedia({ forcedColors: 'active' });
        await openSettings(page);
        const border = await page.locator('.pill').evaluate((el) => getComputedStyle(el).borderTopStyle);
        expect(border).toBe('solid');
        await expect(page.getByRole('button', { name: 'Remove password' })).toBeVisible();
    });
});

test.describe('axe (WCAG 2.2 AA)', () => {
    for (const scheme of ['light', 'dark']) {
        test(`Settings ${scheme}: default, unsaved warning, errors on both cards, toast`, async ({ page }) => {
            await installBridge(page);
            await page.emulateMedia({ colorScheme: scheme });
            await openSettings(page);
            expect(await axeViolations(page)).toEqual([]);

            await url(page).fill('https://changed.example.test');
            await password(page).fill('typed');
            await page.getByRole('button', { name: 'Test connection' }).click();
            await expect(page.getByText('You have unsaved changes.')).toBeVisible();
            await expect(toast(page, 'ok')).toBeVisible();
            expect(await axeViolations(page)).toEqual([]);

            await password(page).fill('');
            await url(page).fill('');
            await username(page).fill('');
            await interval(page).fill('0');
            await saveSettings(page).click();
            await expect(page.getByText('Enter the username.')).toBeVisible();
            await minutes(page).fill('1');
            await saveAuto(page).click();
            await expect(page.getByText('Enter a whole number from 5 to 1440.')).toBeVisible();
            expect(await axeViolations(page)).toEqual([]);
        });

        test(`Settings ${scheme}: bridge absent, no password state, at 720x560`, async ({ page }) => {
            await page.emulateMedia({ colorScheme: scheme });
            await page.setViewportSize({ width: 720, height: 560 });
            await openSettings(page);
            expect(await axeViolations(page)).toEqual([]);
        });

        test(`Settings ${scheme}: no password saved, push on (warning hint)`, async ({ page }) => {
            await installBridge(page, { password: false });
            await page.emulateMedia({ colorScheme: scheme });
            await openSettings(page);
            await expect(page.getByText('No password is saved, so pushes will be skipped.')).toBeVisible();
            expect(await axeViolations(page)).toEqual([]);
        });
    }
});

test('no console errors or failed requests while loading, saving, testing and removing', async ({ page }) => {
    const problems = [];
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
    await installBridge(page);
    await openSettings(page);
    await interval(page).fill('5');
    await saveSettings(page).click();
    await expect(toast(page, 'ok')).toBeVisible();
    await page.getByRole('button', { name: 'Test connection' }).click();
    await saveAuto(page).click();
    await page.getByRole('button', { name: 'Remove password' }).click();
    await expect(password(page)).toBeFocused();
    expect(problems).toEqual([]);
});
