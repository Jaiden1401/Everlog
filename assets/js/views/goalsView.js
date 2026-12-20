import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { escapeHtml, loadingHtml, emptyHtml, showToast } from '../utils.js';

let activeGoalTab = 'annual';

export async function renderGoalsView(container) {
    const year = appState.currentYear || new Date().getFullYear();
    container.innerHTML = loadingHtml('Loading goals...');

    try {
        const res = await apiRequest('goals.php');
        const goals = res.goals || [];
        const reload = () => renderGoalsView(container);

        const filtered = goals.filter(g => {
            if (activeGoalTab === 'long_term') return g.goal_type === 'long_term';
            if (activeGoalTab === 'annual') return g.goal_type === 'annual' && Number(g.target_year) === year;
            return g.goal_type === 'monthly';
        });

        container.innerHTML = `
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <h2 class="h5 fw-semibold mb-0">Goals</h2>
                <button type="button" class="btn btn-sm btn-accent" id="newGoalBtn">+ New Goal</button>
            </div>

            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <div class="quick-type-pills">
                    <button type="button" class="quick-type-pill ${activeGoalTab === 'long_term' ? 'active' : ''}" data-gtab="long_term">Long-Term</button>
                    <button type="button" class="quick-type-pill ${activeGoalTab === 'annual' ? 'active' : ''}" data-gtab="annual">Annual (${year})</button>
                    <button type="button" class="quick-type-pill ${activeGoalTab === 'monthly' ? 'active' : ''}" data-gtab="monthly">Monthly</button>
                </div>
                ${activeGoalTab === 'annual' ? `
                    <div class="d-flex gap-1">
                        <button type="button" class="btn btn-sm btn-ghost-journal" id="goalPrevYear"><i class="bi bi-chevron-left"></i></button>
                        <button type="button" class="btn btn-sm btn-ghost-journal" id="goalNextYear"><i class="bi bi-chevron-right"></i></button>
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

        document.getElementById('newGoalBtn').addEventListener('click', () => openCreateGoalModal(year, reload));

        const listEl = document.getElementById('goalsList');
        if (filtered.length === 0) {
            listEl.innerHTML = `<div class="journal-card">${emptyHtml('No goals in this section yet.')}</div>`;
        } else {
            filtered.forEach(g => {
                const card = document.createElement('div');
                card.className = 'journal-card';
                card.style.cursor = 'pointer';
                card.innerHTML = `
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <div>
                            <div class="fw-semibold">${escapeHtml(g.title)}</div>
                            ${g.description ? `<div class="small text-muted-journal">${escapeHtml(g.description)}</div>` : ''}
                        </div>
                        <span class="tag-pill text-capitalize">${escapeHtml(g.status.replace('_', ' '))}</span>
                    </div>
                    <div class="d-flex justify-content-between small text-muted-journal mb-1">
                        <span>${g.target_month || g.target_year || g.target_timeframe || 'Ongoing'}</span>
                        <span>${g.progress_pct}%</span>
                    </div>
                    <div class="progress-journal"><div class="progress-journal-bar" style="width:${g.progress_pct}%"></div></div>
                `;
                card.addEventListener('click', () => openGoalDetailModal(g.id, reload));
                listEl.appendChild(card);
            });
        }
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}

function openCreateGoalModal(year, onDone) {
    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('appModal'));
    document.getElementById('appModalTitle').textContent = 'New Goal';
    document.getElementById('appModalBody').innerHTML = `
        <form id="createGoalForm">
            <div class="mb-2">
                <label class="form-label small text-muted-journal">Title</label>
                <input type="text" id="cgTitle" class="form-control journal-input" required>
            </div>
            <div class="row g-2 mb-2">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Category</label>
                    <select id="cgType" class="form-select journal-input">
                        <option value="annual" ${activeGoalTab === 'annual' ? 'selected' : ''}>Annual (${year})</option>
                        <option value="long_term" ${activeGoalTab === 'long_term' ? 'selected' : ''}>Long-Term</option>
                        <option value="monthly" ${activeGoalTab === 'monthly' ? 'selected' : ''}>Monthly</option>
                    </select>
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Timeframe / Year</label>
                    <input type="text" id="cgTimeframe" class="form-control journal-input" placeholder="e.g. 2-3 years" value="${activeGoalTab === 'annual' ? year : ''}">
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Description</label>
                <textarea id="cgDesc" class="form-control journal-input" rows="2"></textarea>
            </div>
            <button type="submit" class="btn btn-accent w-100">Create Goal</button>
        </form>
    `;

    document.getElementById('createGoalForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const gType = document.getElementById('cgType').value;
        try {
            await apiRequest('goals.php', {
                method: 'POST',
                body: {
                    action: 'create',
                    goal_type: gType,
                    target_year: gType === 'annual' ? year : null,
                    target_month: gType === 'monthly' ? appState.currentMonth : null,
                    target_timeframe: document.getElementById('cgTimeframe').value.trim(),
                    title: document.getElementById('cgTitle').value.trim(),
                    description: document.getElementById('cgDesc').value.trim(),
                },
            });
            modal.hide();
            showToast('Goal created');
            onDone();
        } catch (err) {
            showToast(err.message, true);
        }
    });
    modal.show();
}

async function openGoalDetailModal(goalId, onDone) {
    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('appModal'));
    document.getElementById('appModalTitle').textContent = 'Goal Progress & History';
    const body = document.getElementById('appModalBody');
    body.innerHTML = loadingHtml('Loading goal...');
    modal.show();

    try {
        const res = await apiRequest('goals.php', { params: { id: goalId } });
        const g = res.goal;

        const milestonesHtml = (g.milestones || []).map(m => `
            <div class="d-flex align-items-center gap-2 py-1 small">
                <input type="checkbox" class="form-check-input m-0 ms-toggle" data-mid="${m.id}" ${m.is_completed ? 'checked' : ''}>
                <span class="${m.is_completed ? 'text-decoration-line-through text-muted-journal' : ''}">${escapeHtml(m.title)}</span>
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

            <form id="updateGoalForm" class="mb-4 p-3 rounded" style="background:var(--bg-base);border:1px solid var(--border-subtle);">
                <div class="row g-2 mb-2">
                    <div class="col-6">
                        <label class="form-label small text-muted-journal">Status</label>
                        <select id="ugStatus" class="form-select form-select-sm journal-input">
                            ${['not_started', 'in_progress', 'paused', 'completed', 'abandoned'].map(st =>
                                `<option value="${st}" ${g.status === st ? 'selected' : ''}>${st.replace('_', ' ')}</option>`
                            ).join('')}
                        </select>
                    </div>
                    <div class="col-6">
                        <label class="form-label small text-muted-journal">Progress (%)</label>
                        <input type="number" id="ugPct" class="form-control form-control-sm journal-input" min="0" max="100" value="${g.progress_pct}">
                    </div>
                </div>
                <div class="mb-2">
                    <label class="form-label small text-muted-journal">Progress Note (appended to history)</label>
                    <input type="text" id="ugNote" class="form-control form-control-sm journal-input" placeholder="What changed or what did you learn?">
                </div>
                <button type="submit" class="btn btn-sm btn-accent">Save Progress Update</button>
            </form>

            <h6 class="small fw-semibold text-muted-journal text-uppercase mb-2">Milestones</h6>
            <div class="mb-2">${milestonesHtml || '<div class="small text-muted-journal">No milestones yet.</div>'}</div>
            <form id="addMilestoneForm" class="d-flex gap-2 mb-4">
                <input type="text" id="newMilestoneTitle" class="form-control form-control-sm journal-input" placeholder="Add milestone..." required>
                <button type="submit" class="btn btn-sm btn-ghost-journal">Add</button>
            </form>

            <h6 class="small fw-semibold text-muted-journal text-uppercase mb-2">History</h6>
            <div>${updatesHtml}</div>
        `;

        document.getElementById('updateGoalForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                await apiRequest('goals.php', {
                    method: 'POST',
                    body: {
                        action: 'update',
                        id: goalId,
                        status: document.getElementById('ugStatus').value,
                        progress_pct: Number(document.getElementById('ugPct').value),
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
                } catch (err) {
                    showToast(err.message, true);
                }
            });
        });
    } catch (err) {
        body.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
