import { openSearch } from './search.js';

/**
 * #hashtags written anywhere (task titles, notes, events, goals…) become tappable
 * links that search for that tag. Applied automatically to whatever is on screen.
 */
const TAG_RE = /(^|[\s(])#([\p{L}][\p{L}\p{N}_-]{1,39})/gu;
const SKIP = 'a, button, input, textarea, select, script, style, .tag-link, [contenteditable="true"]';

function linkify(root) {
    if (!root || !root.querySelectorAll) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            if (!node.nodeValue || node.nodeValue.indexOf('#') === -1) return NodeFilter.FILTER_REJECT;
            const parent = node.parentElement;
            if (!parent || parent.closest(SKIP)) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
        },
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    nodes.forEach(node => {
        const text = node.nodeValue;
        TAG_RE.lastIndex = 0;
        if (!TAG_RE.test(text)) return;
        TAG_RE.lastIndex = 0;
        const frag = document.createDocumentFragment();
        let last = 0;
        let m;
        while ((m = TAG_RE.exec(text)) !== null) {
            const start = m.index + m[1].length;
            frag.appendChild(document.createTextNode(text.slice(last, start)));
            const a = document.createElement('span');
            a.className = 'tag-link';
            a.setAttribute('role', 'link');
            a.tabIndex = 0;
            a.dataset.tag = m[2];
            a.textContent = '#' + m[2];
            frag.appendChild(a);
            last = start + 1 + m[2].length;
        }
        frag.appendChild(document.createTextNode(text.slice(last)));
        node.parentNode.replaceChild(frag, node);
    });
}

export function initTags(roots) {
    let pending = false;
    const run = () => {
        pending = false;
        roots.forEach(linkify);
    };
    const schedule = () => {
        if (pending) return;
        pending = true;
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else setTimeout(run, 16);
    };
    const observer = new MutationObserver(schedule);
    roots.forEach(r => observer.observe(r, { childList: true, subtree: true, characterData: true }));
    run();

    // Capture phase so a tag inside a clickable row opens the search instead of the row.
    const activate = (e) => {
        const el = e.target.closest && e.target.closest('.tag-link');
        if (!el) return;
        if (e.type === 'keydown' && e.key !== 'Enter') return;
        e.preventDefault();
        e.stopPropagation();
        openSearch('#' + el.dataset.tag);
    };
    document.addEventListener('click', activate, true);
    document.addEventListener('keydown', activate, true);
}
