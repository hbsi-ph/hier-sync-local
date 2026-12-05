<script setup>
import { computed, ref, useId } from 'vue';
import Icon from './Icon.vue';

const props = defineProps({
    label: { type: String, required: true },
    hint: String,
    error: String,
    required: Boolean,
    type: { type: String, default: 'text' },
    inputmode: String,
    placeholder: String,
    autocomplete: { type: String, default: 'off' },
    name: String,
});
const model = defineModel({ type: [String, Number], default: '' });
const uid = useId();
const id = computed(() => `f-${uid}`);
const input = ref(null);
// Error first, then the hint, so a screen reader reads what is wrong before the help text.
const describedby = computed(() => [props.error ? `${id.value}-e` : null, props.hint ? `${id.value}-h` : null].filter(Boolean).join(' ') || undefined);

defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
    <div class="field">
        <label :for="id">{{ label }}</label>
        <input
            :id="id"
            ref="input"
            v-model="model"
            :type="type"
            :name="name"
            :inputmode="inputmode"
            :placeholder="placeholder"
            :autocomplete="autocomplete"
            :aria-required="required ? 'true' : undefined"
            :aria-invalid="error ? 'true' : undefined"
            :aria-describedby="describedby"
        >
        <p v-if="hint" :id="`${id}-h`" class="hint">{{ hint }}</p>
        <p v-if="error" :id="`${id}-e`" class="err"><Icon name="alert" /><span>{{ error }}</span></p>
    </div>
</template>
