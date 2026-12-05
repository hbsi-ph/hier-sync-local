<script setup>
import { computed, ref, watch } from 'vue';
import { router } from '@inertiajs/vue3';
import Button from './Button.vue';
import DeviceMenu from './DeviceMenu.vue';
import Icon from './Icon.vue';
import MessageArea from './MessageArea.vue';
import RelativeTime from './RelativeTime.vue';
import Spinner from './Spinner.vue';
import StatusPill from './StatusPill.vue';
import Switch from './Switch.vue';
import { ACTION_LABELS, busyLabel, useDeviceAction } from '../Composables/useDeviceAction';
import { useToasts } from '../Composables/useToasts';
import { handleSessionExpired } from '../Composables/useInertiaFeedback';
import { buildProblems, payrollLink } from '../utils/problems';
import { useNow } from '../Composables/useNow';
import { pluralize, relativeTime } from '../utils/time';

/**
 * One device. Header (name, address, serial, overflow menu), a status block with two links ("Device link" is the
 * live connection probe, "Payroll link" is derived from recorded data), one quiet numbers line, ONE message area
 * (only when something is wrong), Pull logs, and the per-device auto sync switch.
 */
const props = defineProps({
    device: { type: Object, required: true },
    connection: { type: String, default: 'checking' }, // checking | connected | unreachable
    autoSync: { type: Object, default: () => ({ enabled: true, minutes: 30 }) }, // global setting (back-off sentence)
    payroll: { type: Object, default: () => ({ enabled: true, configured: true }) }, // page prop, no secrets
});
const emit = defineEmits(['edit', 'remove', 'recheck']);

const toasts = useToasts();
const d = computed(() => props.device);

const RELOAD = { only: ['devices', 'stats'] };
const reload = () => new Promise((resolve) => router.reload({ ...RELOAD, onFinish: resolve }));

const action = useDeviceAction({
    deviceId: () => d.value.id,
    reload,
    onSessionExpired: () => handleSessionExpired(toasts),
    onFinished: ({ action: name, status, message }) => {
        toasts[status === 'ok' ? 'success' : 'error'](message, d.value.name);
        router.reload(RELOAD);
        if (name === 'test') emit('recheck', d.value.id);
    },
});
const { busy, result } = action;

// Resume after a reload / navigation / 409: the server reports the running action (incl. auto-sync).
watch(() => d.value.running_action, (r) => action.syncRunning(r), { immediate: true });

const paused = computed(() => !!busy.value);
const busyId = computed(() => `busy-${d.value.id}`);
const describedby = computed(() => (paused.value ? busyId.value : undefined));

const pullLabel = computed(() => {
    const isMe = busy.value?.action === 'sync-logs';
    return {
        text: isMe ? ACTION_LABELS['sync-logs'].busy : ACTION_LABELS['sync-logs'].name,
        aria: `${isMe ? ACTION_LABELS['sync-logs'].busy.replace('…', '') : ACTION_LABELS['sync-logs'].name}, ${d.value.name}`,
        isMe,
    };
});
const run = (name) => { if (!busy.value) action.start(name); };

// Per-device auto sync switch: optimistic, reverted when the request fails.
const autoOn = ref(!!d.value.auto_sync);
const toggling = ref(false);
watch(() => d.value.auto_sync, (v) => { autoOn.value = !!v; });
function toggleAuto(value) {
    if (toggling.value) return;
    const was = autoOn.value;
    autoOn.value = value;
    toggling.value = true;
    router.post(`/devices/${d.value.id}/toggle-auto`, {}, {
        preserveScroll: true,
        preserveState: true,
        only: ['devices', 'stats'],
        onError: () => { autoOn.value = was; },
        onHttpException: () => { autoOn.value = was; },
        onNetworkError: () => { autoOn.value = was; },
        onFinish: () => { toggling.value = false; },
    });
}

const conn = computed(() => ({
    checking: { variant: 'neutral', text: 'Checking…', spinner: true },
    connected: { variant: 'good', text: 'Connected', icon: 'check' },
    unreachable: { variant: 'bad', text: 'Unreachable', icon: 'x' },
}[props.connection] ?? { variant: 'neutral', text: 'Checking…', spinner: true }));

const now = useNow();
const lastRun = computed(() => relativeTime(d.value.last_sync_attempt_at, now.value));
const link = computed(() => payrollLink(props.payroll, d.value.last_push));
// A failed action result already shows the same text: do not repeat it as the "last sync failed" problem.
const hideSyncText = computed(() => !!(result.value && !busy.value && d.value.last_sync_message && result.value.message === d.value.last_sync_message));
const problems = computed(() => buildProblems(d.value, { payroll: props.payroll, autoSync: props.autoSync, hideSyncText: hideSyncText.value }));

const busySub = computed(() => busy.value?.message
    || (busy.value?.action === 'auto-sync' ? 'Auto sync is running on this device. Controls are paused until it finishes.' : 'Other actions for this device are paused until it finishes.'));
const RESULT_TITLES = {
    'sync-logs': ['Logs pulled', 'Pull logs failed'],
    'sync-users': ['Users pulled', 'Pull users failed'],
    test: ['Test passed', 'Test failed'],
    'sync-time': ['Time set', 'Set time failed'],
    'auto-sync': ['Auto sync finished', 'Auto sync failed'],
};
const resultTitle = computed(() => (RESULT_TITLES[result.value?.action] ?? ['Finished', 'Failed'])[result.value?.status === 'ok' ? 0 : 1]);
const runLabel = computed(() => (busy.value ? busyLabel(busy.value.action) : ''));

defineExpose({ action });
</script>

<template>
    <article class="card dev" :aria-labelledby="`dn-${d.id}`">
        <div class="dev-top">
            <div>
                <h3 :id="`dn-${d.id}`">{{ d.name }}</h3>
                <p class="addr">
                    <span class="seg ip">{{ d.ip }}:{{ d.port }}</span>
                    <span class="seg">Machine {{ d.machine_number }}</span>
                    <span v-if="d.serial_number" class="seg">Serial {{ d.serial_number }}</span>
                </p>
            </div>
            <DeviceMenu
                :device-name="d.name"
                :busy-action="busy ? (busy.action ?? 'unknown') : null"
                :describedby="describedby"
                @run="run"
                @edit="(el) => emit('edit', d, el)"
                @remove="(el) => emit('remove', d, el)"
            />
        </div>

        <dl class="links">
            <div>
                <dt>Device link</dt>
                <dd>
                    <StatusPill class="conn" :variant="conn.variant" :icon="conn.icon" :spinner="conn.spinner">{{ conn.text }}</StatusPill>
                    <Button
                        variant="link"
                        :blocked="connection === 'checking'"
                        :aria-label="`Recheck device link, ${d.name}`"
                        @click="emit('recheck', d.id)"
                    >Recheck</Button>
                </dd>
            </div>
            <div>
                <dt>Payroll link</dt>
                <dd>
                    <StatusPill class="wrap" :variant="link.variant" :icon="link.icon">{{ link.text }}</StatusPill>
                    <RelativeTime v-if="link.at" :iso="link.at" context="Last push" />
                </dd>
            </div>
        </dl>

        <p class="nums">
            <span>{{ pluralize(d.users_count, 'user') }}</span>
            <span>{{ pluralize(d.logs_count, 'record') }}</span>
            <RelativeTime v-if="d.last_synced_at" :iso="d.last_synced_at" context="Last sync" show-context />
            <span v-else>Never synced</span>
        </p>

        <MessageArea v-if="problems.length" :problems="problems" :device-name="d.name" />

        <div v-if="busy" :id="busyId" class="msgbox busy">
            <Spinner />
            <span><b>{{ runLabel }}</b>{{ busySub }}</span>
        </div>
        <div v-else-if="result" :id="busyId" class="msgbox" :class="result.status === 'ok' ? 'good' : 'bad'">
            <Icon :name="result.status === 'ok' ? 'check' : 'alert'" />
            <span><b>{{ resultTitle }}</b>{{ result.message }}</span>
        </div>

        <div class="actions">
            <Button
                icon="down"
                :busy="pullLabel.isMe" :blocked="paused" :aria-label="pullLabel.aria" :aria-describedby="describedby"
                @click="run('sync-logs')"
            >{{ pullLabel.text }}</Button>
        </div>

        <div class="auto">
            <div>
                <b>Auto sync</b>
                <small v-if="d.last_sync_attempt_at">Last run {{ lastRun }}</small>
            </div>
            <Switch
                :model-value="autoOn"
                :label="`Auto sync, ${d.name}`"
                :blocked="paused"
                :busy="toggling"
                :describedby="describedby"
                @update:model-value="toggleAuto"
            />
        </div>
    </article>
</template>
