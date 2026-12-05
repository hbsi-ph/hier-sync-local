// Pure helpers for the Sync logs page (filters, errors, level pills, status line). No Vue, no DOM.

export const FILTER_KEYS = ['device_id', 'type', 'level', 'from', 'to'];
export const EXPORT_URL = '/sync-logs/export';
export const INDEX_URL = '/sync-logs';
export const PARTIAL_DATE = 'Enter a complete date.';

/** Level -> StatusPill variant and icon. Colour is never the only signal: the pill always carries the word and an icon. */
const LEVEL_PILLS = {
    success: { variant: 'good', icon: 'check' },
    error: { variant: 'bad', icon: 'xc' },
    warning: { variant: 'warn', icon: 'alert' },
    info: { variant: 'info', icon: 'info' },
};
export const levelPill = (level) => LEVEL_PILLS[level] ?? { variant: 'neutral', icon: 'info' };

/** A readable label for a level: the server's option label, else the key with a capital. */
export function levelLabel(level, levels = []) {
    const hit = levels.find((l) => l.value === level);
    if (hit) return hit.label;
    return level ? `${level.charAt(0).toUpperCase()}${level.slice(1)}` : '';
}

const isSet = (v) => v !== null && v !== undefined && String(v).trim() !== '';

/** Only the five known keys, empty values dropped (keeps the URL clean and never sends `page`). */
export function cleanQuery(data = {}) {
    const out = {};
    for (const k of FILTER_KEYS) {
        if (isSet(data[k])) out[k] = String(data[k]).trim();
    }
    return out;
}

export const hasFilters = (filters) => Object.keys(cleanQuery(filters ?? {})).length > 0;

/** The Export CSV link: built from the APPLIED, server-validated filters only, never `page`. */
export function exportHref(filters) {
    const q = new URLSearchParams(cleanQuery(filters ?? {})).toString();
    return q ? `${EXPORT_URL}?${q}` : EXPORT_URL;
}

/**
 * Field errors as { key: message }. The server nests them under the bag name (`errors.filters.from`); the Inertia
 * client flattens them only for a useForm visit that names the bag, so a flat key is read as a fallback.
 */
export function readErrors(errors) {
    const nested = errors && typeof errors.filters === 'object' && errors.filters !== null ? errors.filters : {};
    const out = {};
    for (const k of FILTER_KEYS) {
        const raw = nested[k] ?? errors?.[k];
        const msg = Array.isArray(raw) ? raw[0] : raw;
        if (typeof msg === 'string' && msg !== '') out[k] = msg;
    }
    return out;
}

export const firstInvalidKey = (errors) => FILTER_KEYS.find((k) => errors?.[k]) ?? null;

/** The polite one-line announcement for a result set. */
export function statusLine({ total, current, last, applied }) {
    if (total > 0) return `${total.toLocaleString('en-US')} ${total === 1 ? 'entry' : 'entries'}, page ${current} of ${last}.`;
    return applied ? 'No entries match these filters.' : 'No entries yet.';
}

/** Caption for the table (read by screen readers): states the zone, the page and whether filters are applied. */
export function tableCaption({ total, current, last, applied }) {
    const n = `${total.toLocaleString('en-US')} ${total === 1 ? 'entry' : 'entries'}`;
    return `Sync log entries, newest first. Times are Asia/Manila. Page ${current} of ${last}, ${n}${applied ? ', filters applied' : ''}.`;
}

export const pageLabel = (current, last) => `Page ${current} of ${last}`;
