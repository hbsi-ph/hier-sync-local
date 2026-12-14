/** Value of the XSRF-TOKEN cookie (URL-decoded), sent as X-XSRF-TOKEN like Inertia does. */
export function xsrfToken() {
    const m = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]*)/);
    return m ? decodeURIComponent(m[1]) : '';
}

/**
 * Small JSON fetch used for the device action/status endpoints (not Inertia pages).
 * Resolves {status, ok, data} for any HTTP status; rejects (TypeError) on network errors.
 */
export async function apiFetch(url, { method = 'GET', body } = {}) {
    const res = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
            ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* empty or HTML body */ }
    return { status: res.status, ok: res.ok, data };
}
