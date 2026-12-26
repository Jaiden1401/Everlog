import { apiRequest } from '../api.js';
import { softDelete } from '../components/actions.js';
import { openQuickAdd } from '../components/quickAdd.js';
import { setInboxBadge } from '../components/navigation.js';
import { escapeHtml, emptyHtml, showToast, startLoading, todayStr } from '../utils.js';

function firstLine(text, max = 500) {
    const line = (text || '').split('\n').find(l => l.trim()) || '';
    return line.trim().slice(0, max);
}

export async function renderInboxView(container) {
    startLoading(container, 'Opening your inbox...');
    try {
        const res = await apiRequest('thoughts.php', { params: { inbox: 1 } });
        const items = res.thoughts || [];
        const reload = () => renderInboxView(container);
        setInboxBadge(items.length);

        container.innerHTML = `
            <div class="mb-3">
                <h2 class="page-title">Inbox</h2>
                <div class="page-sub">Anything you jotted down quickly lands here. File it, or keep it as a note.</div>
            </div>
            <div id="inboxList"></div>`;

        const list = document.getElementById('inboxList');
        if (items.length === 0) {
            list.innerHTML = `<div class="journal-card">${emptyHtml('Inbox zero. Everything is filed.')}</div>`;
            return;
        }

        const markDone = (id) => apiRequest('thoughts.php', { method: 'POST', body: { action: 'process', id, processed: 1 } });

        items.forEach(t => {
            const card = document.createElement('div');
            card.className = 'journal-card inbox-card';
            card.innerHTML = `
                ${t.title ? `<div class="fw-semibold mb-1">${escapeHtml(t.title)}</div>` : ''}
                <div class="inbox-text">${escapeHtml(t.content)}</div>
                ${(t.tags || []).length ? `<div class="mt-1">${t.tags.map(g => `<span class="tag-pill me-1">#${escapeHtml(g)}</span>`).join('')}</div>` : ''}
                <div class="inbox-actions">
                    <button type="button" class="btn btn-sm btn-accent" data-act="today"><i class="bi bi-dot"></i>Task today</button>
                    <button type="button" class="btn btn-sm btn-ghost-journal" data-act="month">Task this month</button>
                    <button type="button" class="btn btn-sm btn-ghost-journal" data-act="event"><i class="bi bi-circle me-1"></i>Event…</button>
                    <button type="button" class="btn btn-sm btn-ghost-journal" data-act="goal"><i class="bi bi-bullseye me-1"></i>Goal…</button>
                    <button type="button" class="btn btn-sm btn-ghost-journal" data-act="keep"><i class="bi bi-check2 me-1"></i>Keep as note</button>
                    <button type="button" class="btn btn-sm btn-ghost-journal text-danger-journal" data-act="delete"><i class="bi bi-trash3"></i></button>
                </div>`;
            card.querySelectorAll('[data-act]').forEach(btn => {
                btn.addEventListener('click', async () => {
                    const act = btn.dataset.act;
                    try {
                        if (act === 'delete') {
                            softDelete('thought', t.id, t.title || firstLine(t.content, 60), reload);
                            return;
                        }
                        if (act === 'event' || act === 'goal') {
                            // Opens the usual form with the thought as the title; the thought is filed once that is saved.
                            openQuickAdd(act, { title: t.title || firstLine(t.content), onSaved: async () => { await markDone(t.id); } });
                            return;
                        }
                        if (act === 'today' || act === 'month') {
                            const today = todayStr();
                            const title = t.title || firstLine(t.content);
                            const rest = t.title ? t.content : (t.content || '').split('\n').slice(1).join('\n').trim();
                            await apiRequest('tasks.php', {
                                method: 'POST',
                                body: act === 'today'
                                    ? { action: 'create', title, notes: rest, priority: 'medium', origin_type: 'daily', origin_date: today, origin_month: today.slice(0, 7) }
                                    : { action: 'create', title, notes: rest, priority: 'medium', origin_type: 'monthly', origin_date: null, origin_month: today.slice(0, 7) },
                            });
                            showToast(act === 'today' ? 'Filed as a task for today' : 'Filed on this month\'s list');
                        } else {
                            showToast('Kept as a note');
                        }
                        await markDone(t.id);
                        reload();
                    } catch (err) {
                        showToast(err.message, true);
                    }
                });
            });
            list.appendChild(card);
        });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
