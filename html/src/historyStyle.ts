// Offsets are UTF-16 so they can be applied directly to DOM text nodes.
export type HistoryStyle = [number, number, number, number];

const palette = [
    '#2e3436',
    '#cc0000',
    '#4e9a06',
    '#c4a000',
    '#3465a4',
    '#75507b',
    '#06989a',
    '#d3d7cf',
    '#555753',
    '#ef2929',
    '#8ae234',
    '#fce94f',
    '#729fcf',
    '#ad7fa8',
    '#34e2e2',
    '#eeeeec',
];
function color(code: number, fallback: string) {
    if (code < 0) return fallback;
    if (code < 16) return palette[code];
    if (code >= 0x1000000) return '#' + (code - 0x1000000).toString(16).padStart(6, '0');
    if (code >= 232) {
        const level = 8 + 10 * (code - 232);
        return `rgb(${level},${level},${level})`;
    }
    const levels = [0, 95, 135, 175, 215, 255];
    const n = code - 16;
    return `rgb(${levels[Math.floor(n / 36)]},${levels[Math.floor(n / 6) % 6]},${levels[n % 6]})`;
}
export function renderHistory(text: string, styles: HistoryStyle[] = []) {
    const fragment = document.createDocumentFragment();
    fragment.append(text.slice(0, styles[0]?.[0] ?? text.length));
    styles.forEach(([start, flags, fg, bg], i) => {
        const part = text.slice(start, styles[i + 1]?.[0] ?? text.length);
        if (!flags && fg < 0 && bg < 0) {
            fragment.append(part);
            return;
        }
        const span = document.createElement('span');
        const foreground = color(fg, '#e6edf2'),
            background = color(bg, '#101419');
        span.style.color = flags & 16 ? background : foreground;
        if (bg >= 0 || flags & 16) span.style.backgroundColor = flags & 16 ? foreground : background;
        if (flags & 1) span.style.fontWeight = 'bold';
        if (flags & 2) span.style.opacity = '0.65';
        if (flags & 4) span.style.fontStyle = 'italic';
        if (flags & 64) span.style.color = 'transparent';
        span.style.textDecorationLine = [
            flags & 8 ? 'underline' : '',
            flags & 32 ? 'line-through' : '',
            flags & 128 ? 'overline' : '',
        ]
            .filter(Boolean)
            .join(' ');
        span.textContent = part;
        fragment.append(span);
    });
    return fragment;
}

export function textRanges(root: HTMLElement, offset: number, length: number) {
    const ranges: Range[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let current: Node | null;
    while (length && (current = walker.nextNode())) {
        const node = current as Text;
        if (offset >= node.length) {
            offset -= node.length;
            continue;
        }
        const take = Math.min(length, node.length - offset);
        const range = document.createRange();
        range.setStart(node, offset);
        range.setEnd(node, offset + take);
        ranges.push(range);
        offset = 0;
        length -= take;
    }
    return ranges;
}
