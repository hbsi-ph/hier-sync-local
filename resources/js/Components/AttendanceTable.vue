<script setup>
import StatusPill from './StatusPill.vue';
import { avatarInitial, personName, typePill } from '../utils/attendance';

/**
 * Semantic punch table inside a named, focusable scroll region (it scrolls sideways inside its card on narrow windows;
 * the page itself never does: the region is position: relative). Visually hidden caption, scoped headers, and no tab
 * stop in the body. The Type pill carries text and an icon, so colour is never the only signal. The date and the time
 * are shown as the server sent them; the <time> element carries the ISO value with the +08:00 offset.
 */
defineProps({
    rows: { type: Array, required: true },
    headingId: { type: String, required: true },
    caption: { type: String, required: true },
});
</script>

<template>
    <div class="tscroll" role="region" :aria-labelledby="headingId" tabindex="0">
        <table class="logtable atable">
            <caption class="sr-only">{{ caption }}</caption>
            <thead>
                <tr>
                    <th scope="col">Employee</th>
                    <th scope="col">Date and time</th>
                    <th scope="col">Type</th>
                    <th scope="col">Verified by</th>
                    <th scope="col">Device</th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="row in rows" :key="row.id">
                    <td class="emp">
                        <div class="who">
                            <span class="av" aria-hidden="true">{{ avatarInitial(row) }}</span>
                            <div class="wt">
                                <span class="nm">{{ personName(row) }}</span>
                                <span class="en">#{{ row.enroll_number }}</span>
                            </div>
                        </div>
                    </td>
                    <td class="time"><time :datetime="row.punched_at">{{ row.date_label }} <span class="muted">{{ row.time_label }}</span></time></td>
                    <td><StatusPill :variant="typePill(row.in_out_kind).variant" :icon="typePill(row.in_out_kind).icon">{{ row.in_out_label }}</StatusPill></td>
                    <td>{{ row.verify_label }}</td>
                    <td class="dvc">{{ row.device_name }}</td>
                </tr>
            </tbody>
        </table>
    </div>
</template>
