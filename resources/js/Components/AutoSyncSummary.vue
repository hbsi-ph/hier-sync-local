<script setup>
import { computed } from 'vue';
import { formatInterval } from '../utils/time';

/**
 * Read-only summary of the global auto sync setting. It is edited on the Settings page (a Blade page, so a plain
 * link with a full page load). No switch, no input and no Save here.
 */
const props = defineProps({ autoSync: { type: Object, required: true } });
const text = computed(() => (props.autoSync.enabled ? `Auto sync: every ${formatInterval(props.autoSync.minutes)}` : 'Auto sync is off'));
</script>

<template>
    <p class="autosum" data-testid="autosum">{{ text }}<span aria-hidden="true"> &middot; </span><a href="/settings">Change in Settings</a></p>
</template>
