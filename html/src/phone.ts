import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import './style/phone.scss';

const root = document.createElement('main');
root.innerHTML = `<nav aria-label="Terminal tabs"><div id="tabs"></div><button id="new" aria-label="New tab">+</button><button id="menu" aria-label="Terminal menu" aria-haspopup="dialog">⋯</button></nav>
<div id="status" role="status">Connecting…</div>
<div id="terminal-area"><section id="screen"><div id="terminal"></div></section>
<section id="key-tray" aria-label="Terminal keys" hidden><div id="keys"></div>
<button id="extra" aria-controls="more" aria-expanded="false">More keys</button><div id="more" hidden></div></section></div>
<section id="composer" hidden><label for="draft">Prompt draft</label><textarea id="draft" autocapitalize="off" spellcheck="false" placeholder="Compose or dictate a prompt…"></textarea><div class="actions"><button id="insert">Insert into terminal</button><button id="dismiss">Hide draft</button></div></section>
<footer aria-label="Terminal controls">
<button id="keyboard"><span class="keyboard-icon" aria-hidden="true"></span>Keyboard</button>
<button id="compose"><span aria-hidden="true">✎</span>Compose</button>
<button id="read"><span aria-hidden="true">▤</span>Read / copy</button>
<button id="toggle-keys" aria-controls="key-tray" aria-expanded="false"><span class="key-icon" aria-hidden="true">•••</span>Keys</button>
</footer>
<dialog id="terminal-menu" aria-label="Terminal menu"><p id="grid"></p>
<label class="setting"><span>Compact controls</span><input id="compact-controls" type="checkbox"></label>
<div class="setting"><label for="text-size">Text size</label><div class="size-controls"><button id="smaller" aria-label="Decrease text size">−</button><select id="text-size"><option value="12">12 px</option><option value="14" selected>14 px</option><option value="16">16 px</option><option value="18">18 px</option><option value="20">20 px</option></select><button id="larger" aria-label="Increase text size">+</button></div></div>
<div class="actions"><button id="rename-tab">Rename tab</button><button id="close-tab">Close tab</button><button id="menu-done">Done</button></div></dialog>
<dialog id="reader" aria-label="Terminal history"><div class="actions"><button id="read-close">Jump to live</button><button id="copy" disabled>Copy all</button><button id="refresh">Refresh</button></div><div id="copy-status" role="status"></div><div id="history-scroll"><pre id="output"></pre></div></dialog>`;
document.body.append(root);
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const compactControls = element<HTMLInputElement>('compact-controls');
const textSize = element<HTMLSelectElement>('text-size');
const compactPreference = 'ttyp.compact-controls';
const textSizePreference = 'ttyp.text-size';
try {
    compactControls.checked = localStorage.getItem(compactPreference) === 'true';
    const savedSize = localStorage.getItem(textSizePreference);
    if (savedSize && Array.from(textSize.options).some(option => option.value === savedSize))
        textSize.value = savedSize;
} catch {
    // Keep the default controls when storage is unavailable.
}
root.classList.toggle('compact-controls', compactControls.checked);
root.style.setProperty('--terminal-font-size', `${textSize.value}px`);
const status = (text: string) => {
    element('status').textContent = text;
};
const term = new Terminal({
    fontSize: Number(textSize.value),
    fontFamily: 'TTYD Nerd Font, monospace',
    theme: { background: '#101419', foreground: '#e6edf2', cursor: '#8ce6c8' },
    scrollback: 5000,
});
const fit = new FitAddon();
term.loadAddon(fit);
term.open(element('terminal'));
const path = location.pathname.replace(/\/+$/, '');
const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}/ws`;
const phone = navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 768;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
let management: WebSocket | undefined;
let terminal: WebSocket | undefined;
let token = '';
let active = '';
let busy = false;
let retry = 1000;
let stopped = false;
let draftId = '';
let cols = 80;
let rows = 24;
let wantedCols = 80;
let wantedRows = 24;
let lastResponse = Date.now();
let tabs: { id: string; name: string; active: boolean }[] = [];
const drafts = new Map<string, string>();
const draft = element<HTMLTextAreaElement>('draft');
const insert = element<HTMLButtonElement>('insert');
const copy = element<HTMLButtonElement>('copy');
const copyStatus = element('copy-status');
const dialog = element<HTMLDialogElement>('reader');
const historyScroll = element('history-scroll');
const output = element('output');
const menu = element<HTMLDialogElement>('terminal-menu');
let menuTab = '';
let readId = '';
let historyOffset: number | undefined;
let flight: { op: string; fields: Record<string, unknown> } | undefined;
const queue: { op: string; fields: Record<string, unknown> }[] = [];
let activity = true;
let stopKeyRepeat: (() => void) | undefined;

function layout() {
    const viewport = window.visualViewport;
    const scale = viewport?.scale ?? 1;
    // Pinch zoom magnifies the view without changing the shared tmux grid.
    root.style.height = `${viewport ? Math.round(viewport.height * scale) : innerHeight}px`;
    root.style.top = `${scale === 1 ? viewport?.offsetTop ?? 0 : 0}px`;
    const screen = element('screen');
    const width = screen.clientWidth;
    const height = screen.clientHeight;
    // Measure fit independently of the shared grid rendered on this device.
    const container = element('terminal');
    container.style.width = `${width}px`;
    container.style.height = `${height}px`;
    const size = fit.proposeDimensions();
    if (size) {
        wantedCols = Math.max(2, size.cols);
        wantedRows = Math.max(2, size.rows);
    }
    const cellWidth = width / Math.max(1, wantedCols);
    const cellHeight = height / Math.max(1, wantedRows);
    container.style.width = `${Math.max(width, cols * cellWidth)}px`;
    container.style.height = `${Math.max(height, rows * cellHeight)}px`;
}
function request(op: string, fields: Record<string, unknown> = {}) {
    if (management?.readyState !== WebSocket.OPEN) {
        status('Disconnected; your action was not sent.');
        return false;
    }
    if (busy) {
        if (op !== 'state' && queue.length < 20) {
            queue.push({ op, fields });
            return true;
        }
        return false;
    }
    flight = { op, fields };
    layout();
    management.send(
        JSON.stringify({
            op,
            phone: Number(phone),
            activity: Number(activity),
            cols: wantedCols,
            rows: wantedRows,
            ...fields,
        })
    );
    busy = true;
    activity = false;
    return true;
}
function send(data: string) {
    activity = true;
    if (terminal?.readyState !== WebSocket.OPEN) {
        status('Terminal disconnected; input was not sent.');
        return;
    }
    terminal.send(encoder.encode(`0${data}`));
}
function dimensions() {
    if (term.cols !== cols || term.rows !== rows) term.resize(cols, rows);
    element('grid').textContent = `${cols} × ${rows} · ${phone ? 'Phone' : 'Shared workspace'}`;
    layout();
}
function connectTerminal() {
    if (terminal || !tabs.length || stopped) return;
    const socket = new WebSocket(url, ['tty']);
    terminal = socket;
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => {
        term.reset();
        socket.send(encoder.encode(JSON.stringify({ AuthToken: token, columns: cols, rows })));
    };
    socket.onmessage = event => {
        const bytes = new Uint8Array(event.data);
        if (bytes[0] === 48) term.write(bytes.subarray(1));
    };
    socket.onclose = () => {
        if (terminal !== socket) return;
        terminal = undefined;
        resetKeys();
    };
}
function updateTabs() {
    const strip = element('tabs');
    const selected = tabs.find(tab => tab.active)?.id ?? '';
    const buttons = new Map(Array.from(strip.querySelectorAll('button'), button => [button.dataset.id, button]));
    for (const [id, button] of buttons) {
        if (!tabs.some(tab => tab.id === id)) button.remove();
    }
    tabs.forEach((tab, index) => {
        let button = buttons.get(tab.id);
        if (!button) {
            button = document.createElement('button');
            button.dataset.id = tab.id;
            button.onclick = () => request('select', { id: tab.id });
        }
        if (button.textContent !== tab.name) button.textContent = tab.name;
        if (button.ariaPressed !== String(tab.active)) button.ariaPressed = String(tab.active);
        if (strip.children[index] !== button) strip.insertBefore(button, strip.children.item(index));
    });
    if (selected && active !== selected)
        strip.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (active !== selected) resetKeys();
    active = selected;
}
async function connect() {
    if (stopped) return;
    try {
        const response = await fetch(`${path}/token`, { cache: 'no-store' });
        if (!response.ok) throw new Error('Sign in through your access gateway, then reload.');
        token = (await response.json()).token;
        const socket = new WebSocket(url, ['tty']);
        management = socket;
        socket.onopen = () => {
            socket.send(encoder.encode(JSON.stringify({ AuthToken: token, manage: true })));
            busy = false;
            lastResponse = Date.now();
            request('state');
        };
        socket.onmessage = event => {
            const state = JSON.parse(typeof event.data === 'string' ? event.data : decoder.decode(event.data));
            busy = false;
            lastResponse = Date.now();
            retry = 1000;
            tabs = state.tabs;
            cols = state.cols;
            rows = state.rows;
            updateTabs();
            dimensions();
            connectTerminal();
            status(state.error || (tabs.length ? '' : 'No terminals. Tap + to open a shell.'));
            if (flight?.op === 'insert' && !state.error) {
                const id = String(flight.fields.id);
                if (drafts.get(id) === flight.fields.text) drafts.delete(id);
                if (draftId === id && draft.value === flight.fields.text) draft.value = '';
            }
            if (dialog.open && flight?.op === 'capture' && flight.fields.id === readId) {
                if (state.text !== undefined) {
                    output.textContent = state.text;
                    copy.disabled = false;
                    copyStatus.textContent = '';
                    if (historyOffset !== undefined) {
                        historyScroll.scrollTop =
                            historyScroll.scrollHeight - historyScroll.clientHeight - historyOffset;
                        historyOffset = undefined;
                    }
                } else if (output.textContent === 'Loading…') {
                    output.textContent = state.error ?? 'Could not load history. Tap Refresh to try again.';
                }
            }
            flight = undefined;
            const next = queue.shift();
            if (next) request(next.op, next.fields);
            updateInsert();
        };
        socket.onclose = () => {
            resetKeys();
            busy = false;
            management = undefined;
            terminal?.close();
            terminal = undefined;
            flight = undefined;
            queue.length = 0;
            updateInsert();
            if (dialog.open && copy.disabled) output.textContent = 'Disconnected. Tap Refresh after reconnecting.';
            status('Disconnected. Reconnecting; unsent drafts are preserved.');
            setTimeout(connect, retry);
            retry = Math.min(15000, retry * 2);
        };
    } catch (error) {
        status(String(error));
        setTimeout(connect, retry);
        retry = Math.min(15000, retry * 2);
    }
}
root.addEventListener('pointerdown', () => {
    activity = true;
});
const ctrl = document.createElement('button');
ctrl.textContent = 'Ctrl';
function setCtrl(armed: boolean) {
    ctrl.setAttribute('aria-pressed', String(armed));
}
function resetKeys() {
    setCtrl(false);
    stopKeyRepeat?.();
}
term.onData(data => {
    const armed = ctrl.getAttribute('aria-pressed') === 'true';
    const modified = armed && /^[a-z]$/i.test(data);
    if (armed) setCtrl(false);
    send(modified ? String.fromCharCode(data.toUpperCase().charCodeAt(0) - 64) : data);
});
term.onResize(({ cols, rows }) => {
    if (terminal?.readyState === WebSocket.OPEN)
        terminal.send(encoder.encode(`1${JSON.stringify({ columns: cols, rows })}`));
});
term.onBinary(data => {
    if (terminal?.readyState === WebSocket.OPEN) terminal.send(Uint8Array.from(`0${data}`, char => char.charCodeAt(0)));
});
function repeatKey(button: HTMLButtonElement, press: () => void) {
    let pointer: number | undefined;
    let timer: number | undefined;
    let repeated = false;
    function stop() {
        window.clearTimeout(timer);
        pointer = undefined;
        if (stopKeyRepeat === stop) stopKeyRepeat = undefined;
    }
    function repeat() {
        repeated = true;
        press();
        timer = window.setTimeout(repeat, 90);
    }
    button.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        stopKeyRepeat?.();
        stopKeyRepeat = stop;
        pointer = event.pointerId;
        repeated = false;
        timer = window.setTimeout(repeat, 400);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'] as const)
        button.addEventListener(type, event => {
            if (event.pointerId === pointer) stop();
        });
    button.addEventListener('pointermove', event => {
        if (event.pointerId !== pointer) return;
        const { left, right, top, bottom } = button.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) stop();
    });
    button.addEventListener('contextmenu', event => event.preventDefault());
    button.onclick = event => {
        if (!repeated || event.detail === 0) press();
    };
}
function key(label: string, sequence: string | (() => string), parent = 'keys') {
    const button = document.createElement('button');
    button.textContent = label;
    // WebKit can dispatch mousedown from a tap even when pointerdown is canceled.
    button.addEventListener('mousedown', event => event.preventDefault());
    const press = () => {
        setCtrl(false);
        send(typeof sequence === 'function' ? sequence() : sequence);
    };
    button.onclick = press;
    if (label === '↑' || label === '↓') repeatKey(button, press);
    element(parent).append(button);
}
key('Esc', '\x1b');
key('Tab', '\t');
key('⇧Tab', '\x1b[Z');
element('keys').append(ctrl);
setCtrl(false);
ctrl.addEventListener('mousedown', event => event.preventDefault());
ctrl.onclick = () => {
    setCtrl(ctrl.getAttribute('aria-pressed') !== 'true');
    term.focus();
};
term.textarea?.addEventListener('blur', () => setCtrl(false));
element('terminal').addEventListener('paste', () => setCtrl(false), true);
key('Ctrl+C', '\x03');
for (const [label, code] of [
    ['↑', 'A'],
    ['↓', 'B'],
    ['←', 'D'],
    ['→', 'C'],
])
    key(label, () => `\x1b${term.modes.applicationCursorKeysMode ? 'O' : '['}${code}`);
key('Enter', '\r');
for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    key(`Ctrl+${letter}`, String.fromCharCode(letter.charCodeAt(0) - 64), 'more');
for (const [label, code] of [
    ['Alt+Enter', '\x1b\r'],
    ['Home', '\x1b[H'],
    ['End', '\x1b[F'],
    ['Page Up', '\x1b[5~'],
    ['Page Down', '\x1b[6~'],
])
    key(label, code, 'more');
element('keyboard').onclick = () => term.focus();
const toggleKeys = element('toggle-keys');
const keyTray = element('key-tray');
const extraKeys = element('extra');
const moreKeys = element('more');
for (const toggle of [toggleKeys, extraKeys]) toggle.addEventListener('mousedown', event => event.preventDefault());
function showMoreKeys(show: boolean) {
    moreKeys.hidden = !show;
    extraKeys.setAttribute('aria-expanded', String(show));
}
toggleKeys.onclick = () => {
    const show = keyTray.hidden;
    keyTray.hidden = !show;
    toggleKeys.setAttribute('aria-expanded', String(show));
    if (!show) {
        resetKeys();
        showMoreKeys(false);
        keyTray.scrollTop = 0;
    }
};
extraKeys.onclick = () => showMoreKeys(moreKeys.hidden);
function savePreference(key: string, value: string) {
    try {
        localStorage.setItem(key, value);
    } catch {
        // The choice remains active for this page.
    }
}
compactControls.onchange = () => {
    root.classList.toggle('compact-controls', compactControls.checked);
    layout();
    savePreference(compactPreference, String(compactControls.checked));
};
const smaller = element<HTMLButtonElement>('smaller');
const larger = element<HTMLButtonElement>('larger');
function updateSizeButtons() {
    smaller.disabled = textSize.selectedIndex === 0;
    larger.disabled = textSize.selectedIndex === textSize.length - 1;
}
function applyTextSize() {
    updateSizeButtons();
    term.options.fontSize = Number(textSize.value);
    root.style.setProperty('--terminal-font-size', `${textSize.value}px`);
    layout();
    savePreference(textSizePreference, textSize.value);
}
function selectSize(index: number) {
    if (index === textSize.selectedIndex) return;
    textSize.selectedIndex = index;
    applyTextSize();
}
updateSizeButtons();
textSize.onchange = applyTextSize;
smaller.onclick = () => selectSize(textSize.selectedIndex - 1);
larger.onclick = () => selectSize(textSize.selectedIndex + 1);
element('new').onclick = () => request('create');
element('menu').onclick = () => {
    menuTab = active;
    element<HTMLButtonElement>('rename-tab').disabled = !menuTab;
    element<HTMLButtonElement>('close-tab').disabled = !menuTab;
    menu.showModal();
};
element('menu-done').onclick = () => menu.close();
element('rename-tab').onclick = () => {
    const name = prompt('Rename terminal:', tabs.find(tab => tab.id === menuTab)?.name)?.trim();
    if (name) request('rename', { id: menuTab, name });
};
element('close-tab').onclick = () => {
    if (!confirm('Close this terminal and terminate its running processes?')) return;
    request('close', { id: menuTab });
    menu.close();
};
element('compose').onclick = () => {
    if (!active) return;
    draftId = active;
    draft.value = drafts.get(draftId) ?? '';
    element('composer').hidden = false;
    layout();
    updateInsert();
    draft.focus();
};
function updateInsert() {
    const target = tabs.find(tab => tab.id === draftId);
    const label = target ? `Insert into “${target.name}”` : 'Tab unavailable';
    if (insert.textContent !== label) insert.textContent = label;
    const pending = [flight, ...queue].some(action => action?.op === 'insert' && action.fields.id === draftId);
    insert.disabled = !target || !draft.value || pending || management?.readyState !== WebSocket.OPEN;
}
draft.oninput = () => {
    drafts.set(draftId, draft.value);
    updateInsert();
};
element('dismiss').onclick = () => {
    element('composer').hidden = true;
    layout();
};
insert.onclick = () => {
    if (request('insert', { id: draftId, text: draft.value })) updateInsert();
};
function captureHistory() {
    if (!request('capture', { id: readId }) && output.textContent === 'Loading…')
        output.textContent = 'Could not load history. Tap Refresh to try again.';
}
function showHistory(offset?: number) {
    if (!active || dialog.open) return;
    readId = active;
    historyOffset = offset;
    copy.disabled = true;
    copyStatus.textContent = '';
    output.textContent = 'Loading…';
    dialog.showModal();
    historyScroll.scrollTop = 0;
    captureHistory();
}
element('read').onclick = () => showHistory();
element('refresh').onclick = captureHistory;
element('read-close').onclick = () => {
    dialog.close();
    term.scrollToBottom();
};
const terminalScreen = element('screen');
let touchStart: { x: number; y: number } | undefined;
function fingerDistance(touches: TouchList) {
    return Math.hypot(touches[1].clientX - touches[0].clientX, touches[1].clientY - touches[0].clientY);
}
function firstVisibleCharacter() {
    const rect = historyScroll.getBoundingClientRect();
    const range = document.caretRangeFromPoint?.(rect.left + 2, rect.top + 2);
    if (!range || range.startContainer !== output.firstChild || !(range.startContainer instanceof Text)) return;
    range.setEnd(range.startContainer, Math.min(range.startOffset + 1, range.startContainer.length));
    return range;
}
for (const surface of [terminalScreen, historyScroll]) {
    let pinch: { distance: number; size: number; anchor?: Range } | undefined;
    surface.addEventListener(
        'touchstart',
        event => {
            pinch = undefined;
            if (event.touches.length === 2) {
                const distance = fingerDistance(event.touches);
                if (distance > 0) {
                    pinch = {
                        distance,
                        size: Number(textSize.value),
                        anchor: surface === historyScroll ? firstVisibleCharacter() : undefined,
                    };
                }
                event.preventDefault();
            }
        },
        { capture: true, passive: false }
    );
    surface.addEventListener(
        'touchmove',
        event => {
            if (!pinch || event.touches.length !== 2) return;
            event.preventDefault();
            event.stopPropagation();
            const target = (pinch.size * fingerDistance(event.touches)) / pinch.distance;
            const options = Array.from(textSize.options);
            const nearest = options.reduce((best, option) =>
                Math.abs(Number(option.value) - target) < Math.abs(Number(best.value) - target) ? option : best
            );
            if (nearest.index === textSize.selectedIndex) return;
            const before = pinch.anchor?.getBoundingClientRect().top;
            selectSize(nearest.index);
            if (pinch.anchor && before !== undefined)
                historyScroll.scrollTop += pinch.anchor.getBoundingClientRect().top - before;
        },
        { capture: true, passive: false }
    );
}
terminalScreen.addEventListener(
    'touchstart',
    event => {
        const touch = event.touches[0];
        touchStart =
            event.touches.length === 1 && terminalScreen.scrollTop === 0
                ? { x: touch.clientX, y: touch.clientY }
                : undefined;
    },
    { capture: true, passive: true }
);
terminalScreen.addEventListener(
    'touchcancel',
    () => {
        touchStart = undefined;
    },
    { capture: true, passive: true }
);
terminalScreen.addEventListener(
    'touchend',
    event => {
        const start = touchStart;
        touchStart = undefined;
        if (!start || event.touches.length || term.hasSelection()) return;
        const touch = event.changedTouches[0];
        const offset = touch.clientY - start.y;
        if (offset >= 48 && offset > Math.abs(touch.clientX - start.x)) showHistory(offset);
    },
    { capture: true, passive: true }
);
copy.onclick = async () => {
    try {
        await navigator.clipboard.writeText(output.textContent ?? '');
        copyStatus.textContent = 'Copied.';
    } catch {
        copyStatus.textContent = 'Select text and use Copy on your phone.';
    }
};
window.visualViewport?.addEventListener('resize', layout);
window.visualViewport?.addEventListener('scroll', layout);
window.addEventListener('resize', layout);
window.addEventListener('blur', resetKeys);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) resetKeys();
});
window.addEventListener('pagehide', () => {
    resetKeys();
    stopped = true;
    management?.close();
    terminal?.close();
});
window.addEventListener('pageshow', event => {
    if (event.persisted) {
        stopped = false;
        void connect();
    }
});
setInterval(() => {
    if (stopped) return;
    if (Date.now() - lastResponse > 45000) management?.close();
    else if (!busy && management?.readyState === WebSocket.OPEN) request('state');
}, 2000);
void document.fonts.load(`${term.options.fontSize}px "TTYD Nerd Font"`).then(layout);
layout();
void connect();
