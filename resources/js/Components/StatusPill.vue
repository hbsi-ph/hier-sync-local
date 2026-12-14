<script setup>
import Icon from './Icon.vue';
import Spinner from './Spinner.vue';

defineProps({
    variant: { type: String, default: 'neutral', validator: (v) => ['neutral', 'good', 'bad', 'warn', 'info'].includes(v) },
    icon: { type: String, default: null },
    spinner: Boolean,
    live: Boolean, // polite live region (announces only when its text changes)
});
</script>

<template>
    <span class="pill" :class="variant === 'neutral' ? '' : variant" :role="live ? 'status' : undefined">
        <Spinner v-if="spinner" />
        <Icon v-else-if="icon" :name="icon" />
        <slot />
    </span>
</template>
