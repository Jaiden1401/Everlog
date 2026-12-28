import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { bindRowMenu, menuButtonHtml, softDelete } from '../components/actions.js';
import { openQuickAdd } from '../components/quickAdd.js';
import { formatShortDate, escapeHtml, loadingHtml, emptyHtml, showToast, startLoading } from '../utils.js';

let activeGoalTab = 'annual';
let goalMonth = null;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shiftMonth(key, delta) {
    const [y, m] = key.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(key) {
    const [y, m] = key.split('-').map(Number);
    return `${MONTH_SHORT[m - 1]} ${y}`;
}

function monthsTagsHtml(months) {
    return (months || []).map(m => `<span class="tag-pill">${escapeHtml(monthLabel(m))}</span>`).join(' ');
}

/** Compact bar chart of how a linked habit went each month. */
export function trendHtml(trend) {
    if (!trend || trend.length === 0) return '';
    return `<div class="trend-bars" role="img" aria-label="Monthly progress">${trend.map(t => `
        <div class="trend-col" title="${escapeHtml(monthLabel(t.month))}: ${t.pct}% (${t.done} of ${t.eligible})">
            <div class="trend-bar"><div class="trend-fill" style="height:${Math.max(2, t.pct)}%"></div></div>
            <div class="trend-label">${escapeHtml(MONTH_SHORT[Number(t.month.slice(5, 7)) - 1])}</div>
        </div>`).join('')}</div>`;
}

/** One goal card (shared by the Goals page and the Open page). */
export function goalCard(g, reload, completedMode = false) {
        const card = document.createElement('div');
        card.className = 'journal-card';
        card.style.cursor = 'pointer';
        card.innerHTML = `
            <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                <div class="min-w-0">
                    <div class="fw-semibold">${escapeHtml(g.title)}</div>
                    ${g.description ? `<div class="small text-muted-journal">${escapeHtml(g.description)}</div>` : ''}
                </div>
                <div class="d-flex align-items-center gap-1 flex-shrink-0">
                    <span class="tag-pill text-capitalize">${escapeHtml(g.status.replace('_', ' '))}</span>
                    ${menuButtonHtml('Goal actions')}
                </div>
            </div>
            ${(g.habit_progress || (g.months && g.months.length)) ? `<div class="d-flex flex-wrap gap-1 mb-2">
                ${g.habit_progress ? `<span class="tag-pill"><i class="bi bi-arrow-repeat me-1"></i>${escapeHtml(g.habit_progress.habit.name)}</span>` : ''}
                ${monthsTagsHtml(g.months)}
            </div>` : ''}
            <div class="d-flex justify-content-between small text-muted-journal mb-1">
                <span>${completedMode
                    ? `Completed ${escapeHtml((g.completed_at || '').slice(0, 10))} · ${g.goal_type === 'long_term' ? 'Long-term' : (g.goal_type === 'annual' ? 'Annual ' + (g.target_year || '') : 'Monthly ' + (g.target_month || ''))}`
                    : (g.target_month || g.target_year || g.target_timeframe || 'Ongoing')}${g.habit_progress ? ` · ${g.habit_progress.upcoming ? 'starts ' + escapeHtml(formatShortDate(g.habit_progress.from)) : `${g.habit_progress.done} of ${g.habit_progress.eligible} ${g.habit_progress.unit}`}` : ''}</span>
                <span>${g.progress_pct}%</span>
            </div>
            <div class="progress-journal"><div class="progress-journal-bar" style="width:${g.progress_pct}%"></div></div>
        `;
        card.addEventListener('click', () => openGoalDetailModal(g.id, reload));
        bindRowMenu(card.querySelector('.row-menu-btn'), () => [
            { label: 'Open & update progress', icon: 'bi-graph-up', onClick: () => openGoalDetailModal(g.id, reload) },
            { label: 'Edit details', icon: 'bi-pencil', onClick: () => openGoalDetailModal(g.id, reload, true) },
            { label: 'Delete', icon: 'bi-trash3', danger: true, onClick: () => softDelete('goal', g.id, g.title, reload) },
        ]);
    return card;
}

export async function renderGoalsView(container) {
    const year = appState.currentYear || new Date().getFullYear();
    startLoading(container, 'Loading goals...');

    try {
        const res = await apiRequest('goals.php');
        const goals = res.goals || [];
        const reload = () => renderGoalsView(container);

        if (!goalMonth) goalMonth = appState.currentMonth || new Date().toISOString().slice(0, 7);
        const completedGoals = goals.filter(g => g.status === 'completed')
            .sort((a, b) => String(b.completed_at || '').localeCompare(String(a.completed_at || '')) || b.id - a.id);
        const filtered = activeGoalTab === 'completed' ? completedGoals : goals.filter(g => {
            if (activeGoalTab === 'long_term') return g.goal_type === 'long_term';
            if (activeGoalTab === 'annual') return g.goal_type === 'annual' && Number(g.target_year) === year;
            return g.target_month === goalMonth || (g.months || []).includes(goalMonth);
        });

        container.innerHTML = `
            <div class="page-head">
                <div class="min-w-0">
                    <h2 class="page-title">Goals</h2>
                    <div class="page-sub">Long-term, yearly and monthly, with progress you can see</div>
                </div>
                <div class="head-actions">
                    <button type="button" class="btn btn-sm btn-accent btn-add" id="newGoalBtn"><i class="bi bi-plus-lg"></i><span>Goal</span></button>
                </div>
            </div>

            <div class="tabs-row">
                <div class="quick-type-pills" role="tablist">
                    <button type="button" class="quick-type-pill ${activeGoalTab === 'long_term' ? 'active' : ''}" data-gtab="long_term">Long-term</button>
                    <button type="button" class="quick-type-pill ${activeGoalTab === 'annual' ? 'active' : ''}" data-gtab="annual">Annual</button>
                    <button type="button" class="quick-type-pill ${activeGoalTab === 'monthly' ? 'active' : ''}" data-gtab="monthly">Monthly</button>
                    <button type="button" class="quick-type-pill ${activeGoalTab === 'completed' ? 'active' : ''}" data-gtab="completed"><i class="bi bi-check2-circle me-1"></i>Completed${completedGoals.length ? ` · ${completedGoals.length}` : ''}</button>
                </div>
                ${activeGoalTab === 'annual' ? `
                    <div class="date-nav date-nav-compact">
                        <button type="button" class="date-nav-btn" id="goalPrevYear" aria-label="Previous year"><i class="bi bi-chevron-left"></i></button>
                        <span class="date-nav-label is-static">${year}</span>
                        <button type="button" class="date-nav-btn" id="goalNextYear" aria-label="Next year"><i class="bi bi-chevron-right"></i></button>
                    </div>
                ` : ''}
                ${activeGoalTab === 'monthly' ? `
                    <div class="date-nav date-nav-compact">
                        <button type="button" class="date-nav-btn" id="goalPrevMonth" aria-label="Previous month"><i class="bi bi-chevron-left"></i></button>
                        <span class="date-nav-label is-static">${escapeHtml(monthLabel(goalMonth))}</span>
                        <button type="button" class="date-nav-btn" id="goalNextMonth" aria-label="Next month"><i class="bi bi-chevron-right"></i></button>
                    </div>
                ` : ''}
            </div>

            <div id="goalsList"></div>
        `;

        container.querySelectorAll('[data-gtab]').forEach(btn => {
            btn.addEventListener('click', () => {
                activeGoalTab = btn.dataset.gtab;
                reload();
            });
        });

        const py = document.getElementById('goalPrevYear');
        if (py) py.addEventListener('click', () => { appState.currentYear = year - 1; reload(); });
        const ny = document.getElementById('goalNextYear');
        if (ny) ny.addEventListener('click', () => { appState.currentYear = year + 1; reload(); });

        const pm = document.getElementById('goalPrevMonth');
        if (pm) pm.addEventListener('click', () => { goalMonth = shiftMonth(goalMonth, -1); reload(); });
        const nm = document.getElementById('goalNextMonth');
        if (nm) nm.addEventListener('click', () => { goalMonth = shiftMonth(goalMonth, 1); reload(); });

        document.getElementById('newGoalBtn').addEventListener('click', () => {
            openQuickAdd('goal', {
                goal_type: activeGoalTab === 'completed' ? 'annual' : activeGoalTab,
                month: activeGoalTab === 'monthly' ? goalMonth : null,
            });
        });

        const listEl = document.getElementById('goalsList');
        if (filtered.length === 0) {
            listEl.innerHTML = `<div class="journal-card">${emptyHtml('No goals in this section yet.')}</div>`;
        } else {
            let lastGroup = null;
            filtered.forEach(g => {
                if (activeGoalTab === 'completed') {
                    const grp = (g.completed_at || '').slice(0, 4) || 'Earlier';
                    if (grp !== lastGroup) {
                        lastGroup = grp;
                        const h = document.createElement('div');
                        h.className = 'year-month-head mb-2';
                        h.textContent = grp;
                        listEl.appendChild(h);
                    }
                }
                listEl.appendChild(goalCard(g, reload, activeGoalTab === 'completed'));
            });
        }
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}

const STATUS_META = {
    not_started: { label: 'Not started', icon: 'bi-circle' },
    in_progress: { label: 'In progress', icon: 'bi-play-circle' },
    paused: { label: 'Paused', icon: 'bi-pause-circle' },
    completed: { label: 'Completed', icon: 'bi-check-circle' },
    abandoned: { label: 'Abandoned', icon: 'bi-x-circle' },
};
// Which collapsible sections the person left open, kept while the dialog redraws itself.
const sectionOpen = { milestones: true, history: false };

export async function openGoalDetailModal(goalId, onDone, openEdit = false) {
    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('appModal'));
    document.getElementById('appModalTitle').textContent = 'Goal Progress & History';
    const body = document.getElementById('appModalBody');
    body.innerHTML = loadingHtml('Loading goal...');
    modal.show();

    try {
        const res = await apiRequest('goals.php', { params: { id: goalId } });
        const g = res.goal;

        const msTotal = (g.milestones || []).length;
        const msDone = (g.milestones || []).filter(m => Number(m.is_completed)).length;

        const milestonesHtml = (g.milestones || []).map(m => `
            <div class="d-flex align-items-center gap-2 py-1 small ms-row" data-mid="${m.id}">
                <input type="checkbox" class="form-check-input m-0 ms-toggle" data-mid="${m.id}" ${m.is_completed ? 'checked' : ''}>
                <span class="ms-title flex-grow-1 ${m.is_completed ? 'text-decoration-line-through text-muted-journal' : ''}">${escapeHtml(m.title)}</span>
                <button type="button" class="icon-btn icon-btn-sm ms-edit" title="Rename milestone"><i class="bi bi-pencil"></i></button>
                <button type="button" class="icon-btn icon-btn-sm ms-del" title="Delete milestone"><i class="bi bi-trash3"></i></button>
            </div>
        `).join('');

        const updatesHtml = (g.updates || []).map(u => `
            <div class="py-2 border-bottom-journal small">
                <div class="d-flex justify-content-between text-muted-journal" style="font-size:0.75rem;">
                    <span class="text-capitalize">${escapeHtml(u.update_type.replace('_', ' '))}</span>
                    <span>${escapeHtml((u.created_at || '').slice(0, 10))}</span>
                </div>
                <div>${escapeHtml(u.note || '')}</div>
            </div>
        `).join('');

        body.innerHTML = `
            <h6 class="fw-semibold mb-1">${escapeHtml(g.title)}</h6>
            ${g.description ? `<p class="small text-muted-journal mb-3">${escapeHtml(g.description)}</p>` : ''}


            ${g.habit_progress ? `
                <div class="habit-progress-panel mb-3">
                    <div class="d-flex justify-content-between align-items-baseline">
                        <span class="small fw-semibold"><i class="bi bi-arrow-repeat me-1"></i>${escapeHtml(g.habit_progress.habit.name)}</span>
                        <span class="fw-semibold">${g.habit_progress.pct}%</span>
                    </div>
                    <div class="small text-muted-journal mb-2">${g.habit_progress.upcoming
                        ? `Starts ${escapeHtml(formatShortDate(g.habit_progress.from))}. Nothing to measure yet.`
                        : `${g.habit_progress.done} of ${g.habit_progress.eligible} ${g.habit_progress.unit} so far`} · ${escapeHtml(g.habit_progress.from)} → ${escapeHtml(g.habit_progress.period_to || g.habit_progress.to)}</div>
                    ${trendHtml(g.habit_progress.trend)}
                </div>` : (g.habit_id ? `<div class="small text-muted-journal mb-3">The linked habit is no longer available; progress is frozen at ${g.progress_pct}%.</div>` : '')}

            <section class="goal-update-card mb-3">
                <div class="goal-update-head">
                    <div class="goal-pct" id="ugPctShown">${g.progress_pct}<span>%</span></div>
                    <div class="flex-grow-1 min-w-0">
                        <div class="progress-journal"><div class="progress-journal-bar" id="ugBar" style="width:${g.progress_pct}%"></div></div>
                        <div class="small text-muted-journal mt-1">${
                            g.habit_progress ? 'Worked out from the linked habit'
                            : (msTotal ? `Worked out from your milestones · ${msDone} of ${msTotal} done` : 'Set by you')}</div>
                    </div>
                </div>

                <form id="updateGoalForm">
                    <div class="goal-field-label">Status</div>
                    <div class="status-chips" id="ugStatusChips" role="radiogroup" aria-label="Status">
                        ${Object.entries(STATUS_META).map(([st, m]) => `
                            <button type="button" class="status-chip st-${st} ${g.status === st ? 'active' : ''}" data-status="${st}" role="radio" aria-checked="${g.status === st}">
                                <i class="bi ${m.icon}"></i>${m.label}
                            </button>`).join('')}
                    </div>

                    ${(!g.habit_progress && !msTotal) ? `
                        <div class="goal-field-label">Progress</div>
                        <div class="progress-input">
                            <input type="range" id="ugPct" min="0" max="100" step="5" value="${g.progress_pct}" aria-label="Progress percent">
                            <div class="progress-steps">${[0, 25, 50, 75, 100].map(v => `<button type="button" class="step-chip" data-pct="${v}">${v}%</button>`).join('')}</div>
                        </div>` : ''}

                    ${(msTotal && msDone === msTotal && g.status !== 'completed') ? `
                        <div class="goal-banner"><span><i class="bi bi-stars me-1"></i>Every milestone is done.</span>
                            <button type="button" class="btn btn-sm btn-accent" id="ugCompleteBtn">Mark goal complete</button></div>` : ''}

                    <div class="goal-field-label">Add a note <span class="text-muted-journal">(optional, goes into the history)</span></div>
                    <textarea id="ugNote" class="form-control journal-input mb-3" rows="2" maxlength="2000" placeholder="What changed, or what did you learn?"></textarea>
                    <button type="submit" class="btn btn-accent w-100">Save update</button>
                </form>
            </section>

            <details class="goal-section" data-section="milestones" ${sectionOpen.milestones ? 'open' : ''}>
                <summary><span>Milestones</span><span class="goal-count">${msTotal ? `${msDone}/${msTotal}` : '0'}</span></summary>
                <div class="goal-section-body">
                    <div class="mb-2">${milestonesHtml || '<div class="small text-muted-journal">No milestones yet. Add steps and the progress follows them.</div>'}</div>
                    <form id="addMilestoneForm" class="d-flex gap-2">
                        <input type="text" id="newMilestoneTitle" class="form-control form-control-sm journal-input" placeholder="Add a milestone…" required maxlength="255">
                        <button type="submit" class="btn btn-sm btn-ghost-journal">Add</button>
                    </form>
                </div>
            </details>

            <details class="goal-section" data-section="history" ${sectionOpen.history ? 'open' : ''}>
                <summary><span>History</span><span class="goal-count">${(g.updates || []).length}</span></summary>
                <div class="goal-section-body">${updatesHtml || '<div class="small text-muted-journal">Nothing yet.</div>'}</div>
            </details>

            <details class="goal-section edit-details" ${openEdit ? 'open' : ''}>
                <summary><span><i class="bi bi-pencil me-1"></i>Edit details</span></summary>
                <form id="editGoalForm" class="goal-section-body">
                    <div class="mb-2">
                        <label class="form-label small text-muted-journal">Title</label>
                        <input type="text" id="egTitle" class="form-control journal-input" value="${escapeHtml(g.title)}" required maxlength="255">
                    </div>
                    <div class="mb-2">
                        <label class="form-label small text-muted-journal">Description</label>
                        <textarea id="egDesc" class="form-control journal-input" rows="2">${escapeHtml(g.description || '')}</textarea>
                    </div>
                    <div class="row g-2 mb-3">
                        ${g.goal_type === 'annual' ? `<div class="col-6"><label class="form-label small text-muted-journal">Year</label>
                            <input type="number" id="egYear" class="form-control journal-input" min="1900" max="2200" value="${g.target_year || ''}"></div>` : ''}
                        ${g.goal_type === 'monthly' ? `<div class="col-6"><label class="form-label small text-muted-journal">Month</label>
                            <input type="month" id="egMonth" class="form-control journal-input" value="${g.target_month || ''}"></div>` : ''}
                        <div class="col-6"><label class="form-label small text-muted-journal">Target date</label>
                            <input type="date" id="egDate" class="form-control journal-input" value="${g.target_date || ''}"></div>
                        ${g.goal_type === 'long_term' ? `<div class="col-6"><label class="form-label small text-muted-journal">Timeframe</label>
                            <input type="text" id="egTimeframe" class="form-control journal-input" placeholder="e.g. 3 years" value="${escapeHtml(g.target_timeframe || '')}"></div>` : ''}
                    </div>
                    ${g.goal_type !== 'monthly' ? `<div class="mb-3">
                        <label class="form-label small text-muted-journal">Focus months — also shown on those months' pages</label>
                        <div class="month-chips" id="egMonths">
                            ${MONTH_SHORT.map((n, i) => {
                                const y = g.target_year || new Date().getFullYear();
                                const key = `${y}-${String(i + 1).padStart(2, '0')}`;
                                return `<button type="button" class="month-chip ${(g.months || []).includes(key) ? 'active' : ''}" data-month="${key}">${n}</button>`;
                            }).join('')}
                        </div>
                        ${(g.months || []).filter(m => Number(m.slice(0, 4)) !== Number(g.target_year || new Date().getFullYear())).length
                            ? `<div class="form-text small text-muted-journal">Also set for: ${monthsTagsHtml((g.months || []).filter(m => Number(m.slice(0, 4)) !== Number(g.target_year || new Date().getFullYear())))}</div>` : ''}
                    </div>` : ''}
                    <div class="mb-3">
                        <label class="form-label small text-muted-journal">Track with a habit</label>
                        <select id="egHabit" class="form-select journal-input"><option value="">None — update progress manually</option></select>
                    </div>
                    <div class="d-flex justify-content-between">
                        <button type="submit" class="btn btn-sm btn-accent">Save details</button>
                        <button type="button" class="btn btn-sm btn-ghost-journal text-danger-journal" id="deleteGoalBtn"><i class="bi bi-trash3 me-1"></i>Delete goal</button>
                    </div>
                </form>
            </details>
        `;

        document.getElementById('editGoalForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const payload = {
                action: 'update',
                id: goalId,
                title: document.getElementById('egTitle').value.trim(),
                description: document.getElementById('egDesc').value.trim(),
                target_date: document.getElementById('egDate').value || null,
            };
            const yr = document.getElementById('egYear');
            const mo = document.getElementById('egMonth');
            const tf = document.getElementById('egTimeframe');
            if (yr) payload.target_year = Number(yr.value) || null;
            if (mo) payload.target_month = mo.value || null;
            if (tf) payload.target_timeframe = tf.value.trim();
            payload.habit_id = Number(document.getElementById('egHabit').value) || null;
            const chips = document.querySelectorAll('#egMonths .month-chip');
            if (chips.length) {
                const shown = new Set([...chips].map(c => c.dataset.month));
                const keep = (g.months || []).filter(m => !shown.has(m));   // months outside the shown year stay as they are
                payload.months = [...keep, ...[...chips].filter(c => c.classList.contains('active')).map(c => c.dataset.month)];
            }
            try {
                await apiRequest('goals.php', { method: 'POST', body: payload });
                showToast('Goal updated');
                openGoalDetailModal(goalId, onDone);
                onDone();
            } catch (err) {
                showToast(err.message, true);
            }
        });

        body.querySelectorAll('#egMonths .month-chip').forEach(chip => {
            chip.addEventListener('click', () => chip.classList.toggle('active'));
        });
        apiRequest('habits.php', { params: { action: 'list' } }).then(r => {
            const sel = document.getElementById('egHabit');
            if (!sel) return;
            (r.habits || []).forEach(h => {
                const opt = document.createElement('option');
                opt.value = h.id;
                opt.textContent = h.name + (h.status !== 'active' ? ` (${h.status})` : '');
                if (Number(g.habit_id) === Number(h.id)) opt.selected = true;
                sel.appendChild(opt);
            });
        }).catch(() => {});

        document.getElementById('deleteGoalBtn').addEventListener('click', () => {
            modal.hide();
            softDelete('goal', goalId, g.title, onDone);
        });

        body.querySelectorAll('.ms-row').forEach(rowEl => {
            const mid = Number(rowEl.dataset.mid);
            const titleEl = rowEl.querySelector('.ms-title');
            rowEl.querySelector('.ms-del').addEventListener('click', () => {
                softDelete('milestone', mid, titleEl.textContent, () => openGoalDetailModal(goalId, onDone));
            });
            rowEl.querySelector('.ms-edit').addEventListener('click', () => {
                const input = document.createElement('input');
                input.type = 'text';
                input.className = 'form-control form-control-sm journal-input flex-grow-1';
                input.value = titleEl.textContent;
                input.maxLength = 255;
                titleEl.replaceWith(input);
                input.focus();
                input.select();
                let finished = false;
                const save = async () => {
                    if (finished) return;
                    finished = true;
                    const val = input.value.trim();
                    if (!val || val === titleEl.textContent) { openGoalDetailModal(goalId, onDone); return; }
                    try {
                        await apiRequest('goals.php', { method: 'POST', body: { action: 'update_milestone', milestone_id: mid, title: val } });
                    } catch (err) {
                        showToast(err.message, true);
                    }
                    openGoalDetailModal(goalId, onDone);
                };
                input.addEventListener('keydown', (ev) => {
                    if (ev.key === 'Enter') { ev.preventDefault(); save(); }
                    if (ev.key === 'Escape') { finished = true; openGoalDetailModal(goalId, onDone); }
                });
                input.addEventListener('blur', save);
            });
        });

        // Status chips, progress slider, quick steps
        const chipsEl = document.getElementById('ugStatusChips');
        const pickStatus = (st) => chipsEl.querySelectorAll('.status-chip').forEach(c => {
            const on = c.dataset.status === st;
            c.classList.toggle('active', on);
            c.setAttribute('aria-checked', on);
        });
        chipsEl.querySelectorAll('.status-chip').forEach(c => c.addEventListener('click', () => pickStatus(c.dataset.status)));
        const range = document.getElementById('ugPct');
        const showPct = (v) => {
            document.getElementById('ugPctShown').innerHTML = `${v}<span>%</span>`;
            document.getElementById('ugBar').style.width = v + '%';
        };
        if (range) {
            range.addEventListener('input', () => showPct(range.value));
            body.querySelectorAll('.step-chip').forEach(b => b.addEventListener('click', () => {
                range.value = b.dataset.pct;
                showPct(b.dataset.pct);
                if (Number(b.dataset.pct) === 100) pickStatus('completed');
                else if (Number(b.dataset.pct) > 0 && chipsEl.querySelector('.active')?.dataset.status === 'not_started') pickStatus('in_progress');
            }));
        }
        document.getElementById('ugCompleteBtn')?.addEventListener('click', () => {
            pickStatus('completed');
            document.getElementById('updateGoalForm').requestSubmit();
        });
        body.querySelectorAll('details[data-section]').forEach(d => d.addEventListener('toggle', () => { sectionOpen[d.dataset.section] = d.open; }));
        if (openEdit) body.querySelector('.edit-details')?.scrollIntoView({ block: 'nearest' });

        document.getElementById('updateGoalForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                await apiRequest('goals.php', {
                    method: 'POST',
                    body: {
                        action: 'update',
                        id: goalId,
                        status: document.querySelector('#ugStatusChips .status-chip.active')?.dataset.status || g.status,
                        ...(document.getElementById('ugPct') ? { progress_pct: Number(document.getElementById('ugPct').value) } : {}),
                        update_note: document.getElementById('ugNote').value.trim(),
                    },
                });
                showToast('Goal updated');
                openGoalDetailModal(goalId, onDone);
                onDone();
            } catch (err) {
                showToast(err.message, true);
            }
        });

        document.getElementById('addMilestoneForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                await apiRequest('goals.php', {
                    method: 'POST',
                    body: { action: 'add_milestone', goal_id: goalId, title: document.getElementById('newMilestoneTitle').value.trim() },
                });
                openGoalDetailModal(goalId, onDone);
                onDone && onDone();
            } catch (err) {
                showToast(err.message, true);
            }
        });

        body.querySelectorAll('.ms-toggle').forEach(cb => {
            cb.addEventListener('change', async () => {
                try {
                    await apiRequest('goals.php', {
                        method: 'POST',
                        body: { action: 'toggle_milestone', milestone_id: Number(cb.dataset.mid) },
                    });
                    openGoalDetailModal(goalId, onDone);
                    onDone && onDone();
                } catch (err) {
                    showToast(err.message, true);
                }
            });
        });
    } catch (err) {
        body.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
