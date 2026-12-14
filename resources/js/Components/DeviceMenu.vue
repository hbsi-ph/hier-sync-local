<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';
import Icon from './Icon.vue';
import IconButton from './IconButton.vue';
import Spinner from './Spinner.vue';
import { ACTION_LABELS } from '../Composables/useDeviceAction';

/**
 * "More actions" menu button (WAI-ARIA APG menu button pattern): Enter/Space/ArrowDown open on the first
 * item, ArrowUp on the last; Up/Down/Home/End move; Esc closes and returns focus; Tab and outside click close.
 * Items: Pull users, Test, Set device time, a divider, Edit device, Remove device.
 * An action that does not open a dialog closes the menu and returns focus to the button (never to body).
 * While any action runs on the device, every item is aria-disabled (still focusable) and described by the busy
 * line; the running item shows its busy label, and the button shows a spinner when the action came from the menu.
 */
const props = defineProps({
    deviceName: { type: String, required: true },
    busyAction: { type: String, default: null }, // action running on this device, or null
    describedby: String, // id of the busy line
});
const emit = defineEmits(['run', 'edit', 'remove']);

const RUN_ITEMS = [
    { action: 'sync-users', icon: 'users' },
    { action: 'test', icon: 'plug' },
    { action: 'sync-time', icon: 'clock' },
];
const uid = useId();
const open = ref(false);
const root = ref(null);
const menu = ref(null);
const button = ref(null);

const paused = () => !!props.busyAction;
const items = () => [...menu.value.querySelectorAll('[role="menuitem"]')];
const noteId = `note-${uid}`;
const describe = (extra) => [props.describedby, extra].filter(Boolean).join(' ') || undefined;
const fromMenu = () => RUN_ITEMS.some((i) => i.action === props.busyAction);

async function openMenu(which = 'first') {
    open.value = true;
    await nextTick();
    const list = items();
    (which === 'last' ? list[list.length - 1] : list[0])?.focus();
}
function closeMenu(refocus) {
    if (!open.value) return;
    open.value = false;
    if (refocus) nextTick(() => button.value?.$el?.focus());
}
const toggle = () => (open.value ? closeMenu(true) : openMenu());

function onButtonKeydown(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); openMenu('first'); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); openMenu('last'); }
}
function onMenuKeydown(e) {
    const list = items();
    const i = list.indexOf(document.activeElement);
    const go = (n) => { e.preventDefault(); list[(n + list.length) % list.length].focus(); };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
    else if (e.key === 'Tab') closeMenu(false);
}
function onItem(kind, e, action) {
    if (paused()) { e.preventDefault(); return; }
    const trigger = button.value?.$el;
    if (kind === 'run') {
        closeMenu(true); // focus returns to the More button (PR-01)
        emit('run', action);
    } else {
        closeMenu(false);
        emit(kind, trigger); // dialogs return focus to the More button
    }
}
const itemLabel = (action) => (props.busyAction === action ? ACTION_LABELS[action].busy : ACTION_LABELS[action].name);

function outside(e) { if (open.value && !root.value?.contains(e.target)) closeMenu(false); }
onMounted(() => document.addEventListener('pointerdown', outside));
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside));
defineExpose({ button });
</script>

<template>
    <div ref="root" class="more">
        <IconButton
            :id="`mb-${uid}`"
            ref="button"
            icon="more"
            :label="`More actions, ${deviceName}`"
            :busy="fromMenu()"
            :describedby="paused() ? describedby : undefined"
            aria-haspopup="menu"
            :aria-expanded="open ? 'true' : 'false'"
            :aria-controls="`menu-${uid}`"
            @click="toggle"
            @keydown="onButtonKeydown"
        />
        <div v-show="open" :id="`menu-${uid}`" ref="menu" class="menu" role="menu" :aria-labelledby="`mb-${uid}`" @keydown="onMenuKeydown">
            <button
                v-for="item in RUN_ITEMS"
                :key="item.action"
                type="button"
                role="menuitem"
                tabindex="-1"
                :aria-disabled="paused() ? 'true' : undefined"
                :aria-busy="busyAction === item.action ? 'true' : undefined"
                :aria-describedby="paused() ? describedby : undefined"
                @click="onItem('run', $event, item.action)"
            >
                <Spinner v-if="busyAction === item.action" /><Icon v-else :name="item.icon" /><span>{{ itemLabel(item.action) }}</span>
            </button>
            <div class="sep" role="separator" />
            <button type="button" role="menuitem" tabindex="-1" :aria-disabled="paused() ? 'true' : undefined" :aria-describedby="paused() ? describedby : undefined" @click="onItem('edit', $event)">
                <Icon name="edit" /><span>Edit device</span>
            </button>
            <button type="button" role="menuitem" tabindex="-1" class="danger-i" :aria-disabled="paused() ? 'true' : undefined" :aria-describedby="paused() ? describe(noteId) : undefined" @click="onItem('remove', $event)">
                <Icon name="trash" />
                <span>Remove device<small v-if="paused()" :id="noteId" aria-hidden="true">Available when the action finishes</small></span>
            </button>
        </div>
    </div>
</template>
