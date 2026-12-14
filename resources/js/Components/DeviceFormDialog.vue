<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { useForm } from '@inertiajs/vue3';
import Button from './Button.vue';
import Dialog from './Dialog.vue';
import FormField from './FormField.vue';

/** Add / Edit device. Validation is the server's: errors show inline, typed input is kept, the dialog stays open. */
const props = defineProps({
    modelValue: Boolean,
    device: { type: Object, default: null }, // null = add
    returnFocus: { type: [Object, Function], default: null },
});
const emit = defineEmits(['update:modelValue']);

const form = useForm({ name: '', ip: '', port: '4370', machine_number: '1' });
const isEdit = computed(() => !!props.device);
const fields = ref({});
const dialog = ref(null);

watch(() => props.modelValue, (open) => {
    if (!open) return;
    form.clearErrors();
    form.defaults({
        name: props.device?.name ?? '',
        ip: props.device?.ip ?? '',
        port: String(props.device?.port ?? 4370),
        machine_number: String(props.device?.machine_number ?? 1),
    });
    form.reset();
});

function focusFirstInvalid() {
    nextTick(() => {
        const first = ['name', 'ip', 'port', 'machine_number'].find((k) => form.errors[k]);
        if (first) fields.value[first]?.focus();
    });
}

function submit() {
    if (form.processing) return; // Enter on an aria-disabled submit button still submits a form
    const options = {
        preserveScroll: true,
        onSuccess: () => emit('update:modelValue', false),
        onError: focusFirstInvalid,
    };
    if (isEdit.value) form.put(`/devices/${props.device.id}`, options);
    else form.post('/devices', options);
}
</script>

<template>
    <Dialog
        ref="dialog"
        :model-value="modelValue"
        :title="isEdit ? 'Edit device' : 'Add device'"
        :persistent="form.processing"
        :return-focus="returnFocus"
        form
        @update:model-value="(v) => emit('update:modelValue', v)"
        @submit="submit"
    >
        <p class="lead">All fields are required.</p>
        <FormField :ref="(el) => (fields.name = el)" v-model="form.name" label="Device name" hint="Shown on the device card." placeholder="Main entrance" name="name" required :error="form.errors.name" />
        <FormField
            :ref="(el) => (fields.ip = el)" v-model="form.ip" label="IP address or hostname" name="ip" placeholder="192.168.1.201" required
            hint="Find the IP on the terminal under Comm. → Ethernet." :error="form.errors.ip"
        />
        <div class="two">
            <FormField :ref="(el) => (fields.port = el)" v-model="form.port" label="Port" name="port" inputmode="numeric" required hint="1 to 65535." :error="form.errors.port" />
            <FormField
                :ref="(el) => (fields.machine_number = el)" v-model="form.machine_number" label="Machine number" name="machine_number" inputmode="numeric" required
                hint="1 or higher." :error="form.errors.machine_number"
            />
        </div>
        <template #footer>
            <Button :blocked="form.processing" @click="emit('update:modelValue', false)">Cancel</Button>
            <Button type="submit" variant="primary" :busy="form.processing">{{ form.processing ? (isEdit ? 'Saving changes…' : 'Adding device…') : (isEdit ? 'Save changes' : 'Add device') }}</Button>
        </template>
    </Dialog>
</template>
