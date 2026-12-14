<script setup>
import { computed, ref, useId } from 'vue';
import Icon from './Icon.vue';
import { CARD_MAX, digitsOnly } from '../utils/users';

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
    readonly: Boolean, // read-only while a request runs: still focusable and announced, unlike disabled
    digits: Boolean, // digits 0-9 only (typed, pasted, dropped, IME), capped at maxlength or 10
});
const model = defineModel({ type: [String, Number], default: '' });
const uid = useId();
const id = computed(() => `f-${uid}`);
const input = ref(null);
// Error first, then the hint, then outside ids, so a screen reader reads what is wrong before the help text.
const described = computed(() => [props.error ? `${id.value}-e` : null, props.hint ? `${id.value}-h` : null, props.describedby].filter(Boolean).join(' ') || undefined);

// Like v-model on a number input: a numeric value is stored as a number (the native input cast it before).
const cast = (v) => { if (props.type !== 'number') return v; const n = parseFloat(v); return Number.isNaN(n) ? v : n; };
const clean = (v) => (props.digits ? digitsOnly(v).slice(0, Number(props.maxlength) || CARD_MAX) : v);

// Every change comes through here: it covers typing, paste, drag and drop and IME composition end.
function onInput(e) {
    if (e.isComposing) { model.value = cast(e.target.value); return; } // wait for the composition to end, then clean
    const v = clean(e.target.value);
    if (v !== e.target.value) e.target.value = v;
    model.value = cast(v);
}

// Paste: strip non-digits from the clipboard text BEFORE maxlength can cut the raw text, so a pasted "12 34 56 78 90" keeps ten digits.
function onPaste(e) {
    if (!props.digits || props.readonly) return;
    e.preventDefault();
    const el = e.target;
    const text = digitsOnly((e.clipboardData ?? window.clipboardData)?.getData('text'));
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const next = clean(el.value.slice(0, start) + text + el.value.slice(end));
    el.value = next;
    const pos = Math.min(next.length, start + text.length);
    el.setSelectionRange?.(pos, pos);
    model.value = next;
}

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
            :value="model"
            :type="type"
            :name="name"
            :inputmode="inputmode"
            :placeholder="placeholder"
            :autocomplete="autocomplete"
            :min="min"
            :max="max"
            :step="step"
            :maxlength="maxlength"
            :readonly="readonly || undefined"
            :aria-required="required ? 'true' : undefined"
            :aria-invalid="error || invalid ? 'true' : undefined"
            :aria-describedby="described"
            @input="onInput"
            @compositionend="onInput"
            @paste="onPaste"
        >
        <slot name="after" />
        <p v-if="hint" :id="`${id}-h`" class="hint">{{ hint }}</p>
        <p v-if="error" :id="`${id}-e`" class="err"><Icon name="alert" /><span>{{ error }}</span></p>
    </div>
</template>
