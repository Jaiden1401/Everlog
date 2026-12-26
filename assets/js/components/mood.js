import { apiRequest } from '../api.js';
import { escapeHtml, showToast } from '../utils.js';

export const MOODS = [
    { v: 1, face: '😞', label: 'Hard' },
    { v: 2, face: '😕', label: 'Rough' },
    { v: 3, face: '😐', label: 'Okay' },
    { v: 4, face: '🙂', label: 'Good' },
    { v: 5, face: '😄', label: 'Great' },
];

/** A row of five faces for how the day felt, with an optional one-line note. Saves as you tap. */
export function mountMood(el, date, mood, { compact = false } = {}) {
    let current = mood ? mood.mood : null;
    let note = mood ? (mood.note || '') : '';

    const draw = () => {
        el.innerHTML = `
            <div class="mood-strip ${compact ? 'is-compact' : ''}">
                <span class="mood-q">How is the day?</span>
                <div class="mood-faces" role="radiogroup" aria-label="Mood for the day">
                    ${MOODS.map(m => `<button type="button" class="mood-face ${current === m.v ? 'active' : ''}" data-mood="${m.v}" role="radio" aria-checked="${current === m.v}" aria-label="${m.label}" title="${m.label}">${m.face}</button>`).join('')}
                </div>
            </div>
            ${current ? `<input type="text" class="mood-note form-control journal-input" placeholder="One line about it (optional)" maxlength="255" value="${escapeHtml(note)}" aria-label="One line about the day">` : ''}`;

        el.querySelectorAll('.mood-face').forEach(b => b.addEventListener('click', async () => {
            const v = Number(b.dataset.mood);
            const next = current === v ? null : v;   // tapping the chosen face again clears it
            const prev = current;
            current = next;
            draw();
            try {
                await apiRequest('daily.php', { method: 'POST', body: { action: 'set_mood', date, mood: next, note: next ? note : null } });
            } catch (err) {
                current = prev;
                draw();
                showToast(err.message, true);
            }
        }));

        const noteEl = el.querySelector('.mood-note');
        if (noteEl) {
            const save = async () => {
                if (noteEl.value.trim() === note) return;
                note = noteEl.value.trim();
                try {
                    await apiRequest('daily.php', { method: 'POST', body: { action: 'set_mood', date, mood: current, note } });
                } catch (err) {
                    showToast(err.message, true);
                }
            };
            noteEl.addEventListener('change', save);
            noteEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); noteEl.blur(); } });
        }
    };
    draw();
}
