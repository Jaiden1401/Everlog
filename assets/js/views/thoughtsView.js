import { apiRequest } from '../api.js';
import { escapeHtml, loadingHtml, emptyHtml, showToast } from '../utils.js';

let searchQuery = '';
let activeTag = '';
let pinnedOnly = false;

export async function renderThoughtsView(container) {
    container.innerHTML = loadingHtml('Loading thoughts...');

    try {
        const data = await apiRequest('thoughts.php', {
            params: {
                q: searchQuery || undefined,
                tag: activeTag || undefined,
                pinned: pinnedOnly ? '1' : undefined,
            },
        });

        const thoughts = data.thoughts || [];
        const tags = data.tags || [];
        const reload = () => renderThoughtsView(container);

        container.innerHTML = `
            <div class="mb-3">
                <h2 class="h5 fw-semibold mb-0">Quick Thoughts</h2>
                <div class="small text-muted-journal">Capture ideas, lessons, and things you want to remember</div>
            </div>

            <!-- Simple Quick Capture -->
            <div class="journal-card">
                <form id="thoughtCaptureForm">
                    <div class="mb-2">
                        <textarea id="tcContent" class="form-control journal-input" rows="2" placeholder="Write a thought..." required></textarea>
                    </div>
                    <div class="row g-2 align-items-center">
                        <div class="col-12 col-sm-4">
                            <input type="text" id="tcTitle" class="form-control form-control-sm journal-input" placeholder="Title (optional)">
                        </div>
                        <div class="col-12 col-sm-4">
                            <input type="text" id="tcTags" class="form-control form-control-sm journal-input" placeholder="Tags, comma-separated">
                        </div>
                        <div class="col-auto ms-auto">
                            <button type="submit" class="btn btn-sm btn-accent">Capture</button>
                        </div>
                    </div>
                </form>
            </div>

            <!-- Search & Filters -->
            <div class="d-flex flex-wrap gap-2 align-items-center mb-3">
                <input type="search" id="thoughtSearchInput" class="form-control form-control-sm journal-input" style="max-width:240px;" placeholder="Search thoughts..." value="${escapeHtml(searchQuery)}">
                <button type="button" class="btn btn-sm ${pinnedOnly ? 'btn-accent' : 'btn-ghost-journal'}" id="filterPinnedBtn">
                    <i class="bi bi-pin-angle me-1"></i>Favourites
                </button>
                ${activeTag ? `<button type="button" class="btn btn-sm btn-ghost-journal" id="clearTagBtn">Tag: #${escapeHtml(activeTag)} ×</button>` : ''}
            </div>

            ${tags.length > 0 ? `
                <div class="d-flex flex-wrap gap-1 mb-3">
                    ${tags.map(tg => `<button type="button" class="btn btn-sm tag-pill border-0 tag-filter-btn" data-tag="${escapeHtml(tg.name)}">#${escapeHtml(tg.name)}</button>`).join('')}
                </div>
            ` : ''}

            <div id="thoughtsList"></div>
        `;

        document.getElementById('thoughtCaptureForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const rawTags = document.getElementById('tcTags').value
                .split(',')
                .map(s => s.trim())
                .filter(Boolean);
            try {
                await apiRequest('thoughts.php', {
                    method: 'POST',
                    body: {
                        action: 'create',
                        title: document.getElementById('tcTitle').value.trim(),
                        content: document.getElementById('tcContent').value.trim(),
                        tags: rawTags,
                    },
                });
                showToast('Thought captured');
                reload();
            } catch (err) {
                showToast(err.message, true);
            }
        });

        let searchTimer = null;
        document.getElementById('thoughtSearchInput').addEventListener('input', (e) => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => {
                searchQuery = e.target.value;
                reload();
            }, 300);
        });

        document.getElementById('filterPinnedBtn').addEventListener('click', () => {
            pinnedOnly = !pinnedOnly;
            reload();
        });

        const clearTagBtn = document.getElementById('clearTagBtn');
        if (clearTagBtn) {
            clearTagBtn.addEventListener('click', () => {
                activeTag = '';
                reload();
            });
        }

        container.querySelectorAll('.tag-filter-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                activeTag = activeTag === btn.dataset.tag ? '' : btn.dataset.tag;
                reload();
            });
        });

        const listEl = document.getElementById('thoughtsList');
        if (thoughts.length === 0) {
            listEl.innerHTML = `<div class="journal-card">${emptyHtml('No thoughts found.')}</div>`;
            return;
        }

        thoughts.forEach(t => {
            const card = document.createElement('div');
            card.className = 'journal-card';
            card.innerHTML = `
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <div class="flex-grow-1">
                        ${t.title ? `<div class="fw-semibold mb-1">${escapeHtml(t.title)}</div>` : ''}
                        <div class="small" style="white-space: pre-wrap;">${escapeHtml(t.content)}</div>
                        <div class="d-flex flex-wrap align-items-center gap-2 mt-2">
                            <span class="text-muted-journal" style="font-size:0.75rem;">${escapeHtml((t.captured_at || '').slice(0, 16))}</span>
                            ${(t.tags || []).map(tg => `<span class="tag-pill">#${escapeHtml(tg)}</span>`).join('')}
                        </div>
                    </div>
                    <div class="d-flex gap-1">
                        <button type="button" class="icon-btn btn-pin-thought" title="${t.is_pinned ? 'Unpin' : 'Pin'}">
                            <i class="bi ${t.is_pinned ? 'bi-pin-angle-fill text-warning' : 'bi-pin-angle'}"></i>
                        </button>
                        <button type="button" class="icon-btn btn-del-thought" title="Delete"><i class="bi bi-trash3"></i></button>
                    </div>
                </div>
            `;

            card.querySelector('.btn-pin-thought').addEventListener('click', async () => {
                try {
                    await apiRequest('thoughts.php', { method: 'POST', body: { action: 'toggle_pin', id: t.id } });
                    reload();
                } catch (err) {
                    showToast(err.message, true);
                }
            });

            card.querySelector('.btn-del-thought').addEventListener('click', async () => {
                try {
                    await apiRequest('thoughts.php', { method: 'POST', body: { action: 'delete', id: t.id } });
                    reload();
                } catch (err) {
                    showToast(err.message, true);
                }
            });

            listEl.appendChild(card);
        });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}
