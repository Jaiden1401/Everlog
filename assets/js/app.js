import { apiRequest, setCsrfToken } from './api.js';
import { appState } from './state.js';
import { initNavigation, setActiveNav } from './components/navigation.js';
import { initQuickAdd } from './components/quickAdd.js';
import { initSearch } from './components/search.js';
import { initTags } from './components/tags.js';
import { initPickers } from './components/pickers.js';
import { applyTheme } from './theme.js';
import { renderOpenTasksView } from './views/openTasksView.js';
import { renderInboxView } from './views/inboxView.js';
import { renderProgressView } from './views/progressView.js';
import { renderReviewView } from './views/reviewView.js';
import { renderDashboardView } from './views/dashboardView.js';
import { renderDailyView } from './views/dailyView.js';
import { renderMonthlyView } from './views/monthlyView.js';
import { renderFutureLogView } from './views/futureLogView.js';
import { renderGoalsView } from './views/goalsView.js';
import { renderHabitsView } from './views/habitsView.js';
import { renderThoughtsView } from './views/thoughtsView.js';
import { renderArchiveView } from './views/archiveView.js';
import { renderSettingsView } from './views/settingsView.js';
import { renderTrashView } from './views/trashView.js';
import { setUserTimeZone, showToast, todayStr } from './utils.js';

let authMode = 'login';

const VIEW_TITLES = {
    dashboard: 'Dashboard',
    daily: 'Daily Journal',
    monthly: 'Monthly Journal',
    future: 'Future Log',
    goals: 'Goals',
    habits: 'Habits',
    thoughts: 'Quick Thoughts',
    open: 'Still open',
    review: 'Review',
    inbox: 'Inbox',
    progress: 'Progress',
    archive: 'Journal Archive',
    trash: 'Trash',
    settings: 'Settings',
};

document.addEventListener('DOMContentLoaded', async () => {
    setupAuthUi();
    initNavigation(navigate);
    applyTheme();
    initQuickAdd(() => refreshView());
    initSearch(navigate);
    initPickers([document.body]);
    initTags([document.getElementById('viewContainer'), document.getElementById('appModalBody')]);
    registerServiceWorker();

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
    applyTimeZone(appState.settings.timezone);
    document.getElementById('drawerUserEmail').textContent = user.email || '';
    document.getElementById('authView').classList.add('d-none');
    document.getElementById('appShell').classList.remove('d-none');

    const startView = appState.settings.default_view || 'dashboard';
    navigate(startView);
}

/** Keeps the client's idea of "today" in step with the timezone saved in Settings. */
export function applyTimeZone(tz) {
    setUserTimeZone(tz);
    const today = todayStr();
    appState.currentDate = today;
    appState.currentMonth = today.slice(0, 7);
    appState.currentYear = Number(today.slice(0, 4));
}

function registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('sw.js').catch(() => { /* optional enhancement */ });
        });
    }
}

/** Re-renders the current view in place (no loading flash, scroll preserved). */
export function refreshView() {
    renderView(appState.currentView);
}

export function navigate(view) {
    if (!VIEW_TITLES[view]) view = 'dashboard';
    // Leaving the Review page forgets which period was open, so the menu link starts at "now".
    if (view !== 'review') appState.review = { kind: appState.review.kind, key: null };
    appState.currentView = view;
    setActiveNav(view, VIEW_TITLES[view], 'Everlog');

    const container = document.getElementById('viewContainer');
    container.dataset.view = view;
    container.dataset.shown = '';
    window.scrollTo({ top: 0 });
    renderView(view);

    // Gentle page transition
    container.classList.remove('view-enter');
    void container.offsetWidth;
    container.classList.add('view-enter');
}

function renderView(view) {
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
        case 'open':
            renderOpenTasksView(container);
            break;
        case 'review':
            renderReviewView(container, navigate);
            break;
        case 'inbox':
            renderInboxView(container);
            break;
        case 'progress':
            renderProgressView(container, navigate);
            break;
        case 'archive':
            renderArchiveView(container, navigate);
            break;
        case 'trash':
            renderTrashView(container);
            break;
        case 'settings':
            renderSettingsView(container);
            break;
    }
}
