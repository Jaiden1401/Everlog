import { escapeHtml } from '../utils.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A whole year as twelve short rows of day squares (fits a phone, no sideways scrolling).
 * cellFn(dateStr) returns { cls, title } for a day, or null for a plain empty square.
 */
export function yearGridHtml(year, cellFn, style = '') {
    const rows = MON.map((name, mi) => {
        const dim = new Date(year, mi + 1, 0).getDate();
        let cells = '';
        for (let d = 1; d <= 31; d++) {
            if (d > dim) { cells += '<span class="ygrid-cell is-void"></span>'; continue; }
            const dateStr = `${year}-${String(mi + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const c = cellFn(dateStr);
            cells += `<span class="ygrid-cell ${c && c.cls ? c.cls : ''}" ${c && c.title ? `title="${escapeHtml(c.title)}"` : ''}></span>`;
        }
        return `<div class="ygrid-row"><span class="ygrid-m">${name}</span><div class="ygrid-days">${cells}</div></div>`;
    }).join('');
    return `<div class="ygrid" style="${style}">${rows}</div>`;
}
