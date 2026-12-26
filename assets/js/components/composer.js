/** Small helpers for segmented choices (task/event/note, priority) inside compact add forms. */

export function segHtml(id, options, selected) {
    return `<div class="seg-control seg-compact" id="${id}" role="radiogroup">${options.map(o =>
        `<button type="button" class="seg ${o.value === selected ? 'active' : ''}" role="radio" aria-checked="${o.value === selected}" data-value="${o.value}">${o.label}</button>`).join('')}</div>`;
}

export function wireSeg(root, id, onChange) {
    const seg = root.querySelector('#' + id);
    if (!seg) return () => null;
    const buttons = seg.querySelectorAll('.seg');
    buttons.forEach(b => b.addEventListener('click', () => {
        buttons.forEach(x => {
            x.classList.toggle('active', x === b);
            x.setAttribute('aria-checked', String(x === b));
        });
        if (onChange) onChange(b.dataset.value);
    }));
    return () => { const a = seg.querySelector('.seg.active'); return a ? a.dataset.value : null; };
}

/** Header for day/month pages: previous · tappable label (a real date/month input) · next. */
export function dateNavHtml({ prevId, nextId, inputId, type, value }) {
    return `<div class="date-nav">
        <button type="button" class="date-nav-btn" id="${prevId}" aria-label="Previous"><i class="bi bi-chevron-left"></i></button>
        <input type="${type}" id="${inputId}" class="journal-input date-nav-input" value="${value}" required aria-label="Pick ${type === 'month' ? 'a month' : 'a date'}">
        <button type="button" class="date-nav-btn" id="${nextId}" aria-label="Next"><i class="bi bi-chevron-right"></i></button>
    </div>`;
}
