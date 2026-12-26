import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { bindRowMenu, menuButtonHtml, softDelete, cancelEntry } from '../components/actions.js';
import { openEntryEditor } from '../components/entryEditor.js';
import { renderTaskRow } from '../components/taskItem.js';
import { escapeHtml, formatMonthTitle, formatRange, emptyHtml, showToast, startLoading } from '../utils.js';

export async function renderFutureLogView(container) {
    const year = appState.currentYear || new Date().getFullYear();
    startLoading(container, 'Loading future log...');

    try {
        const data = await apiRequest('future_log.php', { params: { year } });
        const reload = () => renderFutureLogView(container);
        const monthKeys = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);

        // An event that spans several months is listed under each month it touches.
        const eventsByMonth = Object.fromEntries(monthKeys.map(k => [k, []]));
        (data.events || []).forEach(ev => {
            const startKey = ev.entry_date ? ev.entry_date.slice(0, 7) : ev.entry_month;
            const endKey = ev.end_date ? ev.end_date.slice(0, 7) : startKey;
            monthKeys.forEach(k => {
                if (k >= startKey && k <= endKey) eventsByMonth[k].push(ev);
            });
        });
        const tasksByMonth = {};
        (data.tasks || []).forEach(t => {
            (tasksByMonth[t.occurrence_month] = tasksByMonth[t.occurrence_month] || []).push(t);
        });

        container.innerHTML = `
            <div class="page-head">
                <div class="min-w-0">
                    <h2 class="page-title">Future Log</h2>
                    <div class="page-sub">Events land on their monthly calendar. Tasks moved to a later month wait here.</div>
                </div>
                <div class="date-nav date-nav-compact">
                    <button type="button" class="date-nav-btn" id="prevYearBtn" aria-label="Previous year"><i class="bi bi-chevron-left"></i></button>
                    <span class="date-nav-label is-static">${year}</span>
                    <button type="button" class="date-nav-btn" id="nextYearBtn" aria-label="Next year"><i class="bi bi-chevron-right"></i></button>
                </div>
            </div>

            <div class="journal-card">
                <form id="futureLogForm" class="row g-2 align-items-end">
                    <div class="col-12">
                        <input type="text" id="flTitle" class="form-control journal-input" placeholder="Add an upcoming event…" required maxlength="500" autocomplete="off">
                    </div>
                    <div class="col-6 col-sm-4">
                        <label class="form-label small text-muted-journal mb-1">Starts</label>
                        <input type="date" id="flDate" class="form-control form-control-sm journal-input" required value="${year}-01-01">
                    </div>
                    <div class="col-6 col-sm-4">
                        <label class="form-label small text-muted-journal mb-1">Ends (optional)</label>
                        <input type="date" id="flEnd" class="form-control form-control-sm journal-input" min="${year}-01-01">
                    </div>
                    <div class="col-12 col-sm-4 d-grid">
                        <button type="submit" class="btn btn-sm btn-accent">Add event</button>
                    </div>
                </form>
            </div>

            <div class="row g-3" id="futureLogMonths"></div>
        `;

        document.getElementById('prevYearBtn').addEventListener('click', () => {
            appState.currentYear = year - 1;
            reload();
        });
        document.getElementById('nextYearBtn').addEventListener('click', () => {
            appState.currentYear = year + 1;
            reload();
        });

        const startEl = document.getElementById('flDate');
        const endEl = document.getElementById('flEnd');
        startEl.addEventListener('change', () => {
            endEl.min = startEl.value;
            if (endEl.value && endEl.value < startEl.value) endEl.value = '';
        });

        document.getElementById('futureLogForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const d = startEl.value;
            const title = document.getElementById('flTitle').value.trim();
            if (!d || !title) return;
            try {
                await apiRequest('future_log.php', {
                    method: 'POST',
                    body: { action: 'create_entry', entry_date: d, end_date: endEl.value || null, entry_month: d.slice(0, 7), title },
                });
                showToast('Added to the future log');
                reload();
            } catch (err) {
                showToast(err.message, true);
            }
        });

        const grid = document.getElementById('futureLogMonths');
        monthKeys.forEach(mKey => {
            const events = eventsByMonth[mKey];
            const tasks = tasksByMonth[mKey] || [];
            const col = document.createElement('div');
            col.className = 'col-12 col-md-6';
            col.innerHTML = `
                <div class="journal-card h-100 mb-0">
                    <h3 class="journal-card-title mb-2">${escapeHtml(formatMonthTitle(mKey))}</h3>
                    <div class="fl-events"></div>
                    <div class="fl-tasks"></div>
                    ${events.length === 0 && tasks.length === 0 ? emptyHtml('Nothing planned.') : ''}
                </div>
            `;

            const eventsEl = col.querySelector('.fl-events');
            events.forEach(ev => {
                const row = document.createElement('div');
                row.className = 'd-flex justify-content-between align-items-center py-1 border-bottom-journal small';
                const label = ev.entry_date ? formatRange(ev.entry_date, ev.end_date) : '';
                const cancelled = !!ev.cancelled_at;
                row.innerHTML = `
                    <div class="min-w-0 ${cancelled ? 'is-cancelled' : ''}">
                        <span class="bujo-sym me-1">${cancelled ? '⊘' : '○'}</span>
                        <span class="text-muted-journal me-1">${escapeHtml(label)}</span>
                        <span class="ev-title">${escapeHtml(ev.title)}</span>
                    </div>
                    ${menuButtonHtml('Event actions')}
                `;
                bindRowMenu(row.querySelector('.row-menu-btn'), () => [
                    { label: 'Edit', icon: 'bi-pencil', onClick: () => openEntryEditor(ev, 'future_log.php', reload) },
                    cancelled
                        ? { label: 'Reinstate', icon: 'bi-arrow-counterclockwise', onClick: () => cancelEntry(ev.id, ev.title, false, reload, ev.repeat_rule && ev.repeat_rule !== 'none' ? ev.entry_date : null) }
                        : { label: 'Cancel event', icon: 'bi-slash-circle', onClick: () => cancelEntry(ev.id, ev.title, true, reload, ev.repeat_rule && ev.repeat_rule !== 'none' ? ev.entry_date : null) },
                    { label: 'Delete', icon: 'bi-trash3', danger: true, onClick: () => softDelete('entry', ev.id, ev.title, reload) },
                ]);
                eventsEl.appendChild(row);
            });

            if (tasks.length) {
                const taskEl = col.querySelector('.fl-tasks');
                taskEl.innerHTML = `<div class="dash-subhead mt-3 mb-1">Planned tasks</div>`;
                tasks.forEach(t => taskEl.appendChild(renderTaskRow(t, { onRefresh: reload, showOrigin: false })));
            }
            grid.appendChild(col);
        });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
