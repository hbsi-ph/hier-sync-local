<script setup>
import { computed, nextTick, onMounted, reactive, ref, useId, watch } from 'vue';
import { Head, Link, router } from '@inertiajs/vue3';
import Button from '../../Components/Button.vue';
import Card from '../../Components/Card.vue';
import EditUserDialog from '../../Components/EditUserDialog.vue';
import EmptyState from '../../Components/EmptyState.vue';
import FormField from '../../Components/FormField.vue';
import Icon from '../../Components/Icon.vue';
import Pagination from '../../Components/Pagination.vue';
import SdkBanner from '../../Components/SdkBanner.vue';
import SelectField from '../../Components/SelectField.vue';
import UserTable from '../../Components/UserTable.vue';
import {
    cleanQuery, FILTER_KEYS, firstInvalidKey, hasFilters, INDEX_URL, readErrors, statusLine, subLine, tableCaption,
} from '../../utils/users';

/**
 * Users: filter form (applied with the Filter button, never on change), results table, pagination and the Edit dialog.
 * Filtering is an Inertia GET visit that keeps this component (preserveState) and replaces the history entry. The form
 * is rebuilt from `props.filters` after every response, so Back/Forward and the server's own corrections win. Server
 * errors arrive nested under the `filters` bag; the bad raw value is never echoed. Saving a person writes to the device
 * and is handled by EditUserDialog.
 */
const props = defineProps({
    users: { type: Object, required: true },
    filters: { type: Object, default: () => ({}) },
    options: { type: Object, default: () => ({ devices: [] }) },
    problem: { type: String, default: null },
    sdkRegistered: { type: Boolean, default: true },
    errors: { type: Object, default: () => ({}) },
});

const uid = useId();
const ids = { filters: `${uid}-filters-h`, list: `${uid}-list-h` };

const blankForm = () => Object.fromEntries(FILTER_KEYS.map((k) => [k, '']));
const fromProps = () => Object.fromEntries(FILTER_KEYS.map((k) => [k, props.filters?.[k] == null ? '' : String(props.filters[k])]));
const form = reactive(fromProps());
const busy = ref(false);
const fields = Object.fromEntries(FILTER_KEYS.map((k) => [k, ref(null)]));
const listHeading = ref(null);
const status = ref('');
let focusHeadingNext = false;

const deviceOptions = computed(() => (props.options.devices ?? []).map((d) => ({ value: d.id, label: d.name })));
const applied = computed(() => hasFilters(props.filters));
const serverErrors = computed(() => readErrors(props.errors));
const errorOf = (k) => serverErrors.value[k];
const total = computed(() => props.users.total ?? 0);
const rows = computed(() => props.users.data ?? []);
const current = computed(() => props.users.current_page ?? 1);
const last = computed(() => props.users.last_page ?? 1);
const caption = computed(() => tableCaption({ total: total.value, current: current.value, last: last.value, applied: applied.value }));
const noDevices = computed(() => deviceOptions.value.length === 0);

// Edit dialog
const dialogOpen = ref(false);
const editing = ref(null);
const returnFocus = () => document.querySelector(`[data-edit-id="${editing.value?.id}"]`) ?? listHeading.value;
let savingId = null;

function openEdit(user) {
    editing.value = user;
    dialogOpen.value = true;
}
const onSaving = (id) => { savingId = id; };
const onSettled = () => setTimeout(() => { savingId = null; }, 0);

const focusField = (k) => fields[k]?.value?.focus();
async function focusFirstInvalid() {
    await nextTick();
    if (dialogOpen.value) return; // a page-level filter error never steals focus from an open dialog
    const k = firstInvalidKey(serverErrors.value);
    if (k) focusField(k);
    return !!k;
}

// Every response: rebuild the form from the applied filters, announce the result once, and move focus when asked.
watch(() => props.filters, () => { Object.assign(form, fromProps()); });
watch(() => props.users, async () => {
    // A save that kept the person in the list is announced by its toast: leave typed filters and the status line alone.
    if (savingId !== null && rows.value.some((r) => r.id === savingId)) return;
    Object.assign(form, fromProps());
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
    visit(form);
}

function reset() {
    if (busy.value) return;
    Object.assign(form, blankForm());
    // The Reset button disappears with the filters: put focus on the first field so it is never lost.
    visit({}, () => nextTick(() => focusField('device_id')));
}
</script>

<template>
    <Head title="Users - Hier Sync Local" />

    <header class="head">
        <div>
            <h1 id="page-title" tabindex="-1">Users</h1>
            <p class="sub">{{ subLine(total) }}</p>
        </div>
    </header>

    <SdkBanner v-if="problem" :problem="problem" :registered="sdkRegistered" />

    <Card class="fcard">
        <form novalidate :aria-labelledby="ids.filters" @submit.prevent="submit">
            <h2 :id="ids.filters" class="sr-only">Filter users</h2>
            <div class="ufilters">
                <SelectField :ref="(el) => (fields.device_id.value = el)" v-model="form.device_id" label="Device" name="device_id" all-label="All devices" :options="deviceOptions" :error="errorOf('device_id')" />
                <FormField :ref="(el) => (fields.q.value = el)" v-model="form.q" label="Search" name="q" placeholder="Name, enroll no. or card no." :error="errorOf('q')" />
            </div>
            <div class="actions">
                <Button type="submit" variant="primary" icon="filter" :busy="busy">{{ busy ? 'Filtering…' : 'Filter' }}</Button>
                <Button v-if="applied" icon="x" :blocked="busy" @click="reset">Reset</Button>
            </div>
        </form>
    </Card>

    <Card class="tcard">
        <div class="thead">
            <h2 :id="ids.list" ref="listHeading" tabindex="-1">User list</h2>
            <p class="sr-only" role="status">{{ status }}</p>
        </div>
        <UserTable v-if="rows.length" :rows="rows" :heading-id="ids.list" :caption="caption" @edit="openEdit" />
        <EmptyState v-else-if="noDevices" bare level="h3" title="No devices yet">
            Add a device on the Devices page.
            <template #action><Link href="/devices" class="btn"><Icon name="cpu" class="ic" />Open Devices</Link></template>
        </EmptyState>
        <EmptyState v-else-if="applied" bare level="h3" title="No users match these filters">
            Change the search or the device, or reset the filters to see everyone.
            <template #action><Button icon="x" :blocked="busy" @click="reset">Reset</Button></template>
        </EmptyState>
        <EmptyState v-else bare level="h3" title="No users yet">
            Use Pull users on the Devices page.
            <template #action><Link href="/devices" class="btn"><Icon name="cpu" class="ic" />Open Devices</Link></template>
        </EmptyState>
        <Pagination :current="current" :last="last" :prev-url="users.prev_url" :next-url="users.next_url" label="User pages" @navigate="focusHeadingNext = true" />
    </Card>

    <EditUserDialog v-model="dialogOpen" :user="editing" :return-focus="returnFocus" @saving="onSaving" @settled="onSettled" />
</template>
