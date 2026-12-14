// Pure rules for the Payroll Sync "Push by date range" form and for what a bridge answer means to the user.

export const TURNED_OFF = 'Push to Hier Payroll is turned off.';
export const RANGE_MESSAGES = {
    none: 'Pick a start or end date.',
    order: 'The start date is after the end date.',
    partial: 'Enter a complete date.',
};
export const GENERIC_FAILURE = 'The push could not be started. Try again.';

/**
 * Validate the range. `badFrom` / `badTo` come from `validity.badInput` (a half-typed date has an empty value, which
 * would otherwise read as "no limit" and push everything).
 * Returns null when valid, else { message, invalid: ['from'|'to'...], focus: 'from'|'to' }.
 */
export function checkRange({ from = '', to = '', badFrom = false, badTo = false } = {}) {
    if (badFrom || badTo) {
        const invalid = [badFrom ? 'from' : null, badTo ? 'to' : null].filter(Boolean);
        return { message: RANGE_MESSAGES.partial, invalid, focus: invalid[0] };
    }
    if (!from && !to) return { message: RANGE_MESSAGES.none, invalid: ['from', 'to'], focus: 'from' };
    if (from && to && from > to) return { message: RANGE_MESSAGES.order, invalid: ['from', 'to'], focus: 'to' };
    return null;
}

/** Bridge answer -> toast kind and text (spec 11 Q4). */
export function classifyResult(result) {
    const message = typeof result?.message === 'string' ? result.message.trim() : '';
    if (result?.ok === true) return { kind: 'success', message: message || 'Push finished.' };
    if (message === TURNED_OFF) return { kind: 'info', message };
    return { kind: 'error', message: message || 'The push failed.' };
}
