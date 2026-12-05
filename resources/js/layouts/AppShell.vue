<script setup>
import { computed } from 'vue';
import { Link, usePage } from '@inertiajs/vue3';
import lockupDark from '../../branding/logo/02-Lockup-Horizontal/SVG/Sync-Lockup-Horizontal-Full-Colour-On-Dark.svg?url';
import symbolSimple from '../../branding/logo/05-Favicon/SVG/Sync-Favicon-32.svg?url';
import Icon from '../Components/Icon.vue';
import ToastRegion from '../Components/ToastRegion.vue';
import Tooltip from '../Components/Tooltip.vue';
import { useInertiaFeedback } from '../Composables/useInertiaFeedback';

const page = usePage();
useInertiaFeedback(page.props.flash);

// Devices, Users, Payroll Sync, Sync logs and Settings are Inertia pages. Attendance is still a Blade page: a plain link, full page load.
const items = [
    { href: '/devices', label: 'Devices', icon: 'cpu', inertia: true },
    { href: '/users', label: 'Users', icon: 'users', inertia: true },
    { href: '/attendance', label: 'Attendance', icon: 'list' },
    { href: '/payroll-sync', label: 'Payroll Sync', icon: 'sync', inertia: true },
    { href: '/sync-logs', label: 'Sync logs', icon: 'file', inertia: true },
    { href: '/settings', label: 'Settings', icon: 'settings', inertia: true },
];
const isActive = (href) => page.url === href || page.url.startsWith(`${href}/`) || page.url.startsWith(`${href}?`);
const version = computed(() => page.props.appVersion);

</script>

<template>
    <a class="skip" href="#main" @click.prevent="$refs.main.focus()">Skip to main content</a>
    <div class="app">
        <header class="side">
            <div class="logo">
                <img class="logo-full" :src="lockupDark" alt="Hier Sync" width="164" height="64">
                <img class="logo-sym" :src="symbolSimple" alt="Hier Sync" width="32" height="32">
            </div>
            <nav aria-label="Main">
                <ul>
                    <li v-for="item in items" :key="item.href">
                        <component
                            :is="item.inertia ? Link : 'a'"
                            :href="item.href"
                            :aria-current="isActive(item.href) ? 'page' : undefined"
                            :data-tip="item.label"
                            data-tip-side="right"
                            data-tip-rail
                        >
                            <Icon :name="item.icon" />
                            <span class="lbl">{{ item.label }}</span>
                        </component>
                    </li>
                </ul>
            </nav>
            <div class="side-foot">
                <span class="ver-full">Version {{ version }}</span><span class="ver-rail">v{{ version }}</span>
                <span class="sdk">ZKTeco SDK 6.3.1.37</span>
            </div>
        </header>

        <main id="main" ref="main" tabindex="-1">
            <div class="content">
                <slot />
            </div>
        </main>
    </div>

    <ToastRegion />
    <Tooltip />
</template>
