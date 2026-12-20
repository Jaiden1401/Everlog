import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { escapeHtml, loadingHtml, showToast, todayStr } from '../utils.js';

export async function renderSettingsView(container) {
    container.innerHTML = loadingHtml('Loading settings...');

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
                <h2 class="h5 fw-semibold mb-0">Settings</h2>
                <div class="small text-muted-journal">Preferences, recurring tasks, and account security</div>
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
                            <label class="form-label small text-muted-journal">Default Landing View</label>
                            <select id="setDefaultView" class="form-select journal-input">
                                <option value="dashboard" ${s.default_view === 'dashboard' ? 'selected' : ''}>Dashboard</option>
                                <option value="daily" ${s.default_view === 'daily' ? 'selected' : ''}>Daily Journal</option>
                                <option value="monthly" ${s.default_view === 'monthly' ? 'selected' : ''}>Monthly Journal</option>
                            </select>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="form-label small text-muted-journal">Timezone</label>
                            <input type="text" id="setTimezone" class="form-control journal-input" value="${escapeHtml(s.timezone || 'UTC')}">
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
                    <div class="col-12 col-sm-2">
                        <button type="submit" class="btn btn-sm btn-accent w-100">Add</button>
                    </div>
                </form>

                ${recurrences.length === 0 ? '<div class="small text-muted-journal">No recurring tasks configured.</div>' : recurrences.map(r => `
                    <div class="d-flex justify-content-between align-items-center py-2 border-bottom-journal small">
                        <div>
                            <div class="fw-medium">${escapeHtml(r.title)}</div>
                            <div class="text-muted-journal text-capitalize">${escapeHtml(r.frequency)} · Starts ${escapeHtml(r.start_date)} · <strong>${escapeHtml(r.status)}</strong></div>
                        </div>
                        <div class="d-flex gap-1">
                            ${r.status === 'active'
                                ? `<button type="button" class="btn btn-sm btn-ghost-journal btn-rec-status" data-id="${r.id}" data-st="paused">Pause</button>`
                                : `<button type="button" class="btn btn-sm btn-ghost-journal btn-rec-status" data-id="${r.id}" data-st="active">Resume</button>`}
                            ${r.status !== 'stopped'
                                ? `<button type="button" class="btn btn-sm btn-ghost-journal btn-rec-status" data-id="${r.id}" data-st="stopped">Stop</button>`
                                : ''}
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

        document.getElementById('settingsForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                const res = await apiRequest('settings.php', {
                    method: 'POST',
                    body: {
                        display_name: document.getElementById('setDisplayName').value.trim(),
                        accent_color: document.getElementById('setAccent').value,
                        default_view: document.getElementById('setDefaultView').value,
                        timezone: document.getElementById('setTimezone').value.trim(),
                    },
                });
                appState.settings = res.settings;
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
