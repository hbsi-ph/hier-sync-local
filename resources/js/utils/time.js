const MANILA = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});

/** "4 Dec 2026, 09:15 (Asia/Manila)" for an ISO string (the server sends +08:00). */
export function absoluteTime(iso) {
    return iso ? `${MANILA.format(new Date(iso))} (Asia/Manila)` : '';
}

/** Short relative label: Just now, 5 min ago, 3 h ago, 2 days ago. null -> "Never". */
export function relativeTime(iso, now = Date.now()) {
    if (!iso) return 'Never';
    const s = Math.round((now - new Date(iso).getTime()) / 1000);
    if (s < 45) return 'Just now';
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24);
    return d === 1 ? '1 day ago' : `${d} days ago`;
}

export const formatNumber = (n) => Number(n ?? 0).toLocaleString('en-US');

/** Interval in minutes for people: 5 -> "5 min", 90 -> "1 h 30 min", 1440 -> "24 h". Under 60 stays in minutes. */
export function formatInterval(minutes) {
    const m = Math.round(Number(minutes));
    if (!Number.isFinite(m) || m < 60) return `${Number.isFinite(m) ? m : 0} min`;
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest ? `${h} h ${rest} min` : `${h} h`;
}

/** "1 record" / "37 records" (thousands separators). */
export function pluralize(n, one, many = `${one}s`) {
    return `${formatNumber(n)} ${Number(n) === 1 ? one : many}`;
}

const LOG_PARTS = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "5 Dec 2026, 14:03:09" in Asia/Manila (fixed month names: ICU spells September "Sept" in en-GB). */
export function logTime(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || Number.isNaN(d.getTime())) return '';
    const p = Object.fromEntries(LOG_PARTS.formatToParts(d).map((x) => [x.type, x.value]));
    return `${Number(p.day)} ${MONTHS[Number(p.month) - 1]} ${p.year}, ${p.hour}:${p.minute}:${p.second}`;
}

/**
 * "Next retry in about 4 minutes." Same minute rounding as relativeTime; under a minute reads "less than a minute"
 * (the timer ticks every 60 s, so the retry can run up to a minute after the stored time).
 */
export function retryText(iso, now = Date.now()) {
    const s = Math.round((new Date(iso).getTime() - now) / 1000);
    const m = Math.round(s / 60);
    if (!Number.isFinite(m) || m < 1) return 'Next retry in less than a minute.';
    if (m < 60) return `Next retry in about ${m === 1 ? '1 minute' : `${m} minutes`}.`;
    const h = Math.round(m / 60);
    return `Next retry in about ${h === 1 ? '1 hour' : `${h} hours`}.`;
}
