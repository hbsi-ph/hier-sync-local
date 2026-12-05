<script setup>
import { ICONS } from '../utils/icons';
</script>

<template>
    <span class="spin" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false" v-html="ICONS.spin" />
    </span>
</template>
