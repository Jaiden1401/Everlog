import { apiRequest } from '../api.js';
import { bindRowMenu, menuButtonHtml, softDelete } from './actions.js';
import { bujoSymbol, escapeHtml, formatShortDate, priorityBadge, showToast, addDays, todayStr } from '../utils.js';

export function renderTaskRow(task, { onRefresh, showOrigin = true } = {}) {
    const status = task.occurrence_status || task.status || 'open';
    const isDone = status === 'completed';
    const isMigrated = status === 'migrated';
    const sym = bujoSymbol('task', status);

    const row = document.createElement('div');
    row.className = 'bujo-row';

    const metaParts = [priorityBadge(task.priority)];
    if (task.due_date) {
        metaParts.push(`<span>Due ${escapeHtml(formatShortDate(task.due_date))}</span>`);
    }
    if (showOrigin && task.origin_type === 'monthly') {
        metaParts.push(`<span class="tag-pill">Monthly</span>`);
    } else if (showOrigin && task.origin_type === 'recurring') {
        metaParts.push(`<span class="tag-pill">Recurring</span>`);
    }
    if (isMigrated) {
        metaParts.push(`<span class="tag-pill">Migrated</span>`);
    }

    row.innerHTML = `
        <button type="button" class="bujo-bullet-btn ${status}" title="${isMigrated ? 'Migrated task' : (isDone ? 'Reopen task' : 'Complete task')}">
            <span class="bujo-sym">${sym}</span>
        </button>
        <div class="bujo-text">
            <div class="bujo-title ${status}">${escapeHtml(task.title)}</div>
            ${task.notes ? `<div class="small text-muted-journal mt-1">${escapeHtml(task.notes)}</div>` : ''}
            <div class="bujo-meta">${metaParts.join('')}</div>
        </div>
        <div class="d-flex align-items-center flex-shrink-0">
            ${status === 'open' ? `<button type="button" class="icon-btn btn-migrate" title="Migrate to another day"><i class="bi bi-arrow-right-short fs-5"></i></button>` : ''}
            ${menuButtonHtml('Task actions')}
        </div>
    `;

    const taskId = task.task_id || task.id;
    const bulletBtn = row.querySelector('.bujo-bullet-btn');

    bulletBtn.addEventListener('click', async () => {
        if (isMigrated) {
            openTaskHistoryModal(taskId, onRefresh);
            return;
        }
        if (bulletBtn.dataset.busy) return;
        bulletBtn.dataset.busy = '1';

        // Optimistic: flip the bullet immediately, roll back if the server refuses.
        const titleEl = row.querySelector('.bujo-title');
        const wasDone = bulletBtn.classList.contains('completed');
        const apply = (done) => {
            bulletBtn.classList.toggle('completed', done);
            bulletBtn.classList.toggle('open', !done);
            bulletBtn.querySelector('.bujo-sym').textContent = done ? '×' : '•';
            titleEl.classList.toggle('completed', done);
            titleEl.classList.toggle('open', !done);
            if (done) {
                bulletBtn.classList.add('just-done');
                setTimeout(() => bulletBtn.classList.remove('just-done'), 400);
            }
        };
        apply(!wasDone);
        try {
            await apiRequest('tasks.php', {
                method: 'POST',
                body: { action: 'toggle', occurrence_id: task.occurrence_id },
            });
            if (onRefresh) onRefresh();
        } catch (err) {
            apply(wasDone);
            showToast(err.message, true);
        } finally {
            delete bulletBtn.dataset.busy;
        }
    });

    const migrateBtn = row.querySelector('.btn-migrate');
    if (migrateBtn) {
        migrateBtn.addEventListener('click', () => {
            openMigrateModal(task.occurrence_id, task.occurrence_date || todayStr(), onRefresh);
        });
    }

    bindRowMenu(row.querySelector('.row-menu-btn'), () => [
        { label: 'Edit / details', icon: 'bi-pencil', onClick: () => openTaskHistoryModal(taskId, onRefresh) },
        status === 'open' && { label: 'Migrate…', icon: 'bi-arrow-right-short', onClick: () => openMigrateModal(task.occurrence_id, task.occurrence_date || todayStr(), onRefresh) },
        { label: 'History', icon: 'bi-clock-history', onClick: () => openTaskHistoryModal(taskId, onRefresh) },
        { label: 'Delete', icon: 'bi-trash3', danger: true, onClick: () => softDelete('task', taskId, task.title, onRefresh) },
    ]);

    return row;
}

export function openMigrateModal(occurrenceId, currentDate, onDone) {
    const modalEl = document.getElementById('appModal');
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    document.getElementById('appModalTitle').textContent = 'Migrate Task';

    const tomorrow = addDays(currentDate || todayStr(), 1);
    const nextWeek = addDays(currentDate || todayStr(), 7);

    document.getElementById('appModalBody').innerHTML = `
        <p class="small text-muted-journal mb-3">
            The original entry will remain preserved with the migration symbol (<code>&gt;</code>) and a linked occurrence will be created on the new date.
        </p>
        <div class="d-flex gap-2 mb-3">
            <button type="button" class="btn btn-sm btn-ghost-journal quick-mig-date" data-date="${tomorrow}">Tomorrow (${tomorrow})</button>
            <button type="button" class="btn btn-sm btn-ghost-journal quick-mig-date" data-date="${nextWeek}">+7 Days (${nextWeek})</button>
        </div>
        <form id="migrateTaskForm">
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Destination Date</label>
                <input type="date" id="migrateDestDate" class="form-control journal-input" value="${tomorrow}" required>
            </div>
            <div class="d-flex justify-content-end gap-2">
                <button type="button" class="btn btn-ghost-journal" data-bs-dismiss="modal">Cancel</button>
                <button type="submit" class="btn btn-accent">Migrate</button>
            </div>
        </form>
    `;

    document.querySelectorAll('.quick-mig-date').forEach(btn => {
        btn.addEventListener('click', () => {
            document.getElementById('migrateDestDate').value = btn.dataset.date;
        });
    });

    document.getElementById('migrateTaskForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const toDate = document.getElementById('migrateDestDate').value;
            await apiRequest('tasks.php', {
                method: 'POST',
                body: { action: 'migrate', occurrence_id: occurrenceId, to_date: toDate },
            });
            modal.hide();
            showToast(`Task migrated to ${toDate}`);
            if (onDone) onDone();
        } catch (err) {
            showToast(err.message, true);
        }
    });

    modal.show();
}

export async function openTaskHistoryModal(taskId, onDone) {
    const modalEl = document.getElementById('appModal');
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    document.getElementById('appModalTitle').textContent = 'Task Details & History';
    const body = document.getElementById('appModalBody');
    body.innerHTML = '<div class="empty-state">Loading history...</div>';
    modal.show();

    try {
        const res = await apiRequest('tasks.php', { params: { action: 'history', task_id: taskId } });
        const t = res.task;

        const histHtml = (t.history || []).map(h => `
            <div class="d-flex justify-content-between align-items-start py-2 border-bottom-journal small">
                <div>
                    <span class="fw-medium text-capitalize">${escapeHtml(h.event_type)}</span>
                    ${h.note ? `<div class="text-muted-journal">${escapeHtml(h.note)}</div>` : ''}
                    ${h.from_date || h.to_date ? `<div class="text-muted-journal">${escapeHtml(h.from_date || '—')} → ${escapeHtml(h.to_date || '—')}</div>` : ''}
                </div>
                <span class="text-muted-journal" style="font-size:0.75rem;">${escapeHtml((h.created_at || '').slice(0, 10))}</span>
            </div>
        `).join('');

        body.innerHTML = `
            <form id="editTaskForm" class="mb-4">
                <div class="mb-2">
                    <label class="form-label small text-muted-journal">Title</label>
                    <input type="text" id="editTaskTitle" class="form-control journal-input" value="${escapeHtml(t.title)}" required>
                </div>
                <div class="row g-2 mb-2">
                    <div class="col-6">
                        <label class="form-label small text-muted-journal">Priority</label>
                        <select id="editTaskPrio" class="form-select journal-input">
                            <option value="high" ${t.priority === 'high' ? 'selected' : ''}>High</option>
                            <option value="medium" ${t.priority === 'medium' ? 'selected' : ''}>Medium</option>
                            <option value="low" ${t.priority === 'low' ? 'selected' : ''}>Low</option>
                        </select>
                    </div>
                    <div class="col-6">
                        <label class="form-label small text-muted-journal">Due date</label>
                        <input type="date" id="editTaskDue" class="form-control journal-input" value="${escapeHtml(t.due_date || '')}">
                    </div>
                </div>
                <div class="mb-3">
                    <label class="form-label small text-muted-journal">Notes</label>
                    <textarea id="editTaskNotes" class="form-control journal-input" rows="2">${escapeHtml(t.notes || '')}</textarea>
                </div>
                <div class="d-flex justify-content-between">
                    <button type="submit" class="btn btn-sm btn-accent">Save Changes</button>
                    <button type="button" class="btn btn-sm btn-ghost-journal text-danger-journal" id="editTaskDelete"><i class="bi bi-trash3 me-1"></i>Delete</button>
                </div>
            </form>
            <h6 class="small fw-semibold text-muted-journal text-uppercase mb-2">Complete History</h6>
            <div>${histHtml || '<div class="small text-muted-journal">No history recorded.</div>'}</div>
        `;

        document.getElementById('editTaskForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                await apiRequest('tasks.php', {
                    method: 'POST',
                    body: {
                        action: 'update',
                        task_id: taskId,
                        title: document.getElementById('editTaskTitle').value.trim(),
                        priority: document.getElementById('editTaskPrio').value,
                        due_date: document.getElementById('editTaskDue').value || null,
                        notes: document.getElementById('editTaskNotes').value.trim(),
                    },
                });
                showToast('Task updated');
                modal.hide();
                if (onDone) onDone();
            } catch (err) {
                showToast(err.message, true);
            }
        });

        document.getElementById('editTaskDelete').addEventListener('click', () => {
            modal.hide();
            softDelete('task', taskId, t.title, onDone);
        });
    } catch (err) {
        body.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
