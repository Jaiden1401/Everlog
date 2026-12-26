import { escapeHtml } from '../utils.js';

/**
 * Habit icons: an emoji, or a line icon ("bi-moon-stars"), in a colour.
 * A habit without an icon gets a coloured initial so every habit is still recognisable.
 */

export const HABIT_COLORS = ['#7da68b', '#d4a359', '#7b9ec4', '#c9828d', '#9d8bc7', '#d98b5f', '#5fb0b7', '#a3b86c'];

export const HABIT_EMOJI = [
    '🛏️', '😴', '💧', '🥗', '🍎', '🏃', '🚶', '🚴', '🏋️', '🧘', '📖', '✍️',
    '🧠', '🎧', '🎹', '🎨', '🌿', '☀️', '🌙', '🦷', '💊', '🚭', '🍷', '📵',
    '💰', '🧹', '🙏', '❤️', '👨‍👩‍👧', '📞', '🐕', '🌱', '☕', '🛁', '⏰', '🎯',
];

export const HABIT_LINE_ICONS = [
    'bi-moon-stars', 'bi-droplet', 'bi-activity', 'bi-book', 'bi-heart', 'bi-cup-hot',
    'bi-bicycle', 'bi-brush', 'bi-cash-coin', 'bi-music-note-beamed', 'bi-sun', 'bi-tree',
    'bi-phone', 'bi-emoji-smile', 'bi-clock', 'bi-alarm', 'bi-lightning-charge', 'bi-fire',
    'bi-flower1', 'bi-pencil', 'bi-controller', 'bi-translate', 'bi-apple', 'bi-capsule',
];

function colorFor(h) {
    if (h.color) return h.color;
    return HABIT_COLORS[Math.abs(Number(h.id) || 0) % HABIT_COLORS.length];
}

/** Small round badge for a habit. size: 'sm' | 'md' | 'lg' */
export function habitIconHtml(h, size = 'md') {
    const color = colorFor(h);
    let inner;
    if (h.icon && h.icon.startsWith('bi-')) inner = `<i class="bi ${escapeHtml(h.icon)}"></i>`;
    else if (h.icon) inner = `<span class="h-emoji">${escapeHtml(h.icon)}</span>`;
    else inner = `<span class="h-init">${escapeHtml((h.name || '?').trim().charAt(0).toUpperCase())}</span>`;
    return `<span class="h-ico h-ico-${size}" style="--hc:${escapeHtml(color)}" aria-hidden="true">${inner}</span>`;
}

export function habitColor(h) { return colorFor(h); }

/**
 * Renders a picker into `container`. Returns { get(): {icon, color} }.
 * Layout: a preview tile, colour swatches, then a tabbed grid of emoji / line icons.
 */
export function mountIconPicker(container, { icon = null, color = null, name = '' } = {}) {
    const state = { icon, color };
    let curName = name;
    let tab = icon && icon.startsWith('bi-') ? 'line' : 'emoji';

    const render = () => {
        const preview = habitIconHtml({ id: 0, name: curName || '?', icon: state.icon, color: state.color }, 'lg');
        container.innerHTML = `
            <div class="icon-picker">
                <div class="icon-picker-top">
                    ${preview}
                    <div class="icon-swatches" role="radiogroup" aria-label="Colour">
                        ${HABIT_COLORS.map(c => `<button type="button" class="icon-swatch ${state.color === c ? 'is-on' : ''}" style="--hc:${c}" data-color="${c}" aria-label="Colour ${c}"></button>`).join('')}
                    </div>
                </div>
                <div class="icon-tabs">
                    <button type="button" class="icon-tab ${tab === 'emoji' ? 'is-on' : ''}" data-tab="emoji">Emoji</button>
                    <button type="button" class="icon-tab ${tab === 'line' ? 'is-on' : ''}" data-tab="line">Icons</button>
                    ${state.icon ? '<button type="button" class="icon-tab icon-clear" data-clear>Remove</button>' : ''}
                </div>
                <div class="icon-grid">
                    ${tab === 'emoji'
                        ? HABIT_EMOJI.map(e => `<button type="button" class="icon-cell ${state.icon === e ? 'is-on' : ''}" data-icon="${e}">${e}</button>`).join('')
                        : HABIT_LINE_ICONS.map(i => `<button type="button" class="icon-cell ${state.icon === i ? 'is-on' : ''}" data-icon="${i}" style="--hc:${state.color || 'var(--accent)'}"><i class="bi ${i}"></i></button>`).join('')}
                </div>
            </div>`;
        container.querySelectorAll('[data-color]').forEach(b => b.addEventListener('click', () => {
            state.color = state.color === b.dataset.color ? null : b.dataset.color;
            render();
        }));
        container.querySelectorAll('[data-icon]').forEach(b => b.addEventListener('click', () => {
            state.icon = state.icon === b.dataset.icon ? null : b.dataset.icon;
            render();
        }));
        container.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; render(); }));
        const clear = container.querySelector('[data-clear]');
        if (clear) clear.addEventListener('click', () => { state.icon = null; render(); });
    };
    render();
    return {
        get: () => ({ icon: state.icon, color: state.color }),
        setName: (n) => { curName = n; if (!state.icon) render(); },
    };
}
