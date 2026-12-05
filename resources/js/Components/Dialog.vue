<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useToasts } from '../Composables/useToasts';

/**
 * Modal built on native dialog.showModal(): background inert, Esc closes, aria-labelledby title.
 * Extras: Tab and Shift+Tab wrap inside the dialog (Electron has no browser UI to absorb the wrap),
 * focus returns to the opener (or `returnFocus`) and falls back to #page-title when it is gone,
 * backdrop click does NOT close, Esc is ignored while `persistent` (a request is in flight),
 * and the toast region is hosted inside the open dialog so it stays interactive and announced.
 * Mark the initial focus target with data-autofocus; otherwise the first tabbable element is used.
 */
const props = defineProps({
    modelValue: Boolean,
    title: { type: String, required: true },
    persistent: Boolean,
    form: Boolean,
    returnFocus: { type: [Object, Function], default: null }, // element or () => element
    describedby: String,
    subtitle: String, // a muted line under the title; also the dialog's description unless `describedby` is given
});
const emit = defineEmits(['update:modelValue', 'submit', 'closed']);

const el = ref(null);
const uid = useId();
const titleId = `dlg-${uid}`;
const subId = `dlg-${uid}-sub`;
const toasts = useToasts();
let opener = null;

const TABBABLE = 'a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])';
const tabbables = () => [...el.value.querySelectorAll(TABBABLE)].filter(
    (n) => !n.hidden && n.tabIndex >= 0 && !n.closest('[hidden]') && n.getAttribute('aria-hidden') !== 'true' && !n.disabled,
);

function open() {
    if (!el.value || el.value.open) return;
    opener = document.activeElement;
    el.value.showModal();
    toasts.setHost(el.value);
    nextTick(() => {
        const target = el.value.querySelector('[data-autofocus]') ?? tabbables()[0];
        target?.focus();
    });
}

function restoreFocus() {
    const r = typeof props.returnFocus === 'function' ? props.returnFocus() : props.returnFocus;
    const target = [r, opener].find((n) => n && n.isConnected && !n.closest?.('[hidden]'));
    (target ?? document.getElementById('page-title'))?.focus();
}

function close() {
    if (el.value?.open) el.value.close();
}

watch(() => props.modelValue, (v) => (v ? open() : close()), { flush: 'post' });
onMounted(() => { if (props.modelValue) open(); });

function onCancel(e) {
    // Esc: stay open while a request is in flight.
    if (props.persistent) {
        e.preventDefault();
        return;
    }
    emit('update:modelValue', false);
}
function onClose() {
    toasts.setHost(null);
    if (props.modelValue) emit('update:modelValue', false);
    restoreFocus();
    emit('closed');
}
function onKeydown(e) {
    if (e.key !== 'Tab') return;
    const list = tabbables();
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && (document.activeElement === first || !el.value.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
    }
}
function onSubmit(e) {
    e.preventDefault();
    emit('submit', e);
}

onBeforeUnmount(() => {
    if (toasts.host.value === el.value) toasts.setHost(null);
});
defineExpose({ close, el });
</script>

<template>
    <dialog ref="el" :aria-labelledby="titleId" :aria-describedby="describedby ?? (subtitle ? subId : undefined)" @cancel="onCancel" @close="onClose" @keydown="onKeydown">
        <component :is="form ? 'form' : 'div'" class="dform" novalidate @submit="onSubmit">
            <div class="dlg-body">
                <h2 :id="titleId">{{ title }}</h2>
                <p v-if="subtitle" :id="subId" class="lead dlg-sub">{{ subtitle }}</p>
                <slot />
            </div>
            <div class="dlg-foot"><slot name="footer" /></div>
        </component>
    </dialog>
</template>
