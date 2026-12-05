<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Head, router } from '@inertiajs/vue3';
import AutoSyncSummary from '../../Components/AutoSyncSummary.vue';
import Button from '../../Components/Button.vue';
import DeviceCard from '../../Components/DeviceCard.vue';
import DeviceFormDialog from '../../Components/DeviceFormDialog.vue';
import EmptyState from '../../Components/EmptyState.vue';
import RemoveDeviceDialog from '../../Components/RemoveDeviceDialog.vue';
import PayrollPushNote from '../../Components/PayrollPushNote.vue';
import SdkBanner from '../../Components/SdkBanner.vue';
import StatCard from '../../Components/StatCard.vue';
import { useConnectionProbe } from '../../Composables/useConnectionProbe';
import { useWindowRefresh } from '../../Composables/useWindowRefresh';

const props = defineProps({
    devices: { type: Array, default: () => [] },
    stats: { type: Object, default: () => ({ devices: 0, users: 0, records: 0, today: 0 }) },
    problem: { type: String, default: null },
    sdkRegistered: { type: Boolean, default: true },
    autoSync: { type: Object, default: () => ({ enabled: true, minutes: 30 }) },
    payroll: { type: Object, default: () => ({ enabled: true, configured: true }) },
});

// Connection status: sequential probes, no periodic polling. Announcements name the device.
const probe = useConnectionProbe({ nameOf: (id) => props.devices.find((d) => d.id === id)?.name ?? 'Device' });
const known = new Set();
watch(() => props.devices.map((d) => `${d.id}|${d.ip}|${d.port}`), (keys) => {
    const fresh = [];
    for (const d of props.devices) {
        const key = `${d.id}|${d.ip}|${d.port}`;
        if (!known.has(key)) fresh.push(d.id);
    }
    known.clear();
    keys.forEach((k) => known.add(k));
    fresh.forEach((id) => probe.probe(id));
}, { immediate: true });
onBeforeUnmount(() => probe.stop());

useWindowRefresh({ reload: () => router.reload({ only: ['devices', 'stats', 'payroll', 'autoSync'] }) });

// Dialog state
const formOpen = ref(false);
const editing = ref(null);
const removeOpen = ref(false);
const removing = ref(null);
const opener = ref(null);

function openAdd(e) { editing.value = null; opener.value = e?.currentTarget ?? document.activeElement; formOpen.value = true; }
function openEdit(device, trigger) { editing.value = device; opener.value = trigger; formOpen.value = true; }
function openRemove(device, trigger) { removing.value = device; opener.value = trigger; removeOpen.value = true; }
const returnFocus = () => opener.value;

const sorted = computed(() => props.devices);
</script>

<template>
    <Head title="Devices - Hier Sync Local" />

    <SdkBanner v-if="problem" :problem="problem" :registered="sdkRegistered" />

    <header class="head">
        <div>
            <h1 id="page-title" tabindex="-1">Devices</h1>
            <p class="sub">Connect ZKTeco terminals and pull their attendance.</p>
        </div>
        <Button variant="primary" icon="plus" @click="openAdd">Add device</Button>
    </header>

    <section aria-labelledby="h-sum">
        <h2 id="h-sum" class="sr-only">Summary</h2>
        <ul class="stats">
            <StatCard label="Devices" :value="stats.devices" />
            <StatCard label="Enrolled users" :value="stats.users" />
            <StatCard label="Attendance records" :value="stats.records" />
            <StatCard label="Punches today" :value="stats.today" />
        </ul>
    </section>

    <AutoSyncSummary :auto-sync="autoSync" />
    <PayrollPushNote :payroll="payroll" />

    <section aria-labelledby="h-list">
        <h2 id="h-list" class="sr-only">Device list</h2>
        <EmptyState v-if="!sorted.length" title="No devices yet">
            Add your first ZKTeco terminal by its IP address.
            <template #action><Button variant="primary" icon="plus" @click="openAdd">Add device</Button></template>
        </EmptyState>
        <ul v-else class="devices">
            <li v-for="d in sorted" :key="d.id">
                <DeviceCard
                    :device="d"
                    :connection="probe.status[d.id] ?? 'checking'"
                    :auto-sync="autoSync"
                    :payroll="payroll"
                    @edit="openEdit"
                    @remove="openRemove"
                    @recheck="probe.probe"
                />
            </li>
        </ul>
    </section>

    <!-- one polite region names the device: "Main entrance: Connected" ("Checking" is never announced) -->
    <div class="sr-only" role="status" aria-live="polite" aria-atomic="false">
        <p v-for="a in probe.announcements.value" :key="a.id">{{ a.text }}</p>
    </div>

    <DeviceFormDialog v-model="formOpen" :device="editing" :return-focus="returnFocus" />
    <RemoveDeviceDialog v-model="removeOpen" :device="removing" :return-focus="returnFocus" />
</template>
