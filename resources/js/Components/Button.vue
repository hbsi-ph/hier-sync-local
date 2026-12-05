<script setup>
import Icon from './Icon.vue';
import Spinner from './Spinner.vue';

/**
 * Native button. Busy or paused controls use aria-disabled (still focusable, so focus is never lost)
 * and activation is blocked here, in one place: no click is emitted and a submit is prevented.
 */
const props = defineProps({
    variant: { type: String, default: 'secondary' }, // primary | secondary | danger | link
    size: { type: String, default: 'md' }, // md | sm
    type: { type: String, default: 'button' },
    icon: { type: String, default: null },
    busy: Boolean,
    blocked: Boolean, // paused because another action is running
});
const emit = defineEmits(['click']);

function onClick(e) {
    if (props.busy || props.blocked) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
    }
    emit('click', e);
}
</script>

<template>
    <button
        :type="type"
        class="btn"
        :class="[variant === 'secondary' ? '' : variant, size === 'sm' ? 'sm' : '']"
        :aria-disabled="busy || blocked ? 'true' : undefined"
        :aria-busy="busy ? 'true' : undefined"
        @click="onClick"
    >
        <Spinner v-if="busy" />
        <Icon v-if="icon && !busy" :name="icon" class="ic" />
        <slot />
    </button>
</template>
