// Pure helpers for the Attendance page (filters, errors, names, type pills, status line). No Vue, no DOM.
import { cleanQueryFor, countLabel, firstInvalidKeyFor, hasFiltersFor, PARTIAL_DATE, readErrorsFor } from './filters';

export const FILTER_KEYS = ['device_id', 'enroll', 'from', 'to'];
export const INDEX_URL = '/attendance';
export { PARTIAL_DATE };

export const cleanQuery = (data = {}) => cleanQueryFor(FILTER_KEYS, data);
export const hasFilters = (filters) => hasFiltersFor(FILTER_KEYS, filters);
export const readErrors = (errors) => readErrorsFor(FILTER_KEYS, errors);
export const firstInvalidKey = (errors) => firstInvalidKeyFor(FILTER_KEYS, errors);

export const recordsLabel = (n) => countLabel(n, 'record', 'records');

/** Header sub line: the FILTERED total, nothing else. */
export const subLine = (total) => recordsLabel(total);

/** The name to show: the server's `name`, else "Unknown" (one rule for every row without a name). */
export const personName = (row) => (row.name && String(row.name).trim() !== '' ? row.name : 'Unknown');

/** First Unicode code point of the name (or of the enroll number), uppercased. Decorative only. */
export function avatarInitial(row) {
    const source = row.name && String(row.name).trim() !== '' ? String(row.name).trim() : String(row.enroll_number ?? '');
    return ([...source][0] ?? '').toUpperCase();
}

/**
 * Type pill: In = good + arrow-in, Out = neutral + arrow-out, anything else = neutral + info icon.
 * The text is always the server's label (for an unknown mode that is "Mode N"), so colour is never the only signal.
 */
export function typePill(kind) {
    if (kind === 'in') return { variant: 'good', icon: 'login' };
    if (kind === 'out') return { variant: 'neutral', icon: 'logout' };
    return { variant: 'neutral', icon: 'info' };
}

/** The Export CSV link: the server's `exportUrl` of the APPLIED filters; a safe default when the prop is missing. */
export const exportHref = (url) => (typeof url === 'string' && url.startsWith('/attendance/export') ? url : '/attendance/export');

export const exportHint = (applied) => (applied ? 'Exports the applied filters' : 'Exports every record');

/** The polite one-line announcement for a result set. Every visit has one. */
export function statusLine({ total, current, last, applied }) {
    if (total > 0) return `${recordsLabel(total)}, page ${current} of ${last}.`;
    return applied ? 'No records match these filters.' : 'No records yet.';
}

/** Screen-reader caption: order, the clock, the page and whether filters are applied. */
export function tableCaption({ total, current, last, applied }) {
    return `Attendance punches, newest first. Times are the terminal's clock (Manila time). Page ${current} of ${last}, ${recordsLabel(total)}${applied ? ', filters applied' : ''}.`;
}
