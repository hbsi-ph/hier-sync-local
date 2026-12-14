import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

// Unit tests only need the Vue SFC compiler: no Laravel plugin (it writes public/hot) and no Tailwind.
export default defineConfig({
    plugins: [vue()],
    test: {
        environment: 'jsdom',
        setupFiles: ['tests/js/setup.js'],
        include: ['tests/js/**/*.spec.js'],
        restoreMocks: true,
    },
});
