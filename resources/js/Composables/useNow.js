import { onScopeDispose, ref } from 'vue';

// One shared clock that ticks every 60 s, so relative times refresh without a reload.
const now = ref(Date.now());
let users = 0;
let timer = 0;

export function useNow() {
    if (users++ === 0) {
        now.value = Date.now(); // never start from a stale value after all users unmounted
        timer = setInterval(() => { now.value = Date.now(); }, 60000);
    }
    onScopeDispose(() => {
        if (--users === 0) clearInterval(timer);
    });
    return now;
}
