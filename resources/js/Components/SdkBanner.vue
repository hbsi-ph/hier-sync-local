<script setup>
import { ref } from 'vue';
import { router } from '@inertiajs/vue3';
import Button from './Button.vue';
import Icon from './Icon.vue';

// "SDK not ready" banner. The Register button shows only when the SDK is not registered.
defineProps({ problem: { type: String, required: true }, registered: Boolean });
const busy = ref(false);

function register() {
    if (busy.value) return;
    busy.value = true;
    router.post('/sdk/register', {}, { preserveScroll: true, onFinish: () => { busy.value = false; } });
}
</script>

<template>
    <div class="banner">
        <div class="m"><Icon name="alert" /><span><strong>SDK not ready:</strong> {{ problem }}</span></div>
        <Button v-if="!registered" variant="primary" size="sm" :busy="busy" @click="register">{{ busy ? 'Waiting for permission…' : 'Register SDK' }}</Button>
    </div>
</template>
