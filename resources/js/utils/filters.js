// Generic helpers shared by the filter pages (Sync logs, Users). Pure functions: no Vue, no DOM.

/** Shown under a date field the browser reports as half typed (badInput). Shared by every page with date filters. */
export const PARTIAL_DATE = 'Enter a complete date.';

const isSet = (v) => v !== null && v !== undefined && String(v).trim() !== '';

/** Only the known keys, trimmed, empty values dropped (keeps the URL clean and never sends `page`). */
export function cleanQueryFor(keys, data = {}) {
    const out = {};
    for (const k of keys) {
        if (isSet(data[k])) out[k] = String(data[k]).trim();
    }
    return out;
}

export const hasFiltersFor = (keys, filters) => Object.keys(cleanQueryFor(keys, filters ?? {})).length > 0;

/**
 * Field errors as { key: message }. The server nests them under the bag name (`errors.filters.from`); the Inertia
 * client flattens them only for a useForm visit that names the bag, so a flat key is read as a fallback.
 */
export function readErrorsFor(keys, errors, bag = 'filters') {
    const nested = errors && typeof errors[bag] === 'object' && errors[bag] !== null ? errors[bag] : {};
    const out = {};
    for (const k of keys) {
        const raw = nested[k] ?? errors?.[k];
        const msg = Array.isArray(raw) ? raw[0] : raw;
        if (typeof msg === 'string' && msg !== '') out[k] = msg;
    }
    return out;
}

export const firstInvalidKeyFor = (keys, errors) => keys.find((k) => errors?.[k]) ?? null;

export const pageLabel = (current, last) => `Page ${current} of ${last}`;

/** "1 user" / "2 users" with thousands separators. */
export const countLabel = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
