import { effectScope } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_POLL_FAILURES, POLL_MS, activePolls, useDeviceAction } from '../../resources/js/Composables/useDeviceAction';

let scope;
function setup(overrides = {}) {
    const request = vi.fn();
    const onFinished = vi.fn();
    const onSessionExpired = vi.fn();
    const reload = vi.fn(() => Promise.resolve());
    scope = effectScope();
    const api = scope.run(() => useDeviceAction({ deviceId: () => 7, request, onFinished, onSessionExpired, reload, ...overrides }));
    return { api, request, onFinished, onSessionExpired, reload };
}
const res = (status, data) => ({ status, ok: status >= 200 && status < 300, data });
const tick = async (ms = POLL_MS) => { await vi.advanceTimersByTimeAsync(ms); };

beforeEach(() => vi.useFakeTimers());
afterEach(() => { scope?.stop(); expect(activePolls.value).toBe(0); });

describe('useDeviceAction', () => {
    it('starts an action, polls and reports the final status once', async () => {
        const { api, request, onFinished } = setup();
        request.mockResolvedValueOnce(res(202, { id: 'u1' }))
            .mockResolvedValueOnce(res(200, { status: 'running' }))
            .mockResolvedValueOnce(res(200, { status: 'ok', message: 'Pulled 4 record(s).' }));
        await api.start('sync-logs');
        expect(api.busy.value).toEqual({ action: 'sync-logs', id: 'u1', message: null });
        expect(request).toHaveBeenCalledWith('/devices/7/actions', { method: 'POST', body: { action: 'sync-logs' } });
        await tick();
        expect(api.busy.value).not.toBeNull();
        await tick();
        expect(api.busy.value).toBeNull();
        expect(api.result.value).toEqual({ status: 'ok', message: 'Pulled 4 record(s).', action: 'sync-logs' });
        expect(onFinished).toHaveBeenCalledTimes(1);
    });

    it('ignores a second start while busy', async () => {
        const { api, request } = setup();
        request.mockResolvedValueOnce(res(202, { id: 'u1' }));
        await api.start('test');
        await api.start('sync-users');
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('resumes a running_action from the page props and does not restart a finished one', async () => {
        const { api, request, onFinished } = setup();
        request.mockResolvedValue(res(200, { status: 'error', message: 'Device refused.' }));
        api.syncRunning({ id: 'r1', action: 'sync-users' });
        expect(api.busy.value).toEqual({ action: 'sync-users', id: 'r1', message: null });
        await tick();
        expect(api.result.value).toEqual({ status: 'error', message: 'Device refused.', action: 'sync-users' });
        expect(onFinished).toHaveBeenCalledTimes(1);
        api.syncRunning({ id: 'r1', action: 'sync-users' }); // stale prop after the finish
        expect(api.busy.value).toBeNull();
    });

    it('resumes a 409 that carries the running action id and shows the server message', async () => {
        const { api, request } = setup();
        request.mockResolvedValueOnce(res(409, { message: 'Another action is running.', id: 'x9' }))
            .mockResolvedValueOnce(res(200, { status: 'ok', message: 'Done.' }));
        await api.start('test');
        expect(api.busy.value).toEqual({ action: null, id: 'x9', message: 'Another action is running.' });
        await tick();
        expect(api.result.value.status).toBe('ok');
    });

    it('a 409 with an id polls that id and learns the action from the reload (R-003)', async () => {
        let api;
        const reload = vi.fn(async () => api.syncRunning({ id: 'x9', action: 'auto-sync' }));
        const ctx = setup({ reload });
        api = ctx.api;
        ctx.request.mockResolvedValueOnce(res(409, { message: 'Busy.', id: 'x9' }))
            .mockResolvedValueOnce(res(200, { status: 'running' }))
            .mockResolvedValueOnce(res(200, { status: 'ok', message: 'Done.' }));
        await api.start('test');
        expect(reload).toHaveBeenCalledTimes(1);
        expect(api.busy.value).toEqual({ action: 'auto-sync', id: 'x9', message: 'Busy.' });
        expect(api.result.value).toBeNull();
        await tick();
        expect(ctx.request).toHaveBeenLastCalledWith('/devices/7/actions/x9');
        expect(api.busy.value).not.toBeNull();
        await tick();
        expect(api.result.value).toEqual({ status: 'ok', message: 'Done.', action: 'auto-sync' });
    });

    it('409 without an id refreshes props and ends with an error line when nothing is running', async () => {
        const { api, request, reload } = setup();
        request.mockResolvedValueOnce(res(409, { message: 'Device is locked.', id: null }));
        await api.start('sync-time');
        expect(reload).toHaveBeenCalledTimes(1);
        expect(api.busy.value).toBeNull();
        expect(api.result.value).toEqual({ status: 'error', message: 'Device is locked.', action: 'sync-time' });
    });

    it('409 without an id picks up the running_action that the reload delivers', async () => {
        let api;
        const reload = vi.fn(async () => api.syncRunning({ id: 'z1', action: 'auto-sync' }));
        const ctx = setup({ reload });
        api = ctx.api;
        ctx.request.mockResolvedValueOnce(res(409, { message: 'Busy.', id: null }));
        ctx.request.mockResolvedValue(res(200, { status: 'running' }));
        await api.start('test');
        expect(api.busy.value).toEqual({ action: 'auto-sync', id: 'z1', message: null });
    });

    it('stops polling with a clear error after repeated poll failures', async () => {
        const { api, request } = setup();
        request.mockResolvedValueOnce(res(202, { id: 'u2' })).mockRejectedValue(new TypeError('network'));
        await api.start('sync-logs');
        for (let i = 0; i < MAX_POLL_FAILURES; i++) await tick();
        expect(api.busy.value).toBeNull();
        expect(api.result.value.message).toMatch(/Lost contact/);
    });

    it('treats a 404 poll as a vanished result', async () => {
        const { api, request } = setup();
        request.mockResolvedValueOnce(res(202, { id: 'u3' })).mockResolvedValueOnce(res(404, { message: 'x' }));
        await api.start('sync-logs');
        await tick();
        expect(api.result.value.message).toMatch(/no longer available/);
    });

    it('419 on start calls onSessionExpired and leaves the buttons usable', async () => {
        const { api, request, onSessionExpired } = setup();
        request.mockResolvedValueOnce(res(419, { message: 'CSRF token mismatch.' }));
        await api.start('test');
        expect(onSessionExpired).toHaveBeenCalledTimes(1);
        expect(api.busy.value).toBeNull();
        expect(api.result.value).toBeNull();
    });

    it('419 while polling ends the poll and asks to retry', async () => {
        const { api, request, onSessionExpired } = setup();
        request.mockResolvedValueOnce(res(202, { id: 'u4' })).mockResolvedValueOnce(res(419, {}));
        await api.start('test');
        await tick();
        expect(onSessionExpired).toHaveBeenCalledTimes(1);
        expect(api.busy.value).toBeNull();
    });

    it('500 on start becomes an error result with the server message', async () => {
        const { api, request, onFinished } = setup();
        request.mockResolvedValueOnce(res(500, { message: 'Server error.' }));
        await api.start('test');
        expect(api.result.value).toEqual({ status: 'error', message: 'Server error.', action: 'test' });
        expect(onFinished).toHaveBeenCalledWith({ action: 'test', status: 'error', message: 'Server error.' });
    });

    it('a network failure on start gives a friendly error and unblocks', async () => {
        const { api, request } = setup();
        request.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        await api.start('test');
        expect(api.busy.value).toBeNull();
        expect(api.result.value.message).toMatch(/Could not reach the app/);
    });

    it('a 422 refusal (for example set-time) surfaces as an error result', async () => {
        const { api, request } = setup();
        request.mockResolvedValueOnce(res(422, { message: 'The device refused to set the time.' }));
        await api.start('sync-time');
        expect(api.result.value.status).toBe('error');
        expect(api.result.value.message).toBe('The device refused to set the time.');
    });
});
