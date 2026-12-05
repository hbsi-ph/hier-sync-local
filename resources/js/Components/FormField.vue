<script setup>
import { computed, ref, useId } from 'vue';
import Icon from './Icon.vue';

/**
 * Labelled input. Slots: `side` (beside the label, e.g. a status pill) and `after` (under the input, above
 * the hint). `describedby` appends ids of outside elements (pill, notes) to the field description.
 */
const props = defineProps({
    label: { type: String, required: true },
    hint: String,
    error: String,
    invalid: Boolean, // aria-invalid without an own message (a shared error element lives outside the field)
    required: Boolean,
    type: { type: String, default: 'text' },
    inputmode: String,
    placeholder: String,
    autocomplete: { type: String, default: 'off' },
    name: String,
    min: [Number, String],
    max: [Number, String],
    step: [Number, String],
    maxlength: [Number, String],
    describedby: String,
});
const model = defineModel({ type: [String, Number], default: '' });
const uid = useId();
const id = computed(() => `f-${uid}`);
const input = ref(null);
// Error first, then the hint, then outside ids, so a screen reader reads what is wrong before the help text.
const described = computed(() => [props.error ? `${id.value}-e` : null, props.hint ? `${id.value}-h` : null, props.describedby].filter(Boolean).join(' ') || undefined);

// badInput: a half-typed date reports an empty value but `validity.badInput === true`.
defineExpose({ focus: () => input.value?.focus(), badInput: () => input.value?.validity?.badInput === true, id });
</script>

<template>
    <div class="field">
        <div v-if="$slots.side" class="labrow">
            <label :for="id">{{ label }}</label>
            <slot name="side" />
        </div>
        <label v-else :for="id">{{ label }}</label>
        <input
            :id="id"
            ref="input"
            v-model="model"
            :type="type"
            :name="name"
            :inputmode="inputmode"
            :placeholder="placeholder"
            :autocomplete="autocomplete"
            :min="min"
            :max="max"
            :step="step"
            :maxlength="maxlength"
            :aria-required="required ? 'true' : undefined"
            :aria-invalid="error || invalid ? 'true' : undefined"
            :aria-describedby="described"
        >
        <slot name="after" />
        <p v-if="hint" :id="`${id}-h`" class="hint">{{ hint }}</p>
        <p v-if="error" :id="`${id}-e`" class="err"><Icon name="alert" /><span>{{ error }}</span></p>
    </div>
</template>
