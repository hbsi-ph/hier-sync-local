import { ref } from 'vue';

/**
 * Delegated tooltip for any element with data-tip (rail nav items, times, cut messages).
 * WCAG 1.4.13: shown on hover and on keyboard focus, hoverable, dismissible with Esc without moving focus,
 * persistent. A tooltip opened by keyboard focus stays open while focus stays on its trigger, even if the
 * pointer passes over it and leaves (R2-10); only a hover-opened tooltip closes when the pointer leaves.
 */
export const tip = ref({ visible: false, text: '', x: 0, y: 0 });
let target = null;
let source = null; // 'hover' | 'focus'
let hideTimer = 0;
let installed = false;
let railQuery = null;

function show(el, how, tipEl) {
    if (el.dataset.tipRail !== undefined && !railQuery.matches) return;
    if (document.querySelector('dialog[open]')) return;
    clearTimeout(hideTimer);
    if (target && target !== el) target.removeAttribute('aria-describedby');
    // keyboard focus wins: hovering an already focused trigger keeps the tooltip tied to focus
    source = target === el && source === 'focus' ? 'focus' : how;
    target = el;
    if (el.dataset.tipDescribe !== undefined) el.setAttribute('aria-describedby', 'tip');
    tip.value = { ...tip.value, visible: true, text: el.dataset.tip };
    requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const t = tipEl()?.getBoundingClientRect() ?? { width: 0, height: 0 };
        const side = el.dataset.tipSide === 'right';
        let x = side ? r.right + 8 : r.left + r.width / 2 - t.width / 2;
        let y = side ? r.top + r.height / 2 - t.height / 2 : r.top - t.height - 6;
        if (y < 4) y = r.bottom + 6;
        x = Math.max(4, Math.min(x, window.innerWidth - t.width - 4));
        tip.value = { ...tip.value, x, y };
    });
}

export function hideTip(now = true) {
    clearTimeout(hideTimer);
    const go = () => {
        tip.value = { ...tip.value, visible: false };
        target?.removeAttribute('aria-describedby');
        target = null;
        source = null;
    };
    if (now) go(); else hideTimer = setTimeout(go, 160);
}

export const describedTarget = () => target;
export const tipSource = () => source;

export function installTooltips(tipEl) {
    if (installed) return () => {};
    installed = true;
    railQuery = window.matchMedia('(max-width: 859.98px)');
    const over = (e) => {
        if (e.target.closest?.('#tip')) { clearTimeout(hideTimer); return; }
        const t = e.target.closest?.('[data-tip]');
        if (t) show(t, 'hover', tipEl);
        else if (target && source === 'hover') hideTip(false);
    };
    const focusin = (e) => {
        const t = e.target.closest?.('[data-tip]');
        if (t) show(t, 'focus', tipEl); else hideTip(true);
    };
    const focusout = () => hideTip(true);
    const key = (e) => { if (e.key === 'Escape' && tip.value.visible) hideTip(true); };
    document.addEventListener('pointerover', over);
    document.addEventListener('focusin', focusin);
    document.addEventListener('focusout', focusout);
    document.addEventListener('keydown', key, true);
    return () => {
        document.removeEventListener('pointerover', over);
        document.removeEventListener('focusin', focusin);
        document.removeEventListener('focusout', focusout);
        document.removeEventListener('keydown', key, true);
        installed = false;
        hideTip(true);
    };
}
