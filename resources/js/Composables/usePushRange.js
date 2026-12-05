import { onScopeDispose, ref } from 'vue';
import { checkRange, classifyResult, GENERIC_FAILURE } from '../utils/pushRange';
import { useToasts } from './useToasts';

/**
 * Payroll Sync range push. One push at a time (a second call while busy does nothing), client checks stay inline
 * (no toast), the bridge result becomes a toast, and the page data is refreshed afterwards unless the page was left
 * while the push ran. `bridge` is `window.hierSync` or null; the bridge's own errors never reach the user.
 */
export function usePushRange({ bridge, reload, toasts = useToasts() }) {
    const pushing = ref(false);
    const error = ref(null); // { message, invalid, focus } | null
    let alive = true;
    onScopeDispose(() => { alive = false; });

    const clearError = () => { error.value = null; };

    /** @returns {Promise<'busy'|'invalid'|'done'|'no-bridge'>} */
    async function submit({ from = '', to = '', badFrom = false, badTo = false } = {}) {
        if (pushing.value) return 'busy';
        if (!bridge) return 'no-bridge';
        error.value = null;
        const problem = checkRange({ from, to, badFrom, badTo });
        if (problem) {
            error.value = problem;
            return 'invalid';
        }
        pushing.value = true;
        try {
            const { kind, message } = classifyResult(await bridge.pushRange(from, to));
            toasts[kind](message);
        } catch {
            toasts.error(GENERIC_FAILURE);
        } finally {
            pushing.value = false;
        }
        if (alive) reload();
        return 'done';
    }

    return { pushing, error, submit, clearError };
}
