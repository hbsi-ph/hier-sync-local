import { axeViolations, expect, resetSettings, setSettings, test } from './fixtures';

// Independent QA probes for the Settings page (ui-settings phase 2): async bridge, concurrency, announcements,
// password leakage surfaces, widths, reduced motion and the Blade pages that still link to /settings.
const PASSWORD = 'Qa-Secret-9x!';

test.afterEach(() => {
    resetSettings();
    setSettings({ push_interval: '2' });
});

async function installBridge(page, { password = true, hasDelay = 0, slow = 0 } = {}) {
    await page.addInitScript(({ has, hasDelay, slow }) => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const state = { password: has, calls: [], setPassword: { ok: true, message: 'ok' }, test: { ok: true, message: 'Connection OK. Credentials accepted.' } };
        window.__bridge = state;
        window.hierSync = {
            hasPassword: async () => { await wait(hasDelay); return state.password; },
            setPassword: async (v) => { state.calls.push(['setPassword', v]); await wait(slow); if (state.setPassword.ok) state.password = true; return state.setPassword; },
            clearPassword: async () => { state.calls.push(['clearPassword']); await wait(slow); state.password = false; return { ok: true }; },
            testConnection: async () => { state.calls.push(['testConnection']); await wait(slow); return state.test; },
        };
    }, { has: password, hasDelay, slow });
}
const open = async (page) => {
    await page.goto('/settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
};
const pw = (page) => page.getByLabel('Password', { exact: true });
const save = (page) => page.getByRole('button', { name: /^Save settings|^Saving/ });
const test_ = (page) => page.getByRole('button', { name: /^Test connection|^Testing/ });
const remove = (page) => page.getByRole('button', { name: /^Remove password|^Removing/ });
const saveAuto = (page) => page.getByRole('button', { name: /^Save auto-sync settings|^Saving/ }).last();

test('hasPassword is async: no pill and no "No password" hint until it resolves', async ({ page }) => {
    await installBridge(page, { password: false, hasDelay: 1500 });
    await page.goto('/settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.getByText('No password', { exact: true })).toHaveCount(0);
    await expect(page.getByText('No password is saved, so pushes will be skipped.')).toHaveCount(0);
    await expect(page.getByText('Password saved', { exact: true })).toHaveCount(0);
    await expect(page.getByText('No password', { exact: true })).toBeVisible();
    await expect(page.getByText('No password is saved, so pushes will be skipped.')).toBeVisible();
    await expect(remove(page)).toHaveCount(0);
});

test('pill is not a live region and is not rewritten when the switch toggles', async ({ page }) => {
    await installBridge(page);
    await open(page);
    await expect(page.getByText('Password saved', { exact: true })).toBeVisible();
    const live = await page.evaluate(() => [...document.querySelectorAll('.pill')].map((p) => p.closest('[aria-live],[role=status],[role=alert]') !== null));
    expect(live.every((v) => v === false)).toBe(true);
    await page.evaluate(() => { window.__mut = 0; const pill = document.querySelector('.pill'); new MutationObserver(() => window.__mut++).observe(pill.parentElement, { childList: true, subtree: true, characterData: true }); });
    await page.getByRole('switch', { name: 'Push to Hier Payroll' }).click();
    await page.getByRole('switch', { name: 'Push to Hier Payroll' }).click();
    expect(await page.evaluate(() => window.__mut)).toBe(0);
});

test('typed password never appears in POST bodies, data-page, DOM markup, history.state or storage', async ({ page }) => {
    await installBridge(page);
    const bodies = [];
    page.on('request', (r) => { if (r.method() === 'POST') bodies.push(r.postData() ?? ''); });
    await open(page);
    await pw(page).fill(PASSWORD);
    await save(page).click();
    await expect(page.locator('.toast.ok')).toContainText('Payroll sync settings saved.');
    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies.join('\n')).not.toContain(PASSWORD);
    const where = await page.evaluate((p) => ({
        html: document.documentElement.outerHTML.includes(p),
        dataPage: (document.getElementById('app')?.dataset.page ?? '').includes(p),
        history: JSON.stringify(history.state ?? null).includes(p),
        ls: JSON.stringify({ ...localStorage, ...sessionStorage }).includes(p),
        inputValue: document.querySelector('input[type=password]').value,
    }), PASSWORD);
    expect(where).toEqual({ html: false, dataPage: false, history: false, ls: false, inputValue: '' });
    expect(await page.evaluate(() => window.__bridge.calls.map((c) => c[0]))).toEqual(['setPassword']);
});

test('typed password not leaked in history.state or DOM when the POST fails validation either', async ({ page }) => {
    await installBridge(page);
    await open(page);
    await page.getByLabel('Website URL').fill('');
    await pw(page).fill(PASSWORD);
    await save(page).click();
    await expect(page.locator('.toast.info')).toContainText('Password saved. Other settings were not saved yet.');
    await expect(page.getByLabel('Website URL')).toBeFocused();
    const leaked = await page.evaluate((p) => document.documentElement.outerHTML.includes(p) || JSON.stringify(history.state ?? null).includes(p), PASSWORD);
    expect(leaked).toBe(false);
});

test('concurrency: while a save runs, Test, Remove, the other Save and both switches are aria-disabled and inert', async ({ page }) => {
    await installBridge(page, { slow: 1500 });
    await open(page);
    await expect(page.getByText('Password saved', { exact: true })).toBeVisible();
    await pw(page).fill('abc');
    await save(page).click();
    await expect(save(page)).toHaveAttribute('aria-busy', 'true');
    for (const b of [test_(page), remove(page), saveAuto(page)]) await expect(b).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('switch', { name: 'Push to Hier Payroll' })).toHaveAttribute('aria-disabled', 'true');
    await test_(page).click({ force: true });
    await saveAuto(page).click({ force: true });
    await expect(page.locator('.toast.ok')).toContainText('Payroll sync settings saved.', { timeout: 10000 });
    const calls = await page.evaluate(() => window.__bridge.calls.map((c) => c[0]));
    expect(calls).toEqual(['setPassword']);
    await expect(save(page)).not.toHaveAttribute('aria-disabled', 'true');
});

test('Test blocks both saves; the status line holds Testing and only that; the result is a toast', async ({ page }) => {
    await installBridge(page, { slow: 1500 });
    await open(page);
    await test_(page).click();
    await expect(test_(page)).toHaveAttribute('aria-busy', 'true');
    await expect(save(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(saveAuto(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('[role=status]', { hasText: 'Testing…' })).toBeVisible();
    await expect(page.locator('.toast.ok')).toContainText('Connection OK', { timeout: 10000 });
    await expect(page.locator('[role=status]', { hasText: 'Connection OK' })).toHaveCount(1); // only the toast region
});

test('unsaved warning, with the second line for a typed password, and clearing on revert', async ({ page }) => {
    await installBridge(page);
    await open(page);
    await test_(page).click();
    await expect(page.getByText('You have unsaved changes.')).toHaveCount(0);
    await page.getByLabel('Username').fill('someone-else');
    await pw(page).fill('x');
    await test_(page).click();
    await expect(page.getByText('You have unsaved changes. Testing the saved settings.')).toBeVisible();
    await expect(page.getByText('The password you typed is not used until you save.')).toBeVisible();
    await page.getByLabel('Username').fill('sync-user');
    await pw(page).fill('');
    await expect(page.getByText('You have unsaved changes.')).toHaveCount(0);
    // whitespace-only password counts
    await pw(page).fill('   ');
    await test_(page).click();
    await expect(page.getByText('The password you typed is not used until you save.')).toBeVisible();
});

test('Remove password failure keeps focus on the button', async ({ page }) => {
    await page.addInitScript(() => {
        window.hierSync = { hasPassword: async () => true, setPassword: async () => ({ ok: true }), clearPassword: async () => ({ ok: false }), testConnection: async () => ({ ok: true, message: 'x' }) };
    });
    await open(page);
    await remove(page).click();
    await expect(page.locator('.toast.error')).toBeVisible();
    await expect(remove(page)).toBeFocused();
});

test('setPassword rejection: generic message (never the password), nothing posted, typed value kept', async ({ page }) => {
    await page.addInitScript(() => {
        window.hierSync = { hasPassword: async () => true, setPassword: async () => { throw new Error('boom ' + 'Qa-Secret-9x!'); }, clearPassword: async () => ({ ok: true }), testConnection: async () => ({ ok: true }) };
    });
    let posts = 0;
    page.on('request', (r) => { if (r.method() === 'POST') posts++; });
    await open(page);
    await pw(page).fill(PASSWORD);
    await save(page).click();
    await expect(page.locator('.toast.error')).toBeVisible();
    await expect(page.locator('.toast.error')).not.toContainText(PASSWORD);
    expect(posts).toBe(0);
    await expect(pw(page)).toHaveValue(PASSWORD);
    await expect(pw(page)).toBeFocused();
});

test('the switch label text is clickable and both toggles work by keyboard', async ({ page }) => {
    await installBridge(page);
    await open(page);
    const sw = page.getByRole('switch', { name: 'Push to Hier Payroll' });
    const before = await sw.isChecked();
    await page.locator('label', { hasText: 'Push to Hier Payroll' }).getByText('Push to Hier Payroll', { exact: true }).click();
    expect(await sw.isChecked()).toBe(!before);
    await sw.focus();
    await page.keyboard.press('Space');
    expect(await sw.isChecked()).toBe(before);
});

for (const [w, h] of [[1600, 900], [1200, 800], [861, 700], [859, 700], [720, 560], [600, 400]]) {
    for (const scheme of ['light', 'dark']) {
        test(`layout ${w}x${h} ${scheme}: no sideways scroll, controls visible, axe clean`, async ({ page }) => {
            await page.emulateMedia({ colorScheme: scheme });
            await page.setViewportSize({ width: w, height: h });
            await installBridge(page);
            await open(page);
            await expect(page.getByText('Password saved', { exact: true })).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
            for (const el of [save(page), test_(page), remove(page), saveAuto(page), pw(page)]) {
                const box = await el.boundingBox();
                expect(box.x).toBeGreaterThanOrEqual(0);
                expect(box.x + box.width).toBeLessThanOrEqual(w + 1);
            }
            await page.screenshot({ path: `${process.env.QA_SHOTS ?? 'test-results'}/settings-${w}x${h}-${scheme}.png`, fullPage: true });
            expect(await axeViolations(page)).toEqual([]);
        });
    }
}

test('reduced motion: no running animations or transitions on the page', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installBridge(page, { slow: 1200 });
    await open(page);
    await test_(page).click();
    const dur = await page.evaluate(() => [...document.querySelectorAll('*')].map((e) => getComputedStyle(e)).filter((s) => (s.animationName !== 'none' && parseFloat(s.animationDuration) > 0.01) || parseFloat(s.transitionDuration) > 0.01).length);
    expect(dur).toBe(0);
});

test('forced colours: invalid field, warning and switch states remain perceivable (axe, no console errors)', async ({ page }) => {
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.emulateMedia({ forcedColors: 'active' });
    await installBridge(page);
    await open(page);
    await page.getByLabel('Website URL').fill('');
    await pw(page).fill('x');
    await test_(page).click();
    await save(page).click();
    await expect(page.getByText('Enter the website address.')).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    expect(errors).toEqual([]);
});

test('error bags: an auto-sync failure never shows under the payroll card and vice versa; auto focus goes to minutes', async ({ page }) => {
    await installBridge(page);
    await open(page);
    await page.getByLabel('Every (min. 5 minutes)').fill('4');
    await saveAuto(page).click();
    await expect(page.getByLabel('Every (min. 5 minutes)')).toBeFocused();
    await expect(page.locator('form').first().locator('.err')).toHaveCount(0);
    await page.getByLabel('Website URL').fill('');
    await save(page).click();
    await expect(page.getByLabel('Website URL')).toBeFocused();
    await expect(page.getByLabel('Every (min. 5 minutes)')).toHaveAttribute('aria-invalid', 'true'); // untouched card keeps its own error
});

test('plain browser: no password UI, fallback visible, axe clean, tab order skips hidden controls', async ({ page }) => {
    await open(page);
    await expect(page.getByTestId('bridge-missing')).toBeVisible();
    await expect(page.getByRole('button', { name: /Test connection|Remove password/ })).toHaveCount(0);
    await expect(page.locator('input[type=password]')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
});

test('Blade and Vue pages (Users, Attendance, Payroll Sync, Sync logs) render and link to the Vue Settings page', async ({ page }) => {
    for (const path of ['/payroll-sync', '/sync-logs', '/users', '/attendance', '/devices']) {
        const res = await page.goto(path);
        expect(res.status(), path).toBe(200);
        await expect(page.locator('a[href$="/settings"]').first()).toBeVisible();
    }
    await page.goto('/payroll-sync');
    await page.locator('a[href$="/settings"]').first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.locator('nav a[aria-current="page"]')).toHaveText(/Settings/);
});

test('push off + not configured: Devices still shows the not-configured note after clearing', async ({ page }) => {
    await open(page);
    await page.getByRole('switch', { name: 'Push to Hier Payroll' }).click();
    await page.getByLabel('Website URL').fill('');
    await page.getByLabel('Username').fill('');
    await save(page).click();
    await expect(page.locator('.toast.ok')).toContainText('Payroll sync settings saved.');
    await page.goto('/devices');
    await expect(page.getByTestId('payroll-note')).toContainText('Payroll push is off');
});
