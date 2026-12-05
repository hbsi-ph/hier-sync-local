import { describe, expect, it } from 'vitest';
import {
    cleanQuery, exportHref, FILTER_KEYS, firstInvalidKey, hasFilters, levelLabel, levelPill, pageLabel, readErrors, statusLine, tableCaption,
} from '../../resources/js/utils/syncLogs';
import { logTime, retryText } from '../../resources/js/utils/time';

describe('level pill mapping', () => {
    it('maps the four levels to a variant and an icon, so colour is never the only signal', () => {
        expect(levelPill('success')).toEqual({ variant: 'good', icon: 'check' });
        expect(levelPill('error')).toEqual({ variant: 'bad', icon: 'xc' });
        expect(levelPill('warning')).toEqual({ variant: 'warn', icon: 'alert' });
        expect(levelPill('info')).toEqual({ variant: 'info', icon: 'info' });
        const icons = ['success', 'error', 'warning', 'info'].map((l) => levelPill(l).icon);
        expect(new Set(icons).size).toBe(4);
    });

    it('an unknown level is neutral with an icon, and its label is the key with a capital', () => {
        expect(levelPill('weird')).toEqual({ variant: 'neutral', icon: 'info' });
        expect(levelPill(null)).toEqual({ variant: 'neutral', icon: 'info' });
        expect(levelLabel('weird')).toBe('Weird');
        expect(levelLabel('error', [{ value: 'error', label: 'Failure' }])).toBe('Failure');
        expect(levelLabel(null)).toBe('');
    });
});

describe('filter query and export link', () => {
    it('keeps the five known keys, drops empty values, blanks and unknown keys (never `page`)', () => {
        expect(cleanQuery({ device_id: '', type: 'push', level: null, from: ' ', to: '2026-12-05', page: 3, foo: 'x' })).toEqual({ type: 'push', to: '2026-12-05' });
        expect(cleanQuery()).toEqual({});
        expect(FILTER_KEYS).toEqual(['device_id', 'type', 'level', 'from', 'to']);
    });

    it('builds the export href from the applied filters only, in a stable key order', () => {
        expect(exportHref({ device_id: null, type: null, level: null, from: null, to: null })).toBe('/sync-logs/export');
        expect(exportHref({ to: '2026-12-05', level: 'error', type: '', device_id: '7' })).toBe('/sync-logs/export?device_id=7&level=error&to=2026-12-05');
        expect(exportHref(undefined)).toBe('/sync-logs/export');
        expect(exportHref({ level: 'error', page: 2 })).toBe('/sync-logs/export?level=error');
    });

    it('hasFilters is true only when a real value is set', () => {
        expect(hasFilters({ level: null, from: '' })).toBe(false);
        expect(hasFilters({ level: 'error' })).toBe(true);
        expect(hasFilters(null)).toBe(false);
    });
});

describe('server error reading', () => {
    it('reads the nested shape (errors.filters.from), the real server shape', () => {
        expect(readErrors({ filters: { from: 'Enter a valid date, for example 2026-12-05.', level: 'Choose a level from the list.' } })).toEqual({
            from: 'Enter a valid date, for example 2026-12-05.', level: 'Choose a level from the list.',
        });
    });

    it('falls back to the flat shape (errors.from) and prefers nested when both exist', () => {
        expect(readErrors({ from: 'flat' })).toEqual({ from: 'flat' });
        expect(readErrors({ filters: { from: 'nested' }, from: 'flat', to: 'flat to' })).toEqual({ from: 'nested', to: 'flat to' });
    });

    it('takes the first message of an array, ignores unknown keys, blanks and a missing bag', () => {
        expect(readErrors({ filters: { to: ['first', 'second'], page: 'x', type: '' } })).toEqual({ to: 'first' });
        expect(readErrors(undefined)).toEqual({});
        expect(readErrors({ filters: null })).toEqual({});
        expect(readErrors({})).toEqual({});
    });

    it('the first invalid key follows the form order, not the order of the errors', () => {
        expect(firstInvalidKey({ to: 'x', level: 'y', from: 'z' })).toBe('level');
        expect(firstInvalidKey({ device_id: 'a', to: 'b' })).toBe('device_id');
        expect(firstInvalidKey({})).toBeNull();
    });
});

describe('status line, caption and pagination helpers', () => {
    it('announces entries and page, or the empty state', () => {
        expect(statusLine({ total: 120, current: 2, last: 3, applied: false })).toBe('120 entries, page 2 of 3.');
        expect(statusLine({ total: 1, current: 1, last: 1, applied: true })).toBe('1 entry, page 1 of 1.');
        expect(statusLine({ total: 1234, current: 1, last: 25, applied: false })).toBe('1,234 entries, page 1 of 25.');
        expect(statusLine({ total: 0, current: 1, last: 1, applied: true })).toBe('No entries match these filters.');
        expect(statusLine({ total: 0, current: 1, last: 1, applied: false })).toBe('No entries yet.');
    });

    it('the caption states the zone, the page and whether filters are applied', () => {
        expect(tableCaption({ total: 3, current: 1, last: 1, applied: false })).toBe('Sync log entries, newest first. Times are Asia/Manila. Page 1 of 1, 3 entries.');
        expect(tableCaption({ total: 1, current: 2, last: 4, applied: true })).toBe('Sync log entries, newest first. Times are Asia/Manila. Page 2 of 4, 1 entry, filters applied.');
    });

    it('page label', () => {
        expect(pageLabel(2, 3)).toBe('Page 2 of 3');
    });
});

describe('time formatting', () => {
    it('shows the Manila wall clock as "5 Dec 2026, 14:03:09" whatever the browser zone is', () => {
        expect(logTime('2026-12-05T14:03:09+08:00')).toBe('5 Dec 2026, 14:03:09');
        expect(logTime('2026-12-05T06:03:09Z')).toBe('5 Dec 2026, 14:03:09');
        expect(logTime('2026-12-04T16:30:00Z')).toBe('5 Dec 2026, 00:30:00'); // crosses midnight in Manila, hour 00 not 24
    });

    it('spells every month with a fixed three-letter name (September is Sep, not Sept)', () => {
        expect(logTime('2026-09-01T00:00:00+08:00')).toBe('1 Sep 2026, 00:00:00');
        expect(logTime('2026-03-10T10:00:00+08:00')).toBe('10 Mar 2026, 10:00:00');
    });

    it('an empty or broken value is an empty string', () => {
        expect(logTime(null)).toBe('');
        expect(logTime('nope')).toBe('');
    });

    it('retry sentence: under a minute, 1 minute, N minutes, hours', () => {
        const now = Date.parse('2026-12-05T10:00:00Z');
        const at = (s) => new Date(now + s * 1000).toISOString();
        expect(retryText(at(10), now)).toBe('Next retry in less than a minute.');
        expect(retryText(at(-30), now)).toBe('Next retry in less than a minute.');
        expect(retryText(at(60), now)).toBe('Next retry in about 1 minute.');
        expect(retryText(at(4 * 60), now)).toBe('Next retry in about 4 minutes.');
        expect(retryText(at(30 * 60), now)).toBe('Next retry in about 30 minutes.');
        expect(retryText(at(60 * 60), now)).toBe('Next retry in about 1 hour.');
        expect(retryText('garbage', now)).toBe('Next retry in less than a minute.');
    });
});
