import { defineComponent, effectScope, h } from 'vue';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useConnectionProbe } from '../../resources/js/Composables/useConnectionProbe';
import { REFRESH_THROTTLE_MS, useWindowRefresh } from '../../resources/js/Composables/useWindowRefresh';
import { activePolls } from '../../resources/js/Composables/useDeviceAction';

describe('useConnectionProbe', () => {
    it('probes one device at a time, in order', async () => {
        let inFlight = 0;
        let maxInFlight = 0;
        const request = vi.fn(async (url) => {
            inFlight++;
            maxInFlight = Math.max(maxInFlight, inFlight);
            await new Promise((r) => setTimeout(r, 5));
            inFlight--;
            return { ok: true, data: { connected: url.includes('/1/') } };
        });
        const p = useConnectionProbe({ request, nameOf: (id) => `Dev ${id}` });
        p.probeAll([1, 2, 3]);
        expect(p.status).toMatchObject({ 1: 'checking', 2: 'checking', 3: 'checking' });
        await vi.waitFor(() => expect(p.status[3]).toBe('unreachable'));
        expect(maxInFlight).toBe(1);
        expect(p.status[1]).toBe('connected');
        expect(p.status[2]).toBe('unreachable');
    });

    it('turns a network failure into Unreachable, never stuck on Checking', async () => {
        const p = useConnectionProbe({ request: vi.fn().mockRejectedValue(new TypeError('offline')) });
        p.probe(4);
        await vi.waitFor(() => expect(p.status[4]).toBe('unreachable'));
    });

    it('announces the device name with the result, and never "Checking"', async () => {
        const p = useConnectionProbe({ request: vi.fn().mockResolvedValue({ ok: true, data: { connected: true } }), nameOf: () => 'Main entrance' });
        p.probe(1);
        await vi.waitFor(() => expect(p.announcements.value).toHaveLength(1));
        expect(p.announcements.value[0].text).toBe('Main entrance: Device link connected');
    });

    it('Recheck goes back to Checking first', async () => {
        const request = vi.fn().mockResolvedValue({ ok: true, data: { connected: true } });
        const p = useConnectionProbe({ request });
        p.probe(1);
        await vi.waitFor(() => expect(p.status[1]).toBe('connected'));
        p.probe(1);
        expect(p.status[1]).toBe('checking');
        await vi.waitFor(() => expect(p.status[1]).toBe('connected'));
    });
});

describe('useWindowRefresh', () => {
    it('reloads the given `only` props by default (Payroll Sync) and devices/stats when none are given', async () => {
        const { router } = await import('@inertiajs/vue3');
        const spy = vi.spyOn(router, 'reload').mockImplementation(() => {});
        let t = 0;
        const run = (opts) => {
            const sc = effectScope();
            const api = sc.run(() => useWindowRefresh({ ...opts, now: () => t }));
            t += REFRESH_THROTTLE_MS;
            api.refresh();
            sc.stop();
        };
        run({ only: ['last', 'unsent'] });
        expect(spy).toHaveBeenLastCalledWith({ only: ['last', 'unsent'] });
        run({});
        expect(spy).toHaveBeenLastCalledWith({ only: ['devices', 'stats'] });
    });

    let scope;
    let clock;
    beforeEach(() => { clock = 100000; });
    afterEach(() => scope?.stop());

    function setup() {
        const reload = vi.fn();
        scope = effectScope();
        const api = scope.run(() => useWindowRefresh({ reload, now: () => clock }));
        return { api, reload };
    }

    it('refreshes at most once per 10 s', () => {
        const { api, reload } = setup();
        clock += REFRESH_THROTTLE_MS - 1;
        api.refresh();
        expect(reload).not.toHaveBeenCalled();
        clock += 1;
        api.refresh();
        expect(reload).toHaveBeenCalledTimes(1);
        clock += 3000;
        api.refresh();
        expect(reload).toHaveBeenCalledTimes(1);
        clock += REFRESH_THROTTLE_MS;
        api.refresh();
        expect(reload).toHaveBeenCalledTimes(2);
    });

    it('is skipped while an action poll is active', () => {
        const { api, reload } = setup();
        clock += REFRESH_THROTTLE_MS * 2;
        activePolls.value = 1;
        api.refresh();
        expect(reload).not.toHaveBeenCalled();
        activePolls.value = 0;
        api.refresh();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('is skipped while the page says so (skip predicate), and the skipped call does not use up the throttle', () => {
        let skipping = true;
        const reload = vi.fn();
        scope = effectScope();
        const api = scope.run(() => useWindowRefresh({ reload, skip: () => skipping, now: () => clock }));
        clock += REFRESH_THROTTLE_MS * 2;
        api.refresh();
        expect(reload).not.toHaveBeenCalled();
        skipping = false;
        api.refresh();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('listens to window focus while mounted, ignores a hidden page, and detaches on unmount', async () => {
        const reload = vi.fn();
        const wrapper = mount(defineComponent({
            setup() { useWindowRefresh({ reload, now: () => clock }); return () => h('div'); },
        }));
        clock += REFRESH_THROTTLE_MS;
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        window.dispatchEvent(new Event('focus'));
        expect(reload).not.toHaveBeenCalled();
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
        window.dispatchEvent(new Event('focus'));
        expect(reload).toHaveBeenCalledTimes(1);
        wrapper.unmount();
        clock += REFRESH_THROTTLE_MS;
        window.dispatchEvent(new Event('focus'));
        expect(reload).toHaveBeenCalledTimes(1);
    });
});
