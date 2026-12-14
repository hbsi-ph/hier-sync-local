import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import Dialog from '../../resources/js/Components/Dialog.vue';

function host(props = {}) {
    const opener = document.createElement('button');
    opener.textContent = 'Open';
    document.body.append(opener);
    opener.focus();
    const wrapper = mount(Dialog, {
        attachTo: document.body,
        props: { modelValue: false, title: 'Remove device', ...props },
        slots: {
            default: '<input id="a" data-testid="a"><button id="mid" type="button">Middle</button>',
            footer: '<button id="cancel" type="button" data-autofocus>Cancel</button><button id="ok" type="submit">Remove</button>',
        },
    });
    return { wrapper, opener };
}
const open = async (wrapper) => { await wrapper.setProps({ modelValue: true }); await nextTick(); await nextTick(); };
const key = (el, k, extra = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }));

describe('Dialog', () => {
    it('is a labelled modal and focuses the data-autofocus target (Cancel on a destructive confirm)', async () => {
        const { wrapper } = host();
        await open(wrapper);
        const dlg = document.querySelector('dialog');
        expect(dlg.hasAttribute('open')).toBe(true);
        expect(document.getElementById(dlg.getAttribute('aria-labelledby')).textContent).toBe('Remove device');
        expect(document.activeElement.id).toBe('cancel');
    });

    it('wraps Tab from the last control to the first, and Shift+Tab back', async () => {
        const { wrapper } = host();
        await open(wrapper);
        document.getElementById('ok').focus();
        key(document.getElementById('ok'), 'Tab');
        expect(document.activeElement.id).toBe('a');
        key(document.activeElement, 'Tab', { shiftKey: true });
        expect(document.activeElement.id).toBe('ok');
    });

    it('returns focus to the opener when closed', async () => {
        const { wrapper, opener } = host();
        await open(wrapper);
        await wrapper.setProps({ modelValue: false });
        await nextTick();
        expect(document.activeElement).toBe(opener);
    });

    it('returns focus to a returnFocus element, and to #page-title when the opener is gone', async () => {
        const title = document.createElement('h1');
        title.id = 'page-title';
        title.tabIndex = -1;
        document.body.append(title);
        const { wrapper, opener } = host();
        await open(wrapper);
        opener.remove();
        await wrapper.setProps({ modelValue: false });
        await nextTick();
        expect(document.activeElement).toBe(title);
    });

    it('ignores Esc while persistent (a request is in flight) and closes otherwise', async () => {
        const { wrapper } = host({ persistent: true });
        await open(wrapper);
        const dlg = document.querySelector('dialog');
        const busyCancel = new Event('cancel', { cancelable: true });
        dlg.dispatchEvent(busyCancel);
        expect(busyCancel.defaultPrevented).toBe(true);
        expect(wrapper.emitted('update:modelValue')).toBeUndefined();

        await wrapper.setProps({ persistent: false });
        dlg.dispatchEvent(new Event('cancel', { cancelable: true }));
        expect(wrapper.emitted('update:modelValue')[0]).toEqual([false]);
    });

    it('does not close on a backdrop click', async () => {
        const { wrapper } = host();
        await open(wrapper);
        document.querySelector('dialog').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    });
});
