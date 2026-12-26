import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { bindRowMenu, menuButtonHtml, softDelete } from '../components/actions.js';
import { openEntryEditor } from '../components/entryEditor.js';
import { escapeHtml, formatMonthTitle, formatShortDate, emptyHtml, showToast, startLoading } from '../utils.js';

export async function renderFutureLogView(container) {
    const year = appState.currentYear || new Date().getFullYear();
    startLoading(container, 'Loading future log...');

    try {
        const data = await apiRequest('future_log.php', { params: { year } });
        const reload = () => renderFutureLogView(container);

        const byMonth = {};
        for (let m = 1; m <= 12; m++) {
            byMonth[`${year}-${String(m).padStart(2, '0')}`] = [];
        }
        (data.events || []).forEach(ev => {
            if (!byMonth[ev.entry_month]) byMonth[ev.entry_month] = [];
            byMonth[ev.entry_month].push(ev);
        });

        container.innerHTML = `
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <div>
                    <h2 class="h5 fw-semibold mb-0">Future Log — ${year}</h2>
                    <div class="small text-muted-journal">Events recorded here automatically appear in their monthly calendar</div>
                </div>
                <div class="d-flex align-items-center gap-1">
                    <button type="button" class="btn btn-sm btn-ghost-journal" id="prevYearBtn"><i class="bi bi-chevron-left"></i> ${year - 1}</button>
                    <button type="button" class="btn btn-sm btn-ghost-journal" id="nextYearBtn">${year + 1} <i class="bi bi-chevron-right"></i></button>
                </div>
            </div>

            <div class="journal-card">
                <form id="futureLogForm" class="row g-2 align-items-center">
                    <div class="col-12 col-sm-auto">
                        <input type="date" id="flDate" class="form-control form-control-sm journal-input" required value="${year}-01-01">
                    </div>
                    <div class="col">
                        <input type="text" id="flTitle" class="form-control form-control-sm journal-input" placeholder="Add an upcoming event..." required>
                    </div>
                    <div class="col-auto">
                        <button type="submit" class="btn btn-sm btn-accent">Add Event</button>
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

        document.getElementById('futureLogForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const d = document.getElementById('flDate').value;
            const title = document.getElementById('flTitle').value.trim();
            if (!d || !title) return;
            try {
                await apiRequest('future_log.php', {
                    method: 'POST',
                    body: { action: 'create_entry', entry_date: d, entry_month: d.slice(0, 7), title },
                });
                showToast('Future log event added');
                reload();
            } catch (err) {
                showToast(err.message, true);
            }
        });

        const grid = document.getElementById('futureLogMonths');
        Object.entries(byMonth).forEach(([mKey, events]) => {
            const col = document.createElement('div');
            col.className = 'col-12 col-md-6';
            col.innerHTML = `
                <div class="journal-card h-100 mb-0">
                    <h3 class="journal-card-title mb-2">${escapeHtml(formatMonthTitle(mKey))}</h3>
                    ${events.length === 0 ? emptyHtml('No events.') : events.map(ev => `
                        <div class="d-flex justify-content-between align-items-center py-1 border-bottom-journal small">
                            <div>
                                <span class="bujo-sym me-1">○</span>
                                <span class="text-muted-journal me-1">${ev.entry_date ? escapeHtml(formatShortDate(ev.entry_date).split(',')[0]) : ''}</span>
                                <span>${escapeHtml(ev.title)}</span>
                            </div>
                            ${menuButtonHtml('Event actions')}
                        </div>
                    `).join('')}
                </div>
            `;
            col.querySelectorAll('.border-bottom-journal').forEach((rowEl, idx) => {
                const ev = events[idx];
                bindRowMenu(rowEl.querySelector('.row-menu-btn'), () => [
                    { label: 'Edit', icon: 'bi-pencil', onClick: () => openEntryEditor(ev, 'future_log.php', reload) },
                    { label: 'Delete', icon: 'bi-trash3', danger: true, onClick: () => softDelete('entry', ev.id, ev.title, reload) },
                ]);
            });
            grid.appendChild(col);
        });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
