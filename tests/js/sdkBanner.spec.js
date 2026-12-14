import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn();
vi.mock('@inertiajs/vue3', () => ({ router: { post: (...a) => post(...a) } }));

import SdkBanner from '../../resources/js/Components/SdkBanner.vue';

describe('SdkBanner', () => {
    beforeEach(() => post.mockReset());

    it('states the problem and offers Register SDK when the SDK is not registered', () => {
        const w = mount(SdkBanner, { props: { problem: 'zkemkeeper.dll is not registered.', registered: false } });
        expect(w.text()).toContain('SDK not ready:');
        expect(w.text()).toContain('zkemkeeper.dll is not registered.');
        expect(w.find('button').text()).toBe('Register SDK');
    });

    it('hides the Register button when the SDK is already registered', () => {
        const w = mount(SdkBanner, { props: { problem: 'The bridge did not answer.', registered: true } });
        expect(w.text()).toContain('The bridge did not answer.');
        expect(w.find('button').exists()).toBe(false);
    });

    it('posts once, shows the waiting label while busy and recovers on finish', async () => {
        const w = mount(SdkBanner, { props: { problem: 'x', registered: false } });
        await w.find('button').trigger('click');
        await w.find('button').trigger('click');
        expect(post).toHaveBeenCalledTimes(1);
        expect(post.mock.calls[0][0]).toBe('/sdk/register');
        await nextTick();
        expect(w.find('button').text()).toBe('Waiting for permission…');
        expect(w.find('button').attributes('aria-busy')).toBe('true');
        post.mock.calls[0][2].onFinish();
        await nextTick();
        expect(w.find('button').text()).toBe('Register SDK');
    });
});
