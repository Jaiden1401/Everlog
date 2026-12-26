import { apiRequest } from '../api.js';
import { escapeHtml, emptyHtml, formatMonthTitle, startLoading } from '../utils.js';
import { habitIconHtml, habitColor } from '../components/habitIcon.js';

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

export async function renderProgressView(container) {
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
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
