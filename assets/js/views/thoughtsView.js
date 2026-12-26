import { apiRequest } from '../api.js';
import { bindRowMenu, menuButtonHtml, openAppModal, softDelete } from '../components/actions.js';
import { escapeHtml, emptyHtml, showToast, startLoading } from '../utils.js';

let searchQuery = '';
let activeTag = '';
let pinnedOnly = false;
let refocusSearch = false;

/** Lets global search open Thoughts pre-filtered. */
export function setThoughtsQuery(q) {
    searchQuery = q || '';
    activeTag = '';
    pinnedOnly = false;
}

export async function renderThoughtsView(container) {
    startLoading(container, 'Loading thoughts...');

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
        const searchInput = document.getElementById('thoughtSearchInput');
        if (refocusSearch) {
            refocusSearch = false;
            searchInput.focus();
            searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);
        }
        searchInput.addEventListener('input', (e) => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => {
                searchQuery = e.target.value;
                refocusSearch = true;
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
                        ${menuButtonHtml('Thought actions')}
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

            bindRowMenu(card.querySelector('.row-menu-btn'), () => [
                { label: 'Edit', icon: 'bi-pencil', onClick: () => openThoughtEditor(t, reload) },
                { label: t.is_pinned ? 'Unpin' : 'Pin', icon: 'bi-pin-angle', onClick: async () => {
                    try {
                        await apiRequest('thoughts.php', { method: 'POST', body: { action: 'toggle_pin', id: t.id } });
                        reload();
                    } catch (err) { showToast(err.message, true); }
                } },
                { label: 'Delete', icon: 'bi-trash3', danger: true, onClick: () => softDelete('thought', t.id, t.title || t.content, reload) },
            ]);

            listEl.appendChild(card);
        });
    } catch (err) {
        container.innerHTML = `<div class="alert-journal">${escapeHtml(err.message)}</div>`;
    }
}

function openThoughtEditor(t, onDone) {
    const { modal, body } = openAppModal('Edit thought');
    body.innerHTML = `
        <form id="thoughtEditForm">
            <div class="mb-2">
                <input type="text" id="teTitle" class="form-control journal-input" placeholder="Title (optional)" value="${escapeHtml(t.title || '')}" maxlength="255">
            </div>
            <div class="mb-2">
                <textarea id="teContent" class="form-control journal-input" rows="5" required>${escapeHtml(t.content)}</textarea>
            </div>
            <div class="mb-3">
                <input type="text" id="teTags" class="form-control journal-input" placeholder="Tags, comma-separated" value="${escapeHtml((t.tags || []).join(', '))}">
            </div>
            <div class="d-flex justify-content-between">
                <button type="submit" class="btn btn-accent">Save changes</button>
                <button type="button" class="btn btn-ghost-journal text-danger-journal" id="teDelete"><i class="bi bi-trash3 me-1"></i>Delete</button>
            </div>
        </form>
    `;
    document.getElementById('thoughtEditForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            await apiRequest('thoughts.php', {
                method: 'POST',
                body: {
                    action: 'update',
                    id: t.id,
                    title: document.getElementById('teTitle').value.trim(),
                    content: document.getElementById('teContent').value.trim(),
                    tags: document.getElementById('teTags').value.split(',').map(s => s.trim()).filter(Boolean),
                },
            });
            modal.hide();
            showToast('Saved');
            onDone();
        } catch (err) {
            showToast(err.message, true);
        }
    });
    document.getElementById('teDelete').addEventListener('click', () => {
        modal.hide();
        softDelete('thought', t.id, t.title || t.content, onDone);
    });
    modal.show();
}
