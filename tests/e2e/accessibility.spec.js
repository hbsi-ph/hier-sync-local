import { axeViolations, card, expect, openDevices, test } from './fixtures';

const MAIN = 'Main entrance';
const more = (page, name) => page.getByRole('button', { name: `More actions, ${name}` });
const activeInside = (page, selector) => page.evaluate((s) => !!document.activeElement?.closest(s), selector);

test.describe('keyboard and focus', () => {
    test('dialog traps Tab and Shift+Tab, and Esc returns focus to the Add device button', async ({ page }) => {
        await openDevices(page);
        const opener = page.getByRole('button', { name: 'Add device' }).first();
        await opener.focus();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Add device' });
        await expect(dialog.getByLabel('Device name')).toBeFocused();
        for (let i = 0; i < 9; i++) {
            await page.keyboard.press('Tab');
            expect(await activeInside(page, 'dialog')).toBe(true);
        }
        await dialog.getByLabel('Device name').focus();
        await page.keyboard.press('Shift+Tab');
        expect(await activeInside(page, 'dialog')).toBe(true);
        await expect(dialog.getByRole('button', { name: 'Add device' })).toBeFocused(); // wrapped to the last control
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(opener).toBeFocused();
    });

    test('overflow menu: arrows, Home/End, Esc returns to More, Tab closes it', async ({ page }) => {
        await openDevices(page);
        const btn = more(page, MAIN);
        await btn.focus();
        await page.keyboard.press('ArrowDown');
        await expect(page.getByRole('menuitem', { name: 'Pull users' })).toBeFocused();
        await page.keyboard.press('End');
        await expect(page.getByRole('menuitem', { name: 'Remove device' })).toBeFocused();
        await page.keyboard.press('Home');
        await expect(page.getByRole('menuitem', { name: 'Pull users' })).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect(page.getByRole('menuitem', { name: 'Test' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(btn).toBeFocused();
        await expect(btn).toHaveAttribute('aria-expanded', 'false');
        await page.keyboard.press('ArrowUp');
        await expect(page.getByRole('menuitem', { name: 'Remove device' })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(btn).toHaveAttribute('aria-expanded', 'false');
        await expect(page.getByRole('menu')).toBeHidden();
    });

    test('Set device time from the menu returns focus to the More button, never to body', async ({ page, mocks }) => {
        mocks.polls = [{ status: 'ok', message: 'Device clock set.' }];
        await openDevices(page);
        await more(page, MAIN).focus();
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await expect(more(page, MAIN)).toBeFocused();
        await expect(page.locator('.toast.ok')).toContainText('Device clock set.', { timeout: 10000 });
        await expect(more(page, MAIN)).toBeFocused();
    });
});

test.describe('tooltip and times', () => {
    test('a time is focusable, its tooltip opens on focus, survives the pointer, and Esc hides it without moving focus', async ({ page }) => {
        await openDevices(page);
        const time = card(page, MAIN).locator('.nums time');
        await time.focus();
        const tip = page.locator('#tip');
        await expect(tip).toBeVisible();
        await expect(tip).toContainText('(Asia/Manila)');
        await expect(time).toHaveAttribute('aria-describedby', 'tip');
        await page.mouse.move(5, 5); // pointer passes elsewhere (R2-10)
        await page.waitForTimeout(400);
        await expect(tip).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(tip).toBeHidden();
        await expect(time).toBeFocused();
    });

    test('the 60 s relative-time update keeps the element and the focus (fake clock)', async ({ page }) => {
        await page.clock.install({ time: new Date() });
        await openDevices(page);
        const time = card(page, MAIN).locator('.nums time');
        await time.focus();
        const handle = await time.elementHandle();
        await expect(time).toContainText('Last sync 5 min ago');
        await page.clock.fastForward('10:05');
        await expect(time).toContainText('Last sync 15 min ago');
        expect(await handle.evaluate((el) => el.isConnected && el === document.activeElement)).toBe(true);
        const push = card(page, MAIN).locator('.links time');
        await push.focus();
        await page.clock.fastForward('05:05');
        await expect(push).toBeFocused();
    });

    test('Manila times show the same in a UTC browser', async ({ page }) => {
        await openDevices(page);
        const tip = await card(page, MAIN).locator('.nums time').getAttribute('data-tip');
        expect(tip).toMatch(/^\d{1,2} \w{3} 2026, \d{2}:\d{2} \(Asia\/Manila\)$/);
    });
});

test.describe('layout', () => {
    test('toasts never cover the focused control at 720x560 with three error toasts', async ({ page, mocks }) => {
        await page.setViewportSize({ width: 720, height: 560 });
        let n = 0;
        mocks.start = (route) => route.fulfill({ status: 422, json: { message: `Refused number ${++n}.` } });
        await openDevices(page);
        for (const name of ['Main entrance', 'Warehouse gate', 'Back office']) {
            await card(page, name).getByRole('button', { name: /^Pull logs, / }).click();
        }
        await expect(page.locator('.toast.error')).toHaveCount(3);
        const last = card(page, 'Back office').getByRole('switch');
        await last.focus();
        await page.keyboard.press('Tab'); // wander forward and back; the focused control must stay uncovered
        await page.keyboard.press('Shift+Tab');
        const overlap = await page.evaluate(() => {
            const a = document.activeElement.closest('label')?.getBoundingClientRect() ?? document.activeElement.getBoundingClientRect();
            const b = document.querySelector('.toast-region').getBoundingClientRect();
            return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        });
        expect(overlap).toBe(false);
        const noHScroll = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
        expect(noHScroll).toBe(true);
    });

    test('five different errors at 720x560: 3 toasts plus "2 more errors", page still usable, --toast-h follows', async ({ page, mocks }) => {
        await page.setViewportSize({ width: 720, height: 560 });
        let n = 0;
        mocks.start = (route) => route.fulfill({ status: 422, json: { message: `Refused number ${++n}.` } });
        await openDevices(page);
        const before = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--toast-h'));
        for (const name of ['Main entrance', 'Warehouse gate', 'Back office']) {
            await card(page, name).getByRole('button', { name: /^Pull logs, / }).click();
        }
        for (const name of ['Main entrance', 'Warehouse gate']) {
            await card(page, name).getByRole('button', { name: /^Pull logs, / }).click();
        }
        await expect(page.locator('.toast.error')).toHaveCount(3);
        const row = page.getByTestId('more-errors');
        await expect(row).toContainText('2 more errors');
        // The collapsed row is outside both live regions; each region holds only toasts.
        expect(await row.evaluate((el) => !!el.closest('[role="alert"], [role="status"]'))).toBe(false);
        await expect(page.locator('[role="alert"] .toast')).toHaveCount(3);
        // --toast-h tracks the real height and never exceeds the viewport, so the page can still scroll to its end.
        const h = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--toast-h')));
        const region = await page.locator('.toast-region').boundingBox();
        expect(before.trim()).toBe('0px');
        expect(h).toBeGreaterThan(region.height);
        expect(region.height).toBeLessThanOrEqual(560 - 32);
        const reachable = await page.evaluate(() => {
            const last = [...document.querySelectorAll('article.card.dev')].pop();
            last.scrollIntoView({ block: 'end' });
            window.scrollTo(0, document.documentElement.scrollHeight);
            const a = last.getBoundingClientRect();
            const b = document.querySelector('.toast-region').getBoundingClientRect();
            return a.bottom <= b.top || a.top >= b.bottom || a.right <= b.left || a.left >= b.right;
        });
        expect(reachable).toBe(true);
        await row.getByRole('button', { name: /^Show/ }).click();
        await expect(row.getByRole('button', { name: /^Hide/ })).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('.toast.error')).toHaveCount(5);
        await row.getByRole('button', { name: /^Dismiss all/ }).click();
        await expect(page.getByTestId('more-errors')).toHaveCount(0);
        await expect(page.locator('.toast.error')).toHaveCount(3);
        await axeViolations(page).then((v) => expect(v).toEqual([]));
    });

    test('three 240-character errors at 720x560: 2-line clamp, region capped near 40% of the window, page usable', async ({ page, mocks }) => {
        await page.setViewportSize({ width: 720, height: 560 });
        let n = 0;
        const long = (i) => `Device ${i} is not reachable (A connection attempt failed because the connected party did not properly respond after a period of time). `.padEnd(230, 'x ') + `Check ${i}.`;
        mocks.start = (route) => route.fulfill({ status: 422, json: { message: long(++n) } });
        await openDevices(page);
        for (const name of ['Main entrance', 'Warehouse gate', 'Back office']) {
            await card(page, name).getByRole('button', { name: /^Pull logs, / }).click();
        }
        await expect(page.locator('.toast.error')).toHaveCount(3);
        const m = await page.evaluate(() => {
            const msg = document.querySelector('.toast .tmsg');
            const r = document.querySelector('.toast-region');
            return {
                len: msg.textContent.length,
                lines: Math.round(msg.clientHeight / parseFloat(getComputedStyle(msg).lineHeight)),
                clamped: msg.scrollHeight > msg.clientHeight,
                region: r.getBoundingClientRect().height,
                scrolls: r.scrollHeight > r.clientHeight,
                toastH: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--toast-h')),
            };
        });
        expect(m.len).toBeGreaterThanOrEqual(230);
        expect(m.lines).toBeLessThanOrEqual(2);
        expect(m.clamped).toBe(true);
        expect(m.region).toBeLessThanOrEqual(560 * 0.4 + 1);
        expect(m.toastH).toBeLessThanOrEqual(560 * 0.4 + 17);
        // The full text stays in the DOM (screen readers) and the live-region structure is unchanged.
        await expect(page.locator('[role="alert"] .toast')).toHaveCount(3);
        const last = card(page, 'Back office').getByRole('switch');
        await last.focus();
        const overlap = await page.evaluate(() => {
            const a = document.activeElement.closest('label')?.getBoundingClientRect() ?? document.activeElement.getBoundingClientRect();
            const b = document.querySelector('.toast-region').getBoundingClientRect();
            return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        });
        expect(overlap).toBe(false);
        // A fourth error collapses the oldest into "1 more error"; the cap still holds with the row counted.
        await card(page, 'Main entrance').getByRole('button', { name: /^Pull logs, / }).click();
        await expect(page.getByTestId('more-errors')).toContainText('1 more error');
        const h2 = await page.locator('.toast-region').evaluate((r) => r.getBoundingClientRect().height);
        expect(h2).toBeLessThanOrEqual(560 * 0.4 + 1);
    });

    for (const scheme of ['light', 'dark']) {
        test(`forced colours (${scheme}): the white lockup keeps a dark sidebar and the current item stays marked`, async ({ page }) => {
            await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
            await openDevices(page);
            const side = page.locator('.side');
            const bg = await side.evaluate((el) => getComputedStyle(el).backgroundColor);
            expect(bg).toBe('rgb(33, 39, 53)'); // --side-bg, never Canvas
            await expect(page.locator('.logo .logo-full')).toBeVisible();
            const current = page.locator('.side nav a[aria-current="page"]');
            const cs = await current.evaluate((el) => { const s = getComputedStyle(el); return { deco: s.textDecorationLine, outline: s.outlineStyle, bg: s.backgroundColor }; });
            expect(cs.deco).toContain('underline');
            expect(cs.outline).toBe('solid');
            expect(cs.bg).not.toBe(bg);
        });
    }

    test('the 701 KB italic font is never requested (no italic text on the page)', async ({ page }) => {
        const fonts = [];
        page.on('request', (r) => { if (/\.(ttf|woff2?)$/.test(r.url())) fonts.push(r.url().split('/').pop()); });
        await openDevices(page);
        await page.evaluate(() => document.fonts.ready);
        expect(fonts.some((f) => f.includes('Montserrat.ttf'))).toBe(true);
        expect(fonts.filter((f) => f.includes('Italic'))).toEqual([]);
    });

    test('the same error again replaces the older toast instead of stacking', async ({ page, mocks }) => {
        mocks.start = (route) => route.fulfill({ status: 422, json: { message: 'The device refused to set the time.' } });
        await openDevices(page);
        for (let i = 0; i < 4; i++) {
            await card(page, 'Main entrance').getByRole('button', { name: /^Pull logs, / }).click();
            await expect(page.locator('.toast.error')).toHaveCount(1);
        }
        await expect(page.getByTestId('more-errors')).toHaveCount(0);
        await expect(page.locator('.toast.error')).toContainText('The device refused to set the time.');
    });

    test('six-item rail fits at 720x560, every item is reachable and tooltips show names', async ({ page }) => {
        await page.setViewportSize({ width: 720, height: 560 });
        await openDevices(page);
        const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
        await expect(links).toHaveCount(6);
        const geometry = await page.evaluate(() => {
            const side = document.querySelector('.side');
            return { fits: side.scrollHeight <= side.clientHeight, bottoms: [...document.querySelectorAll('.side nav a')].map((a) => a.getBoundingClientRect().bottom) };
        });
        expect(geometry.fits).toBe(true);
        expect(Math.max(...geometry.bottoms)).toBeLessThanOrEqual(560);
        await links.first().focus();
        for (let i = 0; i < 5; i++) await page.keyboard.press('Tab');
        await expect(links.nth(5)).toBeFocused();
        await expect(page.locator('#tip')).toHaveText('Settings');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
        const tops = await page.locator('ul.stats li').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
        expect(new Set(tops).size).toBe(1); // stats stay on one row
    });

    test.describe('200% zoom', () => {
        test.use({ viewport: { width: 600, height: 400 }, deviceScaleFactor: 2 });
        test('all six rail items stay reachable and nothing scrolls sideways', async ({ page }) => {
            await openDevices(page);
            const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
            await links.first().focus();
            for (let i = 0; i < 5; i++) await page.keyboard.press('Tab');
            await expect(links.nth(5)).toBeFocused();
            await expect(links.nth(5)).toBeInViewport();
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
            await expect(page.locator('ul.stats li')).toHaveCount(4);
        });
    });
});

test.describe('axe (WCAG 2.2 AA)', () => {
    for (const scheme of ['light', 'dark']) {
        test(`Devices page ${scheme}: default, menu open, details expanded, dialog open`, async ({ page }) => {
            await page.emulateMedia({ colorScheme: scheme });
            await openDevices(page);
            expect(await axeViolations(page)).toEqual([]);

            await more(page, MAIN).click();
            expect(await axeViolations(page)).toEqual([]);
            await page.keyboard.press('Escape');

            await card(page, 'Warehouse gate').getByRole('button', { name: /Show details/ }).click();
            expect(await axeViolations(page)).toEqual([]);

            await page.getByRole('button', { name: 'Add device' }).first().click();
            expect(await axeViolations(page)).toEqual([]);
        });

        test(`Devices page ${scheme} at 720x560 and with toasts`, async ({ page, mocks }) => {
            await page.emulateMedia({ colorScheme: scheme });
            await page.setViewportSize({ width: 720, height: 560 });
            mocks.start = (route) => route.fulfill({ status: 422, json: { message: 'The device refused the request.' } });
            await openDevices(page);
            await card(page, MAIN).getByRole('button', { name: /^Pull logs, / }).click();
            await expect(page.locator('.toast.error')).toBeVisible();
            expect(await axeViolations(page)).toEqual([]);
        });
    }
});
