<script setup>
import { ref } from 'vue';
import { router } from '@inertiajs/vue3';
import Button from './Button.vue';
import Dialog from './Dialog.vue';

/**
 * Confirm removal. Initial focus is on Cancel (least destructive). A delete the server refuses because the
 * device is busy comes back as flash.error: the dialog closes, the toast shows the message, the card stays.
 */
const props = defineProps({
    modelValue: Boolean,
    device: { type: Object, default: null },
    returnFocus: { type: [Object, Function], default: null },
});
const emit = defineEmits(['update:modelValue']);
const processing = ref(false);

function confirm() {
    if (processing.value || !props.device) return;
    processing.value = true;
    router.delete(`/devices/${props.device.id}`, {
        preserveScroll: true,
        onSuccess: () => emit('update:modelValue', false),
        onFinish: () => { processing.value = false; },
    });
}
</script>

<template>
    <Dialog
        :model-value="modelValue"
        title="Remove device?"
        :persistent="processing"
        :return-focus="returnFocus"
        describedby="remove-desc"
        @update:model-value="(v) => emit('update:modelValue', v)"
    >
        <div v-if="device" id="remove-desc">
            <p>Remove <strong>{{ device.name }}</strong> ({{ device.ip }}) from Hier Sync Local?</p>
            <p class="lead lead-gap">
                Its attendance logs and device users stored in this app are deleted too. This cannot be undone. Nothing is changed on the terminal itself.
            </p>
        </div>
        <template #footer>
            <Button data-autofocus :blocked="processing" @click="emit('update:modelValue', false)">Cancel</Button>
            <Button variant="danger" :busy="processing" @click="confirm">{{ processing ? 'Removing…' : 'Remove device' }}</Button>
        </template>
    </Dialog>
</template>
