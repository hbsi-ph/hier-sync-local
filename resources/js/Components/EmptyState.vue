<script setup>
defineProps({ title: String, level: { type: String, default: 'h2' } });
</script>

<template>
    <div class="card empty">
        <component :is="level">{{ title }}</component>
        <p><slot /></p>
        <slot name="action" />
    </div>
</template>
