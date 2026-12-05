<script setup>
import Button from './Button.vue';
import StatusPill from './StatusPill.vue';
import { avatarInitial, cardText, deviceStoredName, editLabel, personName } from '../utils/users';

/**
 * Semantic user table inside a named, focusable scroll region (it scrolls sideways inside its card on narrow
 * windows; the page itself never does: the region is position: relative). Visually hidden caption, scoped headers,
 * a visually hidden "Actions" header, and no tab stop in the body other than the Edit buttons.
 * The Status pill carries text and an icon, so colour is never the only signal. Emits `edit(user, button)`.
 */
defineProps({
    rows: { type: Array, required: true },
    headingId: { type: String, required: true },
    caption: { type: String, required: true },
});
const emit = defineEmits(['edit']);
</script>

<template>
    <div class="tscroll" role="region" :aria-labelledby="headingId" tabindex="0">
        <table class="logtable usertable">
            <caption class="sr-only">{{ caption }}</caption>
            <thead>
                <tr>
                    <th scope="col">Employee</th>
                    <th scope="col">Card no.</th>
                    <th scope="col">Device</th>
                    <th scope="col">Status</th>
                    <th scope="col"><span class="sr-only">Actions</span></th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="user in rows" :key="user.id">
                    <td>
                        <div class="who">
                            <span class="av" aria-hidden="true">{{ avatarInitial(user) }}</span>
                            <div class="wt">
                                <span class="nm">{{ personName(user) }}</span>
                                <span class="en">#{{ user.enroll_number }}</span>
                                <span v-if="deviceStoredName(user)" class="ds">Device stores: {{ deviceStoredName(user) }}</span>
                            </div>
                        </div>
                    </td>
                    <td class="cardno">
                        <template v-if="cardText(user)">{{ cardText(user) }}</template>
                        <template v-else><span class="muted" aria-hidden="true">&mdash;</span><span class="sr-only">None</span></template>
                    </td>
                    <td class="dev">{{ user.device_name }}</td>
                    <td>
                        <StatusPill v-if="user.enabled" variant="good" icon="check">Enabled</StatusPill>
                        <StatusPill v-else icon="minus">Disabled</StatusPill>
                    </td>
                    <td class="act">
                        <Button size="sm" icon="edit" :aria-label="editLabel(user)" :data-edit-id="user.id" @click="(e) => emit('edit', user, e.currentTarget)">Edit</Button>
                    </td>
                </tr>
            </tbody>
        </table>
    </div>
</template>
