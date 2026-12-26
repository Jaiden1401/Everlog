import { apiRequest } from '../api.js';
import { escapeHtml, showToast } from '../utils.js';

/**
 * Shared interaction helpers: soft delete with Undo, row "..." menus, confirm dialog.
 */

const MAX_LABEL = 42;

function shorten(text) {
    const t = String(text || '').trim();
    return t.length > MAX_LABEL ? t.slice(0, MAX_LABEL - 1) + '…' : t;
}

export async function restoreItem(type, id) {
    await apiRequest('trash.php', { method: 'POST', body: { action: 'restore', type, id } });
}

/**
 * Soft-deletes an item (it moves to the Trash) and offers Undo.
 * onChange runs after the delete and again after an undo, so views can refresh.
 */
export async function softDelete(type, id, label, onChange) {
    try {
        await apiRequest('trash.php', { method: 'POST', body: { action: 'delete', type, id } });
    } catch (err) {
        showToast(err.message, true);
        return false;
    }
    if (onChange) onChange();
    showToast(`Deleted “${shorten(label)}”`, false, {
        actionLabel: 'Undo',
        duration: 7000,
        onAction: async () => {
            try {
                await restoreItem(type, id);
                showToast('Restored');
                if (onChange) onChange();
            } catch (err) {
                showToast(err.message, true);
            }
        },
    });
    return true;
}

/** Cancel (or reinstate) a task. Cancelled tasks stay in the journal, struck through. */
export async function cancelTask(occurrenceId, title, cancel, onChange) {
    try {
        await apiRequest('tasks.php', { method: 'POST', body: { action: cancel ? 'cancel' : 'reinstate', occurrence_id: occurrenceId } });
    } catch (err) {
        showToast(err.message, true);
        return false;
    }
    if (onChange) onChange();
    if (cancel) {
        showToast(`Cancelled “${shorten(title)}”`, false, {
            actionLabel: 'Undo', duration: 6000,
            onAction: () => cancelTask(occurrenceId, title, false, onChange),
        });
    } else {
        showToast('Reinstated');
    }
    return true;
}

/** Cancel (or reinstate) an event or note. */
export async function cancelEntry(entryId, title, cancel, onChange, day = null) {
    try {
        await apiRequest('daily.php', { method: 'POST', body: { action: cancel ? 'cancel_entry' : 'reinstate_entry', id: entryId, ...(day ? { day } : {}) } });
    } catch (err) {
        showToast(err.message, true);
        return false;
    }
    if (onChange) onChange();
    if (cancel) {
        showToast(`Cancelled “${shorten(title)}”`, false, {
            actionLabel: 'Undo', duration: 6000,
            onAction: () => cancelEntry(entryId, title, false, onChange, day),
        });
    } else {
        showToast('Reinstated');
    }
    return true;
}

export function menuButtonHtml(title = 'More actions') {
    return `<button type="button" class="icon-btn row-menu-btn" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}" aria-haspopup="menu"><i class="bi bi-three-dots-vertical"></i></button>`;
}

let openMenuEl = null;

export function closeRowMenu() {
    if (openMenuEl) {
        openMenuEl.remove();
        openMenuEl = null;
        document.removeEventListener('pointerdown', onOutsidePointer, true);
        document.removeEventListener('keydown', onMenuKey, true);
        window.removeEventListener('scroll', onMenuScroll, true);
        document.getElementById('rowMenuBackdrop')?.remove();
    }
}

// Mobile browsers fire stray scroll events (address bar, momentum), so only a real
// scroll away from where the menu opened closes it.
let menuOpenedAt = 0, menuScrollY = 0;
function onMenuScroll(e) {
    if (e.target && openMenuEl && openMenuEl.contains(e.target)) return;
    if (Date.now() - menuOpenedAt < 400) return;
    if (Math.abs(window.scrollY - menuScrollY) < 24) return;
    closeRowMenu();
}

function onOutsidePointer(e) {
    if (openMenuEl && !openMenuEl.contains(e.target)) closeRowMenu();
}
function onMenuKey(e) {
    if (e.key === 'Escape') closeRowMenu();
}

/**
 * items: [{ label, icon, danger, onClick }] — falsy entries are skipped.
 */
export function showRowMenu(anchor, items) {
    closeRowMenu();
    const menu = document.createElement('div');
    menu.className = 'row-menu';
    menu.setAttribute('role', 'menu');

    items.filter(Boolean).forEach(item => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `row-menu-item ${item.danger ? 'danger' : ''}`;
        btn.setAttribute('role', 'menuitem');
        btn.innerHTML = `<i class="bi ${item.icon || 'bi-dot'}"></i><span>${escapeHtml(item.label)}</span>`;
        btn.addEventListener('click', () => {
            closeRowMenu();
            item.onClick();
        });
        menu.appendChild(btn);
    });

    document.body.appendChild(menu);
    openMenuEl = menu;

    menuOpenedAt = Date.now();
    menuScrollY = window.scrollY;
    if (window.matchMedia && window.matchMedia('(max-width: 575.98px)').matches) {
        // Small screens: a bottom sheet with a dimmed backdrop (big, thumb-friendly targets).
        menu.classList.add('is-sheet');
        const bd = document.createElement('div');
        bd.id = 'rowMenuBackdrop';
        bd.className = 'row-menu-backdrop';
        bd.addEventListener('click', closeRowMenu);
        document.body.insertBefore(bd, menu);
    } else {
        const rect = anchor.getBoundingClientRect();
        const mw = menu.offsetWidth;
        const mh = menu.offsetHeight;
        let left = Math.min(window.innerWidth - mw - 8, Math.max(8, rect.right - mw));
        let top = rect.bottom + 4;
        if (top + mh > window.innerHeight - 8) {
            top = Math.max(8, rect.top - mh - 4);
        }
        menu.style.left = `${left}px`;
        menu.style.top = `${top}px`;
    }
    requestAnimationFrame(() => menu.classList.add('show'));

    setTimeout(() => {
        document.addEventListener('pointerdown', onOutsidePointer, true);
        document.addEventListener('keydown', onMenuKey, true);
        window.addEventListener('scroll', onMenuScroll, true);
    }, 0);
}

/** Wires a menu button to a lazily-built list of items. */
export function bindRowMenu(button, buildItems) {
    button.addEventListener('click', (e) => {
        e.stopPropagation();
        showRowMenu(button, buildItems());
    });
}

/** Promise-based confirm dialog (used for permanent deletes). */
export function confirmAction({ title = 'Are you sure?', message = '', confirmLabel = 'Confirm', danger = true } = {}) {
    return new Promise(resolve => {
        const overlay = document.createElement('div');
        overlay.className = 'confirm-overlay';
        overlay.innerHTML = `
            <div class="confirm-box" role="alertdialog" aria-modal="true">
                <div class="fw-semibold mb-1">${escapeHtml(title)}</div>
                <div class="small text-muted-journal mb-3">${escapeHtml(message)}</div>
                <div class="d-flex justify-content-end gap-2">
                    <button type="button" class="btn btn-sm btn-ghost-journal" data-act="cancel">Cancel</button>
                    <button type="button" class="btn btn-sm ${danger ? 'btn-danger-journal' : 'btn-accent'}" data-act="ok">${escapeHtml(confirmLabel)}</button>
                </div>
            </div>
        `;
        const done = (val) => {
            document.removeEventListener('keydown', onKey, true);
            overlay.classList.remove('show');
            setTimeout(() => overlay.remove(), 150);
            resolve(val);
        };
        const onKey = (e) => { if (e.key === 'Escape') done(false); };
        overlay.addEventListener('click', (e) => { if (e.target === overlay) done(false); });
        overlay.querySelector('[data-act="cancel"]').addEventListener('click', () => done(false));
        overlay.querySelector('[data-act="ok"]').addEventListener('click', () => done(true));
        document.addEventListener('keydown', onKey, true);
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('show'));
        overlay.querySelector('[data-act="cancel"]').focus();
    });
}

/** Opens the shared app modal and returns { modal, body }. */
export function openAppModal(title) {
    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('appModal'));
    document.getElementById('appModalTitle').textContent = title;
    const body = document.getElementById('appModalBody');
    return { modal, body };
}
