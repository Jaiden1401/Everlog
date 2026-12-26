import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { renderTaskRow } from '../components/taskItem.js';
import { bindRowMenu, menuButtonHtml, softDelete, openAppModal } from '../components/actions.js';
import { openQuickAdd } from '../components/quickAdd.js';
import { segHtml, wireSeg, dateNavHtml } from '../components/composer.js';
import { habitIconHtml, habitColor } from '../components/habitIcon.js';
import { openGoalDetailModal } from './goalsView.js';
import { addMonths, bujoSymbol, currentMonthStr, escapeHtml, formatDisplayDate, formatMonthTitle, formatRange, emptyHtml, showToast, todayStr, startLoading } from '../utils.js';

export async function renderMonthlyView(container, navigate) {
    const month = appState.currentMonth || currentMonthStr();
    startLoading(container, 'Loading monthly journal...');

    try {
        const [data, habitsData] = await Promise.all([
            apiRequest('monthly.php', { params: { month } }),
            apiRequest('habits.php', { params: { month } }),
        ]);

        const reload = () => renderMonthlyView(container, navigate);
        const [year, mon] = month.split('-').map(Number);
        const daysInMonth = new Date(year, mon, 0).getDate();
        const today = todayStr();

        const events = data.events || [];
        const headlines = data.headlines || {};
        const habits = habitsData.habits || [];

        // An event that spans several days shows on each of them.
        const eventsOn = (dStr) => events.filter(ev => ev.entry_date && ev.entry_date <= dStr && (ev.end_date || ev.entry_date) >= dStr);
        const undated = events.filter(ev => !ev.entry_date);

        // The day's headline: the one you picked, otherwise events before notes, and ones starting that day first.
        const pickHeadline = (dStr, evs) => {
            const chosen = evs.find(ev => Number(ev.id) === Number(headlines[dStr]));
            if (chosen) return chosen;
            return [...evs].sort((a, b) =>
                (a.cancelled_at ? 1 : 0) - (b.cancelled_at ? 1 : 0)
                || (a.entry_type === 'event' ? 0 : 1) - (b.entry_type === 'event' ? 0 : 1)
                || (a.entry_date === dStr ? 0 : 1) - (b.entry_date === dStr ? 0 : 1)
                || a.id - b.id)[0];
        };

        const habitsShown = habits.filter(h => h.status === 'active').slice(0, 6);
        const legendHtml = habitsShown.length
            ? `<div class="habit-legend">${habitsShown.map(h => `<span class="habit-legend-item">${habitIconHtml(h, 'xs')}${escapeHtml(h.name)}</span>`).join('')}</div>`
            : '';

        let calendarRowsHtml = '';
        for (let day = 1; day <= daysInMonth; day++) {
            const dStr = `${month}-${String(day).padStart(2, '0')}`;
            const dt = new Date(dStr + 'T12:00:00');
            const wd = dt.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2);
            const dayEvents = eventsOn(dStr);
            const isToday = dStr === today;
            const headline = dayEvents.length ? pickHeadline(dStr, dayEvents) : null;

            const habitDots = habitsShown.map(h => {
                const l = h.logs ? h.logs[dStr] : null;
                const st = l ? l.status : '';
                return `<span class="hmark ${st ? 'is-' + st : ''}" style="--hc:${habitColor(h)}" title="${escapeHtml(h.name)}: ${st || 'not logged'}">${st === 'relapse' ? '<i class="bi bi-x-lg"></i>' : (st === 'completed' || st === 'partial' ? habitIconHtml(h, 'xs') : '<i class="hdot"></i>')}</span>`;
            }).join('');

            let rangeCls = '';
            if (headline && headline.end_date) {
                rangeCls = 'in-range' + (headline.entry_date === dStr ? ' range-start' : '') + (headline.end_date === dStr ? ' range-end' : '');
            }

            calendarRowsHtml += `
                <div class="month-day-row ${isToday ? 'is-today' : ''} ${rangeCls}" data-open-date="${dStr}">
                    <div class="month-day-num">${String(day).padStart(2, '0')} <span class="month-day-wd">${wd}</span></div>
                    <div class="d-flex align-items-center gap-1 min-w-0">
                        <div class="small text-truncate">
                            ${headline
                                ? `<span class="me-1">${headline.cancelled_at ? '⊘' : bujoSymbol(headline.entry_type)}</span><span class="${headline.cancelled_at ? 'ev-cancelled' : ''}">${escapeHtml(headline.title)}</span>${headline.end_date ? ` <span class="range-chip">${escapeHtml(formatRange(headline.entry_date, headline.end_date))}</span>` : ''}`
                                 : ''}
                        </div>
                        ${dayEvents.length > 1 ? `<button type="button" class="day-more" data-more="${dStr}" title="Choose which to show" aria-label="${dayEvents.length} entries on this day, choose which to show">+${dayEvents.length - 1}</button>` : ''}
                    </div>
                    <div class="hmarks">${habitDots}</div>
                </div>
            `;
        }

        const refl = data.reflection || {};

        container.innerHTML = `
            <div class="page-head">
                <div class="min-w-0">
                    <h2 class="page-title">${escapeHtml(formatMonthTitle(month))}</h2>
                    <div class="page-sub">Calendar, tasks &amp; reflection</div>
                </div>
                ${dateNavHtml({ prevId: 'prevMonthBtn', nextId: 'nextMonthBtn', inputId: 'monthPicker', type: 'month', value: month })}
            </div>

            <div class="row g-3">
                <!-- A. Monthly Calendar -->
                <div class="col-12 col-lg-6">
                    <div class="journal-card">
                        <div class="journal-card-header">
                            <h3 class="journal-card-title">Monthly Calendar</h3>
                            <span class="small text-muted-journal">Tap a day to open</span>
                        </div>
                        ${legendHtml}
                        ${undated.length ? `<div class="small text-muted-journal mb-2">No fixed day: ${undated.map(ev => escapeHtml(ev.title)).join(' · ')}</div>` : ''}
                        <div>${calendarRowsHtml}</div>
                    </div>
                </div>

                <!-- B & C. Monthly Goals & Monthly Task List -->
                <div class="col-12 col-lg-6">
                    <div class="journal-card">
                        <div class="journal-card-header">
                            <h3 class="journal-card-title">Goals this month</h3>
                            <div class="d-flex gap-1">
                                <button type="button" class="btn btn-sm btn-ghost-journal" id="linkMonthlyGoalBtn">Link existing</button>
                                <button type="button" class="btn btn-sm btn-ghost-journal" id="addMonthlyGoalBtn">+ New</button>
                            </div>
                        </div>
                        ${data.goals.length > 0 ? data.goals.map(g => `
                            <div class="mb-3 month-goal" data-gid="${g.id}" style="cursor:pointer;">
                                <div class="d-flex justify-content-between align-items-center gap-2 small mb-1">
                                    <span class="min-w-0">${escapeHtml(g.title)}
                                        ${g.goal_type !== 'monthly' ? `<span class="tag-pill ms-1">${g.goal_type === 'annual' ? 'Annual' : 'Long-term'}</span>` : ''}
                                        ${g.habit_progress ? `<span class="tag-pill ms-1"><i class="bi bi-arrow-repeat me-1"></i>${escapeHtml(g.habit_progress.habit.name)}</span>` : ''}
                                    </span>
                                    <span class="d-flex align-items-center gap-1 flex-shrink-0">
                                        <span class="text-muted-journal">${g.progress_pct}%</span>
                                        ${menuButtonHtml('Goal actions')}
                                    </span>
                                </div>
                                <div class="progress-journal"><div class="progress-journal-bar" style="width:${g.progress_pct}%"></div></div>
                            </div>
                        `).join('') : emptyHtml('No goals for this month yet.')}
                    </div>

                    <div class="journal-card">
                        <div class="journal-card-header">
                            <h3 class="journal-card-title">Monthly Task List</h3>
                        </div>
                        <form id="monthlyTaskForm" class="composer composer-flat">
                            <div class="composer-row">
                                <input type="text" id="monthlyTaskTitle" class="composer-input" placeholder="Add a task for this month…" required maxlength="500" autocomplete="off" aria-label="Add a monthly task">
                                <button type="submit" class="composer-send" aria-label="Add"><i class="bi bi-arrow-up"></i></button>
                            </div>
                            <div class="composer-opts">
                                ${segHtml('monthlyPrioSeg', [{ value: 'high', label: 'High' }, { value: 'medium', label: 'Med' }, { value: 'low', label: 'Low' }], 'medium')}
                                <div class="composer-extra">
                                    <input type="date" id="monthlyTaskDue" class="journal-input form-control-sm" placeholder="Due date" title="Optional due date">
                                    <label class="chip-toggle" title="Repeat every month">
                                        <input type="checkbox" id="monthlyTaskRepeat"><span><i class="bi bi-arrow-repeat"></i> Repeat</span>
                                    </label>
                                </div>
                            </div>
                        </form>
                        <div id="monthlyTasksList"></div>
                    </div>

                    <!-- E. Monthly Reflection -->
                    <div class="journal-card">
                        <div class="journal-card-header">
                            <h3 class="journal-card-title">Monthly Reflection</h3>
                        </div>
                        <form id="monthlyReflectionForm">
                            <div class="mb-2">
                                <label class="form-label small text-muted-journal">What went well?</label>
                                <textarea id="reflWell" class="form-control form-control-sm journal-input" rows="2">${escapeHtml(refl.went_well || '')}</textarea>
                            </div>
                            <div class="mb-2">
                                <label class="form-label small text-muted-journal">What didn't go well?</label>
                                <textarea id="reflNotWell" class="form-control form-control-sm journal-input" rows="2">${escapeHtml(refl.didnt_go_well || '')}</textarea>
                            </div>
                            <div class="mb-2">
                                <label class="form-label small text-muted-journal">What did I accomplish?</label>
                                <textarea id="reflAccomp" class="form-control form-control-sm journal-input" rows="2">${escapeHtml(refl.accomplished || '')}</textarea>
                            </div>
                            <div class="mb-2">
                                <label class="form-label small text-muted-journal">What did I learn?</label>
                                <textarea id="reflLearned" class="form-control form-control-sm journal-input" rows="2">${escapeHtml(refl.learned || '')}</textarea>
                            </div>
                            <div class="mb-3">
                                <label class="form-label small text-muted-journal">What should I focus on next month?</label>
                                <textarea id="reflNext" class="form-control form-control-sm journal-input" rows="2">${escapeHtml(refl.next_focus || '')}</textarea>
                            </div>
                            <button type="submit" class="btn btn-sm btn-accent">Save Reflection</button>
                        </form>
                    </div>
                </div>
            </div>
        `;

        // Navigation
        document.getElementById('prevMonthBtn').addEventListener('click', () => {
            appState.currentMonth = addMonths(month, -1);
            reload();
        });
        document.getElementById('nextMonthBtn').addEventListener('click', () => {
            appState.currentMonth = addMonths(month, 1);
            reload();
        });
        document.getElementById('monthPicker').addEventListener('change', (e) => {
            if (e.target.value) {
                appState.currentMonth = e.target.value;
                reload();
            }
        });

        // Open Daily Journal on calendar day click
        container.querySelectorAll('.month-day-row[data-open-date]').forEach(row => {
            row.addEventListener('click', () => {
                appState.currentDate = row.dataset.openDate;
                navigate('daily');
            });
        });

        // Several entries on a day: choose which one the calendar shows
        container.querySelectorAll('.day-more').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const dStr = btn.dataset.more;
                const evs = eventsOn(dStr);
                openHeadlinePicker(dStr, evs, pickHeadline(dStr, evs), reload);
            });
        });

        // Add Monthly Goal shortcut
        document.getElementById('addMonthlyGoalBtn').addEventListener('click', () => {
            openQuickAdd('goal', { goal_type: 'monthly', month });
        });

        container.querySelectorAll('.month-goal').forEach(row => {
            const g = data.goals.find(x => String(x.id) === row.dataset.gid);
            row.addEventListener('click', () => openGoalDetailModal(g.id, reload));
            bindRowMenu(row.querySelector('.row-menu-btn'), () => {
                const items = [{ label: 'Open & update', icon: 'bi-graph-up', onClick: () => openGoalDetailModal(g.id, reload) }];
                if ((g.months || []).includes(month)) {
                    items.push({
                        label: 'Remove from this month', icon: 'bi-calendar-x',
                        onClick: async () => {
                            try {
                                await apiRequest('goals.php', { method: 'POST', body: { action: 'remove_month', goal_id: g.id, month } });
                                showToast('Removed from this month');
                                reload();
                            } catch (err) { showToast(err.message, true); }
                        },
                    });
                }
                items.push({ label: 'Delete', icon: 'bi-trash3', danger: true, onClick: () => softDelete('goal', g.id, g.title, reload) });
                return items;
            });
        });

        document.getElementById('linkMonthlyGoalBtn').addEventListener('click', async () => {
            const { modal, body } = openAppModal('Add a goal to ' + formatMonthTitle(month));
            body.innerHTML = '<div class="small text-muted-journal">Loading…</div>';
            modal.show();
            try {
                const res = await apiRequest('goals.php');
                const here = new Set(data.goals.map(g => g.id));
                const mYear = Number(month.slice(0, 4));
                const rank = (g) => g.goal_type === 'annual' && Number(g.target_year) === mYear ? 0 : g.goal_type === 'long_term' ? 1 : g.goal_type === 'annual' ? 2 : 3;
                const label = (g) => g.goal_type === 'annual' ? 'Annual ' + g.target_year : g.goal_type === 'monthly' ? 'Monthly ' + (g.target_month || '') : 'Long-term';
                const options = (res.goals || []).filter(g => !here.has(g.id) && !['completed', 'abandoned'].includes(g.status))
                    .sort((a, b) => rank(a) - rank(b));
                body.innerHTML = options.length ? options.map(g => `
                    <button type="button" class="headline-option w-100 text-start" data-gid="${g.id}">
                        <div class="fw-semibold">${escapeHtml(g.title)}</div>
                        <div class="small text-muted-journal">${escapeHtml(label(g))} · ${g.progress_pct}%</div>
                    </button>`).join('') : emptyHtml('No other open goals to add.');
                body.querySelectorAll('[data-gid]').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        try {
                            await apiRequest('goals.php', { method: 'POST', body: { action: 'add_month', goal_id: Number(btn.dataset.gid), month } });
                            modal.hide();
                            showToast('Added to this month');
                            reload();
                        } catch (err) { showToast(err.message, true); }
                    });
                });
            } catch (err) {
                body.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
            }
        });

        // Add Monthly Task
        const monthlyPrio = wireSeg(container, 'monthlyPrioSeg');
        document.getElementById('monthlyTaskForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                const dueVal = document.getElementById('monthlyTaskDue').value || null;
                const created = await apiRequest('tasks.php', {
                    method: 'POST',
                    body: {
                        action: 'create',
                        title: document.getElementById('monthlyTaskTitle').value.trim(),
                        priority: monthlyPrio(),
                        origin_type: 'monthly',
                        origin_month: month,
                        due_date: dueVal,
                    },
                });
                if (document.getElementById('monthlyTaskRepeat').checked && created.task) {
                    await apiRequest('tasks.php', {
                        method: 'POST',
                        body: { action: 'make_recurring', task_id: created.task.id, frequency: 'monthly', interval_value: 1, due_day: dueVal ? Number(dueVal.slice(8, 10)) : null },
                    });
                    showToast('Added. It will repeat every month.');
                }
                reload();
            } catch (err) {
                showToast(err.message, true);
            }
        });

        // Render Monthly Tasks with schedule indicator & button
        const mTasksEl = document.getElementById('monthlyTasksList');
        if (data.tasks.length === 0) {
            mTasksEl.innerHTML = emptyHtml('No tasks in this month yet.');
        } else {
            data.tasks.forEach(t => {
                const wrap = document.createElement('div');
                const row = renderTaskRow(t, { onRefresh: reload, showOrigin: false });
                if (t.occurrence_status === 'open') {
                    const schedBtn = document.createElement('button');
                    schedBtn.type = 'button';
                    schedBtn.className = 'btn btn-sm btn-ghost-journal ms-1';
                    schedBtn.style.fontSize = '0.72rem';
                    schedBtn.textContent = t.scheduled_date ? `On ${t.scheduled_date.slice(5)}` : 'Schedule';
                    schedBtn.addEventListener('click', () => openScheduleModal(t.task_id, month, reload, t.scheduled_occ_id, t.scheduled_date));
                    row.querySelector('.d-flex').prepend(schedBtn);
                }
                wrap.appendChild(row);
                mTasksEl.appendChild(wrap);
            });
        }

        // Save Reflection
        document.getElementById('monthlyReflectionForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                await apiRequest('monthly.php', {
                    method: 'POST',
                    body: {
                        action: 'save_reflection',
                        month,
                        went_well: document.getElementById('reflWell').value.trim(),
                        didnt_go_well: document.getElementById('reflNotWell').value.trim(),
                        accomplished: document.getElementById('reflAccomp').value.trim(),
                        learned: document.getElementById('reflLearned').value.trim(),
                        next_focus: document.getElementById('reflNext').value.trim(),
                    },
                });
                showToast('Monthly reflection saved');
            } catch (err) {
                showToast(err.message, true);
            }
        });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}

function openScheduleModal(taskId, month, onDone, scheduledOccId = null, scheduledDate = null) {
    const modalEl = document.getElementById('appModal');
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    document.getElementById('appModalTitle').textContent = 'Schedule Monthly Task to Day';
    const defaultDate = month === currentMonthStr() ? todayStr() : `${month}-01`;

    document.getElementById('appModalBody').innerHTML = `
        <form id="scheduleMonthlyForm">
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Assign to Date</label>
                <input type="date" id="schedDateInput" class="form-control journal-input" value="${defaultDate}" required>
            </div>
            ${scheduledOccId ? `<div class="small text-muted-journal mb-3">Booked on ${escapeHtml(scheduledDate || '')}. Scheduled by mistake? <button type="button" class="btn btn-sm btn-ghost-journal ms-1" id="unlinkDayBtn"><i class="bi bi-box-arrow-left me-1"></i>Unlink from that day</button></div>` : ''}
            <div class="d-flex justify-content-end gap-2">
                <button type="button" class="btn btn-ghost-journal" data-bs-dismiss="modal">Cancel</button>
                <button type="submit" class="btn btn-accent">Assign</button>
            </div>
        </form>
    `;

    document.getElementById('unlinkDayBtn')?.addEventListener('click', async () => {
        try {
            await apiRequest('tasks.php', { method: 'POST', body: { action: 'unschedule', occurrence_id: scheduledOccId } });
            modal.hide();
            showToast('Taken off the day. It stays on the monthly list.');
            onDone();
        } catch (err) {
            showToast(err.message, true);
        }
    });

    document.getElementById('scheduleMonthlyForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const toDate = document.getElementById('schedDateInput').value;
            await apiRequest('tasks.php', {
                method: 'POST',
                body: { action: 'schedule_monthly', task_id: taskId, to_date: toDate },
            });
            modal.hide();
            showToast(`Scheduled for ${toDate}`);
            onDone();
        } catch (err) {
            showToast(err.message, true);
        }
    });
    modal.show();
}

function openHeadlinePicker(dStr, evs, current, onDone) {
    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('appModal'));
    document.getElementById('appModalTitle').textContent = formatDisplayDate(dStr);
    const body = document.getElementById('appModalBody');
    body.innerHTML = `
        <p class="small text-muted-journal mb-3">Pick the one the calendar should show for this day. They all stay on the day's page.</p>
        <div class="headline-list">
            ${evs.map(ev => `
                <button type="button" class="headline-option ${Number(ev.id) === Number(current.id) ? 'active' : ''}" data-id="${ev.id}">
                    <span class="bujo-sym">${bujoSymbol(ev.entry_type)}</span>
                    <span class="flex-grow-1 text-start">
                        <span class="d-block ${ev.cancelled_at ? 'ev-cancelled' : ''}">${escapeHtml(ev.title)}${ev.cancelled_at ? ' · cancelled' : ''}</span>
                        ${ev.end_date ? `<span class="d-block small text-muted-journal">${escapeHtml(formatRange(ev.entry_date, ev.end_date))}</span>` : ''}
                    </span>
                    <i class="bi bi-check2 headline-check"></i>
                </button>`).join('')}
        </div>
    `;
    body.querySelectorAll('.headline-option').forEach(btn => {
        btn.addEventListener('click', async () => {
            try {
                await apiRequest('monthly.php', { method: 'POST', body: { action: 'set_headline', date: dStr, entry_id: Number(btn.dataset.id) } });
                modal.hide();
                onDone();
            } catch (err) {
                showToast(err.message, true);
            }
        });
    });
    modal.show();
}
