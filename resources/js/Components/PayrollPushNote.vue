<script setup>
import { computed } from 'vue';

/**
 * ONE page-level line (not one per card) when payroll push is off or not set up, with a plain link to Settings
 * (a Blade page: full page load). Push settings live on Settings. Nothing is shown when push is on and configured.
 */
const props = defineProps({ payroll: { type: Object, required: true } });
const note = computed(() => {
    if (!props.payroll.enabled) return { text: 'Payroll push is off', link: 'Change in Settings' };
    if (!props.payroll.configured) return { text: 'Payroll push is not set up', link: 'Set up in Settings' };
    return null;
});
</script>

<template>
    <p v-if="note" class="autosum" data-testid="payroll-note">{{ note.text }}<span aria-hidden="true"> &middot; </span><a href="/settings">{{ note.link }}</a></p>
</template>
