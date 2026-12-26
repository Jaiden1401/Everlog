import { appState } from '../state.js';
import { todayStr } from '../utils.js';

let navigateCallback = null;

export function initNavigation(onNavigate) {
    navigateCallback = onNavigate;

    const drawer = document.getElementById('navDrawer');
    const backdrop = document.getElementById('drawerBackdrop');
    const openBtn = document.getElementById('menuToggleBtn');
    const closeBtn = document.getElementById('drawerCloseBtn');

    const openDrawer = () => {
        drawer.classList.add('open');
        backdrop.classList.remove('d-none');
    };

    const closeDrawer = () => {
        drawer.classList.remove('open');
        backdrop.classList.add('d-none');
    };

    openBtn.addEventListener('click', openDrawer);
    closeBtn.addEventListener('click', closeDrawer);
    backdrop.addEventListener('click', closeDrawer);

    document.querySelectorAll('.drawer-link[data-view]').forEach(btn => {
        btn.addEventListener('click', () => {
            const view = btn.dataset.view;
            closeDrawer();
            if (navigateCallback) navigateCallback(view);
        });
    });

    document.getElementById('jumpTodayBtn').addEventListener('click', () => {
        const today = todayStr();
        appState.currentDate = today;
        appState.currentMonth = today.slice(0, 7);
        if (navigateCallback) navigateCallback('daily');
    });
}

export function setActiveNav(view, title, subtitle = 'Everlog') {
    document.getElementById('headerTitle').textContent = title;
    document.getElementById('headerSubtitle').textContent = subtitle;
    document.querySelectorAll('.drawer-link[data-view]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.view === view);
    });
}

/** Shows how many thoughts are waiting in the Inbox (hidden when zero). */
export function setInboxBadge(count) {
    const el = document.getElementById('inboxBadge');
    if (!el) return;
    el.textContent = String(count);
    el.classList.toggle('d-none', !count);
}
