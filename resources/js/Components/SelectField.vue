<script setup>
import { computed, ref, useId } from 'vue';
import Icon from './Icon.vue';

/**
 * Labelled native select (the OS popup stays native and follows color-scheme) with a chevron.
 * `options` are { value, label }; `allLabel` adds the empty first option ("All devices").
 */
const props = defineProps({
    label: { type: String, required: true },
    options: { type: Array, default: () => [] },
    allLabel: String,
    error: String,
    name: String,
});
const model = defineModel({ type: [String, Number], default: '' });
const uid = useId();
const id = computed(() => `s-${uid}`);
const select = ref(null);
const described = computed(() => (props.error ? `${id.value}-e` : undefined));

defineExpose({ focus: () => select.value?.focus(), id });
</script>

<template>
    <div class="field">
        <label :for="id">{{ label }}</label>
        <div class="sel">
            <select :id="id" ref="select" v-model="model" :name="name" :aria-invalid="error ? 'true' : undefined" :aria-describedby="described">
                <option v-if="allLabel" value="">{{ allLabel }}</option>
                <option v-for="o in options" :key="o.value" :value="String(o.value)">{{ o.label }}</option>
            </select>
            <Icon name="chev" />
        </div>
        <p v-if="error" :id="`${id}-e`" class="err"><Icon name="alert" /><span>{{ error }}</span></p>
    </div>
</template>
