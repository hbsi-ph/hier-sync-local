import {
    axeViolations, emptySyncLogs, expect, manilaWall, removeSeededLogs, resetSyncLogsToBaseline, seedSyncLogs, test,
} from './fixtures';

// Sync logs runs against the scratch database: 3 baseline log rows from the global setup plus rows seeded here
// (message prefix "E2E ", removed after each test). Filtering, paging and the typed-URL errors all go through the real server.
test.beforeEach(() => resetSyncLogsToBaseline());
test.afterEach(() => removeSeededLogs());

const today = () => manilaWall(Date.now()).slice(0, 10);
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);

const device = (page) => page.getByLabel('Device');
const type = (page) => page.getByLabel('Type');
const level = (page) => page.getByLabel('Level');
const from = (page) => page.getByLabel('From');
const to = (page) => page.getByLabel('To');
const filterButton = (page) => page.getByRole('button', { name: /^Filter/ });
const resetButton = (page) => page.getByRole('button', { name: 'Reset' }).first();
const exportLink = (page) => page.getByRole('link', { name: 'Export CSV' });
const rows = (page) => page.locator('.logtable tbody tr');
const logStatus = (page) => page.locator('.thead [role=status]');
const stat = (page, label) => page.locator('.stat', { has: page.locator('.l', { hasText: label }) });

async function open(page, url = '/sync-logs') {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1, name: 'Sync logs' })).toBeVisible();
}
const noSidewaysScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const levelsOf = (page) => page.locator('.logtable tbody tr td:nth-child(3)').allTextContents();

test.describe('structure', () => {
    test('renders through Inertia in the shell: title, one h1, current nav item, header copy, strip, named form, no console errors', async ({ page }) => {
        const errors = [];
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        page.on('pageerror', (e) => errors.push(String(e)));
        await open(page);
        await expect(page).toHaveTitle('Sync logs - Hier Sync Local');
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
        await expect(page.locator('.side nav a[aria-current="page"]')).toHaveText(/Sync logs/);
        await expect(page.locator('.sub')).toHaveText('History of pushes, device syncs, user pulls, tests and setting changes. Entries are kept for 30 days.');
        await expect(stat(page, 'Entries')).toContainText('3');
        await expect(stat(page, 'Records pushed (24 h)')).toContainText('37');
        await expect(stat(page, 'Errors (24 h)')).toContainText('2');
        await expect(page.getByRole('form', { name: 'Filter log entries' })).toBeVisible();
        await expect(device(page).locator('option').first()).toHaveText('All devices');
        await expect(type(page).locator('option').first()).toHaveText('All types');
        await expect(level(page).locator('option').first()).toHaveText('All levels');
        await expect(resetButton(page)).toHaveCount(0);
        expect(errors).toEqual([]);
    });

    test('the table is semantic: caption, column headers with scope, a named focusable scroll region, no tab stop inside the body', async ({ page }) => {
        await open(page);
        const region = page.getByRole('region', { name: 'Log entries' });
        await expect(region).toHaveAttribute('tabindex', '0');
        await expect(page.locator('.logtable caption')).toHaveText(/^Sync log entries, newest first\. Times are Asia\/Manila\. Page 1 of 1, 3 entries\.$/);
        await expect(page.locator('.logtable thead th')).toHaveText(['Time (Asia/Manila)', 'Type', 'Level', 'Device', 'Records', 'Message']);
        expect(await page.locator('.logtable thead th[scope=col]').count()).toBe(6);
        expect(await page.locator('.logtable tbody [tabindex], .logtable tbody a, .logtable tbody button').count()).toBe(0);
        const time = rows(page).first().locator('time');
        await expect(time).toHaveText(/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}:\d{2}$/);
        await expect(time).toHaveAttribute('datetime', /\+08:00$/);
        await expect(time).not.toHaveAttribute('tabindex', /.*/);
    });

    test('the level cell is a pill with text and an icon; empty cells read None to assistive technology', async ({ page }) => {
        seedSyncLogs(8);
        await open(page);
        const labels = await levelsOf(page);
        for (const l of ['Success', 'Error', 'Warning', 'Info']) expect(labels.map((t) => t.trim())).toContain(l);
        await expect(rows(page).first().locator('.pill svg')).toHaveCount(1);
        const noneCells = page.locator('.logtable tbody .sr-only', { hasText: 'None' });
        expect(await noneCells.count()).toBeGreaterThan(0);
    });
});

test.describe('filters', () => {
    test('nothing is applied on change; Filter applies, keeps the form, builds the URL without empty keys and updates the Export link only then', async ({ page }) => {
        seedSyncLogs(40);
        await open(page);
        await expect(exportLink(page)).toHaveAttribute('href', '/sync-logs/export');
        let visits = 0;
        page.on('request', (r) => { if (r.headers()['x-inertia']) visits += 1; });
        await level(page).selectOption('error');
        await page.waitForTimeout(300);
        expect(visits).toBe(0);
        await expect(exportLink(page)).toHaveAttribute('href', '/sync-logs/export');
        await filterButton(page).click();
        await expect(page).toHaveURL(/\/sync-logs\?level=error$/);
        await expect(exportLink(page)).toHaveAttribute('href', '/sync-logs/export?level=error');
        await expect(level(page)).toHaveValue('error');
        const labels = (await levelsOf(page)).map((t) => t.trim());
        expect(labels.length).toBeGreaterThan(0);
        expect(new Set(labels)).toEqual(new Set(['Error']));
        await expect(stat(page, 'Matching entries')).toBeVisible();
        await expect(filterButton(page)).toBeFocused();
        await expect(logStatus(page)).toHaveText(/^\d+ entries, page 1 of 1\.$/);
    });

    test('an unapplied edit does not reach the Export link (it follows the applied filters only)', async ({ page }) => {
        await open(page);
        await level(page).selectOption('error');
        await type(page).selectOption('push');
        await filterButton(page).click();
        await expect(exportLink(page)).toHaveAttribute('href', '/sync-logs/export?type=push&level=error');
        await level(page).selectOption('info');
        await from(page).fill('2026-01-01');
        await expect(exportLink(page)).toHaveAttribute('href', '/sync-logs/export?type=push&level=error');
    });

    test('Enter in a date field submits the form', async ({ page }) => {
        await open(page);
        await to(page).fill(today());
        await to(page).press('Enter');
        await expect(page).toHaveURL(new RegExp(`to=${today()}`));
    });

    test('all five filters combine; the form is rebuilt from the server values', async ({ page }) => {
        seedSyncLogs(40);
        await open(page);
        await device(page).selectOption({ label: 'Main entrance' });
        await type(page).selectOption('push');
        await level(page).selectOption('success');
        await from(page).fill(addDays(today(), -30));
        await to(page).fill(addDays(today(), 1));
        await filterButton(page).click();
        // Inertia writes the query keys in alphabetical order
        await expect.poll(() => [...new URL(page.url()).searchParams.keys()].sort()).toEqual(['device_id', 'from', 'level', 'to', 'type']);
        const n = await rows(page).count();
        expect(n).toBeGreaterThan(0);
        for (const t of await page.locator('.logtable tbody tr td:nth-child(2)').allTextContents()) expect(t.trim()).toBe('Push to payroll');
        for (const t of await page.locator('.logtable tbody tr td:nth-child(4)').allTextContents()) expect(t).toContain('Main entrance');
        await expect(device(page).locator('option:checked')).toHaveText('Main entrance');
        await page.reload();
        await expect(type(page)).toHaveValue('push');
        await expect(from(page)).toHaveValue(addDays(today(), -30));
    });

    test('Reset shows only with an applied filter, clears the form and edits, and moves focus to Device', async ({ page }) => {
        await open(page);
        await level(page).selectOption('error');
        await expect(resetButton(page)).toHaveCount(0); // typed, not applied
        await filterButton(page).click();
        await expect(resetButton(page)).toBeVisible();
        await type(page).selectOption('push'); // an unapplied edit
        await resetButton(page).click();
        await expect(page).toHaveURL(/\/sync-logs$/);
        await expect(level(page)).toHaveValue('');
        await expect(type(page)).toHaveValue('');
        await expect(resetButton(page)).toHaveCount(0);
        await expect(device(page)).toBeFocused();
        await expect(exportLink(page)).toHaveAttribute('href', '/sync-logs/export');
        await expect(logStatus(page)).toHaveText(/^3 entries, page 1 of 1\.$/);
    });

    test('a half-typed date is an error under its field and nothing is submitted', async ({ page }) => {
        await open(page);
        let visits = 0;
        await level(page).selectOption('error');
        page.on('request', (r) => { if (r.headers()['x-inertia']) visits += 1; });
        await from(page).click();
        await page.keyboard.type('12');
        await filterButton(page).click();
        await expect(page.locator('.field', { has: from(page) }).locator('.err')).toHaveText('Enter a complete date.');
        await expect(from(page)).toHaveAttribute('aria-invalid', 'true');
        await expect(from(page)).toBeFocused();
        expect(visits).toBe(0);
    });

    test('Filter replaces the history entry; paging pushes one, and Back and Forward rebuild the form and the Export link', async ({ page }) => {
        seedSyncLogs(117);
        await open(page);
        await from(page).fill('2000-01-01');
        await filterButton(page).click();
        await expect.poll(() => new URL(page.url()).searchParams.get('from')).toBe('2000-01-01');
        await level(page).selectOption('error'); // an unapplied edit
        await page.getByRole('link', { name: 'Next' }).click();
        await expect.poll(() => new URL(page.url()).searchParams.get('page')).toBe('2');
        await expect(level(page)).toHaveValue(''); // rebuilt from the applied filters
        await page.goBack();
        await expect.poll(() => new URL(page.url()).searchParams.get('page')).toBeNull();
        await expect(from(page)).toHaveValue('2000-01-01');
        await expect(page.getByRole('navigation', { name: 'Log pages' })).toContainText('Page 1 of 3');
        await expect(exportLink(page)).toHaveAttribute('href', '/sync-logs/export?from=2000-01-01');
        await page.goForward();
        await expect(page.getByRole('navigation', { name: 'Log pages' })).toContainText('Page 2 of 3');
        await expect(exportLink(page)).toHaveAttribute('href', '/sync-logs/export?from=2000-01-01');
    });

    test('no refresh on window focus: typed filters stay and nothing is requested', async ({ page }) => {
        await open(page);
        await level(page).selectOption('error');
        let visits = 0;
        page.on('request', (r) => { if (r.headers()['x-inertia']) visits += 1; });
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await page.waitForTimeout(300);
        expect(visits).toBe(0);
        await expect(level(page)).toHaveValue('error');
    });
});

test.describe('typed URLs with bad filters (the server corrects the URL and sends the messages)', () => {
    const cases = [
        ['from=garbage&level=error', 'From', 'Enter a valid date, for example 2026-12-05.', { level: 'error' }],
        ['to=2026-13-45&level=error', 'To', 'Enter a valid date, for example 2026-12-05.', { level: 'error' }],
        ['from=2026-12-10&to=2026-12-01', 'To', "The end date can't be before the start date.", { from: '2026-12-10' }],
        ['device_id=abc&type=push', 'Device', 'Choose a device from the list.', { type: 'push' }],
        ['level=x&type=push', 'Level', 'Choose a level from the list.', { type: 'push' }],
        ['type=x&level=error', 'Type', 'Choose a type from the list.', { level: 'error' }],
    ];
    for (const [qs, label, message, kept] of cases) {
        test(`${qs}: never an error page, the message sits under ${label}, focus moves there and the valid filters stay`, async ({ page }) => {
            const statuses = [];
            page.on('response', (r) => { if (r.request().resourceType() === 'document') statuses.push(r.status()); });
            await page.goto(`/sync-logs?${qs}`);
            await expect(page.getByRole('heading', { level: 1, name: 'Sync logs' })).toBeVisible();
            expect(statuses.at(-1)).toBe(200); // the typed URL answers with one redirect, then the corrected page
            expect(statuses.length).toBeLessThanOrEqual(2);
            expect(statuses.filter((c) => c >= 400)).toEqual([]);
            const field = page.getByLabel(label);
            const err = page.locator('.field', { has: field }).locator('.err');
            await expect(err).toHaveText(message);
            await expect(field).toHaveAttribute('aria-invalid', 'true');
            expect(await field.getAttribute('aria-describedby')).toContain(await err.getAttribute('id'));
            await expect(field).toBeFocused();
            await expect(field).toHaveValue('');
            expect(page.url()).not.toMatch(/garbage|13-45|abc|level=x|type=x/);
            expect(new URL(page.url()).searchParams.size).toBe(Object.keys(kept).length);
            if (kept.level) await expect(level(page)).toHaveValue(kept.level);
            if (kept.type) await expect(type(page)).toHaveValue(kept.type);
            if (kept.from) await expect(from(page)).toHaveValue(kept.from);
            const href = await exportLink(page).getAttribute('href');
            expect(href).not.toMatch(/garbage|13-45|abc|=x/);
            expect(await axeViolations(page)).toEqual([]);
        });
    }

    test('several bad filters: the first invalid field in form order gets focus, each has its own message', async ({ page }) => {
        await page.goto('/sync-logs?from=garbage&to=2026-02-30&device_id=99');
        await expect(device(page)).toBeFocused();
        await expect(page.locator('.err')).toHaveCount(3);
    });

    test('Filter after an error clears it', async ({ page }) => {
        await page.goto('/sync-logs?level=x');
        await expect(page.locator('.err')).toHaveCount(1);
        await level(page).selectOption('error');
        await filterButton(page).click();
        await expect(page).toHaveURL(/level=error$/);
        await expect(page.locator('.err')).toHaveCount(0);
        await expect(level(page)).not.toHaveAttribute('aria-invalid', 'true');
    });

    test('the export URL with a bad filter does not error either', async ({ page }) => {
        const res = await page.request.get('/sync-logs/export?from=garbage&level=error', { maxRedirects: 0 });
        expect(res.status()).toBe(302);
        expect(res.headers().location).toMatch(/\/sync-logs\?level=error$/);
    });
});

test.describe('empty states', () => {
    test('no entries at all', async ({ page }) => {
        const restore = emptySyncLogs();
        try {
            await open(page);
            await expect(page.getByRole('heading', { level: 3, name: 'No entries yet' })).toBeVisible();
            await expect(page.getByText('They appear here as pushes and syncs run.')).toBeVisible();
            await expect(page.locator('.logtable')).toHaveCount(0);
            await expect(page.getByRole('navigation', { name: 'Log pages' })).toHaveCount(0);
            expect(await axeViolations(page)).toEqual([]);
        } finally {
            restore();
        }
    });

    test('filters with no match offer Reset, which works from the empty state and focuses Device', async ({ page }) => {
        await open(page);
        await from(page).fill(addDays(today(), 3));
        await filterButton(page).click();
        await expect(page.getByRole('heading', { level: 3, name: 'No entries match these filters' })).toBeVisible();
        await expect(logStatus(page)).toHaveText('No entries match these filters.');
        await expect(stat(page, 'Matching entries')).toContainText('0');
        expect(await axeViolations(page)).toEqual([]);
        await page.locator('.empty').getByRole('button', { name: 'Reset' }).click();
        await expect(rows(page)).toHaveCount(3);
        await expect(device(page)).toBeFocused();
    });
});

test.describe('pagination', () => {
    test.beforeEach(() => seedSyncLogs(117)); // 117 + 3 baseline rows = 120: three pages of 50, 50, 20

    test('50 per page, newest first, Page X of Y, a named nav, Previous and Next as real links; the ends have one link', async ({ page }) => {
        await open(page);
        await expect(rows(page)).toHaveCount(50);
        const pager = page.getByRole('navigation', { name: 'Log pages' });
        await expect(pager).toContainText('Page 1 of 3');
        await expect(pager.getByRole('link', { name: 'Previous' })).toHaveCount(0);
        await expect(pager.getByRole('link', { name: 'Next' })).toHaveAttribute('href', '/sync-logs?page=2');
        await expect(stat(page, 'Entries')).toContainText('120');
        const first = await rows(page).first().locator('td.time time').getAttribute('datetime');
        const last = await rows(page).last().locator('td.time time').getAttribute('datetime');
        expect(Date.parse(first)).toBeGreaterThan(Date.parse(last));
    });

    test('Next keeps the filters, moves focus to the Log entries heading, announces once and the last page has only Previous', async ({ page }) => {
        await open(page, '/sync-logs?from=2000-01-01');
        await expect(page.getByRole('navigation', { name: 'Log pages' })).toContainText('Page 1 of 3');
        await page.getByRole('link', { name: 'Next' }).click();
        await expect.poll(() => new URL(page.url()).searchParams.get('page')).toBe('2');
        expect(new URL(page.url()).searchParams.get('from')).toBe('2000-01-01');
        await expect(from(page)).toHaveValue('2000-01-01');
        await expect(page.getByRole('heading', { level: 2, name: 'Log entries', exact: true })).toBeFocused();
        await expect(logStatus(page)).toHaveText('120 entries, page 2 of 3.');
        await expect(exportLink(page)).toHaveAttribute('href', '/sync-logs/export?from=2000-01-01');
        await page.getByRole('link', { name: 'Next' }).click();
        await expect(page.getByRole('navigation', { name: 'Log pages' })).toContainText('Page 3 of 3');
        await expect(rows(page)).toHaveCount(20);
        await expect(page.getByRole('link', { name: 'Next' })).toHaveCount(0);
        await expect(page.getByRole('heading', { level: 2, name: 'Log entries', exact: true })).toBeFocused();
        await page.getByRole('link', { name: 'Previous' }).click();
        await expect.poll(() => new URL(page.url()).searchParams.get('page')).toBe('2');
        await page.getByRole('link', { name: 'Previous' }).click();
        await expect.poll(() => new URL(page.url()).searchParams.get('page')).toBeNull();
        expect(new URL(page.url()).searchParams.get('from')).toBe('2000-01-01');
    });

    test('a page past the end goes to the last page and a junk page to the first, with no error', async ({ page }) => {
        await open(page, '/sync-logs?page=999');
        await expect(page.getByRole('navigation', { name: 'Log pages' })).toContainText('Page 3 of 3');
        await open(page, '/sync-logs?page=abc');
        await expect(page.getByRole('navigation', { name: 'Log pages' })).toContainText('Page 1 of 3');
    });

    test('Filter returns to page 1', async ({ page }) => {
        await open(page, '/sync-logs?page=3');
        await level(page).selectOption('error');
        await filterButton(page).click();
        await expect(page).not.toHaveURL(/page=/);
    });

    test('axe is clean on a paged result', async ({ page }) => {
        await open(page);
        expect(await axeViolations(page)).toEqual([]);
    });
});

test.describe('long and hostile text', () => {
    test('600 unbroken characters, markup and a formula are plain text and cause no sideways page scroll at 720 or 600', async ({ page }) => {
        seedSyncLogs(6, { hostile: true });
        for (const [w, h] of [[1200, 800], [720, 560], [600, 400]]) {
            await page.setViewportSize({ width: w, height: h });
            await open(page);
            const cell = rows(page).first().locator('td.msg');
            await expect(cell).toContainText("=cmd|'/C calc'!A0 <b>not bold</b>");
            await expect(page.locator('.logtable b')).toHaveCount(0);
            const box = await cell.boundingBox();
            expect(box.width).toBeLessThanOrEqual(521);
            expect(await noSidewaysScroll(page)).toBe(true);
        }
    });
});

test.describe('accessibility and layout', () => {
    for (const [w, h] of [[1200, 800], [861, 700], [720, 560], [600, 400]]) {
        for (const scheme of ['light', 'dark']) {
            test(`axe clean and no sideways page scroll at ${w}x${h}, ${scheme}, with rows, filters applied and an error`, async ({ page }) => {
                seedSyncLogs(30, { hostile: true });
                await page.setViewportSize({ width: w, height: h });
                await page.emulateMedia({ colorScheme: scheme });
                await open(page);
                expect(await axeViolations(page)).toEqual([]);
                expect(await noSidewaysScroll(page)).toBe(true);
                await open(page, '/sync-logs?level=error&from=garbage');
                expect(await axeViolations(page)).toEqual([]);
                expect(await noSidewaysScroll(page)).toBe(true);
            });
        }
    }

    test('at 720x560 the table scrolls inside its card; the region is reachable by keyboard with a visible focus ring', async ({ page }) => {
        seedSyncLogs(10);
        await page.setViewportSize({ width: 720, height: 560 });
        await open(page);
        const region = page.getByRole('region', { name: 'Log entries' });
        const m = await region.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
        expect(m.scroll).toBeGreaterThan(m.client);
        await region.focus();
        await expect(region).toBeFocused();
        const outline = await region.evaluate((el) => getComputedStyle(el).outlineStyle);
        expect(outline).not.toBe('none');
        await page.keyboard.press('ArrowRight');
        await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
        expect(await noSidewaysScroll(page)).toBe(true);
    });

    test('forced colours: axe clean, the scroll region and inputs keep an outline when focused or invalid', async ({ page }) => {
        seedSyncLogs(10);
        await page.emulateMedia({ forcedColors: 'active' });
        await open(page, '/sync-logs?from=garbage');
        expect(await axeViolations(page)).toEqual([]);
        expect((await from(page).evaluate((el) => getComputedStyle(el).outlineStyle))).not.toBe('none');
        await page.getByRole('region', { name: 'Log entries' }).focus();
        expect((await page.getByRole('region', { name: 'Log entries' }).evaluate((el) => getComputedStyle(el).outlineStyle))).not.toBe('none');
    });

    test('reduced motion: nothing animates', async ({ page }) => {
        seedSyncLogs(10);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await open(page);
        await level(page).selectOption('error');
        await filterButton(page).click();
        await expect(page).toHaveURL(/level=error/);
        const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
        expect(running).toBe(0);
    });

    test('keyboard order follows the visual order', async ({ page }) => {
        seedSyncLogs(60);
        await open(page);
        await page.locator('main').focus();
        const names = [];
        for (let i = 0; i < 40; i++) {
            await page.keyboard.press('Tab');
            const name = await page.evaluate(() => {
                const el = document.activeElement;
                if (!el || el === document.body) return '(body)';
                return el.getAttribute('aria-label') || el.labels?.[0]?.innerText?.trim() || el.innerText?.trim().split('\n')[0] || el.tagName;
            });
            names.push(name);
            if (name === 'Next') break;
        }
        const idx = (n) => names.indexOf(n);
        expect(names).toContain('Export CSV');
        expect(idx('Export CSV')).toBeLessThan(idx('Device'));
        expect(idx('Device')).toBeLessThan(idx('Type'));
        expect(idx('Type')).toBeLessThan(idx('Level'));
        expect(idx('Level')).toBeLessThan(idx('Filter'));
        expect(names.findIndex((n) => n === 'Log entries' || n === '(body)')).toBe(-1);
        expect(idx('Filter')).toBeLessThan(names.length - 1);
        expect(names.at(-1)).toBe('Next');
    });
});

test('Users and Attendance (Blade) link to Sync logs and land on the Vue page', async ({ page }) => {
    for (const path of ['/users', '/attendance']) {
        expect((await page.goto(path)).status()).toBe(200);
        await page.locator('a[href$="/sync-logs"]').first().click();
        await expect(page.getByRole('heading', { level: 1, name: 'Sync logs' })).toBeVisible();
    }
});

test('the removed retry route is gone and the CSV export keeps its header row', async ({ page }) => {
    const gone = await page.request.post('/payroll-sync/retry-rejected', { maxRedirects: 0 });
    expect([404, 405, 419]).toContain(gone.status());
    const res = await page.request.get('/sync-logs/export');
    expect(res.status()).toBe(200);
    expect((await res.text()).split('\n')[0]).toBe('Time,Type,Level,Device,Serial,Records,"Duration ms",Message');
});
