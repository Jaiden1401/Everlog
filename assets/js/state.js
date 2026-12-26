import { todayStr, currentMonthStr } from './utils.js';

export const appState = {
    user: null,
    settings: {
        display_name: '',
        timezone: 'UTC',
        accent_color: 'sage',
        week_start_day: 1,
        default_view: 'dashboard',
    },
    currentView: 'dashboard',
    currentDate: todayStr(),
    currentMonth: currentMonthStr(),
    currentYear: new Date().getFullYear(),
    review: { kind: 'weekly', key: null },   // which review the Review page shows
};
