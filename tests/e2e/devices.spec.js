import { card, expect, openDevices, test } from './fixtures';

const MAIN = 'Main entrance';
const WAREHOUSE = 'Warehouse gate';
const BACK = 'Back office';
const more = (page, name) => page.getByRole('button', { name: `More actions, ${name}` });

test.describe('Devices page: structure', () => {
    test('shell, six-item nav, one-row stats strip, summary line and no page-level payroll note', async ({ page }) => {
        await openDevices(page);
        await expect(page).toHaveTitle('Devices - Hier Sync Local');
        await expect(page.getByRole('banner')).toBeVisible();
        const nav = page.getByRole('navigation', { name: 'Main' });
        await expect(nav.getByRole('link')).toHaveText(['Devices', 'Users', 'Attendance', 'Payroll Sync', 'Sync logs', 'Settings']);
        await expect(nav.getByRole('link', { name: 'Devices' })).toHaveAttribute('aria-current', 'page');
        await expect(nav.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
        await expect(page.locator('ul.stats li')).toHaveCount(4);
        const tops = await page.locator('ul.stats li').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
        expect(new Set(tops).size).toBe(1);

        const summary = page.getByTestId('autosum');
        await expect(summary).toContainText('Auto sync: every 1 h 30 min');
        await expect(summary.getByRole('link', { name: 'Change in Settings' })).toHaveAttribute('href', '/settings');
        await expect(page.getByTestId('payroll-note')).toHaveCount(0);
        await expect(page.locator('main input:not([role="switch"]):not(dialog input)')).toHaveCount(0); // no auto sync form on Devices
    });

    test('card: header, Device link, Payroll link, numbers line, only Pull logs on the card', async ({ page }) => {
        await openDevices(page);
        const c = card(page, MAIN);
        await expect(c.locator('.addr .seg')).toHaveText(['192.168.1.201:4370', 'Machine 1', 'Serial CJDE204860123']);
        await expect(c.locator('.links dt')).toHaveText(['Device link', 'Payroll link']);
        await expect(c.getByText('Connected', { exact: true })).toBeVisible();
        await expect(c.getByRole('button', { name: 'Recheck device link, Main entrance' })).toBeVisible();
        await expect(c.locator('.links .pill').nth(1)).toHaveText('Sent 37 records');
        await expect(c.locator('.links time')).toContainText('Last push');
        await expect(c.locator('.nums')).toContainText('0 users');
        await expect(c.locator('.nums time')).toContainText(/Last sync \d+ min ago/);
        await expect(c.locator('.actions button')).toHaveCount(1);
        await expect(c.getByRole('button', { name: 'Pull logs, Main entrance' })).toBeVisible();
        await expect(c.locator('[data-testid="problems"]')).toHaveCount(0);
    });

    test('message area merges three problems, shows a disclosure and keeps focus on it', async ({ page }) => {
        await openDevices(page);
        const c = card(page, WAREHOUSE);
        const area = c.locator('[data-testid="problems"]');
        await expect(area.locator('.sum')).toHaveText('3 problems: last sync failed, payroll push failed, repeated auto sync failures');
        const btn = area.getByRole('button', { name: /Show details, Warehouse gate/ });
        await expect(btn).toHaveAttribute('aria-expanded', 'false');
        await btn.focus();
        await page.keyboard.press('Enter');
        await expect(area.getByRole('button', { name: /Hide details/ })).toBeFocused();
        await expect(area.locator('.det')).toContainText('Last sync failed: Connection timed out');
        await expect(area.locator('.det')).toContainText('Payroll push failed: Payroll rejected the batch');
        await expect(area.locator('.det')).toContainText('Repeated failures: Auto sync failed 3 times in a row.');
        await page.keyboard.press('Space');
        await expect(area.getByRole('button', { name: /Show details/ })).toBeFocused();
        await expect(area.locator('.det')).toBeHidden();
    });

    test('not registered: Payroll link says so and the area tells the user what to do (no serial known)', async ({ page }) => {
        await openDevices(page);
        const c = card(page, BACK);
        await expect(c.locator('.links .pill').nth(1)).toHaveText('Not registered in Hier Payroll');
        const area = c.locator('[data-testid="problems"]');
        await expect(area).toContainText('Run Test to read the serial');
        await expect(area).toContainText('Unknown device.');
        await expect(c.locator('.nums')).toContainText('Never synced');
    });

    test('back-off disappears at once when the device auto sync is switched off', async ({ page }) => {
        await openDevices(page);
        const c = card(page, WAREHOUSE);
        await expect(c.locator('.sum')).toContainText('3 problems');
        const sw = c.getByRole('switch');
        await sw.focus();
        await page.keyboard.press('Space');
        await expect(c.locator('.sum')).toContainText('2 problems');
        await expect(sw).toBeFocused();
        await page.keyboard.press('Space'); // restore for the other tests
        await expect(c.locator('.sum')).toContainText('3 problems');
    });
});

test.describe('Devices page: dialogs', () => {
    test('Add device: server messages show inline with friendly names, input kept, focus on the first invalid field', async ({ page }) => {
        await openDevices(page);
        await page.getByRole('button', { name: 'Add device' }).first().click();
        const dialog = page.getByRole('dialog', { name: 'Add device' });
        await expect(dialog.getByLabel('Device name')).toBeFocused();
        await dialog.getByLabel('IP address or hostname').fill('not an ip!');
        await dialog.getByRole('button', { name: 'Add device' }).click();
        await expect(dialog.getByLabel('Device name')).toHaveAttribute('aria-invalid', 'true');
        await expect(dialog.locator('.err').first()).toContainText('device name');
        await expect(dialog.getByLabel('IP address or hostname')).toHaveValue('not an ip!');
        await expect(dialog.getByLabel('IP address or hostname')).toHaveAttribute('aria-invalid', 'true');
        await expect(dialog.getByLabel('Device name')).toBeFocused();
        await expect(dialog).toBeVisible();
    });

    test('Edit device from the menu: labels, values, Esc returns focus to More', async ({ page }) => {
        await openDevices(page);
        await more(page, MAIN).click();
        await page.getByRole('menuitem', { name: 'Edit device' }).click();
        const dialog = page.getByRole('dialog', { name: 'Edit device' });
        await expect(dialog.getByLabel('Machine number')).toHaveValue('1');
        await expect(dialog.getByLabel('Port')).toHaveValue('4370');
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(more(page, MAIN)).toBeFocused();
    });

    test('Add device: a 419 keeps the dialog and input and asks to retry; a 500 shows the in-app error', async ({ page }) => {
        await openDevices(page);
        await page.getByRole('button', { name: 'Add device' }).first().click();
        const dialog = page.getByRole('dialog', { name: 'Add device' });
        await dialog.getByLabel('Device name').fill('Gate three');
        await dialog.getByLabel('IP address or hostname').fill('10.1.1.3');
        await page.route('**/devices', (route) => (route.request().method() === 'POST'
            ? route.fulfill({ status: 419, contentType: 'text/html', body: 'CSRF token mismatch' })
            : route.continue()));
        await dialog.getByRole('button', { name: 'Add device' }).click();
        await expect(page.locator('.toast.info')).toContainText('Session refreshed, please retry.');
        await expect(dialog).toBeVisible();
        await expect(dialog.getByLabel('Device name')).toHaveValue('Gate three');
        await expect(dialog.getByRole('button', { name: 'Add device' })).not.toHaveAttribute('aria-disabled', 'true');

        await page.unroute('**/devices');
        await page.route('**/devices', (route) => (route.request().method() === 'POST'
            ? route.fulfill({ status: 500, contentType: 'text/html', body: '<h1>Server Error</h1>' })
            : route.continue()));
        await dialog.getByRole('button', { name: 'Add device' }).click();
        await expect(page.locator('.toast.error')).toContainText('unexpected error');
        await expect(page.getByText('Server Error')).toHaveCount(0);
        await expect(dialog).toBeVisible();
        await expect(dialog.getByLabel('IP address or hostname')).toHaveValue('10.1.1.3');
    });

    test('Edit device: a 419 and a 500 keep the dialog open with the typed values', async ({ page }) => {
        await openDevices(page);
        await more(page, MAIN).click();
        await page.getByRole('menuitem', { name: 'Edit device' }).click();
        const dialog = page.getByRole('dialog', { name: 'Edit device' });
        await dialog.getByLabel('Device name').fill('Main entrance 2');
        for (const [status, toast, text] of [[419, '.toast.info', 'Session refreshed'], [500, '.toast.error', 'unexpected error']]) {
            await page.route(/\/devices\/\d+$/, (route) => (route.request().method() === 'PUT'
                ? route.fulfill({ status, contentType: 'text/html', body: 'x' })
                : route.continue()));
            await dialog.getByRole('button', { name: /^Save/ }).click();
            await expect(page.locator(toast)).toContainText(text);
            await expect(dialog).toBeVisible();
            await expect(dialog.getByLabel('Device name')).toHaveValue('Main entrance 2');
            await page.unroute(/\/devices\/\d+$/);
        }
    });

    test('removing a busy device: the server refusal is an error toast, the dialog closes, focus returns to More', async ({ page }) => {
        await openDevices(page);
        await more(page, MAIN).click();
        await page.getByRole('menuitem', { name: 'Remove device' }).click();
        const confirm = page.getByRole('dialog', { name: /Remove/ });
        // The lock is server-side and the e2e app has no running action, so answer as the server does when busy:
        // the current page with flash.error set.
        await page.route(/\/devices\/\d+$/, async (route) => {
            if (route.request().method() !== 'DELETE') return route.continue();
            const real = await route.fetch({ method: 'GET', headers: { ...route.request().headers(), 'x-inertia': 'true' }, url: new URL('/devices', route.request().url()).href });
            const body = await real.json();
            body.props.flash = { ok: null, error: 'This device is busy (a sync or action is running). Try again when it finishes.' };
            return route.fulfill({ status: 200, headers: { 'x-inertia': 'true', 'content-type': 'application/json' }, body: JSON.stringify(body) });
        });
        await confirm.getByRole('button', { name: /^Remove/ }).click();
        await expect(page.locator('.toast.error')).toContainText('This device is busy');
        await expect(confirm).toBeHidden();
        await expect(card(page, MAIN)).toBeVisible();
        await expect(more(page, MAIN)).toBeFocused();
    });

    test('add then remove a device: Cancel has initial focus, focus returns to More, heading after removal', async ({ page }) => {
        await openDevices(page);
        await page.getByRole('button', { name: 'Add device' }).first().click();
        const add = page.getByRole('dialog', { name: 'Add device' });
        await add.getByLabel('Device name').fill('Scratch terminal');
        await add.getByLabel('IP address or hostname').fill('10.9.8.7');
        await add.getByRole('button', { name: 'Add device' }).click();
        await expect(add).toBeHidden();
        await expect(page.locator('.toast.ok')).toBeVisible();
        const c = card(page, 'Scratch terminal');
        await expect(c).toBeVisible();

        await more(page, 'Scratch terminal').click();
        await page.getByRole('menuitem', { name: 'Remove device' }).click();
        const confirm = page.getByRole('dialog', { name: /Remove/ });
        await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
        await confirm.getByRole('button', { name: 'Cancel' }).click();
        await expect(confirm).toBeHidden();
        await expect(more(page, 'Scratch terminal')).toBeFocused();

        await more(page, 'Scratch terminal').click();
        await page.getByRole('menuitem', { name: 'Remove device' }).click();
        await page.getByRole('dialog', { name: /Remove/ }).getByRole('button', { name: /^Remove/ }).click();
        await expect(c).toHaveCount(0);
        await expect(page.getByRole('heading', { level: 1, name: 'Devices' })).toBeFocused();
    });
});

test.describe('Devices page: actions (endpoints mocked)', () => {
    test('Pull logs: busy state on the button, others paused, result box and success toast', async ({ page, mocks }) => {
        mocks.polls = [{ status: 'running' }, { status: 'ok', message: 'Pulled 4 record(s).' }];
        await openDevices(page);
        const c = card(page, MAIN);
        await c.getByRole('button', { name: 'Pull logs, Main entrance' }).click();
        const busy = c.getByRole('button', { name: 'Pulling logs, Main entrance' });
        await expect(busy).toHaveAttribute('aria-busy', 'true');
        await expect(busy).toBeFocused();
        await expect(c.getByRole('switch')).toHaveAttribute('aria-disabled', 'true');
        await expect(c.locator('.msgbox.busy')).toContainText('Pulling logs');
        await expect(c.locator('.msgbox.good')).toContainText('Logs pulled', { timeout: 10000 });
        await expect(c.locator('.msgbox.good')).toContainText('Pulled 4 record(s).');
        await expect(page.locator('.toast.ok')).toContainText('Pulled 4 record(s).');
        await expect(c.getByRole('button', { name: 'Pull logs, Main entrance' })).not.toHaveAttribute('aria-disabled', 'true');
        expect(mocks.calls[0]).toEqual({ action: 'sync-logs' });
    });

    test('Pull users from the menu: focus returns to More, More is busy, items are paused with a reason', async ({ page, mocks }) => {
        mocks.polls = [{ status: 'running' }];
        await openDevices(page);
        const c = card(page, MAIN);
        await more(page, MAIN).click();
        await page.getByRole('menuitem', { name: 'Pull users' }).click();
        await expect(more(page, MAIN)).toBeFocused();
        await expect(more(page, MAIN)).toHaveAttribute('aria-busy', 'true');
        await expect(more(page, MAIN)).toHaveAttribute('aria-describedby', /busy-/);
        await expect(c.getByRole('button', { name: 'Pull logs, Main entrance' })).toHaveAttribute('aria-disabled', 'true');
        await more(page, MAIN).click();
        await expect(page.getByRole('menuitem', { name: 'Pulling users…' })).toHaveAttribute('aria-busy', 'true');
        for (const item of await page.getByRole('menuitem').all()) await expect(item).toHaveAttribute('aria-disabled', 'true');
        await expect(page.getByRole('menuitem', { name: /Remove device/ })).toContainText('Available when the action finishes');
        await page.getByRole('menuitem', { name: /Remove device/ }).click({ force: true }); // aria-disabled: Playwright would wait forever
        await expect(page.getByRole('dialog')).toHaveCount(0); // a paused item opens nothing
        expect(mocks.calls).toEqual([{ action: 'sync-users' }]);
    });

    test('a set-time refusal that arrives while polling is an error toast that stays (fake clock, no sleeps)', async ({ page, mocks }) => {
        mocks.polls = [{ status: 'running' }, { status: 'error', message: 'The device refused to set the time.' }];
        await page.clock.install();
        await openDevices(page);
        await more(page, MAIN).click();
        await page.getByRole('menuitem', { name: 'Set device time' }).click();
        await page.clock.runFor(5000); // enough poll ticks for the refusal to arrive
        const toast = page.locator('.toast.error');
        await expect(toast).toContainText('The device refused to set the time.');
        await page.clock.runFor(60000); // an error toast must outlive the 5 s success timeout
        await expect(toast).toBeVisible();
        await toast.getByRole('button', { name: 'Dismiss notification' }).click();
        await expect(toast).toHaveCount(0);
    });

    test('a set-time refusal returned by the start request is an error toast that stays until dismissed', async ({ page, mocks }) => {
        mocks.start = (route) => route.fulfill({ status: 422, json: { message: 'The device refused to set the time.' } });
        await page.clock.install();
        await openDevices(page);
        await more(page, MAIN).click();
        await page.getByRole('menuitem', { name: 'Set device time' }).click();
        const toast = page.locator('.toast.error');
        await expect(toast).toContainText('The device refused to set the time.');
        await page.clock.runFor(60000);
        await expect(toast).toBeVisible();
        await toast.getByRole('button', { name: 'Dismiss notification' }).click();
        await expect(toast).toHaveCount(0);
    });

    test('409 with a running action id polls that id and shows the device as busy, never Failed', async ({ page, mocks }) => {
        const id = '22222222-2222-4222-8222-222222222222';
        mocks.start = (route) => route.fulfill({ status: 409, json: { message: 'Another action is already running for this device.', id } });
        mocks.polls = [{ status: 'running' }];
        await page.clock.install();
        await openDevices(page);
        const c = card(page, MAIN);
        await c.getByRole('button', { name: 'Pull logs, Main entrance' }).click();
        await expect(c.locator('.msgbox.busy')).toBeVisible();
        await expect(c.getByRole('switch')).toHaveAttribute('aria-disabled', 'true');
        await page.clock.runFor(5000);
        await expect.poll(() => mocks.polled.length).toBeGreaterThan(0);
        expect(new Set(mocks.polled)).toEqual(new Set([id]));
        await expect(c.locator('.msgbox.busy')).toBeVisible();
        await expect(c.getByText('Failed')).toHaveCount(0);
    });

    test('409 without an id ends with the server message and leaves the card usable', async ({ page, mocks }) => {
        mocks.start = (route) => route.fulfill({ status: 409, json: { message: 'Device is locked.', id: null } });
        await openDevices(page);
        const c = card(page, MAIN);
        await c.getByRole('button', { name: 'Pull logs, Main entrance' }).click();
        await expect(c.getByText('Device is locked.')).toBeVisible();
        await expect(c.locator('.msgbox.busy')).toHaveCount(0);
        await expect(c.getByRole('button', { name: 'Pull logs, Main entrance' })).not.toHaveAttribute('aria-disabled', 'true');
        expect(mocks.polled).toEqual([]);
    });

    test('419 refreshes the page and asks to retry', async ({ page, mocks }) => {
        mocks.start = (route) => route.fulfill({ status: 419, json: { message: 'CSRF token mismatch.' } });
        await openDevices(page);
        const c = card(page, MAIN);
        await c.getByRole('button', { name: 'Pull logs, Main entrance' }).click();
        await expect(page.locator('.toast.info')).toContainText('Session refreshed, please retry.');
        await expect(c.getByRole('button', { name: 'Pull logs, Main entrance' })).not.toHaveAttribute('aria-disabled', 'true');
    });

    test('an unreachable device shows Unreachable and Recheck works', async ({ page, mocks }) => {
        mocks.connected = false;
        await page.goto('/devices');
        await expect(page.getByText('Unreachable', { exact: true })).toHaveCount(3);
        mocks.connected = true;
        const c = card(page, MAIN);
        await c.getByRole('button', { name: 'Recheck device link, Main entrance' }).click();
        await expect(c.getByText('Connected', { exact: true })).toBeVisible();
    });

    test('an in-app error toast replaces the raw 500 page', async ({ page }) => {
        await openDevices(page);
        await page.route('**/devices/*/toggle-auto', (route) => route.fulfill({ status: 500, contentType: 'text/html', body: '<h1>Server Error</h1>' }));
        await card(page, MAIN).getByRole('switch').click({ force: true });
        await expect(page.locator('.toast.error')).toContainText('unexpected error');
        await expect(page.getByText('Server Error')).toHaveCount(0);
    });
});
