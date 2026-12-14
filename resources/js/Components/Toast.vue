<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import Icon from './Icon.vue';
import { SUCCESS_MS } from '../Composables/useToasts';

/**
 * One toast. Success and info close after 5 s, errors persist until dismissed. The timer pauses while the
 * pointer is over the toast or focus is inside it. Every toast has a named close button.
 */
const props = defineProps({
    kind: { type: String, default: 'ok' }, // ok | error | info
    message: { type: String, required: true },
    title: String,
    duration: { type: Number, default: SUCCESS_MS },
});
const emit = defineEmits(['dismiss']);

const root = ref(null);
let remaining = props.duration;
let startedAt = 0;
let timer = 0;
let paused = false;

function arm() {
    if (props.kind === 'error') return;
    startedAt = Date.now();
    timer = setTimeout(() => emit('dismiss'), remaining);
}
function pause() {
    if (props.kind === 'error' || paused) return;
    paused = true;
    clearTimeout(timer);
    remaining -= Date.now() - startedAt;
}
function resume() {
    if (props.kind === 'error' || !paused) return;
    if (root.value?.matches(':hover') || root.value?.contains(document.activeElement)) return;
    paused = false;
    arm();
}
// Resume after focus has really left (the next element receives focus after this event).
function onFocusout() { setTimeout(resume, 0); }
onMounted(arm);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
    <div
        ref="root"
        class="toast"
        :class="kind"
        @pointerenter="pause"
        @pointerleave="resume"
        @focusin="pause"
        @focusout="onFocusout"
    >
        <span class="ti"><Icon :name="kind === 'ok' ? 'check' : kind === 'error' ? 'alert' : 'info'" /></span>
        <div class="tm">
            <b v-if="title">{{ title }}</b><span class="tmsg">{{ message }}</span>
        </div>
        <button type="button" aria-label="Dismiss notification" @click="emit('dismiss')"><Icon name="x" /></button>
    </div>
</template>
