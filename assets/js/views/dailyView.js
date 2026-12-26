import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { renderTaskRow } from '../components/taskItem.js';
import { bindRowMenu, menuButtonHtml, softDelete, cancelEntry } from '../components/actions.js';
import { openEntryEditor } from '../components/entryEditor.js';
import { segHtml, wireSeg, dateNavHtml } from '../components/composer.js';
import { mountMood } from '../components/mood.js';
import { addDays, bujoSymbol, escapeHtml, formatDisplayDate, formatRange, emptyHtml, showToast, timeChipHtml, REPEAT_LABEL, todayStr, startLoading } from '../utils.js';

export async function renderDailyView(container) {
    const date = appState.currentDate || todayStr();
    startLoading(container, 'Loading daily journal...');

    try {
        const data = await apiRequest('daily.php', { params: { date } });
        const reload = () => renderDailyView(container);

        container.innerHTML = `
            <div class="page-head">
                <div class="min-w-0">
                    <h2 class="page-title">${escapeHtml(formatDisplayDate(date))}</h2>
                    <div class="page-sub">${date === todayStr() ? 'Today' : date}</div>
                </div>
                ${dateNavHtml({ prevId: 'prevDayBtn', nextId: 'nextDayBtn', inputId: 'dailyDatePicker', type: 'date', value: date })}
            </div>

            ${date <= todayStr() ? '<div id="dailyMood" class="mb-3"></div>' : ''}

            <!-- Quick Inline Add -->
            <div class="journal-card">
                <form id="dailyInlineForm" class="composer">
                    <div class="composer-row">
                        <input type="text" id="dailyEntryTitle" class="composer-input" placeholder="Add to this day…" required maxlength="500" autocomplete="off" aria-label="Add to this day">
                        <button type="submit" class="composer-send" aria-label="Add"><i class="bi bi-arrow-up"></i></button>
                    </div>
                    <div class="composer-opts">
                        ${segHtml('dailyTypeSeg', [{ value: 'task', label: '• Task' }, { value: 'event', label: '○ Event' }, { value: 'note', label: '– Note' }], 'task')}
                        <span id="dailyPrioWrap">${segHtml('dailyPrioSeg', [{ value: 'high', label: 'High' }, { value: 'medium', label: 'Med' }, { value: 'low', label: 'Low' }], 'medium')}</span>
                    </div>
                </form>

                ${data.unscheduled_monthly.length > 0 ? `
                    <div class="schedule-row">
                        <span class="small text-muted-journal">Schedule from the monthly list</span>
                        <div class="schedule-controls">
                            <select id="pickMonthlyTask" class="form-select form-select-sm journal-input" aria-label="Monthly task">
                                <option value="">Choose a task…</option>
                                ${data.unscheduled_monthly.map(t => `<option value="${t.task_id}">${escapeHtml(t.title)} (${t.priority})</option>`).join('')}
                            </select>
                            <button type="button" class="btn btn-sm btn-ghost-journal" id="scheduleMonthlyBtn">Add to this day</button>
                        </div>
                    </div>
                ` : ''}
            </div>

            <!-- Tasks -->
            <div class="journal-card">
                <div class="journal-card-header">
                    <h3 class="journal-card-title">Tasks</h3>
                    <span class="small text-muted-journal">${data.tasks.length}</span>
                </div>
                <div id="dailyTasksContainer"></div>
            </div>

            <!-- Events & Notes -->
            <div class="journal-card">
                <div class="journal-card-header">
                    <h3 class="journal-card-title">Events &amp; Notes</h3>
                    <span class="small text-muted-journal">${data.entries.length}</span>
                </div>
                <div id="dailyEntriesContainer"></div>
            </div>
        `;

        const moodEl = document.getElementById('dailyMood');
        if (moodEl) mountMood(moodEl, date, data.mood);

        // Date navigation
        document.getElementById('prevDayBtn').addEventListener('click', () => {
            appState.currentDate = addDays(date, -1);
            reload();
        });
        document.getElementById('nextDayBtn').addEventListener('click', () => {
            appState.currentDate = addDays(date, 1);
            reload();
        });
        document.getElementById('dailyDatePicker').addEventListener('change', (e) => {
            if (e.target.value) {
                appState.currentDate = e.target.value;
                reload();
            }
        });

        // Type + priority choices
        const prioWrap = document.getElementById('dailyPrioWrap');
        const typeVal = wireSeg(container, 'dailyTypeSeg', (v) => prioWrap.classList.toggle('d-none', v !== 'task'));
        const prioVal = wireSeg(container, 'dailyPrioSeg');

        // Inline add
        document.getElementById('dailyInlineForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const type = typeVal();
            const title = document.getElementById('dailyEntryTitle').value.trim();
            if (!title) return;

            try {
                if (type === 'task') {
                    await apiRequest('tasks.php', {
                        method: 'POST',
                        body: {
                            action: 'create',
                            title,
                            priority: prioVal(),
                            origin_type: 'daily',
                            origin_date: date,
                            origin_month: date.slice(0, 7),
                        },
                    });
                } else {
                    await apiRequest('daily.php', {
                        method: 'POST',
                        body: {
                            action: 'create_entry',
                            entry_type: type,
                            scope: 'daily',
                            entry_date: date,
                            entry_month: date.slice(0, 7),
                            title,
                        },
                    });
                }
                reload();
            } catch (err) {
                showToast(err.message, true);
            }
        });

        // Schedule monthly task
        const schedBtn = document.getElementById('scheduleMonthlyBtn');
        if (schedBtn) {
            schedBtn.addEventListener('click', async () => {
                const taskId = document.getElementById('pickMonthlyTask').value;
                if (!taskId) return;
                try {
                    await apiRequest('tasks.php', {
                        method: 'POST',
                        body: { action: 'schedule_monthly', task_id: Number(taskId), to_date: date },
                    });
                    showToast('Monthly task scheduled for ' + date);
                    reload();
                } catch (err) {
                    showToast(err.message, true);
                }
            });
        }

        // Render tasks
        const tasksEl = document.getElementById('dailyTasksContainer');
        if (data.tasks.length === 0) {
            tasksEl.innerHTML = emptyHtml('No tasks recorded for this day.');
        } else {
            data.tasks.forEach(t => tasksEl.appendChild(renderTaskRow(t, { onRefresh: reload })));
        }

        // Render events & notes
        const entriesEl = document.getElementById('dailyEntriesContainer');
        if (data.entries.length === 0) {
            entriesEl.innerHTML = emptyHtml('No events or notes recorded for this day.');
        } else {
            entriesEl.innerHTML = '';
            data.entries.forEach(ev => {
                const row = document.createElement('div');
                const cancelled = !!ev.cancelled_at;
                const repeats = ev.repeat_rule && ev.repeat_rule !== 'none';
                row.className = 'bujo-row';
                row.innerHTML = `
                    <span class="bujo-bullet-btn ${cancelled ? 'cancelled' : ''}"><span class="bujo-sym">${cancelled ? '⊘' : bujoSymbol(ev.entry_type)}</span></span>
                    <div class="bujo-text">
                        <div class="bujo-title ${cancelled ? 'cancelled' : ''}">${escapeHtml(ev.title)}${cancelled ? ' <span class="tag-pill ms-1">Cancelled</span>' : ''}</div>
                        ${(ev.entry_time || repeats) ? `<div class="bujo-meta">${timeChipHtml(ev.entry_time)}${repeats ? `<span class="tag-pill"><i class="bi bi-arrow-repeat"></i> ${escapeHtml(REPEAT_LABEL[ev.repeat_rule])}</span>` : ''}</div>` : ''}
                        ${ev.end_date ? `<div class="bujo-meta"><span class="tag-pill"><i class="bi bi-calendar-range"></i> ${escapeHtml(formatRange(ev.entry_date, ev.end_date))}</span><span>Day ${dayNumber(ev.entry_date, date)} of ${dayNumber(ev.entry_date, ev.end_date)}</span></div>` : ''}
                        ${ev.content ? `<div class="small text-muted-journal">${escapeHtml(ev.content)}</div>` : ''}
                    </div>
                    ${menuButtonHtml('Entry actions')}
                `;
                bindRowMenu(row.querySelector('.row-menu-btn'), () => [
                    { label: 'Edit', icon: 'bi-pencil', onClick: () => openEntryEditor(ev, 'daily.php', reload) },
                    cancelled
                        ? { label: 'Reinstate', icon: 'bi-arrow-counterclockwise', onClick: () => cancelEntry(ev.id, ev.title, false, reload, repeats ? date : null) }
                        : { label: repeats ? 'Cancel this day only' : (ev.entry_type === 'event' ? 'Cancel event' : 'Cancel note'), icon: 'bi-slash-circle', onClick: () => cancelEntry(ev.id, ev.title, true, reload, repeats ? date : null) },
                    { label: repeats ? 'Delete (all repeats)' : 'Delete', icon: 'bi-trash3', danger: true, onClick: () => softDelete('entry', ev.id, ev.title, reload) },
                ]);
                entriesEl.appendChild(row);
            });
        }
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}

/** 1-based day number of `date` within a range that starts on `start`. */
function dayNumber(start, date) {
    const ms = new Date(date + 'T12:00:00') - new Date(start + 'T12:00:00');
    return Math.round(ms / 86400000) + 1;
}
