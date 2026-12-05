// Pure helpers for the Users page (filters, names, avatar, status line, card digits). No Vue, no DOM.
import { cleanQueryFor, countLabel, firstInvalidKeyFor, hasFiltersFor, readErrorsFor } from './filters';

export const FILTER_KEYS = ['device_id', 'q'];
export const INDEX_URL = '/users';
export const CARD_MAX = 10;
export const SLOW_AFTER_MS = 8000;

export const cleanQuery = (data = {}) => cleanQueryFor(FILTER_KEYS, data);
export const hasFilters = (filters) => hasFiltersFor(FILTER_KEYS, filters);
export const readErrors = (errors) => readErrorsFor(FILTER_KEYS, errors);
export const firstInvalidKey = (errors) => firstInvalidKeyFor(FILTER_KEYS, errors);

/** The name to show for a person: the server's `shown_name`, else "Unnamed". */
export const personName = (user) => (user.shown_name && String(user.shown_name).trim() !== '' ? user.shown_name : 'Unnamed');

/** First Unicode code point, uppercased; falls back to the first character of the enroll number. Decorative only. */
export function avatarInitial(user) {
    const source = user.shown_name && String(user.shown_name).trim() !== '' ? String(user.shown_name).trim() : String(user.enroll_number ?? '');
    const first = [...source][0] ?? '';
    return first.toUpperCase();
}

/** Accessible name of the Edit button: unique per person and device, contains the visible word "Edit". */
export const editLabel = (user) => `Edit ${personName(user)}, #${user.enroll_number}, on ${user.device_name ?? 'unknown device'}`;

/** The name the terminal itself stores, only when it differs from the full name kept in this app. */
export function deviceStoredName(user) {
    if (!user.display_name || user.display_name === user.name) return null;
    return user.name && String(user.name).trim() !== '' ? user.name : null;
}

/** A stored card, or null when empty (a card of only zeros means "none" on the terminal). */
export const cardText = (user) => (user.card_number && !/^0*$/.test(String(user.card_number)) ? String(user.card_number) : null);

/** Keep digits 0-9 only (non-Latin digits are dropped too) and at most 10 of them. */
export const digitsOnly = (value) => String(value ?? '').replace(/[^0-9]/g, '').slice(0, CARD_MAX);

export const usersLabel = (n) => countLabel(n, 'user', 'users');

/** Header sub line, using the FILTERED total (the same number as the status line and the table caption). */
export const subLine = (total) => (total === 0 ? '0 users.' : `${usersLabel(total)}. Edit a card number to write it to the device.`);

/** The polite one-line announcement for a result set. Every visit has one. */
export function statusLine({ total, current, last, applied }) {
    if (total > 0) return `${usersLabel(total)}, page ${current} of ${last}.`;
    return applied ? 'No users match these filters.' : 'No users yet.';
}

export function tableCaption({ total, current, last, applied }) {
    return `Users, ordered by device then enroll number. Page ${current} of ${last}, ${usersLabel(total)}${applied ? ', filters applied' : ''}.`;
}
