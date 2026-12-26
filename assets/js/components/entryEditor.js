import { apiRequest } from '../api.js';
import { openAppModal, softDelete } from './actions.js';
import { escapeHtml, showToast } from '../utils.js';

/**
 * Edit modal for journal entries (events and notes) — used by the daily page and the future log.
 * `endpoint` is 'daily.php' or 'future_log.php'.
 */
export function openEntryEditor(entry, endpoint, onDone) {
    const { modal, body } = openAppModal(entry.entry_type === 'event' ? 'Edit event' : 'Edit note');

    body.innerHTML = `
        <form id="entryEditForm">
            <div class="mb-2">
                <label class="form-label small text-muted-journal">${entry.entry_type === 'event' ? 'Event' : 'Note'}</label>
                <input type="text" id="eeTitle" class="form-control journal-input" value="${escapeHtml(entry.title)}" required maxlength="500">
            </div>
            <div class="row g-2 mb-2">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">${entry.entry_type === 'event' ? 'Starts' : 'Date'}</label>
                    <input type="date" id="eeDate" class="form-control journal-input" value="${escapeHtml(entry.entry_date || '')}" required>
                </div>
                ${entry.entry_type === 'event' ? `
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Ends (optional)</label>
                    <input type="date" id="eeEnd" class="form-control journal-input" value="${escapeHtml(entry.end_date || '')}" min="${escapeHtml(entry.entry_date || '')}">
                </div>` : ''}
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Details (optional)</label>
                <textarea id="eeContent" class="form-control journal-input" rows="3">${escapeHtml(entry.content || '')}</textarea>
            </div>
            ${entry.entry_type === 'event' ? `
                <div class="form-check mb-3">
                    <input class="form-check-input" type="checkbox" id="eeSig" ${Number(entry.is_significant) ? 'checked' : ''}>
                    <label class="form-check-label small text-muted-journal" for="eeSig">Show on the monthly calendar</label>
                </div>` : ''}
            <div class="d-flex justify-content-between">
                <button type="submit" class="btn btn-accent">Save changes</button>
                <button type="button" class="btn btn-ghost-journal text-danger-journal" id="eeDelete"><i class="bi bi-trash3 me-1"></i>Delete</button>
            </div>
        </form>
    `;

    document.getElementById('entryEditForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const date = document.getElementById('eeDate').value || null;
        const sig = document.getElementById('eeSig');
        const endEl = document.getElementById('eeEnd');
        try {
            await apiRequest(endpoint, {
                method: 'POST',
                body: {
                    action: 'update_entry',
                    id: entry.id,
                    title: document.getElementById('eeTitle').value.trim(),
                    entry_date: date,
                    end_date: endEl ? (endEl.value || null) : null,
                    entry_month: date ? date.slice(0, 7) : entry.entry_month,
                    content: document.getElementById('eeContent').value.trim(),
                    is_significant: sig ? (sig.checked ? 1 : 0) : Number(entry.is_significant),
                },
            });
            modal.hide();
            showToast('Saved');
            onDone();
        } catch (err) {
            showToast(err.message, true);
        }
    });

    document.getElementById('eeDelete').addEventListener('click', () => {
        modal.hide();
        softDelete('entry', entry.id, entry.title, onDone);
    });

    modal.show();
}
