import { cleanQueryFor, firstInvalidKeyFor, hasFiltersFor, pageLabel as pageLabelFor, readErrorsFor } from './filters';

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

export const cleanQuery = (data = {}) => cleanQueryFor(FILTER_KEYS, data);

export const hasFilters = (filters) => hasFiltersFor(FILTER_KEYS, filters);

/** The Export CSV link: built from the APPLIED, server-validated filters only, never `page`. */
export function exportHref(filters) {
    const q = new URLSearchParams(cleanQuery(filters ?? {})).toString();
    return q ? `${EXPORT_URL}?${q}` : EXPORT_URL;
}

/** Field errors as { key: message } from the nested `filters` bag (flat keys as a fallback). */
export const readErrors = (errors) => readErrorsFor(FILTER_KEYS, errors);

export const firstInvalidKey = (errors) => firstInvalidKeyFor(FILTER_KEYS, errors);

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

export const pageLabel = pageLabelFor;
