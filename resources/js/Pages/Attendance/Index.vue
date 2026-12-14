<script setup>
import { computed, nextTick, onMounted, reactive, ref, useId, watch } from 'vue';
import { Head, Link, router } from '@inertiajs/vue3';
import AttendanceTable from '../../Components/AttendanceTable.vue';
import Button from '../../Components/Button.vue';
import Card from '../../Components/Card.vue';
import EmptyState from '../../Components/EmptyState.vue';
import FormField from '../../Components/FormField.vue';
import Icon from '../../Components/Icon.vue';
import Pagination from '../../Components/Pagination.vue';
import SelectField from '../../Components/SelectField.vue';
import {
    cleanQuery, exportHint, exportHref, FILTER_KEYS, firstInvalidKey, hasFilters, INDEX_URL, PARTIAL_DATE, readErrors, statusLine, subLine, tableCaption,
} from '../../utils/attendance';

/**
 * Attendance: filter form (applied with the Filter button, never on change), punch table, pagination and Export CSV.
 * Filtering is an Inertia GET visit that keeps this component (preserveState) and replaces the history entry. The form
 * is rebuilt from `props.filters` after every response, so Back/Forward and the server's own corrections win. Server
 * errors arrive nested under the `filters` bag; the bad raw value is never echoed. Export CSV is a plain download link
 * to `exportUrl` (the applied filters), never an Inertia visit.
 */
const props = defineProps({
    logs: { type: Object, required: true },
    filters: { type: Object, default: () => ({}) },
    options: { type: Object, default: () => ({ devices: [] }) },
    exportUrl: { type: String, default: '/attendance/export' },
    errors: { type: Object, default: () => ({}) },
});

const uid = useId();
const ids = { filters: `${uid}-filters-h`, list: `${uid}-list-h`, exportHint: `${uid}-export-h` };

const blankForm = () => Object.fromEntries(FILTER_KEYS.map((k) => [k, '']));
const fromProps = () => Object.fromEntries(FILTER_KEYS.map((k) => [k, props.filters?.[k] == null ? '' : String(props.filters[k])]));
const form = reactive(fromProps());
const busy = ref(false);
const clientErrors = ref({}); // half-typed dates
const fields = Object.fromEntries(FILTER_KEYS.map((k) => [k, ref(null)]));
const listHeading = ref(null);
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
const caption = computed(() => tableCaption({ total: total.value, current: current.value, last: last.value, applied: applied.value }));
const noDevices = computed(() => deviceOptions.value.length === 0);
const href = computed(() => exportHref(props.exportUrl));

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
        listHeading.value?.focus();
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
    <Head title="Attendance - Hier Sync Local" />

    <header class="head">
        <div>
            <h1 id="page-title" tabindex="-1">Attendance</h1>
            <p class="sub">{{ subLine(total) }}</p>
        </div>
        <div class="export">
            <a class="btn" :href="href" download data-testid="export" :aria-describedby="ids.exportHint"><Icon name="file" class="ic" />Export CSV</a>
            <p :id="ids.exportHint" class="hint">{{ exportHint(applied) }}</p>
        </div>
    </header>

    <Card class="fcard">
        <form novalidate :aria-labelledby="ids.filters" @submit.prevent="submit">
            <h2 :id="ids.filters" class="sr-only">Filter attendance</h2>
            <div class="afilters">
                <SelectField :ref="(el) => (fields.device_id.value = el)" v-model="form.device_id" label="Device" name="device_id" all-label="All devices" :options="deviceOptions" :error="errorOf('device_id')" />
                <FormField :ref="(el) => (fields.enroll.value = el)" v-model="form.enroll" label="Enroll no." name="enroll" placeholder="e.g. 1001" hint="Exact match" :error="errorOf('enroll')" />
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
            <h2 :id="ids.list" ref="listHeading" tabindex="-1">Attendance log</h2>
            <p class="hint" aria-hidden="true">Times are the terminal's clock (Manila time).</p>
            <p class="sr-only" role="status">{{ status }}</p>
        </div>
        <AttendanceTable v-if="rows.length" :rows="rows" :heading-id="ids.list" :caption="caption" />
        <EmptyState v-else-if="noDevices" bare level="h3" title="No devices yet">
            Add a device on the Devices page.
            <template #action><Link href="/devices" class="btn"><Icon name="cpu" class="ic" />Open Devices</Link></template>
        </EmptyState>
        <EmptyState v-else-if="applied" bare level="h3" title="No records match these filters">
            Change the device, enroll number or dates, or reset the filters to see every record.
            <template #action><Button icon="x" :blocked="busy" @click="reset">Reset</Button></template>
        </EmptyState>
        <EmptyState v-else bare level="h3" title="No records yet">
            Use Pull logs on the Devices page.
            <template #action><Link href="/devices" class="btn"><Icon name="cpu" class="ic" />Open Devices</Link></template>
        </EmptyState>
        <Pagination :current="current" :last="last" :prev-url="logs.prev_url" :next-url="logs.next_url" label="Attendance pages" prev-label="Newer" next-label="Older" @navigate="focusHeadingNext = true" />
    </Card>
</template>
