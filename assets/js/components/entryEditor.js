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
                    <input type="date" id="eeDate" class="form-control journal-input" value="${escapeHtml(entry.series_start || entry.entry_date || '')}" required>
                </div>
                ${entry.entry_type === 'event' ? `
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Ends (optional)</label>
                    <input type="date" id="eeEnd" class="form-control journal-input" value="${escapeHtml(entry.end_date || '')}" min="${escapeHtml(entry.entry_date || '')}">
                </div>` : ''}
            </div>
            <div class="row g-2 mb-2">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Time (optional)</label>
                    <input type="time" id="eeTime" class="form-control journal-input" value="${escapeHtml((entry.entry_time || '').slice(0, 5))}">
                </div>
                ${entry.entry_type === 'event' ? `
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Repeats</label>
                    <select id="eeRepeat" class="form-select journal-input">
                        <option value="none" ${(entry.repeat_rule || 'none') === 'none' ? 'selected' : ''}>Does not repeat</option>
                        <option value="weekly" ${entry.repeat_rule === 'weekly' ? 'selected' : ''}>Every week</option>
                        <option value="monthly" ${entry.repeat_rule === 'monthly' ? 'selected' : ''}>Every month</option>
                        <option value="yearly" ${entry.repeat_rule === 'yearly' ? 'selected' : ''}>Every year</option>
                    </select>
                </div>` : ''}
            </div>
            ${entry.series_start && entry.series_start !== entry.entry_date ? `<div class="form-text small text-muted-journal mb-2">This is a repeat of an event that started on ${escapeHtml(entry.series_start)}. Changes apply to the whole series.</div>` : ''}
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
        const repeatEl = document.getElementById('eeRepeat');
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
                    entry_time: document.getElementById('eeTime').value || null,
                    repeat_rule: repeatEl ? repeatEl.value : 'none',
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
