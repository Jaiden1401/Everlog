import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { addMonths, currentMonthStr, escapeHtml, formatMonthTitle, loadingHtml, emptyHtml, showToast, todayStr } from '../utils.js';

export async function renderHabitsView(container) {
    const month = appState.currentMonth || currentMonthStr();
    container.innerHTML = loadingHtml('Loading habits...');

    try {
        const data = await apiRequest('habits.php', { params: { month } });
        const habits = data.habits || [];
        const reload = () => renderHabitsView(container);
        const today = todayStr();

        const [y, m] = month.split('-').map(Number);
        const daysInMonth = new Date(y, m, 0).getDate();

        container.innerHTML = `
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <div>
                    <h2 class="h5 fw-semibold mb-0">Habits — ${escapeHtml(formatMonthTitle(month))}</h2>
                    <div class="small text-muted-journal">Consistency and awareness over time, without streak pressure</div>
                </div>
                <div class="d-flex align-items-center gap-1">
                    <button type="button" class="btn btn-sm btn-ghost-journal" id="habPrevMo"><i class="bi bi-chevron-left"></i></button>
                    <button type="button" class="btn btn-sm btn-ghost-journal" id="habNextMo"><i class="bi bi-chevron-right"></i></button>
                    <button type="button" class="btn btn-sm btn-accent ms-1" id="newHabitBtn">+ Habit</button>
                </div>
            </div>

            <div id="habitsCards"></div>
        `;

        document.getElementById('habPrevMo').addEventListener('click', () => {
            appState.currentMonth = addMonths(month, -1);
            reload();
        });
        document.getElementById('habNextMo').addEventListener('click', () => {
            appState.currentMonth = addMonths(month, 1);
            reload();
        });
        document.getElementById('newHabitBtn').addEventListener('click', () => openCreateHabitModal(month, reload));

        const cardsEl = document.getElementById('habitsCards');
        if (habits.length === 0) {
            cardsEl.innerHTML = `<div class="journal-card">${emptyHtml('No habits configured for this month.')}</div>`;
            return;
        }

        habits.forEach(h => {
            const logs = h.logs || {};
            const monthDone = Object.values(logs).filter(l => l.status === 'completed').length;
            const monthRelapse = Object.values(logs).filter(l => l.status === 'relapse').length;

            let dotsHtml = '';
            for (let d = 1; d <= daysInMonth; d++) {
                const dStr = `${month}-${String(d).padStart(2, '0')}`;
                const log = logs[dStr];
                const st = log ? log.status : '';
                dotsHtml += `<button type="button" class="btn p-0 border-0 bg-transparent habit-day-btn" data-date="${dStr}" title="${dStr}: ${st || 'unlogged'}${log && log.note ? ' — ' + escapeHtml(log.note) : ''}">
                    <span class="habit-dot ${st}" style="width:14px;height:14px;"></span>
                </button>`;
            }

            const card = document.createElement('div');
            card.className = 'journal-card';
            card.innerHTML = `
                <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                    <div>
                        <div class="fw-semibold">${escapeHtml(h.name)} <span class="tag-pill ms-1">${escapeHtml(h.habit_type)}</span> <span class="tag-pill">${escapeHtml(h.scope === 'permanent' ? 'Permanent' : 'Month')}</span></div>
                        ${h.description ? `<div class="small text-muted-journal">${escapeHtml(h.description)}</div>` : ''}
                    </div>
                    <div class="d-flex gap-1">
                        <span class="tag-pill text-capitalize">${escapeHtml(h.status)}</span>
                        <button type="button" class="icon-btn btn-edit-habit" title="Edit / Pause / Archive"><i class="bi bi-sliders"></i></button>
                    </div>
                </div>

                <div class="small text-muted-journal mb-2">
                    This month: <strong>${monthDone}</strong> ${h.habit_type === 'reduce' ? 'clean days' : 'completed'}
                    ${h.habit_type === 'reduce' ? ` · <strong>${monthRelapse}</strong> relapses` : ''}
                    · All-time logged: <strong>${h.stats.total_logged}</strong> days (${h.stats.total_completed} successful)
                </div>

                <div class="d-flex flex-wrap gap-1 mb-3">${dotsHtml}</div>

                <div class="d-flex flex-wrap gap-2">
                    <button type="button" class="btn btn-sm btn-accent btn-log-today">${h.habit_type === 'reduce' ? 'Log Clean Today' : 'Log Today Done'}</button>
                    ${h.habit_type === 'reduce' ? `<button type="button" class="btn btn-sm btn-ghost-journal btn-log-relapse">Log Relapse</button>` : ''}
                </div>
            `;

            card.querySelectorAll('.habit-day-btn').forEach(btn => {
                btn.addEventListener('click', () => openLogHabitModal(h, btn.dataset.date, reload));
            });

            card.querySelector('.btn-log-today').addEventListener('click', async () => {
                try {
                    await apiRequest('habits.php', {
                        method: 'POST',
                        body: { action: 'log', habit_id: h.id, log_date: today, status: 'completed', measured_value: h.target_value },
                    });
                    showToast('Habit logged for today');
                    reload();
                } catch (err) {
                    showToast(err.message, true);
                }
            });

            const relBtn = card.querySelector('.btn-log-relapse');
            if (relBtn) {
                relBtn.addEventListener('click', () => openLogHabitModal(h, today, reload, 'relapse'));
            }

            card.querySelector('.btn-edit-habit').addEventListener('click', () => openEditHabitModal(h, reload));
            cardsEl.appendChild(card);
        });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}

function openLogHabitModal(habit, date, onDone, defaultStatus = 'completed') {
    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('appModal'));
    const existing = habit.logs ? habit.logs[date] : null;
    const statusVal = existing ? existing.status : defaultStatus;

    document.getElementById('appModalTitle').textContent = `${habit.name} — ${date}`;
    document.getElementById('appModalBody').innerHTML = `
        <form id="logHabitForm">
            <div class="mb-2">
                <label class="form-label small text-muted-journal">Status</label>
                <select id="lhStatus" class="form-select journal-input">
                    <option value="completed" ${statusVal === 'completed' ? 'selected' : ''}>${habit.habit_type === 'reduce' ? 'Clean / Successful Day' : 'Completed'}</option>
                    <option value="partial" ${statusVal === 'partial' ? 'selected' : ''}>Partial</option>
                    <option value="missed" ${statusVal === 'missed' ? 'selected' : ''}>Missed</option>
                    ${habit.habit_type === 'reduce' ? `<option value="relapse" ${statusVal === 'relapse' ? 'selected' : ''}>Relapse</option>` : ''}
                </select>
            </div>
            ${habit.habit_type === 'quantity' || habit.habit_type === 'frequency' ? `
                <div class="mb-2">
                    <label class="form-label small text-muted-journal">Measured Value (${escapeHtml(habit.target_unit || 'units')})</label>
                    <input type="number" step="0.1" id="lhValue" class="form-control journal-input" value="${existing?.measured_value ?? habit.target_value}">
                </div>
            ` : ''}
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Note (optional)</label>
                <textarea id="lhNote" class="form-control journal-input" rows="2" placeholder="Reflection or context...">${escapeHtml(existing?.note || '')}</textarea>
            </div>
            <button type="submit" class="btn btn-accent w-100">Save Log</button>
        </form>
    `;

    document.getElementById('logHabitForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const valEl = document.getElementById('lhValue');
            await apiRequest('habits.php', {
                method: 'POST',
                body: {
                    action: 'log',
                    habit_id: habit.id,
                    log_date: date,
                    status: document.getElementById('lhStatus').value,
                    measured_value: valEl ? Number(valEl.value) : null,
                    note: document.getElementById('lhNote').value.trim(),
                },
            });
            modal.hide();
            showToast('Habit log saved');
            onDone();
        } catch (err) {
            showToast(err.message, true);
        }
    });
    modal.show();
}

function openCreateHabitModal(month, onDone) {
    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('appModal'));
    document.getElementById('appModalTitle').textContent = 'New Habit';
    document.getElementById('appModalBody').innerHTML = `
        <form id="createHabitForm">
            <div class="mb-2">
                <label class="form-label small text-muted-journal">Name</label>
                <input type="text" id="chName" class="form-control journal-input" required>
            </div>
            <div class="row g-2 mb-2">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Type</label>
                    <select id="chType" class="form-select journal-input">
                        <option value="binary">Binary</option>
                        <option value="frequency">Frequency</option>
                        <option value="quantity">Quantity</option>
                        <option value="reduce">Reduce / Stop</option>
                    </select>
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Scope</label>
                    <select id="chScope" class="form-select journal-input">
                        <option value="permanent">Permanent</option>
                        <option value="month_specific">Month (${month})</option>
                    </select>
                </div>
            </div>
            <div class="row g-2 mb-3">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Target</label>
                    <input type="number" id="chTarget" class="form-control journal-input" value="1" min="1" step="0.5">
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Unit</label>
                    <input type="text" id="chUnit" class="form-control journal-input" placeholder="min, L, times">
                </div>
            </div>
            <button type="submit" class="btn btn-accent w-100">Create Habit</button>
        </form>
    `;

    document.getElementById('createHabitForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const scope = document.getElementById('chScope').value;
        try {
            await apiRequest('habits.php', {
                method: 'POST',
                body: {
                    action: 'create',
                    name: document.getElementById('chName').value.trim(),
                    habit_type: document.getElementById('chType').value,
                    scope,
                    specific_month: scope === 'month_specific' ? month : null,
                    target_value: Number(document.getElementById('chTarget').value || 1),
                    target_unit: document.getElementById('chUnit').value.trim(),
                    start_date: todayStr(),
                },
            });
            modal.hide();
            showToast('Habit created');
            onDone();
        } catch (err) {
            showToast(err.message, true);
        }
    });
    modal.show();
}

function openEditHabitModal(habit, onDone) {
    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('appModal'));
    document.getElementById('appModalTitle').textContent = 'Edit Habit';
    document.getElementById('appModalBody').innerHTML = `
        <p class="small text-muted-journal">Editing or archiving preserves all historical habit records.</p>
        <form id="editHabitForm">
            <div class="mb-2">
                <label class="form-label small text-muted-journal">Name</label>
                <input type="text" id="ehName" class="form-control journal-input" value="${escapeHtml(habit.name)}" required>
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Status</label>
                <select id="ehStatus" class="form-select journal-input">
                    <option value="active" ${habit.status === 'active' ? 'selected' : ''}>Active</option>
                    <option value="paused" ${habit.status === 'paused' ? 'selected' : ''}>Paused</option>
                    <option value="archived" ${habit.status === 'archived' ? 'selected' : ''}>Archived</option>
                </select>
            </div>
            <button type="submit" class="btn btn-accent w-100">Save Changes</button>
        </form>
    `;

    document.getElementById('editHabitForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            await apiRequest('habits.php', {
                method: 'POST',
                body: {
                    action: 'update',
                    id: habit.id,
                    name: document.getElementById('ehName').value.trim(),
                    status: document.getElementById('ehStatus').value,
                },
            });
            modal.hide();
            showToast('Habit updated');
            onDone();
        } catch (err) {
            showToast(err.message, true);
        }
    });
    modal.show();
}
