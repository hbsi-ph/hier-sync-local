import { onBeforeUnmount } from 'vue';
import { router } from '@inertiajs/vue3';
import { useToasts } from './useToasts';

export const SESSION_MESSAGE = 'Session refreshed, please retry.';

/** 419 (expired session): reload to get a fresh token, then tell the user to retry. */
export function handleSessionExpired(toasts = useToasts()) {
    router.reload({
        onFinish: () => toasts.info(SESSION_MESSAGE),
    });
}

/**
 * App-wide feedback for Inertia requests:
 *  - flash.ok / flash.error from each successful visit become a toast, exactly once
 *    (visits only, so back/forward navigation never replays an old flash);
 *  - 419 reloads the page and asks to retry; any other HTTP error or a network failure shows an in-app
 *    error toast instead of Inertia's raw HTML modal.
 */
export function useInertiaFeedback(initialFlash) {
    const toasts = useToasts();
    const off = [];

    const showFlash = (flash) => {
        if (flash?.ok) toasts.success(flash.ok);
        if (flash?.error) toasts.error(flash.error);
    };
    showFlash(initialFlash);

    off.push(router.on('success', (e) => showFlash(e.detail.page.props.flash)));
    off.push(router.on('httpException', (e) => {
        e.preventDefault();
        const status = e.detail.response?.status;
        if (status === 419) return handleSessionExpired(toasts);
        toasts.error(status >= 500
            ? 'The app hit an unexpected error. Your input was kept; try again.'
            : `The request was refused (HTTP ${status}). Reload the page and try again.`);
    }));
    off.push(router.on('networkError', (e) => {
        e.preventDefault();
        toasts.error('Could not reach the app. Check that it is still running and try again.');
    }));

    onBeforeUnmount(() => off.forEach((fn) => fn && fn()));
}
