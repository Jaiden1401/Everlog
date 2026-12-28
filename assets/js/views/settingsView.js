import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { bindRowMenu, menuButtonHtml, openAppModal, softDelete } from '../components/actions.js';
import { escapeHtml, setUserTimeZone, showToast, todayStr, startLoading } from '../utils.js';
import { getThemePref, setThemePref } from '../theme.js';

export async function renderSettingsView(container) {
    startLoading(container, 'Loading settings...');

    try {
        const [setRes, recRes] = await Promise.all([
            apiRequest('settings.php'),
            apiRequest('tasks.php', { params: { action: 'recurrences' } }),
        ]);

        const s = setRes.settings;
        const recurrences = recRes.recurrences || [];
        const reload = () => renderSettingsView(container);

        container.innerHTML = `
            <div class="mb-3">
                <h2 class="page-title">Settings</h2>
                <div class="page-sub">Preferences, recurring tasks, and account security</div>
            </div>

            <div class="journal-card">
                <h3 class="journal-card-title mb-3">Journal Preferences</h3>
                <form id="settingsForm">
                    <div class="row g-3 mb-3">
                        <div class="col-12 col-sm-6">
                            <label class="form-label small text-muted-journal">Display Name</label>
                            <input type="text" id="setDisplayName" class="form-control journal-input" value="${escapeHtml(s.display_name || '')}">
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="form-label small text-muted-journal">Accent Colour</label>
                            <select id="setAccent" class="form-select journal-input">
                                <option value="sage" ${s.accent_color === 'sage' ? 'selected' : ''}>Sage Green</option>
                                <option value="amber" ${s.accent_color === 'amber' ? 'selected' : ''}>Warm Amber</option>
                                <option value="slate" ${s.accent_color === 'slate' ? 'selected' : ''}>Muted Slate</option>
                                <option value="rose" ${s.accent_color === 'rose' ? 'selected' : ''}>Dusty Rose</option>
                            </select>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="form-label small text-muted-journal">Appearance (this device)</label>
                            <select id="setTheme" class="form-select journal-input">
                                <option value="dark" ${getThemePref() === 'dark' ? 'selected' : ''}>Dark</option>
                                <option value="paper" ${getThemePref() === 'paper' ? 'selected' : ''}>Paper (light, dotted page)</option>
                                <option value="auto" ${getThemePref() === 'auto' ? 'selected' : ''}>Match my device</option>
                            </select>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="form-label small text-muted-journal">Default Landing View</label>
                            <select id="setDefaultView" class="form-select journal-input">
                                <option value="dashboard" ${s.default_view === 'dashboard' ? 'selected' : ''}>Dashboard</option>
                                <option value="daily" ${s.default_view === 'daily' ? 'selected' : ''}>Daily Journal</option>
                                <option value="monthly" ${s.default_view === 'monthly' ? 'selected' : ''}>Monthly Journal</option>
                            </select>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="form-label small text-muted-journal">Week starts on</label>
                            <select id="setWeekStart" class="form-select journal-input">
                                ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) =>
                                    `<option value="${i}" ${Number(s.week_start_day ?? 1) === i ? 'selected' : ''}>${d}</option>`).join('')}
                            </select>
                            <div class="form-text small text-muted-journal">Used by calendars and by your weekly review.</div>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="form-label small text-muted-journal">Timezone</label>
                            <select id="setTimezone" class="form-select journal-input">${timezoneOptions(s.timezone || 'UTC')}</select>
                            <div class="form-text small text-muted-journal">Decides what "today" means for your journal.</div>
                        </div>
                    </div>
                    <button type="submit" class="btn btn-sm btn-accent">Save Preferences</button>
                </form>
            </div>

            <!-- Recurring Tasks -->
            <div class="journal-card">
                <h3 class="journal-card-title mb-3">Recurring Tasks</h3>
                <form id="recurrenceForm" class="row g-2 mb-3">
                    <div class="col-12 col-sm-5">
                        <input type="text" id="recTitle" class="form-control form-control-sm journal-input" placeholder="e.g. Pay monthly expenses" required>
                    </div>
                    <div class="col-6 col-sm-3">
                        <select id="recFreq" class="form-select form-select-sm journal-input">
                            <option value="daily">Daily</option>
                            <option value="weekly">Weekly</option>
                            <option value="monthly" selected>Monthly</option>
                            <option value="yearly">Yearly</option>
                        </select>
                    </div>
                    <div class="col-6 col-sm-2">
                        <input type="date" id="recStart" class="form-control form-control-sm journal-input" value="${todayStr()}" required>
                    </div>
                    <div class="col-7 col-sm-5">
                        <select id="recTarget" class="form-select form-select-sm journal-input" title="Where each repeat appears">
                            <option value="daily_page">Appears on a day's page</option>
                            <option value="monthly_list">Appears on the monthly list</option>
                        </select>
                    </div>
                    <div class="col-5 col-sm-3">
                        <input type="number" id="recDay" class="form-control form-control-sm journal-input" min="1" max="31" placeholder="Day (optional)" title="Day of the month it is due">
                    </div>
                    <div class="col-12 col-sm-4">
                        <button type="submit" class="btn btn-sm btn-accent w-100">Add</button>
                    </div>
                </form>

                ${recurrences.length === 0 ? '<div class="small text-muted-journal">No recurring tasks configured.</div>' : recurrences.map(r => `
                    <div class="d-flex justify-content-between align-items-center py-2 border-bottom-journal small rec-row" data-id="${r.id}">
                        <div>
                            <div class="fw-medium">${escapeHtml(r.title)}</div>
                            <div class="text-muted-journal text-capitalize">${escapeHtml(r.frequency)}${Number(r.interval_value) > 1 ? ` (every ${r.interval_value})` : ''} · ${r.target === 'monthly_list' ? 'Monthly list' : 'Day page'}${r.day_of_month ? ` · day ${r.day_of_month}` : ''} · Starts ${escapeHtml(r.start_date)} · <strong>${escapeHtml(r.status)}</strong></div>
                        </div>
                        <div class="d-flex align-items-center gap-1">
                            ${r.status === 'active'
                                ? `<button type="button" class="btn btn-sm btn-ghost-journal btn-rec-status" data-id="${r.id}" data-st="paused">Pause</button>`
                                : `<button type="button" class="btn btn-sm btn-ghost-journal btn-rec-status" data-id="${r.id}" data-st="active">Resume</button>`}
                            ${r.status !== 'stopped'
                                ? `<button type="button" class="btn btn-sm btn-ghost-journal btn-rec-status" data-id="${r.id}" data-st="stopped">Stop</button>`
                                : ''}
                            ${menuButtonHtml('Recurring task actions')}
                        </div>
                    </div>
                `).join('')}
            </div>

            <!-- Change Password -->
            <div class="journal-card">
                <h3 class="journal-card-title mb-3">Change Password</h3>
                <form id="passwordForm" class="row g-2">
                    <div class="col-12 col-sm-5">
                        <input type="password" id="curPass" class="form-control form-control-sm journal-input" placeholder="Current password" required>
                    </div>
                    <div class="col-12 col-sm-5">
                        <input type="password" id="newPass" class="form-control form-control-sm journal-input" placeholder="New password (min 8 chars)" minlength="8" required>
                    </div>
                    <div class="col-12 col-sm-2">
                        <button type="submit" class="btn btn-sm btn-ghost-journal w-100">Update</button>
                    </div>
                </form>
            </div>
        `;

        document.getElementById('setTheme').addEventListener('change', (e) => setThemePref(e.target.value));

        document.getElementById('settingsForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                const res = await apiRequest('settings.php', {
                    method: 'POST',
                    body: {
                        display_name: document.getElementById('setDisplayName').value.trim(),
                        accent_color: document.getElementById('setAccent').value,
                        default_view: document.getElementById('setDefaultView').value,
                        week_start_day: Number(document.getElementById('setWeekStart').value),
                        timezone: document.getElementById('setTimezone').value.trim(),
                    },
                });
                appState.settings = res.settings;
                setUserTimeZone(res.settings.timezone);
                document.body.setAttribute('data-accent', res.settings.accent_color || 'sage');
                showToast('Preferences saved');
            } catch (err) {
                showToast(err.message, true);
            }
        });

        document.getElementById('recurrenceForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                await apiRequest('tasks.php', {
                    method: 'POST',
                    body: {
                        action: 'create_recurrence',
                        title: document.getElementById('recTitle').value.trim(),
                        frequency: document.getElementById('recFreq').value,
                        start_date: document.getElementById('recStart').value,
                        target: document.getElementById('recTarget').value,
                        day_of_month: Number(document.getElementById('recDay').value) || null,
                    },
                });
                showToast('Recurring task created');
                reload();
            } catch (err) {
                showToast(err.message, true);
            }
        });

        container.querySelectorAll('.btn-rec-status').forEach(btn => {
            btn.addEventListener('click', async () => {
                try {
                    await apiRequest('tasks.php', {
                        method: 'POST',
                        body: { action: 'recurrence_status', rule_id: Number(btn.dataset.id), status: btn.dataset.st },
                    });
                    showToast('Recurring rule updated');
                    reload();
                } catch (err) {
                    showToast(err.message, true);
                }
            });
        });

        container.querySelectorAll('.rec-row').forEach(rowEl => {
            const rule = recurrences.find(r => String(r.id) === rowEl.dataset.id);
            bindRowMenu(rowEl.querySelector('.row-menu-btn'), () => [
                { label: 'Edit', icon: 'bi-pencil', onClick: () => openRecurrenceEditor(rule, reload) },
                { label: 'Delete', icon: 'bi-trash3', danger: true, onClick: () => softDelete('recurrence', rule.id, rule.title, reload) },
            ]);
        });

        document.getElementById('passwordForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                await apiRequest('settings.php', {
                    method: 'POST',
                    body: {
                        action: 'password',
                        current_password: document.getElementById('curPass').value,
                        new_password: document.getElementById('newPass').value,
                    },
                });
                showToast('Password updated');
                e.target.reset();
            } catch (err) {
                showToast(err.message, true);
            }
        });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}

function timezoneOptions(current) {
    let zones = [];
    try {
        zones = Intl.supportedValuesOf('timeZone');
    } catch { /* older browsers */ }
    if (!zones.includes(current)) zones = [current, ...zones];
    if (!zones.includes('UTC')) zones.push('UTC');
    return zones.map(z => `<option value="${escapeHtml(z)}" ${z === current ? 'selected' : ''}>${escapeHtml(z.replace(/_/g, ' '))}</option>`).join('');
}

function openRecurrenceEditor(rule, onDone) {
    const { modal, body } = openAppModal('Edit recurring task');
    const sel = (a, b) => (a === b ? 'selected' : '');
    body.innerHTML = `
        <p class="small text-muted-journal">Changes apply to future occurrences. Ones already created keep their own history.</p>
        <form id="recEditForm">
            <div class="mb-2">
                <input type="text" id="reTitle" class="form-control journal-input" value="${escapeHtml(rule.title)}" required maxlength="500">
            </div>
            <div class="row g-2 mb-2">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Repeats</label>
                    <select id="reFreq" class="form-select journal-input">
                        ${['daily', 'weekly', 'monthly', 'yearly'].map(f => `<option value="${f}" ${sel(rule.frequency, f)}>${f[0].toUpperCase() + f.slice(1)}</option>`).join('')}
                    </select>
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Every</label>
                    <input type="number" id="reInterval" class="form-control journal-input" min="1" value="${Number(rule.interval_value) || 1}">
                </div>
            </div>
            <div class="row g-2 mb-2">
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Priority</label>
                    <select id="rePrio" class="form-select journal-input">
                        ${['high', 'medium', 'low'].map(p => `<option value="${p}" ${sel(rule.priority, p)}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}
                    </select>
                </div>
                <div class="col-6">
                    <label class="form-label small text-muted-journal">Ends (optional)</label>
                    <input type="date" id="reEnd" class="form-control journal-input" value="${escapeHtml(rule.end_date || '')}">
                </div>
            </div>
            <div class="mb-2">
                <label class="form-label small text-muted-journal">${rule.target === 'monthly_list' ? 'Due day of the month (optional)' : 'Day of the month (monthly repeats)'}</label>
                <input type="number" id="reDay" class="form-control journal-input" min="1" max="31" value="${rule.day_of_month || ''}">
            </div>
            <div class="mb-3">
                <textarea id="reNotes" class="form-control journal-input" rows="2" placeholder="Notes (optional)">${escapeHtml(rule.notes || '')}</textarea>
            </div>
            <button type="submit" class="btn btn-accent">Save changes</button>
        </form>
    `;
    document.getElementById('recEditForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            await apiRequest('tasks.php', {
                method: 'POST',
                body: {
                    action: 'update_recurrence',
                    rule_id: rule.id,
                    title: document.getElementById('reTitle').value.trim(),
                    frequency: document.getElementById('reFreq').value,
                    interval_value: Number(document.getElementById('reInterval').value) || 1,
                    priority: document.getElementById('rePrio').value,
                    end_date: document.getElementById('reEnd').value || null,
                    day_of_month: Number(document.getElementById('reDay').value) || null,
                    notes: document.getElementById('reNotes').value.trim(),
                },
            });
            modal.hide();
            showToast('Recurring task updated');
            onDone();
        } catch (err) {
            showToast(err.message, true);
        }
    });
    modal.show();
}
