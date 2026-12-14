import { nextTick } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SyncLogs from '../../resources/js/Pages/SyncLogs/Index.vue';

const inertia = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@inertiajs/vue3', async () => {
    const { defineComponent, h } = await import('vue');
    return {
        Head: { render: () => null },
        Link: defineComponent({
            props: ['href'],
            emits: ['click'],
            setup: (p, { slots, emit, attrs }) => () => h('a', { href: p.href, class: attrs.class, onClick: (e) => { e.preventDefault(); emit('click', e); } }, slots.default?.()),
        }),
        router: { get: inertia.get },
    };
});

const OPTIONS = {
    devices: [{ id: 1, name: 'Front gate' }, { id: 7, name: 'Warehouse' }],
    types: [{ value: 'push', label: 'Push to payroll' }, { value: 'device_sync', label: 'Device sync' }],
    levels: [{ value: 'success', label: 'Success' }, { value: 'error', label: 'Error' }, { value: 'warning', label: 'Warning' }, { value: 'info', label: 'Info' }],
};
const row = (id, over = {}) => ({
    id, time: '2026-12-05T14:03:09+08:00', type: 'push', type_label: 'Push to payroll', level: 'success', device_name: 'Front gate', device_serial: 'CJDE1',
    records: 142, duration_ms: 1830, message: `Pushed ${id}`, ...over,
});
const none = { device_id: null, type: null, level: null, from: null, to: null };
const baseProps = (over = {}) => ({
    logs: { data: [row(3), row(2, { level: 'error', device_name: null, device_serial: null, records: null, duration_ms: null }), row(1)], current_page: 1, last_page: 1, per_page: 50, total: 3, prev_url: null, next_url: null },
    filters: { ...none },
    options: OPTIONS,
    retention: 30,
    stats: { errors24h: 2, pushed24h: 1284 },
    errors: {},
    ...over,
});

async function mountPage(over = {}) {
    const w = mount(SyncLogs, { props: baseProps(over), attachTo: document.body });
    await flushPromises();
    return w;
}
const field = (w, label) => w.find(`#${CSS.escape(w.findAll('label').find((l) => l.text() === label).attributes('for'))}`);
const button = (w, text) => w.findAll('button').find((b) => b.text().startsWith(text));
const stat = (w, label) => w.findAll('.stat').find((s) => s.find('.l').text() === label);
const fieldError = (w, label) => field(w, label).element.closest('.field').querySelector('.err');

beforeEach(() => {
    inertia.get.mockReset();
});

describe('Sync logs: structure', () => {
    it('header copy with the retention, strip labels and values, and a named form with five labelled fields', async () => {
        const w = await mountPage();
        expect(w.find('h1').text()).toBe('Sync logs');
        expect(w.find('.sub').text()).toBe('History of pushes, device syncs, user pulls, tests and setting changes. Entries are kept for 30 days.');
        expect(stat(w, 'Entries').find('.v').text()).toBe('3');
        expect(stat(w, 'Records pushed (24 h)').find('.v').text()).toBe('1,284');
        expect(stat(w, 'Errors (24 h)').find('.v').text()).toBe('2');
        const form = w.find('form');
        expect(form.attributes('novalidate')).toBeDefined();
        expect(document.getElementById(form.attributes('aria-labelledby')).textContent).toBe('Filter log entries');
        expect(w.findAll('select')).toHaveLength(3);
        expect(w.findAll('input[type=date]')).toHaveLength(2);
        expect(field(w, 'Device').findAll('option').map((o) => o.text())).toEqual(['All devices', 'Front gate', 'Warehouse']);
        expect(field(w, 'Type').find('option').text()).toBe('All types');
        expect(field(w, 'Level').find('option').text()).toBe('All levels');
        expect(button(w, 'Reset')).toBeUndefined();
    });

    it('the table: caption with the zone, scoped headers, a named focusable region, time as text inside <time>, None for empty cells', async () => {
        const w = await mountPage();
        const region = w.find('[role=region]');
        expect(region.attributes('tabindex')).toBe('0');
        expect(document.getElementById(region.attributes('aria-labelledby')).textContent).toBe('Log entries');
        expect(w.find('caption').text()).toBe('Sync log entries, newest first. Times are Asia/Manila. Page 1 of 1, 3 entries.');
        expect(w.findAll('thead th').map((t) => t.text())).toEqual(['Time (Asia/Manila)', 'Type', 'Level', 'Device', 'Records', 'Message']);
        expect(w.findAll('thead th').every((t) => t.attributes('scope') === 'col')).toBe(true);
        const time = w.find('tbody tr time');
        expect(time.text()).toBe('5 Dec 2026, 14:03:09');
        expect(time.attributes('datetime')).toBe('2026-12-05T14:03:09+08:00');
        expect(w.find('tbody [tabindex]').exists()).toBe(false);
        const second = w.findAll('tbody tr')[1];
        expect(second.findAll('.sr-only').map((s) => s.text())).toEqual(['None', 'None']);
        expect(second.find('.pill').text()).toBe('Error');
        expect(second.find('.pill').classes()).toContain('bad');
        expect(second.find('.pill svg').exists()).toBe(true);
    });

    it('long and hostile text is rendered as text', async () => {
        const hostile = '=cmd|\' /C calc\'!A0 <b>not bold</b> ' + 'A'.repeat(600);
        const w = await mountPage({ logs: { ...baseProps().logs, data: [row(1, { message: hostile })], total: 1 } });
        expect(w.find('td.msg').text()).toBe(hostile);
        expect(w.find('td.msg b').exists()).toBe(false);
    });
});

describe('Sync logs: filter form', () => {
    it('is filled from props.filters (device as a string) and shows Reset, Matching entries and the export link only for APPLIED filters', async () => {
        const w = await mountPage({ filters: { ...none, device_id: '7', level: 'error', from: '2026-12-01' } });
        expect(field(w, 'Device').element.value).toBe('7');
        expect(field(w, 'Level').element.value).toBe('error');
        expect(field(w, 'From').element.value).toBe('2026-12-01');
        expect(button(w, 'Reset')).toBeDefined();
        expect(stat(w, 'Matching entries')).toBeDefined();
        expect(w.find('[data-testid=export]').attributes('href')).toBe('/sync-logs/export?device_id=7&level=error&from=2026-12-01');
        expect(w.find('[data-testid=export]').attributes('download')).toBeDefined();
        expect(w.find('caption').text()).toContain('filters applied');
    });

    it('typing changes nothing until Filter: no visit, no Reset, the export link is unchanged', async () => {
        const w = await mountPage();
        await field(w, 'Level').setValue('error');
        expect(inertia.get).not.toHaveBeenCalled();
        expect(button(w, 'Reset')).toBeUndefined();
        expect(w.find('[data-testid=export]').attributes('href')).toBe('/sync-logs/export');
    });

    it('Filter makes one GET visit with empty values stripped and the Inertia options', async () => {
        const w = await mountPage();
        await field(w, 'Level').setValue('error');
        await field(w, 'To').setValue('2026-12-05');
        await w.find('form').trigger('submit');
        expect(inertia.get).toHaveBeenCalledTimes(1);
        const [url, data, options] = inertia.get.mock.calls[0];
        expect(url).toBe('/sync-logs');
        expect(data).toEqual({ level: 'error', to: '2026-12-05' });
        expect(options).toMatchObject({ preserveState: true, replace: true, preserveScroll: true });
    });

    it('busy: Filtering…, aria-busy and aria-disabled, a second submit is ignored, cleared when the visit finishes', async () => {
        const w = await mountPage();
        await field(w, 'Level').setValue('error');
        await w.find('form').trigger('submit');
        const filter = button(w, 'Filtering');
        expect(filter.attributes('aria-busy')).toBe('true');
        expect(filter.attributes('aria-disabled')).toBe('true');
        await w.find('form').trigger('submit');
        expect(inertia.get).toHaveBeenCalledTimes(1);
        inertia.get.mock.calls[0][2].onFinish();
        await nextTick();
        expect(button(w, 'Filter').attributes('aria-busy')).toBeUndefined();
    });

    it('a half-typed date shows "Enter a complete date." under its field, focuses it and does not visit', async () => {
        const w = await mountPage();
        Object.defineProperty(field(w, 'From').element, 'validity', { value: { badInput: true } });
        await w.find('form').trigger('submit');
        await flushPromises();
        expect(inertia.get).not.toHaveBeenCalled();
        expect(fieldError(w, 'From').textContent).toBe('Enter a complete date.');
        expect(field(w, 'From').attributes('aria-invalid')).toBe('true');
        expect(field(w, 'From').attributes('aria-describedby')).toContain(fieldError(w, 'From').id);
        expect(document.activeElement).toBe(field(w, 'From').element);
        await field(w, 'Level').setValue('error'); // an edit takes the client message away
        expect(fieldError(w, 'From')).toBeNull();
    });

    it('rebuilds the form from new filters (Back, Forward, or a correction by the server) and drops unapplied edits', async () => {
        const w = await mountPage({ filters: { ...none, level: 'error' } });
        await field(w, 'Type').setValue('push'); // unapplied
        await w.setProps({ filters: { ...none, from: '2026-12-01' } });
        expect(field(w, 'Level').element.value).toBe('');
        expect(field(w, 'Type').element.value).toBe('');
        expect(field(w, 'From').element.value).toBe('2026-12-01');
        expect(w.find('[data-testid=export]').attributes('href')).toBe('/sync-logs/export?from=2026-12-01');
    });

    it('a page change with unchanged filters (Inertia keeps the same filters object) also drops unapplied edits', async () => {
        const filters = { ...none, level: 'error' };
        const w = await mountPage({ filters });
        await field(w, 'Type').setValue('push'); // unapplied
        await w.setProps({ logs: { ...baseProps().logs, current_page: 2, last_page: 3, total: 120, next_url: null, prev_url: '/sync-logs?level=error' }, filters });
        await flushPromises();
        expect(field(w, 'Type').element.value).toBe('');
        expect(field(w, 'Level').element.value).toBe('error');
    });

    it('Reset clears the form and unapplied edits, visits /sync-logs without data, then focuses Device', async () => {
        const w = await mountPage({ filters: { ...none, level: 'error' } });
        await field(w, 'Type').setValue('push');
        await button(w, 'Reset').trigger('click');
        expect(field(w, 'Level').element.value).toBe('');
        expect(field(w, 'Type').element.value).toBe('');
        const [url, data, options] = inertia.get.mock.calls[0];
        expect([url, data]).toEqual(['/sync-logs', {}]);
        expect(options).toMatchObject({ preserveState: true, replace: true, preserveScroll: true });
        await w.setProps({ filters: { ...none } }); // the response: Reset disappears
        options.onFinish();
        await flushPromises();
        expect(button(w, 'Reset')).toBeUndefined();
        expect(document.activeElement).toBe(field(w, 'Device').element);
    });
});

describe('Sync logs: server errors', () => {
    const nested = { filters: { from: 'Enter a valid date, for example 2026-12-05.', level: 'Choose a level from the list.' } };

    it('reads the nested bag, shows each message under its field with aria-invalid and aria-describedby, and does not echo a value', async () => {
        const w = await mountPage({ errors: nested });
        expect(fieldError(w, 'From').textContent).toBe('Enter a valid date, for example 2026-12-05.');
        expect(field(w, 'From').attributes('aria-invalid')).toBe('true');
        expect(field(w, 'From').attributes('aria-describedby')).toContain(fieldError(w, 'From').id);
        expect(fieldError(w, 'Level').textContent).toBe('Choose a level from the list.');
        expect(field(w, 'Level').attributes('aria-invalid')).toBe('true');
        expect(field(w, 'From').element.value).toBe('');
        expect(fieldError(w, 'Device')).toBeNull();
    });

    it('also reads the flat shape as a fallback', async () => {
        const w = await mountPage({ errors: { to: "The end date can't be before the start date." } });
        expect(fieldError(w, 'To').textContent).toBe("The end date can't be before the start date.");
    });

    it('on load, focus goes to the first invalid field in form order', async () => {
        const w = await mountPage({ errors: nested });
        expect(document.activeElement).toBe(field(w, 'Level').element); // level comes before from
    });

    it('with no errors nothing is focused on load', async () => {
        await mountPage();
        expect(document.activeElement).toBe(document.body);
    });

    it('after a visit that returns errors focus moves to the first invalid field, and the next clean response clears them', async () => {
        const w = await mountPage();
        await w.setProps({ errors: { filters: { to: 'Enter a valid date, for example 2026-12-05.' } } });
        await flushPromises();
        expect(document.activeElement).toBe(field(w, 'To').element);
        await w.setProps({ errors: {} });
        expect(fieldError(w, 'To')).toBeNull();
        expect(field(w, 'To').attributes('aria-invalid')).toBeUndefined();
    });
});

describe('Sync logs: pagination, status line and empty states', () => {
    const paged = (current) => baseProps({
        logs: {
            ...baseProps().logs, current_page: current, last_page: 3, total: 120,
            prev_url: current > 1 ? `/sync-logs?${current > 2 ? `page=${current - 1}&` : ''}level=error`.replace(/&$|\?$/, '') : null,
            next_url: current < 3 ? `/sync-logs?page=${current + 1}&level=error` : null,
        },
        filters: { ...none, level: 'error' },
    });

    it('a named nav with "Page X of Y" and real links; the ends have one link; nothing for a single page', async () => {
        const first = mount(SyncLogs, { props: paged(1), attachTo: document.body });
        expect(first.find('nav').attributes('aria-label')).toBe('Log pages');
        expect(first.find('nav').text()).toContain('Page 1 of 3');
        expect(first.findAll('nav a').map((a) => a.text())).toEqual(['Next']);
        expect(first.find('nav a').attributes('href')).toBe('/sync-logs?page=2&level=error');
        const mid = mount(SyncLogs, { props: paged(2), attachTo: document.body });
        expect(mid.findAll('nav a').map((a) => a.text())).toEqual(['Previous', 'Next']);
        const last = mount(SyncLogs, { props: paged(3), attachTo: document.body });
        expect(last.findAll('nav a').map((a) => a.text())).toEqual(['Previous']);
        expect((await mountPage()).find('nav.pager').exists()).toBe(false);
    });

    it('the status line is empty on load and announces once after each response', async () => {
        const w = mount(SyncLogs, { props: paged(1), attachTo: document.body });
        await flushPromises();
        const status = () => w.find('[role=status]').text();
        expect(status()).toBe('');
        await w.setProps(paged(2));
        await flushPromises();
        expect(status()).toBe('120 entries, page 2 of 3.');
    });

    it('after a pagination click the next response moves focus to the Log entries heading; a filter visit does not', async () => {
        const w = mount(SyncLogs, { props: paged(1), attachTo: document.body });
        window.scrollTo = vi.fn();
        await w.find('nav a').trigger('click');
        await w.setProps(paged(2));
        await flushPromises();
        expect(document.activeElement).toBe(w.find('h2[tabindex="-1"]').element);
        expect(w.find('h2[tabindex="-1"]').text()).toBe('Log entries');
        w.find('select').element.focus();
        await w.setProps(paged(3));
        await flushPromises();
        expect(document.activeElement).not.toBe(w.find('h2[tabindex="-1"]').element);
    });

    it('empty with no filters: the plain empty state, no table, no Reset', async () => {
        const w = await mountPage({ logs: { ...baseProps().logs, data: [], total: 0 } });
        expect(w.find('table').exists()).toBe(false);
        expect(w.find('.empty h3').text()).toBe('No entries yet');
        expect(w.find('.empty').text()).toContain('They appear here as pushes and syncs run.');
        expect(button(w, 'Reset')).toBeUndefined();
        expect(w.find('.empty').classes()).not.toContain('card'); // no card inside the card
    });

    it('empty with filters: "No entries match these filters" with a working Reset', async () => {
        const w = await mountPage({ logs: { ...baseProps().logs, data: [], total: 0 }, filters: { ...none, level: 'error' } });
        expect(w.find('.empty h3').text()).toBe('No entries match these filters');
        expect(stat(w, 'Matching entries').find('.v').text()).toBe('0');
        await w.find('.empty button').trigger('click');
        expect(inertia.get).toHaveBeenCalledWith('/sync-logs', {}, expect.objectContaining({ preserveState: true }));
    });
});
