/** Appearance: 'dark', 'paper' or 'auto' (follows the device). Stored on this device only. */
const KEY = 'everlog.theme';

export function getThemePref() {
    try { return localStorage.getItem(KEY) || 'dark'; } catch { return 'dark'; }
}

export function applyTheme(pref = getThemePref()) {
    let theme = pref;
    if (pref === 'auto') {
        theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'paper' : 'dark';
    }
    document.body.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-bs-theme', theme === 'paper' ? 'light' : 'dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'paper' ? '#f4efe4' : '#0c0d10');
}

export function setThemePref(pref) {
    try { localStorage.setItem(KEY, pref); } catch { /* storage unavailable */ }
    applyTheme(pref);
}
