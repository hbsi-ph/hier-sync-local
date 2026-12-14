import { nextTick } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PayrollSync from '../../resources/js/Pages/PayrollSync/Index.vue';
import { REFRESH_THROTTLE_MS } from '../../resources/js/Composables/useWindowRefresh';
import { useToasts } from '../../resources/js/Composables/useToasts';

const inertia = vi.hoisted(() => ({ reload: vi.fn() }));
vi.mock('@inertiajs/vue3', async () => {
    const { defineComponent, h } = await import('vue');
    return {
        Head: { render: () => null },
        Link: defineComponent({ props: ['href'], setup: (p, { slots }) => () => h('a', { href: p.href }, slots.default?.()) }),
        router: { reload: inertia.reload },
    };
});

const NOW = Date.parse('2026-12-05T06:00:00Z');
const iso = (minutesAgo) => new Date(NOW - minutesAgo * 60000).toISOString();
const base = () => ({
    interval: 2,
    push: { enabled: true, configured: true },
    last: { at: iso(5), ok: true, message: 'Pushed 142 records.', nextAttemptAt: null },
    unsent: 1234,
    waitingForSerial: 0,
});

let bridge;
async function mountPage(over = {}, { withBridge = true, bridgeImpl } = {}) {
    if (withBridge) {
        bridge = { pushRange: vi.fn(bridgeImpl ?? (async () => ({ ok: true, message: 'Pushed 38 records.' }))) };
        window.hierSync = bridge;
    } else {
        delete window.hierSync;
    }
    const w = mount(PayrollSync, { props: { ...base(), ...over }, attachTo: document.body });
    await flushPromises();
    return w;
}
const toastTexts = () => useToasts().toasts.value.map((t) => `${t.kind}:${t.message}`);
const field = (w, label) => w.find(`#${CSS.escape(w.findAll('label').find((l) => l.text() === label).attributes('for'))}`);
const submit = async (w) => { await w.find('form').trigger('submit'); await flushPromises(); };
const stat = (w, label) => w.findAll('.stat').find((s) => s.find('.l').text() === label);

beforeEach(() => {
    inertia.reload.mockReset();
    useToasts().clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
});
afterEach(() => {
    delete window.hierSync;
});

describe('header matrix (spec 11 Q2)', () => {
    it('push on and configured: the interval sentence, singular and plural', async () => {
        const w = await mountPage();
        expect(w.find('.sub').text()).toBe("Sends today's attendance logs (and any unsent older ones) to Hier Payroll automatically every 2 minutes.");
        expect((await mountPage({ interval: 1 })).find('.sub').text()).toContain('every 1 minute.');
        expect((await mountPage({ interval: 60 })).find('.sub').text()).toContain('every 60 minutes.');
        expect(w.find('[data-testid="note-not-set-up"]').exists()).toBe(false);
    });

    it('push on but not configured: "not set up" and the note with Open Settings', async () => {
        const w = await mountPage({ push: { enabled: true, configured: false } });
        expect(w.find('.sub').text()).toBe('Automatic push is not set up.');
        const note = w.find('[data-testid="note-not-set-up"]');
        expect(note.text()).toContain('Push to Hier Payroll is not set up yet. Add the website URL and credentials in Settings, then turn it on.');
        expect(note.find('a').attributes('href')).toBe('/settings');
    });

    it('push off and configured: the off sentence with a Settings link and no note', async () => {
        const w = await mountPage({ push: { enabled: false, configured: true } });
        expect(w.find('.sub').text()).toBe('Automatic push is off. Open Settings to turn it on.');
        expect(w.find('.sub a').attributes('href')).toBe('/settings');
        expect(w.find('[data-testid="note-not-set-up"]').exists()).toBe(false);
    });

    it('push off and not configured: the off sentence and the note', async () => {
        const w = await mountPage({ push: { enabled: false, configured: false } });
        expect(w.find('.sub').text()).toContain('Automatic push is off.');
        expect(w.find('[data-testid="note-not-set-up"]').exists()).toBe(true);
    });
});

describe('strip and notes', () => {
    it('shows Never and Not run yet before the first push, and a three-cell strip', async () => {
        const w = await mountPage({ last: { at: null, ok: null, message: null, nextAttemptAt: null } });
        expect(w.findAll('.stats .stat')).toHaveLength(3);
        expect(stat(w, 'Last push').find('.v').text()).toBe('Never');
        expect(stat(w, 'Last result').text()).toContain('Not run yet');
        expect(w.find('[data-testid="note-result"]').exists()).toBe(false);
    });

    it('last push: relative time with the context as its focus-stop text, formatted unsent, OK pill with an icon', async () => {
        const w = await mountPage();
        const time = stat(w, 'Last push').find('time');
        expect(time.attributes('datetime')).toBe(iso(5));
        expect(time.text()).toBe('Last push, 5 min ago');
        expect(time.attributes('tabindex')).toBe('0');
        expect(stat(w, 'Unsent records').find('.v').text()).toBe('1,234');
        const pill = stat(w, 'Last result').find('.pill');
        expect(pill.text()).toBe('OK');
        expect(pill.classes()).toContain('good');
        expect(pill.find('svg').exists()).toBe(true);
    });

    it('failed: Failed pill, the message, and the retry sentence only when a retry is scheduled', async () => {
        const failed = { at: iso(1), ok: false, message: 'Hier Payroll rejected the username or password (401).', nextAttemptAt: new Date(NOW + 4 * 60000).toISOString() };
        const w = await mountPage({ last: failed });
        expect(stat(w, 'Last result').find('.pill').text()).toBe('Failed');
        const note = w.find('[data-testid="note-result"]');
        expect(note.classes()).toContain('bad');
        expect(note.text()).toContain('Hier Payroll rejected the username or password (401).');
        expect(note.text()).toContain('Next retry in about 4 minutes. No record is lost; they stay queued in order.');
        const without = await mountPage({ last: { ...failed, nextAttemptAt: null } });
        expect(without.find('[data-testid="note-result"]').text()).not.toContain('Next retry');
    });

    it('failed with no message still explains itself; ok with no message shows no note', async () => {
        const w = await mountPage({ last: { at: iso(1), ok: false, message: null, nextAttemptAt: null } });
        expect(w.find('[data-testid="note-result"]').text()).toContain('The last push failed.');
        const ok = await mountPage({ last: { at: iso(1), ok: true, message: null, nextAttemptAt: null } });
        expect(ok.find('[data-testid="note-result"]').exists()).toBe(false);
    });

    it('records waiting for a serial: hidden at 0, singular at 1, plural after, with a Devices link', async () => {
        expect((await mountPage()).find('[data-testid="note-serial"]').exists()).toBe(false);
        const one = (await mountPage({ waitingForSerial: 1 })).find('[data-testid="note-serial"]');
        expect(one.text()).toContain('1 record is waiting because its device has no serial number yet.');
        const many = (await mountPage({ waitingForSerial: 1500 })).find('[data-testid="note-serial"]');
        expect(many.text()).toContain('1,500 records are waiting because their device has no serial number yet.');
        expect(many.find('a').attributes('href')).toBe('/devices');
    });

    it('no note area at all when there is nothing to say, and no live region in the notes', async () => {
        const quiet = await mountPage({ last: { at: iso(1), ok: true, message: null, nextAttemptAt: null } });
        expect(quiet.find('.notes').exists()).toBe(false);
        const loud = await mountPage({ waitingForSerial: 2, push: { enabled: true, configured: false }, last: { at: iso(1), ok: false, message: 'x', nextAttemptAt: null } });
        expect(loud.find('.notes [aria-live], .notes [role=status], .notes [role=alert]').exists()).toBe(false);
    });
});

describe('range form: validation', () => {
    it('labels, a hint tied to both inputs, and a named form', async () => {
        const w = await mountPage();
        const hint = w.find('.card-head p');
        expect(hint.text()).toContain('Leave one empty for no limit.');
        for (const l of ['From', 'To']) {
            expect(field(w, l).attributes('type')).toBe('date');
            expect(field(w, l).attributes('aria-describedby')).toContain(hint.attributes('id'));
        }
        expect(document.getElementById(w.find('form').attributes('aria-labelledby')).textContent).toBe('Push by date range');
        expect(w.find('form').attributes('novalidate')).toBeDefined();
    });

    it('neither date: one inline error linked to both inputs, both invalid, focus on From, no bridge call, no toast', async () => {
        const w = await mountPage();
        await submit(w);
        const err = w.find('[data-testid="range-error"]');
        expect(err.text()).toBe('Pick a start or end date.');
        for (const l of ['From', 'To']) {
            expect(field(w, l).attributes('aria-invalid')).toBe('true');
            expect(field(w, l).attributes('aria-describedby')).toContain(err.attributes('id'));
        }
        expect(document.activeElement).toBe(field(w, 'From').element);
        expect(bridge.pushRange).not.toHaveBeenCalled();
        expect(toastTexts()).toEqual([]);
    });

    it('start after end: focus on To', async () => {
        const w = await mountPage();
        await field(w, 'From').setValue('2026-12-05');
        await field(w, 'To').setValue('2026-11-20');
        await submit(w);
        expect(w.find('[data-testid="range-error"]').text()).toBe('The start date is after the end date.');
        expect(document.activeElement).toBe(field(w, 'To').element);
        expect(bridge.pushRange).not.toHaveBeenCalled();
    });

    it('a half-typed date (badInput) is "Enter a complete date." on that field only, and nothing is pushed', async () => {
        const w = await mountPage();
        Object.defineProperty(field(w, 'From').element, 'validity', { value: { badInput: true } });
        await field(w, 'To').setValue('2026-12-06');
        await submit(w);
        expect(w.find('[data-testid="range-error"]').text()).toBe('Enter a complete date.');
        expect(field(w, 'From').attributes('aria-invalid')).toBe('true');
        expect(field(w, 'To').attributes('aria-invalid')).toBeUndefined();
        expect(document.activeElement).toBe(field(w, 'From').element);
        expect(bridge.pushRange).not.toHaveBeenCalled();
    });

    it('the error and every aria-invalid go away on the next input', async () => {
        const w = await mountPage();
        await submit(w);
        expect(w.find('[data-testid="range-error"]').exists()).toBe(true);
        await field(w, 'From').setValue('2026-12-01');
        expect(w.find('[data-testid="range-error"]').exists()).toBe(false);
        expect(field(w, 'From').attributes('aria-invalid')).toBeUndefined();
        expect(field(w, 'To').attributes('aria-invalid')).toBeUndefined();
        expect(field(w, 'To').attributes('aria-describedby')).not.toContain('range-err');
    });
});

describe('range form: pushing', () => {
    it('one date is pushed straight away (no confirmation), the other as an empty string', async () => {
        const w = await mountPage();
        await field(w, 'From').setValue('2026-12-01');
        await submit(w);
        expect(bridge.pushRange).toHaveBeenCalledWith('2026-12-01', '');
    });

    it('busy: Sending…, aria-busy and aria-disabled, a second submit is ignored; then toast, partial reload, inputs kept', async () => {
        let finish;
        const w = await mountPage({}, { bridgeImpl: () => new Promise((r) => { finish = r; }) });
        await field(w, 'From').setValue('2026-12-01');
        await field(w, 'To').setValue('2026-12-05');
        await w.find('form').trigger('submit');
        const btn = w.find('button[type=submit]');
        expect(btn.text()).toBe('Sending…');
        expect(btn.attributes('aria-busy')).toBe('true');
        expect(btn.attributes('aria-disabled')).toBe('true');
        await w.find('form').trigger('submit'); // Enter on the busy button still submits the form
        await btn.trigger('click');
        expect(bridge.pushRange).toHaveBeenCalledTimes(1);
        finish({ ok: true, message: 'Pushed 38 records for 2 devices.' });
        await flushPromises();
        expect(toastTexts()).toEqual(['ok:Pushed 38 records for 2 devices.']);
        expect(inertia.reload).toHaveBeenCalledTimes(1);
        expect(inertia.reload).toHaveBeenCalledWith({ only: ['last', 'unsent', 'waitingForSerial', 'push', 'interval'], preserveScroll: true });
        expect(btn.text()).toBe('Push range');
        expect(btn.attributes('aria-busy')).toBeUndefined();
        expect(field(w, 'From').element.value).toBe('2026-12-01');
        expect(field(w, 'To').element.value).toBe('2026-12-05');
    });

    it('bridge answers become toasts: refusal error, turned off info, rejection generic; each reloads', async () => {
        const answers = [
            { ok: false, message: 'Hier Payroll rejected the username or password (401).' },
            { ok: false, message: 'Push to Hier Payroll is turned off.' },
            'throw',
        ];
        const w = await mountPage({}, { bridgeImpl: async () => { const a = answers.shift(); if (a === 'throw') throw new Error('ipcMain internals'); return a; } });
        await field(w, 'To').setValue('2026-12-05');
        for (let i = 0; i < 3; i++) await submit(w);
        expect(toastTexts()).toEqual([
            'error:Hier Payroll rejected the username or password (401).',
            'info:Push to Hier Payroll is turned off.',
            'error:The push could not be started. Try again.',
        ]);
        expect(inertia.reload).toHaveBeenCalledTimes(3);
    });

    it('leaving the page while pushing: the toast shows, the reload is skipped', async () => {
        let finish;
        const w = await mountPage({}, { bridgeImpl: () => new Promise((r) => { finish = r; }) });
        await field(w, 'To').setValue('2026-12-05');
        await w.find('form').trigger('submit');
        w.unmount();
        finish({ ok: true, message: 'Done.' });
        await flushPromises();
        expect(toastTexts()).toEqual(['ok:Done.']);
        expect(inertia.reload).not.toHaveBeenCalled();
    });

    it('without the bridge: no form and no dates, the fallback sentence, and nothing to focus', async () => {
        const w = await mountPage({}, { withBridge: false });
        expect(w.find('form').exists()).toBe(false);
        expect(w.find('input').exists()).toBe(false);
        expect(w.find('[data-testid="bridge-missing"]').text()).toBe('Open this page in the Hier Sync Local desktop app to push logs.');
        expect(w.find('h2#' + CSS.escape(w.find('section.rcard').attributes('aria-labelledby'))).text()).toBe('Push by date range');
    });
});

describe('window focus refresh', () => {
    it('reloads exactly the page props after 10 s, and not while a push is running', async () => {
        let finish;
        const w = await mountPage({}, { bridgeImpl: () => new Promise((r) => { finish = r; }) });
        vi.setSystemTime(NOW + REFRESH_THROTTLE_MS + 1);
        await field(w, 'To').setValue('2026-12-05');
        await w.find('form').trigger('submit'); // push running
        window.dispatchEvent(new Event('focus'));
        expect(inertia.reload).not.toHaveBeenCalled();
        finish({ ok: true, message: 'Done.' });
        await flushPromises();
        inertia.reload.mockClear();
        window.dispatchEvent(new Event('focus'));
        expect(inertia.reload).toHaveBeenCalledTimes(1);
        expect(inertia.reload).toHaveBeenCalledWith({ only: ['last', 'unsent', 'waitingForSerial', 'push', 'interval'] });
        await nextTick();
    });
});
