import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { escapeHtml, formatDisplayDate, formatRange, formatMonthTitle } from '../utils.js';
import { openGoalDetailModal } from '../views/goalsView.js';
import { setThoughtsQuery } from '../views/thoughtsView.js';

let navigateFn = null;
let overlay = null;
let timer = null;
let seq = 0;

export function initSearch(navigate) {
    navigateFn = navigate;
    const btn = document.getElementById('searchBtn');
    if (btn) btn.addEventListener('click', () => openSearch());
    document.addEventListener('keydown', (e) => {
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || '')) || e.target.isContentEditable;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            openSearch();
        } else if (e.key === '/' && !typing && !document.querySelector('.modal.show')) {
            e.preventDefault();
            openSearch();
        }
    });
}

function ensureOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.className = 'search-overlay d-none';
    overlay.innerHTML = `
        <div class="search-panel" role="dialog" aria-label="Search">
            <div class="search-bar">
                <i class="bi bi-search"></i>
                <input type="search" id="searchInput" placeholder="Search everything — or try #tag" autocomplete="off" aria-label="Search">
                <button type="button" class="icon-btn" id="searchClose" aria-label="Close search"><i class="bi bi-x-lg"></i></button>
            </div>
            <div class="search-results" id="searchResults"></div>
        </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeSearch(); });
    overlay.querySelector('#searchClose').addEventListener('click', closeSearch);
    overlay.querySelector('#searchInput').addEventListener('input', (e) => {
        clearTimeout(timer);
        timer = setTimeout(() => runSearch(e.target.value), 220);
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !overlay.classList.contains('d-none')) closeSearch();
    });
    return overlay;
}

export function openSearch(prefill = '') {
    const el = ensureOverlay();
    const modal = document.querySelector('.modal.show');
    if (modal && window.bootstrap) bootstrap.Modal.getInstance(modal)?.hide();
    el.classList.remove('d-none');
    const input = el.querySelector('#searchInput');
    input.value = prefill;
    input.focus();
    if (prefill) runSearch(prefill); else renderHint();
}

function closeSearch() {
    if (overlay) overlay.classList.add('d-none');
}

function renderHint() {
    overlay.querySelector('#searchResults').innerHTML =
        `<div class="search-hint">Search tasks, events, notes, thoughts, goals and habits.<br>Write <span class="tag-pill">#tag</span> anywhere in your text, then search it here.</div>`;
}

async function runSearch(q) {
    q = q.trim();
    const box = overlay.querySelector('#searchResults');
    if (q.length < 2) { renderHint(); return; }
    const mine = ++seq;
    box.innerHTML = `<div class="search-hint">Searching…</div>`;
    try {
        const res = await apiRequest('search.php', { params: { q } });
        if (mine !== seq) return;
        renderResults(res, box);
    } catch (err) {
        if (mine === seq) box.innerHTML = `<div class="alert-journal m-3">${escapeHtml(err.message)}</div>`;
    }
}

function group(title, rows) {
    return rows.length ? `<div class="search-group"><div class="search-group-title">${escapeHtml(title)}</div>${rows.join('')}</div>` : '';
}

function row(kind, id, sym, title, meta) {
    return `<button type="button" class="search-row" data-kind="${kind}" data-id="${id}">
        <span class="bujo-sym">${sym}</span>
        <span class="search-row-main"><span class="search-row-title">${escapeHtml(title)}</span>${meta ? `<span class="search-row-meta">${escapeHtml(meta)}</span>` : ''}</span>
    </button>`;
}

function renderResults(res, box) {
    const parts = [
        group('Tasks', res.tasks.map(t => row('task', t.id, t.status === 'completed' ? '×' : '•', t.title,
            t.origin_date ? formatDisplayDate(t.origin_date) : (t.due_date ? formatDisplayDate(t.due_date) : (t.origin_month ? formatMonthTitle(t.origin_month) : ''))))),
        group('Events & notes', res.entries.map(e => row('entry', e.id, e.entry_type === 'event' ? '○' : '–', e.title,
            e.entry_date ? formatRange(e.entry_date, e.end_date) : formatMonthTitle(e.entry_month)))),
        group('Thoughts', res.thoughts.map(t => row('thought', t.id, '💡', t.title || t.content, t.title ? t.content : ''))),
        group('Goals', res.goals.map(g => row('goal', g.id, '◎', g.title, `${g.progress_pct}% · ${g.status.replace('_', ' ')}`))),
        group('Habits', res.habits.map(h => row('habit', h.id, '✓', h.name, h.status))),
    ].join('');
    box.innerHTML = parts || `<div class="search-hint">Nothing found for “${escapeHtml(res.query)}”.</div>`;

    const lookup = {
        task: res.tasks, entry: res.entries, thought: res.thoughts, goal: res.goals, habit: res.habits,
    };
    box.querySelectorAll('.search-row').forEach(btn => {
        btn.addEventListener('click', () => {
            const item = lookup[btn.dataset.kind].find(x => String(x.id) === btn.dataset.id);
            closeSearch();
            goTo(btn.dataset.kind, item, res.query);
        });
    });
}

function goTo(kind, item, query) {
    const go = navigateFn;
    if (kind === 'task') {
        const date = item.origin_date || item.due_date;
        if (date) { appState.currentDate = date; appState.currentMonth = date.slice(0, 7); go('daily'); }
        else { appState.currentMonth = item.origin_month || appState.currentMonth; go('monthly'); }
    } else if (kind === 'entry') {
        if (item.scope === 'future_log') { appState.currentYear = Number((item.entry_date || item.entry_month).slice(0, 4)); go('future'); }
        else if (item.scope === 'daily' && item.entry_date) { appState.currentDate = item.entry_date; appState.currentMonth = item.entry_date.slice(0, 7); go('daily'); }
        else { appState.currentMonth = item.entry_month; go('monthly'); }
    } else if (kind === 'thought') {
        setThoughtsQuery(query.startsWith('#') ? '' : query);
        go('thoughts');
    } else if (kind === 'goal') {
        go('goals');
        openGoalDetailModal(item.id, () => go('goals'));
    } else if (kind === 'habit') {
        go('habits');
    }
}
