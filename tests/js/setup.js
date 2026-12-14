// jsdom polyfills for the browser APIs the components rely on.
import { enableAutoUnmount } from '@vue/test-utils';
import { afterEach, vi } from 'vitest';

// Unmount every mounted wrapper after each test (the shared 60 s clock counts its users).
enableAutoUnmount(afterEach);

if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
}
if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close() {
        if (!this.hasAttribute('open')) return;
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
    };
}

window.matchMedia ??= (query) => ({
    matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
});
window.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
window.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);

afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
});
