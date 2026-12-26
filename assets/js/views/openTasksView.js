import { apiRequest } from '../api.js';
import { renderTaskRow } from '../components/taskItem.js';
import { goalCard } from './goalsView.js';
import { emptyHtml, escapeHtml, formatDisplayDate, formatMonthTitle, startLoading, todayStr } from '../utils.js';

let filterText = '';
let openTab = 'tasks';

function tabsHtml() {
    return `<div class="tabs-row"><div class="quick-type-pills" role="tablist">
        <button type="button" class="quick-type-pill ${openTab === 'tasks' ? 'active' : ''}" data-otab="tasks">Tasks</button>
        <button type="button" class="quick-type-pill ${openTab === 'goals' ? 'active' : ''}" data-otab="goals">Goals</button>
    </div></div>`;
}

function wireTabs(container) {
    container.querySelectorAll('[data-otab]').forEach(b => b.addEventListener('click', () => {
        openTab = b.dataset.otab;
        renderOpenTasksView(container);
    }));
}

/** Every goal still in play, grouped by when it is due, so none slips away. */
async function renderOpenGoals(container) {
    startLoading(container, 'Finding every goal still open…');
    try {
        const res = await apiRequest('goals.php');
        const reload = () => renderOpenTasksView(container);
        const open = (res.goals || []).filter(g => ['not_started', 'in_progress', 'paused'].includes(g.status));
        const month = todayStr().slice(0, 7);
        const year = Number(month.slice(0, 4));
        const active = open.filter(g => g.status !== 'paused');

        const lastMonthOf = (g) => [g.target_month, ...(g.months || [])].filter(Boolean).sort().pop() || null;
        const behind = [], thisMonth = [], thisYear = [], coming = [], longTerm = [];
        active.forEach(g => {
            if (g.goal_type === 'long_term') { longTerm.push(g); return; }
            const last = lastMonthOf(g);
            if (g.goal_type === 'monthly') {
                const m = g.target_month || last;
                if (m && m < month) behind.push(g);
                else if (m === month || (g.months || []).includes(month)) thisMonth.push(g);
                else coming.push(g);
            } else {
                const y = Number(g.target_year) || year;
                if (y < year) behind.push(g);
                else if ((g.months || []).includes(month)) thisMonth.push(g);
                else if (y === year) thisYear.push(g);
                else coming.push(g);
            }
        });
        const paused = open.filter(g => g.status === 'paused');

        container.innerHTML = `
            <div class="page-head"><div class="min-w-0">
                <h2 class="page-title">Still open</h2>
                <div class="page-sub">${open.length ? `${open.length} goal${open.length === 1 ? '' : 's'} in play${behind.length ? ` · ${behind.length} past their time` : ''}` : 'No goals in play'}</div>
            </div></div>
            ${tabsHtml()}
            <div id="openGroups"></div>`;
        wireTabs(container);

        const groupsEl = document.getElementById('openGroups');
        const addGroup = (title, items, tone = '') => {
            if (!items.length) return;
            const card = document.createElement('section');
            card.className = `open-group ${tone}`;
            card.innerHTML = `<div class="year-month-head mb-2">${escapeHtml(title)} <span class="small text-muted-journal">· ${items.length}</span></div>`;
            items.forEach(g => card.appendChild(goalCard(g, reload)));
            groupsEl.appendChild(card);
        };
        addGroup('Past their time', behind);
        addGroup('This month', thisMonth);
        addGroup('This year', thisYear);
        addGroup('Coming up', coming);
        addGroup('Long-term', longTerm);
        addGroup('Paused', paused);
        if (!groupsEl.children.length) {
            groupsEl.innerHTML = `<div class="journal-card">${emptyHtml('No goals are waiting.')}</div>`;
        }
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}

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
    if (openTab === 'goals') return renderOpenGoals(container);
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
                    <h2 class="page-title">Still open</h2>
                    <div class="page-sub" id="openSummary"></div>
                </div>
            </div>
            ${tabsHtml()}
            <div class="open-search">
                <i class="bi bi-funnel"></i>
                <input type="search" id="openFilter" placeholder="Filter, e.g. pants" value="${escapeHtml(filterText)}" autocomplete="off" aria-label="Filter open tasks">
            </div>
            <div id="openGroups"></div>`;

        wireTabs(container);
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
