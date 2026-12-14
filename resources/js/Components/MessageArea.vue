<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import Icon from './Icon.vue';
import { exceedsThreshold, summaryHeading } from '../utils/problems';

/**
 * The ONE message area of a device card: shown only when something is wrong. A clamped summary (two lines) and a
 * disclosure button that reveals the full text. The button is shown exactly when text is cut off (measured) or
 * there are several problems; when the text cannot be measured the character fallback applies. Toggling only
 * changes attributes and the details content, so focus stays on the button.
 */
const props = defineProps({
    problems: { type: Array, required: true },
    deviceName: { type: String, required: true },
});

const uid = useId();
const detailsId = `det-${uid}`;
const open = ref(false);
const cutOff = ref(false);
const sum = ref(null);
const box = ref(null);

const single = computed(() => props.problems.length === 1);
const canDisclose = computed(() => props.problems.length > 1 || cutOff.value);
const showOpen = computed(() => open.value && canDisclose.value);

function measure() {
    if (open.value || !sum.value) return; // clamp is off while open: keep the last answer
    if (sum.value.clientHeight > 0) cutOff.value = sum.value.scrollHeight > sum.value.clientHeight + 1;
    else cutOff.value = exceedsThreshold(props.problems);
}

let observer;
onMounted(() => {
    measure();
    document.fonts?.ready?.then(measure);
    if (typeof ResizeObserver !== 'undefined' && box.value) {
        observer = new ResizeObserver(measure);
        observer.observe(box.value);
    }
});
onBeforeUnmount(() => observer?.disconnect());
watch(() => props.problems, () => nextTick(measure), { deep: true });
</script>

<template>
    <div ref="box" class="msgbox bad msgarea" :class="{ open: showOpen }" data-testid="problems">
        <Icon name="alert" />
        <div class="mbody">
            <p ref="sum" class="sum">
                <b>{{ single ? `${summaryHeading(problems)}:` : summaryHeading(problems) }}</b>{{ single && !showOpen ? ` ${problems[0].text}` : '' }}
            </p>
            <div :id="detailsId" class="det" :hidden="!showOpen">
                <p v-for="p in problems" :key="p.key">
                    <b v-if="!single">{{ p.heading }}:</b>{{ single ? p.text : ` ${p.text}` }}
                </p>
            </div>
            <button
                v-if="canDisclose"
                type="button"
                class="btn link disc"
                :aria-expanded="showOpen ? 'true' : 'false'"
                :aria-controls="detailsId"
                :aria-label="`${showOpen ? 'Hide details' : 'Show details'}, ${deviceName}`"
                @click="open = !open"
            >{{ showOpen ? 'Hide details' : 'Show details' }}</button>
        </div>
    </div>
</template>
