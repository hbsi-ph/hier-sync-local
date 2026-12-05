import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import Attendance from '../../resources/js/Pages/Attendance/Index.vue';
import {
    avatarInitial, cleanQuery, exportHint, exportHref, firstInvalidKey, hasFilters, PARTIAL_DATE, personName, readErrors, statusLine,
    subLine, tableCaption, typePill,
} from '../../resources/js/utils/attendance';
import { PARTIAL_DATE as SHARED_PARTIAL_DATE } from '../../resources/js/utils/filters';
import { PARTIAL_DATE as SYNC_LOGS_PARTIAL_DATE } from '../../resources/js/utils/syncLogs';

const inertia = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@inertiajs/vue3', async () => {
    const { defineComponent, h } = await import('vue');
    return {
        Head: { render: () => null },
        Link: defineComponent({ props: ['href'], setup: (p, { slots }) => () => h('a', { href: p.href }, slots.default?.()) }),
        router: { get: inertia.get },
    };
});

const row = (over = {}) => ({
    id: 1, enroll_number: '7', name: 'Jane Cruz', punched_at: '2026-12-05T14:03:09+08:00', date_label: '5 Dec 2026', time_label: '14:03:09',
    in_out_mode: 0, in_out_label: 'Check in', in_out_kind: 'in', verify_label: 'Fingerprint', device_id: 1, device_name: 'Door', ...over,
});
const logs = (data, over = {}) => ({ data, current_page: 1, last_page: 1, per_page: 50, total: data.length, prev_url: null, next_url: null, ...over });
const base = (over = {}) => ({
    logs: logs([
        row(),
        row({ id: 2, enroll_number: '21', name: '李小龍', in_out_mode: 1, in_out_label: 'Check out', in_out_kind: 'out', verify_label: 'Card' }),
        row({ id: 3, enroll_number: '99', name: null, in_out_mode: 7, in_out_label: 'Mode 7', in_out_kind: 'other', verify_label: '12' }),
        row({ id: 4, enroll_number: '44', name: '=HYPERLINK("http://x","y")' }),
    ]),
    filters: { device_id: null, enroll: null, from: null, to: null },
    options: { devices: [{ id: 1, name: 'Door' }, { id: 2, name: 'Warehouse' }] },
    exportUrl: '/attendance/export',
    errors: {},
    ...over,
});
const mountPage = (props = base()) => mount(Attendance, { props, attachTo: document.body });

describe('attendance utils', () => {
    it('cleans the query: trims, drops empties, keeps enroll 0, never page', () => {
        expect(cleanQuery({ device_id: '', enroll: ' 0 ', from: '2026-12-01', to: '', page: '3', x: 'y' })).toEqual({ enroll: '0', from: '2026-12-01' });
        expect(cleanQuery({ enroll: '   ' })).toEqual({});
    });
    it('hasFilters is strict about empty values but treats 0 as a filter', () => {
        expect(hasFilters({ device_id: null, enroll: '', from: null, to: null })).toBe(false);
        expect(hasFilters({ enroll: '0' })).toBe(true);
    });
    it('reads nested errors in field order', () => {
        const errors = { filters: { to: ['The end date can\'t be before the start date.'], enroll: 'Enter up to 24 characters.' } };
        expect(readErrors(errors)).toEqual({ enroll: 'Enter up to 24 characters.', to: "The end date can't be before the start date." });
        expect(firstInvalidKey(readErrors(errors))).toBe('enroll');
        expect(firstInvalidKey({})).toBeNull();
    });
    it('counts with singular, zero and thousands separators', () => {
        expect(subLine(1)).toBe('1 record');
        expect(subLine(0)).toBe('0 records');
        expect(subLine(1200)).toBe('1,200 records');
    });
    it('every visit has a status line', () => {
        expect(statusLine({ total: 137, current: 2, last: 3, applied: false })).toBe('137 records, page 2 of 3.');
        expect(statusLine({ total: 1, current: 1, last: 1, applied: true })).toBe('1 record, page 1 of 1.');
        expect(statusLine({ total: 0, current: 1, last: 1, applied: true })).toBe('No records match these filters.');
        expect(statusLine({ total: 0, current: 1, last: 1, applied: false })).toBe('No records yet.');
    });
    it('caption names the clock and the filters', () => {
        expect(tableCaption({ total: 2, current: 1, last: 1, applied: true })).toContain("Times are the terminal's clock (Manila time).");
        expect(tableCaption({ total: 2, current: 1, last: 1, applied: true })).toContain('filters applied');
        expect(tableCaption({ total: 2, current: 1, last: 1, applied: false })).not.toContain('filters applied');
    });
    it('names and avatar: Unknown for no name, first code point otherwise, enroll number as fallback initial', () => {
        expect(personName({ name: null })).toBe('Unknown');
        expect(personName({ name: '   ' })).toBe('Unknown');
        expect(personName({ name: 'Åsa' })).toBe('Åsa');
        expect(avatarInitial({ name: '\u{20BB7}野' })).toBe('\u{20BB7}');
        expect(avatarInitial({ name: null, enroll_number: 'e9' })).toBe('E');
    });
    it('type pills: in good, out and other neutral, each with an icon', () => {
        expect(typePill('in')).toEqual({ variant: 'good', icon: 'login' });
        expect(typePill('out')).toEqual({ variant: 'neutral', icon: 'logout' });
        expect(typePill('other')).toEqual({ variant: 'neutral', icon: 'info' });
        expect(typePill('whatever').variant).toBe('neutral');
    });
    it('export href only accepts the export route; hint says what is exported', () => {
        expect(exportHref('/attendance/export?enroll=7')).toBe('/attendance/export?enroll=7');
        expect(exportHref('https://evil.test/x')).toBe('/attendance/export');
        expect(exportHref(undefined)).toBe('/attendance/export');
        expect(exportHint(false)).toBe('Exports every record');
        expect(exportHint(true)).toBe('Exports the applied filters');
    });
    it('the half-typed date message is one shared constant', () => {
        expect(PARTIAL_DATE).toBe('Enter a complete date.');
        expect(SHARED_PARTIAL_DATE).toBe(PARTIAL_DATE);
        expect(SYNC_LOGS_PARTIAL_DATE).toBe(PARTIAL_DATE);
    });
});

describe('attendance page', () => {
    it('renders the header, columns, rows, pills and one scroll region named by the heading', () => {
        const w = mountPage();
        expect(w.get('h1').text()).toBe('Attendance');
        expect(w.get('.sub').text()).toBe('4 records');
        expect(w.findAll('thead th').map((t) => t.text())).toEqual(['Employee', 'Date and time', 'Type', 'Verified by', 'Device']);
        expect(w.findAll('thead th').every((t) => t.attributes('scope') === 'col')).toBe(true);
        const rows = w.findAll('tbody tr');
        expect(rows).toHaveLength(4);
        expect(rows[0].text()).toContain('Jane Cruz');
        expect(rows[0].text()).toContain('#7');
        expect(rows[0].get('time').attributes('datetime')).toBe('2026-12-05T14:03:09+08:00');
        expect(rows[0].get('time').text()).toBe('5 Dec 2026 14:03:09');
        expect(rows[1].text()).toContain('李小龍');
        expect(rows[2].text()).toContain('Unknown');
        expect(rows[3].text()).toContain('=HYPERLINK("http://x","y")'); // plain text, never evaluated
        expect(rows[0].get('.pill').classes()).toContain('good');
        expect(rows[0].get('.pill').text()).toBe('Check in');
        expect(rows[1].get('.pill').classes()).not.toContain('good');
        expect(rows[1].get('.pill svg').exists()).toBe(true);
        expect(rows[2].get('.pill').text()).toBe('Mode 7');
        const region = w.get('[role=region]');
        expect(region.attributes('tabindex')).toBe('0');
        expect(region.attributes('aria-labelledby')).toBe(w.get('h2[tabindex="-1"]').attributes('id'));
        expect(w.findAll('[role=region]')).toHaveLength(1);
        expect(w.find('section').exists()).toBe(false); // no extra landmarks (axe landmark-unique)
        w.unmount();
    });

    it('filter fields: labels, exact-match hint linked, no maxlength on enroll, All devices first', () => {
        const w = mountPage();
        const enroll = w.get('input[name=enroll]');
        expect(enroll.attributes('maxlength')).toBeUndefined();
        expect(enroll.attributes('placeholder')).toBe('e.g. 1001');
        expect(enroll.attributes('autocomplete')).toBe('off');
        const hint = w.get(`#${enroll.attributes('aria-describedby').split(' ').pop()}`);
        expect(hint.text()).toBe('Exact match');
        expect(w.findAll('label').map((l) => l.text())).toEqual(['Device', 'Enroll no.', 'From', 'To']);
        expect(w.get('select[name=device_id] option').text()).toBe('All devices');
        expect(w.get('input[name=from]').attributes('type')).toBe('date');
        w.unmount();
    });

    it('Export CSV is a plain download link with the applied filters and a linked hint', () => {
        const w = mountPage(base({ exportUrl: '/attendance/export?enroll=7', filters: { device_id: null, enroll: '7', from: null, to: null } }));
        const a = w.get('[data-testid=export]');
        expect(a.element.tagName).toBe('A');
        expect(a.attributes('href')).toBe('/attendance/export?enroll=7');
        expect(a.attributes('download')).toBeDefined();
        expect(a.attributes('target')).toBeUndefined();
        expect(a.text()).toBe('Export CSV');
        expect(w.get(`#${a.attributes('aria-describedby')}`).text()).toBe('Exports the applied filters');
        w.unmount();
        const plain = mountPage();
        expect(plain.get('.export .hint').text()).toBe('Exports every record');
        plain.unmount();
    });

    it('typing changes nothing until Filter; submit sends only the cleaned filters, never page', async () => {
        inertia.get.mockClear();
        const w = mountPage();
        await w.get('input[name=enroll]').setValue('  0 ');
        await w.get('input[name=from]').setValue('2026-12-01');
        expect(inertia.get).not.toHaveBeenCalled();
        await w.get('form').trigger('submit');
        expect(inertia.get).toHaveBeenCalledTimes(1);
        const [url, data, options] = inertia.get.mock.calls[0];
        expect(url).toBe('/attendance');
        expect(data).toEqual({ enroll: '0', from: '2026-12-01' });
        expect(options).toMatchObject({ preserveState: true, replace: true, preserveScroll: true });
        w.unmount();
    });

    it('a half-typed date blocks the visit and shows the shared message under the field', async () => {
        inertia.get.mockClear();
        const w = mountPage();
        const from = w.get('input[name=from]');
        Object.defineProperty(from.element, 'validity', { value: { badInput: true }, configurable: true });
        await w.get('form').trigger('submit');
        await flushPromises();
        expect(inertia.get).not.toHaveBeenCalled();
        expect(from.attributes('aria-invalid')).toBe('true');
        expect(w.get('.err').text()).toBe('Enter a complete date.');
        expect(document.activeElement).toBe(from.element);
        w.unmount();
    });

    it('server errors sit under the right field with aria-invalid and the first invalid field gets focus; From stays valid on a reversed range', async () => {
        const w = mountPage(base({
            filters: { device_id: null, enroll: null, from: '2026-12-05', to: null },
            errors: { filters: { to: "The end date can't be before the start date." } },
        }));
        await flushPromises();
        const to = w.get('input[name=to]');
        expect(to.attributes('aria-invalid')).toBe('true');
        expect(to.attributes('aria-describedby')).toContain(w.get('.err').attributes('id'));
        expect(w.get('.err').text()).toBe("The end date can't be before the start date.");
        expect(w.get('input[name=from]').attributes('aria-invalid')).toBeUndefined();
        expect(w.get('input[name=from]').element.value).toBe('2026-12-05');
        expect(document.activeElement).toBe(to.element);
        w.unmount();
    });

    it('Reset only shows while a filter is applied and clears the form with an unfiltered visit', async () => {
        inertia.get.mockClear();
        const none = mountPage();
        expect(none.findAll('button').map((b) => b.text())).not.toContain('Reset');
        none.unmount();
        const w = mountPage(base({ filters: { device_id: null, enroll: '7', from: null, to: null } }));
        expect(w.get('input[name=enroll]').element.value).toBe('7');
        await w.findAll('button').find((b) => b.text() === 'Reset').trigger('click');
        expect(inertia.get).toHaveBeenCalledWith('/attendance', {}, expect.objectContaining({ replace: true }));
        expect(w.get('input[name=enroll]').element.value).toBe('');
        w.unmount();
    });

    it('empty states follow the priority: no devices, then no match, then no records', () => {
        const noDevices = mountPage(base({ logs: logs([]), options: { devices: [] } }));
        expect(noDevices.get('.empty h3').text()).toBe('No devices yet');
        expect(noDevices.get('.empty a').attributes('href')).toBe('/devices');
        expect(noDevices.get('.sub').text()).toBe('0 records');
        noDevices.unmount();
        const noMatch = mountPage(base({ logs: logs([]), filters: { device_id: null, enroll: 'zz', from: null, to: null } }));
        expect(noMatch.get('.empty h3').text()).toBe('No records match these filters');
        expect(noMatch.get('.empty').text()).toContain('Reset');
        noMatch.unmount();
        const none = mountPage(base({ logs: logs([]) }));
        expect(none.get('.empty h3').text()).toBe('No records yet');
        expect(none.get('.empty').text()).toContain('Use Pull logs on the Devices page.');
        expect(none.get('.empty a').text()).toContain('Open Devices');
        none.unmount();
    });

    it('pager uses Newer / Older, the named nav and the page label; singular sub line', () => {
        const w = mountPage(base({ logs: logs([row()], { current_page: 2, last_page: 3, total: 137, prev_url: '/attendance', next_url: '/attendance?page=3' }) }));
        const nav = w.get('nav.pager');
        expect(nav.attributes('aria-label')).toBe('Attendance pages');
        expect(nav.get('.pg').text()).toBe('Page 2 of 3');
        expect(nav.findAll('a').map((a) => a.text())).toEqual(['Newer', 'Older']);
        w.unmount();
        const one = mountPage(base({ logs: logs([row()]) }));
        expect(one.get('.sub').text()).toBe('1 record');
        expect(one.find('nav.pager').exists()).toBe(false);
        one.unmount();
    });
});
