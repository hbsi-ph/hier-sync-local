<script setup>
import { computed } from 'vue';
import { useNow } from '../Composables/useNow';
import { absoluteTime, relativeTime } from '../utils/time';

/**
 * Relative label refreshed every 60 s. The element is never re-created: only its text node is patched, so a
 * keyboard user who is focused on the time keeps focus (R2-11). The absolute Asia/Manila time is a
 * keyboard-reachable tooltip. `context` gives the focus stop a meaning (R2-12): hidden ("Last push, 5 min ago")
 * or, with `showContext`, as visible text ("Last sync 5 min ago").
 */
const props = defineProps({
    iso: { type: String, default: null },
    context: { type: String, default: '' },
    showContext: Boolean,
});
const now = useNow();
const label = computed(() => relativeTime(props.iso, now.value));
</script>

<template>
    <time
        v-if="iso"
        :datetime="iso"
        tabindex="0"
        :data-tip="absoluteTime(iso)"
        data-tip-describe
    ><span v-if="context" :class="showContext ? undefined : 'sr-only'">{{ context }}{{ showContext ? ' ' : ', ' }}</span>{{ label }}</time>
    <span v-else>Never</span>
</template>
