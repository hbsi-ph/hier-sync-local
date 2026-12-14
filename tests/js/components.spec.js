import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AutoSyncSummary from '../../resources/js/Components/AutoSyncSummary.vue';
import Button from '../../resources/js/Components/Button.vue';
import FormField from '../../resources/js/Components/FormField.vue';
import IconButton from '../../resources/js/Components/IconButton.vue';
import RelativeTime from '../../resources/js/Components/RelativeTime.vue';
import StatCard from '../../resources/js/Components/StatCard.vue';
import StatusPill from '../../resources/js/Components/StatusPill.vue';
import Switch from '../../resources/js/Components/Switch.vue';
import Toast from '../../resources/js/Components/Toast.vue';
import ToastRegion from '../../resources/js/Components/ToastRegion.vue';
import { TOAST_LIMIT, useToasts } from '../../resources/js/Composables/useToasts';

describe('Button and IconButton', () => {
    it('emits click when idle', async () => {
        const w = mount(Button, { slots: { default: 'Pull logs' } });
        await w.trigger('click');
        expect(w.emitted('click')).toHaveLength(1);
        expect(w.attributes('aria-disabled')).toBeUndefined();
    });
    it('blocked and busy use aria-disabled (still focusable) and swallow the click', async () => {
        for (const props of [{ blocked: true }, { busy: true }]) {
            const w = mount(Button, { props, slots: { default: 'Pull logs' } });
            await w.trigger('click');
            expect(w.emitted('click')).toBeUndefined();
            expect(w.attributes('aria-disabled')).toBe('true');
            expect(w.attributes('disabled')).toBeUndefined();
        }
        expect(mount(Button, { props: { busy: true } }).attributes('aria-busy')).toBe('true');
    });
    it('IconButton is named by its label and blocks activation when blocked', async () => {
        const w = mount(IconButton, { props: { label: 'More actions, Gate', icon: 'more', blocked: true } });
        expect(w.attributes('aria-label')).toBe('More actions, Gate');
        await w.trigger('click');
        expect(w.emitted('click')).toBeUndefined();
        expect(w.attributes('aria-disabled')).toBe('true');
    });
});

describe('StatusPill', () => {
    it('carries its meaning in text, with the variant class', () => {
        const w = mount(StatusPill, { props: { variant: 'bad', icon: 'alert' }, slots: { default: 'Sync failed' } });
        expect(w.text()).toBe('Sync failed');
        expect(w.classes()).toContain('bad');
        expect(w.find('svg').exists()).toBe(true);
    });
    it('shows a spinner while checking', () => {
        expect(mount(StatusPill, { props: { spinner: true }, slots: { default: 'Checking…' } }).find('.spin').exists()).toBe(true);
    });
});

describe('Switch', () => {
    it('is a labelled role=switch and emits the new state', async () => {
        const w = mount(Switch, { props: { label: 'Auto sync, Gate', modelValue: false } });
        const input = w.find('input');
        expect(input.attributes('role')).toBe('switch');
        expect(w.text()).toContain('Auto sync, Gate');
        await input.setValue(true);
        expect(w.emitted('update:modelValue')[0]).toEqual([true]);
    });
    it('does nothing while busy or blocked and exposes aria-disabled', async () => {
        const w = mount(Switch, { props: { label: 'Auto sync', modelValue: false, busy: true } });
        const input = w.find('input');
        expect(input.attributes('aria-disabled')).toBe('true');
        expect(input.attributes('aria-busy')).toBe('true');
        await input.trigger('change');
        expect(w.emitted('update:modelValue')).toBeUndefined();
    });
    it('links a paused switch to the reason', () => {
        const w = mount(Switch, { props: { label: 'Auto sync', modelValue: true, blocked: true, describedby: 'busy-1' } });
        expect(w.find('input').attributes('aria-describedby')).toBe('busy-1');
    });
});

describe('FormField', () => {
    it('labels the input, reads the error before the hint, and flags invalid', () => {
        const w = mount(FormField, { props: { label: 'Device name', hint: 'Shown on the card.', error: 'Enter a device name.', modelValue: '', required: true } });
        const input = w.find('input');
        expect(w.find('label').text()).toBe('Device name');
        expect(w.find('label').attributes('for')).toBe(input.attributes('id'));
        expect(input.attributes('aria-invalid')).toBe('true');
        expect(input.attributes('aria-required')).toBe('true');
        const ids = input.attributes('aria-describedby').split(' ');
        expect(ids).toHaveLength(2);
        expect(w.find('.err').attributes('id')).toBe(ids[0]);
        expect(w.find('.hint').attributes('id')).toBe(ids[1]);
    });
    it('has no aria-invalid or description without error and hint, and v-models its value', async () => {
        const w = mount(FormField, { props: { label: 'Port', modelValue: '4370', 'onUpdate:modelValue': (v) => w.setProps({ modelValue: v }) } });
        const input = w.find('input');
        expect(input.attributes('aria-invalid')).toBeUndefined();
        expect(input.attributes('aria-describedby')).toBeUndefined();
        await input.setValue('4371');
        expect(w.props('modelValue')).toBe('4371');
    });
});

describe('Toast and ToastRegion', () => {
    beforeEach(() => { vi.useFakeTimers(); useToasts().clear(); });
    afterEach(() => useToasts().clear());

    it('success closes after 5 s, an error never does', async () => {
        const ok = mount(Toast, { props: { kind: 'ok', message: 'Saved.' } });
        const bad = mount(Toast, { props: { kind: 'error', message: 'Failed.' } });
        vi.advanceTimersByTime(5100);
        expect(ok.emitted('dismiss')).toHaveLength(1);
        vi.advanceTimersByTime(60000);
        expect(bad.emitted('dismiss')).toBeUndefined();
    });
    it('every toast has a named close button', async () => {
        const w = mount(Toast, { props: { kind: 'error', message: 'Failed.' } });
        expect(w.find('button').attributes('aria-label')).toBe('Dismiss notification');
        await w.find('button').trigger('click');
        expect(w.emitted('dismiss')).toHaveLength(1);
    });
    it('pauses the timer while focus is inside', async () => {
        const w = mount(Toast, { props: { kind: 'ok', message: 'Saved.' }, attachTo: document.body });
        await w.find('button').trigger('focusin');
        vi.advanceTimersByTime(20000);
        expect(w.emitted('dismiss')).toBeUndefined();
    });
    it('resumes the timer once focus has left (R-001: no TypeError, the toast still closes)', async () => {
        const w = mount(Toast, { props: { kind: 'ok', message: 'Saved.' }, attachTo: document.body });
        await w.find('button').trigger('focusin');
        vi.advanceTimersByTime(20000);
        expect(w.emitted('dismiss')).toBeUndefined();
        await w.find('button').trigger('focusout');
        vi.advanceTimersByTime(0);
        vi.advanceTimersByTime(5100);
        expect(w.emitted('dismiss')).toHaveLength(1);
        w.unmount();
    });
    it(`keeps at most ${TOAST_LIMIT} visible and a success never evicts an error`, () => {
        const t = useToasts();
        t.error('E1');
        t.success('S1'); t.success('S2'); t.success('S3');
        expect(t.toasts.value.map((x) => x.message)).toContain('E1');
        expect(t.toasts.value).toHaveLength(TOAST_LIMIT);
        expect(t.collapsed.value).toHaveLength(0);
    });
    it('five different errors show 3 and collapse 2 into "2 more errors"', async () => {
        const t = useToasts();
        ['E1', 'E2', 'E3', 'E4', 'E5'].forEach((m) => t.error(m));
        expect(t.toasts.value.map((x) => x.message)).toEqual(['E3', 'E4', 'E5']);
        expect(t.collapsed.value.map((x) => x.message)).toEqual(['E1', 'E2']);
        const w = mount(ToastRegion, { attachTo: document.body });
        await nextTick();
        const row = document.querySelector('[data-testid="more-errors"]');
        expect(row.textContent).toContain('2 more errors');
        expect(row.closest('[role="alert"], [role="status"]')).toBeNull();
        expect(document.querySelectorAll('.toast')).toHaveLength(3);
        document.querySelector('[data-more="show"]').click();
        await nextTick();
        expect(document.querySelector('[data-more="show"]').getAttribute('aria-expanded')).toBe('true');
        expect(document.querySelectorAll('.toast')).toHaveLength(5);
        document.querySelector('[data-more="dismiss"]').click();
        await nextTick();
        expect(document.querySelector('[data-testid="more-errors"]')).toBeNull();
        expect(document.querySelectorAll('.toast')).toHaveLength(3);
        w.unmount();
    });
    it('the same error four times is one toast; a repeat of a collapsed error moves it back', () => {
        const t = useToasts();
        for (let i = 0; i < 4; i++) t.error('Device is offline.', 'Gate');
        expect(t.toasts.value).toHaveLength(1);
        ['A', 'B', 'C'].forEach((m) => t.error(m));
        expect(t.collapsed.value.map((x) => x.message)).toEqual(['Device is offline.']);
        t.error('Device is offline.', 'Gate');
        expect(t.collapsed.value.map((x) => x.message)).not.toContain('Device is offline.');
        expect(t.toasts.value.filter((x) => x.message === 'Device is offline.')).toHaveLength(1);
    });
    it('a different title makes the same message a different error', () => {
        const t = useToasts();
        t.error('Failed.', 'Gate'); t.error('Failed.', 'Lobby');
        expect(t.toasts.value).toHaveLength(2);
    });
    it('the region renders the queue and removes a dismissed toast', async () => {
        const t = useToasts();
        t.error('Disk is full.', 'Gate');
        const w = mount(ToastRegion, { attachTo: document.body });
        await nextTick();
        expect(document.body.textContent).toContain('Disk is full.');
        document.querySelector('.toast button').click();
        await nextTick();
        expect(document.body.textContent).not.toContain('Disk is full.');
        w.unmount();
    });
});

describe('RelativeTime (R2-11, R2-12)', () => {
    afterEach(() => vi.useRealTimers());

    it('has a hidden context prefix, a datetime and the Manila time as tooltip', () => {
        const w = mount(RelativeTime, { props: { iso: '2026-12-05T09:15:00+08:00', context: 'Last sync' } });
        const t = w.find('time');
        expect(t.attributes('datetime')).toBe('2026-12-05T09:15:00+08:00');
        expect(t.attributes('tabindex')).toBe('0');
        expect(t.attributes('data-tip')).toBe('5 Dec 2026, 09:15 (Asia/Manila)');
        expect(t.find('.sr-only').text()).toBe('Last sync,');
    });
    it('shows Never without a focus stop when there is no date', () => {
        const w = mount(RelativeTime, { props: { iso: null } });
        expect(w.text()).toBe('Never');
        expect(w.find('time').exists()).toBe(false);
    });
    it('updates its text in place: the same element stays, so focus is not lost', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-05T09:20:00+08:00'));
        const w = mount(RelativeTime, { props: { iso: '2026-12-05T09:15:00+08:00', context: 'Last sync' }, attachTo: document.body });
        const el = w.find('time').element;
        el.focus();
        expect(el.textContent).toContain('5 min ago');
        vi.setSystemTime(new Date('2026-12-05T09:24:00+08:00'));
        vi.advanceTimersByTime(60000);
        await nextTick();
        expect(w.find('time').element).toBe(el);
        expect(document.activeElement).toBe(el);
        expect(el.textContent).toContain('10 min ago');
        w.unmount();
    });
});

describe('StatCard and AutoSyncSummary', () => {
    it('reads value then label', () => {
        expect(mount(StatCard, { props: { label: 'Devices', value: 1234 } }).text()).toBe('1,234Devices');
    });
    it('summarises the global setting read-only with a plain link to Settings', () => {
        const on = mount(AutoSyncSummary, { props: { autoSync: { enabled: true, minutes: 90 } } });
        expect(on.text()).toContain('Auto sync: every 1 h 30 min');
        expect(on.find('a').attributes('href')).toBe('/settings');
        expect(on.find('input, button').exists()).toBe(false);
        expect(mount(AutoSyncSummary, { props: { autoSync: { enabled: true, minutes: 1440 } } }).text()).toContain('every 24 h');
        expect(mount(AutoSyncSummary, { props: { autoSync: { enabled: true, minutes: 5 } } }).text()).toContain('every 5 min');
        expect(mount(AutoSyncSummary, { props: { autoSync: { enabled: false, minutes: 30 } } }).text()).toContain('Auto sync is off');
    });
});
