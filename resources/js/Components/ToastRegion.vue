<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import Toast from './Toast.vue';
import { useToasts } from '../Composables/useToasts';

/**
 * Both live regions exist at load: role="alert" (errors, assertive) and role="status" (everything else, polite).
 * At most 3 toasts are visible; surplus errors collapse into one "N more errors" row (Show, Dismiss all) that sits
 * outside the live regions. The region is teleported into the open modal dialog (see Dialog) so it is never inert
 * while a modal is open. Its height is published as --toast-h so page content and dialogs reserve room and a toast
 * can never hide the focused control (WCAG 2.4.11).
 */
const { toasts, collapsed, host, dismiss, dismissCollapsed, clearCollapsed } = useToasts();
const region = ref(null);
const showMore = ref(false);
const target = computed(() => host.value ?? 'body');
const errors = computed(() => toasts.value.filter((t) => t.kind === 'error'));
const others = computed(() => toasts.value.filter((t) => t.kind !== 'error'));
const moreWord = computed(() => `${collapsed.value.length} more ${collapsed.value.length === 1 ? 'error' : 'errors'}`);
const open = computed(() => showMore.value && collapsed.value.length > 0);

let returnFocus = null;
let observer = null;

function measure() {
    const h = region.value?.offsetHeight ?? 0;
    document.documentElement.style.setProperty('--toast-h', h ? `${h + 16}px` : '0px');
}
function onFocusin(e) {
    if (!e.relatedTarget || !region.value.contains(e.relatedTarget)) returnFocus = e.relatedTarget;
}
function focusFallback() {
    const next = region.value?.querySelector('.toast button, .more-row button');
    const back = next ?? (returnFocus?.isConnected ? returnFocus : document.getElementById('page-title'));
    back?.focus();
}
function remove(t) {
    const hadFocus = document.getElementById(`toast-${t.id}`)?.contains(document.activeElement);
    dismiss(t.id);
    if (hadFocus) nextTick(focusFallback);
}
function removeCollapsed(t) {
    dismissCollapsed(t.id);
    nextTick(() => (collapsed.value.length ? region.value?.querySelector('[data-more="show"]')?.focus() : focusFallback()));
}
function dismissAll() {
    clearCollapsed();
    showMore.value = false;
    nextTick(focusFallback);
}

onMounted(() => {
    observer = new ResizeObserver(measure);
    observer.observe(region.value);
    measure();
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
    <Teleport :to="target">
        <div id="toast-region" ref="region" class="toast-region" @focusin="onFocusin">
            <div v-if="collapsed.length">
                <div class="more-row" data-testid="more-errors">
                    <span class="mc">{{ moreWord }}</span>
                    <button
                        type="button" class="btn sm" data-more="show"
                        :aria-expanded="open ? 'true' : 'false'"
                        :aria-label="`${open ? 'Hide' : 'Show'} ${moreWord}`"
                        @click="showMore = !showMore"
                    >{{ open ? 'Hide' : 'Show' }}</button>
                    <button type="button" class="btn sm" data-more="dismiss" :aria-label="`Dismiss all, ${moreWord}`" @click="dismissAll">Dismiss all</button>
                </div>
                <div v-if="open" class="more-list">
                    <Toast v-for="t in collapsed" :key="t.id" kind="error" :message="t.message" :title="t.title" @dismiss="removeCollapsed(t)" />
                </div>
            </div>
            <div role="alert" aria-live="assertive" aria-atomic="false">
                <div v-for="t in errors" :id="`toast-${t.id}`" :key="t.id">
                    <Toast kind="error" :message="t.message" :title="t.title" @dismiss="remove(t)" />
                </div>
            </div>
            <div role="status" aria-live="polite" aria-atomic="false">
                <div v-for="t in others" :id="`toast-${t.id}`" :key="t.id">
                    <Toast :kind="t.kind" :message="t.message" :title="t.title" @dismiss="remove(t)" />
                </div>
            </div>
        </div>
    </Teleport>
</template>
