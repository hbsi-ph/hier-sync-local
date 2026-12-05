import { pluralize } from './time';

/** Longest single-problem text assumed to fit the two-line summary at the minimum card width (380 px) when it cannot be measured. */
export const DETAILS_CHAR_THRESHOLD = 70;
export const NO_DETAILS = 'No details were recorded. See Sync logs.';

const endsSentence = (t) => /[.!?…]$/.test(t.trim());
export const withStop = (t) => (endsSentence(t) ? t.trim() : `${t.trim()}.`);

/**
 * Payroll link: derived from RECORDED data, never a live probe. Order (backend contract): push off, then not
 * configured, then the status of the last push (null = nothing on record yet). Never says "Connected".
 * Returns {variant, icon, text, at}; `at` is the ISO time of the last push entry when one applies.
 */
export function payrollLink(payroll, push) {
    if (!payroll?.enabled) return { variant: 'neutral', icon: 'info', text: 'Push off', at: null };
    if (!payroll.configured) return { variant: 'neutral', icon: 'info', text: 'Not configured', at: null };
    if (!push) return { variant: 'neutral', icon: 'clock', text: 'No push yet', at: null };
    if (push.status === 'sent') return { variant: 'good', icon: 'send', text: `Sent ${pluralize(push.records, 'record')}`, at: push.at };
    if (push.status === 'not_registered') return { variant: 'bad', icon: 'alert', text: 'Not registered in Hier Payroll', at: push.at };
    return { variant: 'bad', icon: 'alert', text: 'Failed', at: push.at };
}

/** Guidance for a device Hier Payroll refused as unknown (R3-01): always shown, the server text is appended. */
export function notRegisteredText(device, serverMessage) {
    const base = device.serial_number
        ? `Hier Payroll does not know this device. Register serial ${device.serial_number} in Hier Payroll; the next push then goes through.`
        : 'Hier Payroll does not know this device, and its serial is not known yet. Run Test to read the serial, then register it in Hier Payroll.';
    return serverMessage ? `${base} Hier Payroll answered: ${withStop(serverMessage)}` : base;
}

/**
 * Everything that is wrong with a device, for the one merged message area. Each problem:
 * {key, name (lower case, for the summary), heading, text}. Healthy device = empty list.
 * options: payroll, autoSync (page props), hideSyncText (the card's own result box already shows that text).
 */
export function buildProblems(device, { payroll, autoSync, hideSyncText = false }) {
    const out = [];
    if (device.last_sync_attempt_at && device.last_sync_ok === false && !hideSyncText) {
        out.push({ key: 'sync', name: 'last sync failed', heading: 'Last sync failed', text: withStop(device.last_sync_message || NO_DETAILS) });
    }
    const push = device.last_push;
    if (payroll?.enabled && payroll.configured && push) {
        if (push.status === 'failed') {
            out.push({ key: 'push', name: 'payroll push failed', heading: 'Payroll push failed', text: withStop(push.message || 'The push failed. See Sync logs.') });
        } else if (push.status === 'not_registered') {
            out.push({ key: 'push', name: 'not registered in Hier Payroll', heading: 'Not registered in Hier Payroll', text: notRegisteredText(device, push.message) });
        }
    }
    const failures = Number(device.sync_failures ?? 0);
    if (failures > 0 && device.auto_sync && autoSync?.enabled) {
        out.push({ key: 'backoff', name: 'repeated auto sync failures', heading: 'Repeated failures', text: `Auto sync failed ${failures === 1 ? '1 time' : `${failures} times`} in a row.` });
    }
    return out;
}

/** Summary headline: one problem = its heading, several = "3 problems: last sync failed, ...". */
export function summaryHeading(problems) {
    return problems.length === 1 ? problems[0].heading : `${problems.length} problems: ${problems.map((p) => p.name).join(', ')}`;
}

/** Character fallback for the details button when the text cannot be measured (tests, hidden elements). */
export const exceedsThreshold = (problems) => problems.length === 1 && `${problems[0].heading}: ${problems[0].text}`.length > DETAILS_CHAR_THRESHOLD;
