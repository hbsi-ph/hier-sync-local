<script setup>
// `bare` drops the card chrome, for an empty state that sits inside a card already (no card in a card).
defineProps({ title: String, level: { type: String, default: 'h2' }, bare: Boolean });
</script>

<template>
    <div class="empty" :class="{ card: !bare }">
        <component :is="level">{{ title }}</component>
        <p><slot /></p>
        <slot name="action" />
    </div>
</template>
