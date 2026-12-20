import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { showToast, todayStr, currentMonthStr } from '../utils.js';

let qaModal = null;
let currentQaType = 'task';
let onSavedCallback = null;

export function initQuickAdd(onSaved) {
    onSavedCallback = onSaved;
    const modalEl = document.getElementById('quickAddModal');
    qaModal = new bootstrap.Modal(modalEl);

    document.getElementById('quickAddFab').addEventListener('click', () => {
        openQuickAdd('task');
    });

    document.querySelectorAll('.quick-type-pill[data-qa-type]').forEach(btn => {
        btn.addEventListener('click', () => {
            currentQaType = btn.dataset.qaType;
            document.querySelectorAll('.quick-type-pill').forEach(b => b.classList.toggle('active', b === btn));
            renderQuickAddFields();
        });
    });

    document.getElementById('quickAddForm').addEventListener('submit', handleQuickAddSubmit);
}

export function openQuickAdd(type = 'task') {
    currentQaType = type;
    document.querySelectorAll('.quick-type-pill').forEach(b => {
        b.classList.toggle('active', b.dataset.qaType === type);
    });
    renderQuickAddFields();
    qaModal.show();
}

function renderQuickAddFields() {
    const container = document.getElementById('quickAddFields');
    const defaultDate = appState.currentView === 'daily' ? appState.currentDate : todayStr();
    const defaultMonth = appState.currentView === 'monthly' ? appState.currentMonth : currentMonthStr();

    if (currentQaType === 'task') {
        container.innerHTML = `
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Task</label>
                <input type="text" id="qaTaskTitle" class="form-control journal-input" placeholder="What needs doing?" required autofocus>
            </div>
            <div class="row g-2 mb-3">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Priority</label>
                    <select id="qaTaskPriority" class="form-select journal-input">
                        <option value="high">High</option>
                        <option value="medium" selected>Medium</option>
                        <option value="low">Low</option>
                    </select>
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Place in</label>
                    <select id="qaTaskScope" class="form-select journal-input">
                        <option value="daily">Daily (${defaultDate})</option>
                        <option value="monthly">Monthly (${defaultMonth})</option>
                    </select>
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Due / Scheduled Date (optional)</label>
                <input type="date" id="qaTaskDueDate" class="form-control journal-input" value="${defaultDate}">
            </div>
            <div class="mb-0">
                <label class="form-label small text-muted-journal">Notes (optional)</label>
                <textarea id="qaTaskNotes" class="form-control journal-input" rows="2" placeholder="Additional context..."></textarea>
            </div>
        `;
    } else if (currentQaType === 'event') {
        container.innerHTML = `
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Event</label>
                <input type="text" id="qaEventTitle" class="form-control journal-input" placeholder="e.g. Dentist appointment" required>
            </div>
            <div class="row g-2 mb-3">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Date</label>
                    <input type="date" id="qaEventDate" class="form-control journal-input" value="${defaultDate}" required>
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Section</label>
                    <select id="qaEventScope" class="form-select journal-input">
                        <option value="daily">Daily Journal</option>
                        <option value="future_log">Future Log</option>
                    </select>
                </div>
            </div>
            <div class="form-check">
                <input class="form-check-input" type="checkbox" id="qaEventSignificant" checked>
                <label class="form-check-label small text-muted-journal" for="qaEventSignificant">
                    Show on Monthly Calendar
                </label>
            </div>
        `;
    } else if (currentQaType === 'thought') {
        container.innerHTML = `
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Save to</label>
                <select id="qaThoughtTarget" class="form-select journal-input">
                    <option value="thought">Quick Thoughts</option>
                    <option value="daily_note">Daily Journal Note (${defaultDate})</option>
                </select>
            </div>
            <div class="mb-3" id="qaThoughtTitleWrap">
                <label class="form-label small text-muted-journal">Title (optional)</label>
                <input type="text" id="qaThoughtTitle" class="form-control journal-input" placeholder="Optional heading...">
            </div>
            <div class="mb-0">
                <label class="form-label small text-muted-journal">Thought / Note</label>
                <textarea id="qaThoughtContent" class="form-control journal-input" rows="3" placeholder="Capture it before it slips away..." required></textarea>
            </div>
        `;
    } else if (currentQaType === 'goal') {
        container.innerHTML = `
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Goal Title</label>
                <input type="text" id="qaGoalTitle" class="form-control journal-input" placeholder="What do you want to achieve?" required>
            </div>
            <div class="row g-2 mb-3">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Type</label>
                    <select id="qaGoalType" class="form-select journal-input">
                        <option value="monthly">Monthly (${defaultMonth})</option>
                        <option value="annual">Annual (${defaultMonth.slice(0, 4)})</option>
                        <option value="long_term">Long-Term</option>
                    </select>
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Target Date (optional)</label>
                    <input type="date" id="qaGoalDate" class="form-control journal-input">
                </div>
            </div>
            <div class="mb-0">
                <label class="form-label small text-muted-journal">Description (optional)</label>
                <textarea id="qaGoalDesc" class="form-control journal-input" rows="2"></textarea>
            </div>
        `;
    } else if (currentQaType === 'habit') {
        container.innerHTML = `
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Habit Name</label>
                <input type="text" id="qaHabitName" class="form-control journal-input" placeholder="e.g. Sleep by 22:30" required>
            </div>
            <div class="row g-2 mb-3">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Habit Type</label>
                    <select id="qaHabitType" class="form-select journal-input">
                        <option value="binary">Binary (Done / Not Done)</option>
                        <option value="frequency">Frequency (X times)</option>
                        <option value="quantity">Quantity (e.g. 20 min)</option>
                        <option value="reduce">Reduce / Avoid</option>
                    </select>
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Scope</label>
                    <select id="qaHabitScope" class="form-select journal-input">
                        <option value="permanent">Permanent</option>
                        <option value="month_specific">This Month (${defaultMonth})</option>
                    </select>
                </div>
            </div>
            <div class="row g-2">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Target Value</label>
                    <input type="number" id="qaHabitTarget" class="form-control journal-input" value="1" min="1" step="0.5">
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Unit (optional)</label>
                    <input type="text" id="qaHabitUnit" class="form-control journal-input" placeholder="min, L, times...">
                </div>
            </div>
        `;
    }
}

async function handleQuickAddSubmit(e) {
    e.preventDefault();
    const btn = document.getElementById('quickAddSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    const defaultDate = appState.currentView === 'daily' ? appState.currentDate : todayStr();
    const defaultMonth = appState.currentView === 'monthly' ? appState.currentMonth : currentMonthStr();

    try {
        if (currentQaType === 'task') {
            const scope = document.getElementById('qaTaskScope').value;
            const dueDate = document.getElementById('qaTaskDueDate').value || null;
            await apiRequest('tasks.php', {
                method: 'POST',
                body: {
                    action: 'create',
                    title: document.getElementById('qaTaskTitle').value.trim(),
                    priority: document.getElementById('qaTaskPriority').value,
                    origin_type: scope,
                    origin_date: scope === 'daily' ? (dueDate || defaultDate) : null,
                    origin_month: defaultMonth,
                    due_date: dueDate,
                    notes: document.getElementById('qaTaskNotes').value.trim(),
                },
            });
            showToast('Task added');
        } else if (currentQaType === 'event') {
            const scope = document.getElementById('qaEventScope').value;
            const date = document.getElementById('qaEventDate').value;
            await apiRequest(scope === 'future_log' ? 'future_log.php' : 'daily.php', {
                method: 'POST',
                body: {
                    action: 'create_entry',
                    entry_type: 'event',
                    scope,
                    entry_date: date,
                    entry_month: date.slice(0, 7),
                    title: document.getElementById('qaEventTitle').value.trim(),
                    is_significant: document.getElementById('qaEventSignificant').checked ? 1 : 0,
                },
            });
            showToast('Event recorded');
        } else if (currentQaType === 'thought') {
            const target = document.getElementById('qaThoughtTarget').value;
            if (target === 'daily_note') {
                await apiRequest('daily.php', {
                    method: 'POST',
                    body: {
                        action: 'create_entry',
                        entry_type: 'note',
                        scope: 'daily',
                        entry_date: defaultDate,
                        entry_month: defaultDate.slice(0, 7),
                        title: document.getElementById('qaThoughtContent').value.trim(),
                    },
                });
                showToast('Daily note added');
            } else {
                await apiRequest('thoughts.php', {
                    method: 'POST',
                    body: {
                        action: 'create',
                        title: document.getElementById('qaThoughtTitle').value.trim(),
                        content: document.getElementById('qaThoughtContent').value.trim(),
                    },
                });
                showToast('Thought captured');
            }
        } else if (currentQaType === 'goal') {
            const gType = document.getElementById('qaGoalType').value;
            await apiRequest('goals.php', {
                method: 'POST',
                body: {
                    action: 'create',
                    goal_type: gType,
                    target_year: gType === 'annual' ? Number(defaultMonth.slice(0, 4)) : null,
                    target_month: gType === 'monthly' ? defaultMonth : null,
                    title: document.getElementById('qaGoalTitle').value.trim(),
                    description: document.getElementById('qaGoalDesc').value.trim(),
                    target_date: document.getElementById('qaGoalDate').value || null,
                },
            });
            showToast('Goal created');
        } else if (currentQaType === 'habit') {
            const scope = document.getElementById('qaHabitScope').value;
            await apiRequest('habits.php', {
                method: 'POST',
                body: {
                    action: 'create',
                    name: document.getElementById('qaHabitName').value.trim(),
                    habit_type: document.getElementById('qaHabitType').value,
                    scope,
                    specific_month: scope === 'month_specific' ? defaultMonth : null,
                    target_value: Number(document.getElementById('qaHabitTarget').value || 1),
                    target_unit: document.getElementById('qaHabitUnit').value.trim(),
                    start_date: todayStr(),
                },
            });
            showToast('Habit created');
        }

        qaModal.hide();
        if (onSavedCallback) onSavedCallback();
    } catch (err) {
        showToast(err.message, true);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Save';
    }
}
