import { nextTick, reactive } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Users from '../../resources/js/Pages/Users/Index.vue';
import FormField from '../../resources/js/Components/FormField.vue';
import {
    avatarInitial, cardText, cleanQuery, deviceStoredName, digitsOnly, editLabel, firstInvalidKey, hasFilters, personName, readErrors, statusLine, subLine, tableCaption,
} from '../../resources/js/utils/users';

const inertia = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), form: null }));
vi.mock('@inertiajs/vue3', async () => {
    const { defineComponent, h, reactive: r } = await import('vue');
    return {
        Head: { render: () => null },
        Link: defineComponent({
            props: ['href'],
            emits: ['click'],
            setup: (p, { slots, emit, attrs }) => () => h('a', { href: p.href, class: attrs.class, onClick: (e) => { e.preventDefault(); emit('click', e); } }, slots.default?.()),
        }),
        router: { get: inertia.get, post: vi.fn() },
        useForm: (data) => {
            const initial = { ...data };
            const form = r({
                ...data,
                errors: {},
                processing: false,
                clearErrors() { this.errors = {}; },
                defaults(v) { Object.assign(initial, v); },
                reset() { Object.assign(this, initial); },
                put(url, options) { this.processing = true; inertia.put(url, options, { ...this }); },
            });
            inertia.form = form;
            return form;
        },
    };
});

const DEVICES = [{ id: 1, name: 'Door' }, { id: 2, name: 'Warehouse' }];
const user = (id, over = {}) => ({
    id, enroll_number: String(id), name: `Person ${id}`, display_name: null, shown_name: `Person ${id}`, card_number: `10${id}`, enabled: true, device_id: 1, device_name: 'Door', ...over,
});
const none = { device_id: null, q: null };
const baseProps = (over = {}) => ({
    users: { data: [user(7, { name: 'Jane Cruz', shown_name: 'Jane Cruz', card_number: '0004521873' }), user(12, { name: '', shown_name: '', card_number: null, enabled: false })], current_page: 1, last_page: 1, per_page: 50, total: 2, prev_url: null, next_url: null },
    filters: { ...none },
    options: { devices: DEVICES },
    problem: null,
    sdkRegistered: true,
    errors: {},
    ...over,
});
async function mountPage(over = {}) {
    const w = mount(Users, { props: baseProps(over), attachTo: document.body });
    await flushPromises();
    return w;
}
const field = (w, label) => w.find(`#${CSS.escape(w.findAll('label').find((l) => l.text() === label).attributes('for'))}`);
const button = (w, text) => w.findAll('button').find((b) => b.text().startsWith(text));
const fieldError = (w, label) => field(w, label).element.closest('.field').querySelector('.err');
const status = (w) => w.find('.thead [role=status]').text();
beforeEach(() => {
    inertia.get.mockReset();
    inertia.put.mockReset();
});

describe('users utils', () => {
    it('avatar: first code point uppercased, astral letters whole, fallback to the enroll number', () => {
        expect(avatarInitial({ shown_name: 'jane cruz', enroll_number: '7' })).toBe('J');
        expect(avatarInitial({ shown_name: '\u{20BB7}野 Taro', enroll_number: '7' })).toBe('\u{20BB7}');
        expect(avatarInitial({ shown_name: '李小龍', enroll_number: '7' })).toBe('李');
        expect(avatarInitial({ shown_name: '', enroll_number: '12' })).toBe('1');
        expect(avatarInitial({ shown_name: '  ', enroll_number: 'A9' })).toBe('A');
    });
    it('names and the Edit accessible name stay unique per person and device', () => {
        expect(personName({ shown_name: '' })).toBe('Unnamed');
        expect(editLabel({ shown_name: 'Jane Cruz', enroll_number: '7', device_name: 'Door' })).toBe('Edit Jane Cruz, #7, on Door');
        expect(editLabel({ shown_name: '', enroll_number: '7', device_name: 'Door' })).toBe('Edit Unnamed, #7, on Door');
        const a = editLabel({ shown_name: 'Jane Cruz', enroll_number: '7', device_name: 'Door' });
        const b = editLabel({ shown_name: 'Jane Cruz', enroll_number: '40', device_name: 'Door' });
        expect(a).not.toBe(b);
    });
    it('device stored name only when it differs; empty and all-zero cards read as none; digits filter', () => {
        expect(deviceStoredName({ display_name: 'Maria Concepcion', name: 'Maria Co' })).toBe('Maria Co');
        expect(deviceStoredName({ display_name: 'Maria', name: 'Maria' })).toBeNull();
        expect(deviceStoredName({ display_name: null, name: 'Maria' })).toBeNull();
        expect(cardText({ card_number: '0004521873' })).toBe('0004521873');
        expect(cardText({ card_number: '0000000000' })).toBeNull();
        expect(cardText({ card_number: null })).toBeNull();
        expect(digitsOnly('12 34-ab٣4 5678901')).toBe('1234456789');
        expect(digitsOnly(null)).toBe('');
    });
    it('sub line uses the filtered total, singular, and only "0 users." when empty; status line and caption; filters', () => {
        expect(subLine(124)).toBe('124 users. Edit a card number to write it to the device.');
        expect(subLine(1)).toBe('1 user. Edit a card number to write it to the device.');
        expect(subLine(0)).toBe('0 users.');
        expect(statusLine({ total: 51, current: 2, last: 2, applied: false })).toBe('51 users, page 2 of 2.');
        expect(statusLine({ total: 1, current: 1, last: 1, applied: true })).toBe('1 user, page 1 of 1.');
        expect(statusLine({ total: 0, current: 1, last: 1, applied: true })).toBe('No users match these filters.');
        expect(statusLine({ total: 0, current: 1, last: 1, applied: false })).toBe('No users yet.');
        expect(tableCaption({ total: 2, current: 1, last: 1, applied: true })).toBe('Users, ordered by device then enroll number. Page 1 of 1, 2 users, filters applied.');
        expect(cleanQuery({ device_id: '3', q: '  ', foo: 'x' })).toEqual({ device_id: '3' });
        expect(cleanQuery({ device_id: '', q: ' jane ' })).toEqual({ q: 'jane' });
        expect(hasFilters({ device_id: null, q: '0' })).toBe(true);
        expect(readErrors({ filters: { q: 'Search text can be up to 100 characters.' }, user: { name: 'x' } })).toEqual({ q: 'Search text can be up to 100 characters.' });
        expect(readErrors({ q: ['flat'] })).toEqual({ q: 'flat' });
        expect(readErrors({ user: { name: 'nope', card_number: 'nope' } })).toEqual({});
        expect(firstInvalidKey({ q: 'a', device_id: 'b' })).toBe('device_id');
    });
});

describe('FormField digits and readonly', () => {
    it('input event filters to digits and caps at maxlength (typed, IME end, drag and drop)', async () => {
        const w = mount(FormField, { props: { label: 'Card', digits: true, maxlength: 10, modelValue: '' } });
        const input = w.find('input');
        input.element.value = '12 ab٣4 5678901';
        await input.trigger('input');
        expect(input.element.value).toBe('1245678901');
        expect(w.emitted('update:modelValue').at(-1)).toEqual(['1245678901']);
        input.element.value = '٣٤x';
        await input.trigger('compositionend');
        expect(input.element.value).toBe('');
    });
    it('paste strips non-digits from the clipboard text before maxlength can cut it', async () => {
        const w = mount(FormField, { props: { label: 'Card', digits: true, maxlength: 10, modelValue: '' } });
        const input = w.find('input');
        input.element.focus();
        await input.trigger('paste', { clipboardData: { getData: () => '12 34 56 78 90 12' } });
        expect(input.element.value).toBe('1234567890');
        expect(w.emitted('update:modelValue').at(-1)).toEqual(['1234567890']);
    });
    it('readonly stays focusable and is exposed as the readonly attribute', () => {
        const w = mount(FormField, { props: { label: 'Name', readonly: true, modelValue: 'x' } });
        expect(w.find('input').attributes('readonly')).toBeDefined();
        expect(w.find('input').attributes('disabled')).toBeUndefined();
    });
});

describe('Users page: structure', () => {
    it('h1, filtered-total sub line, labelled form, list heading h2, caption, scoped headers, named region, Edit names, no other tab stops', async () => {
        const w = await mountPage();
        expect(w.find('h1').text()).toBe('Users');
        expect(w.find('.sub').text()).toBe('2 users. Edit a card number to write it to the device.');
        expect(document.getElementById(w.find('form').attributes('aria-labelledby')).textContent).toBe('Filter users');
        expect(field(w, 'Device').findAll('option').map((o) => o.text())).toEqual(['All devices', 'Door', 'Warehouse']);
        expect(field(w, 'Search').attributes('placeholder')).toBe('Name, enroll no. or card no.');
        expect(field(w, 'Search').attributes('maxlength')).toBeUndefined();
        expect(w.find('h2#' + CSS.escape(w.find('[role=region]').attributes('aria-labelledby'))).text()).toBe('User list');
        expect(w.find('[role=region]').attributes('tabindex')).toBe('0');
        expect(w.find('caption').text()).toBe('Users, ordered by device then enroll number. Page 1 of 1, 2 users.');
        expect(w.findAll('thead th').map((t) => t.text())).toEqual(['Employee', 'Card no.', 'Device', 'Status', 'Actions']);
        expect(w.findAll('thead th').every((t) => t.attributes('scope') === 'col')).toBe(true);
        expect(w.findAll('tbody button').map((b) => b.attributes('aria-label'))).toEqual(['Edit Jane Cruz, #7, on Door', 'Edit Unnamed, #12, on Door']);
        expect(w.findAll('tbody button').map((b) => b.text())).toEqual(['Edit', 'Edit']);
        expect(w.find('tbody [tabindex], tbody a').exists()).toBe(false);
    });
    it('rows: avatar decorative, name, #enroll, empty card as dash plus None, pills with text and icon (Disabled is neutral)', async () => {
        const w = await mountPage();
        const [jane, unnamed] = w.findAll('tbody tr');
        expect(jane.find('.av').attributes('aria-hidden')).toBe('true');
        expect(jane.find('.av').text()).toBe('J');
        expect(jane.find('.nm').text()).toBe('Jane Cruz');
        expect(jane.find('.en').text()).toBe('#7');
        expect(jane.find('.cardno').text()).toBe('0004521873');
        expect(jane.find('.pill').text()).toBe('Enabled');
        expect(jane.find('.pill').classes()).toContain('good');
        expect(jane.find('.pill svg').exists()).toBe(true);
        expect(unnamed.find('.nm').text()).toBe('Unnamed');
        expect(unnamed.find('.av').text()).toBe('1');
        expect(unnamed.find('.cardno .sr-only').text()).toBe('None');
        expect(unnamed.find('.pill').text()).toBe('Disabled');
        expect(unnamed.find('.pill').classes()).not.toContain('bad');
        expect(unnamed.find('.pill').classes()).not.toContain('good');
        expect(unnamed.find('.pill svg').exists()).toBe(true);
    });
    it('"Device stores: NAME" only when display_name differs; hostile text stays text', async () => {
        const hostile = '<b>x</b>' + 'A'.repeat(60);
        const w = await mountPage({ users: { ...baseProps().users, data: [user(1, { name: 'Maria Co', display_name: 'Maria Concepcion', shown_name: 'Maria Concepcion' }), user(2, { name: hostile, shown_name: hostile })], total: 2 } });
        const [a, b] = w.findAll('tbody tr');
        expect(a.find('.ds').text()).toBe('Device stores: Maria Co');
        expect(b.find('.ds').exists()).toBe(false);
        expect(b.find('.nm').text()).toBe(hostile);
        expect(b.find('.nm b').exists()).toBe(false);
    });
    it('SDK banner only with a problem, and Edit stays enabled', async () => {
        expect((await mountPage()).find('.banner').exists()).toBe(false);
        const w = await mountPage({ problem: 'ZKTeco SDK is not registered on this PC.' });
        expect(w.find('.banner').text()).toContain('SDK not ready');
        expect(w.find('tbody button').attributes('aria-disabled')).toBeUndefined();
    });
});

describe('Users page: filters and empty states', () => {
    it('Filter makes one GET visit with trimmed values, empty keys stripped and the Inertia options; typing alone visits nothing', async () => {
        const w = await mountPage();
        await field(w, 'Device').setValue('2');
        await field(w, 'Search').setValue('  jane  ');
        expect(inertia.get).not.toHaveBeenCalled();
        expect(button(w, 'Reset')).toBeUndefined();
        await w.find('form').trigger('submit');
        const [url, data, options] = inertia.get.mock.calls[0];
        expect([url, data]).toEqual(['/users', { device_id: '2', q: 'jane' }]);
        expect(options).toMatchObject({ preserveState: true, replace: true, preserveScroll: true });
        expect(button(w, 'Filtering').attributes('aria-busy')).toBe('true');
        await w.find('form').trigger('submit');
        expect(inertia.get).toHaveBeenCalledTimes(1);
        options.onFinish();
        await nextTick();
        expect(button(w, 'Filter').attributes('aria-busy')).toBeUndefined();
    });
    it('whitespace-only search adds no q', async () => {
        const w = await mountPage();
        await field(w, 'Search').setValue('   ');
        await w.find('form').trigger('submit');
        expect(inertia.get.mock.calls[0][1]).toEqual({});
    });
    it('Reset appears only for applied filters, clears unapplied edits and focuses Device afterwards', async () => {
        const w = await mountPage({ filters: { device_id: '1', q: 'jane' } });
        await field(w, 'Search').setValue('other');
        await button(w, 'Reset').trigger('click');
        expect(field(w, 'Search').element.value).toBe('');
        const [url, data, options] = inertia.get.mock.calls[0];
        expect([url, data]).toEqual(['/users', {}]);
        await w.setProps({ filters: { ...none } });
        options.onFinish();
        await flushPromises();
        expect(button(w, 'Reset')).toBeUndefined();
        expect(document.activeElement).toBe(field(w, 'Device').element);
    });
    it('rebuilds the form from props.filters after a response', async () => {
        const w = await mountPage({ filters: { device_id: '1', q: 'jane' } });
        await field(w, 'Search').setValue('typed');
        await w.setProps({ filters: { device_id: null, q: 'zed' } });
        expect(field(w, 'Search').element.value).toBe('zed');
        expect(field(w, 'Device').element.value).toBe('');
    });
    it('server errors (nested bag) sit under their field, set aria-invalid and focus the first invalid field on mount', async () => {
        const w = await mountPage({ errors: { filters: { device_id: 'Choose a device from the list.', q: 'Search text can be up to 100 characters.' } } });
        expect(fieldError(w, 'Device').textContent).toBe('Choose a device from the list.');
        expect(fieldError(w, 'Search').textContent).toBe('Search text can be up to 100 characters.');
        expect(field(w, 'Device').attributes('aria-invalid')).toBe('true');
        expect(field(w, 'Search').attributes('aria-describedby')).toContain(fieldError(w, 'Search').id);
        expect(document.activeElement).toBe(field(w, 'Device').element);
    });
    it('the user bag never shows under filter fields', async () => {
        const w = await mountPage({ errors: { user: { name: 'Enter a name of up to 60 characters.', card_number: 'bad' } } });
        expect(fieldError(w, 'Search')).toBeNull();
        expect(fieldError(w, 'Device')).toBeNull();
    });
    it('empty states: no users, no matches (with Reset), and no devices at all', async () => {
        const empty = { data: [], current_page: 1, last_page: 1, per_page: 50, total: 0, prev_url: null, next_url: null };
        let w = await mountPage({ users: empty });
        expect(w.find('.sub').text()).toBe('0 users.');
        expect(w.find('.empty h3').text()).toBe('No users yet');
        expect(w.find('.empty p').text()).toBe('Use Pull users on the Devices page.');
        expect(w.find('.empty a').attributes('href')).toBe('/devices');
        w = await mountPage({ users: empty, filters: { device_id: null, q: 'zzz' } });
        expect(w.find('.empty h3').text()).toBe('No users match these filters');
        await w.find('.empty button').trigger('click');
        expect(inertia.get.mock.calls.at(-1).slice(0, 2)).toEqual(['/users', {}]);
        w = await mountPage({ users: empty, options: { devices: [] } });
        expect(w.find('.empty h3').text()).toBe('No devices yet');
        expect(w.find('.empty p').text()).toBe('Add a device on the Devices page.');
    });
    it('sub line shows the filtered total (singular) and every response sets the status line, including "No users yet."', async () => {
        const one = { data: [user(7)], current_page: 1, last_page: 1, per_page: 50, total: 1, prev_url: null, next_url: null };
        const w = await mountPage({ users: one, filters: { device_id: null, q: 'person' } });
        expect(w.find('.sub').text()).toBe('1 user. Edit a card number to write it to the device.');
        expect(status(w)).toBe('');
        const next = { ...one, data: [user(7), user(8)], total: 51, current_page: 2, last_page: 2, prev_url: '/users?q=person' };
        await w.setProps({ users: next });
        await flushPromises();
        expect(status(w)).toBe('51 users, page 2 of 2.');
        await w.setProps({ users: { ...one, data: [], total: 0 }, filters: { device_id: null, q: null } });
        await flushPromises();
        expect(status(w)).toBe('No users yet.');
        await w.setProps({ users: { ...one, data: [], total: 0 }, filters: { device_id: null, q: 'x' } });
        await flushPromises();
        expect(status(w)).toBe('No users match these filters.');
    });
    it('pagination: one named nav with filter-keeping links and "Page X of Y"', async () => {
        const w = await mountPage({ users: { ...baseProps().users, current_page: 2, last_page: 3, total: 120, prev_url: '/users?q=a', next_url: '/users?page=3&q=a' } });
        expect(w.find('nav.pager').attributes('aria-label')).toBe('User pages');
        expect(w.find('.pager .pg').text()).toBe('Page 2 of 3');
        expect(w.findAll('.pager a').map((a) => a.attributes('href'))).toEqual(['/users?q=a', '/users?page=3&q=a']);
    });
});

describe('Users page: Edit dialog', () => {
    const open = async (w, i = 0) => {
        await w.findAll('tbody button')[i].trigger('click');
        await flushPromises();
    };
    const dlg = (w) => w.find('dialog');
    const dfield = (w, label) => w.find(`#${CSS.escape(dlg(w).findAll('label').find((l) => l.text() === label).attributes('for'))}`);

    it('opens from a row: title, subtitle linked by aria-describedby, values from the row, hints and switch note', async () => {
        const w = await mountPage();
        await open(w);
        expect(dlg(w).attributes('open')).toBeDefined();
        expect(dlg(w).find('h2').text()).toBe('Edit user');
        const sub = dlg(w).find('.dlg-sub');
        expect(sub.text()).toBe('#7 on Door');
        expect(dlg(w).attributes('aria-describedby')).toBe(sub.attributes('id'));
        expect(dfield(w, 'Name').element.value).toBe('Jane Cruz');
        expect(dfield(w, 'Name').attributes('maxlength')).toBe('60');
        expect(dfield(w, 'Card number').element.value).toBe('0004521873');
        expect(dfield(w, 'Card number').attributes('inputmode')).toBe('numeric');
        expect(dfield(w, 'Card number').attributes('maxlength')).toBe('10');
        expect(dlg(w).text()).toContain('Older terminals keep only the first 8 characters. The full name is kept in this app.');
        expect(dlg(w).text()).toContain('Leave blank or enter 0 to clear the card');
        const sw = dlg(w).find('input[role=switch]');
        expect(sw.element.checked).toBe(true);
        expect(dlg(w).find('label.sw').text()).toBe('Enabled');
        expect(document.getElementById(sw.attributes('aria-describedby')).textContent).toBe("A disabled user can't punch on the device");
        expect(dlg(w).findAll('button').map((b) => b.text())).toEqual(['Cancel', 'Save to device']);
    });
    it('a second open re-seeds from that row and drops abandoned edits; a disabled person opens with the switch off', async () => {
        const w = await mountPage();
        await open(w);
        await dfield(w, 'Name').setValue('Edited');
        dlg(w).element.close();
        await flushPromises();
        await open(w);
        expect(dfield(w, 'Name').element.value).toBe('Jane Cruz');
        dlg(w).element.close();
        await flushPromises();
        await open(w, 1);
        expect(dfield(w, 'Name').element.value).toBe('');
        expect(dfield(w, 'Card number').element.value).toBe('');
        expect(dlg(w).find('input[role=switch]').element.checked).toBe(false);
    });
    it('Save sends the form values with the user bag, writes "Saving to device…" at once, locks everything, and ignores a second submit', async () => {
        const w = await mountPage();
        await open(w);
        await dfield(w, 'Card number').setValue('99');
        await dlg(w).find('form').trigger('submit');
        expect(inertia.put).toHaveBeenCalledTimes(1);
        const [url, options, snapshot] = inertia.put.mock.calls[0];
        expect(url).toBe('/users/7');
        expect(options).toMatchObject({ errorBag: 'user', preserveScroll: true });
        expect(snapshot).toMatchObject({ name: 'Jane Cruz', card_number: '99', enabled: true });
        await nextTick();
        const save = dlg(w).findAll('button').find((b) => b.text().startsWith('Saving'));
        expect(save.attributes('aria-busy')).toBe('true');
        expect(save.attributes('aria-disabled')).toBe('true');
        expect(dlg(w).findAll('button').find((b) => b.text() === 'Cancel').attributes('aria-disabled')).toBe('true');
        expect(dfield(w, 'Name').attributes('readonly')).toBeDefined();
        expect(dfield(w, 'Card number').attributes('readonly')).toBeDefined();
        expect(dlg(w).find('input[role=switch]').attributes('aria-disabled')).toBe('true');
        expect(w.find('[data-testid=dialog-status]').text()).toBe('Saving to device…');
        expect(w.find('[data-testid=dialog-status]').classes()).toContain('sr-only');
        await dlg(w).find('form').trigger('submit');
        expect(inertia.put).toHaveBeenCalledTimes(1);
        const cancel = new Event('cancel', { cancelable: true });
        dlg(w).element.dispatchEvent(cancel);
        expect(cancel.defaultPrevented).toBe(true);
    });
    it('after about 8 s the status line becomes the visible "Still waiting for the device…"', async () => {
        vi.useFakeTimers();
        const w = await mountPage();
        await open(w);
        await dlg(w).find('form').trigger('submit');
        await vi.advanceTimersByTimeAsync(7900);
        expect(w.find('[data-testid=dialog-status]').text()).toBe('Saving to device…');
        await vi.advanceTimersByTimeAsync(200);
        const line = w.find('[data-testid=dialog-status]');
        expect(line.text()).toBe('Still waiting for the device…');
        expect(line.classes()).not.toContain('sr-only');
        inertia.put.mock.calls[0][1].onFinish();
        await nextTick();
        expect(w.find('[data-testid=dialog-status]').text()).toBe('');
    });
    it('field errors stay inline, keep typed values, focus the first invalid field and unlock', async () => {
        const w = await mountPage();
        await open(w);
        await dfield(w, 'Card number').setValue('42');
        await dlg(w).find('form').trigger('submit');
        inertia.form.errors = { card_number: 'Card 42 is already assigned to another user on this device.' };
        inertia.form.processing = false;
        inertia.put.mock.calls[0][1].onError(inertia.form.errors);
        inertia.put.mock.calls[0][1].onFinish();
        await flushPromises();
        const err = dfield(w, 'Card number').element.closest('.field').querySelector('.err');
        expect(err.textContent).toBe('Card 42 is already assigned to another user on this device.');
        expect(dfield(w, 'Card number').attributes('aria-invalid')).toBe('true');
        expect(dfield(w, 'Card number').attributes('aria-describedby').split(' ')[0]).toBe(err.id);
        expect(document.activeElement).toBe(dfield(w, 'Card number').element);
        expect(dfield(w, 'Card number').element.value).toBe('42');
        expect(dfield(w, 'Card number').attributes('readonly')).toBeUndefined();
        expect(dlg(w).attributes('open')).toBeDefined();
    });
    it('a flash error is a successful visit: the dialog stays open with the values and focus goes to Save', async () => {
        const w = await mountPage();
        await open(w);
        await dfield(w, 'Name').setValue('New name');
        await dlg(w).find('form').trigger('submit');
        inertia.form.processing = false;
        inertia.put.mock.calls[0][1].onSuccess({ props: { flash: { error: 'Device 1.2.3.4:4370 is not reachable.' } } });
        inertia.put.mock.calls[0][1].onFinish();
        await flushPromises();
        expect(dlg(w).attributes('open')).toBeDefined();
        expect(dfield(w, 'Name').element.value).toBe('New name');
        expect(document.activeElement).toBe(dlg(w).findAll('button').find((b) => b.text() === 'Save to device').element);
    });
    it('a success flash closes the dialog and returns focus to that person\'s Edit button', async () => {
        const w = await mountPage();
        await open(w);
        await dlg(w).find('form').trigger('submit');
        inertia.form.processing = false;
        inertia.put.mock.calls[0][1].onSuccess({ props: { flash: { ok: 'Updated #7 on Door.' } } });
        inertia.put.mock.calls[0][1].onFinish();
        await flushPromises();
        expect(dlg(w).attributes('open')).toBeUndefined();
        expect(document.activeElement).toBe(w.findAll('tbody button')[0].element);
    });
    it('if the saved row leaves the list, focus goes to the "User list" heading and the status line announces the new count', async () => {
        vi.useFakeTimers();
        const w = await mountPage({ filters: { device_id: null, q: '4521873' } });
        await open(w);
        await dlg(w).find('form').trigger('submit');
        inertia.form.processing = false;
        await w.setProps({ users: { ...baseProps().users, data: [], total: 0 } }); // the response: the card no longer matches
        inertia.put.mock.calls[0][1].onSuccess({ props: { flash: { ok: 'Updated #7 on Door.' } } });
        inertia.put.mock.calls[0][1].onFinish();
        await vi.advanceTimersByTimeAsync(20);
        expect(dlg(w).attributes('open')).toBeUndefined();
        expect(document.activeElement).toBe(w.find('h2[tabindex="-1"]').element);
        expect(status(w)).toBe('No users match these filters.');
    });
    it('a save that keeps the row does not touch the status line or the typed filters', async () => {
        vi.useFakeTimers();
        const w = await mountPage();
        await field(w, 'Search').setValue('typing');
        await open(w);
        await dlg(w).find('form').trigger('submit');
        await w.setProps({ users: { ...baseProps().users } });
        await vi.advanceTimersByTimeAsync(20);
        expect(status(w)).toBe('');
        expect(field(w, 'Search').element.value).toBe('typing');
    });
    it('a filter error on the page does not steal focus from an open dialog', async () => {
        const w = await mountPage();
        await open(w);
        const before = document.activeElement;
        await w.setProps({ errors: { filters: { q: 'Search text can be up to 100 characters.' } } });
        await flushPromises();
        expect(document.activeElement).toBe(before);
    });
    it('Cancel closes without a request', async () => {
        const w = await mountPage();
        await open(w);
        await dlg(w).findAll('button').find((b) => b.text() === 'Cancel').trigger('click');
        await flushPromises();
        expect(inertia.put).not.toHaveBeenCalled();
        expect(dlg(w).attributes('open')).toBeUndefined();
    });
});
