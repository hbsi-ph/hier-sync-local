<script setup>
import { computed } from 'vue';
import { ICONS } from '../utils/icons';

const props = defineProps({ name: { type: String, required: true } });
const markup = computed(() => ICONS[props.name] ?? '');
</script>

<template>
    <svg class="i" viewBox="0 0 24 24" aria-hidden="true" focusable="false" v-html="markup" />
</template>
