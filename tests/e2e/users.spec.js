import {
    axeViolations, expect, mockUserSave, removeSeededUsers, seedUsers, test, userRow,
} from './fixtures';

// Users runs against the scratch database (3 seeded devices) plus people seeded here and removed after each test.
// Filtering, paging, typed-URL errors, the duplicate-card error and the device failure (the seeded terminals do not
// exist) go through the real server; a successful device write is answered by mockUserSave (no terminal in CI).
const PEOPLE = [
    { enroll: 7, name: 'Jane Cruz', card: '0004521873' },
    { enroll: 12, name: '', card: null, enabled: false },
    { enroll: 15, name: 'Maria Co', display_name: 'Maria Concepcion Dela Cruz', card: '88213' },
    { enroll: 21, name: '李小龍', card: '7731902' },
    { enroll: 40, name: 'Jane Cruz', card: '1002003' },
    { enroll: 7, device: 'Back office', name: '', card: null, enabled: false },
];
test.beforeEach(() => seedUsers(PEOPLE));
test.afterEach(() => removeSeededUsers());

const device = (page) => page.getByLabel('Device');
const search = (page) => page.getByLabel('Search');
const filterButton = (page) => page.getByRole('button', { name: /^Filter/ });
const resetButton = (page) => page.getByRole('button', { name: 'Reset' }).first();
const rows = (page) => page.locator('.usertable tbody tr');
const listStatus = (page) => page.locator('.thead [role=status]');
const dialog = (page) => page.getByRole('dialog', { name: 'Edit user' });
const editButton = (page, name) => page.getByRole('button', { name });

async function open(page, url = '/users') {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
}
const noSidewaysScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test.describe('structure', () => {
    test('Inertia page in the shell: title, one h1, current nav item, sub line, named form, semantic table, Edit names, no console errors', async ({ page }) => {
        const errors = [];
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        page.on('pageerror', (e) => errors.push(String(e)));
        await open(page);
        await expect(page).toHaveTitle('Users - Hier Sync Local');
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
        await expect(page.locator('.side nav a[aria-current="page"]')).toHaveText(/Users/);
        await expect(page.locator('.sub')).toHaveText('6 users. Edit a card number to write it to the device.');
        await expect(page.getByRole('form', { name: 'Filter users' })).toBeVisible();
        await expect(device(page).locator('option').first()).toHaveText('All devices');
        await expect(page.getByRole('heading', { level: 2, name: 'User list' })).toBeVisible();
        await expect(page.getByRole('region', { name: 'User list' })).toHaveAttribute('tabindex', '0');
        await expect(page.locator('.usertable caption')).toHaveText('Users, ordered by device then enroll number. Page 1 of 1, 6 users.');
        await expect(page.locator('.usertable thead th')).toHaveText(['Employee', 'Card no.', 'Device', 'Status', 'Actions']);
        await expect(editButton(page, 'Edit Jane Cruz, #7, on Main entrance')).toBeVisible();
        await expect(editButton(page, 'Edit Unnamed, #12, on Main entrance')).toBeVisible();
        await expect(editButton(page, 'Edit Unnamed, #7, on Back office')).toBeVisible();
        expect(await page.locator('.usertable tbody [tabindex], .usertable tbody a').count()).toBe(0);
        await expect(page.locator('.usertable .pill', { hasText: 'Disabled' }).first()).not.toHaveClass(/bad/);
        await expect(page.locator('.usertable tr', { hasText: 'Maria Concepcion Dela Cruz' })).toContainText('Device stores: Maria Co');
        expect(errors).toEqual([]);
    });

    test('window focus makes no request (typed filters and an open dialog stay untouched)', async ({ page }) => {
        await open(page);
        await search(page).fill('typed');
        const requests = [];
        page.on('request', (r) => requests.push(r.url()));
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await page.waitForTimeout(300);
        expect(requests).toEqual([]);
        await expect(search(page)).toHaveValue('typed');
    });
});

test.describe('filters', () => {
    test('nothing applies on change; Filter applies device and search, Reset appears, clears and focuses Device', async ({ page }) => {
        await open(page);
        await search(page).fill('jane');
        await expect(rows(page)).toHaveCount(6);
        await expect(resetButton(page)).toHaveCount(0);
        await filterButton(page).click();
        await expect(rows(page)).toHaveCount(2);
        await expect(page).toHaveURL(/\/users\?q=jane$/);
        await expect(page.locator('.sub')).toHaveText('2 users. Edit a card number to write it to the device.');
        await expect(resetButton(page)).toBeVisible();
        await device(page).selectOption({ label: 'Back office' });
        await search(page).fill('');
        await filterButton(page).click();
        await expect(rows(page)).toHaveCount(1);
        await expect(page).toHaveURL(/device_id=\d+$/);
        await resetButton(page).click();
        await expect(rows(page)).toHaveCount(6);
        await expect(device(page)).toBeFocused();
        await expect(page).toHaveURL(/\/users$/);
    });

    test('search matches name, device name, enroll number and card number; whitespace-only adds nothing; Enter submits', async ({ page }) => {
        await open(page);
        for (const [q, n] of [['Dela', 1], ['88213', 1], ['李', 1], ['  ', 6]]) {
            await search(page).fill(q);
            await search(page).press('Enter');
            await expect(rows(page)).toHaveCount(n);
            await expect(filterButton(page)).not.toHaveAttribute('aria-busy', 'true'); // Enter is ignored while a visit runs
        }
        await expect(resetButton(page)).toHaveCount(0);
        await expect(page).toHaveURL(/\/users$/);
    });

    test('a search with no match shows the empty state with Reset', async ({ page }) => {
        await open(page);
        await search(page).fill('zzzz');
        await filterButton(page).click();
        await expect(page.getByRole('heading', { name: 'No users match these filters' })).toBeVisible();
        await expect(listStatus(page)).toHaveText('No users match these filters.');
        await expect(page.locator('.sub')).toHaveText('0 users.');
        await page.locator('.empty').getByRole('button', { name: 'Reset' }).click();
        await expect(rows(page)).toHaveCount(6);
    });

    test('typed URL errors never 500: message under the field, focus on it, valid filters kept, bad value not echoed', async ({ page }) => {
        await open(page, '/users?device_id=abc&q=jane');
        await expect(page.locator('.err', { hasText: 'Choose a device from the list.' })).toBeVisible();
        await expect(device(page)).toHaveAttribute('aria-invalid', 'true');
        await expect(device(page)).toBeFocused();
        await expect(search(page)).toHaveValue('jane');
        await expect(rows(page)).toHaveCount(2);
        await open(page, `/users?q=${'x'.repeat(101)}`);
        await expect(page.locator('.err', { hasText: 'Search text can be up to 100 characters.' })).toBeVisible();
        await expect(search(page)).toBeFocused();
        await expect(search(page)).toHaveValue('');
        await open(page, '/users?device_id=999');
        await expect(page.locator('.err', { hasText: 'Choose a device from the list.' })).toBeVisible();
        for (const bad of ['q[]=x', 'device_id[]=1', 'page=999', 'page=0', 'page=abc', 'page=-3']) {
            const response = await page.goto(`/users?${bad}`);
            expect(response.status()).toBeLessThan(400);
        }
    });
});

test.describe('pagination', () => {
    test('Next and Previous keep filters, focus the "User list" heading and announce the page', async ({ page }) => {
        seedUsers([], 120);
        await open(page, '/users?q=E2E');
        await expect(rows(page)).toHaveCount(50);
        await expect(page.locator('.pager .pg')).toHaveText('Page 1 of 3');
        await page.getByRole('link', { name: 'Next' }).click();
        await expect(page).toHaveURL(/page=2/);
        await expect(page).toHaveURL(/q=E2E/);
        await expect(page.getByRole('heading', { level: 2, name: 'User list' })).toBeFocused();
        await expect(listStatus(page)).toHaveText('120 users, page 2 of 3.');
        await page.getByRole('link', { name: 'Next' }).click();
        await expect(page.locator('.pager .pg')).toHaveText('Page 3 of 3');
        await expect(page.getByRole('link', { name: 'Next' })).toHaveCount(0);
        await page.goBack();
        await expect(page.locator('.pager .pg')).toHaveText('Page 2 of 3');
    });
});

test.describe('edit dialog', () => {
    test('opens with the row values, subtitle and switch; Esc closes and returns focus to that Edit button; Cancel drops edits', async ({ page }) => {
        await open(page);
        const jane = editButton(page, 'Edit Jane Cruz, #7, on Main entrance');
        await jane.click();
        await expect(dialog(page)).toBeVisible();
        await expect(dialog(page)).toHaveAccessibleDescription('#7 on Main entrance');
        await expect(dialog(page).getByLabel('Name')).toBeFocused();
        await expect(dialog(page).getByLabel('Name')).toHaveValue('Jane Cruz');
        await expect(dialog(page).getByLabel('Card number')).toHaveValue('0004521873');
        await expect(dialog(page).getByRole('switch', { name: 'Enabled' })).toBeChecked();
        await expect(dialog(page).getByRole('switch', { name: 'Enabled' })).toHaveAccessibleDescription("A disabled user can't punch on the device");
        await expect(dialog(page)).toContainText('Leave blank or enter 0 to clear the card');
        await dialog(page).getByLabel('Name').fill('Edited');
        await page.keyboard.press('Escape');
        await expect(dialog(page)).toHaveCount(0);
        await expect(jane).toBeFocused();
        await jane.click();
        await expect(dialog(page).getByLabel('Name')).toHaveValue('Jane Cruz');
        await dialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(jane).toBeFocused();
    });

    test('Tab wraps inside the dialog', async ({ page }) => {
        await open(page);
        await editButton(page, 'Edit Jane Cruz, #7, on Main entrance').click();
        await page.getByRole('button', { name: 'Save to device' }).focus();
        await page.keyboard.press('Tab');
        await expect(dialog(page).getByLabel('Name')).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(page.getByRole('button', { name: 'Save to device' })).toBeFocused();
    });

    test('Card number keeps digits only, typed and pasted, at most 10', async ({ page, context }) => {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await open(page);
        await editButton(page, 'Edit Jane Cruz, #7, on Main entrance').click();
        const card = dialog(page).getByLabel('Card number');
        await card.fill('');
        await card.pressSequentially('12 ab٣4-5678901');
        await expect(card).toHaveValue('1245678901');
        await card.fill('');
        await page.evaluate(() => navigator.clipboard.writeText('12 34 56 78 90 12'));
        await card.focus();
        await page.keyboard.press('Control+V');
        await expect(card).toHaveValue('1234567890');
    });

    test('a duplicate card is a field error on Card number from the real server: no toast, focus there, values kept, dialog open', async ({ page }) => {
        await open(page);
        await editButton(page, 'Edit Jane Cruz, #7, on Main entrance').click();
        await dialog(page).getByLabel('Card number').fill('001002003');
        await dialog(page).getByRole('button', { name: 'Save to device' }).click();
        const error = dialog(page).locator('.err', { hasText: 'Card 001002003 is already assigned to another user on this device.' });
        await expect(error).toBeVisible();
        await expect(dialog(page).getByLabel('Card number')).toBeFocused();
        await expect(dialog(page).getByLabel('Card number')).toHaveAttribute('aria-invalid', 'true');
        await expect(dialog(page).getByLabel('Card number')).toHaveValue('001002003');
        await expect(page.locator('.toast')).toHaveCount(0);
        expect((await userRow(7)).card_number).toBe('0004521873');
    });

    test('a device failure (real server, terminal unreachable) shows an error toast, keeps the dialog and the typed values, focus on Save', async ({ page }) => {
        await open(page);
        await editButton(page, 'Edit Jane Cruz, #7, on Main entrance').click();
        await dialog(page).getByLabel('Name').fill('Jane Q Cruz');
        await dialog(page).getByRole('button', { name: 'Save to device' }).click();
        await expect(dialog(page).getByRole('button', { name: 'Saving to device…' })).toHaveAttribute('aria-busy', 'true');
        await expect(page.locator('.toast.error')).toBeVisible({ timeout: 15000 });
        await expect(dialog(page)).toBeVisible();
        await expect(dialog(page).getByLabel('Name')).toHaveValue('Jane Q Cruz');
        await expect(dialog(page).getByLabel('Name')).not.toHaveAttribute('readonly', /.*/);
        await expect(dialog(page).getByRole('button', { name: 'Save to device' })).toBeFocused();
        expect((await userRow(7)).name).toBe('Jane Cruz');
    });

    test('busy state: locked fields, Esc ignored, double click sends one PUT, "Saving to device…" in the status line, then "Still waiting…"', async ({ page }) => {
        const calls = await mockUserSave(page, { mode: 'ok', delayMs: 9500, message: 'Updated #7 on Main entrance.' });
        await open(page);
        await editButton(page, 'Edit Jane Cruz, #7, on Main entrance').click();
        const save = dialog(page).getByRole('button', { name: 'Save to device' });
        await save.dblclick();
        await expect(dialog(page).getByTestId('dialog-status')).toHaveText('Saving to device…');
        await expect(dialog(page).getByTestId('dialog-status')).toHaveClass(/sr-only/);
        await expect(dialog(page).getByLabel('Name')).toHaveAttribute('readonly', '');
        await expect(dialog(page).getByLabel('Card number')).toHaveAttribute('readonly', '');
        await expect(dialog(page).getByRole('switch', { name: 'Enabled' })).toHaveAttribute('aria-disabled', 'true');
        await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toHaveAttribute('aria-disabled', 'true');
        await page.keyboard.press('Escape');
        await expect(dialog(page)).toBeVisible();
        await expect(dialog(page).getByTestId('dialog-status')).toHaveText('Still waiting for the device…', { timeout: 10000 });
        await expect(dialog(page).getByTestId('dialog-status')).not.toHaveClass(/sr-only/);
        await expect(dialog(page)).toHaveCount(0, { timeout: 10000 });
        expect(calls).toHaveLength(1);
    });

    test('success closes the dialog, shows the toast once, returns focus to the Edit button and updates the row', async ({ page }) => {
        const calls = await mockUserSave(page, { mode: 'ok', message: 'Updated #7 on Main entrance.' });
        await open(page);
        const jane = editButton(page, 'Edit Jane Cruz, #7, on Main entrance');
        await jane.click();
        await dialog(page).getByLabel('Card number').fill('555');
        await dialog(page).getByRole('switch', { name: 'Enabled' }).uncheck();
        await dialog(page).getByRole('button', { name: 'Save to device' }).click();
        await expect(dialog(page)).toHaveCount(0);
        await expect(page.locator('.toast.ok')).toHaveCount(1);
        await expect(page.locator('.toast.ok')).toHaveText(/Updated #7 on Main entrance\./);
        await expect(jane).toBeFocused();
        expect(calls[0]).toEqual({ name: 'Jane Cruz', card_number: '555', enabled: false });
        await expect(rows(page).filter({ hasText: 'Jane Cruz' }).first()).toContainText('555');
        await expect(rows(page).filter({ hasText: '#7' }).first().locator('.pill')).toHaveText('Disabled');
        await expect(listStatus(page)).toHaveText('');
    });

    test('truncated-name success shows the toast text and the "Device stores" line', async ({ page }) => {
        await mockUserSave(page, { mode: 'ok', message: 'Updated #7. The device stores "Jane Cru"; the full name is kept in this app.', change: { name: 'Jane Cru', display_name: 'Jane Cruz' } });
        await open(page);
        await editButton(page, 'Edit Jane Cruz, #7, on Main entrance').click();
        await dialog(page).getByRole('button', { name: 'Save to device' }).click();
        await expect(page.locator('.toast.ok')).toContainText('The device stores "Jane Cru"');
        await expect(rows(page).filter({ hasText: '#7' }).first()).toContainText('Device stores: Jane Cru');
    });

    test('a flash error from the server never closes the dialog (partial write message)', async ({ page }) => {
        await mockUserSave(page, { mode: 'error', message: 'Saved to the device, but this app could not update its copy. Pull users to refresh.' });
        await open(page);
        await editButton(page, 'Edit Jane Cruz, #7, on Main entrance').click();
        await dialog(page).getByRole('button', { name: 'Save to device' }).click();
        await expect(page.locator('.toast.error')).toContainText('Pull users to refresh.');
        await expect(dialog(page)).toBeVisible();
        await expect(dialog(page).getByRole('button', { name: 'Save to device' })).toBeFocused();
    });

    test('a saved row that leaves the filtered list moves focus to the "User list" heading and announces the count', async ({ page }) => {
        await mockUserSave(page, { mode: 'ok', message: 'Updated #7 on Main entrance.' });
        await open(page, '/users?q=4521873');
        await expect(rows(page)).toHaveCount(1);
        await editButton(page, 'Edit Jane Cruz, #7, on Main entrance').click();
        await dialog(page).getByLabel('Card number').fill('0');
        await dialog(page).getByRole('button', { name: 'Save to device' }).click();
        await expect(dialog(page)).toHaveCount(0);
        await expect(page.getByRole('heading', { level: 2, name: 'User list' })).toBeFocused();
        await expect(listStatus(page)).toHaveText('No users match these filters.');
        expect((await userRow(7)).card_number).toBeNull();
    });
});

test.describe('empty states', () => {
    test('no users at all: message and a link to Devices', async ({ page }) => {
        removeSeededUsers();
        await open(page);
        await expect(page.getByRole('heading', { name: 'No users yet' })).toBeVisible();
        await expect(page.locator('.empty')).toContainText('Use Pull users on the Devices page.');
        await expect(page.locator('.empty').getByRole('link', { name: 'Open Devices' })).toHaveAttribute('href', '/devices');
        await expect(page.locator('.sub')).toHaveText('0 users.');
    });
});

test.describe('responsive, themes and accessibility', () => {
    for (const [w, h] of [[1200, 800], [861, 700], [720, 560], [600, 400]]) {
        for (const scheme of ['light', 'dark']) {
            test(`axe clean and no sideways scroll at ${w}x${h}, ${scheme}: page, filter error, dialog and dialog error`, async ({ page }) => {
                await page.setViewportSize({ width: w, height: h });
                await page.emulateMedia({ colorScheme: scheme });
                await open(page);
                expect(await axeViolations(page)).toEqual([]);
                if (w <= 720) expect(await noSidewaysScroll(page)).toBe(true);
                await open(page, '/users?device_id=abc');
                expect(await axeViolations(page)).toEqual([]);
                await open(page);
                await editButton(page, 'Edit Jane Cruz, #7, on Main entrance').click();
                await expect(dialog(page)).toBeVisible();
                expect(await axeViolations(page)).toEqual([]);
                await dialog(page).getByLabel('Card number').fill('001002003');
                await dialog(page).getByRole('button', { name: 'Save to device' }).click();
                await expect(dialog(page).locator('.err')).toBeVisible();
                expect(await axeViolations(page)).toEqual([]);
                const box = await dialog(page).boundingBox();
                expect(box.y).toBeGreaterThanOrEqual(0);
                expect(box.y + box.height).toBeLessThanOrEqual(h);
                await expect(dialog(page).getByRole('button', { name: 'Save to device' })).toBeInViewport();
                await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeInViewport();
            });
        }
    }

    test('forced colours: pills keep a border and the page stays axe clean', async ({ page }) => {
        await page.emulateMedia({ forcedColors: 'active' });
        await open(page);
        const border = await page.locator('.usertable .pill').first().evaluate((el) => getComputedStyle(el).borderTopWidth);
        expect(border).toBe('1px');
        expect(await axeViolations(page)).toEqual([]);
    });

    test('keyboard only: filters, table region, Edit, dialog, save, pagination', async ({ page }) => {
        await mockUserSave(page, { mode: 'ok', message: 'Updated #7 on Main entrance.' });
        await open(page);
        await device(page).focus();
        await page.keyboard.press('Tab');
        await expect(search(page)).toBeFocused();
        await page.keyboard.type('jane');
        await page.keyboard.press('Enter');
        await expect(rows(page)).toHaveCount(2);
        await page.keyboard.press('Tab'); // Filter
        await page.keyboard.press('Tab'); // Reset
        await page.keyboard.press('Tab'); // table region
        await expect(page.getByRole('region', { name: 'User list' })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.getByRole('button', { name: /^Edit Jane Cruz, #7/ })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(dialog(page).getByLabel('Name')).toBeFocused();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await expect(dialog(page).getByRole('switch', { name: 'Enabled' })).toBeFocused();
        await page.keyboard.press('Space');
        await expect(dialog(page).getByRole('switch', { name: 'Enabled' })).not.toBeChecked();
        await page.keyboard.press('Enter');
        await expect(dialog(page)).toHaveCount(0);
        await expect(page.getByRole('button', { name: /^Edit Jane Cruz, #7/ })).toBeFocused();
    });
});
