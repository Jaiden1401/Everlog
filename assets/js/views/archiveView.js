import { apiRequest } from '../api.js';
import { appState } from '../state.js';
import { escapeHtml, formatMonthTitle, loadingHtml, emptyHtml, startLoading } from '../utils.js';

export async function renderArchiveView(container, navigate) {
    startLoading(container, 'Loading journal archive...');

    try {
        const data = await apiRequest('archive.php');
        const years = data.years || {};

        container.innerHTML = `
            <div class="mb-3">
                <h2 class="h5 fw-semibold mb-0">Journal Archive</h2>
                <div class="small text-muted-journal">Browse past years, months, goals, and search your history</div>
            </div>

            <div class="journal-card">
                <form id="archiveSearchForm" class="d-flex gap-2">
                    <input type="search" id="archiveSearchInput" class="form-control form-control-sm journal-input" placeholder="Search tasks, events, notes, goals, thoughts...">
                    <button type="submit" class="btn btn-sm btn-accent">Search</button>
                </form>
                <div id="archiveSearchResults" class="mt-3 d-none"></div>
            </div>

            <div id="archiveYearsList"></div>
        `;

        document.getElementById('archiveSearchForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const q = document.getElementById('archiveSearchInput').value.trim();
            const resEl = document.getElementById('archiveSearchResults');
            if (!q) {
                resEl.classList.add('d-none');
                return;
            }
            resEl.classList.remove('d-none');
            resEl.innerHTML = loadingHtml('Searching...');

            try {
                const sRes = await apiRequest('archive.php', { params: { q } });
                const r = sRes.results;
                const total = r.tasks.length + r.entries.length + r.goals.length + r.thoughts.length;
                if (total === 0) {
                    resEl.innerHTML = emptyHtml('No matching records found.');
                    return;
                }
                resEl.innerHTML = `
                    ${r.tasks.length ? `<div class="small fw-semibold text-muted-journal mt-2">Tasks (${r.tasks.length})</div>` +
                        r.tasks.map(t => `<div class="py-1 small border-bottom-journal">${t.status === 'completed' ? '×' : '•'} ${escapeHtml(t.title)} <span class="text-muted-journal">(${escapeHtml(t.origin_date || t.origin_month || '')})</span></div>`).join('') : ''}
                    ${r.entries.length ? `<div class="small fw-semibold text-muted-journal mt-2">Journal Entries (${r.entries.length})</div>` +
                        r.entries.map(ev => `<div class="py-1 small border-bottom-journal">${ev.entry_type === 'event' ? '○' : '–'} ${escapeHtml(ev.title)} <span class="text-muted-journal">(${escapeHtml(ev.entry_date || ev.entry_month)})</span></div>`).join('') : ''}
                    ${r.goals.length ? `<div class="small fw-semibold text-muted-journal mt-2">Goals (${r.goals.length})</div>` +
                        r.goals.map(g => `<div class="py-1 small border-bottom-journal">${escapeHtml(g.title)} <span class="text-muted-journal">(${escapeHtml(g.status)})</span></div>`).join('') : ''}
                    ${r.thoughts.length ? `<div class="small fw-semibold text-muted-journal mt-2">Thoughts (${r.thoughts.length})</div>` +
                        r.thoughts.map(th => `<div class="py-1 small border-bottom-journal">${escapeHtml(th.title || th.content.slice(0, 80))}</div>`).join('') : ''}
                `;
            } catch (err) {
                resEl.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
            }
        });

        const yearsEl = document.getElementById('archiveYearsList');
        const yearKeys = Object.keys(years).sort((a, b) => Number(b) - Number(a));
        if (yearKeys.length === 0) {
            yearsEl.innerHTML = `<div class="journal-card">${emptyHtml('Your archive will grow as you record days, months, and goals.')}</div>`;
            return;
        }

        yearKeys.forEach(yr => {
            const months = years[yr] || [];
            const card = document.createElement('div');
            card.className = 'journal-card';
            card.innerHTML = `
                <div class="d-flex justify-content-between align-items-center mb-2">
                    <h3 class="journal-card-title">${yr}</h3>
                    <button type="button" class="btn btn-sm btn-ghost-journal btn-yr-goals" data-yr="${yr}">Annual Goals</button>
                </div>
                <div class="d-flex flex-wrap gap-2">
                    ${months.map(m => `
                        <button type="button" class="btn btn-sm btn-ghost-journal btn-open-month" data-month="${m}">
                            ${escapeHtml(formatMonthTitle(m).split(' ')[0])}
                        </button>
                    `).join('') || '<span class="small text-muted-journal">No monthly entries yet.</span>'}
                </div>
            `;

            card.querySelector('.btn-yr-goals').addEventListener('click', () => {
                appState.currentYear = Number(yr);
                navigate('goals');
            });

            card.querySelectorAll('.btn-open-month').forEach(btn => {
                btn.addEventListener('click', () => {
                    appState.currentMonth = btn.dataset.month;
                    navigate('monthly');
                });
            });

            yearsEl.appendChild(card);
        });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
