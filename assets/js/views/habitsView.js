import { yearGridHtml } from '../components/yearGrid.js';
import { KINDS, kindOptionsHtml, kindInfoButtonHtml, kindGuideHtml, wireHabitKind } from '../components/habitKind.js';
import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { softDelete } from '../components/actions.js';
import { openGoalDetailModal } from './goalsView.js';
import { openQuickAdd } from '../components/quickAdd.js';
import { habitIconHtml, habitColor, mountIconPicker } from '../components/habitIcon.js';
import { addMonths, currentMonthStr, escapeHtml, formatMonthTitle, emptyHtml, showToast, todayStr, startLoading } from '../utils.js';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KIND_LABEL = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.label]));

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
            <div class="page-head">
                <div class="min-w-0">
                    <h2 class="page-title">Habits</h2>
                    <div class="page-sub">${escapeHtml(formatMonthTitle(month))} · awareness over time, no streak pressure</div>
                </div>
                <div class="head-actions">
                    <div class="date-nav date-nav-compact">
                        <button type="button" class="date-nav-btn" id="habPrevMo" aria-label="Previous month"><i class="bi bi-chevron-left"></i></button>
                        <button type="button" class="date-nav-label" id="habThisMo" title="Back to this month">${MONTH_SHORT[m - 1]} ${y}</button>
                        <button type="button" class="date-nav-btn" id="habNextMo" aria-label="Next month"><i class="bi bi-chevron-right"></i></button>
                    </div>
                    <button type="button" class="btn btn-sm btn-accent btn-add" id="newHabitBtn"><i class="bi bi-plus-lg"></i><span>Habit</span></button>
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
        document.getElementById('habThisMo').addEventListener('click', () => { appState.currentMonth = currentMonthStr(); reload(); });
        document.getElementById('newHabitBtn').addEventListener('click', () => openQuickAdd('habit'));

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
            card.className = 'journal-card habit-card';
            card.style.setProperty('--hc', habitColor(h));
            card.innerHTML = `
                <div class="habit-head">
                    ${habitIconHtml(h, 'lg')}
                    <div class="habit-head-main">
                        <div class="habit-name">${escapeHtml(h.name)}${h.status !== 'active' ? ` <span class="tag-pill text-capitalize">${escapeHtml(h.status)}</span>` : ''}</div>
                        <div class="habit-sub">${KIND_LABEL[h.habit_type] || h.habit_type} · <strong>${monthDone}</strong> ${h.habit_type === 'reduce' ? 'clean days' : 'done'} this month${h.habit_type === 'reduce' ? ` · <strong>${monthRelapse}</strong> relapse${monthRelapse === 1 ? '' : 's'}` : ''} · ${h.stats.total_completed} all time</div>
                        ${h.description ? `<div class="habit-desc">${escapeHtml(h.description)}</div>` : ''}
                        ${(h.linked_goals || []).length ? `<div class="d-flex flex-wrap gap-1 mt-1">${h.linked_goals.map(g =>
                            `<button type="button" class="tag-pill goal-chip" data-gid="${g.id}"><i class="bi bi-bullseye me-1"></i>${escapeHtml(g.title)}</button>`).join('')}</div>` : ''}
                    </div>
                    <div class="habit-head-actions">
                        <button type="button" class="icon-btn icon-btn-sm btn-habit-history" title="History over time" aria-label="History"><i class="bi bi-bar-chart-line"></i></button>
                        <button type="button" class="icon-btn icon-btn-sm btn-edit-habit" title="Edit, pause or archive" aria-label="Edit habit"><i class="bi bi-three-dots"></i></button>
                    </div>
                </div>

                <div class="habit-day-grid mb-2">${dotsHtml}</div>
                <div class="habit-hint">Tap any past day to record or change it.</div>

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
            <div class="ygrid-nav">
                <button type="button" class="date-nav-btn" id="hyPrev" aria-label="Previous year"><i class="bi bi-chevron-left"></i></button>
                <strong id="hyLabel"></strong>
                <button type="button" class="date-nav-btn" id="hyNext" aria-label="Next year"><i class="bi bi-chevron-right"></i></button>
            </div>
            <div id="hyGrid" class="mb-1"></div>
            <div class="ygrid-legend mb-3">
                <span><i style="background:${habitColor(habit)}"></i>${habit.habit_type === 'reduce' ? 'Clean day' : 'Done'}</span>
                <span><i style="background:${habitColor(habit)};opacity:.45"></i>Partial</span>
                ${habit.habit_type === 'reduce' ? '<span><i style="background:var(--status-danger)"></i>Slip</span>' : ''}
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

        // The whole year at a glance, one square per day.
        let hy = Number(todayStr().slice(0, 4));
        const drawYear = async () => {
            document.getElementById('hyLabel').textContent = hy;
            const grid = document.getElementById('hyGrid');
            try {
                const yr = await apiRequest('habits.php', { params: { action: 'year_logs', habit_id: habit.id, year: hy } });
                if (!document.getElementById('hyGrid')) return;
                const days = yr.days || {};
                const cls = { completed: 'l-done', partial: 'l-partial', missed: 'l-missed', relapse: 'l-relapse' };
                grid.innerHTML = yearGridHtml(hy, (d) => days[d] ? { cls: cls[days[d]], title: `${d}: ${days[d]}` } : null, `--hc:${habitColor(habit)}`);
            } catch (err) {
                grid.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
            }
        };
        document.getElementById('hyPrev').addEventListener('click', () => { hy--; drawYear(); });
        document.getElementById('hyNext').addEventListener('click', () => { hy++; drawYear(); });
        drawYear();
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
            ${habit.habit_type === 'quantity' ? `
                <div class="mb-2">
                    <label class="form-label small text-muted-journal">How much? (${escapeHtml(habit.target_unit || 'units')}, goal ${Number(habit.target_value)})</label>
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

    // Amount habits: the status follows how much you did against the goal.
    const lhValue = document.getElementById('lhValue');
    if (lhValue) {
        lhValue.addEventListener('input', () => {
            const v = Number(lhValue.value);
            const st = document.getElementById('lhStatus');
            st.value = v >= Number(habit.target_value) ? 'completed' : (v > 0 ? 'partial' : 'missed');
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
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Icon &amp; colour</label>
                <div id="ehIcon"></div>
            </div>
            <div class="mb-2">
                <label class="form-label small text-muted-journal">Description</label>
                <textarea id="ehDesc" class="form-control journal-input" rows="2">${escapeHtml(habit.description || '')}</textarea>
            </div>
            <div class="mb-2">
                <div class="d-flex align-items-center justify-content-between">
                    <label class="form-label small text-muted-journal mb-1" for="ehType">What kind of habit is it?</label>
                    ${kindInfoButtonHtml()}
                </div>
                <select id="ehType" class="form-select journal-input">${kindOptionsHtml(habit.habit_type)}</select>
                <div class="form-text small text-muted-journal" data-kf-hint></div>
            </div>
            ${kindGuideHtml()}
            <div class="row g-2 mb-2">
                <div class="col-6" data-kf="period">
                    <label class="form-label small text-muted-journal">Per</label>
                    <select id="ehPeriod" class="form-select journal-input">
                        <option value="daily" ${sel(habit.frequency_period, 'daily')}>Day</option>
                        <option value="weekly" ${sel(habit.frequency_period, 'weekly')}>Week</option>
                        <option value="monthly" ${sel(habit.frequency_period, 'monthly')}>Month</option>
                    </select>
                </div>
                <div class="col-6" data-kf="target">
                    <label class="form-label small text-muted-journal">Goal each day</label>
                    <input type="number" id="ehTarget" class="form-control journal-input" min="0.5" step="0.5" value="${Number(habit.target_value)}">
                </div>
                <div class="col-6" data-kf="unit">
                    <label class="form-label small text-muted-journal">Unit</label>
                    <input type="text" id="ehUnit" class="form-control journal-input" value="${escapeHtml(habit.target_unit || '')}" maxlength="50" placeholder="min, L, pages…">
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

    const picker = mountIconPicker(document.getElementById('ehIcon'), { icon: habit.icon, color: habit.color, name: habit.name });
    wireHabitKind(document.getElementById('appModalBody'), document.getElementById('ehType'), document.getElementById('ehPeriod'), { keepPeriod: true });
    document.getElementById('ehName').addEventListener('input', (ev) => picker.setName(ev.target.value.trim()));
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
                    ...picker.get(),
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
