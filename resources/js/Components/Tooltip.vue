<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { installTooltips, tip } from '../Composables/useTooltip';

/**
 * The single tooltip bubble. Any element with `data-tip="text"` gets it: on hover and on keyboard focus, hoverable,
 * dismissed with Esc (focus stays put), persistent while the trigger keeps focus. Add `data-tip-describe` to
 * link the trigger to the bubble with aria-describedby while it is open.
 */
const el = ref(null);
let uninstall = () => {};
onMounted(() => { uninstall = installTooltips(() => el.value); });
onBeforeUnmount(() => uninstall());
</script>

<template>
    <div
        v-show="tip.visible"
        id="tip"
        ref="el"
        role="tooltip"
        :style="{ left: `${tip.x}px`, top: `${tip.y}px` }"
    >{{ tip.text }}</div>
</template>
