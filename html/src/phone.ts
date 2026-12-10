import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import './style/phone.scss';
import { HistoryStyle, renderHistory, textRanges } from './historyStyle';

const root = document.createElement('main');
root.innerHTML = `<nav aria-label="Terminal tabs"><div id="tabs"></div><button id="new" aria-label="New tab">+</button><button id="menu" aria-label="Terminal menu" aria-haspopup="dialog">⋯</button></nav>
<div id="status" role="status">Connecting…</div>
<a id="signin" target="_blank" rel="noopener" hidden>Sign in again</a>
<div id="terminal-area"><button id="restore-controls" aria-label="Restore terminal controls" title="Restore terminal controls" hidden>⋯</button><section id="screen"><div id="terminal"></div></section>
<section id="key-tray" aria-label="Terminal keys" hidden><div id="keys"></div>
<button id="extra" aria-controls="more" aria-expanded="false">More keys</button><div id="more" hidden></div></section>
<section id="composer" hidden><div class="composer-heading"><label id="draft-label" for="draft">Prompt draft</label><button id="expand-draft" aria-controls="draft" aria-expanded="false">Expand</button></div><textarea id="draft" autocapitalize="off" spellcheck="false" placeholder="Compose or dictate a prompt…"></textarea><div class="actions"><button id="insert">Insert</button><button id="insert-run">Insert &amp; Run</button><button id="dismiss">Hide draft</button></div></section></div>
<footer aria-label="Terminal controls">
<button id="keyboard"><span class="keyboard-icon" aria-hidden="true"></span><span id="keyboard-label">Keyboard</span></button>
<button id="compose"><span aria-hidden="true">✎</span>Compose</button>
<button id="read"><span aria-hidden="true">▤</span>Read / copy</button>
<button id="toggle-keys" aria-controls="key-tray" aria-expanded="false"><span class="key-icon" aria-hidden="true">•••</span>Keys</button>
</footer>
<dialog id="terminal-menu" aria-label="Terminal menu"><div class="terminal-info"><span id="grid"></span><span id="server-version"></span></div>
<button id="enter-focus">Focus mode</button>
<label class="setting"><span>Compact controls</span><input id="compact-controls" type="checkbox"></label>
<div class="setting"><label for="text-size">Text size</label><div class="size-controls"><button id="smaller" aria-label="Decrease text size">−</button><select id="text-size"><option value="6">6 px</option><option value="8">8 px</option><option value="10">10 px</option><option value="12">12 px</option><option value="14" selected>14 px</option><option value="16">16 px</option><option value="18">18 px</option><option value="20">20 px</option></select><button id="larger" aria-label="Increase text size">+</button></div></div>
<button id="fit-columns">Fit 80 columns</button>
<div class="actions"><button id="rename-tab">Rename tab</button><button id="close-tab">Close tab</button><button id="menu-done">Done</button></div></dialog>
<dialog id="reader" aria-label="Terminal history"><div class="actions"><button id="read-close">Jump to live</button><button id="copy" disabled>Copy all</button><button id="refresh">Refresh</button><button id="reader-fit" hidden>Fit width</button><button id="find" aria-label="Find in history" aria-expanded="false" aria-controls="find-bar"><span class="find-icon" aria-hidden="true"></span></button></div>
<section id="find-bar" aria-label="Find in history" hidden><div><input id="find-query" type="search" aria-label="Search history" placeholder="Find in history" autocapitalize="off" spellcheck="false"><button id="find-prev" aria-label="Previous match">↑</button><button id="find-next" aria-label="Next match">↓</button></div><span id="find-result" role="status"></span><button id="find-earlier" hidden>Search earlier</button></section>
<div id="copy-status" role="status"></div><div id="history-scroll"><button id="earlier" hidden>Load earlier</button><pre id="output"></pre></div></dialog>`;
document.body.append(root);
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const compactControls = element<HTMLInputElement>('compact-controls');
const textSize = element<HTMLSelectElement>('text-size');
const compactPreference = 'ttyp.compact-controls';
const textSizePreference = 'ttyp.text-size';
const landscape = matchMedia('(orientation: landscape)');
const phone = navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 768;
const defaultTextSize = textSize.value;
function textSizeKey() {
    return phone && landscape.matches ? `${textSizePreference}.landscape` : textSizePreference;
}
const readerSizePreference = 'ttyp.reader-text-size';
let readerSize: string | undefined;
function savedTextSize(key: string) {
    const value = localStorage.getItem(key);
    return value && Array.from(textSize.options).some(option => option.value === value) ? value : undefined;
}
try {
    compactControls.checked = localStorage.getItem(compactPreference) === 'true';
    textSize.value = savedTextSize(textSizeKey()) ?? savedTextSize(textSizePreference) ?? defaultTextSize;
    readerSize = savedTextSize(readerSizePreference);
    if (readerSize) root.style.setProperty('--reader-font-size', `${readerSize}px`);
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
const encoder = new TextEncoder();
const decoder = new TextDecoder();
let management: WebSocket | undefined;
let terminal: WebSocket | undefined;
let token = '';
const signIn = element<HTMLAnchorElement>('signin');
signIn.href = location.href;
let fetching: AbortController | undefined;
let retryTimer: number | undefined;
let terminalReady = false;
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
const composer = element('composer');
const draftLabel = element('draft-label');
const keyboardLabel = element('keyboard-label');
const insert = element<HTMLButtonElement>('insert');
const insertRun = element<HTMLButtonElement>('insert-run');
const copy = element<HTMLButtonElement>('copy');
const copyStatus = element('copy-status');
const dialog = element<HTMLDialogElement>('reader');
const historyScroll = element('history-scroll');
const output = element('output');
const menu = element<HTMLDialogElement>('terminal-menu');
const serverVersion = element('server-version');
let menuTab = '';
let readId = '';
interface ReadingPlace {
    styles?: HistoryStyle[];
    generation: number;
    text?: string;
    pending: boolean;
    earlier: boolean;
    partial: boolean;
    top: number;
    anchor?: { offset: number; inset: number };
}
const readingPlaces = new Map<string, ReadingPlace>();
let readerGeneration = 0;
const earlier = element<HTMLButtonElement>('earlier');
const refresh = element<HTMLButtonElement>('refresh');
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
    const keyboardWasOpen = root.classList.contains('keyboard-open');
    const editing = document.activeElement === term.textarea || document.activeElement === draft;
    // On phones the keyboard reduces the visual viewport while the layout viewport stays put.
    const keyboardOpen =
        !!viewport && phone && scale === 1 && (editing || keyboardWasOpen) && innerHeight - viewport.height > 100;
    if (keyboardOpen !== keyboardWasOpen) {
        root.classList.toggle('keyboard-open', keyboardOpen);
        keyboardLabel.textContent = keyboardOpen ? 'Hide keyboard' : 'Keyboard';
        if (keyboardOpen && document.activeElement === term.textarea) term.scrollToBottom();
    }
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
    if (!terminalReady || terminal?.readyState !== WebSocket.OPEN) {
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
        if (terminal !== socket || bytes[0] !== 48) return;
        term.write(bytes.subarray(1));
        if (!terminalReady) {
            terminalReady = true;
            retry = 1000;
            status('');
        }
    };
    socket.onclose = () => {
        if (terminal !== socket) return;
        terminal = undefined;
        terminalReady = false;
        resetKeys();
        if (tabs.length && !stopped) {
            status('Reconnecting…');
            management?.close();
        }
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
function scheduleReconnect() {
    window.clearTimeout(retryTimer);
    if (stopped) return;
    retryTimer = window.setTimeout(connect, retry);
    retry = Math.min(15000, retry * 2);
}
async function connect() {
    if (stopped || fetching || management) return;
    window.clearTimeout(retryTimer);
    const controller = new AbortController();
    fetching = controller;
    try {
        const response = await fetch(`${path}/token`, {
            cache: 'no-store',
            redirect: 'manual',
            signal: controller.signal,
        });
        if (
            response.type === 'opaqueredirect' ||
            [401, 403].includes(response.status) ||
            (response.ok && response.headers.get('content-type')?.includes('text/html'))
        ) {
            signIn.hidden = false;
            status('Sign in, then return here to reconnect.');
            return;
        }
        if (!response.ok) throw new Error(`Connection failed (HTTP ${response.status}). Retrying…`);
        token = (await response.json()).token;
        if (stopped || controller.signal.aborted) return;
        signIn.hidden = true;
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
            const version = state.version ? `ttyp ${state.version}` : '';
            if (serverVersion.textContent !== version) serverVersion.textContent = version;
            tabs = state.tabs;
            for (const id of readingPlaces.keys()) {
                if (!tabs.some(tab => tab.id === id)) readingPlaces.delete(id);
            }
            cols = state.cols;
            rows = state.rows;
            updateTabs();
            dimensions();
            connectTerminal();
            status(
                state.error ||
                    (tabs.length
                        ? terminalReady
                            ? ''
                            : 'Connecting to terminal…'
                        : 'No terminals. Tap + to open a shell.')
            );
            if ((flight?.op === 'insert' || flight?.op === 'insert-run') && !state.error) {
                const id = String(flight.fields.id);
                if (drafts.get(id) === flight.fields.text) drafts.delete(id);
                if (draftId === id && draft.value === flight.fields.text) draft.value = '';
            }
            const place = flight && readingPlaces.get(String(flight.fields.id));
            const historyReply =
                place &&
                flight &&
                ['capture', 'earlier'].includes(flight.op) &&
                flight.fields.generation === place.generation;
            if (historyReply && place && flight) {
                place.pending = false;
                if (state.text !== undefined) {
                    if (flight.op === 'earlier') {
                        const tail = place.styles ?? [];
                        const prefix: HistoryStyle[] = state.styles ?? [];
                        if (prefix.length && tail[0]?.[0] !== 0) tail.unshift([0, 0, -1, -1]);
                        for (const run of tail) run[0] += state.text.length;
                        place.styles = prefix.concat(tail);
                        place.text = state.text + (place.text ?? '');
                        if (place.anchor) place.anchor.offset += state.text.length;
                    } else {
                        place.styles = state.styles;
                        place.text = state.text;
                        place.anchor = undefined;
                    }
                    place.partial = place.earlier = Boolean(state.earlier);
                } else if (flight.op === 'earlier') place.earlier = false;
            }
            if (historyReply && flight && dialog.open && flight.fields.id === readId) {
                earlier.disabled = refresh.disabled = false;
                if (state.text !== undefined) {
                    const previousHeight = historyScroll.scrollHeight;
                    const previousTop = historyScroll.scrollTop;
                    const anchor = flight.op === 'earlier' ? firstVisibleCharacter() : undefined;
                    const before = anchor?.getBoundingClientRect().top;
                    earlier.hidden = !state.earlier;
                    copy.textContent = state.earlier ? 'Copy loaded' : 'Copy all';
                    if (flight.op === 'earlier') {
                        output.prepend(renderHistory(state.text, state.styles));
                        fitReader(true);
                        if (anchor && before !== undefined)
                            historyScroll.scrollTop += anchor.getBoundingClientRect().top - before;
                        else historyScroll.scrollTop = previousTop + historyScroll.scrollHeight - previousHeight;
                    } else {
                        output.replaceChildren(renderHistory(state.text, state.styles));
                        fitReader(true);
                        if (state.earlier && historyOffset === undefined) historyOffset = 0;
                    }
                    copy.disabled = false;
                    copyStatus.textContent = '';
                    if (historyOffset !== undefined) {
                        historyScroll.scrollTop =
                            historyScroll.scrollHeight - historyScroll.clientHeight - historyOffset;
                        historyOffset = undefined;
                    }
                    if (!findBar.hidden) {
                        const previous =
                            flight.op === 'earlier' && selectedMatch >= 0
                                ? matchOffsets[selectedMatch] + state.text.length
                                : undefined;
                        updateMatches(previous);
                        if (searchOlder && !matchOffsets.length && state.earlier) queueMicrotask(loadSearchPage);
                        else searchOlder = false;
                    }
                } else if (flight.op === 'earlier') {
                    earlier.hidden = true;
                    copyStatus.textContent = 'Tap Refresh to reload history.';
                    stopOlderSearch();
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
            if (management !== socket) return;
            resetKeys();
            busy = false;
            management = undefined;
            serverVersion.textContent = '';
            terminal?.close();
            terminal = undefined;
            terminalReady = false;
            for (const bookmark of readingPlaces.values()) {
                bookmark.pending = false;
                bookmark.earlier = false;
            }
            if (!earlier.hidden) copyStatus.textContent = 'Tap Refresh to load more history after reconnecting.';
            earlier.hidden = true;
            stopOlderSearch();
            refresh.disabled = false;
            flight = undefined;
            queue.length = 0;
            updateInsert();
            if (dialog.open && copy.disabled) output.textContent = 'Disconnected. Tap Refresh after reconnecting.';
            status('Disconnected. Reconnecting; unsent drafts are preserved.');
            scheduleReconnect();
        };
    } catch (error) {
        if (!controller.signal.aborted) {
            status(String(error));
            scheduleReconnect();
        }
    } finally {
        if (fetching === controller) fetching = undefined;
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
    if (terminalReady && terminal?.readyState === WebSocket.OPEN)
        terminal.send(Uint8Array.from(`0${data}`, char => char.charCodeAt(0)));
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
const keyboard = element('keyboard');
keyboard.addEventListener('mousedown', event => event.preventDefault());
keyboard.onclick = () => {
    if (root.classList.contains('keyboard-open')) (document.activeElement as HTMLElement)?.blur();
    else term.focus();
};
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
    if (show && !composer.hidden) {
        if (document.activeElement === draft) term.focus();
        composer.hidden = true;
    }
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
function applyTextSize(remember = true) {
    updateSizeButtons();
    term.options.fontSize = Number(textSize.value);
    root.style.setProperty('--terminal-font-size', `${textSize.value}px`);
    layout();
    if (remember) savePreference(textSizeKey(), textSize.value);
}
function selectSize(index: number) {
    if (index === textSize.selectedIndex) return;
    textSize.selectedIndex = index;
    applyTextSize();
}
updateSizeButtons();
textSize.onchange = () => applyTextSize();
if (phone) {
    landscape.addEventListener('change', () => {
        try {
            textSize.value = savedTextSize(textSizeKey()) ?? savedTextSize(textSizePreference) ?? defaultTextSize;
        } catch {
            return;
        }
        applyTextSize(false);
    });
}
smaller.onclick = () => selectSize(textSize.selectedIndex - 1);
larger.onclick = () => selectSize(textSize.selectedIndex + 1);
element('fit-columns').onclick = () => {
    // Measure each supported size with the same viewport and renderer used to fit tmux.
    for (let index = textSize.length - 1; index >= 0; index--) {
        term.options.fontSize = Number(textSize.options[index].value);
        layout();
        if (wantedCols >= 80 || index === 0) {
            textSize.selectedIndex = index;
            applyTextSize();
            break;
        }
    }
};
element('new').onclick = () => request('create');
element('menu').onclick = () => {
    menuTab = active;
    element<HTMLButtonElement>('rename-tab').disabled = !menuTab;
    element<HTMLButtonElement>('close-tab').disabled = !menuTab;
    menu.showModal();
};
const restoreControls = element<HTMLButtonElement>('restore-controls');
element('enter-focus').onclick = () => {
    menu.close();
    resetKeys();
    root.classList.add('focus-mode');
    restoreControls.hidden = false;
    restoreControls.focus({ preventScroll: true });
    layout();
};
restoreControls.onclick = () => {
    root.classList.remove('focus-mode');
    restoreControls.hidden = true;
    element('menu').focus({ preventScroll: true });
    layout();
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
    if (!composer.hidden) {
        draft.focus();
        return;
    }
    if (!keyTray.hidden) toggleKeys.click();
    draftId = active;
    draft.value = drafts.get(draftId) ?? '';
    composer.hidden = false;
    updateInsert();
    draft.focus();
};
const expandDraft = element('expand-draft');
expandDraft.addEventListener('mousedown', event => event.preventDefault());
expandDraft.onclick = () => {
    const expanded = composer.classList.toggle('expanded');
    expandDraft.textContent = expanded ? 'Collapse' : 'Expand';
    expandDraft.setAttribute('aria-expanded', String(expanded));
};
function updateInsert() {
    const target = tabs.find(tab => tab.id === draftId);
    const label = target ? `Draft for “${target.name}”` : 'Tab unavailable';
    if (draftLabel.textContent !== label) draftLabel.textContent = label;
    const pending = [flight, ...queue].some(
        action => (action?.op === 'insert' || action?.op === 'insert-run') && action.fields.id === draftId
    );
    const disabled = !target || !draft.value || pending || management?.readyState !== WebSocket.OPEN;
    insert.disabled = disabled;
    insertRun.disabled = disabled;
}
draft.oninput = () => {
    drafts.set(draftId, draft.value);
    updateInsert();
};
element('dismiss').onclick = () => {
    composer.hidden = true;
};
function submitDraft(op: 'insert' | 'insert-run') {
    if (request(op, { id: draftId, text: draft.value })) updateInsert();
}
insert.onclick = () => submitDraft('insert');
insertRun.onclick = () => submitDraft('insert-run');
const findBar = element('find-bar');
const query = element<HTMLInputElement>('find-query');
const searchEarlier = element<HTMLButtonElement>('find-earlier');
const previousMatch = element<HTMLButtonElement>('find-prev');
const nextMatch = element<HTMLButtonElement>('find-next');
const findResult = element('find-result');
let matchOffsets: number[] = [];
let selectedMatch = -1;
let searchOlder = false;

function clearHighlight() {
    for (const mark of Array.from(output.querySelectorAll('mark'))) {
        const parent = mark.parentNode;
        mark.replaceWith(document.createTextNode(mark.textContent ?? ''));
        parent?.normalize();
    }
}
function showMatch(index: number, reveal = true) {
    clearHighlight();
    selectedMatch = index;
    const count = matchOffsets.length;
    previousMatch.disabled = nextMatch.disabled = count < 2;
    searchEarlier.hidden = !query.value || count > 0 || earlier.hidden;
    searchEarlier.disabled = searchOlder || refresh.disabled;
    if (index < 0) {
        findResult.textContent = !query.value
            ? ''
            : searchOlder && !earlier.hidden
            ? 'Searching earlier…'
            : 'No matches';
        return;
    }
    findResult.textContent = `${index + 1} of ${count}`;
    for (const range of textRanges(output, matchOffsets[index], query.value.length)) {
        range.surroundContents(document.createElement('mark'));
    }
    if (reveal) output.querySelector('mark')?.scrollIntoView({ block: 'nearest' });
}
function updateMatches(previousOffset?: number) {
    matchOffsets = [];
    if (query.value && !copy.disabled) {
        const escaped = query.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(escaped, 'gi');
        const text = output.textContent ?? '';
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(text)) !== null) matchOffsets.push(match.index);
    }
    const index = previousOffset === undefined ? 0 : Math.max(0, matchOffsets.indexOf(previousOffset));
    showMatch(matchOffsets.length ? index : -1, previousOffset === undefined);
}
function stopOlderSearch() {
    searchOlder = false;
    searchEarlier.hidden = true;
    if (!findBar.hidden && !matchOffsets.length && query.value) findResult.textContent = 'No matches in loaded text';
}
function loadSearchPage() {
    if (searchOlder && !findBar.hidden && !earlier.hidden && !refresh.disabled) {
        captureHistory(true);
        if (!refresh.disabled) stopOlderSearch();
    }
}
function closeFind() {
    clearHighlight();
    query.value = '';
    findBar.hidden = true;
    searchOlder = false;
    matchOffsets = [];
    selectedMatch = -1;
    element('find').setAttribute('aria-expanded', 'false');
}
element('find').onclick = () => {
    if (!findBar.hidden) return closeFind();
    findBar.hidden = false;
    element('find').setAttribute('aria-expanded', 'true');
    updateMatches();
    query.focus();
};
query.oninput = () => {
    searchOlder = false;
    updateMatches();
};
function stepMatch(step: number) {
    const count = matchOffsets.length;
    if (count) showMatch((selectedMatch + step + count) % count);
}
previousMatch.onclick = () => stepMatch(-1);
nextMatch.onclick = () => stepMatch(1);
query.onkeydown = event => {
    if (event.key === 'Enter') {
        event.preventDefault();
        stepMatch(event.shiftKey ? -1 : 1);
    }
};
searchEarlier.onclick = () => {
    searchOlder = true;
    showMatch(-1);
    loadSearchPage();
};
function captureHistory(older = false) {
    const place = readingPlaces.get(readId);
    if (!place) return;
    if (request(older ? 'earlier' : 'capture', { id: readId, paged: 1, styled: 1, generation: place.generation })) {
        place.pending = true;
        earlier.disabled = refresh.disabled = true;
    } else {
        copyStatus.textContent = 'Could not load history. Tap Refresh to try again.';
    }
}
function showHistory(offset?: number) {
    if (!active || dialog.open) return;
    closeFind();
    readId = active;
    const saved = offset === undefined ? readingPlaces.get(readId) : undefined;
    const place = saved ?? { generation: ++readerGeneration, earlier: false, partial: false, top: 0, pending: false };
    readingPlaces.set(readId, place);
    earlier.hidden = !place.earlier;
    refresh.disabled = earlier.disabled = place.pending;
    copy.textContent = place.partial ? 'Copy loaded' : 'Copy all';
    historyOffset = offset;
    copy.disabled = place.text === undefined;
    copyStatus.textContent = place.partial && !place.earlier ? 'Tap Refresh to load more history.' : '';
    output.replaceChildren(renderHistory(place.text ?? 'Loading…', place.styles));
    dialog.showModal();
    fitReader(true);
    historyScroll.scrollTop = place.top;
    const range = place.anchor && textRanges(output, place.anchor.offset, 1)[0];
    if (range && place.anchor) {
        historyScroll.scrollTop +=
            range.getBoundingClientRect().top - historyScroll.getBoundingClientRect().top - place.anchor.inset;
    }
    if (place.text === undefined && !place.pending) captureHistory();
}
function rememberReadingPlace() {
    const place = readingPlaces.get(readId);
    if (!place || copy.disabled) return;
    place.top = historyScroll.scrollTop;
    place.anchor = undefined;
    const character = firstVisibleCharacter();
    if (character) {
        const prefix = document.createRange();
        prefix.selectNodeContents(output);
        prefix.setEnd(character.startContainer, character.startOffset);
        place.anchor = {
            offset: prefix.toString().length,
            inset: character.getBoundingClientRect().top - historyScroll.getBoundingClientRect().top,
        };
    }
}
element('read').onclick = () => showHistory();
dialog.addEventListener('cancel', rememberReadingPlace);
dialog.addEventListener('close', () => {
    if (!dialog.open) closeFind();
});
refresh.onclick = () => captureHistory();
earlier.onclick = () => captureHistory(true);
element('read-close').onclick = () => {
    rememberReadingPlace();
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
    if (!range || !output.contains(range.startContainer) || !(range.startContainer instanceof Text)) return;
    range.setEnd(range.startContainer, Math.min(range.startOffset + 1, range.startContainer.length));
    return range;
}
const readerFit = element<HTMLButtonElement>('reader-fit');
let measuredWidth = 0;
let naturalWidth = 0;
function fitReader(contentChanged = false) {
    readerFit.hidden = !readerSize;
    if (!dialog.open || readerSize) return;
    const width = output.clientWidth;
    if (!width || (!contentChanged && measuredWidth === width)) return;
    if (contentChanged || !naturalWidth) {
        const measure = output.cloneNode(true) as HTMLElement;
        measure.removeAttribute('id');
        measure.className = 'reader-measure';
        dialog.append(measure);
        naturalWidth = measure.getBoundingClientRect().width;
        measure.remove();
    }
    measuredWidth = width;
    const size = Math.max(6, Math.min(20, Math.floor((16 * width) / Math.max(1, naturalWidth))));
    root.style.setProperty('--reader-font-size', `${size}px`);
}
readerFit.onclick = () => {
    const anchor = firstVisibleCharacter();
    const before = anchor?.getBoundingClientRect().top;
    readerSize = undefined;
    savePreference(readerSizePreference, '');
    fitReader(true);
    if (anchor && before !== undefined) historyScroll.scrollTop += anchor.getBoundingClientRect().top - before;
};
new ResizeObserver(() => fitReader()).observe(historyScroll);
for (const surface of [terminalScreen, historyScroll]) {
    const reading = surface === historyScroll;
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
                        size: reading ? parseFloat(getComputedStyle(output).fontSize) : Number(textSize.value),
                        anchor: reading ? firstVisibleCharacter() : undefined,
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
            if (!reading) {
                selectSize(nearest.index);
                return;
            }
            if (nearest.value === (readerSize ?? String(pinch.size))) return;
            const before = pinch.anchor?.getBoundingClientRect().top;
            readerSize = nearest.value;
            readerFit.hidden = false;
            root.style.setProperty('--reader-font-size', `${readerSize}px`);
            savePreference(readerSizePreference, readerSize);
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
function resume() {
    if (stopped || document.hidden) return;
    if (!management) void connect();
    else if (Date.now() - lastResponse > 45000) management.close();
    else if (!busy && management.readyState === WebSocket.OPEN) request('state');
}
window.addEventListener('online', resume);
window.addEventListener('focus', resume);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) resetKeys();
    else resume();
});
window.addEventListener('pagehide', () => {
    resetKeys();
    stopped = true;
    window.clearTimeout(retryTimer);
    fetching?.abort();
    fetching = undefined;
    management?.close();
    terminal?.close();
});
window.addEventListener('pageshow', event => {
    if (event.persisted) {
        stopped = false;
        resume();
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
