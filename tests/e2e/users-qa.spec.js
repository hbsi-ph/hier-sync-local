import { axeViolations, expect, mockUserSave, removeSeededUsers, resetSettings, seedUsers, setSettings, test, userRow } from './fixtures';

// Independent QA probes for phase 4 (Users) and for the shared FormField change. Scratch DB only.
const PEOPLE = [
    { enroll: 7, name: 'Jane Cruz', card: '0004521873' },
    { enroll: 12, name: '', card: null, enabled: false },
    { enroll: 15, name: 'Maria Co', display_name: 'Maria Concepcion Dela Cruz', card: '88213' },
    { enroll: 21, name: '李小龍', card: '7731902' },
    { enroll: 22, name: '𠮷野 Taro', card: null },
    { enroll: 40, name: 'Jane Cruz', card: '1002003' },
    { enroll: 7, device: 'Back office', name: '', card: null, enabled: false },
    { enroll: 31, name: 'Averyveryverylongsurnamewithoutanyspacesthatkeepsgoingandgoi', card: '123456' },
];
test.beforeEach(() => seedUsers(PEOPLE, 120));
test.afterEach(() => { removeSeededUsers(); resetSettings(); });

const shots = process.env.QA_SHOTS ?? process.env.TEMP ?? '.';
const edit = (page, name) => page.getByRole('button', { name });
const dlg = (page) => page.getByRole('dialog', { name: 'Edit user' });
const noScroll = (page) => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
const open = async (page, url = '/users') => { await page.goto(url); await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible(); };

for (const [w, h] of [[1200, 800], [861, 700], [720, 560], [600, 400]]) {
    for (const scheme of ['light', 'dark']) {
        test(`users ${w}x${h} ${scheme}: no sideways scroll, axe on page and dialog, dialog inside viewport`, async ({ page }) => {
            const errors = [];
            page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
            await page.emulateMedia({ colorScheme: scheme });
            await page.setViewportSize({ width: w, height: h });
            await open(page);
            const s = await noScroll(page);
            expect(s.sw).toBeLessThanOrEqual(s.cw);
            expect(await axeViolations(page)).toEqual([]);
            await page.screenshot({ path: `${shots}/u4-${w}-${scheme}.png`, fullPage: true });
            await edit(page, 'Edit Jane Cruz, #7, on Main entrance').click();
            await expect(dlg(page)).toBeVisible();
            expect(await axeViolations(page)).toEqual([]);
            // error state: duplicate card via the real server
            await dlg(page).getByLabel("Card number").fill('1002003');
            await page.getByRole('button', { name: 'Save to device' }).click();
            await expect(page.getByText(/already assigned/)).toBeVisible({ timeout: 15000 });
            expect(await axeViolations(page)).toEqual([]);
            const box = await page.getByRole('button', { name: 'Save to device' }).boundingBox();
            expect(box.y + box.height).toBeLessThanOrEqual(h);
            expect(box.y).toBeGreaterThanOrEqual(0);
            await page.screenshot({ path: `${shots}/u4-${w}-${scheme}-dlgerr.png` });
            expect(errors).toEqual([]);
        });
    }
}

test('duplicate card compared numerically (leading zeros), field error, focus, no toast', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: /^Edit .*#15/ }).first().click();
    await dlg(page).getByLabel("Card number").fill('0001002003');
    await page.getByRole('button', { name: 'Save to device' }).click();
    const err = page.locator('.err', { hasText: /already assigned/ });
    await expect(err).toBeVisible({ timeout: 15000 });
    await expect(dlg(page).getByLabel("Card number")).toBeFocused();
    await expect(dlg(page).getByLabel("Card number")).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('.toast')).toHaveCount(0);
    expect(await userRow(15)).toMatchObject({ card_number: '88213' });
});

test('card field: typed, pasted and long input is reduced to at most ten digits', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: /^Edit .*#21/ }).first().click();
    const card = dlg(page).getByLabel("Card number");
    await card.fill('');
    await card.pressSequentially('12ab 34-56x7890123');
    await expect(card).toHaveValue('1234567890');
    await card.fill('');
    await page.evaluate(() => {
        const i = document.querySelector('input[name=card_number]');
        i.focus();
        const dt = new DataTransfer();
        dt.setData('text', ' 55 66-77 88 99 00 11 ');
        i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await expect(card).toHaveValue('5566778899');
});

test('saving starts with an immediate polite status, locks the dialog, ignores Esc and double submit, then success restores focus', async ({ page }) => {
    const calls = await mockUserSave(page, { mode: 'ok', message: 'Updated #7 on Main entrance.', delayMs: 10000 });
    await open(page);
    const btn = edit(page, 'Edit Jane Cruz, #7, on Main entrance');
    await btn.click();
    await dlg(page).getByLabel("Name").press('Enter');
    const status = page.getByTestId('dialog-status');
    await expect(status).toHaveText('Saving to device…', { timeout: 1500 });
    expect(await status.getAttribute('role')).toBe('status');
    const save = page.getByRole('button', { name: /^Saving to device/ });
    await expect(save).toHaveAttribute('aria-busy', 'true');
    await expect(save).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('button', { name: 'Cancel' })).toHaveAttribute('aria-disabled', 'true');
    await expect(dlg(page).getByLabel("Name")).toHaveAttribute('readonly', '');
    await expect(dlg(page).getByLabel("Card number")).toHaveAttribute('readonly', '');
    await expect(page.getByRole('switch', { name: 'Enabled' })).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
    await expect(dlg(page)).toBeVisible();
    await dlg(page).getByLabel("Name").press('Enter');
    await save.click({ force: true });
    await expect(status).toHaveText('Still waiting for the device…', { timeout: 10000 });
    await expect(dlg(page)).toBeHidden({ timeout: 15000 });
    expect(calls.length).toBe(1);
    await expect(btn).toBeFocused();
    await expect(page.locator('.toast.ok')).toContainText('Updated #7');
});

test('flash error keeps the dialog open with typed values and focus on Save; Esc then restores the Edit button', async ({ page }) => {
    await mockUserSave(page, { mode: 'error', message: 'Could not reach Main entrance.' });
    await open(page);
    const btn = edit(page, 'Edit Jane Cruz, #7, on Main entrance');
    await btn.click();
    await dlg(page).getByLabel("Name").fill('Jane Q Cruz');
    await page.getByRole('button', { name: 'Save to device' }).click();
    await expect(page.locator('.toast.error')).toContainText('Could not reach');
    await expect(dlg(page)).toBeVisible();
    await expect(dlg(page).getByLabel("Name")).toHaveValue('Jane Q Cruz');
    await expect(page.getByRole('button', { name: 'Save to device' })).toBeFocused();
    await expect(dlg(page).getByLabel("Name")).not.toHaveAttribute('readonly', '');
    await page.keyboard.press('Escape');
    await expect(btn).toBeFocused();
    // abandoned edits are dropped on reopen
    await btn.click();
    await expect(dlg(page).getByLabel("Name")).toHaveValue('Jane Cruz');
});

test('row leaves the list after a save: focus on the User list heading and the count is announced', async ({ page }) => {
    await mockUserSave(page, { mode: 'ok', message: 'Updated #21.' });
    await open(page, '/users?q=7731902');
    await expect(page.locator('.usertable tbody tr')).toHaveCount(1);
    await page.getByRole('button', { name: /^Edit .*#21/ }).click();
    await dlg(page).getByLabel("Card number").fill('');
    await page.getByRole('button', { name: 'Save to device' }).click();
    await expect(dlg(page)).toBeHidden({ timeout: 10000 });
    await expect(page.getByRole('heading', { name: 'User list' })).toBeFocused();
    await expect(page.locator('.thead [role=status]')).toHaveText('No users match these filters.');
});

test('keyboard only: filter, open Edit, change, save, focus back', async ({ page }) => {
    await mockUserSave(page, { mode: 'ok', message: 'Updated #40.' });
    await open(page);
    await page.getByLabel('Search').focus();
    await page.keyboard.type('1002003');
    await page.keyboard.press('Enter');
    await expect(page.locator('.usertable tbody tr')).toHaveCount(1);
    const btn = page.getByRole('button', { name: /^Edit .*#40/ });
    await btn.focus();
    await page.keyboard.press('Enter');
    await expect(dlg(page)).toBeVisible();
    await expect(dlg(page).getByLabel("Name")).toBeFocused();
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); // card, switch
    await page.keyboard.press('Space');
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); // cancel, save
    await expect(page.getByRole('button', { name: 'Save to device' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dlg(page)).toBeHidden({ timeout: 10000 });
    await expect(btn).toBeFocused();
});

test('filters: sub line uses the filtered total, whitespace search ignored, no focus refresh request', async ({ page }) => {
    await open(page);
    const total = Number((await page.locator('.sub').innerText()).match(/([\d,]+) users?/)[1].replace(',', ''));
    expect(total).toBeGreaterThan(100);
    await page.getByLabel('Search').fill('1002003');
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(page.locator('.sub')).toHaveText(/^1 user\./);
    await expect(page.locator('.thead [role=status]')).toHaveText(/^1 user, page 1 of 1\.$/);
    await page.getByRole('button', { name: 'Reset' }).first().click();
    await expect(page.getByLabel('Device')).toBeFocused();
    await page.getByLabel('Search').fill('   ');
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(page.getByRole('button', { name: 'Reset' })).toHaveCount(0);
    let n = 0;
    page.on('request', (r) => { if (r.url().includes('/users')) n++; });
    await page.waitForTimeout(10500);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(500);
    expect(n).toBe(0);
});

test('literal % and _ and typed bad URLs', async ({ page }) => {
    await open(page, '/users?q=%25');
    await expect(page.locator('.usertable')).toHaveCount(0);
    await expect(page.getByText("No users match these filters").first()).toBeVisible();
    for (const [qs, label] of [['device_id=abc&q=jane', 'Device'], ['device_id[]=1', 'Device'], [`q=${'x'.repeat(101)}&device_id=1`, 'Search'], ['q[]=x', 'Search']]) {
        const res = await page.goto(`/users?${qs}`);
        expect(res.status(), qs).toBeLessThan(400);
        await expect(page.getByLabel(label, { exact: true }), qs).toHaveAttribute('aria-invalid', 'true');
        await expect(page.getByLabel(label, { exact: true }), qs).toBeFocused();
    }
    for (const q of ['page=999', 'page=0', 'page=abc', 'page=-3']) {
        const res = await page.goto(`/users?${q}`);
        expect(res.status(), q).toBeLessThan(400);
        await expect(page.locator('.usertable tbody tr').first()).toBeVisible();
        await expect(page.locator('[aria-invalid=true]')).toHaveCount(0);
    }
});

test('pagination keeps focus on the list heading and filters', async ({ page }) => {
    await open(page, '/users?device_id=1');
    const next = page.getByRole('navigation', { name: 'User pages' }).getByRole('link', { name: /Next/ });
    await next.click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByRole('heading', { name: 'User list' })).toBeFocused();
    await expect(page.locator('.thead [role=status]')).toContainText('page 2 of');
    await expect(page.getByLabel('Device')).not.toHaveValue('');
});

test('table: unique Edit names, status pills with text and icon, Device stores line, none for empty card, zero body tab stops', async ({ page }) => {
    await open(page);
    const names = await page.locator('.usertable tbody button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')));
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('Edit Jane Cruz, #7, on Main entrance');
    expect(names).toContain('Edit Unnamed, #12, on Main entrance');
    await expect(page.locator('.usertable tbody tr', { hasText: 'Maria Concepcion Dela Cruz' })).toContainText('Device stores: Maria Co');
    expect(await page.locator('.usertable tbody [tabindex]:not(button), .usertable tbody a').count()).toBe(0);
    const pills = await page.locator('.usertable tbody .pill').evaluateAll((ps) => [...new Set(ps.map((p) => `${p.textContent.trim()}:${!!p.querySelector('svg')}:${p.className}`))]);
    expect(pills.some((p) => p.startsWith('Enabled:true') && p.includes('good'))).toBe(true);
    const dis = pills.find((p) => p.startsWith('Disabled:true'));
    expect(dis).toBeTruthy();
    expect(dis).not.toMatch(/bad/);
});

test('FormField regression: Settings interval (number) keeps decimals typed key by key and saves; URL and username still bind', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    const interval = page.getByLabel('Auto push interval (minutes)');
    await interval.fill('');
    await interval.pressSequentially('7');
    await expect(interval).toHaveValue('7');
    await interval.pressSequentially('.');
    await interval.pressSequentially('5');
    await expect(interval).toHaveValue('7.5'); // a v-model number input keeps "7." while typing
    await interval.fill('12');
    await page.getByLabel('Username').fill('qa-user');
    await page.getByLabel('Website URL').fill('https://payroll.example.test/x');
    await page.getByRole('button', { name: /^Save settings/ }).click();
    await expect(page.locator('.toast.ok')).toContainText('saved');
    await page.reload();
    await expect(page.getByLabel('Auto push interval (minutes)')).toHaveValue('12');
    await expect(page.getByLabel('Username')).toHaveValue('qa-user');
    setSettings({ push_url: 'https://payroll.example.test', push_username: 'sync-user' });
});

test('FormField regression: Sync logs date inputs still report a half-typed date and bind complete dates; Devices dialog fields bind', async ({ page }) => {
    await page.goto('/sync-logs');
    await page.getByLabel('From').click();
    await page.keyboard.type('12');
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(page.getByText('Enter a complete date.')).toBeVisible();
    await page.getByLabel('From').fill('2020-01-01');
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(page).toHaveURL(/from=2020-01-01/);
    await page.goto('/devices');
    await page.getByRole('button', { name: /^Add device/ }).first().click();
    const add=page.getByRole("dialog");
    await add.getByLabel("Device name").fill('QA door');
    await add.getByLabel('IP address or hostname').fill('10.0.0.9');
    await expect(add.getByLabel("Port")).toHaveValue('4370');
    await add.getByLabel("Port").fill('99999');
    await page.getByRole('button', { name: /^Add device/ }).last().click();
    await expect(page.getByText(/1 to 65535|port/i).first()).toBeVisible();
});

test('forced colours and reduced motion on Users and the dialog', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 720, height: 560 });
    await open(page);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: /^Edit .*#21/ }).click();
    expect(await axeViolations(page)).toEqual([]);
    const anim = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => { const c = getComputedStyle(e); return c.animationName !== 'none' && parseFloat(c.animationDuration) > 0.01; }).length);
    expect(anim).toBe(0);
});

test('scroll region: how long keyboard scrolling takes (does the 600 ms wait hide anything?)', async ({ page }) => {
    await page.setViewportSize({ width: 720, height: 560 });
    await open(page);
    const region = page.getByRole('region', { name: 'User list' });
    await region.focus();
    expect(await region.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    const t0 = Date.now();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => region.evaluate((e) => e.scrollLeft), { timeout: 3000 }).toBeGreaterThan(0);
    const ms = Date.now() - t0;
    console.log('QA scroll latency ms', ms, 'css scroll-behavior', await region.evaluate((e) => getComputedStyle(e).scrollBehavior));
    expect(ms).toBeLessThan(1500);
});
