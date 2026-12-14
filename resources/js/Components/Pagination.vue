<script setup>
import { Link } from '@inertiajs/vue3';
import Icon from './Icon.vue';
import { pageLabel } from '../utils/filters';

/**
 * Previous / Next as real Inertia links (middle click and "open in new tab" work), "Page X of Y", one named nav.
 * Links keep component state (preserve-state) and do not keep the scroll position. An unavailable end has no link.
 * Emits `navigate` on a plain click so the page can move focus to its heading after the page changes.
 */
defineProps({
    current: { type: Number, required: true },
    last: { type: Number, required: true },
    prevUrl: { type: String, default: null },
    nextUrl: { type: String, default: null },
    label: { type: String, default: 'Pages' },
    prevLabel: { type: String, default: 'Previous' },
    nextLabel: { type: String, default: 'Next' },
});
const emit = defineEmits(['navigate']);
const onClick = (e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) emit('navigate'); };
</script>

<template>
    <nav v-if="last > 1" class="pager" :aria-label="label">
        <span class="pg">{{ pageLabel(current, last) }}</span>
        <span class="pp">
            <Link v-if="prevUrl" :href="prevUrl" class="btn sm" preserve-state :preserve-scroll="false" @click="onClick"><Icon name="left" />{{ prevLabel }}</Link>
            <Link v-if="nextUrl" :href="nextUrl" class="btn sm" preserve-state :preserve-scroll="false" @click="onClick">{{ nextLabel }}<Icon name="right" /></Link>
        </span>
    </nav>
</template>
