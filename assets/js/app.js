import { apiRequest, setCsrfToken } from './api.js';
import { appState } from './state.js';
import { initNavigation, setActiveNav } from './components/navigation.js';
import { initQuickAdd } from './components/quickAdd.js';
import { renderDashboardView } from './views/dashboardView.js';
import { renderDailyView } from './views/dailyView.js';
import { renderMonthlyView } from './views/monthlyView.js';
import { renderFutureLogView } from './views/futureLogView.js';
import { renderGoalsView } from './views/goalsView.js';
import { renderHabitsView } from './views/habitsView.js';
import { renderThoughtsView } from './views/thoughtsView.js';
import { renderArchiveView } from './views/archiveView.js';
import { renderSettingsView } from './views/settingsView.js';
import { showToast } from './utils.js';

let authMode = 'login';

const VIEW_TITLES = {
    dashboard: 'Dashboard',
    daily: 'Daily Journal',
    monthly: 'Monthly Journal',
    future: 'Future Log',
    goals: 'Goals',
    habits: 'Habits',
    thoughts: 'Quick Thoughts',
    archive: 'Journal Archive',
    settings: 'Settings',
};

document.addEventListener('DOMContentLoaded', async () => {
    setupAuthUi();
    initNavigation(navigate);
    initQuickAdd(() => navigate(appState.currentView));

    window.addEventListener('everlog:unauthorized', () => {
        showAuthScreen();
    });

    await checkSession();
});

async function checkSession() {
    try {
        const res = await apiRequest('auth.php', { params: { action: 'session' } });
        if (res.csrf_token) setCsrfToken(res.csrf_token);
        if (res.authenticated && res.user) {
            enterApp(res.user, res.settings);
        } else {
            showAuthScreen();
        }
    } catch {
        showAuthScreen();
    }
}

function setupAuthUi() {
    document.querySelectorAll('.auth-tab[data-auth-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
            authMode = btn.dataset.authMode;
            document.querySelectorAll('.auth-tab').forEach(b => b.classList.toggle('active', b === btn));
            document.getElementById('authNameGroup').classList.toggle('d-none', authMode !== 'register');
            document.getElementById('authSubmitBtn').textContent = authMode === 'register' ? 'Create Account' : 'Sign In';
            document.getElementById('authError').classList.add('d-none');
        });
    });

    document.getElementById('authForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('authError');
        const btn = document.getElementById('authSubmitBtn');
        errEl.classList.add('d-none');
        btn.disabled = true;

        try {
            const payload = {
                action: authMode,
                email: document.getElementById('authEmail').value.trim(),
                password: document.getElementById('authPassword').value,
            };
            if (authMode === 'register') {
                payload.display_name = document.getElementById('authName').value.trim();
                payload.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
            }

            const res = await apiRequest('auth.php', { method: 'POST', body: payload });
            enterApp(res.user, res.settings);
        } catch (err) {
            errEl.textContent = err.message;
            errEl.classList.remove('d-none');
        } finally {
            btn.disabled = false;
        }
    });

    document.getElementById('logoutBtn').addEventListener('click', async () => {
        try {
            await apiRequest('auth.php', { method: 'POST', body: { action: 'logout' } });
        } catch { /* ignore */ }
        showAuthScreen();
        showToast('Signed out');
    });
}

function showAuthScreen() {
    appState.user = null;
    document.getElementById('appShell').classList.add('d-none');
    document.getElementById('authView').classList.remove('d-none');
}

function enterApp(user, settings) {
    appState.user = user;
    if (settings) {
        appState.settings = { ...appState.settings, ...settings };
    }
    document.body.setAttribute('data-accent', appState.settings.accent_color || 'sage');
    document.getElementById('drawerUserEmail').textContent = user.email || '';
    document.getElementById('authView').classList.add('d-none');
    document.getElementById('appShell').classList.remove('d-none');

    const startView = appState.settings.default_view || 'dashboard';
    navigate(startView);
}

export function navigate(view) {
    if (!VIEW_TITLES[view]) view = 'dashboard';
    appState.currentView = view;
    setActiveNav(view, VIEW_TITLES[view], 'Everlog');

    const container = document.getElementById('viewContainer');
    switch (view) {
        case 'dashboard':
            renderDashboardView(container, navigate);
            break;
        case 'daily':
            renderDailyView(container);
            break;
        case 'monthly':
            renderMonthlyView(container, navigate);
            break;
        case 'future':
            renderFutureLogView(container);
            break;
        case 'goals':
            renderGoalsView(container);
            break;
        case 'habits':
            renderHabitsView(container);
            break;
        case 'thoughts':
            renderThoughtsView(container);
            break;
        case 'archive':
            renderArchiveView(container, navigate);
            break;
        case 'settings':
            renderSettingsView(container);
            break;
    }
}
