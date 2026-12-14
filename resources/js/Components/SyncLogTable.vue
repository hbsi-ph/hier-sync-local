<script setup>
import { computed } from 'vue';
import StatusPill from './StatusPill.vue';
import { formatNumber, logTime } from '../utils/time';
import { levelLabel, levelPill } from '../utils/syncLogs';

/**
 * Semantic log table inside a named, focusable scroll region (it scrolls sideways inside its card on narrow
 * windows; the page itself never does). Visually hidden caption; times are Asia/Manila text inside <time>, with no
 * tooltip and no tab stop per row. An empty cell reads "None" to assistive technology.
 */
const props = defineProps({
    rows: { type: Array, required: true },
    levels: { type: Array, default: () => [] },
    headingId: { type: String, required: true },
    caption: { type: String, required: true },
});
const pills = computed(() => props.rows.map((r) => levelPill(r.level)));
</script>

<template>
    <div class="tscroll" role="region" :aria-labelledby="headingId" tabindex="0">
        <table class="logtable">
            <caption class="sr-only">{{ caption }}</caption>
            <thead>
                <tr>
                    <th scope="col">Time (Asia/Manila)</th>
                    <th scope="col">Type</th>
                    <th scope="col">Level</th>
                    <th scope="col">Device</th>
                    <th scope="col" class="num">Records</th>
                    <th scope="col">Message</th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="(row, i) in rows" :key="row.id">
                    <td class="time"><time v-if="row.time" :datetime="row.time">{{ logTime(row.time) }}</time><template v-else><span aria-hidden="true">&mdash;</span><span class="sr-only">None</span></template></td>
                    <td>{{ row.type_label || row.type }}</td>
                    <td><StatusPill :variant="pills[i].variant" :icon="pills[i].icon">{{ levelLabel(row.level, levels) }}</StatusPill></td>
                    <td>
                        <template v-if="row.device_name">{{ row.device_name }}</template>
                        <template v-else><span aria-hidden="true">&mdash;</span><span class="sr-only">None</span></template>
                        <span v-if="row.device_serial" class="s2">{{ row.device_serial }}</span>
                    </td>
                    <td class="num">
                        <template v-if="row.records !== null && row.records !== undefined">{{ formatNumber(row.records) }}</template>
                        <template v-else><span aria-hidden="true">&mdash;</span><span class="sr-only">None</span></template>
                        <span v-if="row.duration_ms !== null && row.duration_ms !== undefined" class="s2">{{ formatNumber(row.duration_ms) }} ms</span>
                    </td>
                    <td class="msg">{{ row.message }}</td>
                </tr>
            </tbody>
        </table>
    </div>
</template>
