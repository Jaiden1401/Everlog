import { apiRequest } from '../api.js';
import { bindRowMenu, menuButtonHtml, softDelete, cancelTask } from './actions.js';
import { bujoSymbol, escapeHtml, formatShortDate, timeChipHtml, priorityBadge, showToast, addDays, addMonths, todayStr } from '../utils.js';

export function renderTaskRow(task, { onRefresh, showOrigin = true } = {}) {
    const status = task.occurrence_status || task.status || 'open';
    const isDone = status === 'completed';
    const isMigrated = status === 'migrated';
    const isCancelled = status === 'cancelled';
    const sym = bujoSymbol('task', status);

    const row = document.createElement('div');
    row.className = 'bujo-row';

    const metaParts = [priorityBadge(task.priority)];
    if (task.due_time) metaParts.push(timeChipHtml(task.due_time));
    if (task.due_date) {
        metaParts.push(`<span>Due ${escapeHtml(formatShortDate(task.due_date))}</span>`);
    }
    if (showOrigin && task.origin_type === 'monthly') {
        metaParts.push(`<span class="tag-pill">Monthly</span>`);
    } else if (showOrigin && task.origin_type === 'recurring') {
        metaParts.push(`<span class="tag-pill">Recurring</span>`);
    }
    if (task.recurrence_rule_id && !(showOrigin && task.origin_type === 'recurring')) {
        metaParts.push(`<span class="tag-pill" title="Repeats"><i class="bi bi-arrow-repeat"></i> Repeats</span>`);
    }
    if (isMigrated) {
        metaParts.push(`<span class="tag-pill">Migrated</span>`);
    }
    if (isCancelled) {
        metaParts.push(`<span class="tag-pill">Cancelled</span>`);
    }

    row.innerHTML = `
        <button type="button" class="bujo-bullet-btn ${status}" title="${isMigrated ? 'Migrated task' : (isCancelled ? 'Cancelled: tap to reinstate' : (isDone ? 'Reopen task' : 'Complete task'))}">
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
        if (isCancelled) {
            cancelTask(task.occurrence_id, task.title, false, onRefresh);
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
            openMigrateModal(task.occurrence_id, migrateContext(task), onRefresh);
        });
    }

    bindRowMenu(row.querySelector('.row-menu-btn'), () => [
        { label: 'Edit / details', icon: 'bi-pencil', onClick: () => openTaskHistoryModal(taskId, onRefresh) },
        status === 'open' && { label: 'Cancel task', icon: 'bi-slash-circle', onClick: () => cancelTask(task.occurrence_id, task.title, true, onRefresh) },
        isCancelled && { label: 'Reinstate', icon: 'bi-arrow-counterclockwise', onClick: () => cancelTask(task.occurrence_id, task.title, false, onRefresh) },
        status === 'open' && task.occurrence_type === 'daily' && Number(task.has_monthly) > 0 && { label: 'Unlink from this day', icon: 'bi-box-arrow-left', onClick: () => unlinkFromDay(task, onRefresh) },
        status === 'open' && { label: 'Migrate…', icon: 'bi-arrow-right-short', onClick: () => openMigrateModal(task.occurrence_id, migrateContext(task), onRefresh) },
        { label: 'History', icon: 'bi-clock-history', onClick: () => openTaskHistoryModal(taskId, onRefresh) },
        { label: 'Delete', icon: 'bi-trash3', danger: true, onClick: () => softDelete('task', taskId, task.title, onRefresh) },
    ]);

    return row;
}

async function unlinkFromDay(task, onRefresh) {
    try {
        await apiRequest('tasks.php', { method: 'POST', body: { action: 'unschedule', occurrence_id: task.occurrence_id } });
        showToast('Back on the monthly list', false, {
            actionLabel: 'Undo',
            onAction: async () => {
                try {
                    await apiRequest('tasks.php', { method: 'POST', body: { action: 'schedule_monthly', task_id: task.task_id || task.id, to_date: task.occurrence_date } });
                    onRefresh && onRefresh();
                } catch (err) { showToast(err.message, true); }
            },
        });
        onRefresh && onRefresh();
    } catch (err) {
        showToast(err.message, true);
    }
}

function migrateContext(task) {
    return {
        type: task.occurrence_type || 'daily',
        date: task.occurrence_date || todayStr(),
        month: task.occurrence_month || (task.occurrence_date || todayStr()).slice(0, 7),
    };
}

export function openMigrateModal(occurrenceId, ctx, onDone) {
    // Older callers passed a plain date string.
    if (typeof ctx === 'string' || !ctx) ctx = { type: 'daily', date: ctx || todayStr(), month: (ctx || todayStr()).slice(0, 7) };

    const modalEl = document.getElementById('appModal');
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    document.getElementById('appModalTitle').textContent = 'Migrate task';

    const baseDate = ctx.date;
    const tomorrow = addDays(baseDate, 1);
    const nextWeek = addDays(baseDate, 7);
    const nextMonth = addMonths(ctx.month, 1);
    const isMonthly = ctx.type === 'monthly';

    const monthBlock = `
        <div class="migrate-block mb-3">
            <div class="dash-subhead">To another month</div>
            <div class="d-flex flex-wrap gap-2 mb-2">
                <button type="button" class="btn btn-sm btn-ghost-journal quick-mig-month" data-month="${nextMonth}">Next month</button>
            </div>
            <form id="migrateMonthForm" class="d-flex gap-2">
                <input type="month" id="migrateDestMonth" class="form-control journal-input" value="${nextMonth}" required>
                <button type="submit" class="btn btn-accent flex-shrink-0">Move to month</button>
            </form>
            <div class="form-text small text-muted-journal">Months ahead also appear in your Future Log, and on that month's list when it arrives.</div>
        </div>
    `;
    const dayBlock = `
        <div class="migrate-block mb-3">
            <div class="dash-subhead">To a day</div>
            <div class="d-flex flex-wrap gap-2 mb-2">
                <button type="button" class="btn btn-sm btn-ghost-journal quick-mig-date" data-date="${tomorrow}">Tomorrow</button>
                <button type="button" class="btn btn-sm btn-ghost-journal quick-mig-date" data-date="${nextWeek}">In 7 days</button>
            </div>
            <form id="migrateTaskForm" class="d-flex gap-2">
                <input type="date" id="migrateDestDate" class="form-control journal-input" value="${tomorrow}" required>
                <button type="submit" class="btn btn-accent flex-shrink-0">Move to day</button>
            </form>
        </div>
    `;

    document.getElementById('appModalBody').innerHTML = `
        <p class="small text-muted-journal mb-3">
            The original stays where it is, marked <code>&gt;</code>, and a linked entry is created at the destination. Nothing is lost.
        </p>

        ${isMonthly ? monthBlock + dayBlock : dayBlock + monthBlock}
    `;

    const send = async (body, label) => {
        try {
            await apiRequest('tasks.php', { method: 'POST', body: { action: 'migrate', occurrence_id: occurrenceId, ...body } });
            modal.hide();
            showToast(`Task migrated to ${label}`);
            if (onDone) onDone();
        } catch (err) {
            showToast(err.message, true);
        }
    };

    document.querySelectorAll('.quick-mig-date').forEach(btn => {
        btn.addEventListener('click', () => { document.getElementById('migrateDestDate').value = btn.dataset.date; });
    });
    document.querySelectorAll('.quick-mig-month').forEach(btn => {
        btn.addEventListener('click', () => { document.getElementById('migrateDestMonth').value = btn.dataset.month; });
    });
    document.getElementById('migrateTaskForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const toDate = document.getElementById('migrateDestDate').value;
        send({ to_date: toDate }, toDate);
    });
    document.getElementById('migrateMonthForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const toMonth = document.getElementById('migrateDestMonth').value;
        send({ to_month: toMonth }, toMonth);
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
                    <div class="col-6">
                        <label class="form-label small text-muted-journal">Time (optional)</label>
                        <input type="time" id="editTaskTime" class="form-control journal-input" value="${escapeHtml((t.due_time || '').slice(0, 5))}">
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
            ${t.origin_type === 'monthly' ? repeatSectionHtml(t) : ''}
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
                        due_time: document.getElementById('editTaskTime').value || null,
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

        const repeatForm = document.getElementById('repeatForm');
        if (repeatForm) {
            repeatForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const choice = document.getElementById('repeatChoice').value;
                const dueDay = Number(document.getElementById('repeatDay').value) || null;
                try {
                    if (choice === 'none') {
                        if (t.recurrence && t.recurrence.status === 'active') {
                            await apiRequest('tasks.php', { method: 'POST', body: { action: 'recurrence_status', rule_id: t.recurrence.id, status: 'stopped' } });
                        }
                    } else {
                        const [frequency, interval] = choice.split(':');
                        await apiRequest('tasks.php', {
                            method: 'POST',
                            body: { action: 'make_recurring', task_id: taskId, frequency, interval_value: Number(interval), due_day: dueDay },
                        });
                    }
                    showToast(choice === 'none' ? 'No longer repeating' : 'Repeat saved');
                    modal.hide();
                    if (onDone) onDone();
                } catch (err) {
                    showToast(err.message, true);
                }
            });
        }

        document.getElementById('editTaskDelete').addEventListener('click', () => {
            modal.hide();
            softDelete('task', taskId, t.title, onDone);
        });
    } catch (err) {
        body.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}

function repeatSectionHtml(t) {
    const r = t.recurrence && t.recurrence.status === 'active' ? t.recurrence : null;
    const current = r ? `${r.frequency}:${r.interval_value}` : 'none';
    const options = [
        ['none', 'Does not repeat'],
        ['monthly:1', 'Every month'],
        ['monthly:2', 'Every 2 months'],
        ['monthly:3', 'Every 3 months'],
        ['monthly:6', 'Every 6 months'],
        ['yearly:1', 'Every year'],
    ];
    return `
        <form id="repeatForm" class="mb-4 p-3 rounded" style="background:var(--bg-base);border:1px solid var(--border-subtle);">
            <div class="small fw-semibold mb-2"><i class="bi bi-arrow-repeat me-1"></i>Repeat</div>
            <div class="row g-2 mb-2">
                <div class="col-7">
                    <select id="repeatChoice" class="form-select form-select-sm journal-input">
                        ${options.map(([v, l]) => `<option value="${v}" ${v === current ? 'selected' : ''}>${l}</option>`).join('')}
                    </select>
                </div>
                <div class="col-5">
                    <input type="number" id="repeatDay" class="form-control form-control-sm journal-input" min="1" max="31" placeholder="Due day" value="${r && r.day_of_month ? r.day_of_month : ''}" title="Optional day of the month it is due">
                </div>
            </div>
            <div class="form-text small text-muted-journal mb-2">Each repeat is a separate task with its own completion. Past months are never changed. A due day also puts it on that day's page.</div>
            <button type="submit" class="btn btn-sm btn-ghost-journal">Save repeat</button>
        </form>`;
}
