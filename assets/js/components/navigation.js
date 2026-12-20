import { appState } from '../state.js';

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
        const d = new Date();
        const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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
