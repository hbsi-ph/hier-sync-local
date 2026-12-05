import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import MessageArea from '../../resources/js/Components/MessageArea.vue';
import PayrollPushNote from '../../resources/js/Components/PayrollPushNote.vue';
import DeviceMenu from '../../resources/js/Components/DeviceMenu.vue';
import {
    DETAILS_CHAR_THRESHOLD, buildProblems, exceedsThreshold, payrollLink, summaryHeading, withStop,
} from '../../resources/js/utils/problems';

const dev = (o = {}) => ({ serial_number: 'S1', auto_sync: true, sync_failures: 0, last_sync_attempt_at: null, last_sync_ok: null, last_sync_message: null, last_push: null, ...o });
const ctx = { payroll: { enabled: true, configured: true }, autoSync: { enabled: true, minutes: 30 } };

describe('payrollLink mapping order (push off, not configured, then last_push.status)', () => {
    const push = (status, o = {}) => ({ status, ok: status === 'sent', records: 5, message: '', at: '2026-12-05T09:00:00+08:00', ...o });
    it('push off beats not configured and any history', () => {
        expect(payrollLink({ enabled: false, configured: false }, push('failed')).text).toBe('Push off');
        expect(payrollLink({ enabled: false, configured: true }, push('sent')).text).toBe('Push off');
    });
    it('not configured beats the history', () => {
        expect(payrollLink({ enabled: true, configured: false }, push('sent')).text).toBe('Not configured');
    });
    it('maps every status, and null to no push yet', () => {
        const p = { enabled: true, configured: true };
        expect(payrollLink(p, null).text).toBe('No push yet');
        expect(payrollLink(p, push('sent')).text).toBe('Sent 5 records');
        expect(payrollLink(p, push('sent', { records: 1 })).text).toBe('Sent 1 record');
        expect(payrollLink(p, push('failed')).text).toBe('Failed');
        expect(payrollLink(p, push('not_registered'))).toMatchObject({ text: 'Not registered in Hier Payroll', variant: 'bad' });
    });
});

describe('buildProblems', () => {
    it('is empty for a healthy device', () => expect(buildProblems(dev(), ctx)).toEqual([]));
    it('includes a failed sync even with an empty message (R3-05)', () => {
        const [p] = buildProblems(dev({ last_sync_attempt_at: 'x', last_sync_ok: false, last_sync_message: '' }), ctx);
        expect(p.text).toBe('No details were recorded. See Sync logs.');
    });
    it('hides the sync text when the result box already shows it', () => {
        expect(buildProblems(dev({ last_sync_attempt_at: 'x', last_sync_ok: false, last_sync_message: 'm' }), { ...ctx, hideSyncText: true })).toEqual([]);
    });
    it('adds full stops and appends the server text to the not-registered guidance', () => {
        expect(withStop('Cannot reach')).toBe('Cannot reach.');
        expect(withStop('Done.')).toBe('Done.');
        const [p] = buildProblems(dev({ last_push: { status: 'not_registered', message: 'Unknown device.' } }), ctx);
        expect(p.text).toMatch(/Register serial S1 in Hier Payroll; the next push then goes through\. Hier Payroll answered: Unknown device\.$/);
    });
    it('drops push problems while push is off or not configured', () => {
        const d = dev({ last_push: { status: 'failed', message: 'x' } });
        expect(buildProblems(d, { ...ctx, payroll: { enabled: false, configured: true } })).toEqual([]);
        expect(buildProblems(d, { ...ctx, payroll: { enabled: true, configured: false } })).toEqual([]);
    });
    it('summary heading names one problem or counts several', () => {
        const one = buildProblems(dev({ sync_failures: 2 }), ctx);
        expect(summaryHeading(one)).toBe('Repeated failures');
        const many = buildProblems(dev({ sync_failures: 2, last_sync_attempt_at: 'x', last_sync_ok: false, last_sync_message: 'a' }), ctx);
        expect(summaryHeading(many)).toBe('2 problems: last sync failed, repeated auto sync failures');
    });
});

describe('details button rule (section 19)', () => {
    it('the fallback threshold fits two lines at the 380 px card width', () => {
        // 380 px card -> 340 px inner, minus box padding, icon and gap = about 270 px; 13 px Montserrat is about 7 px per
        // character, so a line holds about 38 characters and two lines hold about 76. The threshold must stay below that.
        expect(DETAILS_CHAR_THRESHOLD).toBeLessThanOrEqual(76);
    });
    it('flags one long problem and not a short one', () => {
        const short = [{ heading: 'Last sync failed', text: 'Cannot reach the device.' }];
        const long = [{ heading: 'Last sync failed', text: 'x'.repeat(DETAILS_CHAR_THRESHOLD) }];
        expect(exceedsThreshold(short)).toBe(false);
        expect(exceedsThreshold(long)).toBe(true);
    });
    const mountArea = (problems) => mount(MessageArea, { props: { problems, deviceName: 'Gate' }, attachTo: document.body });
    const one = (text) => [{ key: 'sync', name: 'last sync failed', heading: 'Last sync failed', text }];

    it('no button for one short problem', async () => {
        const w = mountArea(one('Cannot reach the device.'));
        await nextTick();
        expect(w.find('button').exists()).toBe(false);
    });
    it('button for one long problem, never cut text without it', async () => {
        const w = mountArea(one('x'.repeat(240)));
        await nextTick();
        expect(w.find('button').exists()).toBe(true);
    });
    it('button for several problems; it is a disclosure with aria-expanded, aria-controls and a device name', async () => {
        const w = mountArea([...one('a'), { key: 'backoff', name: 'repeated auto sync failures', heading: 'Repeated failures', text: 'Auto sync failed 3 times in a row.' }]);
        const btn = w.find('button');
        expect(btn.attributes('aria-expanded')).toBe('false');
        expect(btn.attributes('aria-label')).toBe('Show details, Gate');
        const target = btn.attributes('aria-controls');
        expect(w.find(`#${target}`).exists()).toBe(true);
        expect(w.find(`#${target}`).attributes('hidden')).toBeDefined();
        btn.element.focus();
        await btn.trigger('click');
        expect(w.find('button').element).toBe(btn.element);
        expect(document.activeElement).toBe(btn.element);
        expect(btn.attributes('aria-expanded')).toBe('true');
        expect(btn.attributes('aria-label')).toBe('Hide details, Gate');
        expect(w.find(`#${target}`).attributes('hidden')).toBeUndefined();
        expect(w.find(`#${target}`).text()).toContain('Repeated failures: Auto sync failed 3 times in a row.');
    });
    it('measures a clamped summary when layout is available', async () => {
        const w = mountArea(one('short'));
        const sum = w.find('.sum').element;
        Object.defineProperty(sum, 'clientHeight', { configurable: true, value: 40 });
        Object.defineProperty(sum, 'scrollHeight', { configurable: true, value: 60 });
        w.vm.$.exposed; // keep the wrapper alive
        await w.setProps({ problems: one('short text that is now measured as cut off') });
        await nextTick(); await nextTick();
        expect(w.find('button').exists()).toBe(true);
    });
});

describe('PayrollPushNote (R3-06)', () => {
    it('is one plain link to Settings when push is off or not set up, and absent otherwise', () => {
        const off = mount(PayrollPushNote, { props: { payroll: { enabled: false, configured: true } } });
        expect(off.text()).toContain('Payroll push is off');
        expect(off.find('a').attributes('href')).toBe('/settings');
        const unset = mount(PayrollPushNote, { props: { payroll: { enabled: true, configured: false } } });
        expect(unset.text()).toContain('Payroll push is not set up');
        expect(unset.find('a').text()).toBe('Set up in Settings');
        expect(mount(PayrollPushNote, { props: { payroll: { enabled: true, configured: true } } }).find('p').exists()).toBe(false);
    });
});

describe('DeviceMenu (Q-07, Q-08, R3-07)', () => {
    const mountMenu = (props = {}) => mount(DeviceMenu, { props: { deviceName: 'Gate', describedby: 'busy-1', ...props }, attachTo: document.body });
    const items = (w) => w.findAll('[role="menuitem"]');

    it('lists the items in order with a separator, named by their visible text', () => {
        const w = mountMenu();
        expect(items(w).map((i) => i.text())).toEqual(['Pull users', 'Test', 'Set device time', 'Edit device', 'Remove device']);
        expect(w.find('[role="separator"]').exists()).toBe(true);
        expect(items(w).every((i) => i.attributes('aria-label') === undefined)).toBe(true);
    });
    it('opens with ArrowDown on the first item, ArrowUp on the last, Home/End move and Esc returns focus to More', async () => {
        const w = mountMenu();
        const more = w.find('.iconbtn');
        more.element.focus();
        await more.trigger('keydown', { key: 'ArrowDown' });
        await nextTick();
        expect(document.activeElement.textContent).toContain('Pull users');
        await w.find('[role="menu"]').trigger('keydown', { key: 'End' });
        expect(document.activeElement.textContent).toContain('Remove device');
        await w.find('[role="menu"]').trigger('keydown', { key: 'Escape' });
        await nextTick();
        expect(document.activeElement).toBe(more.element);
        await more.trigger('keydown', { key: 'ArrowUp' });
        await nextTick();
        expect(document.activeElement.textContent).toContain('Remove device');
    });
    it('a run item emits, closes the menu and returns focus to More', async () => {
        const w = mountMenu();
        await w.find('.iconbtn').trigger('click');
        await nextTick();
        await items(w)[2].trigger('click');
        await nextTick();
        expect(w.emitted('run')[0]).toEqual(['sync-time']);
        expect(document.activeElement).toBe(w.find('.iconbtn').element);
    });
    it('while busy: items are aria-disabled and described, the running item shows its busy label, Remove has its note, nothing is emitted', async () => {
        const w = mountMenu({ busyAction: 'sync-users' });
        expect(items(w).every((i) => i.attributes('aria-disabled') === 'true')).toBe(true);
        expect(items(w)[0].text()).toBe('Pulling users…');
        expect(items(w)[0].attributes('aria-busy')).toBe('true');
        expect(items(w)[1].attributes('aria-describedby')).toBe('busy-1');
        const rm = items(w)[4];
        expect(rm.attributes('aria-describedby')).toMatch(/^busy-1 note-/);
        expect(rm.text()).toContain('Available when the action finishes');
        await items(w)[1].trigger('click');
        await rm.trigger('click');
        expect(w.emitted('run')).toBeUndefined();
        expect(w.emitted('remove')).toBeUndefined();
        const more = w.find('.iconbtn');
        expect(more.attributes('aria-busy')).toBe('true');
        expect(more.attributes('aria-describedby')).toBe('busy-1');
        expect(more.attributes('aria-disabled')).toBeUndefined();
    });
    it('Pull logs or auto sync running pauses the items but does not make More busy', () => {
        const w = mountMenu({ busyAction: 'auto-sync' });
        expect(items(w).every((i) => i.attributes('aria-disabled') === 'true')).toBe(true);
        expect(w.find('.iconbtn').attributes('aria-busy')).toBeUndefined();
    });
    it('Edit and Remove emit with the More button for focus return', async () => {
        const w = mountMenu();
        await w.find('.iconbtn').trigger('click');
        await nextTick();
        await items(w)[3].trigger('click');
        expect(w.emitted('edit')[0][0]).toBe(w.find('.iconbtn').element);
        await w.find('.iconbtn').trigger('click');
        await nextTick();
        await items(w)[4].trigger('click');
        expect(w.emitted('remove')[0][0]).toBe(w.find('.iconbtn').element);
        vi.restoreAllMocks();
    });
});
