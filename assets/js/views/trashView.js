import { apiRequest } from '../api.js';
import { confirmAction } from '../components/actions.js';
import { escapeHtml, formatShortDate, showToast, startLoading } from '../utils.js';

const TYPE_ICON = {
    task: 'bi-check2-square',
    goal: 'bi-bullseye',
    milestone: 'bi-flag',
    habit: 'bi-check2-circle',
    entry: 'bi-journal-text',
    thought: 'bi-lightbulb',
    recurrence: 'bi-arrow-repeat',
};

export async function renderTrashView(container) {
    startLoading(container, 'Opening trash…');

    try {
        const res = await apiRequest('trash.php');
        const items = res.items || [];
        const reload = () => renderTrashView(container);

        container.innerHTML = `
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <div>
                    <h2 class="h5 fw-semibold mb-0">Trash</h2>
                    <div class="small text-muted-journal">Deleted items wait here. Restore them, or remove them for good.</div>
                </div>
                ${items.length ? `<button type="button" class="btn btn-sm btn-ghost-journal text-danger-journal" id="emptyTrashBtn"><i class="bi bi-trash3 me-1"></i>Empty trash</button>` : ''}
            </div>
            <div class="journal-card" id="trashList"></div>
        `;

        const list = document.getElementById('trashList');
        if (items.length === 0) {
            list.innerHTML = `<div class="empty-state"><i class="bi bi-check2-circle fs-3 d-block mb-2"></i>Nothing in the trash.</div>`;
            return;
        }

        items.forEach(it => {
            const row = document.createElement('div');
            row.className = 'trash-row';
            const when = it.deleted_at ? formatShortDate(String(it.deleted_at).slice(0, 10)) : '';
            row.innerHTML = `
                <i class="bi ${TYPE_ICON[it.type] || 'bi-dot'} trash-icon"></i>
                <div class="flex-grow-1 min-w-0">
                    <div class="trash-label">${escapeHtml(it.label)}</div>
                    <div class="small text-muted-journal">${escapeHtml(it.type_label)}${it.detail ? ' · ' + escapeHtml(String(it.detail)) : ''} · deleted ${escapeHtml(when)}</div>
                </div>
                <button type="button" class="btn btn-sm btn-ghost-journal btn-restore">Restore</button>
                <button type="button" class="icon-btn btn-purge" title="Delete permanently"><i class="bi bi-x-lg"></i></button>
            `;

            row.querySelector('.btn-restore').addEventListener('click', async () => {
                try {
                    await apiRequest('trash.php', { method: 'POST', body: { action: 'restore', type: it.type, id: it.id } });
                    showToast('Restored');
                    reload();
                } catch (err) {
                    showToast(err.message, true);
                }
            });

            row.querySelector('.btn-purge').addEventListener('click', async () => {
                const ok = await confirmAction({
                    title: 'Delete permanently?',
                    message: `“${it.label}” and its history will be removed for good. This can't be undone.`,
                    confirmLabel: 'Delete forever',
                });
                if (!ok) return;
                try {
                    await apiRequest('trash.php', { method: 'POST', body: { action: 'purge', type: it.type, id: it.id } });
                    reload();
                } catch (err) {
                    showToast(err.message, true);
                }
            });
            list.appendChild(row);
        });

        const emptyBtn = document.getElementById('emptyTrashBtn');
        if (emptyBtn) {
            emptyBtn.addEventListener('click', async () => {
                const ok = await confirmAction({
                    title: 'Empty the trash?',
                    message: `${items.length} item${items.length === 1 ? '' : 's'} will be permanently deleted, along with their history.`,
                    confirmLabel: 'Empty trash',
                });
                if (!ok) return;
                try {
                    await apiRequest('trash.php', { method: 'POST', body: { action: 'empty' } });
                    showToast('Trash emptied');
                    reload();
                } catch (err) {
                    showToast(err.message, true);
                }
            });
        }
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
