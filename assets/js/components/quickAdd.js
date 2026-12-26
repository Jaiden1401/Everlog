import { kindOptionsHtml, kindInfoButtonHtml, kindGuideHtml, wireHabitKind } from './habitKind.js';
import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { showToast, todayStr, currentMonthStr, escapeHtml } from '../utils.js';
import { mountIconPicker } from './habitIcon.js';

/**
 * Quick Add: tapping + fans out one small button per type. Each opens a form for just that type.
 */

let qaModal = null;
let currentQaType = 'task';
let onSavedCallback = null;
let currentPreset = {};
let habitPicker = null;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const TYPE_META = {
    task:  { title: 'New task',  symbol: '•', submit: 'Add task' },
    event: { title: 'New event', symbol: '○', submit: 'Add event' },
    note:  { title: 'New note',  symbol: '–', submit: 'Save note' },
    goal:  { title: 'New goal',  symbol: '◎', submit: 'Create goal' },
    habit: { title: 'New habit', symbol: '✓', submit: 'Create habit' },
};

export function initQuickAdd(onSaved) {
    onSavedCallback = onSaved;
    qaModal = new bootstrap.Modal(document.getElementById('quickAddModal'));

    const dial = document.getElementById('quickAddDial');
    const fab = document.getElementById('quickAddFab');
    const backdrop = document.getElementById('quickAddBackdrop');

    const setOpen = (open) => {
        dial.classList.toggle('open', open);
        backdrop.classList.toggle('show', open);
        fab.setAttribute('aria-expanded', String(open));
        fab.setAttribute('aria-label', open ? 'Close quick add' : 'Quick Add');
    };

    fab.addEventListener('click', () => setOpen(!dial.classList.contains('open')));
    backdrop.addEventListener('click', () => setOpen(false));
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && dial.classList.contains('open')) setOpen(false);
    });

    dial.querySelectorAll('.qa-dial-item[data-qa-type]').forEach(btn => {
        btn.addEventListener('click', () => {
            setOpen(false);
            openQuickAdd(btn.dataset.qaType);
        });
    });

    document.getElementById('quickAddForm').addEventListener('submit', handleQuickAddSubmit);
    document.getElementById('quickAddModal').addEventListener('shown.bs.modal', () => {
        const first = document.querySelector('#quickAddFields input[type="text"], #quickAddFields textarea');
        if (first) first.focus();
    });
}

function context() {
    return {
        date: appState.currentView === 'daily' ? appState.currentDate : todayStr(),
        month: appState.currentView === 'monthly' ? appState.currentMonth : currentMonthStr(),
        year: appState.currentView === 'goals' ? (appState.currentYear || new Date().getFullYear()) : Number(currentMonthStr().slice(0, 4)),
    };
}

/** preset (optional): for goals { goal_type, month } to pre-pick the type and a focus month. */
export function openQuickAdd(type = 'task', preset = {}) {
    currentPreset = preset || {};
    currentQaType = TYPE_META[type] ? type : 'task';
    const meta = TYPE_META[currentQaType];
    document.getElementById('quickAddTitle').innerHTML =
        `<span class="qa-title-sym">${meta.symbol}</span> ${escapeHtml(meta.title)}`;
    document.getElementById('quickAddSubmitBtn').textContent = meta.submit;
    renderQuickAddFields();
    qaModal.show();
}

function renderQuickAddFields() {
    renderQuickAddFieldsInner();
    // A caller can hand over some text (for example an Inbox thought) to start from.
    const first = document.querySelector('#quickAddFields #qaTaskTitle, #quickAddFields #qaEventTitle, #quickAddFields #qaGoalTitle, #quickAddFields #qaHabitName');
    if (first && currentPreset.title) first.value = currentPreset.title;
}

function renderQuickAddFieldsInner() {
    const container = document.getElementById('quickAddFields');
    const { date, month, year } = context();

    if (currentQaType === 'task') {
        container.innerHTML = `
            <div class="mb-3">
                <input type="text" id="qaTaskTitle" class="form-control journal-input" placeholder="What needs doing?" required maxlength="500" autocomplete="off">
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Goes on</label>
                <div class="seg-control" id="qaTaskScopeSeg">
                    <button type="button" class="seg active" data-scope="daily">A day</button>
                    <button type="button" class="seg" data-scope="monthly">Monthly list</button>
                </div>
            </div>
            <div class="mb-3 d-none" id="qaTaskMonthWrap">
                <label class="form-label small text-muted-journal">Month</label>
                <input type="month" id="qaTaskMonth" class="form-control journal-input" value="${month}">
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal" id="qaTaskDateLabel">Day</label>
                <input type="date" id="qaTaskDate" class="form-control journal-input" value="${date}">
                <div class="form-text small text-muted-journal" id="qaTaskDateHint"></div>
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Time (optional)</label>
                <input type="time" id="qaTaskTime" class="form-control journal-input">
            </div>
            <div class="mb-3 d-none" id="qaTaskRepeatWrap">
                <label class="form-label small text-muted-journal">Repeat</label>
                <select id="qaTaskRepeat" class="form-select journal-input">
                    <option value="none">Does not repeat</option>
                    <option value="monthly:1">Every month</option>
                    <option value="monthly:2">Every 2 months</option>
                    <option value="monthly:3">Every 3 months</option>
                    <option value="monthly:6">Every 6 months</option>
                    <option value="yearly:1">Every year</option>
                </select>
                <div class="form-text small text-muted-journal">Reappears on each month's list as its own task. A due date's day becomes the due day.</div>
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Priority</label>
                <div class="seg-control" id="qaTaskPrioSeg">
                    <button type="button" class="seg" data-prio="high">High</button>
                    <button type="button" class="seg active" data-prio="medium">Medium</button>
                    <button type="button" class="seg" data-prio="low">Low</button>
                </div>
            </div>
            <div class="mb-0">
                <textarea id="qaTaskNotes" class="form-control journal-input" rows="2" placeholder="Notes (optional)"></textarea>
            </div>
        `;
        const scopeSeg = container.querySelector('#qaTaskScopeSeg');
        const dateInput = container.querySelector('#qaTaskDate');
        const dateLabel = container.querySelector('#qaTaskDateLabel');
        const dateHint = container.querySelector('#qaTaskDateHint');
        const repeatWrap = container.querySelector('#qaTaskRepeatWrap');
        const applyScope = (scope) => {
            repeatWrap.classList.toggle('d-none', scope !== 'monthly');
            container.querySelector('#qaTaskMonthWrap').classList.toggle('d-none', scope !== 'monthly');
            if (scope === 'monthly') {
                dateLabel.textContent = 'Due date (optional)';
                dateInput.required = false;
                dateInput.value = '';
                dateHint.textContent = 'Stays on that month\'s task list. With a due date it also appears on that day.';
            } else {
                dateLabel.textContent = 'Day';
                dateInput.required = true;
                dateInput.value = date;
                dateHint.textContent = '';
            }
        };
        wireSegment(scopeSeg, 'scope', applyScope);
        wireSegment(container.querySelector('#qaTaskPrioSeg'), 'prio');
        applyScope('daily');
    } else if (currentQaType === 'event') {
        container.innerHTML = `
            <div class="mb-3">
                <input type="text" id="qaEventTitle" class="form-control journal-input" placeholder="e.g. Dentist appointment" required maxlength="500" autocomplete="off">
            </div>
            <div class="row g-2 mb-3">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Starts</label>
                    <input type="date" id="qaEventDate" class="form-control journal-input" value="${date}" required>
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Ends (optional)</label>
                    <input type="date" id="qaEventEnd" class="form-control journal-input" min="${date}">
                </div>
            </div>
            <div class="row g-2 mb-3">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Time (optional)</label>
                    <input type="time" id="qaEventTime" class="form-control journal-input">
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Repeats</label>
                    <select id="qaEventRepeat" class="form-select journal-input">
                        <option value="none">Does not repeat</option>
                        <option value="yearly">Every year</option>
                        <option value="monthly">Every month</option>
                        <option value="weekly">Every week</option>
                    </select>
                </div>
            </div>
            <div class="form-text small text-muted-journal mb-3 d-none" id="qaEventRepeatHint">Birthdays, anniversaries, bills. Repeats can't have an end date.</div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Record in</label>
                <div>
                    <select id="qaEventScope" class="form-select journal-input">
                        <option value="daily">Daily journal</option>
                        <option value="future_log">Future log</option>
                    </select>
                </div>
            </div>
            <div class="form-check">
                <input class="form-check-input" type="checkbox" id="qaEventSignificant" checked>
                <label class="form-check-label small text-muted-journal" for="qaEventSignificant">Show on the monthly calendar</label>
            </div>
        `;
        const startEl = container.querySelector('#qaEventDate');
        const endEl = container.querySelector('#qaEventEnd');
        startEl.addEventListener('change', () => {
            endEl.min = startEl.value;
            if (endEl.value && endEl.value < startEl.value) endEl.value = '';
        });
        const repeatEl = container.querySelector('#qaEventRepeat');
        repeatEl.addEventListener('change', () => {
            const on = repeatEl.value !== 'none';
            container.querySelector('#qaEventRepeatHint').classList.toggle('d-none', !on);
            if (on) endEl.value = '';
            endEl.disabled = on;
        });
    } else if (currentQaType === 'note') {
        container.innerHTML = `
            <div class="mb-3">
                <textarea id="qaNoteContent" class="form-control journal-input" rows="4" placeholder="Capture it before it slips away…" required></textarea>
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Save to</label>
                <div class="seg-control" id="qaNoteTargetSeg">
                    <button type="button" class="seg active" data-target="thought">Quick Thoughts</button>
                    <button type="button" class="seg" data-target="daily_note">Today's page</button>
                </div>
            </div>
            <div id="qaNoteExtra">
                <input type="text" id="qaNoteTitle" class="form-control journal-input mb-2" placeholder="Title (optional)" maxlength="255">
                <input type="text" id="qaNoteTags" class="form-control journal-input" placeholder="Tags, comma-separated (optional)">
            </div>
        `;
        wireSegment(container.querySelector('#qaNoteTargetSeg'), 'target', (t) => {
            container.querySelector('#qaNoteExtra').classList.toggle('d-none', t !== 'thought');
        });
    } else if (currentQaType === 'goal') {
        const startType = currentPreset.goal_type || 'annual';
        const focusYear = currentPreset.month ? Number(currentPreset.month.slice(0, 4)) : year;
        container.innerHTML = `
            <div class="mb-3">
                <input type="text" id="qaGoalTitle" class="form-control journal-input" placeholder="What do you want to achieve?" required maxlength="255" autocomplete="off">
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Type</label>
                <div class="seg-control" id="qaGoalTypeSeg">
                    <button type="button" class="seg ${startType === 'monthly' ? 'active' : ''}" data-gtype="monthly">Monthly</button>
                    <button type="button" class="seg ${startType === 'annual' ? 'active' : ''}" data-gtype="annual">Annual</button>
                    <button type="button" class="seg ${startType === 'long_term' ? 'active' : ''}" data-gtype="long_term">Long-term</button>
                </div>
                <div class="form-text small text-muted-journal" id="qaGoalHint"></div>
            </div>
            <div class="mb-3 d-none" id="qaGoalYearWrap">
                <label class="form-label small text-muted-journal">Year</label>
                <input type="number" id="qaGoalYear" class="form-control journal-input" min="1900" max="2200" value="${focusYear}">
            </div>
            <div class="mb-3 d-none" id="qaGoalMonthWrap">
                <label class="form-label small text-muted-journal">Month</label>
                <input type="month" id="qaGoalMonth" class="form-control journal-input" value="${currentPreset.month || month}">
            </div>
            <div class="mb-3 d-none" id="qaGoalMonthsWrap">
                <label class="form-label small text-muted-journal">Focus months in ${focusYear} (optional) — it also shows on those months</label>
                <div class="month-chips" id="qaGoalMonths">
                    ${MONTH_SHORT.map((n, i) => {
                        const key = `${focusYear}-${String(i + 1).padStart(2, '0')}`;
                        return `<button type="button" class="month-chip ${currentPreset.month === key ? 'active' : ''}" data-month="${key}">${n}</button>`;
                    }).join('')}
                </div>
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Track with a habit (optional)</label>
                <select id="qaGoalHabit" class="form-select journal-input"><option value="">No — I'll update progress myself</option></select>
                <div class="form-text small text-muted-journal">Progress is then worked out from your daily record of that habit.</div>
            </div>
            <div class="mb-3">
                <label class="form-label small text-muted-journal">Target date (optional)</label>
                <input type="date" id="qaGoalDate" class="form-control journal-input">
            </div>
            <div class="mb-0">
                <textarea id="qaGoalDesc" class="form-control journal-input" rows="2" placeholder="Description (optional)"></textarea>
            </div>
        `;
        const hint = container.querySelector('#qaGoalHint');
        const monthsWrap = container.querySelector('#qaGoalMonthsWrap');
        wireSegment(container.querySelector('#qaGoalTypeSeg'), 'gtype', (t) => {
            hint.textContent = t === 'long_term' ? 'No fixed year — can take several years' : '';
            container.querySelector('#qaGoalYearWrap').classList.toggle('d-none', t !== 'annual');
            container.querySelector('#qaGoalMonthWrap').classList.toggle('d-none', t !== 'monthly');
            monthsWrap.classList.toggle('d-none', t !== 'annual');
        });
        // Focus-month chips follow the chosen year.
        container.querySelector('#qaGoalYear').addEventListener('input', (ev) => {
            const y = Number(ev.target.value);
            if (y < 1900 || y > 2200) return;
            container.querySelectorAll('.month-chip').forEach((chip, i) => {
                chip.dataset.month = `${y}-${String(i + 1).padStart(2, '0')}`;
                if (!(currentPreset.month && currentPreset.month === chip.dataset.month)) chip.classList.remove('active');
            });
        });
        container.querySelectorAll('.month-chip').forEach(chip => {
            chip.addEventListener('click', () => chip.classList.toggle('active'));
        });
        apiRequest('habits.php', { params: { action: 'list' } }).then(res => {
            const sel = container.querySelector('#qaGoalHabit');
            if (!sel) return;
            (res.habits || []).filter(h => h.status !== 'archived').forEach(h => {
                const opt = document.createElement('option');
                opt.value = h.id;
                opt.textContent = h.name;
                sel.appendChild(opt);
            });
        }).catch(() => {});
    } else if (currentQaType === 'habit') {
        container.innerHTML = `
            <div class="mb-3">
                <input type="text" id="qaHabitName" class="form-control journal-input" placeholder="e.g. In bed by 10pm" required maxlength="255" autocomplete="off">
            </div>
            <details class="mb-3 icon-details">
                <summary class="small text-muted-journal"><i class="bi bi-emoji-smile me-1"></i>Icon &amp; colour (optional)</summary>
                <div id="qaHabitIcon" class="pt-2"></div>
            </details>
            <div class="mb-2">
                <div class="d-flex align-items-center justify-content-between">
                    <label class="form-label small text-muted-journal mb-1" for="qaHabitType">What kind of habit is it?</label>
                    ${kindInfoButtonHtml()}
                </div>
                <select id="qaHabitType" class="form-select journal-input">${kindOptionsHtml('binary')}</select>
                <div class="form-text small text-muted-journal" data-kf-hint></div>
            </div>
            ${kindGuideHtml()}
            <div class="row g-2 mb-3">
                <div class="col-6" data-kf="period">
                    <label class="form-label small text-muted-journal">Per</label>
                    <select id="qaHabitPeriod" class="form-select journal-input">
                        <option value="weekly">Week</option>
                        <option value="monthly">Month</option>
                        <option value="daily">Day</option>
                    </select>
                </div>
                <div class="col-6" data-kf="target">
                    <label class="form-label small text-muted-journal">Goal each day</label>
                    <input type="number" id="qaHabitTarget" class="form-control journal-input" value="1" min="0.5" step="0.5">
                </div>
                <div class="col-6" data-kf="unit">
                    <label class="form-label small text-muted-journal">Unit</label>
                    <input type="text" id="qaHabitUnit" class="form-control journal-input" placeholder="min, L, pages…" maxlength="50">
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Applies</label>
                    <select id="qaHabitScope" class="form-select journal-input">
                        <option value="permanent">Every month</option>
                        <option value="month_specific">Only ${month}</option>
                    </select>
                </div>
            </div>
        `;
        habitPicker = mountIconPicker(container.querySelector('#qaHabitIcon'), {});
        wireHabitKind(container, container.querySelector('#qaHabitType'), container.querySelector('#qaHabitPeriod'));
        container.querySelector('#qaHabitName').addEventListener('input', (ev) => habitPicker.setName(ev.target.value.trim()));
    }
}

/** Segmented single-choice control. */
function wireSegment(seg, dataKey, onChange) {
    const buttons = seg.querySelectorAll('.seg');
    buttons.forEach(btn => {
        btn.addEventListener('click', () => {
            buttons.forEach(b => b.classList.toggle('active', b === btn));
            if (onChange) onChange(btn.dataset[dataKey]);
        });
    });
    const active = seg.querySelector('.seg.active');
    if (onChange && active) onChange(active.dataset[dataKey]);
}

function segValue(id, dataKey) {
    const el = document.querySelector(`#${id} .seg.active`);
    return el ? el.dataset[dataKey] : null;
}

async function handleQuickAddSubmit(e) {
    e.preventDefault();
    const btn = document.getElementById('quickAddSubmitBtn');
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Saving…';
    const { date, month, year } = context();

    try {
        if (currentQaType === 'task') {
            const scope = segValue('qaTaskScopeSeg', 'scope') || 'daily';
            const picked = document.getElementById('qaTaskDate').value || null;
            const res = await apiRequest('tasks.php', {
                method: 'POST',
                body: {
                    action: 'create',
                    title: document.getElementById('qaTaskTitle').value.trim(),
                    priority: segValue('qaTaskPrioSeg', 'prio') || 'medium',
                    origin_type: scope,
                    origin_date: scope === 'daily' ? (picked || date) : null,
                    origin_month: scope === 'daily' ? (picked || date).slice(0, 7) : (document.getElementById('qaTaskMonth').value || month),
                    due_date: picked,
                    due_time: document.getElementById('qaTaskTime').value || null,
                    notes: document.getElementById('qaTaskNotes').value.trim(),
                },
            });
            if (scope === 'monthly') {
                const repeat = document.getElementById('qaTaskRepeat').value;
                if (repeat !== 'none' && res && res.task) {
                    const [frequency, interval] = repeat.split(':');
                    await apiRequest('tasks.php', {
                        method: 'POST',
                        body: {
                            action: 'make_recurring',
                            task_id: res.task.id,
                            frequency,
                            interval_value: Number(interval),
                            due_day: picked ? Number(picked.slice(8, 10)) : null,
                        },
                    });
                }
            }
            showToast(scope === 'monthly' ? (document.getElementById('qaTaskRepeat').value !== 'none' ? 'Added, and it will repeat' : 'Added to the monthly list') : 'Task added');
        } else if (currentQaType === 'event') {
            const scope = document.getElementById('qaEventScope').value;
            const d = document.getElementById('qaEventDate').value;
            await apiRequest(scope === 'future_log' ? 'future_log.php' : 'daily.php', {
                method: 'POST',
                body: {
                    action: 'create_entry',
                    entry_type: 'event',
                    scope,
                    entry_date: d,
                    end_date: document.getElementById('qaEventEnd').value || null,
                    entry_time: document.getElementById('qaEventTime').value || null,
                    repeat_rule: document.getElementById('qaEventRepeat').value,
                    entry_month: d.slice(0, 7),
                    title: document.getElementById('qaEventTitle').value.trim(),
                    is_significant: document.getElementById('qaEventSignificant').checked ? 1 : 0,
                },
            });
            showToast('Event recorded');
        } else if (currentQaType === 'note') {
            const target = segValue('qaNoteTargetSeg', 'target') || 'thought';
            const content = document.getElementById('qaNoteContent').value.trim();
            if (target === 'daily_note') {
                await apiRequest('daily.php', {
                    method: 'POST',
                    body: { action: 'create_entry', entry_type: 'note', scope: 'daily', entry_date: date, entry_month: date.slice(0, 7), title: content },
                });
                showToast('Note added to the day');
            } else {
                await apiRequest('thoughts.php', {
                    method: 'POST',
                    body: {
                        action: 'create',
                        title: document.getElementById('qaNoteTitle').value.trim(),
                        content,
                        tags: document.getElementById('qaNoteTags').value.split(',').map(s => s.trim()).filter(Boolean),
                    },
                });
                showToast('Captured to your Inbox');
            }
        } else if (currentQaType === 'goal') {
            const gType = segValue('qaGoalTypeSeg', 'gtype') || 'annual';
            await apiRequest('goals.php', {
                method: 'POST',
                body: {
                    action: 'create',
                    goal_type: gType,
                    target_year: gType === 'annual' ? (Number(document.getElementById('qaGoalYear').value) || year) : null,
                    target_month: gType === 'monthly' ? (document.getElementById('qaGoalMonth').value || month) : null,
                    title: document.getElementById('qaGoalTitle').value.trim(),
                    description: document.getElementById('qaGoalDesc').value.trim(),
                    target_date: document.getElementById('qaGoalDate').value || null,
                    habit_id: Number(document.getElementById('qaGoalHabit').value) || null,
                    months: gType === 'annual'
                        ? [...document.querySelectorAll('#qaGoalMonths .month-chip.active')].map(c => c.dataset.month)
                        : [],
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
                    ...habitPicker.get(),
                    scope,
                    specific_month: scope === 'month_specific' ? month : null,
                    frequency_period: document.getElementById('qaHabitPeriod').value,
                    target_value: Number(document.getElementById('qaHabitTarget').value || 1),
                    target_unit: document.getElementById('qaHabitUnit').value.trim(),
                    start_date: todayStr(),
                },
            });
            showToast('Habit created');
        }

        qaModal.hide();
        if (currentPreset.onSaved) { try { await currentPreset.onSaved(); } catch { /* the item itself was saved */ } }
        if (onSavedCallback) onSavedCallback();
    } catch (err) {
        showToast(err.message, true);
    } finally {
        btn.disabled = false;
        btn.textContent = label;
    }
}
