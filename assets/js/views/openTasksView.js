import { apiRequest } from '../api.js';
import { renderTaskRow } from '../components/taskItem.js';
import { emptyHtml, escapeHtml, formatDisplayDate, formatMonthTitle, startLoading, todayStr } from '../utils.js';

let filterText = '';

function daysBetween(a, b) {
    return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
}

function agoLabel(date, today) {
    const n = daysBetween(date, today);
    if (n === 1) return 'yesterday';
    if (n < 14) return `${n} days ago`;
    if (n < 60) return `${Math.round(n / 7)} weeks ago`;
    return `${Math.round(n / 30)} months ago`;
}

export async function renderOpenTasksView(container) {
    startLoading(container, 'Finding everything still open…');
    try {
        const res = await apiRequest('tasks.php', { params: { action: 'open' } });
        const all = res.tasks || [];
        const reload = () => renderOpenTasksView(container);
        const today = todayStr();
        const month = today.slice(0, 7);

        container.innerHTML = `
            <div class="page-head">
                <div class="min-w-0">
                    <h2 class="page-title">Open tasks</h2>
                    <div class="page-sub" id="openSummary"></div>
                </div>
            </div>
            <div class="open-search">
                <i class="bi bi-funnel"></i>
                <input type="search" id="openFilter" placeholder="Filter, e.g. pants" value="${escapeHtml(filterText)}" autocomplete="off" aria-label="Filter open tasks">
            </div>
            <div id="openGroups"></div>`;

        const groupsEl = document.getElementById('openGroups');
        const summaryEl = document.getElementById('openSummary');

        const draw = () => {
            const q = filterText.trim().toLowerCase();
            const tasks = q ? all.filter(t => (t.title + ' ' + (t.notes || '')).toLowerCase().includes(q)) : all;

            const dayOf = (t) => (t.occurrence_type === 'daily' ? t.occurrence_date : null);
            const overdueDays = tasks.filter(t => dayOf(t) && dayOf(t) < today);
            const overdueMonths = tasks.filter(t => t.occurrence_type === 'monthly' && t.occurrence_month < month);
            const todays = tasks.filter(t => dayOf(t) === today);
            const upcoming = tasks.filter(t => dayOf(t) && dayOf(t) > today);
            const thisMonth = tasks.filter(t => t.occurrence_type === 'monthly' && t.occurrence_month === month);
            const later = tasks.filter(t => t.occurrence_type === 'monthly' && t.occurrence_month > month);
            const overdueCount = overdueDays.length + overdueMonths.length;

            summaryEl.textContent = all.length === 0
                ? 'Nothing left open'
                : `${all.length} open${overdueCount ? ` · ${overdueCount} behind you` : ''}`;

            groupsEl.innerHTML = '';
            const addGroup = (title, items, { tone = '', sub = null } = {}) => {
                if (!items.length) return;
                const card = document.createElement('section');
                card.className = `journal-card open-group ${tone}`;
                card.innerHTML = `<div class="journal-card-header"><h3 class="journal-card-title">${escapeHtml(title)}</h3><span class="small text-muted-journal">${items.length}</span></div><div class="open-group-body"></div>`;
                const body = card.querySelector('.open-group-body');
                let lastKey = null;
                items.forEach(t => {
                    const key = sub ? sub(t) : null;
                    if (key && key !== lastKey) {
                        const h = document.createElement('div');
                        h.className = 'open-sub';
                        h.innerHTML = key;
                        body.appendChild(h);
                        lastKey = key;
                    }
                    body.appendChild(renderTaskRow(t, { onRefresh: reload }));
                });
                groupsEl.appendChild(card);
            };

            // Oldest first inside "behind you": earlier months, then earlier days.
            const behind = [...overdueMonths, ...overdueDays];
            addGroup('Behind you', behind, {
                tone: 'is-overdue',
                sub: (t) => t.occurrence_type === 'daily'
                    ? `${escapeHtml(formatDisplayDate(t.occurrence_date))} <span>· ${escapeHtml(agoLabel(t.occurrence_date, today))}</span>`
                    : `${escapeHtml(formatMonthTitle(t.occurrence_month))} list`,
            });
            addGroup('Today', todays);
            addGroup('This month’s list', thisMonth);
            addGroup('Coming up', upcoming, { sub: (t) => escapeHtml(formatDisplayDate(t.occurrence_date)) });
            addGroup('Later months', later, { sub: (t) => `${escapeHtml(formatMonthTitle(t.occurrence_month))} list` });

            if (!groupsEl.children.length) {
                groupsEl.innerHTML = `<div class="journal-card">${emptyHtml(q ? 'No open task matches that.' : 'Nothing is waiting. A clear slate.')}</div>`;
            }
        };

        draw();
        document.getElementById('openFilter').addEventListener('input', (e) => { filterText = e.target.value; draw(); });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
