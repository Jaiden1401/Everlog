/**
 * Shared formatting, escaping, and UI helpers.
 */

export function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

let userTimeZone = null;

/** Set from the user's saved Settings so "today" matches the server's idea of today. */
export function setUserTimeZone(tz) {
    try {
        if (tz) {
            new Intl.DateTimeFormat('en-CA', { timeZone: tz });
            userTimeZone = tz;
            return;
        }
    } catch { /* invalid zone: fall back to the browser's */ }
    userTimeZone = null;
}

export function todayStr() {
    if (userTimeZone) {
        // en-CA formats as YYYY-MM-DD
        return new Intl.DateTimeFormat('en-CA', { timeZone: userTimeZone }).format(new Date());
    }
    return formatDateStr(new Date());
}

export function currentMonthStr() {
    return todayStr().slice(0, 7);
}

export function formatDateStr(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

export function addDays(dateStr, days) {
    const d = new Date(dateStr + 'T12:00:00');
    d.setDate(d.getDate() + days);
    return formatDateStr(d);
}

export function addMonths(monthStr, delta) {
    const [y, m] = monthStr.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatDisplayDate(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T12:00:00');
    return d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

/** "14:30:00" -> "2:30 PM" (in the person's own clock format). */
export function formatTime(t) {
    if (!t) return '';
    const [h, m] = String(t).split(':');
    return new Date(2000, 0, 1, Number(h), Number(m)).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function timeChipHtml(t) {
    return t ? `<span class="tag-pill time-pill"><i class="bi bi-clock"></i> ${escapeHtml(formatTime(t))}</span>` : '';
}

export const REPEAT_LABEL = { weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' };

export function formatShortDate(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T12:00:00');
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "6 Dec" (adds the year when it is not the current one). */
export function formatDayMonth(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T12:00:00');
    const sameYear = dateStr.slice(0, 4) === todayStr().slice(0, 4);
    return d.toLocaleDateString(undefined, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "6 Dec" for a single day, "6 Dec – 20 Dec" for a range. */
export function formatRange(start, end) {
    if (!start) return '';
    if (!end || end === start) return formatDayMonth(start);
    return `${formatDayMonth(start)} – ${formatDayMonth(end)}`;
}

export function formatMonthTitle(monthStr) {
    if (!monthStr) return '';
    const [y, m] = monthStr.split('-').map(Number);
    const d = new Date(y, m - 1, 1);
    return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function getGreeting() {
    let h = new Date().getHours();
    if (userTimeZone) {
        const part = new Intl.DateTimeFormat('en-GB', { timeZone: userTimeZone, hour: '2-digit', hour12: false }).format(new Date());
        h = Number(part) % 24;
    }
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
}

export function bujoSymbol(type, status = 'open') {
    if (type === 'event') return '○';
    if (type === 'note') return '–';
    if (status === 'completed') return '×';
    if (status === 'migrated') return '>';
    if (status === 'cancelled') return '⊘';
    return '•';
}

export function priorityBadge(priority) {
    const p = (priority || 'medium').toLowerCase();
    const label = p === 'high' ? 'High' : p === 'low' ? 'Low' : 'Medium';
    return `<span class="prio-badge prio-${p}">${label}</span>`;
}

/**
 * Small toast. Pass { actionLabel, onAction } for things like "Undo".
 */
export function showToast(message, isError = false, { actionLabel = null, onAction = null, duration = null } = {}) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast align-items-center border-0 show mb-2 ev-toast ${isError ? 'is-error' : ''}`;
    el.innerHTML = `
        <div class="d-flex align-items-center">
            <div class="toast-body small flex-grow-1">${escapeHtml(message)}</div>
            ${actionLabel ? `<button type="button" class="btn btn-sm ev-toast-action">${escapeHtml(actionLabel)}</button>` : ''}
            <button type="button" class="btn-close btn-close-white me-2 m-auto" aria-label="Close"></button>
        </div>
    `;
    const remove = () => {
        el.classList.add('leaving');
        setTimeout(() => el.remove(), 180);
    };
    el.querySelector('.btn-close').addEventListener('click', remove);
    const actionBtn = el.querySelector('.ev-toast-action');
    if (actionBtn) {
        actionBtn.addEventListener('click', () => {
            remove();
            if (onAction) onAction();
        });
    }
    container.appendChild(el);
    setTimeout(remove, duration || (actionLabel ? 6000 : 3500));
}

/**
 * Shows the loading placeholder only when entering a view for the first time.
 * Re-renders of the same view (after a tick, an edit, a date change...) swap content in place
 * so the page never flashes. app.js resets container.dataset.shown when navigating.
 */
export function startLoading(container, label = 'Loading...') {
    if (container.dataset.shown && container.dataset.shown === container.dataset.view) return;
    container.innerHTML = loadingHtml(label);
    container.dataset.shown = container.dataset.view || '';
}

export function loadingHtml(label = 'Loading...') {
    return `<div class="empty-state"><div class="spinner-border spinner-border-sm me-2" role="status"></div>${escapeHtml(label)}</div>`;
}

export function emptyHtml(message) {
    return `<div class="empty-state">${escapeHtml(message)}</div>`;
}
