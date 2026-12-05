<script setup>
import { onMounted } from 'vue';
import Icon from './Icon.vue';
import Spinner from './Spinner.vue';

// Icon-only button. `label` is required: it becomes the accessible name.
// `busy` swaps the icon for a spinner and sets aria-busy; the button stays focusable and operable.
const props = defineProps({
    label: { type: String, required: true },
    icon: { type: String, required: true },
    blocked: Boolean,
    busy: Boolean,
    describedby: String,
});
const emit = defineEmits(['click']);

onMounted(() => {
    if (!props.label) console.warn('[IconButton] a label (accessible name) is required');
});

function onClick(e) {
    if (props.blocked) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
    }
    emit('click', e);
}
</script>

<template>
    <button
        type="button"
        class="iconbtn"
        :aria-label="label"
        :aria-disabled="blocked ? 'true' : undefined"
        :aria-busy="busy ? 'true' : undefined"
        :aria-describedby="describedby"
        @click="onClick"
    >
        <Spinner v-if="busy" />
        <Icon :name="icon" class="ic" />
    </button>
</template>
