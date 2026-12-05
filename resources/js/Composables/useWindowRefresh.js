import { onBeforeUnmount, onMounted } from 'vue';
import { router } from '@inertiajs/vue3';
import { activePolls } from './useDeviceAction';

export const REFRESH_THROTTLE_MS = 10000;

/**
 * Refresh device data (partial reload of `devices` and `stats`) when the window regains focus or becomes
 * visible again. At most once per 10 s, skipped while an action poll is active. No timers.
 */
export function useWindowRefresh({ reload = () => router.reload({ only: ['devices', 'stats'] }), throttle = REFRESH_THROTTLE_MS, now = () => Date.now() } = {}) {
    let last = now();

    function refresh() {
        if (document.visibilityState === 'hidden') return;
        if (activePolls.value > 0) return;
        const t = now();
        if (t - last < throttle) return;
        last = t;
        reload();
    }

    onMounted(() => {
        window.addEventListener('focus', refresh);
        document.addEventListener('visibilitychange', refresh);
    });
    onBeforeUnmount(() => {
        window.removeEventListener('focus', refresh);
        document.removeEventListener('visibilitychange', refresh);
    });
    return { refresh };
}
