import { onBeforeUnmount, onMounted } from 'vue';
import { router } from '@inertiajs/vue3';
import { activePolls } from './useDeviceAction';

export const REFRESH_THROTTLE_MS = 10000;

/**
 * Refresh page data (partial reload of the `only` props, `devices` and `stats` by default) when the window regains
 * focus or becomes visible again. At most once per 10 s, skipped while an action poll is active or when the page's
 * own `skip()` says so (for example a push is running). No timers.
 */
export function useWindowRefresh({
    only = ['devices', 'stats'],
    reload = () => router.reload({ only }),
    skip = () => false,
    throttle = REFRESH_THROTTLE_MS,
    now = () => Date.now(),
} = {}) {
    let last = now();

    function refresh() {
        if (document.visibilityState === 'hidden') return;
        if (activePolls.value > 0) return;
        if (skip()) return;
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
