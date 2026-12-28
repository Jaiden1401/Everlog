import { appState } from '../state.js';
import { todayStr } from '../utils.js';

/**
 * Custom dropdowns and date pickers.
 *
 * Every <select class="form-select|journal-input"> and <input type="date|month"> is enhanced in
 * place: the real control stays in the page (hidden), so forms and code that read .value keep
 * working, while people see a themed button and a popover (a bottom sheet on small screens).
 * Add data-native to any control to leave it alone.
 */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON3 = MONTHS.map(m => m.slice(0, 3));
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const LAYOUT_CLASS = /^(m[tbsexy]?-|w-|flex-|col-|align-|d-(?!none)|order-)/;

/* ---------------------------------------------------------------- popover */

let layer = null;
let lastAnchor = null;

function closePopover(refocus = true) {
    if (!layer) return;
    layer.remove();
    layer = null;
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', closeOnResize);
    if (refocus && lastAnchor && document.contains(lastAnchor)) lastAnchor.focus({ preventScroll: true });
    lastAnchor = null;
}
function closeOnResize() { closePopover(false); }
function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closePopover(); }
}

function openPopover(anchor, content, { title = '', className = '' } = {}) {
    closePopover(false);
    lastAnchor = anchor;
    layer = document.createElement('div');
    layer.className = 'cpop-layer';
    const pop = document.createElement('div');
    pop.className = `cpop ${className}`;
    pop.setAttribute('role', 'dialog');
    const sheet = window.innerWidth <= 576;
    pop.classList.toggle('is-sheet', sheet);
    if (sheet && title) {
        const h = document.createElement('div');
        h.className = 'cpop-title';
        h.textContent = title;
        pop.appendChild(h);
    }
    pop.appendChild(content);
    layer.innerHTML = '<div class="cpop-backdrop"></div>';
    layer.appendChild(pop);
    layer.querySelector('.cpop-backdrop').addEventListener('click', () => closePopover());
    const host = document.querySelector('.modal.show .modal-content') || document.body;
    host.appendChild(layer);

    if (!sheet) {
        const r = anchor.getBoundingClientRect();
        pop.style.minWidth = Math.max(r.width, 180) + 'px';
        const ph = pop.offsetHeight;
        const pw = pop.offsetWidth;
        let top = r.bottom + 6;
        if (top + ph > window.innerHeight - 8 && r.top - ph - 6 > 8) top = r.top - ph - 6;
        let left = Math.min(Math.max(8, r.left), window.innerWidth - pw - 8);
        pop.style.top = Math.max(8, top) + 'px';
        pop.style.left = left + 'px';
    }
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', closeOnResize);
    return pop;
}

function fire(el) {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Make `el.value = x` in code refresh the visible label too. */
function hookValue(el, proto, refresh) {
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    Object.defineProperty(el, 'value', {
        configurable: true,
        get() { return desc.get.call(this); },
        set(v) { desc.set.call(this, v); refresh(); },
    });
    return desc;
}

function moveLayout(el, wrap) {
    [...el.classList].filter(c => LAYOUT_CLASS.test(c)).forEach(c => { el.classList.remove(c); wrap.classList.add(c); });
    if (el.style.width) { wrap.style.width = el.style.width; el.style.width = ''; }
    if (el.style.maxWidth) { wrap.style.maxWidth = el.style.maxWidth; el.style.maxWidth = ''; }
    if (el.style.minWidth) { wrap.style.minWidth = el.style.minWidth; el.style.minWidth = ''; }
}

/* ----------------------------------------------------------------- select */

function enhanceSelect(sel) {
    if (sel.dataset.enhanced || sel.multiple || sel.size > 1 || sel.closest('[data-native]') || sel.hasAttribute('data-native')) return;
    sel.dataset.enhanced = '1';
    const small = sel.classList.contains('form-select-sm');

    const wrap = document.createElement('div');
    wrap.className = 'cselect' + (small ? ' is-sm' : '');
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    moveLayout(sel, wrap);
    sel.classList.add('cselect-native');
    sel.tabIndex = -1;
    sel.setAttribute('aria-hidden', 'true');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cselect-btn';
    btn.innerHTML = '<span class="cselect-label"></span><i class="bi bi-chevron-expand"></i>';
    wrap.appendChild(btn);
    const labelEl = btn.querySelector('.cselect-label');

    const refresh = () => {
        const o = sel.options[sel.selectedIndex];
        labelEl.textContent = o ? o.textContent : '';
        labelEl.classList.toggle('is-placeholder', !!o && o.value === '');
        btn.disabled = sel.disabled;
        wrap.classList.toggle('d-none', sel.classList.contains('d-none'));
    };
    hookValue(sel, HTMLSelectElement.prototype, refresh);
    sel.addEventListener('change', refresh);
    new MutationObserver(refresh).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'class'] });
    refresh();

    btn.addEventListener('click', () => {
        const list = document.createElement('div');
        list.className = 'cpop-list';
        list.setAttribute('role', 'listbox');
        [...sel.children].forEach(node => {
            const opts = node.tagName === 'OPTGROUP' ? [...node.children] : [node];
            if (node.tagName === 'OPTGROUP') {
                const g = document.createElement('div');
                g.className = 'cpop-group';
                g.textContent = node.label;
                list.appendChild(g);
            }
            opts.forEach(o => {
                const item = document.createElement('button');
                item.type = 'button';
                item.className = 'cpop-item';
                item.setAttribute('role', 'option');
                item.disabled = o.disabled;
                item.innerHTML = `<span class="cpop-item-text"></span><i class="bi bi-check2"></i>`;
                item.querySelector('.cpop-item-text').textContent = o.textContent;
                const on = o === sel.options[sel.selectedIndex];
                item.classList.toggle('is-selected', on);
                item.setAttribute('aria-selected', String(on));
                item.addEventListener('click', () => {
                    const changed = sel.value !== o.value;
                    sel.value = o.value;
                    closePopover();
                    if (changed) fire(sel);
                });
                list.appendChild(item);
            });
        });
        const pop = openPopover(btn, list, { title: (sel.getAttribute('aria-label') || sel.title || '').trim() || 'Choose' });
        const cur = pop.querySelector('.is-selected');
        if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
        (cur || pop.querySelector('.cpop-item'))?.focus({ preventScroll: true });
        list.addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            const items = [...list.querySelectorAll('.cpop-item:not(:disabled)')];
            const i = items.indexOf(document.activeElement);
            const next = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
            if (next) next.focus();
        });
    });
}

/* ------------------------------------------------------------------- date */

function pad(n) { return String(n).padStart(2, '0'); }

function formatShown(value, type) {
    if (!value) return '';
    if (type === 'month') {
        const [y, m] = value.split('-').map(Number);
        return `${MONTHS[m - 1]} ${y}`;
    }
    const [y, m, d] = value.split('-').map(Number);
    const wd = new Date(y, m - 1, d).getDay();
    return `${DOW[wd]}, ${d} ${MON3[m - 1]} ${y}`;
}

function enhanceDate(inp) {
    if (inp.dataset.enhanced || inp.closest('[data-native]') || inp.hasAttribute('data-native')) return;
    inp.dataset.enhanced = '1';
    const type = inp.type;
    const small = inp.classList.contains('form-control-sm');

    const wrap = document.createElement('div');
    wrap.className = 'cselect cdate' + (small ? ' is-sm' : '');
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
    moveLayout(inp, wrap);
    inp.classList.add('cselect-native');
    inp.tabIndex = -1;
    inp.setAttribute('aria-hidden', 'true');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cselect-btn';
    btn.innerHTML = `<i class="bi ${type === 'month' ? 'bi-calendar3' : 'bi-calendar-event'} cdate-ico"></i><span class="cselect-label"></span>`;
    if (inp.title) btn.title = inp.title;
    wrap.appendChild(btn);
    const labelEl = btn.querySelector('.cselect-label');
    const placeholder = inp.getAttribute('placeholder') || (type === 'month' ? 'Pick a month' : 'Pick a date');

    const refresh = () => {
        const v = inp.value;
        labelEl.textContent = v ? formatShown(v, type) : placeholder;
        labelEl.classList.toggle('is-placeholder', !v);
        btn.disabled = inp.disabled;
        wrap.classList.toggle('d-none', inp.classList.contains('d-none'));
    };
    const desc = hookValue(inp, HTMLInputElement.prototype, refresh);
    inp.addEventListener('change', refresh);
    new MutationObserver(refresh).observe(inp, { attributes: true, attributeFilter: ['disabled', 'class', 'value'] });
    refresh();

    const setValue = (v) => {
        const changed = desc.get.call(inp) !== v;
        desc.set.call(inp, v);
        refresh();
        closePopover();
        if (changed) fire(inp);
    };

    btn.addEventListener('click', () => {
        const startVal = inp.value || (type === 'month' ? todayStr().slice(0, 7) : todayStr());
        let [vy, vm] = startVal.split('-').map(Number);
        const content = document.createElement('div');
        content.className = 'cal';

        const min = inp.min || '';
        const max = inp.max || '';
        const ok = (v) => (!min || v >= min) && (!max || v <= max);

        const render = () => {
            const sel = inp.value;
            const today = todayStr();
            if (type === 'month') {
                content.innerHTML = `
                    <div class="cal-head">
                        <button type="button" class="cal-nav" data-nav="-1" aria-label="Previous year"><i class="bi bi-chevron-left"></i></button>
                        <span class="cal-title">${vy}</span>
                        <button type="button" class="cal-nav" data-nav="1" aria-label="Next year"><i class="bi bi-chevron-right"></i></button>
                    </div>
                    <div class="cal-months">${MON3.map((n, i) => {
                        const key = `${vy}-${pad(i + 1)}`;
                        return `<button type="button" class="cal-month ${key === sel ? 'is-selected' : ''} ${key === today.slice(0, 7) ? 'is-today' : ''}" data-val="${key}" ${ok(key) ? '' : 'disabled'}>${n}</button>`;
                    }).join('')}</div>
                    <div class="cal-foot"><button type="button" class="cal-link" data-today>This month</button>${inp.required ? '' : '<button type="button" class="cal-link" data-clear>Clear</button>'}</div>`;
            } else {
                const ws = ((Number(appState.settings.week_start_day) || 0) % 7 + 7) % 7;
                const first = new Date(vy, vm - 1, 1).getDay();
                const lead = (first - ws + 7) % 7;
                const days = new Date(vy, vm, 0).getDate();
                const heads = Array.from({ length: 7 }, (_, i) => DOW[(i + ws) % 7].slice(0, 2));
                let cells = '';
                for (let i = 0; i < lead; i++) cells += '<span></span>';
                for (let d = 1; d <= days; d++) {
                    const key = `${vy}-${pad(vm)}-${pad(d)}`;
                    cells += `<button type="button" class="cal-day ${key === sel ? 'is-selected' : ''} ${key === today ? 'is-today' : ''}" data-val="${key}" ${ok(key) ? '' : 'disabled'}>${d}</button>`;
                }
                content.innerHTML = `
                    <div class="cal-head">
                        <button type="button" class="cal-nav" data-nav="-1" aria-label="Previous month"><i class="bi bi-chevron-left"></i></button>
                        <span class="cal-title">${MONTHS[vm - 1]} ${vy}</span>
                        <button type="button" class="cal-nav" data-nav="1" aria-label="Next month"><i class="bi bi-chevron-right"></i></button>
                    </div>
                    <div class="cal-grid cal-dow">${heads.map(h => `<span>${h}</span>`).join('')}</div>
                    <div class="cal-grid">${cells}</div>
                    <div class="cal-foot"><button type="button" class="cal-link" data-today>Today</button>${inp.required ? '' : '<button type="button" class="cal-link" data-clear>Clear</button>'}</div>`;
            }
            content.querySelectorAll('[data-nav]').forEach(b => b.addEventListener('click', () => {
                const n = Number(b.dataset.nav);
                if (type === 'month') vy += n;
                else { vm += n; if (vm < 1) { vm = 12; vy--; } if (vm > 12) { vm = 1; vy++; } }
                render();
            }));
            content.querySelectorAll('[data-val]').forEach(b => b.addEventListener('click', () => setValue(b.dataset.val)));
            const t = content.querySelector('[data-today]');
            if (t) t.addEventListener('click', () => setValue(type === 'month' ? today.slice(0, 7) : today));
            const c = content.querySelector('[data-clear]');
            if (c) c.addEventListener('click', () => setValue(''));
        };
        render();
        openPopover(btn, content, { title: type === 'month' ? 'Choose a month' : 'Choose a date', className: 'cpop-cal' });
    });
}

/* ------------------------------------------------------------------- init */

function enhanceAll(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('select.form-select, select.journal-input').forEach(enhanceSelect);
    root.querySelectorAll('input[type="date"], input[type="month"]').forEach(enhanceDate);
}

export function initPickers(roots) {
    const run = () => roots.forEach(enhanceAll);
    new MutationObserver(run).observe(document.body, { childList: true, subtree: true });
    run();
}

export { enhanceAll as enhancePickers, closePopover };
