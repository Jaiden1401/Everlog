import { escapeHtml } from '../utils.js';

/**
 * What the "Kind" of a habit means, in plain words, and the fields each kind needs.
 *   binary    : did you do it today? yes / no
 *   frequency : a number of times in a week or a month
 *   quantity  : an amount each day (minutes, litres, pages…)
 *   reduce    : something to cut down or avoid; log clean days and slips
 */
export const KINDS = {
    binary: {
        label: 'Done / not done',
        icon: 'bi-check2-circle',
        blurb: 'You either did it today, or you did not. The simplest kind.',
        examples: ['Make my bed', 'Take vitamins', 'Read my Bible', 'In bed by 10pm'],
        fields: [],
    },
    frequency: {
        label: 'Times per week / month',
        icon: 'bi-calendar-week',
        blurb: 'Something you want to do a certain number of times, on days that suit you. Hit the number and the week (or month) counts as a success.',
        examples: ['Gym, 3 times a week', 'Call family, 4 times a month', 'Meal prep, 2 times a week'],
        fields: ['period', 'target'],
    },
    quantity: {
        label: 'Amount each day',
        icon: 'bi-speedometer2',
        blurb: 'Something you measure each day against a goal. Log how much you did; reaching the goal counts as done, less counts as partial.',
        examples: ['Walk 30 min', 'Drink 2 L of water', 'Read 20 pages', 'Sleep 8 hours'],
        fields: ['target', 'unit'],
    },
    reduce: {
        label: 'Cut down / avoid',
        icon: 'bi-slash-circle',
        blurb: 'Something you are trying to do less of or stop. Mark each clean day, and record a slip when it happens, so the streak is honest.',
        examples: ['No sugary drinks', 'No social media before noon', 'Stay off my phone in bed'],
        fields: [],
    },
};

export const KIND_ORDER = ['binary', 'frequency', 'quantity', 'reduce'];

export function kindOptionsHtml(selected) {
    return KIND_ORDER.map(k => `<option value="${k}" ${selected === k ? 'selected' : ''}>${escapeHtml(KINDS[k].label)}</option>`).join('');
}

/** The ⓘ button and the (initially hidden) guide that explains all four kinds. */
export function kindInfoButtonHtml() {
    return `<button type="button" class="kind-info-btn" data-kf-info aria-label="What do these kinds mean?" aria-expanded="false" title="What do these mean?"><i class="bi bi-info-circle"></i></button>`;
}

export function kindGuideHtml() {
    return `<div class="kind-guide d-none" data-kf-guide>
        <div class="kind-guide-title">Pick the one that matches how you would check it off</div>
        ${KIND_ORDER.map(k => `
            <button type="button" class="kind-card" data-kf-pick="${k}">
                <span class="kind-card-ico"><i class="bi ${KINDS[k].icon}"></i></span>
                <span class="kind-card-body">
                    <span class="kind-card-name">${escapeHtml(KINDS[k].label)}</span>
                    <span class="kind-card-text">${escapeHtml(KINDS[k].blurb)}</span>
                    <span class="kind-card-ex">${KINDS[k].examples.map(e => `<em>${escapeHtml(e)}</em>`).join('')}</span>
                </span>
            </button>`).join('')}
        <div class="kind-guide-foot"><strong>Target</strong> is the number you are aiming for. <strong>Unit</strong> is what it is measured in (min, L, pages). Neither is needed for a simple done / not done habit.</div>
    </div>`;
}

/**
 * Wires a form: shows only the fields the chosen kind needs, explains it, and toggles the guide.
 * Mark things inside `root` with data-kf="period|target|unit" (the field's column), data-kf-hint (a line of help text),
 * data-kf-info (the ⓘ button) and data-kf-guide (the guide). `typeSel`, `periodSel`, `targetLabel`, `unitInput` are elements.
 */
export function wireHabitKind(root, typeSel, periodSel, { keepPeriod = false } = {}) {
    const col = (k) => root.querySelector(`[data-kf="${k}"]`);
    const hint = root.querySelector('[data-kf-hint]');
    const guide = root.querySelector('[data-kf-guide]');
    const infoBtn = root.querySelector('[data-kf-info]');
    const targetLabel = col('target')?.querySelector('label');
    const unitInput = col('unit')?.querySelector('input');

    const apply = (normalize = true) => {
        const kind = KINDS[typeSel.value] || KINDS.binary;
        ['period', 'target', 'unit'].forEach(k => col(k)?.classList.toggle('d-none', !kind.fields.includes(k)));
        if (periodSel && normalize) {
            // Only "times per week / month" uses a period; everything else is judged day by day.
            if (typeSel.value === 'frequency') {
                if (periodSel.value === 'daily') periodSel.value = 'weekly';
            } else {
                periodSel.value = 'daily';
            }
        }
        if (targetLabel) targetLabel.textContent = typeSel.value === 'frequency' ? 'How many times' : 'Goal each day';
        if (unitInput) unitInput.placeholder = 'min, L, pages…';
        if (hint) hint.textContent = `${kind.blurb} e.g. ${kind.examples.slice(0, 2).join(', ')}.`;
        root.querySelectorAll('[data-kf-pick]').forEach(b => b.classList.toggle('active', b.dataset.kfPick === typeSel.value));
    };

    typeSel.addEventListener('change', () => apply(true));
    infoBtn?.addEventListener('click', () => {
        const open = guide.classList.toggle('d-none') === false;
        infoBtn.setAttribute('aria-expanded', open);
        infoBtn.classList.toggle('active', open);
    });
    root.querySelectorAll('[data-kf-pick]').forEach(b => b.addEventListener('click', () => {
        typeSel.value = b.dataset.kfPick;
        typeSel.dispatchEvent(new Event('change', { bubbles: true }));
        guide.classList.add('d-none');
        infoBtn?.setAttribute('aria-expanded', 'false');
        infoBtn?.classList.remove('active');
    }));
    apply(!keepPeriod);
    return apply;
}
