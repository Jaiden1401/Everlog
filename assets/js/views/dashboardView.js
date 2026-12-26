import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { renderTaskRow } from '../components/taskItem.js';
import { setInboxBadge, setOverdueBadge } from '../components/navigation.js';
import { habitIconHtml, habitColor } from '../components/habitIcon.js';
import { openAppModal } from '../components/actions.js';
import { mountMood } from '../components/mood.js';
import {
    escapeHtml, formatDisplayDate, formatMonthTitle, formatRange, getGreeting,
    startLoading, showToast, todayStr, formatTime, REPEAT_LABEL,
} from '../utils.js';

const COLLAPSE_KEY = 'everlog.dash.collapsed';

function loadCollapsed() {
    try { return new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '[]')); } catch { return new Set(); }
}
function saveCollapsed(set) {
    try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...set])); } catch { /* storage unavailable */ }
}

function section(id, title, bodyHtml, { link = null, linkLabel = '', collapsed = false, count = null } = {}) {
    return `
        <section class="dash-card ${collapsed ? 'is-collapsed' : ''}" data-section="${id}">
            <header class="dash-card-head">
                <button type="button" class="dash-card-toggle" aria-expanded="${!collapsed}" data-toggle="${id}">
                    <i class="bi bi-chevron-down"></i>
                    <span class="dash-card-title">${escapeHtml(title)}</span>
                    ${count !== null ? `<span class="dash-count">${count}</span>` : ''}
                </button>
                ${link ? `<button type="button" class="dash-link" data-go="${link}">${escapeHtml(linkLabel)} <i class="bi bi-arrow-right-short"></i></button>` : ''}
            </header>
            <div class="dash-card-body">${bodyHtml}</div>
        </section>
    `;
}

/** A quiet prompt when a weekly or monthly review is due. */
function reviewBannerHtml(reviews) {
    if (!reviews) return '';
    const items = [];
    if (reviews.weekly && reviews.weekly.due) items.push({ kind: 'weekly', key: reviews.weekly.key, title: 'Time for your weekly review', sub: 'A calm look at the week: what is done, what is still open.' });
    if (reviews.monthly && reviews.monthly.due) items.push({ kind: 'monthly', key: reviews.monthly.key, title: 'Time for your monthly review', sub: 'Close the month: tidy what is left, then reflect.' });
    return items.map(r => `
        <div class="review-banner">
            <div class="review-banner-text"><i class="bi bi-journal-check"></i><div><div class="fw-semibold">${r.title}</div><div class="small text-muted-journal">${r.sub}</div></div></div>
            <div class="review-banner-actions">
                <button type="button" class="btn btn-sm btn-ghost-journal" data-review="${r.kind}|${r.key}" data-act="skip">Not now</button>
                <button type="button" class="btn btn-sm btn-accent" data-review="${r.kind}|${r.key}" data-act="open">Start</button>
            </div>
        </div>`).join('');
}

export async function renderDashboardView(container, navigate) {
    const today = todayStr();
    startLoading(container, 'Opening your journal…');

    try {
        const data = await apiRequest('dashboard.php', { params: { date: today } });
        const refresh = () => renderDashboardView(container, navigate);
        const collapsed = loadCollapsed();
        const name = appState.settings.display_name ? `, ${escapeHtml(appState.settings.display_name)}` : '';

        const tasks = data.today_tasks || [];
        const openTasks = tasks.filter(t => t.occurrence_status === 'open').length;
        const habits = data.habits || [];
        const habitsLeft = habits.filter(h => !h.logs || !h.logs[today]).length;

        const summaryBits = [];
        if (tasks.length === 0) summaryBits.push('A clear page');
        else summaryBits.push(openTasks === 0 ? 'Everything done' : `${openTasks} to do`);
        if (habits.length) summaryBits.push(habitsLeft === 0 ? 'habits logged' : `${habitsLeft} habit${habitsLeft === 1 ? '' : 's'} to log`);

        if (Number(data.overdue_count || 0)) summaryBits.push(`${data.overdue_count} still open from before`);

        const totalMonthly = data.monthly.all_tasks_count || 0;
        const doneMonthly = data.monthly.done_tasks_count || 0;
        const monthPct = totalMonthly > 0 ? Math.round((doneMonthly / totalMonthly) * 100) : 0;
        const monthlyGoals = data.monthly.goals || [];
        const openMonthly = data.monthly.open_tasks || [];

        const monthBody = `
            <div class="d-flex align-items-center gap-3 mb-3">
                <div class="ring" style="--pct:${monthPct}"><span>${monthPct}%</span></div>
                <div>
                    <div class="fw-medium">${doneMonthly} of ${totalMonthly} monthly tasks done</div>
                    <div class="small text-muted-journal">${openMonthly.length ? `${openMonthly.length} still open` : 'Nothing outstanding'}</div>
                </div>
            </div>
            ${monthlyGoals.length ? `<ul class="dash-list">${monthlyGoals.map(g => `
                <li><span class="dash-dot"></span><span class="flex-grow-1">${escapeHtml(g.title)}</span><span class="text-muted-journal small">${g.progress_pct}%</span></li>`).join('')}</ul>` : ''}
            ${openMonthly.length ? `<div class="dash-subhead">Still to do this month</div>
                <ul class="dash-list">${openMonthly.slice(0, 4).map(t => `<li><span class="bujo-sym">•</span><span>${escapeHtml(t.title)}</span></li>`).join('')}</ul>` : ''}
        `;

        const goalsBody = (data.goals || []).length
            ? data.goals.map(g => `
                <div class="mb-3">
                    <div class="d-flex justify-content-between small mb-1">
                        <span>${escapeHtml(g.title)}</span>
                        <span class="text-muted-journal">${g.progress_pct}%</span>
                    </div>
                    <div class="progress-journal"><div class="progress-journal-bar" style="width:${g.progress_pct}%"></div></div>
                </div>`).join('')
            : `<div class="dash-empty">No active goals yet. Add one with <strong>+</strong>.</div>`;

        const eventsBody = (data.upcoming_events || []).length
            ? `<ul class="dash-list">${data.upcoming_events.map(ev => `
                <li><span class="bujo-sym">${ev.cancelled_at ? '⊘' : '○'}</span>
                    <span class="flex-grow-1 ${ev.cancelled_at ? 'ev-cancelled' : ''}">${escapeHtml(ev.title)}</span>
                    <span class="text-muted-journal small">${escapeHtml(ev.entry_date ? formatRange(ev.entry_date, ev.end_date) : formatMonthTitle(ev.entry_month))}${ev.entry_time ? ' · ' + escapeHtml(formatTime(ev.entry_time)) : ''}${ev.repeat_rule && ev.repeat_rule !== 'none' ? ' <i class="bi bi-arrow-repeat" title="' + escapeHtml(REPEAT_LABEL[ev.repeat_rule]) + '"></i>' : ''}</span>
                </li>`).join('')}</ul>`
            : `<div class="dash-empty">Nothing coming up.</div>`;

        const th = data.featured_thought;
        const thoughtBody = th
            ? `<button type="button" class="dash-thought" id="dashThought" aria-label="Open this thought">
                    ${th.title ? `<span class="dash-thought-title">${escapeHtml(th.title)}</span>` : ''}
                    <span class="dash-thought-text">${escapeHtml(th.content)}</span>
                    <span class="dash-thought-date">${escapeHtml(formatDisplayDate((th.captured_at || '').slice(0, 10)))}</span>
               </button>`
            : `<div class="dash-empty">Thoughts you capture will resurface here.</div>`;

        const overdueCount = Number(data.overdue_count || 0);
        setOverdueBadge(overdueCount);
        const overdueBody = `<div class="small">${overdueCount} task${overdueCount === 1 ? '' : 's'} from earlier days or months ${overdueCount === 1 ? 'is' : 'are'} still open. Finish, move or let go of ${overdueCount === 1 ? 'it' : 'them'}.</div>`;
        const inboxCount = Number(data.inbox_count || 0);
        setInboxBadge(inboxCount);
        const inboxBody = inboxCount
            ? `<div class="small">${inboxCount} thought${inboxCount === 1 ? '' : 's'} waiting to be filed.</div>`
            : '';

        const otd = data.on_this_day || [];
        const otdBody = otd.map(day => `
            <div class="otd-year">${day.years_ago} year${day.years_ago === 1 ? '' : 's'} ago · ${escapeHtml(formatDisplayDate(day.date))}</div>
            <ul class="dash-list">
                ${day.entries.map(e => `<li><span class="bujo-sym">${e.entry_type === 'event' ? '○' : '–'}</span><span class="flex-grow-1">${escapeHtml(e.title)}</span></li>`).join('')}
                ${day.tasks.map(t => `<li><span class="bujo-sym">×</span><span class="flex-grow-1">${escapeHtml(t.title)}</span></li>`).join('')}
                ${day.thoughts.map(t => `<li><span class="bujo-sym">💡</span><span class="flex-grow-1">${escapeHtml(t.title || t.content)}</span></li>`).join('')}
            </ul>`).join('');

        container.innerHTML = `
            <div class="dash">
                <div class="dash-hero">
                    <div class="dash-eyebrow">${escapeHtml(formatDisplayDate(today))}</div>
                    <h2 class="dash-greeting">${getGreeting()}${name}</h2>
                    <div class="dash-summary">${escapeHtml(summaryBits.join(' · '))}</div>
                </div>

                ${reviewBannerHtml(data.reviews)}

                <div class="dash-grid">
                    <div class="dash-main">
                        <section class="dash-card dash-today">
                            <header class="dash-card-head">
                                <span class="dash-card-title">Today</span>
                                <button type="button" class="dash-link" data-go="daily">Full page <i class="bi bi-arrow-right-short"></i></button>
                            </header>
                            <div id="dashMood" class="mb-2"></div>
                            <form id="dashQuickTask" class="dash-quick">
                                <span class="bujo-sym">•</span>
                                <input type="text" id="dashQuickTaskInput" placeholder="Add a task for today…" maxlength="500" autocomplete="off" aria-label="Add a task for today">
                                <button type="submit" class="dash-quick-btn" aria-label="Add task"><i class="bi bi-plus-lg"></i></button>
                            </form>
                            <div id="dashTasksList" class="dash-tasks"></div>

                            ${habits.length ? `
                                <div class="dash-subhead mt-3">Habits</div>
                                <div class="habit-list" id="dashHabitChips"></div>` : ''}
                        </section>
                    </div>

                    <div class="dash-side">
                        ${section('month', `${formatMonthTitle(data.month)}`, monthBody, { link: 'monthly', linkLabel: 'Open', collapsed: collapsed.has('month') })}
                        ${section('events', 'Coming up', eventsBody, { link: 'future', linkLabel: 'Future log', collapsed: collapsed.has('events') })}
                        ${section('goals', 'Goals', goalsBody, { link: 'goals', linkLabel: 'All goals', collapsed: collapsed.has('goals') })}
                        ${overdueCount ? section('overdue', 'Still open from before', overdueBody, { link: 'open', linkLabel: 'Review', collapsed: false, count: overdueCount }) : ''}
                        ${inboxCount ? section('inbox', 'Inbox', inboxBody, { link: 'inbox', linkLabel: 'File them', collapsed: false, count: inboxCount }) : ''}
                        ${section('thought', 'A thought to remember', thoughtBody, { link: 'thoughts', linkLabel: 'All thoughts', collapsed: collapsed.has('thought') })}
                        ${otd.length ? section('otd', 'On this day', otdBody, { collapsed: collapsed.has('otd') }) : ''}
                    </div>
                </div>
            </div>
        `;

        mountMood(document.getElementById('dashMood'), today, data.mood, { compact: true });

        container.querySelectorAll('[data-review]').forEach(btn => btn.addEventListener('click', async () => {
            const [kind, key] = btn.dataset.review.split('|');
            if (btn.dataset.act === 'skip') {
                try {
                    await apiRequest('review.php', { method: 'POST', body: { action: 'finish', kind, key, status: 'skipped' } });
                    btn.closest('.review-banner').remove();
                } catch (err) { showToast(err.message, true); }
            } else {
                appState.review = { kind, key };
                navigate('review');
            }
        }));

        // Today's tasks
        const tasksEl = document.getElementById('dashTasksList');
        if (tasks.length === 0) {
            tasksEl.innerHTML = `<div class="dash-empty">A clear day. Add a task above, or enjoy it.</div>`;
        } else {
            tasks.forEach(t => tasksEl.appendChild(renderTaskRow(t, { onRefresh: refresh })));
        }

        // Inline add
        document.getElementById('dashQuickTask').addEventListener('submit', async (e) => {
            e.preventDefault();
            const input = document.getElementById('dashQuickTaskInput');
            const title = input.value.trim();
            if (!title) return;
            input.disabled = true;
            try {
                await apiRequest('tasks.php', {
                    method: 'POST',
                    body: { action: 'create', title, priority: 'medium', origin_type: 'daily', origin_date: today, origin_month: today.slice(0, 7) },
                });
                refresh();
            } catch (err) {
                showToast(err.message, true);
                input.disabled = false;
            }
        });

        // Habit chips (optimistic)
        const chipsEl = document.getElementById('dashHabitChips');
        if (chipsEl) {
            habits.forEach(h => chipsEl.appendChild(buildHabitChip(h, today, refresh)));
        }

        const thEl = document.getElementById('dashThought');
        if (thEl && th) {
            thEl.addEventListener('click', () => {
                const { modal, body } = openAppModal(th.title || 'A thought to remember');
                body.innerHTML = `
                    <div class="thought-full">${escapeHtml(th.content)}</div>
                    ${(th.tags || []).length ? `<div class="mt-2">${th.tags.map(g => `<span class="tag-pill me-1">#${escapeHtml(g)}</span>`).join('')}</div>` : ''}
                    <div class="small text-muted-journal mt-3">${escapeHtml(formatDisplayDate((th.captured_at || '').slice(0, 10)))}</div>
                    <button type="button" class="btn btn-sm btn-ghost-journal mt-3" id="thoughtOpenAll">Open all thoughts</button>`;
                body.querySelector('#thoughtOpenAll').addEventListener('click', () => { modal.hide(); navigate('thoughts'); });
                modal.show();
            });
        }

        // Navigation + collapsing
        container.querySelectorAll('[data-go]').forEach(btn => {
            btn.addEventListener('click', () => {
                const target = btn.dataset.go;
                if (target === 'daily') appState.currentDate = today;
                if (target === 'monthly') appState.currentMonth = data.month;
                navigate(target);
            });
        });
        container.querySelectorAll('[data-toggle]').forEach(btn => {
            btn.addEventListener('click', () => {
                const card = btn.closest('.dash-card');
                const isCollapsed = card.classList.toggle('is-collapsed');
                btn.setAttribute('aria-expanded', String(!isCollapsed));
                const set = loadCollapsed();
                if (isCollapsed) set.add(btn.dataset.toggle); else set.delete(btn.dataset.toggle);
                saveCollapsed(set);
            });
        });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}

function buildHabitChip(h, today, refresh) {
    const wrap = document.createElement('div');
    wrap.className = 'habit-row';
    wrap.style.setProperty('--hc', habitColor(h));
    const log = h.logs ? h.logs[today] : null;
    const isReduce = h.habit_type === 'reduce';
    const done = !!log && (log.status === 'completed' || log.status === 'partial');
    const relapsed = !!log && log.status === 'relapse';

    wrap.innerHTML = `
        <button type="button" class="habit-chip ${done ? 'is-done' : ''} ${relapsed ? 'is-relapse' : ''}" aria-pressed="${done}">
            ${habitIconHtml(h, 'md')}
            <span class="habit-chip-text">
                <span class="habit-chip-name">${escapeHtml(h.name)}</span>
                ${isReduce ? '<span class="habit-chip-tag">' + (relapsed ? 'Slipped today' : 'Mark a clean day') + '</span>' : ''}
            </span>
            <span class="habit-chip-box"><i class="bi ${relapsed ? 'bi-x-lg' : 'bi-check-lg'}"></i></span>
        </button>
        ${isReduce && !relapsed && !done ? `<button type="button" class="habit-slip" aria-label="Record a slip for ${escapeHtml(h.name)}">Slipped</button>` : ''}
    `;

    const chip = wrap.querySelector('.habit-chip');
    chip.addEventListener('click', async () => {
        if (chip.dataset.busy) return;
        chip.dataset.busy = '1';
        const wasDone = chip.classList.contains('is-done') || chip.classList.contains('is-relapse');
        // Optimistic flip, roll back on error
        chip.classList.toggle('is-done', !wasDone);
        chip.classList.remove('is-relapse');
        chip.querySelector('.habit-chip-box i').className = 'bi bi-check-lg';
        try {
            if (wasDone) {
                await apiRequest('habits.php', { method: 'POST', body: { action: 'clear_log', habit_id: h.id, log_date: today } });
            } else {
                await apiRequest('habits.php', {
                    method: 'POST',
                    body: { action: 'log', habit_id: h.id, log_date: today, status: 'completed', measured_value: h.target_value },
                });
            }
            refresh();
        } catch (err) {
            chip.classList.toggle('is-done', wasDone);
            showToast(err.message, true);
        } finally {
            delete chip.dataset.busy;
        }
    });

    const rel = wrap.querySelector('.habit-slip');
    if (rel) {
        rel.addEventListener('click', async () => {
            try {
                await apiRequest('habits.php', { method: 'POST', body: { action: 'log', habit_id: h.id, log_date: today, status: 'relapse' } });
                showToast('Recorded. One day does not undo your progress.');
                refresh();
            } catch (err) {
                showToast(err.message, true);
            }
        });
    }
    return wrap;
}
