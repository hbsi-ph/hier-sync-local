import { reactive, ref } from 'vue';
import { apiFetch } from '../utils/api';

/**
 * Connection status of every device, probed ONE AT A TIME (the local PHP server is single threaded).
 * No periodic polling: probes run on page load, after a Test action and on Recheck.
 */
export function useConnectionProbe({ request = apiFetch, nameOf = () => 'Device' } = {}) {
    const status = reactive({}); // id -> 'checking' | 'connected' | 'unreachable'
    const announcements = ref([]); // [{id, text}] for the page-level polite live region
    const queue = [];
    let running = false;
    let seq = 0;
    let stopped = false;

    function announce(id, text) {
        const item = { id: ++seq, text: `${nameOf(id)}: ${text}` };
        announcements.value.push(item);
        setTimeout(() => { announcements.value = announcements.value.filter((a) => a !== item); }, 10000);
    }

    async function run() {
        if (running) return;
        running = true;
        while (queue.length && !stopped) {
            const id = queue.shift();
            let result = 'unreachable';
            try {
                const res = await request(`/devices/${id}/status`);
                if (res.ok && res.data?.connected) result = 'connected';
            } catch { /* network failure: shown as Unreachable, never stuck on Checking */ }
            if (stopped) break;
            status[id] = result;
            announce(id, result === 'connected' ? 'Device link connected' : 'Device link unreachable');
        }
        running = false;
    }

    function probe(id) {
        status[id] = 'checking';
        if (!queue.includes(id)) queue.push(id);
        run();
    }

    return {
        status,
        announcements,
        probe,
        probeAll: (ids) => ids.forEach(probe),
        stop: () => { stopped = true; queue.length = 0; },
    };
}
