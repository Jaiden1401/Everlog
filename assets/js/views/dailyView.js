import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { renderTaskRow } from '../components/taskItem.js';
import { bindRowMenu, menuButtonHtml, softDelete } from '../components/actions.js';
import { openEntryEditor } from '../components/entryEditor.js';
import { addDays, bujoSymbol, escapeHtml, formatDisplayDate, formatRange, emptyHtml, showToast, todayStr, startLoading } from '../utils.js';

export async function renderDailyView(container) {
    const date = appState.currentDate || todayStr();
    startLoading(container, 'Loading daily journal...');

    try {
        const data = await apiRequest('daily.php', { params: { date } });
        const reload = () => renderDailyView(container);

        container.innerHTML = `
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <div>
                    <h2 class="h5 fw-semibold mb-0">${escapeHtml(formatDisplayDate(date))}</h2>
                    <div class="small text-muted-journal">${date === todayStr() ? 'Today' : date}</div>
                </div>
                <div class="d-flex align-items-center gap-1">
                    <button type="button" class="btn btn-sm btn-ghost-journal" id="prevDayBtn" title="Previous day"><i class="bi bi-chevron-left"></i></button>
                    <input type="date" id="dailyDatePicker" class="form-control form-control-sm journal-input" value="${date}" style="width: auto;">
                    <button type="button" class="btn btn-sm btn-ghost-journal" id="nextDayBtn" title="Next day"><i class="bi bi-chevron-right"></i></button>
                </div>
            </div>

            <!-- Quick Inline Add -->
            <div class="journal-card">
                <form id="dailyInlineForm" class="row g-2 align-items-center">
                    <div class="col-12 col-sm-auto">
                        <select id="dailyEntryType" class="form-select form-select-sm journal-input">
                            <option value="task">• Task</option>
                            <option value="event">○ Event</option>
                            <option value="note">– Note</option>
                        </select>
                    </div>
                    <div class="col">
                        <input type="text" id="dailyEntryTitle" class="form-control form-control-sm journal-input" placeholder="Add a task, event, or note for ${date}..." required>
                    </div>
                    <div class="col-auto" id="dailyPrioWrap">
                        <select id="dailyTaskPrio" class="form-select form-select-sm journal-input">
                            <option value="high">High</option>
                            <option value="medium" selected>Med</option>
                            <option value="low">Low</option>
                        </select>
                    </div>
                    <div class="col-auto">
                        <button type="submit" class="btn btn-sm btn-accent">Add</button>
                    </div>
                </form>

                ${data.unscheduled_monthly.length > 0 ? `
                    <div class="mt-3 pt-2 border-top-journal d-flex flex-wrap align-items-center gap-2">
                        <span class="small text-muted-journal">Schedule from monthly list:</span>
                        <select id="pickMonthlyTask" class="form-select form-select-sm journal-input" style="max-width: 260px;">
                            <option value="">Select a monthly task...</option>
                            ${data.unscheduled_monthly.map(t => `<option value="${t.task_id}">${escapeHtml(t.title)} (${t.priority})</option>`).join('')}
                        </select>
                        <button type="button" class="btn btn-sm btn-ghost-journal" id="scheduleMonthlyBtn">Assign to ${date}</button>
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

        // Toggle priority visibility
        const typeSelect = document.getElementById('dailyEntryType');
        const prioWrap = document.getElementById('dailyPrioWrap');
        typeSelect.addEventListener('change', () => {
            prioWrap.classList.toggle('d-none', typeSelect.value !== 'task');
        });

        // Inline add
        document.getElementById('dailyInlineForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const type = typeSelect.value;
            const title = document.getElementById('dailyEntryTitle').value.trim();
            if (!title) return;

            try {
                if (type === 'task') {
                    await apiRequest('tasks.php', {
                        method: 'POST',
                        body: {
                            action: 'create',
                            title,
                            priority: document.getElementById('dailyTaskPrio').value,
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
                row.className = 'bujo-row';
                row.innerHTML = `
                    <span class="bujo-bullet-btn"><span class="bujo-sym">${bujoSymbol(ev.entry_type)}</span></span>
                    <div class="bujo-text">
                        <div class="bujo-title">${escapeHtml(ev.title)}</div>
                        ${ev.end_date ? `<div class="bujo-meta"><span class="tag-pill"><i class="bi bi-calendar-range"></i> ${escapeHtml(formatRange(ev.entry_date, ev.end_date))}</span><span>Day ${dayNumber(ev.entry_date, date)} of ${dayNumber(ev.entry_date, ev.end_date)}</span></div>` : ''}
                        ${ev.content ? `<div class="small text-muted-journal">${escapeHtml(ev.content)}</div>` : ''}
                    </div>
                    ${menuButtonHtml('Entry actions')}
                `;
                bindRowMenu(row.querySelector('.row-menu-btn'), () => [
                    { label: 'Edit', icon: 'bi-pencil', onClick: () => openEntryEditor(ev, 'daily.php', reload) },
                    { label: 'Delete', icon: 'bi-trash3', danger: true, onClick: () => softDelete('entry', ev.id, ev.title, reload) },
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
