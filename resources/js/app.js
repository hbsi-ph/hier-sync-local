import '../css/app.css';

import { createApp, h } from 'vue';
import { createInertiaApp } from '@inertiajs/vue3';
import AppShell from './layouts/AppShell.vue';

// Pages live in resources/js/Pages/**; the component name sent by the server
// (e.g. "Devices/Index") maps to resources/js/Pages/Devices/Index.vue.
const pages = import.meta.glob('./Pages/**/*.vue');

createInertiaApp({
    // Navigation progress bar uses a design token (no hard-coded colour).
    progress: { color: 'var(--brand)' },
    resolve: async (name) => {
        const page = pages[`./Pages/${name}.vue`];
        if (!page) {
            throw new Error(`Inertia page not found: ${name}`);
        }
        const module = await page();
        module.default.layout ??= AppShell;
        return module;
    },
    setup({ el, App, props, plugin }) {
        createApp({ render: () => h(App, props) })
            .use(plugin)
            .mount(el);
    },
});
