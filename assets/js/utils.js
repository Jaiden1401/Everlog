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

export function todayStr() {
    const d = new Date();
    return formatDateStr(d);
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

export function formatShortDate(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T12:00:00');
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatMonthTitle(monthStr) {
    if (!monthStr) return '';
    const [y, m] = monthStr.split('-').map(Number);
    const d = new Date(y, m - 1, 1);
    return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function getGreeting() {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
}

export function bujoSymbol(type, status = 'open') {
    if (type === 'event') return '○';
    if (type === 'note') return '–';
    if (status === 'completed') return '×';
    if (status === 'migrated') return '>';
    return '•';
}

export function priorityBadge(priority) {
    const p = (priority || 'medium').toLowerCase();
    const label = p === 'high' ? 'High' : p === 'low' ? 'Low' : 'Medium';
    return `<span class="prio-badge prio-${p}">${label}</span>`;
}

export function showToast(message, isError = false) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast align-items-center border-0 show mb-2`;
    el.style.backgroundColor = isError ? '#4b2326' : '#1d2420';
    el.style.color = '#eceef2';
    el.style.border = `1px solid ${isError ? '#8b3a40' : '#355240'}`;
    el.innerHTML = `
        <div class="d-flex">
            <div class="toast-body small">${escapeHtml(message)}</div>
            <button type="button" class="btn-close btn-close-white me-2 m-auto" aria-label="Close"></button>
        </div>
    `;
    el.querySelector('.btn-close').addEventListener('click', () => el.remove());
    container.appendChild(el);
    setTimeout(() => el.remove(), 3500);
}

export function loadingHtml(label = 'Loading...') {
    return `<div class="empty-state"><div class="spinner-border spinner-border-sm me-2" role="status"></div>${escapeHtml(label)}</div>`;
}

export function emptyHtml(message) {
    return `<div class="empty-state">${escapeHtml(message)}</div>`;
}
