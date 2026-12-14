import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@inertiajs/vue3', () => ({
    router: { reload: vi.fn(), post: vi.fn(), on: vi.fn(() => () => {}) },
    Link: { template: '<a><slot /></a>' },
    Head: { template: '<span />' },
    usePage: () => ({ props: {}, url: '/devices' }),
}));

import DeviceCard from '../../resources/js/Components/DeviceCard.vue';

const sentPush = (o = {}) => ({ status: 'sent', ok: true, records: 37, message: '', at: '2026-12-05T09:00:00+08:00', ...o });
const base = () => ({
    id: 3, name: 'Main entrance', ip: '192.168.1.201', port: 4370, machine_number: 1, serial_number: 'CJDE204860123',
    users_count: 12, logs_count: 1234, last_synced_at: '2026-12-05T09:15:00+08:00', last_sync_attempt_at: '2026-12-05T09:15:00+08:00',
    last_sync_ok: true, last_sync_message: null, auto_sync: true, sync_failures: 0, last_push: null, running_action: null,
});
const mountCard = (device = {}, extra = {}) => mount(DeviceCard, {
    props: {
        device: { ...base(), ...device }, connection: 'connected',
        autoSync: { enabled: true, minutes: 30 }, payroll: { enabled: true, configured: true }, ...extra,
    },
    attachTo: document.body,
});
const rows = (w) => Object.fromEntries(w.findAll('.links > div').map((r) => [r.find('dt').text(), r.find('dd')]));

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-05T09:20:00+08:00')); });
afterEach(() => vi.useRealTimers());

describe('DeviceCard header and numbers (Q-01, Q-05)', () => {
    it('separates ip:port, machine number and serial as nowrap segments with no separators and has no sync pill', () => {
        const w = mountCard();
        expect(w.findAll('.addr .seg').map((s) => s.text())).toEqual(['192.168.1.201:4370', 'Machine 1', 'Serial CJDE204860123']);
        expect(w.find('.addr').text()).not.toContain('·');
        expect(w.text()).not.toMatch(/Synced|Not synced|Sync failed/);
    });
    it('omits the serial when there is none', () => {
        expect(mountCard({ serial_number: null }).findAll('.addr .seg')).toHaveLength(2);
    });
    it('shows real plurals and a visible-context Last sync time', () => {
        const w = mountCard({ users_count: 1, logs_count: 1234 });
        expect(w.find('.nums').text()).toContain('1 user');
        expect(w.find('.nums').text()).not.toContain('1 users');
        expect(w.find('.nums').text()).toContain('1,234 records');
        const t = w.find('.nums time');
        expect(t.text()).toBe('Last sync 5 min ago');
        expect(t.attributes('tabindex')).toBe('0');
    });
    it('says Never synced without a focus stop and never Invalid Date', () => {
        const w = mountCard({ last_synced_at: null, last_sync_attempt_at: null });
        expect(w.find('.nums').text()).toContain('Never synced');
        expect(w.find('.nums time').exists()).toBe(false);
        expect(w.text()).not.toMatch(/Invalid|NaN/);
    });
});

describe('DeviceCard Device link and Payroll link (Q-02, Q-03, Q-04)', () => {
    it('names Recheck with the device and blocks it while checking', async () => {
        const w = mountCard({}, { connection: 'checking' });
        const re = w.find('.links button');
        expect(re.attributes('aria-label')).toBe('Recheck device link, Main entrance');
        expect(re.attributes('aria-disabled')).toBe('true');
        await re.trigger('click');
        expect(w.emitted('recheck')).toBeUndefined();
        expect(rows(w)['Device link'].text()).toContain('Checking');
    });
    it('sent: pill with a real plural, and a context-named time', () => {
        const w = mountCard({ last_push: sentPush({ records: 1 }) });
        const dd = rows(w)['Payroll link'];
        expect(dd.find('.pill').text()).toBe('Sent 1 record');
        expect(dd.find('.pill').classes()).toContain('good');
        expect(dd.find('time .sr-only').text()).toBe('Last push,');
        expect(rows(mountCard({ last_push: sentPush({ records: 1500 }) }))['Payroll link'].find('.pill').text()).toBe('Sent 1,500 records');
    });
    it.each([
        ['failed', 'Failed', 'bad'],
        ['not_registered', 'Not registered in Hier Payroll', 'bad'],
    ])('%s shows text with the time and one severity colour (R3-09)', (status, text, cls) => {
        const w = mountCard({ last_push: sentPush({ status, ok: false, records: 0, message: 'Unknown device.' }) });
        const pill = rows(w)['Payroll link'].find('.pill');
        expect(pill.text()).toBe(text);
        expect(pill.classes()).toContain(cls);
        expect(rows(w)['Payroll link'].find('time').exists()).toBe(true);
        if (status === 'not_registered') expect(w.find('[data-testid="problems"]').classes()).toContain('bad');
    });
    it('no push yet when last_push is null, and never says Connected for payroll', () => {
        const dd = rows(mountCard())['Payroll link'];
        expect(dd.text()).toContain('No push yet');
        expect(dd.text()).not.toContain('Connected');
        expect(dd.find('time').exists()).toBe(false);
    });
    it('push off wins over everything, even a failed history (no push problem either)', () => {
        const w = mountCard({ last_push: sentPush({ status: 'failed', ok: false, message: 'HTTP 500' }) }, { payroll: { enabled: false, configured: false } });
        expect(rows(w)['Payroll link'].text()).toBe('Push off');
        expect(w.find('[data-testid="problems"]').exists()).toBe(false);
    });
    it('not configured when enabled without a configuration', () => {
        const w = mountCard({ last_push: sentPush() }, { payroll: { enabled: true, configured: false } });
        expect(rows(w)['Payroll link'].text()).toBe('Not configured');
    });
    it('updates times in place after the 60 s tick without re-creating the focused element (R2-11)', async () => {
        const w = mountCard({ last_push: sentPush({ at: '2026-12-05T09:15:00+08:00' }) });
        const push = w.find('.links time').element;
        const sync = w.find('.nums time').element;
        push.focus();
        vi.setSystemTime(new Date('2026-12-05T09:29:00+08:00'));
        vi.advanceTimersByTime(60000);
        await nextTick();
        expect(w.find('.links time').element).toBe(push);
        expect(w.find('.nums time').element).toBe(sync);
        expect(document.activeElement).toBe(push);
        expect(push.textContent).toContain('15 min ago');
        expect(sync.textContent).toContain('Last sync 15 min ago');
    });
});

describe('DeviceCard message area (Q-09)', () => {
    const failed = { last_sync_ok: false, last_sync_message: 'Device did not answer.' };
    it('is hidden on a healthy device', () => {
        expect(mountCard().find('[data-testid="problems"]').exists()).toBe(false);
    });
    it('shows a failed sync with its text, and with a fallback when the message is empty (R3-05)', () => {
        expect(mountCard(failed).find('.msgarea').text()).toContain('Last sync failed: Device did not answer.');
        const empty = mountCard({ last_sync_ok: false, last_sync_message: '' });
        expect(empty.find('.msgarea').text()).toContain('Last sync failed: No details were recorded. See Sync logs.');
    });
    it('merges sync failure, push failure and the back-off sentence into one area', () => {
        const w = mountCard({ ...failed, sync_failures: 3, last_push: sentPush({ status: 'failed', ok: false, message: 'HTTP 503' }) });
        expect(w.findAll('.msgarea')).toHaveLength(1);
        expect(w.find('.msgarea .sum').text()).toBe('3 problems: last sync failed, payroll push failed, repeated auto sync failures');
        const det = w.find('.msgarea .det').text();
        expect(det).toContain('Last sync failed: Device did not answer.');
        expect(det).toContain('Payroll push failed: HTTP 503.');
        expect(det).toContain('Repeated failures: Auto sync failed 3 times in a row.');
    });
    it('back-off needs failures, the device switch and the global switch', () => {
        expect(mountCard({ sync_failures: 1 }).find('.msgarea').text()).toContain('Auto sync failed 1 time in a row.');
        expect(mountCard({ sync_failures: 2, auto_sync: false }).find('.msgarea').exists()).toBe(false);
        expect(mountCard({ sync_failures: 2 }, { autoSync: { enabled: false, minutes: 30 } }).find('.msgarea').exists()).toBe(false);
    });
    it('not registered always tells the user what to do, with the serial (R3-01)', () => {
        const w = mountCard({ last_push: sentPush({ status: 'not_registered', ok: false, message: 'Unknown device.' }) });
        const t = w.find('.msgarea').text();
        expect(t).toContain('Register serial CJDE204860123 in Hier Payroll; the next push then goes through.');
        expect(t).toContain('Unknown device.');
        const noSerial = mountCard({ serial_number: null, last_push: sentPush({ status: 'not_registered', ok: false, message: 'Unknown device.' }) });
        expect(noSerial.find('.msgarea').text()).toContain('Run Test to read the serial');
    });
    it('a heading is separated from its text by a colon (R3-02)', () => {
        const t = mountCard(failed).find('.msgarea .sum').text();
        expect(t).toMatch(/Last sync failed: Device/);
    });
});

describe('DeviceCard busy and paused controls (Q-06, Q-08)', () => {
    it('has Pull logs as the only action button on the card, named with the device', () => {
        const w = mountCard();
        const btns = w.findAll('.actions button');
        expect(btns).toHaveLength(1);
        expect(btns[0].attributes('aria-label')).toBe('Pull logs, Main entrance');
        expect(btns[0].classes()).not.toContain('primary');
    });
    it('resumes a running_action from the menu: More is busy and described, Pull logs and the switch are paused', async () => {
        const w = mountCard({ running_action: { id: 'u1', action: 'sync-users' } });
        await nextTick();
        const more = w.find('.more .iconbtn');
        expect(more.attributes('aria-busy')).toBe('true');
        expect(more.attributes('aria-describedby')).toBe('busy-3');
        expect(more.attributes('aria-disabled')).toBeUndefined();
        const pull = w.find('.actions button');
        expect(pull.attributes('aria-disabled')).toBe('true');
        expect(pull.attributes('aria-describedby')).toBe('busy-3');
        expect(pull.attributes('aria-busy')).toBeUndefined();
        expect(w.find('#busy-3').text()).toContain('Pulling users');
        expect(w.find('input[role="switch"]').attributes('aria-disabled')).toBe('true');
    });
    it('Pull logs shows its own busy label and aria-busy', async () => {
        const w = mountCard({ running_action: { id: 'u1', action: 'sync-logs' } });
        await nextTick();
        const pull = w.find('.actions button');
        expect(pull.attributes('aria-busy')).toBe('true');
        expect(pull.attributes('aria-label')).toBe('Pulling logs, Main entrance');
        expect(pull.text()).toBe('Pulling logs…');
        expect(w.find('.more .iconbtn').attributes('aria-busy')).toBeUndefined();
    });
    it('a paused button does not start another action', async () => {
        const w = mountCard({ running_action: { id: 'u1', action: 'sync-users' } });
        await nextTick();
        await w.find('.actions button').trigger('click');
        expect(w.find('#busy-3').text()).toContain('Pulling users');
    });
});
