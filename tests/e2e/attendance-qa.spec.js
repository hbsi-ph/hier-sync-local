import fs from 'node:fs';
import {
    axeViolations, expect, manilaDay, removeSeededPunches, removeSeededUsers, seedPunches, seedUsers, test,
} from './fixtures';

// Independent QA probes for phase 5 (Attendance): the real CSV download, states, layout, keyboard and the shared
// Pagination change. Scratch database only.
const FORMULA = '=HYPERLINK("http://example.test","Click")';
const PEOPLE = [
    { enroll: 7, name: 'Jane Cruz' },
    { enroll: 21, name: '李小龍' },
    { enroll: 44, name: FORMULA },
    { enroll: 45, name: '+1 Ana, "Perez"' },
    { enroll: 46, name: '@admin' },
    { enroll: 31, name: 'Averyveryverylongsurnamewithoutanyspacesthatkeepsgoingandgoi' },
    { enroll: 7, device: 'Back office', name: 'Ramon Reyes' },
];
const PUNCHES = [
    { enroll: 7, at: 5, mode: 0, verify: 1 },
    { enroll: 21, at: 10, mode: 1, verify: 2 },
    { enroll: 44, at: 20, mode: 7, verify: 12 },
    { enroll: 45, at: 21, mode: 2, verify: 1 },
    { enroll: 46, at: 22, mode: 4, verify: 1 },
    { enroll: 31, at: 25, mode: 5, verify: 15 },
    { enroll: 0, at: 30, mode: 0, verify: 1 },
    { enroll: 7, device: 'Back office', at: 40, mode: 3, verify: 1 },
    { enroll: 'D5A', at: `${manilaDay(5)} 00:00:00` },
    { enroll: 'D5B', at: `${manilaDay(5)} 23:59:59` },
];
test.beforeEach(() => { seedUsers(PEOPLE); seedPunches(PUNCHES, 120); });
test.afterEach(() => { removeSeededPunches(); removeSeededUsers(); });

const shots = process.env.QA_SHOTS ?? process.env.TEMP ?? '.';
const open = async (page, url = '/attendance') => { await page.goto(url); await expect(page.getByRole('heading', { level: 1, name: 'Attendance' })).toBeVisible(); };
const download = async (page) => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export CSV' }).click()]);
    const path = await d.path();
    return { name: d.suggestedFilename(), buf: fs.readFileSync(path) };
};

for (const [w, h] of [[1200, 800], [861, 700], [720, 560], [600, 400]]) {
    for (const scheme of ['light', 'dark']) {
        test(`attendance ${w}x${h} ${scheme}: axe on data, error and empty states, no sideways scroll, one region`, async ({ page }) => {
            const errors = [];
            page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
            await page.emulateMedia({ colorScheme: scheme });
            await page.setViewportSize({ width: w, height: h });
            await open(page);
            const s = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
            expect(s[0]).toBeLessThanOrEqual(s[1]);
            expect(await axeViolations(page)).toEqual([]);
            await expect(page.getByRole('region')).toHaveCount(1);
            await page.screenshot({ path: `${shots}/a5-${w}-${scheme}.png`, fullPage: true });
            for (const qs of ['device_id=abc&enroll=1001', 'from=2026-02-30&to=2026-12-05', 'from=2026-12-05&to=2026-12-01', 'enroll=999999', 'device_id=1&enroll=nobody']) {
                await open(page, `/attendance?${qs}`);
                expect(await axeViolations(page), qs).toEqual([]);
            }
            expect(errors).toEqual([]);
        });
    }
}

test('Export CSV by real click: BOM, header, sentence-case Type, escaped cells, quoting, order and name keyed by device', async ({ page }) => {
    await open(page);
    const { name, buf } = await download(page);
    expect(name).toMatch(/^attendance-\d{8}-\d{6}\.csv$/);
    expect([...buf.subarray(0, 3)]).toEqual([0xEF, 0xBB, 0xBF]);
    const text = buf.toString('utf8').slice(1);
    const lines = text.trim().split(/\r?\n/);
    expect(lines[0].replace(/"/g, '')).toBe('Device,Enroll No,Name,Punched At,Type,Verify'); // QA: raw header is quoted by fputcsv (see report)
    expect(lines.length).toBe(1 + 130);
    expect(text).toContain("'=HYPERLINK");
    expect(text).toContain("\"'+1 Ana, \"\"Perez\"\"\"");
    expect(text).toContain("'@admin");
    for (const label of ['Check in', 'Check out', 'Break out', 'Break in', 'Overtime in', 'Overtime out', 'Mode 7']) expect(text.replace(/"/g, ''), label).toContain(`,${label},`);
    expect(text).not.toMatch(/Check-In|Check-Out|OT-In|OT-Out/);
    expect(text.replace(/"/g, '')).toContain('Back office,7,Ramon Reyes');
    expect(text.replace(/"/g, '')).toContain('Main entrance,7,Jane Cruz');
    const times = lines.slice(1).map((l) => l.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)[0]);
    expect([...times].sort().reverse()).toEqual(times);
    expect(text).toContain('李小龍');
});

test('Export honours the applied filters only: typing does not change it, Filter does, enroll 0 and bounds', async ({ page }) => {
    await open(page);
    const link = page.getByRole('link', { name: 'Export CSV' });
    await expect(page.getByText('Exports every record')).toBeVisible();
    await page.getByLabel('Enroll no.').fill('7');
    await expect(link).toHaveAttribute('href', /\/attendance\/export$/);
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(link).toHaveAttribute('href', /export\?.*enroll=7/);
    await expect(link).not.toHaveAttribute('href', /page=/);
    await expect(page.getByText('Exports the applied filters')).toBeVisible();
    let { buf } = await download(page);
    let rows = buf.toString('utf8').slice(1).trim().split(/\r?\n/).slice(1);
    expect(rows.length).toBe(2);
    expect(rows.every((r) => r.split(',')[1] === '7')).toBe(true);
    await page.getByLabel('Enroll no.').fill('0');
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(page.locator('.sub')).toHaveText('1 record');
    ({ buf } = await download(page));
    expect(buf.toString('utf8').slice(1).trim().split(/\r?\n/).length).toBe(2);
    await page.getByRole('button', { name: 'Reset' }).first().click();
    await expect(page.getByLabel('Device')).toBeFocused();
    await page.getByLabel('From').fill(manilaDay(5));
    await page.getByLabel('To').fill(manilaDay(5));
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(link).toHaveAttribute("href", /from=/);
    ({ buf } = await download(page));
    const t = buf.toString('utf8');
    expect(t).toContain('D5A');
    expect(t).toContain('D5B');
    expect(t.trim().split(/\r?\n/).length).toBe(3);
});

test('typed export URL with a bad filter redirects to the page with the error, never a CSV', async ({ page }) => {
    const res = await page.goto('/attendance/export?from=2026-02-30');
    expect(res.headers()['content-type']).toContain('text/html');
    await expect(page.getByRole('heading', { level: 1, name: 'Attendance' })).toBeVisible();
    await expect(page.getByText('Enter a valid date, for example 2026-12-05.')).toBeVisible();
});

test('first full load announces nothing, an Inertia visit announces, no console errors; From before To keeps To error only', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('status').filter({ hasText: /./ })).toHaveCount(0);
    await page.getByLabel('Enroll no.').fill('7');
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(page.getByRole('status').filter({ hasText: '2 records, page 1 of 1.' })).toHaveCount(1);
    await open(page, `/attendance?from=${manilaDay(1)}&to=${manilaDay(3)}`);
    await expect(page.getByLabel('To')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('From')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('From')).toHaveValue(manilaDay(1));
    await expect(page.getByLabel('To')).toHaveValue('');
    await expect(page.getByLabel('To')).toBeFocused();
    await expect(page.getByText("The end date can't be before the start date.")).toBeVisible();
});

test('half-typed date typed by hand: message under the field, focus there, no request; fixing it clears the message', async ({ page }) => {
    await open(page);
    let requests = 0;
    page.on('request', (r) => { if (r.url().includes('/attendance') && r.headers()['x-inertia']) requests++; });
    await page.getByLabel('From').click();
    await page.keyboard.type('12');
    await page.getByRole('button', { name: /^Filter/ }).click();
    await expect(page.getByText('Enter a complete date.')).toBeVisible();
    await expect(page.getByLabel('From')).toBeFocused();
    await expect(page.getByLabel('From')).toHaveAttribute('aria-invalid', 'true');
    expect(requests).toBe(0);
    await page.getByLabel('From').fill(manilaDay(5));
    await expect(page.getByText('Enter a complete date.')).toHaveCount(0);
});

test('keyboard only: filter, page through, Export reachable, Reset returns focus to Device', async ({ page }) => {
    await open(page);
    await page.getByLabel('Device').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Enroll no.')).toBeFocused();
    await page.keyboard.type('1001');
    await page.keyboard.press('Enter');
    await expect(page.locator('.sub')).toHaveText('1 record');
    await expect(page.getByRole('button', { name: 'Reset' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Reset' }).first().focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Device')).toBeFocused();
    await expect(page.getByRole('status').filter({ hasText: /records, page 1 of 3\./ })).toHaveCount(1);
    await page.getByRole('link', { name: /Older/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByRole('heading', { name: 'Attendance log' })).toBeFocused();
    await expect(page.getByRole('link', { name: /Newer/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Older/ })).toBeVisible();
});

test('typed bad URLs never 500 and keep valid params', async ({ page }) => {
    for (const qs of ['device_id[]=1', 'enroll[]=x', `enroll=${'9'.repeat(25)}`, 'from[]=x', 'to=', 'from=0000-00-00', 'page=999', 'page=0', 'page=abc', 'device_id=007&enroll=7']) {
        const res = await page.goto(`/attendance?${qs}`);
        expect(res.status(), qs).toBeLessThan(400);
        await expect(page.getByRole('heading', { level: 1, name: 'Attendance' })).toBeVisible();
    }
});

test('table: sentence-case type pills with icons, time element, Unknown name, unique structure, min employee width', async ({ page }) => {
    await page.setViewportSize({ width: 720, height: 560 });
    await open(page);
    const pills = await page.locator('tbody .pill').evaluateAll((ps) => [...new Set(ps.map((p) => `${p.textContent.trim()}|${!!p.querySelector('svg')}`))]);
    for (const p of ['Check in|true', 'Check out|true', 'Mode 7|true']) expect(pills).toContain(p);
    expect(pills.join()).not.toMatch(/Check-/);
    await expect(page.locator('time').first()).toHaveAttribute('datetime', /\+08:00$/);
    expect(await page.locator('tbody [tabindex], tbody a, tbody button').count()).toBe(0);
    await expect(page.locator('tbody tr', { hasText: '#99' })).toHaveCount(0);
    const w = await page.locator('td.emp').first().evaluate((e) => e.getBoundingClientRect().width);
    expect(w).toBeGreaterThanOrEqual(180);
    const region = page.getByRole('region', { name: 'Attendance log' });
    await region.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => region.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
});

test('pagination component change: Users and Sync logs keep Previous / Next, Attendance uses Newer / Older', async ({ page }) => {
    await page.goto('/sync-logs?page=1');
    const sl = page.getByRole('navigation', { name: 'Log pages' });
    if (await sl.count()) await expect(sl).toContainText(/Next|Previous/);
    await page.goto('/users');
    const un = page.getByRole('navigation', { name: 'User pages' });
    if (await un.count()) { await expect(un).toContainText(/Next/); await expect(un).not.toContainText(/Older/); }
    await open(page);
    await expect(page.getByRole('navigation', { name: 'Attendance pages' })).toContainText('Older');
});

test('sidebar: Attendance is an in-app link (no full page load) and the other pages still open', async ({ page }) => {
    await page.goto('/devices');
    await page.evaluate(() => { window.__mark = 1; });
    await page.getByRole('navigation').getByRole('link', { name: 'Attendance' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Attendance' })).toBeVisible();
    expect(await page.evaluate(() => window.__mark)).toBe(1);
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Attendance' })).toHaveAttribute('aria-current', 'page');
    for (const [name, h] of [['Users', 'Users'], ['Sync logs', 'Sync logs'], ['Payroll Sync', 'Payroll Sync'], ['Settings', 'Settings'], ['Devices', 'Devices']]) {
        await page.getByRole('navigation').getByRole('link', { name }).click();
        await expect(page.getByRole('heading', { level: 1, name: h })).toBeVisible();
    }
});

test('forced colours and reduced motion on Attendance', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 720, height: 560 });
    await open(page);
    expect(await axeViolations(page)).toEqual([]);
    const anim = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => { const c = getComputedStyle(e); return c.animationName !== 'none' && parseFloat(c.animationDuration) > 0.01; }).length);
    expect(anim).toBe(0);
});
