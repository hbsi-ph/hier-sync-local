import { effectScope } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePushRange } from '../../resources/js/Composables/usePushRange';
import { useToasts } from '../../resources/js/Composables/useToasts';
import { checkRange, classifyResult, GENERIC_FAILURE, RANGE_MESSAGES, TURNED_OFF } from '../../resources/js/utils/pushRange';

describe('checkRange', () => {
    it('accepts one date, both dates, and the same day twice', () => {
        expect(checkRange({ from: '2026-12-01' })).toBeNull();
        expect(checkRange({ to: '2026-12-01' })).toBeNull();
        expect(checkRange({ from: '2026-12-01', to: '2026-12-31' })).toBeNull();
        expect(checkRange({ from: '2026-12-05', to: '2026-12-05' })).toBeNull();
    });

    it('neither date: both fields invalid, focus From', () => {
        expect(checkRange({})).toEqual({ message: 'Pick a start or end date.', invalid: ['from', 'to'], focus: 'from' });
    });

    it('from after to: both fields invalid, focus To', () => {
        expect(checkRange({ from: '2026-12-05', to: '2026-11-20' })).toEqual({ message: 'The start date is after the end date.', invalid: ['from', 'to'], focus: 'to' });
    });

    it('a half-typed date (empty value, badInput) is its own error and wins over "pick a date"', () => {
        expect(checkRange({ from: '', to: '', badFrom: true })).toEqual({ message: RANGE_MESSAGES.partial, invalid: ['from'], focus: 'from' });
        expect(checkRange({ from: '2026-12-01', to: '', badTo: true })).toEqual({ message: RANGE_MESSAGES.partial, invalid: ['to'], focus: 'to' });
        expect(checkRange({ badFrom: true, badTo: true }).invalid).toEqual(['from', 'to']);
    });
});

describe('classifyResult (spec 11 Q4)', () => {
    it('success keeps the bridge message, with a fallback', () => {
        expect(classifyResult({ ok: true, message: 'Pushed 3 records.' })).toEqual({ kind: 'success', message: 'Pushed 3 records.' });
        expect(classifyResult({ ok: true })).toEqual({ kind: 'success', message: 'Push finished.' });
    });

    it('"turned off" is info; any other refusal, including "already running", is an error', () => {
        expect(classifyResult({ ok: false, message: TURNED_OFF })).toEqual({ kind: 'info', message: TURNED_OFF });
        expect(classifyResult({ ok: false, message: 'A push is already running. Try again in a moment.' }).kind).toBe('error');
        expect(classifyResult({ ok: false, message: 'Hier Payroll rejected the username or password (401).' }).kind).toBe('error');
        expect(classifyResult({ ok: false })).toEqual({ kind: 'error', message: 'The push failed.' });
        expect(classifyResult(undefined).kind).toBe('error');
    });
});

describe('usePushRange', () => {
    let scope;
    let toasts;
    beforeEach(() => {
        toasts = useToasts();
        toasts.clear();
        scope = null;
    });
    const make = (bridge, reload = vi.fn()) => {
        scope = effectScope();
        const api = scope.run(() => usePushRange({ bridge, reload, toasts }));
        return { api, reload };
    };
    const texts = () => toasts.toasts.value.map((t) => `${t.kind}:${t.message}`);

    it('an invalid range never reaches the bridge, shows no toast and does not reload', async () => {
        const bridge = { pushRange: vi.fn() };
        const { api, reload } = make(bridge);
        expect(await api.submit({})).toBe('invalid');
        expect(api.error.value.message).toBe('Pick a start or end date.');
        expect(bridge.pushRange).not.toHaveBeenCalled();
        expect(texts()).toEqual([]);
        expect(reload).not.toHaveBeenCalled();
        expect(api.pushing.value).toBe(false);
    });

    it('calls the bridge with the dates (an empty one as an empty string), toasts the result, then reloads', async () => {
        const bridge = { pushRange: vi.fn().mockResolvedValue({ ok: true, message: 'Pushed 38 records.' }) };
        const { api, reload } = make(bridge);
        expect(await api.submit({ from: '2026-12-01', to: '' })).toBe('done');
        expect(bridge.pushRange).toHaveBeenCalledWith('2026-12-01', '');
        expect(texts()).toEqual(['ok:Pushed 38 records.']);
        expect(reload).toHaveBeenCalledTimes(1);
        expect(api.pushing.value).toBe(false);
        expect(api.error.value).toBeNull();
    });

    it('is busy while the bridge works and a second submit does nothing (one call)', async () => {
        let finish;
        const bridge = { pushRange: vi.fn(() => new Promise((r) => { finish = r; })) };
        const { api } = make(bridge);
        const first = api.submit({ from: '2026-12-01' });
        expect(api.pushing.value).toBe(true);
        expect(await api.submit({ from: '2026-12-01' })).toBe('busy');
        expect(bridge.pushRange).toHaveBeenCalledTimes(1);
        finish({ ok: true, message: 'Done.' });
        await first;
        expect(api.pushing.value).toBe(false);
    });

    it('turned off is an info toast, a refusal an error toast, and both still reload', async () => {
        const bridge = { pushRange: vi.fn().mockResolvedValueOnce({ ok: false, message: TURNED_OFF }).mockResolvedValueOnce({ ok: false, message: 'A push is already running. Try again in a moment.' }) };
        const { api, reload } = make(bridge);
        await api.submit({ to: '2026-12-05' });
        await api.submit({ to: '2026-12-05' });
        expect(texts()).toEqual([`info:${TURNED_OFF}`, 'error:A push is already running. Try again in a moment.']);
        expect(reload).toHaveBeenCalledTimes(2);
    });

    it('a rejection becomes a generic error toast and never shows the internals', async () => {
        const bridge = { pushRange: vi.fn().mockRejectedValue(new Error('ipcMain handler failed at main.js:412')) };
        const { api, reload } = make(bridge);
        await api.submit({ to: '2026-12-05' });
        expect(texts()).toEqual([`error:${GENERIC_FAILURE}`]);
        expect(texts().join()).not.toContain('ipcMain');
        expect(api.pushing.value).toBe(false);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('when the page is left while the push runs, the toast still shows and the reload is skipped', async () => {
        let finish;
        const bridge = { pushRange: vi.fn(() => new Promise((r) => { finish = r; })) };
        const { api, reload } = make(bridge);
        const run = api.submit({ from: '2026-12-01' });
        scope.stop();
        finish({ ok: true, message: 'Done after leaving.' });
        await run;
        expect(texts()).toEqual(['ok:Done after leaving.']);
        expect(reload).not.toHaveBeenCalled();
    });

    it('without a bridge nothing happens', async () => {
        const { api, reload } = make(null);
        expect(await api.submit({ from: '2026-12-01' })).toBe('no-bridge');
        expect(reload).not.toHaveBeenCalled();
    });

    it('clearError removes the message; the next submit also clears it', async () => {
        const { api } = make({ pushRange: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }) });
        await api.submit({});
        expect(api.error.value).not.toBeNull();
        api.clearError();
        expect(api.error.value).toBeNull();
        await api.submit({});
        await api.submit({ from: '2026-12-01' });
        expect(api.error.value).toBeNull();
    });
});
