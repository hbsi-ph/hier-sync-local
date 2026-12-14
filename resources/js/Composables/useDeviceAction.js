import { onScopeDispose, ref } from 'vue';
import { apiFetch } from '../utils/api';

export const POLL_MS = 1500;
export const MAX_POLL_FAILURES = 3;

/** Number of action polls in flight on the page (used to skip window-focus refreshes). */
export const activePolls = ref(0);

export const ACTION_LABELS = {
    'sync-logs': { name: 'Pull logs', busy: 'Pulling logs…' },
    'sync-users': { name: 'Pull users', busy: 'Pulling users…' },
    test: { name: 'Test', busy: 'Testing…' },
    'sync-time': { name: 'Set device time', busy: 'Setting time…' },
    'auto-sync': { name: 'Auto sync', busy: 'Auto sync running…' },
};
export const busyLabel = (action) => ACTION_LABELS[action]?.busy ?? 'Working…';

/**
 * Background device action for ONE device: POST -> 202 {id}, poll GET until ok/error.
 *
 * state: busy = {action|null, id|null, message?} while running, result = {status, message, action} after.
 * The result stays until the next action starts (spec section 10, Q20). The first final status wins:
 * once an id has finished, resuming it (from a later `running_action` prop) is ignored.
 *
 * options: deviceId (getter), request (fetch seam), reload() (refresh page props),
 *   onFinished({action,status,message}), onSessionExpired() (419), pollMs.
 */
export function useDeviceAction({ deviceId, request = apiFetch, reload = () => {}, onFinished = () => {}, onSessionExpired = () => {}, pollMs = POLL_MS }) {
    const busy = ref(null);
    const result = ref(null);
    const finishedIds = new Set();
    let timer = 0;
    let token = 0; // invalidates an older poll loop
    let polling = false;

    function stopPolling() {
        clearTimeout(timer);
        token++;
        if (polling) { polling = false; activePolls.value--; }
    }

    function finish(action, status, message, id) {
        action = busy.value?.action ?? action;
        stopPolling();
        if (id) finishedIds.add(id);
        busy.value = null;
        result.value = { status, message, action };
        onFinished({ action, status, message });
    }

    function fail(action, message, id) { finish(action, 'error', message, id); }

    function poll(id, action) {
        stopPolling();
        const mine = ++token;
        polling = true;
        activePolls.value++;
        let failures = 0;
        const tick = async () => {
            if (mine !== token) return;
            let res;
            try {
                res = await request(`/devices/${deviceId()}/actions/${id}`);
            } catch {
                res = null;
            }
            if (mine !== token) return; // cancelled or finished while waiting
            if (res && res.status === 419) { stopPolling(); busy.value = null; onSessionExpired(); return; }
            if (res && res.status === 404) return fail(action, 'The result of this action is no longer available. Reload the page to check the device.', id);
            if (res && res.ok && res.data && res.data.status && res.data.status !== 'running') {
                return finish(action, res.data.status === 'ok' ? 'ok' : 'error', res.data.message ?? '', id);
            }
            if (!res || !res.ok) {
                if (++failures >= MAX_POLL_FAILURES) {
                    return fail(action, 'Lost contact with the background action. Reload to check the result.', id);
                }
            } else {
                failures = 0;
            }
            timer = setTimeout(tick, pollMs);
        };
        timer = setTimeout(tick, pollMs);
    }

    /** Continue an action that is already running (page load, 409 with an id, running_action prop). */
    function resume(running, message) {
        if (!running || finishedIds.has(running.id)) return;
        if (polling && busy.value?.id === running.id) return;
        result.value = null;
        busy.value = { action: running.action ?? null, id: running.id, message: message ?? null };
        poll(running.id, running.action ?? null);
    }

    async function start(action) {
        if (busy.value) return; // already running (UI blocks this too)
        result.value = null;
        busy.value = { action, id: null, message: null };
        let res;
        try {
            res = await request(`/devices/${deviceId()}/actions`, { method: 'POST', body: { action } });
        } catch {
            busy.value = null;
            result.value = { status: 'error', message: 'Could not reach the app. Check that it is still running and try again.', action };
            return;
        }
        const message = res.data?.message;
        if (res.status === 202 && res.data?.id) {
            busy.value = { action, id: res.data.id, message: null };
            poll(res.data.id, action);
        } else if (res.status === 409) {
            if (res.data?.id) {
                resume({ id: res.data.id, action: null }, message);
                // Learn which action holds the device (running_action arrives with the devices prop) so the label is right.
                await reload();
            } else {
                // Locked but no action entry yet (short gap or a delete in progress): show busy and refresh props.
                busy.value = { action: null, id: null, message: message ?? null };
                await reload();
                if (busy.value && !busy.value.id) {
                    busy.value = null;
                    result.value = { status: 'error', message: message ?? 'This device is busy.', action };
                }
            }
        } else if (res.status === 419) {
            busy.value = null;
            onSessionExpired();
        } else {
            busy.value = null;
            result.value = { status: 'error', message: message ?? `The action could not be started (HTTP ${res.status}).`, action };
            onFinished({ action, status: 'error', message: result.value.message });
        }
    }

    /** Sync with the server-provided `running_action` prop (resume after reload, learn the action of a 409). */
    function syncRunning(running) {
        if (!running) {
            // A pending 409-without-id wait is resolved in start(); a polled id is resolved by its own poll.
            return;
        }
        if (busy.value?.id === running.id) {
            if (!busy.value.action && running.action) busy.value = { ...busy.value, action: running.action };
            return;
        }
        resume(running);
    }

    onScopeDispose(stopPolling);

    return { busy, result, start, resume, syncRunning, stop: stopPolling };
}
