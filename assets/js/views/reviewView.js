import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { renderTaskRow } from '../components/taskItem.js';
import { habitIconHtml, habitColor } from '../components/habitIcon.js';
import { MOODS } from '../components/mood.js';
import {
    addDays, addMonths, bujoSymbol, emptyHtml, escapeHtml, formatMonthTitle,
    formatTime, showToast, startLoading, todayStr,
} from '../utils.js';

function shortDay(d) {
    return new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

function card(title, inner, count = null) {
    return `<section class="journal-card review-card">
        <div class="journal-card-header"><h3 class="journal-card-title">${title}</h3>${count === null ? '' : `<span class="small text-muted-journal">${count}</span>`}</div>
        ${inner}
    </section>`;
}

export async function renderReviewView(container, navigate) {
    const kind = appState.review.kind === 'monthly' ? 'monthly' : 'weekly';
    const today = todayStr();
    const key = appState.review.key
        || (kind === 'monthly' ? today.slice(0, 7) : today);
    appState.review = { kind, key };
    startLoading(container, 'Gathering the period…');

    try {
        const r = await apiRequest('review.php', { params: { kind, key } });
        const reload = () => renderReviewView(container, navigate);
        const go = (k, v) => { appState.review = { kind: k, key: v }; reload(); };

        const periodLabel = kind === 'monthly'
            ? formatMonthTitle(r.key)
            : `${shortDay(r.from)} – ${shortDay(r.to)}`;
        const canNext = kind === 'monthly' ? r.key < today.slice(0, 7) : r.key < today;
        const moodAvg = r.moods.length ? r.moods.reduce((n, m) => n + m.mood, 0) / r.moods.length : null;
        const faceFor = (v) => (MOODS.find(m => m.v === Math.round(v)) || {}).face || '';

        container.innerHTML = `
            <div class="page-head">
                <div class="min-w-0">
                    <h2 class="page-title">${kind === 'monthly' ? 'Monthly review' : 'Weekly review'}</h2>
                    <div class="page-sub">${escapeHtml(periodLabel)}${r.log && r.log.status === 'done' ? ' · reviewed' : ''}</div>
                </div>
                <div class="date-nav date-nav-compact">
                    <button type="button" class="date-nav-btn" id="rvPrev" aria-label="Earlier"><i class="bi bi-chevron-left"></i></button>
                    <span class="date-nav-label is-static">${kind === 'monthly' ? 'Month' : 'Week'}</span>
                    <button type="button" class="date-nav-btn" id="rvNext" aria-label="Later" ${canNext ? '' : 'disabled'}><i class="bi bi-chevron-right"></i></button>
                </div>
            </div>
            <div class="tabs-row">
                <div class="quick-type-pills">
                    <button type="button" class="quick-type-pill ${kind === 'weekly' ? 'active' : ''}" data-rk="weekly">Weekly</button>
                    <button type="button" class="quick-type-pill ${kind === 'monthly' ? 'active' : ''}" data-rk="monthly">Monthly</button>
                </div>
            </div>

            <div class="stat-row">
                <div class="stat"><div class="stat-num">${r.tasks_done.count}</div><div class="stat-label">tasks done</div></div>
                <div class="stat"><div class="stat-num">${r.open_total}</div><div class="stat-label">still open</div></div>
                <div class="stat"><div class="stat-num">${r.events.length}</div><div class="stat-label">events</div></div>
                <div class="stat"><div class="stat-num">${moodAvg === null ? '–' : faceFor(moodAvg)}</div><div class="stat-label">mood</div></div>
            </div>

            <div id="rvOpen"></div>

            ${r.tasks_done.count ? card('What you finished', `<ul class="dash-list">${r.tasks_done.items.map(t =>
                `<li><span class="bujo-sym">×</span><span class="flex-grow-1">${escapeHtml(t.title)}</span><span class="text-muted-journal small">${escapeHtml(shortDay(t.done_on))}</span></li>`).join('')}</ul>`, r.tasks_done.count) : ''}

            ${r.events.length ? card('What happened', `<ul class="dash-list">${r.events.map(e =>
                `<li><span class="bujo-sym">${bujoSymbol('event')}</span><span class="flex-grow-1">${escapeHtml(e.title)}</span><span class="text-muted-journal small">${escapeHtml(shortDay(e.entry_date))}${e.entry_time ? ' · ' + escapeHtml(formatTime(e.entry_time)) : ''}</span></li>`).join('')}</ul>`) : ''}

            ${r.habits.length ? card('Habits', r.habits.map(h => `
                <div class="review-habit" style="--hc:${habitColor(h)}">
                    ${habitIconHtml(h, 'sm')}
                    <span class="flex-grow-1 min-w-0 text-truncate">${escapeHtml(h.name)}</span>
                    <span class="small text-muted-journal">${h.habit_type === 'reduce' ? `${h.done} clean${h.relapse ? ` · ${h.relapse} slip${h.relapse === 1 ? '' : 's'}` : ''}` : `${h.done} of ${r.days} days`}</span>
                </div>`).join('')) : ''}

            ${r.moods.length ? card('How the days felt', `<div class="review-moods">${r.moods.map(m =>
                `<span class="review-mood" title="${escapeHtml(shortDay(m.day))}">${faceFor(m.mood)}</span>`).join('')}</div>`) : ''}

            ${r.goals.length ? card(kind === 'monthly' ? 'Goals for the month' : 'Goals in play', r.goals.map(g => `
                <div class="review-goal">
                    <div class="d-flex justify-content-between small"><span class="text-truncate">${escapeHtml(g.title)}</span><span class="text-muted-journal">${g.progress_pct}%</span></div>
                    <div class="progress-journal"><div class="progress-journal-bar" style="width:${g.progress_pct}%"></div></div>
                </div>`).join('')) : ''}

            ${kind === 'monthly' ? card('Reflection', (r.reflection && Object.values(r.reflection).some(Boolean))
                ? `<div class="small mb-2">${['went_well', 'accomplished', 'next_focus'].filter(k => r.reflection[k]).map(k =>
                    `<div class="mb-1"><span class="text-muted-journal">${{ went_well: 'Went well', accomplished: 'Accomplished', next_focus: 'Next focus' }[k]}:</span> ${escapeHtml(r.reflection[k])}</div>`).join('')}</div>`
                : '<div class="small text-muted-journal mb-2">Nothing written for this month yet.</div>'
                + '') + `<button type="button" class="btn btn-sm btn-ghost-journal" id="rvReflect"><i class="bi bi-pencil me-1"></i>${r.reflection ? 'Open the reflection' : 'Write the reflection'}</button>` : ''}

            <section class="journal-card review-card">
                <div class="journal-card-header"><h3 class="journal-card-title">A line to remember it by</h3></div>
                <textarea id="rvNote" class="form-control journal-input mb-3" rows="2" maxlength="2000" placeholder="${kind === 'monthly' ? 'How would you sum up the month?' : 'How would you sum up the week?'}">${escapeHtml((r.log && r.log.note) || '')}</textarea>
                <button type="button" class="btn btn-accent w-100" id="rvFinish">${r.log && r.log.status === 'done' ? 'Update review' : 'Finish review'}</button>
            </section>`;

        // Still open: the heart of the review, each row with its usual menu (migrate, cancel, reschedule…)
        const openEl = document.getElementById('rvOpen');
        const openCard = document.createElement('section');
        openCard.className = 'journal-card review-card';
        openCard.innerHTML = `<div class="journal-card-header"><h3 class="journal-card-title">Still open</h3><span class="small text-muted-journal">${r.open_total}</span></div>
            <div class="small text-muted-journal mb-2">${r.open_total ? 'For each one: finish it, move it (the arrow), or cancel it from its menu.' : ''}</div><div class="rv-open-body"></div>`;
        const body = openCard.querySelector('.rv-open-body');
        if (!r.open_tasks.length) body.innerHTML = emptyHtml('Nothing left open. A clear slate.');
        r.open_tasks.forEach(t => body.appendChild(renderTaskRow(t, { onRefresh: reload })));
        if (r.open_total > r.open_tasks.length) {
            body.insertAdjacentHTML('beforeend', `<div class="small text-muted-journal mt-2">Showing ${r.open_tasks.length} of ${r.open_total}. Finish some and the rest will appear. The Still open page lists everything.</div>`);
        }
        openEl.appendChild(openCard);

        const step = (dir) => kind === 'monthly'
            ? addMonths(r.key, dir)
            : addDays(r.key, dir * 7);
        document.getElementById('rvPrev').addEventListener('click', () => go(kind, step(-1)));
        document.getElementById('rvNext').addEventListener('click', () => {
            const nxt = step(1);
            go(kind, kind === 'monthly' ? (nxt > today.slice(0, 7) ? today.slice(0, 7) : nxt) : (nxt > today ? today : nxt));
        });
        container.querySelectorAll('[data-rk]').forEach(b => b.addEventListener('click', () => {
            go(b.dataset.rk, b.dataset.rk === 'monthly' ? today.slice(0, 7) : today);
        }));
        document.getElementById('rvReflect')?.addEventListener('click', () => {
            appState.currentMonth = r.key;
            navigate('monthly');
        });
        document.getElementById('rvFinish').addEventListener('click', async () => {
            try {
                await apiRequest('review.php', { method: 'POST', body: { action: 'finish', kind, key: r.key, status: 'done', note: document.getElementById('rvNote').value.trim() } });
                showToast('Review saved. Fresh start.');
                navigate('dashboard');
            } catch (err) {
                showToast(err.message, true);
            }
        });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
