<script setup>
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue';
import { Head, useForm } from '@inertiajs/vue3';
import Button from '../../Components/Button.vue';
import Card from '../../Components/Card.vue';
import FormField from '../../Components/FormField.vue';
import Icon from '../../Components/Icon.vue';
import StatusPill from '../../Components/StatusPill.vue';
import Switch from '../../Components/Switch.vue';
import { useToasts } from '../../Composables/useToasts';

/**
 * Settings: two independent cards (Payroll push, Device auto-sync), each with its own form, Save button and Inertia
 * error bag (`payroll`, `autoSync`). The payroll password never enters the form data, the request or Inertia's
 * history: it is a plain ref that goes only to Electron (`window.hierSync.setPassword`), and Electron is asked first.
 * Messages for validation errors come from the server; nothing is hard-coded here.
 */
const props = defineProps({
    payroll: { type: Object, required: true },
    autoSync: { type: Object, required: true },
});

const TURNED_OFF = 'Push to Hier Payroll is turned off.';
const DEFAULT_INTERVAL = 2;

const toasts = useToasts();
const bridge = typeof window !== 'undefined' && window.hierSync ? window.hierSync : null;
const uid = useId();
const ids = {
    pushHead: `${uid}-push-h`,
    pushDesc: `${uid}-push-d`,
    autoHead: `${uid}-auto-h`,
    autoDesc: `${uid}-auto-d`,
    pill: `${uid}-pill`,
    pwHelp: `${uid}-pw-help`,
    noPw: `${uid}-nopw`,
    pwNote: `${uid}-pw-note`,
};

const payrollForm = useForm({
    enabled: props.payroll.enabled,
    url: props.payroll.url,
    interval: props.payroll.interval,
    username: props.payroll.username,
});
const autoForm = useForm({ enabled: props.autoSync.enabled, minutes: props.autoSync.minutes });
// The password is deliberately NOT part of useForm: it must not reach the request body or Inertia history state.
const password = ref('');
const pwState = ref(null); // null = not known yet, true = saved, false = none
const busy = ref(null); // 'save' | 'auto' | 'test' | 'remove': one action at a time across both cards
const warnShown = ref(false);
const warnPassword = ref(false);

const urlField = ref(null);
const intervalField = ref(null);
const usernameField = ref(null);
const minutesField = ref(null);
const pwField = ref(null);
const fieldRefs = { url: urlField, interval: intervalField, username: usernameField };

const blockedBy = (name) => !!busy.value && busy.value !== name;

// ---------------------------------------------------------------- unsaved changes (payroll card only)
const intervalValue = (v) => (v === '' || v === null || v === undefined ? DEFAULT_INTERVAL : Number(v));
const unsaved = computed(() => payrollForm.enabled !== props.payroll.enabled
    || payrollForm.url !== props.payroll.url
    || intervalValue(payrollForm.interval) !== props.payroll.interval
    || String(payrollForm.username ?? '').trim() !== props.payroll.username
    || password.value !== '');
watch(unsaved, (now) => {
    if (!now) {
        warnShown.value = false;
        warnPassword.value = false;
    }
});

// ---------------------------------------------------------------- password state
async function refreshPassword() {
    if (!bridge) return;
    try {
        pwState.value = (await bridge.hasPassword()) === true;
    } catch {
        pwState.value = false; // an untrusted origin or a failing bridge reads as "no password"
    }
}
onMounted(refreshPassword);

const showNoPassword = computed(() => !!bridge && pwState.value === false && payrollForm.enabled);
const passwordDescribedby = computed(() => [
    pwState.value !== null ? ids.pill : null,
    ids.pwHelp,
    showNoPassword.value ? ids.noPw : null,
    ids.pwNote,
].filter(Boolean).join(' '));

// ---------------------------------------------------------------- helpers
async function focusFirstInvalid(form, order) {
    await nextTick();
    const first = order.find((k) => form.errors[k]);
    if (first) fieldRefs[first]?.value?.focus();
    else if (form.errors.minutes) minutesField.value?.focus();
}
function reportStrayErrors(form, known) {
    // An error on a key without a field (for example `enabled` for a garbage value) would otherwise be invisible.
    const stray = Object.keys(form.errors).find((k) => !known.includes(k));
    if (stray) toasts.error(form.errors[stray]);
}
const resetTo = (form, values) => {
    form.defaults(values);
    form.reset();
    form.clearErrors();
};

// ---------------------------------------------------------------- Save settings (payroll card)
async function savePayroll() {
    if (busy.value) return; // Enter on an aria-disabled submit button still submits a form
    busy.value = 'save';
    let stored = false;
    if (bridge && password.value !== '') {
        let result;
        try {
            result = await bridge.setPassword(password.value);
        } catch {
            result = { ok: false, message: 'Could not save the password. The desktop app did not respond.' };
        }
        if (!result || !result.ok) {
            toasts.error(result?.message || 'Could not save the password.');
            busy.value = null;
            await nextTick();
            pwField.value?.focus();
            return;
        }
        password.value = '';
        stored = true;
        refreshPassword();
    }
    payrollForm.clearErrors();
    payrollForm.post('/payroll-sync', {
        errorBag: 'payroll',
        preserveScroll: true,
        preserveState: true,
        onSuccess: (page) => {
            const saved = page?.props?.payroll ?? props.payroll;
            warnShown.value = false;
            warnPassword.value = false;
            resetTo(payrollForm, { enabled: saved.enabled, url: saved.url, interval: saved.interval, username: saved.username });
        },
        onError: () => {
            if (stored) toasts.info('Password saved. Other settings were not saved yet.');
            reportStrayErrors(payrollForm, ['url', 'interval', 'username']);
            focusFirstInvalid(payrollForm, ['url', 'interval', 'username']);
        },
        onFinish: () => { busy.value = null; },
    });
}

// ---------------------------------------------------------------- Test connection
async function testConnection() {
    if (busy.value) return;
    warnShown.value = unsaved.value;
    warnPassword.value = unsaved.value && password.value !== '';
    busy.value = 'test';
    try {
        const result = await bridge.testConnection();
        const message = result?.message || (result?.ok ? 'Connection OK.' : 'The connection test failed.');
        if (result?.ok) toasts.success(message);
        else if (message === TURNED_OFF) toasts.info(message);
        else toasts.error(message);
    } catch (e) {
        toasts.error(e?.message || 'The connection test failed.');
    } finally {
        busy.value = null;
    }
}

// ---------------------------------------------------------------- Remove password
async function removePassword() {
    if (busy.value) return;
    busy.value = 'remove';
    try {
        const result = await bridge.clearPassword();
        if (result && result.ok === false) throw new Error('not removed');
        await refreshPassword();
        toasts.success('Password removed. Pushes stop until you set a new one.');
        if (pwState.value !== true) {
            // The Remove button hides itself: keep focus inside the form, on the password field.
            await nextTick();
            pwField.value?.focus();
        }
    } catch {
        toasts.error('Could not remove the password.');
    } finally {
        busy.value = null;
    }
}

// ---------------------------------------------------------------- Save auto-sync settings
function saveAuto() {
    if (busy.value) return;
    busy.value = 'auto';
    autoForm.clearErrors();
    autoForm.post('/auto-sync', {
        errorBag: 'autoSync',
        preserveScroll: true,
        preserveState: true,
        onSuccess: (page) => {
            const saved = page?.props?.autoSync ?? props.autoSync;
            resetTo(autoForm, { enabled: saved.enabled, minutes: saved.minutes });
        },
        onError: () => {
            reportStrayErrors(autoForm, ['minutes']);
            focusFirstInvalid(autoForm, []);
        },
        onFinish: () => { busy.value = null; },
    });
}
</script>

<template>
    <Head title="Settings - Hier Sync Local" />

    <header class="head">
        <div>
            <h1 id="page-title" tabindex="-1">Settings</h1>
            <p class="sub">Connection to Hier Payroll and how often devices are synced.</p>
        </div>
    </header>

    <div class="sstack">
        <Card class="sc">
            <form novalidate :aria-labelledby="ids.pushHead" @submit.prevent="savePayroll">
                <div class="card-head"><h2 :id="ids.pushHead">Payroll push</h2></div>

                <div class="swrow">
                    <Switch v-model="payrollForm.enabled" label="Push to Hier Payroll" show-label :describedby="ids.pushDesc" :blocked="!!busy" />
                    <p :id="ids.pushDesc" class="desc">When on, today's logs and any unsent older logs are sent on the interval below while the app is running.</p>
                </div>

                <div class="fgrid">
                    <FormField
                        ref="urlField" v-model="payrollForm.url" label="Website URL" name="url" :type="payroll.httpAllowed ? 'text' : 'url'"
                        placeholder="https://your-company.hierpayroll.com" hint="Required when push is on" :required="payrollForm.enabled" :error="payrollForm.errors.url"
                    />
                    <FormField
                        ref="intervalField" v-model="payrollForm.interval" label="Auto push interval (minutes)" name="interval" type="number"
                        min="1" max="60" step="1" inputmode="numeric" hint="1 to 60" :error="payrollForm.errors.interval"
                    />
                </div>

                <div class="fgrid two">
                    <FormField
                        ref="usernameField" v-model="payrollForm.username" label="Username" name="username"
                        hint="Required when push is on" :required="payrollForm.enabled" :error="payrollForm.errors.username"
                    />
                    <FormField
                        v-if="bridge" ref="pwField" v-model="password" label="Password" type="password" autocomplete="new-password" maxlength="512"
                        placeholder="Leave empty to keep the saved password" :describedby="passwordDescribedby"
                    >
                        <template #side>
                            <StatusPill v-if="pwState === true" :id="ids.pill" variant="good" icon="check">Password saved</StatusPill>
                            <StatusPill v-else-if="pwState === false" :id="ids.pill" variant="warn" icon="alert">No password</StatusPill>
                        </template>
                        <template #after>
                            <span :id="ids.pwHelp" class="sr-only">Leave empty to keep the saved password.</span>
                            <p v-if="showNoPassword" :id="ids.noPw" class="nopw"><Icon name="alert" /><span>No password is saved, so pushes will be skipped.</span></p>
                        </template>
                    </FormField>
                    <p v-else class="note" data-testid="bridge-missing"><Icon name="info" /><span>Open this page in the Hier Sync Local desktop app to set the password and test the connection.</span></p>
                </div>

                <p v-if="bridge" :id="ids.pwNote" class="note"><Icon name="lock" /><span>Stored encrypted on this PC only (Windows protected storage). Never saved in the database or the logs.</span></p>

                <div class="sactions">
                    <Button type="submit" variant="primary" icon="check" :busy="busy === 'save'" :blocked="blockedBy('save')">{{ busy === 'save' ? 'Saving…' : 'Save settings' }}</Button>
                    <template v-if="bridge">
                        <Button icon="plug" :busy="busy === 'test'" :blocked="blockedBy('test')" @click="testConnection">{{ busy === 'test' ? 'Testing…' : 'Test connection' }}</Button>
                        <Button v-if="pwState === true" variant="danger-outline" icon="trash" :busy="busy === 'remove'" :blocked="blockedBy('remove')" @click="removePassword">{{ busy === 'remove' ? 'Removing…' : 'Remove password' }}</Button>
                    </template>
                    <!-- Polite status: only "Testing..." and the unsaved warning. The Test result is announced by its toast alone. -->
                    <div class="actstat" role="status" aria-atomic="false">
                        <p v-if="warnShown" class="w">
                            <Icon name="alert" />
                            <span>You have unsaved changes. Testing the saved settings.<span v-if="warnPassword" class="line">The password you typed is not used until you save.</span></span>
                        </p>
                        <p v-if="busy === 'test'" class="t"><Icon name="info" /><span>Testing…</span></p>
                    </div>
                </div>
            </form>
        </Card>

        <Card class="sc">
            <form novalidate :aria-labelledby="ids.autoHead" @submit.prevent="saveAuto">
                <div class="card-head"><h2 :id="ids.autoHead">Device auto-sync</h2></div>
                <div class="split">
                    <div class="swrow">
                        <Switch v-model="autoForm.enabled" label="Device auto-sync" show-label :describedby="ids.autoDesc" :blocked="!!busy" />
                        <p :id="ids.autoDesc" class="desc">Pulls new logs from the devices in the background while the app is open.</p>
                    </div>
                    <FormField
                        ref="minutesField" v-model="autoForm.minutes" label="Every (min. 5 minutes)" name="minutes" type="number"
                        min="5" max="1440" step="1" inputmode="numeric" :error="autoForm.errors.minutes"
                    />
                </div>
                <div class="sactions">
                    <Button type="submit" variant="primary" icon="check" :busy="busy === 'auto'" :blocked="blockedBy('auto')">{{ busy === 'auto' ? 'Saving…' : 'Save auto-sync settings' }}</Button>
                </div>
            </form>
        </Card>
    </div>
</template>
