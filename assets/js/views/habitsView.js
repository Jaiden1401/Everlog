import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { softDelete } from '../components/actions.js';
import { openGoalDetailModal } from './goalsView.js';
import { addMonths, currentMonthStr, escapeHtml, formatMonthTitle, emptyHtml, showToast, todayStr, startLoading } from '../utils.js';

export async function renderHabitsView(container) {
    const month = appState.currentMonth || currentMonthStr();
    startLoading(container, 'Loading habits...');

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
            const todayLog = logs[today];
            const todayDone = !!todayLog && (todayLog.status === 'completed' || todayLog.status === 'partial');

            let dotsHtml = '';
            for (let d = 1; d <= daysInMonth; d++) {
                const dStr = `${month}-${String(d).padStart(2, '0')}`;
                const log = logs[dStr];
                const st = log ? log.status : '';
                const future = dStr > today;
                dotsHtml += `<button type="button" class="habit-day-btn ${future ? 'is-future' : ''} ${dStr === today ? 'is-today' : ''}" data-date="${dStr}" ${future ? 'disabled' : ''}
                    title="${dStr}: ${st || (future ? 'upcoming' : 'not logged')}${log && log.note ? ' — ' + escapeHtml(log.note) : ''}" aria-label="${dStr} ${st || 'not logged'}">
                    <span class="habit-dot ${st}"></span><span class="habit-day-num">${d}</span>
                </button>`;
            }

            const card = document.createElement('div');
            card.className = 'journal-card';
            card.innerHTML = `
                <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                    <div>
                        <div class="fw-semibold">${escapeHtml(h.name)} <span class="tag-pill ms-1">${escapeHtml(h.habit_type)}</span> <span class="tag-pill">${escapeHtml(h.scope === 'permanent' ? 'Permanent' : 'Month')}</span></div>
                        ${h.description ? `<div class="small text-muted-journal">${escapeHtml(h.description)}</div>` : ''}
                        ${(h.linked_goals || []).length ? `<div class="d-flex flex-wrap gap-1 mt-1">${h.linked_goals.map(g =>
                            `<button type="button" class="tag-pill goal-chip" data-gid="${g.id}"><i class="bi bi-bullseye me-1"></i>${escapeHtml(g.title)}</button>`).join('')}</div>` : ''}
                    </div>
                    <div class="d-flex gap-1">
                        <button type="button" class="icon-btn btn-habit-history" title="History over time"><i class="bi bi-bar-chart-line"></i></button>
                        <span class="tag-pill text-capitalize">${escapeHtml(h.status)}</span>
                        <button type="button" class="icon-btn btn-edit-habit" title="Edit / Pause / Archive"><i class="bi bi-sliders"></i></button>
                    </div>
                </div>

                <div class="small text-muted-journal mb-2">
                    This month: <strong>${monthDone}</strong> ${h.habit_type === 'reduce' ? 'clean days' : 'completed'}
                    ${h.habit_type === 'reduce' ? ` · <strong>${monthRelapse}</strong> relapses` : ''}
                    · All-time logged: <strong>${h.stats.total_logged}</strong> days (${h.stats.total_completed} successful)
                </div>

                <div class="habit-day-grid mb-2">${dotsHtml}</div>
                <div class="small text-muted-journal mb-3">Tap any past day to record or change it.</div>

                <div class="d-flex flex-wrap gap-2">
                    <button type="button" class="btn btn-sm ${todayDone ? 'btn-ghost-journal' : 'btn-accent'} btn-log-today">${todayDone ? '✓ Done today (tap to undo)' : (h.habit_type === 'reduce' ? 'Log clean day today' : 'Done today')}</button>
                    ${h.habit_type === 'reduce' ? `<button type="button" class="btn btn-sm btn-ghost-journal btn-log-relapse">Log Relapse</button>` : ''}
                </div>
            `;

            card.querySelectorAll('.habit-day-btn').forEach(btn => {
                btn.addEventListener('click', () => openLogHabitModal(h, btn.dataset.date, reload));
            });

            card.querySelector('.btn-log-today').addEventListener('click', async () => {
                try {
                    if (todayDone) {
                        await apiRequest('habits.php', { method: 'POST', body: { action: 'clear_log', habit_id: h.id, log_date: today } });
                        showToast('Today cleared');
                    } else {
                        await apiRequest('habits.php', {
                            method: 'POST',
                            body: { action: 'log', habit_id: h.id, log_date: today, status: 'completed', measured_value: h.target_value },
                        });
                        showToast('Logged for today');
                    }
                    reload();
                } catch (err) {
                    showToast(err.message, true);
                }
            });

            const relBtn = card.querySelector('.btn-log-relapse');
            if (relBtn) {
                relBtn.addEventListener('click', () => openLogHabitModal(h, today, reload, 'relapse'));
            }

            card.querySelectorAll('.goal-chip').forEach(chip => {
                chip.addEventListener('click', () => openGoalDetailModal(Number(chip.dataset.gid), reload));
            });
            card.querySelector('.btn-habit-history').addEventListener('click', () => openHabitHistoryModal(h));
            card.querySelector('.btn-edit-habit').addEventListener('click', () => openEditHabitModal(h, reload));
            cardsEl.appendChild(card);
        });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

async function openHabitHistoryModal(habit) {
    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('appModal'));
    document.getElementById('appModalTitle').textContent = `${habit.name} — over time`;
    const body = document.getElementById('appModalBody');
    body.innerHTML = '<div class="small text-muted-journal">Loading…</div>';
    modal.show();
    try {
        const res = await apiRequest('habits.php', { params: { action: 'history', habit_id: habit.id } });
        const t = res.totals;
        if (!res.months.length) {
            body.innerHTML = emptyHtml('Nothing recorded yet. Tap a day to start.');
            return;
        }
        body.innerHTML = `
            <div class="small text-muted-journal mb-3">
                Since ${escapeHtml(t.first_log || res.habit.start_date)}: <strong>${t.completed}</strong> completed${t.partial ? `, ${t.partial} partial` : ''}${t.missed ? `, ${t.missed} missed` : ''}${t.relapse ? `, ${t.relapse} relapses` : ''}.
            </div>
            <div class="trend-bars mb-3">${res.months.map(m => `
                <div class="trend-col" title="${escapeHtml(m.month)}: ${m.pct}% of days">
                    <div class="trend-bar"><div class="trend-fill" style="height:${Math.max(2, m.pct)}%"></div></div>
                    <div class="trend-label">${MONTH_SHORT[Number(m.month.slice(5, 7)) - 1]}</div>
                </div>`).join('')}</div>
            ${res.months.slice().reverse().map(m => `
                <div class="d-flex justify-content-between small py-1 border-bottom-journal">
                    <span>${escapeHtml(formatMonthTitle(m.month))}</span>
                    <span class="text-muted-journal">${m.completed} done${m.partial ? ` · ${m.partial} partial` : ''}${m.relapse ? ` · ${m.relapse} relapse` : ''} · ${m.pct}%</span>
                </div>`).join('')}
        `;
    } catch (err) {
        body.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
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
            <div class="d-flex gap-2">
                <button type="submit" class="btn btn-accent flex-grow-1">Save</button>
                ${existing ? `<button type="button" class="btn btn-ghost-journal" id="lhClear">Clear this day</button>` : ''}
            </div>
        </form>
    `;

    const clearBtn = document.getElementById('lhClear');
    if (clearBtn) {
        clearBtn.addEventListener('click', async () => {
            try {
                await apiRequest('habits.php', { method: 'POST', body: { action: 'clear_log', habit_id: habit.id, log_date: date } });
                modal.hide();
                showToast('Day cleared');
                onDone();
            } catch (err) {
                showToast(err.message, true);
            }
        });
    }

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
    document.getElementById('appModalTitle').textContent = 'Edit habit';
    const sel = (a, b) => (a === b ? 'selected' : '');
    document.getElementById('appModalBody').innerHTML = `
        <p class="small text-muted-journal">Your past records stay exactly as they were. If you change a target, the previous setting is kept in the habit's history.</p>
        <form id="editHabitForm">
            <div class="mb-2">
                <label class="form-label small text-muted-journal">Name</label>
                <input type="text" id="ehName" class="form-control journal-input" value="${escapeHtml(habit.name)}" required maxlength="255">
            </div>
            <div class="mb-2">
                <label class="form-label small text-muted-journal">Description</label>
                <textarea id="ehDesc" class="form-control journal-input" rows="2">${escapeHtml(habit.description || '')}</textarea>
            </div>
            <div class="row g-2 mb-2">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Kind</label>
                    <select id="ehType" class="form-select journal-input">
                        <option value="binary" ${sel(habit.habit_type, 'binary')}>Done / not done</option>
                        <option value="frequency" ${sel(habit.habit_type, 'frequency')}>Times per period</option>
                        <option value="quantity" ${sel(habit.habit_type, 'quantity')}>Quantity</option>
                        <option value="reduce" ${sel(habit.habit_type, 'reduce')}>Reduce / avoid</option>
                    </select>
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Per</label>
                    <select id="ehPeriod" class="form-select journal-input">
                        <option value="daily" ${sel(habit.frequency_period, 'daily')}>Day</option>
                        <option value="weekly" ${sel(habit.frequency_period, 'weekly')}>Week</option>
                        <option value="monthly" ${sel(habit.frequency_period, 'monthly')}>Month</option>
                    </select>
                </div>
            </div>
            <div class="row g-2 mb-2">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Target</label>
                    <input type="number" id="ehTarget" class="form-control journal-input" min="0.5" step="0.5" value="${Number(habit.target_value)}">
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Unit</label>
                    <input type="text" id="ehUnit" class="form-control journal-input" value="${escapeHtml(habit.target_unit || '')}" maxlength="50">
                </div>
            </div>
            <div class="row g-2 mb-2">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Applies</label>
                    <select id="ehScope" class="form-select journal-input">
                        <option value="permanent" ${sel(habit.scope, 'permanent')}>Every month</option>
                        <option value="month_specific" ${sel(habit.scope, 'month_specific')}>One month only</option>
                    </select>
                </div>
                <div class="col-6" id="ehMonthWrap">
                    <label class="form-label small text-muted-journal">Month</label>
                    <input type="month" id="ehMonth" class="form-control journal-input" value="${habit.specific_month || ''}">
                </div>
            </div>
            <div class="row g-2 mb-2">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Starts</label>
                    <input type="date" id="ehStart" class="form-control journal-input" value="${habit.start_date || ''}">
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Ends (optional)</label>
                    <input type="date" id="ehEnd" class="form-control journal-input" value="${habit.end_date || ''}">
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Status</label>
                <select id="ehStatus" class="form-select journal-input">
                    <option value="active" ${sel(habit.status, 'active')}>Active</option>
                    <option value="paused" ${sel(habit.status, 'paused')}>Paused</option>
                    <option value="archived" ${sel(habit.status, 'archived')}>Archived</option>
                </select>
            </div>
            <div class="d-flex justify-content-between">
                <button type="submit" class="btn btn-accent">Save changes</button>
                <button type="button" class="btn btn-ghost-journal text-danger-journal" id="ehDelete"><i class="bi bi-trash3 me-1"></i>Delete</button>
            </div>
        </form>
    `;

    const scopeSel = document.getElementById('ehScope');
    const monthWrap = document.getElementById('ehMonthWrap');
    const syncScope = () => monthWrap.classList.toggle('d-none', scopeSel.value !== 'month_specific');
    scopeSel.addEventListener('change', syncScope);
    syncScope();

    document.getElementById('editHabitForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            await apiRequest('habits.php', {
                method: 'POST',
                body: {
                    action: 'update',
                    id: habit.id,
                    name: document.getElementById('ehName').value.trim(),
                    description: document.getElementById('ehDesc').value.trim(),
                    habit_type: document.getElementById('ehType').value,
                    frequency_period: document.getElementById('ehPeriod').value,
                    target_value: Number(document.getElementById('ehTarget').value || 1),
                    target_unit: document.getElementById('ehUnit').value.trim(),
                    scope: scopeSel.value,
                    specific_month: document.getElementById('ehMonth').value || null,
                    start_date: document.getElementById('ehStart').value || null,
                    end_date: document.getElementById('ehEnd').value || null,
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

    document.getElementById('ehDelete').addEventListener('click', () => {
        modal.hide();
        softDelete('habit', habit.id, habit.name, onDone);
    });
    modal.show();
}
