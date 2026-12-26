import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { bujoSymbol, escapeHtml, emptyHtml, formatMonthTitle, formatRange, startLoading, todayStr } from '../utils.js';
import { habitIconHtml, habitColor } from '../components/habitIcon.js';
import { yearGridHtml } from '../components/yearGrid.js';
import { MOODS } from '../components/mood.js';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mShort = (m) => MONTH_SHORT[Number(m.slice(5, 7)) - 1];

function bars(series, valueKey = 'pct', max = 100, height = 56) {
    return `<div class="trend-bars" style="height:${height}px">${series.map(p => {
        const v = p[valueKey];
        const has = v !== null && v !== undefined;
        const pct = has ? Math.min(100, (v / max) * 100) : 0;
        return `<div class="trend-col" title="${escapeHtml(formatMonthTitle(p.month))}: ${has ? v + (valueKey === 'pct' ? '%' : '') : 'no data'}">
            <div class="trend-bar"><div class="trend-fill ${has ? '' : 'is-empty'}" style="height:${has ? Math.max(3, pct) : 0}%"></div></div>
            <div class="trend-label">${mShort(p.month)}</div></div>`;
    }).join('')}</div>`;
}

function barChart(series) {
    const max = Math.max(1, ...series.map(p => p.v));
    return `<div class="bar-chart">${series.map(p => `
        <div class="bar-col" title="${escapeHtml(formatMonthTitle(p.month))}: ${p.v}">
            <span class="bar-val">${p.v || ''}</span>
            <div class="bar-track"><div class="bar-fill" style="height:${p.v ? Math.max(4, (p.v / max) * 100) : 0}%"></div></div>
            <span class="bar-label">${mShort(p.month)}</span>
        </div>`).join('')}</div>`;
}

function sparkline(series) {
    if (series.length < 2) return '';
    const w = 220, h = 40, pad = 3;
    const t0 = new Date(series[0].d).getTime();
    const span = Math.max(1, new Date(series[series.length - 1].d).getTime() - t0);
    const pts = series.map(p => {
        const x = pad + ((new Date(p.d).getTime() - t0) / span) * (w - pad * 2);
        const y = h - pad - (Number(p.pct) / 100) * (h - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    return `<svg class="sparkline" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

let yearShown = null;

/** Every day of a year that has an event or significant note, with the day's highlight (as on the monthly page). */
function yearDaysHtml(y) {
    const days = new Map(); // 'YYYY-MM-DD' -> events
    const ys = `${y.year}-01-01`, ye = `${y.year}-12-31`;
    y.events.forEach(ev => {
        let cur = new Date((ev.entry_date < ys ? ys : ev.entry_date) + 'T12:00:00');
        const endStr = (ev.end_date && ev.end_date > ev.entry_date ? ev.end_date : ev.entry_date);
        const last = new Date((endStr > ye ? ye : endStr) + 'T12:00:00');
        for (let n = 0; cur <= last && n < 400; n++) {
            const k = cur.toISOString().slice(0, 10);
            if (!days.has(k)) days.set(k, []);
            days.get(k).push(ev);
            cur.setDate(cur.getDate() + 1);
        }
    });
    if (!days.size) return emptyHtml(`No events or highlights recorded in ${y.year}.`);

    const pick = (dStr, evs) => {
        const chosen = evs.find(ev => Number(ev.id) === Number(y.headlines[dStr]));
        if (chosen) return chosen;
        return [...evs].sort((a, b) =>
            (a.cancelled_at ? 1 : 0) - (b.cancelled_at ? 1 : 0)
            || (a.entry_type === 'event' ? 0 : 1) - (b.entry_type === 'event' ? 0 : 1)
            || (a.entry_date === dStr ? 0 : 1) - (b.entry_date === dStr ? 0 : 1)
            || a.id - b.id)[0];
    };

    const today = todayStr();
    let html = '', lastMonth = '';
    [...days.keys()].sort().forEach(dStr => {
        const evs = days.get(dStr);
        const h = pick(dStr, evs);
        const m = dStr.slice(0, 7);
        if (m !== lastMonth) {
            lastMonth = m;
            html += `<div class="year-month-head">${escapeHtml(formatMonthTitle(m))}</div>`;
        }
        const wd = new Date(dStr + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2);
        html += `<div class="month-day-row year-day-row ${dStr === today ? 'is-today' : ''}" data-open-date="${dStr}">
            <div class="month-day-num">${dStr.slice(8)} <span class="month-day-wd">${wd}</span></div>
            <div class="small min-w-0 text-truncate">
                <span class="me-1">${h.cancelled_at ? '⊘' : bujoSymbol(h.entry_type)}</span><span class="${h.cancelled_at ? 'ev-cancelled' : ''}">${escapeHtml(h.title)}</span>${h.end_date ? ` <span class="range-chip">${escapeHtml(formatRange(h.entry_date, h.end_date))}</span>` : ''}${evs.length > 1 ? ` <span class="tag-pill ms-1">+${evs.length - 1}</span>` : ''}
            </div>
        </div>`;
    });
    return html;
}

export async function renderProgressView(container, navigate) {
    if (!yearShown) yearShown = Number(todayStr().slice(0, 4));
    startLoading(container, 'Gathering your progress...');
    try {
        const d = await apiRequest('progress.php');
        const c = d.goals.counts;
        const totalTasks = d.activity.reduce((n, a) => n + a.tasks_done, 0);
        const totalThoughts = d.activity.reduce((n, a) => n + a.thoughts, 0);

        container.innerHTML = `
            <div class="mb-3">
                <h2 class="page-title">Progress</h2>
                <div class="page-sub">How far you've come over the last 12 months</div>
            </div>

            <div class="journal-card" id="yearCard">
                <div class="d-flex align-items-center justify-content-between gap-2 mb-2">
                    <h3 class="journal-card-title mb-0">Your year, day by day</h3>
                    <div class="date-nav date-nav-compact">
                        <button type="button" class="date-nav-btn" id="yearPrev" aria-label="Previous year"><i class="bi bi-chevron-left"></i></button>
                        <span class="date-nav-label is-static" id="yearLabel">${yearShown}</span>
                        <button type="button" class="date-nav-btn" id="yearNext" aria-label="Next year"><i class="bi bi-chevron-right"></i></button>
                    </div>
                </div>
                <div id="yearDays">${emptyHtml('Loading…')}</div>
            </div>

            <div class="journal-card" id="monthsCard">
                <h3 class="journal-card-title mb-2">Month by month</h3>
                <div class="small text-muted-journal mb-2">Jump to any month, or open a past reflection.</div>
                <div class="mb-3"><input type="month" id="jumpMonth" class="form-control journal-input" value="${todayStr().slice(0, 7)}" aria-label="Go to a month"></div>
                <div id="reflectList"></div>
            </div>

            <div class="journal-card" id="moodCard">
                <h3 class="journal-card-title mb-1">How the days felt <span class="page-sub" id="moodSub"></span></h3>
                <div id="moodGrid"></div>
                <div class="ygrid-legend">${MOODS.map(m => `<span><i class="m${m.v}" style="background:var(--mc${m.v})"></i>${m.face} ${m.label}</span>`).join('')}</div>
            </div>

            <div class="stat-row">
                <div class="stat"><div class="stat-num">${totalTasks}</div><div class="stat-label">tasks done</div></div>
                <div class="stat"><div class="stat-num">${c.completed}</div><div class="stat-label">goals completed</div></div>
                <div class="stat"><div class="stat-num">${c.in_progress + c.not_started}</div><div class="stat-label">goals in play</div></div>
                <div class="stat"><div class="stat-num">${totalThoughts}</div><div class="stat-label">thoughts captured</div></div>
            </div>

            <div class="journal-card">
                <h3 class="journal-card-title mb-3">Habits <span class="page-sub">· share of days done each month</span></h3>
                ${d.habits.length ? d.habits.map(h => `
                    <div class="progress-habit" style="--hc:${habitColor(h)}">
                        <div class="progress-habit-head">
                            ${habitIconHtml(h, 'sm')}
                            <span class="progress-habit-name">${escapeHtml(h.name)}</span>
                            ${h.status !== 'active' ? `<span class="tag-pill">${escapeHtml(h.status)}</span>` : ''}
                            <span class="progress-habit-total">${h.totals.completed} done</span>
                        </div>
                        <div class="heat-strip">${h.series.map(p => `
                            <div class="heat-cell" title="${escapeHtml(formatMonthTitle(p.month))}: ${p.pct === null ? 'no data' : p.pct + '%'}">
                                <div class="heat-box ${p.pct === null ? 'is-empty' : ''}" style="--v:${p.pct === null ? 0 : Math.max(8, p.pct)}">${p.pct === null ? '' : p.pct}</div>
                                <div class="heat-label">${mShort(p.month)}</div>
                            </div>`).join('')}</div>
                    </div>`).join('') : emptyHtml('No habits yet.')}
            </div>

            <div class="journal-card">
                <h3 class="journal-card-title mb-3">Goals in progress</h3>
                ${d.goals.active.length ? d.goals.active.map(g => `
                    <div class="progress-goal">
                        <div class="progress-goal-head">
                            <span class="progress-goal-title">${escapeHtml(g.title)}${g.habit ? ` <span class="tag-pill"><i class="bi bi-arrow-repeat me-1"></i>${escapeHtml(g.habit)}</span>` : ''}</span>
                            <span class="progress-goal-pct">${g.progress_pct}%</span>
                        </div>
                        <div class="progress-journal mb-1"><div class="progress-journal-bar" style="width:${g.progress_pct}%"></div></div>
                        ${!g.habit ? sparkline(g.series) : ''}
                    </div>`).join('') : emptyHtml('No goals in progress.')}
            </div>

            ${d.goals.completed.length ? `
            <div class="journal-card">
                <h3 class="journal-card-title mb-3">Completed goals</h3>
                ${d.goals.completed.map(g => `
                    <div class="d-flex justify-content-between small py-1 border-bottom-journal">
                        <span><i class="bi bi-check2-circle me-1 text-accent"></i>${escapeHtml(g.title)}</span>
                        <span class="text-muted-journal">${escapeHtml((g.completed_at || '').slice(0, 10))}</span>
                    </div>`).join('')}
            </div>` : ''}

            <div class="journal-card">
                <h3 class="journal-card-title mb-3">Tasks completed</h3>
                ${barChart(d.activity.map(a => ({ month: a.month, v: a.tasks_done })))}
            </div>`;
        const loadYear = async () => {
            document.getElementById('yearLabel').textContent = yearShown;
            const box = document.getElementById('yearDays');
            try {
                const y = await apiRequest('progress.php', { params: { action: 'year', year: yearShown } });
                if (!document.getElementById('yearDays')) return;
                box.innerHTML = yearDaysHtml(y);
                const moods = y.moods || {};
                const logged = Object.keys(moods).length;
                const good = Object.values(moods).filter(m => m.mood >= 4).length;
                document.getElementById('moodSub').textContent = logged ? `· ${yearShown}: ${good} good day${good === 1 ? '' : 's'} of ${logged} logged` : `· ${yearShown}`;
                document.getElementById('moodGrid').innerHTML = logged
                    ? yearGridHtml(yearShown, (d) => moods[d] ? { cls: 'm' + moods[d].mood, title: `${d}: ${MOODS[moods[d].mood - 1].label}${moods[d].note ? ' – ' + moods[d].note : ''}` } : null)
                    : '<div class="small text-muted-journal">Tap a face on any day to start. It will show here.</div>';
                box.querySelectorAll('[data-open-date]').forEach(row => row.addEventListener('click', () => {
                    appState.currentDate = row.dataset.openDate;
                    navigate('daily');
                }));
            } catch (err) {
                box.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
            }
        };
        document.getElementById('jumpMonth').addEventListener('change', (e) => {
            if (!e.target.value) return;
            appState.currentMonth = e.target.value;
            navigate('monthly');
        });
        apiRequest('progress.php', { params: { action: 'reflections' } }).then(res => {
            const list = document.getElementById('reflectList');
            if (!list) return;
            const months = res.months || [];
            if (!months.length) { list.innerHTML = '<div class="small text-muted-journal">No reflections written yet. Close a month and write one on its page.</div>'; return; }
            const LABEL = { went_well: 'Went well', didnt_go_well: "Didn't go well", accomplished: 'Accomplished', learned: 'Learned', next_focus: 'Next focus' };
            list.innerHTML = months.map(m => {
                const first = ['accomplished', 'went_well', 'learned', 'next_focus', 'didnt_go_well'].map(k => m[k]).find(Boolean) || '';
                return `<details class="reflect-item">
                    <summary><span class="reflect-month">${escapeHtml(formatMonthTitle(m.month))}</span><div class="reflect-preview">${escapeHtml(first)}</div></summary>
                    <div class="reflect-body">
                        ${Object.keys(LABEL).filter(k => m[k]).map(k => `<div class="rf-k">${LABEL[k]}</div><div>${escapeHtml(m[k])}</div>`).join('')}
                        <button type="button" class="btn btn-sm btn-ghost-journal mt-3" data-open-month="${m.month}">Open ${escapeHtml(formatMonthTitle(m.month))}</button>
                    </div>
                </details>`;
            }).join('');
            list.querySelectorAll('[data-open-month]').forEach(b => b.addEventListener('click', () => {
                appState.currentMonth = b.dataset.openMonth;
                navigate('monthly');
            }));
        }).catch(() => {});

        document.getElementById('yearPrev').addEventListener('click', () => { yearShown--; loadYear(); });
        document.getElementById('yearNext').addEventListener('click', () => { yearShown++; loadYear(); });
        loadYear();
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
