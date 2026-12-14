import { describe, expect, it } from 'vitest';
import { absoluteTime, formatInterval, formatNumber, pluralize, relativeTime } from '../../resources/js/utils/time';

const NOW = new Date('2026-12-05T10:00:00+08:00').getTime();
const ago = (s) => new Date(NOW - s * 1000).toISOString();

describe('relativeTime', () => {
    it('shows Never for null, never Invalid Date or NaN', () => {
        expect(relativeTime(null, NOW)).toBe('Never');
        expect(relativeTime(undefined, NOW)).toBe('Never');
    });
    it('rounds into Just now, minutes, hours and days', () => {
        expect(relativeTime(ago(10), NOW)).toBe('Just now');
        expect(relativeTime(ago(5 * 60), NOW)).toBe('5 min ago');
        expect(relativeTime(ago(3 * 3600), NOW)).toBe('3 h ago');
        expect(relativeTime(ago(26 * 3600), NOW)).toBe('1 day ago');
        expect(relativeTime(ago(3 * 86400), NOW)).toBe('3 days ago');
    });
});

describe('absoluteTime', () => {
    it('renders Asia/Manila regardless of the machine zone', () => {
        expect(absoluteTime('2026-12-05T01:15:00Z')).toBe('5 Dec 2026, 09:15 (Asia/Manila)');
        expect(absoluteTime('2026-12-05T09:15:00+08:00')).toBe('5 Dec 2026, 09:15 (Asia/Manila)');
    });
    it('is empty for null', () => expect(absoluteTime(null)).toBe(''));
});

describe('formatInterval (R2-14)', () => {
    it('keeps minutes under an hour', () => {
        expect(formatInterval(5)).toBe('5 min');
        expect(formatInterval(30)).toBe('30 min');
        expect(formatInterval(59)).toBe('59 min');
    });
    it('uses hours from 60 minutes', () => {
        expect(formatInterval(60)).toBe('1 h');
        expect(formatInterval(90)).toBe('1 h 30 min');
        expect(formatInterval(1440)).toBe('24 h');
    });
});

describe('numbers and plurals', () => {
    it('adds thousands separators', () => expect(formatNumber(12345)).toBe('12,345'));
    it('treats null as 0', () => expect(formatNumber(null)).toBe('0'));
    it('pluralizes really', () => {
        expect(pluralize(1, 'record')).toBe('1 record');
        expect(pluralize(0, 'record')).toBe('0 records');
        expect(pluralize(1200, 'record')).toBe('1,200 records');
    });
});
