<script setup>
import { formatNumber } from '../utils/time';

// One cell of the stats strip. Value then label in DOM order, so a screen reader reads "3 Devices".
defineProps({ label: String, value: { type: Number, default: 0 } });
</script>

<template>
    <li class="stat">
        <span class="v">{{ formatNumber(value) }}</span>
        <span class="l">{{ label }}</span>
    </li>
</template>
