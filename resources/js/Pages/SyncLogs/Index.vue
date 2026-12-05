<script setup>
import { computed, nextTick, onMounted, reactive, ref, useId, watch } from 'vue';
import { Head, router } from '@inertiajs/vue3';
import Button from '../../Components/Button.vue';
import Card from '../../Components/Card.vue';
import EmptyState from '../../Components/EmptyState.vue';
import FormField from '../../Components/FormField.vue';
import Icon from '../../Components/Icon.vue';
import Pagination from '../../Components/Pagination.vue';
import SelectField from '../../Components/SelectField.vue';
import StatCard from '../../Components/StatCard.vue';
import SyncLogTable from '../../Components/SyncLogTable.vue';
import {
    cleanQuery, exportHref, FILTER_KEYS, firstInvalidKey, hasFilters, INDEX_URL, PARTIAL_DATE, readErrors, statusLine, tableCaption,
} from '../../utils/syncLogs';

/**
 * Sync logs: filter form (applied with the Filter button, never on change), results table and pagination.
 * Filtering is an Inertia GET visit that keeps this component (preserveState) and replaces the history entry.
 * The form is rebuilt from `props.filters` after every response, so Back/Forward and the server's own corrections
 * always win. Server errors arrive nested under the `filters` bag; the bad raw value is never echoed.
 */
const props = defineProps({
    logs: { type: Object, required: true },
    filters: { type: Object, default: () => ({}) },
    options: { type: Object, default: () => ({ devices: [], types: [], levels: [] }) },
    retention: { type: Number, default: 30 },
    stats: { type: Object, default: () => ({ errors24h: 0, pushed24h: 0 }) },
    errors: { type: Object, default: () => ({}) },
});

const uid = useId();
const ids = { filters: `${uid}-filters-h`, entries: `${uid}-entries-h` };

const blankForm = () => Object.fromEntries(FILTER_KEYS.map((k) => [k, '']));
const fromProps = () => Object.fromEntries(FILTER_KEYS.map((k) => [k, props.filters?.[k] == null ? '' : String(props.filters[k])]));
const form = reactive(fromProps());
const busy = ref(false);
const clientErrors = ref({}); // half-typed dates
const fields = Object.fromEntries(FILTER_KEYS.map((k) => [k, ref(null)]));
const entriesHeading = ref(null);
const status = ref('');
let focusHeadingNext = false;

const deviceOptions = computed(() => (props.options.devices ?? []).map((d) => ({ value: d.id, label: d.name })));
const applied = computed(() => hasFilters(props.filters));
const serverErrors = computed(() => readErrors(props.errors));
const errorOf = (k) => clientErrors.value[k] ?? serverErrors.value[k];
const total = computed(() => props.logs.total ?? 0);
const rows = computed(() => props.logs.data ?? []);
const current = computed(() => props.logs.current_page ?? 1);
const last = computed(() => props.logs.last_page ?? 1);
const href = computed(() => exportHref(props.filters));
const caption = computed(() => tableCaption({ total: total.value, current: current.value, last: last.value, applied: applied.value }));

const focusField = (k) => fields[k]?.value?.focus();
async function focusFirstInvalid() {
    await nextTick();
    const k = firstInvalidKey({ ...serverErrors.value, ...clientErrors.value });
    if (k) focusField(k);
    return !!k;
}

// An edit takes its half-typed-date message away; the server message stays until the next visit.
watch(form, () => { clientErrors.value = {}; });

// Every response: rebuild the form from the applied filters, announce the result once, and move focus when asked.
watch(() => props.filters, () => {
    Object.assign(form, fromProps());
    clientErrors.value = {};
});
watch(() => props.logs, async () => {
    // Inertia keeps an unchanged `filters` object as is, so a page change rebuilds the form here too (drops unapplied edits).
    Object.assign(form, fromProps());
    clientErrors.value = {};
    const text = statusLine({ total: total.value, current: current.value, last: last.value, applied: applied.value });
    status.value = '';
    await nextTick();
    status.value = text;
    if (focusHeadingNext) {
        focusHeadingNext = false;
        window.scrollTo(0, 0);
        entriesHeading.value?.focus();
    }
});
watch(() => props.errors, () => { focusFirstInvalid(); });

// A bad filter in a typed URL: the server already corrected the URL and sent the messages; focus the first bad field.
onMounted(() => { focusFirstInvalid(); });

function visit(data, onFinish) {
    busy.value = true;
    focusHeadingNext = false;
    router.get(INDEX_URL, cleanQuery(data), {
        preserveState: true,
        replace: true,
        preserveScroll: true,
        onFinish: () => {
            busy.value = false;
            onFinish?.();
        },
    });
}

function submit() {
    if (busy.value) return; // Enter in a field submits the form even while the button is aria-disabled
    const errs = {};
    for (const k of ['from', 'to']) {
        if (fields[k].value?.badInput()) errs[k] = PARTIAL_DATE;
    }
    clientErrors.value = errs;
    if (Object.keys(errs).length) {
        focusFirstInvalid();
        return;
    }
    visit(form);
}

function reset() {
    if (busy.value) return;
    Object.assign(form, blankForm());
    clientErrors.value = {};
    // The Reset button disappears with the filters: put focus on the first field so it is never lost.
    visit({}, () => nextTick(() => focusField('device_id')));
}
</script>

<template>
    <Head title="Sync logs - Hier Sync Local" />

    <header class="head">
        <div>
            <h1 id="page-title" tabindex="-1">Sync logs</h1>
            <p class="sub">History of pushes, device syncs, user pulls, tests and setting changes. Entries are kept for {{ retention }} days.</p>
        </div>
        <a class="btn" :href="href" download data-testid="export"><Icon name="down" class="ic" />Export CSV</a>
    </header>

    <section aria-labelledby="h-sum">
        <h2 id="h-sum" class="sr-only">Summary</h2>
        <ul class="stats three">
            <StatCard :label="applied ? 'Matching entries' : 'Entries'" :value="total" />
            <StatCard label="Records pushed (24 h)" :value="stats.pushed24h" />
            <StatCard label="Errors (24 h)" :value="stats.errors24h" />
        </ul>
    </section>

    <Card class="fcard">
        <form novalidate :aria-labelledby="ids.filters" @submit.prevent="submit">
            <h2 :id="ids.filters" class="sr-only">Filter log entries</h2>
            <div class="lfilters">
                <SelectField :ref="(el) => (fields.device_id.value = el)" v-model="form.device_id" label="Device" name="device_id" all-label="All devices" :options="deviceOptions" :error="errorOf('device_id')" />
                <SelectField :ref="(el) => (fields.type.value = el)" v-model="form.type" label="Type" name="type" all-label="All types" :options="options.types" :error="errorOf('type')" />
                <SelectField :ref="(el) => (fields.level.value = el)" v-model="form.level" label="Level" name="level" all-label="All levels" :options="options.levels" :error="errorOf('level')" />
                <FormField :ref="(el) => (fields.from.value = el)" v-model="form.from" label="From" type="date" name="from" :error="errorOf('from')" />
                <FormField :ref="(el) => (fields.to.value = el)" v-model="form.to" label="To" type="date" name="to" :error="errorOf('to')" />
            </div>
            <div class="actions">
                <Button type="submit" variant="primary" icon="filter" :busy="busy">{{ busy ? 'Filtering…' : 'Filter' }}</Button>
                <Button v-if="applied" icon="x" :blocked="busy" @click="reset">Reset</Button>
            </div>
        </form>
    </Card>

    <Card class="tcard">
        <div class="thead">
            <h2 :id="ids.entries" ref="entriesHeading" tabindex="-1">Log entries</h2>
            <p class="sr-only" role="status">{{ status }}</p>
        </div>
        <SyncLogTable v-if="rows.length" :rows="rows" :levels="options.levels" :heading-id="ids.entries" :caption="caption" />
        <EmptyState v-else-if="applied" bare level="h3" title="No entries match these filters">
            Change the filters or clear them to see more of the log.
            <template #action><Button icon="x" :blocked="busy" @click="reset">Reset</Button></template>
        </EmptyState>
        <EmptyState v-else bare level="h3" title="No entries yet">They appear here as pushes and syncs run.</EmptyState>
        <Pagination :current="current" :last="last" :prev-url="logs.prev_url" :next-url="logs.next_url" label="Log pages" @navigate="focusHeadingNext = true" />
    </Card>
</template>
