import {
    axeViolations, expect, manilaDay, removeSeededPunches, removeSeededUsers, seedPunches, seedUsers, test,
} from './fixtures';

// Attendance runs against the scratch database (3 seeded devices). Each test owns the attendance_logs and device_users
// tables: 132 punches (8 recent ones with non-Latin, formula-like, long and missing names, 4 date-edge punches, 120 fillers).
const LONG60 = 'Averyveryverylongsurnamewithoutanyspacesthatkeepsgoingandgoing12345'.slice(0, 60);
const FORMULA = '=HYPERLINK("http://example.test","Click")';
const PEOPLE = [
    { enroll: 7, name: 'Jane Cruz' },
    { enroll: 21, name: '李小龍' },
    { enroll: 44, name: FORMULA },
    { enroll: 31, name: LONG60 },
    { enroll: 7, device: 'Back office', name: 'Ramon Reyes' },
];
const PUNCHES = [
    { enroll: 7, at: 5, mode: 0, verify: 1 },
    { enroll: 21, at: 10, mode: 1, verify: 2 },
    { enroll: 99, at: 15, mode: 3, verify: 0 },
    { enroll: 44, at: 20, mode: 7, verify: 12 },
    { enroll: 31, at: 25, mode: 5, verify: 15 },
    { enroll: 0, at: 30, mode: 0, verify: 1 },
    { enroll: '00', at: 35, mode: 0, verify: 1 },
    { enroll: 7, device: 'Back office', at: 40, mode: 4, verify: 1 },
];
const edges = () => [
    { enroll: 'D4A', at: `${manilaDay(4)} 00:00:00` },
    { enroll: 'D5B', at: `${manilaDay(5)} 23:59:59` },
    { enroll: 'D5A', at: `${manilaDay(5)} 00:00:00` },
    { enroll: 'D6B', at: `${manilaDay(6)} 23:59:59` },
];
const TOTAL = 132;
test.beforeEach(() => {
    seedUsers(PEOPLE);
    seedPunches([...PUNCHES, ...edges()], 120);
});
test.afterEach(() => {
    removeSeededPunches();
    removeSeededUsers();
});

const device = (page) => page.getByLabel('Device', { exact: true });
const enroll = (page) => page.getByLabel('Enroll no.');
const from = (page) => page.getByLabel('From');
const to = (page) => page.getByLabel('To');
const filterButton = (page) => page.getByRole('button', { name: /^Filter/ });
const resetButton = (page) => page.getByRole('button', { name: 'Reset' }).first();
const rows = (page) => page.locator('.atable tbody tr');
const listStatus = (page) => page.locator('.thead [role=status]');
const exportLink = (page) => page.getByTestId('export');

async function open(page, url = '/attendance') {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1, name: 'Attendance' })).toBeVisible();
}
const noSidewaysScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const applyFilter = async (page, values) => {
    if (values.device) await device(page).selectOption({ label: values.device });
    await enroll(page).fill(values.enroll ?? '');
    await from(page).fill(values.from ?? '');
    await to(page).fill(values.to ?? '');
    await filterButton(page).click();
};

test.describe('structure', () => {
    test('Inertia page in the shell: title, one h1, current nav item, sub line, named form, semantic table, no console errors', async ({ page }) => {
        const errors = [];
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        page.on('pageerror', (e) => errors.push(String(e)));
        await open(page);
        await expect(page).toHaveTitle('Attendance - Hier Sync Local');
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
        await expect(page.locator('.side nav a[aria-current="page"]')).toHaveText(/Attendance/);
        await expect(page.locator('.sub')).toHaveText(`${TOTAL} records`);
        await expect(page.getByRole('form', { name: 'Filter attendance' })).toBeVisible();
        await expect(device(page).locator('option').first()).toHaveText('All devices');
        await expect(page.getByRole('heading', { level: 2, name: 'Attendance log' })).toBeVisible();
        await expect(page.getByRole('region', { name: 'Attendance log' })).toHaveAttribute('tabindex', '0');
        await expect(page.getByRole('region')).toHaveCount(1);
        await expect(page.locator('.atable caption')).toHaveText(`Attendance punches, newest first. Times are the terminal's clock (Manila time). Page 1 of 3, ${TOTAL} records.`);
        await expect(page.locator('.atable thead th')).toHaveText(['Employee', 'Date and time', 'Type', 'Verified by', 'Device']);
        await expect(page.locator('.thead .hint')).toHaveText("Times are the terminal's clock (Manila time).");
        await expect(rows(page)).toHaveCount(50);
        expect(await page.locator('.atable tbody [tabindex], .atable tbody a').count()).toBe(0);
        expect(errors).toEqual([]);
    });

    test('rows: names keyed by device and enroll, Unknown, non-Latin, formula text as plain text, long name, labels and ISO time', async ({ page }) => {
        await open(page);
        const first = rows(page).nth(0);
        await expect(first).toContainText('Jane Cruz');
        await expect(first).toContainText('#7');
        await expect(first.locator('.pill')).toHaveText('Check in');
        await expect(first.locator('.pill')).toHaveClass(/good/);
        await expect(first).toContainText('Fingerprint');
        await expect(first).toContainText('Main entrance');
        await expect(first.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/);
        await expect(first.locator('time')).toHaveText(/^\d{1,2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2}$/);
        await expect(rows(page).nth(1)).toContainText('李小龍');
        await expect(rows(page).nth(1).locator('.pill')).toHaveText('Check out');
        await expect(rows(page).nth(1).locator('.pill')).not.toHaveClass(/good/);
        await expect(rows(page).nth(2)).toContainText('Unknown');
        await expect(rows(page).nth(2)).toContainText('#99');
        await expect(rows(page).nth(3)).toContainText(FORMULA);
        await expect(rows(page).nth(3).locator('.pill')).toHaveText('Mode 7');
        await expect(rows(page).nth(3)).toContainText('12'); // unknown verify mode keeps the number
        await expect(rows(page).nth(4)).toContainText(LONG60);
        await expect(rows(page).nth(7)).toContainText('Ramon Reyes'); // enroll 7 on the other device
        await expect(rows(page).nth(7)).toContainText('Back office');
        await expect(rows(page).nth(7).locator('.pill')).toHaveText('Overtime in');
    });

    test('window focus makes no request (typed filters stay untouched)', async ({ page }) => {
        await open(page);
        await enroll(page).fill('typed');
        const requests = [];
        page.on('request', (r) => requests.push(r.url()));
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect.poll(() => requests.length, { timeout: 500 }).toBe(0);
        await expect(enroll(page)).toHaveValue('typed');
    });
});

test.describe('filters', () => {
    test('nothing applies on change; Filter applies, Reset appears, clears and focuses Device', async ({ page }) => {
        await open(page);
        await enroll(page).fill('7');
        await expect(page.locator('.sub')).toHaveText(`${TOTAL} records`);
        await expect(resetButton(page)).toHaveCount(0);
        await filterButton(page).click();
        await expect(rows(page)).toHaveCount(2);
        await expect(page).toHaveURL(/\/attendance\?enroll=7$/);
        await expect(page.locator('.sub')).toHaveText('2 records');
        await expect(resetButton(page)).toBeVisible();
        await device(page).selectOption({ label: 'Back office' });
        await filterButton(page).click();
        await expect(rows(page)).toHaveCount(1);
        await expect(rows(page).first()).toContainText('Ramon Reyes');
        await expect(page.locator('.sub')).toHaveText('1 record');
        await resetButton(page).click();
        await expect(page.locator('.sub')).toHaveText(`${TOTAL} records`);
        await expect(device(page)).toBeFocused();
        await expect(page).toHaveURL(/\/attendance$/);
        await expect(enroll(page)).toHaveValue('');
    });

    test('enroll is an exact match, 0 and 00 are real numbers, whitespace is trimmed, Enter submits', async ({ page }) => {
        await open(page);
        for (const [value, count] of [['0', '1 record'], ['00', '1 record'], [' 21 ', '1 record'], ['2', '0 records'], ['1000', '1 record'], ['  ', `${TOTAL} records`]]) {
            await enroll(page).fill(value);
            await enroll(page).press('Enter');
            await expect(page.locator('.sub')).toHaveText(count);
            await expect(filterButton(page)).not.toHaveAttribute('aria-busy', 'true');
        }
        await expect(resetButton(page)).toHaveCount(0);
        await expect(enroll(page)).not.toHaveAttribute('maxlength', /.*/);
    });

    test('date range includes both whole days; the reversed range keeps From and shows the error under To', async ({ page }) => {
        await open(page);
        await applyFilter(page, { from: manilaDay(5), to: manilaDay(5) });
        await expect(rows(page)).toHaveCount(2);
        await expect(rows(page).nth(0)).toContainText('#D5B');
        await expect(rows(page).nth(1)).toContainText('#D5A');
        await expect(rows(page).nth(0).locator('time')).toContainText('23:59:59');
        await expect(rows(page).nth(1).locator('time')).toContainText('00:00:00');
        await applyFilter(page, { from: manilaDay(6), to: manilaDay(4) });
        await expect(page.locator('.sub')).toHaveText('4 records');
        await open(page, `/attendance?from=${manilaDay(4)}&to=${manilaDay(5)}`);
        await expect(page.locator('.err', { hasText: "The end date can't be before the start date." })).toBeVisible();
        await expect(to(page)).toHaveAttribute('aria-invalid', 'true');
        await expect(to(page)).toBeFocused();
        await expect(from(page)).not.toHaveAttribute('aria-invalid', 'true');
        await expect(from(page)).toHaveValue(manilaDay(4));
        await expect(to(page)).toHaveValue('');
        await expect(page).toHaveURL(new RegExp(`/attendance\\?from=${manilaDay(4)}$`));
    });

    test('a search with no match shows the empty state with Reset and the status line', async ({ page }) => {
        await open(page);
        await applyFilter(page, { enroll: 'nobody' });
        await expect(page.getByRole('heading', { name: 'No records match these filters' })).toBeVisible();
        await expect(listStatus(page)).toHaveText('No records match these filters.');
        await expect(page.locator('.sub')).toHaveText('0 records');
        await page.locator('.empty').getByRole('button', { name: 'Reset' }).click();
        await expect(rows(page)).toHaveCount(50);
        await expect(device(page)).toBeFocused();
        await expect(listStatus(page)).toHaveText(`${TOTAL} records, page 1 of 3.`);
    });

    test('typed URL errors never 500: message under the field, focus on it, valid filters kept, bad value not echoed', async ({ page }) => {
        await open(page, '/attendance?device_id=abc&enroll=7');
        await expect(page.locator('.err', { hasText: 'Choose a device from the list.' })).toBeVisible();
        await expect(device(page)).toHaveAttribute('aria-invalid', 'true');
        await expect(device(page)).toBeFocused();
        await expect(enroll(page)).toHaveValue('7');
        await expect(rows(page)).toHaveCount(2);
        await open(page, `/attendance?enroll=${'x'.repeat(25)}`);
        await expect(page.locator('.err', { hasText: 'Enter up to 24 characters.' })).toBeVisible();
        await expect(enroll(page)).toBeFocused();
        await expect(enroll(page)).toHaveValue('');
        await expect(enroll(page)).toHaveAccessibleDescription(/Enter up to 24 characters\. Exact match/);
        await open(page, '/attendance?from=2026-02-30&to=2026-12-05');
        await expect(page.locator('.err', { hasText: 'Enter a valid date, for example 2026-12-05.' })).toBeVisible();
        await expect(from(page)).toBeFocused();
        await expect(to(page)).toHaveValue('2026-12-05');
        for (const bad of ['device_id[]=1', 'enroll[]=x', 'from[]=x', 'to=', 'from=0000-00-00', 'page=999', 'page=0', 'page=abc', 'page=-3']) {
            const response = await page.goto(`/attendance?${bad}`);
            expect(response.status()).toBeLessThan(400);
        }
    });

    test('a long enroll number is not cut by the field: the server error shows', async ({ page }) => {
        await open(page);
        await enroll(page).fill('9'.repeat(30));
        await filterButton(page).click();
        await expect(page.locator('.err', { hasText: 'Enter up to 24 characters.' })).toBeVisible();
        await expect(enroll(page)).toBeFocused();
    });
});

test.describe('pagination', () => {
    test('Older and Newer keep filters, focus the "Attendance log" heading and announce the page', async ({ page }) => {
        await open(page);
        await expect(page.locator('nav.pager')).toHaveAttribute('aria-label', 'Attendance pages');
        await expect(page.locator('.pager .pg')).toHaveText('Page 1 of 3');
        await expect(page.getByRole('link', { name: 'Newer' })).toHaveCount(0);
        await page.getByRole('link', { name: 'Older' }).click();
        await expect(page).toHaveURL(/page=2/);
        await expect(page.getByRole('heading', { level: 2, name: 'Attendance log' })).toBeFocused();
        await expect(listStatus(page)).toHaveText(`${TOTAL} records, page 2 of 3.`);
        await expect(rows(page)).toHaveCount(50);
        await page.getByRole('link', { name: 'Older' }).click();
        await expect(page.locator('.pager .pg')).toHaveText('Page 3 of 3');
        await expect(rows(page)).toHaveCount(32);
        await expect(page.getByRole('link', { name: 'Older' })).toHaveCount(0);
        await page.getByRole('link', { name: 'Newer' }).click();
        await expect(page.locator('.pager .pg')).toHaveText('Page 2 of 3');
        await page.goBack();
        await expect(page.locator('.pager .pg')).toHaveText('Page 3 of 3');
    });

    test('paging keeps the applied filters', async ({ page }) => {
        await open(page, `/attendance?from=${manilaDay(10)}`);
        await page.getByRole('link', { name: 'Older' }).click();
        await expect(page).toHaveURL(/page=2/);
        await expect(listStatus(page)).toContainText('records, page 2 of');
        await expect(page).toHaveURL(new RegExp(`from=${manilaDay(10)}`));
        await expect(from(page)).toHaveValue(manilaDay(10));
    });

    test('pages never repeat or skip a punch', async ({ page }) => {
        const seen = [];
        await open(page);
        for (let p = 1; p <= 3; p++) {
            const texts = await rows(page).evaluateAll((trs) => trs.map((tr) => `${tr.querySelector('.en').textContent}|${tr.querySelector('time').getAttribute('datetime')}|${tr.children[4].textContent}`));
            seen.push(...texts);
            if (p < 3) {
                await page.getByRole('link', { name: 'Older' }).click();
                await expect(page.locator('.pager .pg')).toHaveText(`Page ${p + 1} of 3`);
            }
        }
        expect(seen).toHaveLength(TOTAL);
        expect(new Set(seen).size).toBe(TOTAL);
    });
});

test.describe('export CSV', () => {
    test('a plain download link: href follows the applied filters only, no page, stays enabled and focused, no toast', async ({ page }) => {
        await open(page);
        await expect(exportLink(page)).toHaveAccessibleName('Export CSV');
        await expect(exportLink(page)).toHaveAttribute('href', '/attendance/export');
        await expect(exportLink(page)).toHaveAttribute('download', '');
        await expect(exportLink(page)).not.toHaveAttribute('target', /.*/);
        await expect(exportLink(page)).toHaveAccessibleDescription('Exports every record');
        await enroll(page).fill('7');
        await expect(exportLink(page)).toHaveAttribute('href', '/attendance/export'); // typing does not change it
        await filterButton(page).click();
        await expect(exportLink(page)).toHaveAttribute('href', '/attendance/export?enroll=7');
        await expect(exportLink(page)).toHaveAccessibleDescription('Exports the applied filters');
        await exportLink(page).focus();
        await expect(exportLink(page)).toBeFocused();
        await expect(page.locator('.toast')).toHaveCount(0);
        await resetButton(page).click();
        await expect(exportLink(page)).toHaveAttribute('href', '/attendance/export');
    });

    test('the link keeps filters across pages (no page param) and downloads the matching file', async ({ page }) => {
        await open(page, `/attendance?from=${manilaDay(10)}`);
        await page.getByRole('link', { name: 'Older' }).click();
        await expect(page).toHaveURL(/page=2/);
        await expect(exportLink(page)).toHaveAttribute('href', `/attendance/export?from=${manilaDay(10)}`);
        const [download] = await Promise.all([page.waitForEvent('download'), exportLink(page).click()]);
        expect(download.suggestedFilename()).toMatch(/^attendance-\d{8}-\d{6}\.csv$/);
        const stream = await download.createReadStream();
        const chunks = [];
        for await (const c of stream) chunks.push(c);
        const body = Buffer.concat(chunks);
        expect([...body.subarray(0, 3)]).toEqual([0xEF, 0xBB, 0xBF]);
        const text = body.toString('utf8').slice(1);
        expect(text.split(/\r?\n/)[0]).toBe('Device,"Enroll No",Name,"Punched At",Type,Verify');
        expect(text).toContain("'=HYPERLINK"); // the formula-like name is neutralised in the file
        await expect(page).toHaveURL(/page=2/); // the page did not navigate away
    });
});

test.describe('empty states', () => {
    test('devices but no punches: message and a link to Devices', async ({ page }) => {
        removeSeededPunches();
        await open(page);
        await expect(page.getByRole('heading', { name: 'No records yet' })).toBeVisible();
        await expect(page.locator('.empty')).toContainText('Use Pull logs on the Devices page.');
        await expect(page.locator('.empty').getByRole('link', { name: 'Open Devices' })).toHaveAttribute('href', '/devices');
        await expect(page.locator('.sub')).toHaveText('0 records');
        await expect(exportLink(page)).toHaveAttribute('href', '/attendance/export'); // a header-only file
    });
});

test.describe('responsive, themes and accessibility', () => {
    for (const [w, h] of [[1200, 800], [861, 700], [720, 560], [600, 400]]) {
        for (const scheme of ['light', 'dark']) {
            test(`axe clean and no sideways scroll at ${w}x${h}, ${scheme}: page, filter errors, empty state`, async ({ page }) => {
                await page.setViewportSize({ width: w, height: h });
                await page.emulateMedia({ colorScheme: scheme });
                await open(page);
                expect(await axeViolations(page)).toEqual([]);
                if (w <= 720) expect(await noSidewaysScroll(page)).toBe(true);
                await open(page, `/attendance?device_id=abc&enroll=${'x'.repeat(25)}&from=2026-02-30`);
                await expect(page.locator('.err')).toHaveCount(3);
                expect(await axeViolations(page)).toEqual([]);
                if (w <= 720) expect(await noSidewaysScroll(page)).toBe(true);
                await open(page, '/attendance?enroll=nobody');
                await expect(page.getByRole('heading', { name: 'No records match these filters' })).toBeVisible();
                expect(await axeViolations(page)).toEqual([]);
                if (w <= 720) expect(await noSidewaysScroll(page)).toBe(true);
            });
        }
    }

    test('the Employee column keeps room and the long name wraps inside the card', async ({ page }) => {
        await page.setViewportSize({ width: 720, height: 560 });
        await open(page);
        const cell = rows(page).nth(4).locator('td.emp');
        expect((await cell.boundingBox()).width).toBeGreaterThanOrEqual(190);
        await expect(rows(page).nth(4).locator('.nm')).toHaveText(LONG60);
        expect(await noSidewaysScroll(page)).toBe(true);
        const region = page.getByRole('region', { name: 'Attendance log' });
        expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    });

    test('forced colours: pills keep a border and the page stays axe clean', async ({ page }) => {
        await page.emulateMedia({ forcedColors: 'active' });
        await open(page);
        const border = await page.locator('.atable .pill').first().evaluate((el) => getComputedStyle(el).borderTopWidth);
        expect(border).toBe('1px');
        expect(await axeViolations(page)).toEqual([]);
    });

    test('keyboard only: filters, Filter, Reset, table region, paging, Export', async ({ page }) => {
        await open(page);
        await device(page).focus();
        await page.keyboard.press('Tab');
        await expect(enroll(page)).toBeFocused();
        await page.keyboard.type('7');
        await page.keyboard.press('Enter');
        await expect(rows(page)).toHaveCount(2);
        await filterButton(page).focus(); // the date fields have several inner stops, so start from the button
        await page.keyboard.press('Tab'); // Reset
        await expect(resetButton(page)).toBeFocused();
        await page.keyboard.press('Tab'); // table region
        await expect(page.getByRole('region', { name: 'Attendance log' })).toBeFocused();
        await resetButton(page).focus();
        await page.keyboard.press('Enter');
        await expect(rows(page)).toHaveCount(50);
        await expect(device(page)).toBeFocused();
        await page.getByRole('link', { name: 'Older' }).focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('heading', { level: 2, name: 'Attendance log' })).toBeFocused();
        await exportLink(page).focus();
        await expect(exportLink(page)).toBeFocused();
    });
});
