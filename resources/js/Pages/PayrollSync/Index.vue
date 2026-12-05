<script setup>
import { computed, nextTick, ref, useId } from 'vue';
import { Head, Link, router } from '@inertiajs/vue3';
import Button from '../../Components/Button.vue';
import Card from '../../Components/Card.vue';
import FormField from '../../Components/FormField.vue';
import Icon from '../../Components/Icon.vue';
import RelativeTime from '../../Components/RelativeTime.vue';
import StatCard from '../../Components/StatCard.vue';
import StatusPill from '../../Components/StatusPill.vue';
import { usePushRange } from '../../Composables/usePushRange';
import { useNow } from '../../Composables/useNow';
import { useWindowRefresh } from '../../Composables/useWindowRefresh';
import { pluralize, retryText } from '../../utils/time';

/**
 * Payroll Sync: when the last push ran, how many records are unsent, and a manual push by date range.
 * The only push action is `window.hierSync.pushRange` (Electron); without the bridge the form is replaced by a
 * sentence. The password never reaches this page. Settings owns the push settings.
 */
const props = defineProps({
    interval: { type: Number, default: 2 },
    push: { type: Object, default: () => ({ enabled: false, configured: false }) },
    last: { type: Object, default: () => ({ at: null, ok: null, message: null, nextAttemptAt: null }) },
    unsent: { type: Number, default: 0 },
    waitingForSerial: { type: Number, default: 0 },
});

// Props that this page shows; the window-focus refresh and the reload after a push ask for exactly these.
const PAGE_PROPS = ['last', 'unsent', 'waitingForSerial', 'push', 'interval'];

const bridge = typeof window !== 'undefined' && typeof window.hierSync?.pushRange === 'function' ? window.hierSync : null;
const now = useNow();
const uid = useId();
const ids = { head: `${uid}-range-h`, hint: `${uid}-range-hint`, err: `${uid}-range-err` };

const from = ref('');
const to = ref('');
const fromField = ref(null);
const toField = ref(null);

const range = usePushRange({
    bridge,
    reload: () => router.reload({ only: PAGE_PROPS, preserveScroll: true }),
});
const { pushing, error } = range;

useWindowRefresh({ only: PAGE_PROPS, skip: () => pushing.value });

const invalid = (key) => !!error.value?.invalid.includes(key);
const describedby = computed(() => (error.value ? `${ids.hint} ${ids.err}` : ids.hint));

async function submit() {
    const outcome = await range.submit({
        from: from.value,
        to: to.value,
        badFrom: fromField.value?.badInput() ?? false,
        badTo: toField.value?.badInput() ?? false,
    });
    if (outcome === 'invalid') {
        await nextTick();
        (error.value?.focus === 'to' ? toField : fromField).value?.focus();
    }
}

// ---------------------------------------------------------------- header, strip and notes
const minutesText = computed(() => (props.interval === 1 ? '1 minute' : `${props.interval} minutes`));
const result = computed(() => {
    if (props.last.ok === true) return { variant: 'good', icon: 'check', text: 'OK' };
    if (props.last.ok === false) return { variant: 'bad', icon: 'xc', text: 'Failed' };
    return { variant: 'neutral', icon: 'info', text: 'Not run yet' };
});
const resultNote = computed(() => {
    if (props.last.ok === null) return null;
    const ok = props.last.ok === true;
    const text = props.last.message || (ok ? '' : 'The last push failed.');
    const retry = !ok && props.last.nextAttemptAt ? `${retryText(props.last.nextAttemptAt, now.value)} No record is lost; they stay queued in order.` : '';
    if (!text && !retry) return null;
    return { ok, text, retry };
});
const serialText = computed(() => (props.waitingForSerial === 1
    ? `${pluralize(1, 'record')} is waiting because its device has no serial number yet.`
    : `${pluralize(props.waitingForSerial, 'record')} are waiting because their device has no serial number yet.`));
const hasNotes = computed(() => !props.push.configured || !!resultNote.value || props.waitingForSerial > 0);
</script>

<template>
    <Head title="Payroll Sync - Hier Sync Local" />

    <header class="head">
        <div>
            <h1 id="page-title" tabindex="-1">Payroll Sync</h1>
            <p class="sub">
                <template v-if="push.enabled && push.configured">Sends today's attendance logs (and any unsent older ones) to Hier Payroll automatically every {{ minutesText }}.</template>
                <template v-else-if="push.enabled">Automatic push is not set up.</template>
                <template v-else>Automatic push is off. <Link href="/settings">Open Settings</Link> to turn it on.</template>
            </p>
        </div>
    </header>

    <section aria-labelledby="h-sum">
        <h2 id="h-sum" class="sr-only">Summary</h2>
        <ul class="stats three">
            <StatCard label="Last push"><RelativeTime :iso="last.at" context="Last push" /></StatCard>
            <StatCard label="Unsent records" :value="unsent" />
            <StatCard label="Last result"><StatusPill :variant="result.variant" :icon="result.icon">{{ result.text }}</StatusPill></StatCard>
        </ul>
    </section>

    <div v-if="hasNotes" class="notes" data-testid="notes">
        <div v-if="!push.configured" class="msgbox warn" data-testid="note-not-set-up">
            <Icon name="alert" />
            <span class="mt">Push to Hier Payroll is not set up yet. Add the website URL and credentials in Settings, then turn it on.</span>
            <Link href="/settings" class="btn sm">Open Settings</Link>
        </div>
        <div v-if="resultNote" class="msgbox" :class="resultNote.ok ? 'good' : 'bad'" data-testid="note-result">
            <Icon :name="resultNote.ok ? 'check' : 'xc'" />
            <span class="mt">
                <template v-if="resultNote.text"><b>Last result:</b> {{ resultNote.text }}</template>
                <span v-if="resultNote.retry" class="more">{{ resultNote.retry }}</span>
            </span>
        </div>
        <div v-if="waitingForSerial > 0" class="msgbox warn" data-testid="note-serial">
            <Icon name="alert" />
            <span class="mt">{{ serialText }} Open Devices and press <b>Test</b> on the device to read it.</span>
            <Link href="/devices" class="btn sm">Open Devices</Link>
        </div>
    </div>

    <Card as="section" class="rcard pstack" :aria-labelledby="ids.head">
        <div class="card-head">
            <h2 :id="ids.head">Push by date range</h2>
            <p v-if="bridge" :id="ids.hint">Sends all logs punched between these dates (inclusive), including ones already sent. Leave one empty for no limit.</p>
        </div>
        <div v-if="bridge" class="rbody">
            <form class="range" novalidate :aria-labelledby="ids.head" @submit.prevent="submit" @input="range.clearError" @change="range.clearError">
                <FormField ref="fromField" v-model="from" label="From" type="date" name="from" :invalid="invalid('from')" :describedby="describedby" />
                <FormField ref="toField" v-model="to" label="To" type="date" name="to" :invalid="invalid('to')" :describedby="describedby" />
                <Button type="submit" variant="primary" icon="sync" :busy="pushing">{{ pushing ? 'Sending…' : 'Push range' }}</Button>
            </form>
            <p v-if="error" :id="ids.err" class="err" data-testid="range-error"><Icon name="alert" /><span>{{ error.message }}</span></p>
        </div>
        <p v-else class="note lg" data-testid="bridge-missing"><Icon name="info" /><span>Open this page in the Hier Sync Local desktop app to push logs.</span></p>
    </Card>
</template>
