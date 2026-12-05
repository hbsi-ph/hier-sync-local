import { ref, shallowRef } from 'vue';

/** Max toasts shown at once. Errors are never dropped unread: the surplus collapses into "N more errors". */
export const TOAST_LIMIT = 3;
export const SUCCESS_MS = 5000;

const toasts = ref([]);
/** Errors pushed out of the visible stack (oldest first). Shown as one "N more errors" row with Show and Dismiss all. */
const collapsed = ref([]);
/** Element that hosts the toast region: <body> normally, the open modal <dialog> while one is open. */
const host = shallowRef(null);
let seq = 0;

const withoutKey = (list, key) => list.filter((t) => t.key !== key);

/**
 * Rules (approved at the preview gate):
 *  - at most 3 toasts are visible;
 *  - an error that repeats (same title and message) replaces the older one, visible or collapsed;
 *  - a new toast pushes out the oldest success or info toast; when all visible toasts are errors the oldest error
 *    collapses into the "N more errors" row. An error is never evicted by a success.
 */
function push(kind, message, title = null) {
    const key = kind === 'error' ? `${title ?? ''}|${message}` : null;
    if (key) {
        toasts.value = withoutKey(toasts.value, key);
        collapsed.value = withoutKey(collapsed.value, key);
    }
    while (toasts.value.length >= TOAST_LIMIT) {
        const i = toasts.value.findIndex((t) => t.kind !== 'error');
        if (i !== -1) {
            toasts.value.splice(i, 1);
        } else {
            collapsed.value.push(toasts.value.shift());
        }
    }
    const toast = { id: ++seq, kind, message, title, key };
    toasts.value.push(toast);
    return toast.id;
}

function dismiss(id) {
    const i = toasts.value.findIndex((t) => t.id === id);
    if (i !== -1) toasts.value.splice(i, 1);
}

export function useToasts() {
    return {
        toasts,
        collapsed,
        host,
        success: (m, title) => push('ok', m, title),
        error: (m, title) => push('error', m, title),
        info: (m, title) => push('info', m, title),
        dismiss,
        dismissCollapsed: (id) => { collapsed.value = collapsed.value.filter((t) => t.id !== id); },
        clearCollapsed: () => { collapsed.value = []; },
        clear: () => { toasts.value = []; collapsed.value = []; },
        setHost: (el) => { host.value = el; },
    };
}
