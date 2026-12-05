<script setup>
import { computed } from 'vue';

/**
 * Labelled switch: native checkbox with role="switch". `label` is the accessible name (visible or
 * visually hidden). Blocked or busy switches use aria-disabled and activation is stopped here.
 */
const props = defineProps({
    label: { type: String, required: true },
    modelValue: Boolean,
    showLabel: Boolean, // show the label text next to the switch (otherwise visually hidden)
    showState: { type: Boolean, default: true },
    busy: Boolean,
    blocked: Boolean,
    describedby: String,
});
const emit = defineEmits(['update:modelValue']);
const disabled = computed(() => props.busy || props.blocked);

function onClick(e) {
    if (disabled.value) {
        e.preventDefault();
        e.stopImmediatePropagation();
    }
}
function onChange(e) {
    if (disabled.value) return;
    emit('update:modelValue', e.target.checked);
}
</script>

<template>
    <label class="sw">
        <span v-if="showState" class="st" aria-hidden="true">{{ modelValue ? 'On' : 'Off' }}</span>
        <span class="track">
            <input
                type="checkbox"
                role="switch"
                :checked="modelValue"
                :aria-disabled="disabled ? 'true' : undefined"
                :aria-busy="busy ? 'true' : undefined"
                :aria-describedby="describedby"
                @click="onClick"
                @change="onChange"
            >
            <span class="knob" />
        </span>
        <span :class="showLabel ? '' : 'sr-only'">{{ label }}</span>
    </label>
</template>
