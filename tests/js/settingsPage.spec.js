import { nextTick } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsPage from '../../resources/js/Pages/Settings/Index.vue';
import { useToasts } from '../../resources/js/Composables/useToasts';

// A small stand-in for Inertia's useForm: reactive data and errors, and post() calls recorded so each test
// decides how the request ends (success, validation errors, still pending).
const inertia = vi.hoisted(() => ({ posts: [] }));
vi.mock('@inertiajs/vue3', async () => {
    const { reactive } = await import('vue');
    return {
        Head: { render: () => null },
        useForm: (initial) => {
            let defaults = { ...initial };
            const keys = Object.keys(initial);
            const form = reactive({
                ...initial,
                errors: {},
                processing: false,
                post(url, options) {
                    form.processing = true;
                    inertia.posts.push({ url, options, data: Object.fromEntries(keys.map((k) => [k, form[k]])), form });
                },
                defaults(values) { defaults = { ...values }; },
                reset() { Object.assign(form, defaults); },
                clearErrors() { form.errors = {}; },
            });
            return form;
        },
    };
});

const PAYROLL = { enabled: true, url: 'https://acme.example.test', interval: 2, username: 'payroll-sync', httpAllowed: false };
const AUTO = { enabled: true, minutes: 30 };
const TURNED_OFF = 'Push to Hier Payroll is turned off.';

let bridge;
const makeBridge = (over = {}) => ({
    hasPassword: vi.fn().mockResolvedValue(true),
    setPassword: vi.fn().mockResolvedValue({ ok: true, message: 'Password saved securely.' }),
    clearPassword: vi.fn().mockResolvedValue({ ok: true }),
    testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'Connection OK. Credentials accepted.' }),
    ...over,
});

async function mountPage({ withBridge = true, payroll = {}, bridgeOver = {} } = {}) {
    if (withBridge) {
        bridge = makeBridge(bridgeOver);
        window.hierSync = bridge;
    } else {
        delete window.hierSync;
    }
    const w = mount(SettingsPage, { props: { payroll: { ...PAYROLL, ...payroll }, autoSync: { ...AUTO } }, attachTo: document.body });
    await flushPromises();
    return w;
}

const button = (w, text) => w.findAll('button').find((b) => b.text().includes(text));
const input = (w, label) => {
    const l = w.findAll('label').find((x) => x.text() === label);
    return w.find(`#${CSS.escape(l.attributes('for'))}`);
};
const status = (w) => w.find('.actstat').text();
const toastTexts = () => useToasts().toasts.value.map((t) => `${t.kind}:${t.message}`);
const submitPayroll = (w) => w.findAll('form')[0].trigger('submit');
const submitAuto = (w) => w.findAll('form')[1].trigger('submit');

beforeEach(() => {
    inertia.posts.length = 0;
    useToasts().clear();
});
afterEach(() => {
    delete window.hierSync;
});

describe('Settings page: structure', () => {
    it('names each form by its card heading and uses novalidate', async () => {
        const w = await mountPage();
        const forms = w.findAll('form');
        expect(forms).toHaveLength(2);
        for (const f of forms) {
            expect(f.attributes('novalidate')).toBeDefined();
            const heading = document.getElementById(f.attributes('aria-labelledby'));
            expect(heading.tagName).toBe('H2');
        }
        expect(w.findAll('section')).toHaveLength(0); // one named landmark per card (the form), no extra region
    });

    it('uses the Switch component with a visible label inside the label element', async () => {
        const w = await mountPage();
        const sw = w.find('label.sw');
        expect(sw.text()).toContain('Push to Hier Payroll');
        expect(sw.find('input[role="switch"]').exists()).toBe(true);
        expect(sw.find('.sr-only').exists()).toBe(false);
    });

    it('the URL input is type text when http is allowed and type url otherwise; the interval is a bounded number input', async () => {
        const closed = await mountPage();
        expect(input(closed, 'Website URL').attributes('type')).toBe('url');
        const interval = input(closed, 'Auto push interval (minutes)');
        expect(interval.attributes()).toMatchObject({ type: 'number', min: '1', max: '60', step: '1' });
        const open = await mountPage({ payroll: { httpAllowed: true } });
        expect(open.findAll('input').find((i) => i.attributes('name') === 'url').attributes('type')).toBe('text');
    });
});

describe('required markers', () => {
    it('aria-required on URL and username follows the push switch; password and interval never', async () => {
        const w = await mountPage();
        const url = input(w, 'Website URL');
        const user = input(w, 'Username');
        expect(url.attributes('aria-required')).toBe('true');
        expect(user.attributes('aria-required')).toBe('true');
        expect(input(w, 'Password').attributes('aria-required')).toBeUndefined();
        expect(input(w, 'Auto push interval (minutes)').attributes('aria-required')).toBeUndefined();
        await w.findAll('input[role="switch"]')[0].setValue(false);
        expect(url.attributes('aria-required')).toBeUndefined();
        expect(user.attributes('aria-required')).toBeUndefined();
        expect(w.text()).toContain('Required when push is on'); // the visible hint stays
    });
});

describe('bridge missing', () => {
    it('hides password, pill, Test and Remove, shows the fallback, and Save still posts', async () => {
        const w = await mountPage({ withBridge: false });
        expect(w.findAll('label').some((l) => l.text() === 'Password')).toBe(false);
        expect(button(w, 'Test connection')).toBeUndefined();
        expect(button(w, 'Remove password')).toBeUndefined();
        expect(w.find('.pill').exists()).toBe(false);
        expect(w.text()).toContain('Open this page in the Hier Sync Local desktop app to set the password and test the connection.');
        expect(w.text()).not.toContain('Stored encrypted on this PC only');
        await submitPayroll(w);
        expect(inertia.posts).toHaveLength(1);
        expect(inertia.posts[0].url).toBe('/payroll-sync');
    });
});

describe('password state (hasPassword is async)', () => {
    it('renders no pill and no "No password" hint until hasPassword resolves', async () => {
        let resolve;
        const w = await mountPage({ bridgeOver: { hasPassword: vi.fn(() => new Promise((r) => { resolve = r; })) } });
        expect(w.find('.pill').exists()).toBe(false);
        expect(w.text()).not.toContain('No password is saved');
        expect(button(w, 'Remove password')).toBeUndefined();
        resolve(false);
        await flushPromises();
        expect(w.find('.pill').text()).toBe('No password');
        expect(w.text()).toContain('No password is saved, so pushes will be skipped.');
    });

    it('shows "Password saved" and Remove when a password exists, and links the pill to the input description', async () => {
        const w = await mountPage();
        const pill = w.find('.pill');
        expect(pill.text()).toBe('Password saved');
        expect(pill.attributes('role')).toBeUndefined(); // not a live region (the toast announces changes)
        const described = input(w, 'Password').attributes('aria-describedby').split(' ');
        expect(described).toContain(pill.attributes('id'));
        expect(described.some((id) => document.getElementById(id)?.textContent.includes('Stored encrypted'))).toBe(true);
        expect(described.some((id) => document.getElementById(id)?.textContent.includes('Leave empty to keep the saved password'))).toBe(true);
        expect(button(w, 'Remove password')).toBeDefined();
        expect(w.text()).not.toContain('No password is saved');
    });

    it('a rejected hasPassword never throws and reads as "No password"', async () => {
        const w = await mountPage({ bridgeOver: { hasPassword: vi.fn().mockRejectedValue(new Error('denied')) } });
        expect(w.find('.pill').text()).toBe('No password');
    });

    it('the no-password hint only shows while push is on', async () => {
        const w = await mountPage({ bridgeOver: { hasPassword: vi.fn().mockResolvedValue(false) } });
        expect(w.text()).toContain('No password is saved');
        await w.findAll('input[role="switch"]')[0].setValue(false);
        expect(w.text()).not.toContain('No password is saved');
    });

    it('the password input has the agreed attributes and is not part of the form', async () => {
        const w = await mountPage();
        const pw = input(w, 'Password');
        expect(pw.attributes()).toMatchObject({ type: 'password', autocomplete: 'new-password', maxlength: '512', placeholder: 'Leave empty to keep the saved password' });
        expect(pw.attributes('name')).toBeUndefined();
    });
});

describe('unsaved changes and Test connection', () => {
    const pressTest = async (w) => { await button(w, 'Test connection').trigger('click'); await flushPromises(); };

    it('no warning when nothing changed; the test runs and the result is a toast', async () => {
        const w = await mountPage();
        await pressTest(w);
        expect(bridge.testConnection).toHaveBeenCalledTimes(1);
        expect(status(w)).toBe('');
        expect(toastTexts()).toEqual(['ok:Connection OK. Credentials accepted.']);
    });

    it.each([
        ['url', 'Website URL', 'https://other.example.test'],
        ['url trailing slash counts (compared as typed)', 'Website URL', 'https://acme.example.test/'],
        ['interval', 'Auto push interval (minutes)', 5],
        ['username', 'Username', 'someone-else'],
    ])('warns when %s differs and still runs the test', async (_n, label, value) => {
        const w = await mountPage();
        await input(w, label).setValue(value);
        await pressTest(w);
        expect(status(w)).toContain('You have unsaved changes. Testing the saved settings.');
        expect(status(w)).not.toContain('The password you typed');
        expect(bridge.testConnection).toHaveBeenCalledTimes(1);
    });

    it('warns when the push switch differs', async () => {
        const w = await mountPage();
        await w.findAll('input[role="switch"]')[0].setValue(false);
        await pressTest(w);
        expect(status(w)).toContain('You have unsaved changes.');
    });

    it('a typed password warns and adds the second line', async () => {
        const w = await mountPage();
        await input(w, 'Password').setValue('s3cret');
        await pressTest(w);
        expect(status(w)).toContain('You have unsaved changes. Testing the saved settings.');
        expect(status(w)).toContain('The password you typed is not used until you save.');
        expect(bridge.setPassword).not.toHaveBeenCalled(); // Test never stores the typed password
    });

    it('a whitespace-only password counts as typed (not trimmed)', async () => {
        const w = await mountPage();
        await input(w, 'Password').setValue('   ');
        await pressTest(w);
        expect(status(w)).toContain('You have unsaved changes.');
    });

    it('no false positives: blank interval equals the default 2, "2" equals 2, username whitespace is trimmed', async () => {
        const w = await mountPage();
        await input(w, 'Auto push interval (minutes)').setValue('');
        await input(w, 'Username').setValue('  payroll-sync  ');
        await pressTest(w);
        expect(status(w)).toBe('');
        await input(w, 'Auto push interval (minutes)').setValue('2');
        await pressTest(w);
        expect(status(w)).toBe('');
    });

    it('a blank interval differs when the saved interval is not 2', async () => {
        const w = await mountPage({ payroll: { interval: 5 } });
        await input(w, 'Auto push interval (minutes)').setValue('');
        await pressTest(w);
        expect(status(w)).toContain('You have unsaved changes.');
    });

    it('the warning clears when the edit is reverted and returns on a new edit; editing back then testing again is clean', async () => {
        const w = await mountPage();
        const url = input(w, 'Website URL');
        await url.setValue('https://other.example.test');
        await pressTest(w);
        expect(status(w)).toContain('You have unsaved changes.');
        await url.setValue(PAYROLL.url);
        expect(status(w)).toBe('');
        await pressTest(w);
        expect(status(w)).toBe('');
        await url.setValue('https://third.example.test');
        expect(status(w)).toBe(''); // never announced per keystroke: only when Test is pressed
    });

    it('editing the auto-sync card does not count as unsaved', async () => {
        const w = await mountPage();
        await input(w, 'Every (min. 5 minutes)').setValue(99);
        await w.findAll('input[role="switch"]')[1].setValue(false);
        await pressTest(w);
        expect(status(w)).toBe('');
    });

    it('failed, rejected and push-off results use the right toast kind and never stick in "Testing…"', async () => {
        const w = await mountPage();
        bridge.testConnection.mockResolvedValueOnce({ ok: false, message: 'Hier Payroll rejected the credentials (401).' });
        await pressTest(w);
        bridge.testConnection.mockResolvedValueOnce({ ok: false, message: TURNED_OFF });
        await pressTest(w);
        bridge.testConnection.mockRejectedValueOnce(new Error('The desktop app did not answer.'));
        await pressTest(w);
        expect(toastTexts()).toEqual([
            'error:Hier Payroll rejected the credentials (401).',
            `info:${TURNED_OFF}`,
            'error:The desktop app did not answer.',
        ]);
        expect(status(w)).toBe('');
        expect(button(w, 'Test connection').attributes('aria-busy')).toBeUndefined();
    });

    it('is busy with "Testing…" while the test runs and blocks both Save buttons', async () => {
        let done;
        const w = await mountPage({ bridgeOver: { testConnection: vi.fn(() => new Promise((r) => { done = r; })) } });
        await button(w, 'Test connection').trigger('click');
        expect(button(w, 'Testing…').attributes('aria-busy')).toBe('true');
        expect(status(w)).toContain('Testing…');
        expect(button(w, 'Save settings').attributes('aria-disabled')).toBe('true');
        expect(button(w, 'Save auto-sync settings').attributes('aria-disabled')).toBe('true');
        await submitPayroll(w);
        await submitAuto(w);
        expect(inertia.posts).toHaveLength(0);
        done({ ok: true, message: 'Connection OK.' });
        await flushPromises();
        expect(button(w, 'Save settings').attributes('aria-disabled')).toBeUndefined();
    });
});

describe('Save settings: password first', () => {
    it('stores the password with Electron BEFORE posting, never posts it, clears the field and refreshes the pill', async () => {
        const order = [];
        const w = await mountPage({
            bridgeOver: {
                hasPassword: vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true),
                setPassword: vi.fn(async () => { order.push('setPassword'); return { ok: true, message: '' }; }),
            },
        });
        expect(w.find('.pill').text()).toBe('No password');
        await input(w, 'Password').setValue('s3cret');
        await submitPayroll(w);
        await flushPromises();
        order.push(inertia.posts.length ? 'post' : 'no-post');
        expect(order).toEqual(['setPassword', 'post']);
        expect(bridge.setPassword).toHaveBeenCalledWith('s3cret');
        const post = inertia.posts[0];
        expect(post.url).toBe('/payroll-sync');
        expect(post.data).toEqual({ enabled: true, url: PAYROLL.url, interval: 2, username: 'payroll-sync' });
        expect(JSON.stringify(post.data)).not.toContain('s3cret');
        expect(post.options).toMatchObject({ errorBag: 'payroll', preserveState: true, preserveScroll: true });
        expect(input(w, 'Password').element.value).toBe('');
        expect(w.find('.pill').text()).toBe('Password saved');
    });

    it('without a typed password it only posts', async () => {
        const w = await mountPage();
        await submitPayroll(w);
        expect(bridge.setPassword).not.toHaveBeenCalled();
        expect(inertia.posts).toHaveLength(1);
    });

    it('a failed setPassword shows its message, does not post, keeps the typed value and focuses the field', async () => {
        const w = await mountPage({ bridgeOver: { setPassword: vi.fn().mockResolvedValue({ ok: false, message: 'Secure storage is not available on this PC, so the password was not saved.' }) } });
        await input(w, 'Password').setValue('s3cret');
        await submitPayroll(w);
        await flushPromises();
        expect(inertia.posts).toHaveLength(0);
        expect(toastTexts()).toEqual(['error:Secure storage is not available on this PC, so the password was not saved.']);
        expect(input(w, 'Password').element.value).toBe('s3cret');
        expect(document.activeElement).toBe(input(w, 'Password').element);
        expect(button(w, 'Save settings').attributes('aria-busy')).toBeUndefined();
    });

    it('a rejected setPassword gives a generic message that does not contain the password', async () => {
        const w = await mountPage({ bridgeOver: { setPassword: vi.fn().mockRejectedValue(new Error('boom s3cret')) } });
        await input(w, 'Password').setValue('s3cret');
        await submitPayroll(w);
        await flushPromises();
        expect(inertia.posts).toHaveLength(0);
        const [toast] = toastTexts();
        expect(toast).toMatch(/^error:Could not save the password/);
        expect(toast).not.toContain('s3cret');
        expect(button(w, 'Save settings').attributes('aria-busy')).toBeUndefined();
    });

    it('password stored, then validation fails: info toast, field stays cleared, first invalid field focused', async () => {
        const w = await mountPage();
        await input(w, 'Website URL').setValue('');
        await input(w, 'Password').setValue('s3cret');
        await submitPayroll(w);
        await flushPromises();
        const post = inertia.posts[0];
        post.form.errors = { url: 'Enter the website address.', username: 'Enter the username.' };
        post.options.onError(post.form.errors);
        post.form.processing = false;
        post.options.onFinish();
        await flushPromises();
        expect(toastTexts()).toEqual(['info:Password saved. Other settings were not saved yet.']);
        expect(input(w, 'Password').element.value).toBe('');
        expect(document.activeElement).toBe(input(w, 'Website URL').element);
        expect(w.text()).toContain('Enter the website address.'); // server text, shown as is
        expect(input(w, 'Website URL').attributes('aria-invalid')).toBe('true');
    });

    it('focuses the interval when it is the only invalid field, and shows no toast for field errors', async () => {
        const w = await mountPage();
        await submitPayroll(w);
        const post = inertia.posts[0];
        post.form.errors = { interval: 'Enter a whole number from 1 to 60.' };
        post.options.onError(post.form.errors);
        post.options.onFinish();
        await flushPromises();
        expect(document.activeElement).toBe(input(w, 'Auto push interval (minutes)').element);
        expect(toastTexts()).toEqual([]);
    });

    it('an error without a field (enabled) becomes an error toast', async () => {
        const w = await mountPage();
        await submitPayroll(w);
        const post = inertia.posts[0];
        post.form.errors = { enabled: 'The push switch field must be true or false.' };
        post.options.onError(post.form.errors);
        post.options.onFinish();
        expect(toastTexts()).toEqual(['error:The push switch field must be true or false.']);
    });

    it('on success the form resets to the returned props (a blank interval shows the stored 2) and the baseline moves', async () => {
        const w = await mountPage();
        await input(w, 'Auto push interval (minutes)').setValue('');
        await submitPayroll(w);
        const post = inertia.posts[0];
        expect(post.data.interval).toBe('');
        await w.setProps({ payroll: { ...PAYROLL, interval: 2 } });
        post.options.onSuccess({ props: { payroll: { ...PAYROLL, interval: 2 } } });
        post.form.processing = false;
        post.options.onFinish();
        await flushPromises();
        expect(input(w, 'Auto push interval (minutes)').element.value).toBe('2');
        await button(w, 'Test connection').trigger('click');
        await flushPromises();
        expect(status(w)).toBe('');
    });

    it('the Save button is busy with aria-disabled and aria-busy (not native disabled) while posting, and a second submit is ignored', async () => {
        const w = await mountPage();
        await submitPayroll(w);
        const save = button(w, 'Saving…');
        expect(save.attributes()).toMatchObject({ 'aria-busy': 'true', 'aria-disabled': 'true' });
        expect(save.attributes('disabled')).toBeUndefined();
        await submitPayroll(w);
        await save.trigger('click');
        expect(inertia.posts).toHaveLength(1);
    });
});

describe('Remove password', () => {
    it('moves focus to the password field when the button hides after a successful removal', async () => {
        const w = await mountPage({ bridgeOver: { hasPassword: vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false) } });
        const remove = button(w, 'Remove password');
        remove.element.focus();
        await remove.trigger('click');
        await flushPromises();
        await nextTick();
        expect(bridge.clearPassword).toHaveBeenCalledTimes(1);
        expect(toastTexts()).toEqual(['ok:Password removed. Pushes stop until you set a new one.']);
        expect(w.find('.pill').text()).toBe('No password');
        expect(button(w, 'Remove password')).toBeUndefined();
        expect(document.activeElement).toBe(input(w, 'Password').element);
    });

    it('keeps focus on the button and shows an error toast when removal fails', async () => {
        const w = await mountPage({ bridgeOver: { clearPassword: vi.fn().mockResolvedValue({ ok: false }) } });
        const remove = button(w, 'Remove password');
        remove.element.focus();
        await remove.trigger('click');
        await flushPromises();
        expect(toastTexts()).toEqual(['error:Could not remove the password.']);
        expect(document.activeElement).toBe(remove.element);
        expect(button(w, 'Remove password').attributes('aria-busy')).toBeUndefined();
        expect(w.find('.pill').text()).toBe('Password saved');
    });

    it('a rejected clearPassword keeps focus on the button too', async () => {
        const w = await mountPage({ bridgeOver: { clearPassword: vi.fn().mockRejectedValue(new Error('x')) } });
        const remove = button(w, 'Remove password');
        remove.element.focus();
        await remove.trigger('click');
        await flushPromises();
        expect(document.activeElement).toBe(remove.element);
        expect(toastTexts()).toEqual(['error:Could not remove the password.']);
    });

    it('leaves a typed password untouched', async () => {
        const w = await mountPage({ bridgeOver: { hasPassword: vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false) } });
        await input(w, 'Password').setValue('typed');
        await button(w, 'Remove password').trigger('click');
        await flushPromises();
        expect(input(w, 'Password').element.value).toBe('typed');
    });
});

describe('Device auto-sync card and concurrency', () => {
    it('posts its own form with the autoSync error bag and an explicit boolean', async () => {
        const w = await mountPage();
        await w.findAll('input[role="switch"]')[1].setValue(false);
        await input(w, 'Every (min. 5 minutes)').setValue('45');
        await submitAuto(w);
        const post = inertia.posts[0];
        expect(post.url).toBe('/auto-sync');
        expect(post.data).toEqual({ enabled: false, minutes: 45 });
        expect(post.options).toMatchObject({ errorBag: 'autoSync', preserveState: true, preserveScroll: true });
    });

    it('the minutes input stays editable while the switch is off', async () => {
        const w = await mountPage();
        await w.findAll('input[role="switch"]')[1].setValue(false);
        const minutes = input(w, 'Every (min. 5 minutes)');
        expect(minutes.attributes('aria-disabled')).toBeUndefined();
        expect(minutes.attributes('disabled')).toBeUndefined();
    });

    it('server errors show under minutes and focus it; payroll errors never appear there', async () => {
        const w = await mountPage();
        await submitAuto(w);
        const post = inertia.posts[0];
        post.form.errors = { minutes: 'Enter a whole number from 5 to 1440.' };
        post.options.onError(post.form.errors);
        post.options.onFinish();
        await flushPromises();
        expect(document.activeElement).toBe(input(w, 'Every (min. 5 minutes)').element);
        expect(input(w, 'Every (min. 5 minutes)').attributes('aria-invalid')).toBe('true');
        expect(input(w, 'Website URL').attributes('aria-invalid')).toBeUndefined();
    });

    it('while one Save runs the other Save and Test are blocked; edits in the other card survive a save', async () => {
        const w = await mountPage();
        await input(w, 'Every (min. 5 minutes)').setValue('45');
        await submitPayroll(w);
        expect(button(w, 'Save auto-sync settings').attributes('aria-disabled')).toBe('true');
        expect(button(w, 'Test connection').attributes('aria-disabled')).toBe('true');
        await submitAuto(w);
        await button(w, 'Test connection').trigger('click');
        expect(inertia.posts).toHaveLength(1);
        expect(bridge.testConnection).not.toHaveBeenCalled();
        const post = inertia.posts[0];
        post.options.onSuccess({ props: { payroll: PAYROLL } });
        post.form.processing = false;
        post.options.onFinish();
        await flushPromises();
        expect(input(w, 'Every (min. 5 minutes)').element.value).toBe('45'); // not reset by the payroll save
        expect(button(w, 'Save auto-sync settings').attributes('aria-disabled')).toBeUndefined();
    });

    it('the switches pause while a save runs', async () => {
        const w = await mountPage();
        await submitPayroll(w);
        const sw = w.findAll('input[role="switch"]')[1];
        expect(sw.attributes('aria-disabled')).toBe('true');
        await sw.trigger('click');
        expect(sw.element.checked).toBe(true);
    });
});
