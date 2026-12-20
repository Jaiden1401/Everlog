import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { renderTaskRow } from '../components/taskItem.js';
import { escapeHtml, formatDisplayDate, formatMonthTitle, formatShortDate, getGreeting, loadingHtml, emptyHtml, showToast, todayStr } from '../utils.js';

export async function renderDashboardView(container, navigate) {
    const today = todayStr();
    container.innerHTML = loadingHtml('Loading your journal...');

    try {
        const data = await apiRequest('dashboard.php', { params: { date: today } });
        const name = appState.settings.display_name ? `, ${escapeHtml(appState.settings.display_name)}` : '';

        const totalMonthly = data.monthly.all_tasks_count || 0;
        const doneMonthly = data.monthly.done_tasks_count || 0;
        const monthPct = totalMonthly > 0 ? Math.round((doneMonthly / totalMonthly) * 100) : 0;

        container.innerHTML = `
            <!-- A. Current Date & Greeting -->
            <div class="mb-4">
                <div class="small text-muted-journal text-uppercase" style="letter-spacing: 0.06em;">${escapeHtml(formatMonthTitle(data.month))}</div>
                <h2 class="h4 fw-semibold mb-1">${getGreeting()}${name}</h2>
                <div class="text-muted-journal small">${escapeHtml(formatDisplayDate(today))}</div>
            </div>

            <div class="row g-3">
                <!-- B. Today's Tasks -->
                <div class="col-12 col-lg-7">
                    <div class="journal-card">
                        <div class="journal-card-header">
                            <h3 class="journal-card-title">Today's Tasks</h3>
                            <button type="button" class="btn btn-sm btn-ghost-journal" id="dashGoDaily">Open Daily Page</button>
                        </div>
                        <div id="dashTasksList"></div>
                    </div>

                    <!-- D. Habits -->
                    <div class="journal-card">
                        <div class="journal-card-header">
                            <h3 class="journal-card-title">Today's Habits</h3>
                            <button type="button" class="btn btn-sm btn-ghost-journal" id="dashGoHabits">All Habits</button>
                        </div>
                        <div id="dashHabitsList"></div>
                    </div>
                </div>

                <!-- Right Column: Monthly Overview, Goals, Upcoming, Thought -->
                <div class="col-12 col-lg-5">
                    <!-- C. Monthly Overview -->
                    <div class="journal-card">
                        <div class="journal-card-header">
                            <h3 class="journal-card-title">${escapeHtml(formatMonthTitle(data.month))} Overview</h3>
                            <button type="button" class="btn btn-sm btn-ghost-journal" id="dashGoMonthly">Monthly</button>
                        </div>
                        <div class="mb-3">
                            <div class="d-flex justify-content-between small text-muted-journal mb-1">
                                <span>Monthly Tasks Progress</span>
                                <span>${doneMonthly} / ${totalMonthly}</span>
                            </div>
                            <div class="progress-journal">
                                <div class="progress-journal-bar" style="width: ${monthPct}%"></div>
                            </div>
                        </div>
                        ${data.monthly.goals.length > 0 ? `
                            <div class="small fw-semibold text-muted-journal mb-1">Monthly Goals</div>
                            <ul class="list-unstyled small mb-3">
                                ${data.monthly.goals.map(g => `<li class="py-1">• ${escapeHtml(g.title)} <span class="text-muted-journal">(${g.progress_pct}%)</span></li>`).join('')}
                            </ul>
                        ` : ''}
                        ${data.monthly.open_tasks.length > 0 ? `
                            <div class="small fw-semibold text-muted-journal mb-1">Outstanding Monthly Tasks</div>
                            <ul class="list-unstyled small mb-0">
                                ${data.monthly.open_tasks.slice(0, 4).map(t => `<li class="py-1">• ${escapeHtml(t.title)}</li>`).join('')}
                            </ul>
                        ` : '<div class="small text-muted-journal">No open monthly tasks.</div>'}
                    </div>

                    <!-- E. Active Goals -->
                    <div class="journal-card">
                        <div class="journal-card-header">
                            <h3 class="journal-card-title">Active Goals</h3>
                            <button type="button" class="btn btn-sm btn-ghost-journal" id="dashGoGoals">Goals</button>
                        </div>
                        ${data.goals.length > 0 ? data.goals.map(g => `
                            <div class="mb-2">
                                <div class="d-flex justify-content-between small mb-1">
                                    <span>${escapeHtml(g.title)}</span>
                                    <span class="text-muted-journal">${g.progress_pct}%</span>
                                </div>
                                <div class="progress-journal"><div class="progress-journal-bar" style="width:${g.progress_pct}%"></div></div>
                            </div>
                        `).join('') : emptyHtml('No active goals yet.')}
                    </div>

                    <!-- F. Upcoming Events -->
                    <div class="journal-card">
                        <div class="journal-card-header">
                            <h3 class="journal-card-title">Upcoming Events</h3>
                            <button type="button" class="btn btn-sm btn-ghost-journal" id="dashGoFuture">Future Log</button>
                        </div>
                        ${data.upcoming_events.length > 0 ? data.upcoming_events.map(ev => `
                            <div class="d-flex gap-2 py-1 small">
                                <span class="bujo-sym">○</span>
                                <div>
                                    <div>${escapeHtml(ev.title)}</div>
                                    <div class="text-muted-journal" style="font-size:0.75rem;">${escapeHtml(ev.entry_date ? formatShortDate(ev.entry_date) : formatMonthTitle(ev.entry_month))}</div>
                                </div>
                            </div>
                        `).join('') : emptyHtml('No upcoming events.')}
                    </div>

                    <!-- G. Quick Thought -->
                    <div class="journal-card">
                        <div class="journal-card-header">
                            <h3 class="journal-card-title">Quick Thought</h3>
                            <button type="button" class="btn btn-sm btn-ghost-journal" id="dashGoThoughts">Thoughts</button>
                        </div>
                        ${data.featured_thought ? `
                            <div class="small">
                                ${data.featured_thought.title ? `<div class="fw-semibold mb-1">${escapeHtml(data.featured_thought.title)}</div>` : ''}
                                <div class="text-muted-journal">${escapeHtml(data.featured_thought.content)}</div>
                            </div>
                        ` : emptyHtml('Capture a thought anytime with +.')}
                    </div>
                </div>
            </div>
        `;

        // Render Today's Tasks
        const tasksContainer = document.getElementById('dashTasksList');
        if (data.today_tasks.length === 0) {
            tasksContainer.innerHTML = emptyHtml('No tasks assigned for today.');
        } else {
            data.today_tasks.forEach(t => {
                tasksContainer.appendChild(renderTaskRow(t, { onRefresh: () => renderDashboardView(container, navigate) }));
            });
        }

        // Render Today's Habits
        const habitsContainer = document.getElementById('dashHabitsList');
        if (data.habits.length === 0) {
            habitsContainer.innerHTML = emptyHtml('No active habits.');
        } else {
            habitsContainer.innerHTML = '';
            data.habits.forEach(h => {
                const todayLog = h.logs ? h.logs[today] : null;
                const isDone = todayLog && todayLog.status === 'completed';
                const isRelapse = todayLog && todayLog.status === 'relapse';

                const row = document.createElement('div');
                row.className = 'd-flex align-items-center justify-content-between py-2 border-bottom-journal';
                row.innerHTML = `
                    <div>
                        <div class="small fw-medium">${escapeHtml(h.name)}</div>
                        <div class="text-muted-journal" style="font-size:0.75rem;">
                            ${h.habit_type === 'reduce' ? 'Reduce / Avoid' : `${h.target_value} ${escapeHtml(h.target_unit || '')}`}
                            ${todayLog ? ` · <span class="text-capitalize">${escapeHtml(todayLog.status)}</span>` : ''}
                        </div>
                    </div>
                    <div class="d-flex gap-1">
                        <button type="button" class="btn btn-sm ${isDone ? 'btn-accent' : 'btn-ghost-journal'} btn-habit-done">
                            ${isDone ? 'Done' : (h.habit_type === 'reduce' ? 'Clean Day' : 'Mark Done')}
                        </button>
                        ${h.habit_type === 'reduce' ? `
                            <button type="button" class="btn btn-sm ${isRelapse ? 'btn-danger' : 'btn-ghost-journal'} btn-habit-relapse">Relapse</button>
                        ` : ''}
                    </div>
                `;

                row.querySelector('.btn-habit-done').addEventListener('click', async () => {
                    try {
                        await apiRequest('habits.php', {
                            method: 'POST',
                            body: { action: 'log', habit_id: h.id, log_date: today, status: isDone ? 'missed' : 'completed', measured_value: h.target_value },
                        });
                        renderDashboardView(container, navigate);
                    } catch (err) {
                        showToast(err.message, true);
                    }
                });

                const relBtn = row.querySelector('.btn-habit-relapse');
                if (relBtn) {
                    relBtn.addEventListener('click', async () => {
                        try {
                            await apiRequest('habits.php', {
                                method: 'POST',
                                body: { action: 'log', habit_id: h.id, log_date: today, status: 'relapse' },
                            });
                            renderDashboardView(container, navigate);
                        } catch (err) {
                            showToast(err.message, true);
                        }
                    });
                }

                habitsContainer.appendChild(row);
            });
        }

        document.getElementById('dashGoDaily').addEventListener('click', () => {
            appState.currentDate = today;
            navigate('daily');
        });
        document.getElementById('dashGoHabits').addEventListener('click', () => navigate('habits'));
        document.getElementById('dashGoMonthly').addEventListener('click', () => {
            appState.currentMonth = data.month;
            navigate('monthly');
        });
        document.getElementById('dashGoGoals').addEventListener('click', () => navigate('goals'));
        document.getElementById('dashGoFuture').addEventListener('click', () => navigate('future'));
        document.getElementById('dashGoThoughts').addEventListener('click', () => navigate('thoughts'));
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
