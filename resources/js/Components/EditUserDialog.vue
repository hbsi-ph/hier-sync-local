<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useForm } from '@inertiajs/vue3';
import Button from './Button.vue';
import Dialog from './Dialog.vue';
import FormField from './FormField.vue';
import Icon from './Icon.vue';
import Switch from './Switch.vue';
import { SLOW_AFTER_MS, cardText } from '../utils/users';

/**
 * Edit a person on the terminal: name, card number, enabled. The save writes to the device INSIDE the request, so it
 * can take several seconds: while it runs the dialog is locked (no Esc, fields read-only, no double submit) and a
 * polite status line says "Saving to device…" at once, then the visible "Still waiting for the device…" after 8 s.
 * A flash error is a SUCCESSFUL Inertia visit, so success is only a visit without `flash.error` and without field
 * errors; a device failure keeps the dialog open with the typed values. Field errors come from the `user` bag
 * (including the server's duplicate-card message on Card number).
 */
const props = defineProps({
    modelValue: Boolean,
    user: { type: Object, default: null },
    returnFocus: { type: [Object, Function], default: null },
});
const emit = defineEmits(['update:modelValue', 'saving', 'settled']);

const form = useForm({ name: '', card_number: '', enabled: true });
const fields = ref({});
const saveButton = ref(null);
const status = ref('');
const slow = ref(false);
let timer = null;

// Re-seed from the clicked row on every open: abandoned edits are dropped, a save shows fresh values.
watch(() => props.modelValue, (open) => {
    if (!open) return;
    form.clearErrors();
    form.defaults({
        name: props.user?.shown_name ?? '',
        card_number: props.user ? (cardText(props.user) ?? '') : '',
        enabled: !!props.user?.enabled,
    });
    form.reset();
    status.value = '';
    slow.value = false;
});

const clearTimer = () => {
    clearTimeout(timer);
    timer = null;
};
onBeforeUnmount(clearTimer);

function focusFirstInvalid() {
    nextTick(() => {
        const first = ['name', 'card_number', 'enabled'].find((k) => form.errors[k]);
        if (first) (fields.value[first] ?? fields.value.name)?.focus();
    });
}

function submit() {
    if (form.processing || !props.user) return; // Enter on an aria-disabled submit still submits a form
    const id = props.user.id;
    status.value = 'Saving to device…';
    slow.value = false;
    clearTimer();
    timer = setTimeout(() => {
        slow.value = true;
        status.value = 'Still waiting for the device…';
    }, SLOW_AFTER_MS);
    emit('saving', id);
    form.put(`/users/${id}`, {
        errorBag: 'user',
        preserveScroll: true,
        onSuccess: (page) => {
            if (page?.props?.flash?.error) {
                // Device failure or partial write: the toast says why; stay open, keep the values, put focus on Save.
                nextTick(() => saveButton.value?.$el?.focus());
                return;
            }
            emit('update:modelValue', false);
        },
        onError: focusFirstInvalid,
        onFinish: () => {
            clearTimer();
            slow.value = false;
            status.value = '';
            emit('settled', id);
        },
    });
}
</script>

<template>
    <Dialog
        :model-value="modelValue"
        title="Edit user"
        :subtitle="user ? `#${user.enroll_number} on ${user.device_name}` : ''"
        :persistent="form.processing"
        :return-focus="returnFocus"
        form
        @update:model-value="(v) => emit('update:modelValue', v)"
        @submit="submit"
    >
        <FormField
            :ref="(el) => (fields.name = el)" v-model="form.name" label="Name" name="name" maxlength="60" :readonly="form.processing"
            hint="Older terminals keep only the first 8 characters. The full name is kept in this app." :error="form.errors.name"
        />
        <FormField
            :ref="(el) => (fields.card_number = el)" v-model="form.card_number" label="Card number" name="card_number" inputmode="numeric" maxlength="10" digits
            :readonly="form.processing" hint="Leave blank or enter 0 to clear the card" :error="form.errors.card_number"
        />
        <div class="swrow">
            <Switch v-model="form.enabled" label="Enabled" show-label :show-state="false" :blocked="form.processing" describedby="user-enabled-note" />
            <p id="user-enabled-note" class="desc">A disabled user can't punch on the device</p>
            <p v-if="form.errors.enabled" class="err"><Icon name="alert" /><span>{{ form.errors.enabled }}</span></p>
        </div>
        <p role="status" :class="slow ? 'dstat' : 'sr-only'" data-testid="dialog-status"><Icon v-if="slow" name="info" /><span>{{ status }}</span></p>
        <template #footer>
            <Button :blocked="form.processing" @click="emit('update:modelValue', false)">Cancel</Button>
            <Button ref="saveButton" type="submit" variant="primary" :busy="form.processing">{{ form.processing ? 'Saving to device…' : 'Save to device' }}</Button>
        </template>
    </Dialog>
</template>
