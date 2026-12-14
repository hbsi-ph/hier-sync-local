import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Tooltip from '../../resources/js/Components/Tooltip.vue';
import { tip } from '../../resources/js/Composables/useTooltip';

let w;
let trigger;
let other;

beforeEach(() => {
    vi.useFakeTimers();
    trigger = document.createElement('time');
    trigger.tabIndex = 0;
    trigger.dataset.tip = '5 Dec 2026, 09:15 (Asia/Manila)';
    trigger.dataset.tipDescribe = '';
    trigger.textContent = '5 min ago';
    other = document.createElement('button');
    other.textContent = 'Other';
    document.body.append(trigger, other);
    w = mount(Tooltip, { attachTo: document.body });
});
afterEach(() => { w.unmount(); vi.useRealTimers(); });

const hover = (el) => el.dispatchEvent(new Event('pointerover', { bubbles: true }));
const key = (k) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

describe('Tooltip', () => {
    it('opens on keyboard focus, links the trigger with aria-describedby and has role=tooltip', async () => {
        trigger.focus();
        await nextTick();
        expect(tip.value.visible).toBe(true);
        expect(w.find('#tip').attributes('role')).toBe('tooltip');
        expect(w.text()).toBe('5 Dec 2026, 09:15 (Asia/Manila)');
        expect(trigger.getAttribute('aria-describedby')).toBe('tip');
    });

    it('opens on hover and closes shortly after the pointer leaves', async () => {
        hover(trigger);
        expect(tip.value.visible).toBe(true);
        hover(other);
        vi.advanceTimersByTime(200);
        expect(tip.value.visible).toBe(false);
        expect(trigger.hasAttribute('aria-describedby')).toBe(false);
    });

    it('stays open while the pointer is over the tooltip itself (hoverable)', () => {
        hover(trigger);
        hover(other);
        hover(w.find('#tip').element);
        vi.advanceTimersByTime(500);
        expect(tip.value.visible).toBe(true);
    });

    it('Esc dismisses it without moving focus', () => {
        trigger.focus();
        key('Escape');
        expect(tip.value.visible).toBe(false);
        expect(document.activeElement).toBe(trigger);
    });

    it('a keyboard-opened tooltip stays open while focus stays on the trigger (R2-10)', () => {
        trigger.focus();
        hover(trigger);
        hover(other); // pointer passes over and leaves
        vi.advanceTimersByTime(1000);
        expect(tip.value.visible).toBe(true);
        expect(document.activeElement).toBe(trigger);
    });

    it('closes when focus leaves the trigger', () => {
        trigger.focus();
        other.focus();
        expect(tip.value.visible).toBe(false);
    });
});
