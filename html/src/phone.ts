import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { CanvasAddon } from '@xterm/addon-canvas';
import { WebglAddon } from '@xterm/addon-webgl';
import '@xterm/xterm/css/xterm.css';
import './style/phone.scss';
import { HistoryStyle, renderHistory, textRanges } from './historyStyle';

const root = document.createElement('main');
root.innerHTML = `<nav aria-label="Terminal tabs"><div id="tabs"></div><button id="new" aria-label="New tab">+</button><button id="menu" aria-label="Terminal menu" aria-haspopup="dialog">⋯</button></nav>
<div id="status" role="status">Connecting…</div>
<a id="signin" target="_blank" rel="noopener" hidden>Sign in again</a>
<div id="terminal-area"><button id="restore-controls" aria-label="Restore terminal controls" title="Restore terminal controls" hidden>⋯</button><div id="dead-banner" role="status" aria-live="polite" hidden><span id="dead-message"></span><div class="dead-actions"><button id="restart-tab">Restart</button><button id="close-dead-tab">Close tab</button></div></div><div id="dead-toast" role="status" aria-live="polite" hidden><span id="dead-toast-message"></span><div class="dead-actions"><button id="toast-view">View</button><button id="toast-restart">Restart</button><button id="toast-close">Close</button><button id="toast-dismiss" aria-label="Dismiss exited terminal notification">×</button></div></div><section id="screen"><div id="terminal"></div></section>
<section id="key-tray" aria-label="Terminal keys" hidden><div id="keys"></div>
<button id="extra" aria-controls="more" aria-expanded="false">More keys</button><div id="more" hidden></div>
<button id="snippets-toggle" aria-controls="snippets" aria-expanded="false">Snippets</button><div id="snippets" hidden></div></section>
<section id="composer" hidden><div class="composer-heading"><label id="draft-label" for="draft">Prompt draft</label><button id="expand-draft" aria-controls="draft" aria-expanded="false">Expand</button></div><textarea id="draft" autocapitalize="off" spellcheck="false" placeholder="Compose or dictate a prompt…"></textarea><div class="actions"><button id="insert">Insert</button><button id="insert-run">Insert &amp; Run</button><button id="prompts">History</button><button id="dismiss">Hide draft</button></div></section></div>
<footer aria-label="Terminal controls">
<button id="keyboard"><span class="keyboard-icon" aria-hidden="true"></span><span id="keyboard-label">Keyboard</span></button>
<button id="compose"><span aria-hidden="true">✎</span>Compose</button>
<button id="read"><span aria-hidden="true">▤</span>Read / copy</button>
<button id="toggle-keys" aria-controls="key-tray" aria-expanded="false"><span class="key-icon" aria-hidden="true">•••</span>Keys</button>
</footer>
<dialog id="terminal-menu" aria-label="Terminal menu"><div class="terminal-info"><span id="grid"></span><span id="server-version"></span></div><div id="tab-details"></div>
<button id="enter-focus">Focus mode</button>
<label class="setting"><span>Compact controls</span><input id="compact-controls" type="checkbox"></label>
<label class="setting"><span>Pin snippets</span><input id="pin-snippets" type="checkbox"></label>
<label class="setting"><span>Focus in landscape</span><input id="landscape-focus" type="checkbox"></label>
<label class="setting"><span>Keep screen awake</span><input id="wake-lock" type="checkbox"></label>
<div class="setting"><label for="text-size">Text size</label><div class="size-controls"><button id="smaller" aria-label="Decrease text size">−</button><select id="text-size"><option value="6">6 px</option><option value="8">8 px</option><option value="10">10 px</option><option value="12">12 px</option><option value="14" selected>14 px</option><option value="16">16 px</option><option value="18">18 px</option><option value="20">20 px</option></select><button id="larger" aria-label="Increase text size">+</button></div></div>
<div class="setting"><label for="renderer">Renderer</label><select id="renderer"><option value="dom" selected>DOM</option><option value="canvas">Canvas</option><option value="webgl">WebGL</option></select></div>
<button id="fit-columns">Fit 80 columns</button>
<button id="copy-screen">Copy visible screen</button>
<button id="new-tab-here">New tab in current directory</button>
<div class="actions"><button id="rename-tab">Rename tab</button><button id="close-tab">Close tab</button><button id="menu-done">Done</button></div></dialog>
<dialog id="reader" aria-label="Terminal history"><div class="actions"><button id="read-close">Jump to live</button><button id="copy" disabled>Copy all</button><button id="refresh">Refresh</button><button id="follow" aria-pressed="false">Follow</button><button id="reader-fit" hidden>Fit width</button><button id="find" aria-label="Find in history" aria-expanded="false" aria-controls="find-bar"><span class="find-icon" aria-hidden="true"></span></button></div>
<section id="find-bar" aria-label="Find in history" hidden><div><input id="find-query" type="search" aria-label="Search history" placeholder="Find in history" autocapitalize="off" spellcheck="false"><button id="find-prev" aria-label="Previous match">↑</button><button id="find-next" aria-label="Next match">↓</button></div><span id="find-result" role="status"></span><button id="find-earlier" hidden>Search earlier</button></section>
<div id="copy-status" role="status"></div><div id="history-scroll"><button id="earlier" hidden>Load earlier</button><pre id="output"></pre></div></dialog>
<dialog id="prompt-dialog" aria-label="Prompt history"><div class="actions"><button id="clear-prompts">Clear history</button><button id="prompts-done">Done</button></div><div id="prompt-list"></div></dialog>
<dialog id="snippet-dialog" aria-label="Edit snippets"><p class="snippet-help">Edit snippets as JSON. Modes: run sends the text and Enter, type sends only the text, and draft inserts it into the composer.</p><textarea id="snippet-json" autocapitalize="off" spellcheck="false"></textarea><div id="snippet-error" role="status"></div><div class="actions"><button id="snippet-save">Save</button><button id="snippet-reset">Reset defaults</button><button id="snippet-cancel">Cancel</button></div></dialog>`;
document.body.append(root);
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const compactControls = element<HTMLInputElement>('compact-controls');
const pinSnippetsControl = element<HTMLInputElement>('pin-snippets');
const landscapeFocusControl = element<HTMLInputElement>('landscape-focus');
const wakeLockControl = element<HTMLInputElement>('wake-lock');
const textSize = element<HTMLSelectElement>('text-size');
const compactPreference = 'ttyp.compact-controls';
const pinSnippetsPreference = 'ttyp.pin-snippets';
const landscapeFocusPreference = 'ttyp.landscape-focus';
const wakeLockPreference = 'ttyp.wake-lock';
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
    pinSnippetsControl.checked = localStorage.getItem(pinSnippetsPreference) === 'true';
    landscapeFocusControl.checked = localStorage.getItem(landscapeFocusPreference) === 'true';
    wakeLockControl.checked = localStorage.getItem(wakeLockPreference) === 'true';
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
    allowProposedApi: true,
});
const fit = new FitAddon();
term.loadAddon(fit);
term.loadAddon(new Unicode11Addon());
term.unicode.activeVersion = '11';
term.loadAddon(new WebLinksAddon());
term.open(element('terminal'));
const rendererSelect = element<HTMLSelectElement>('renderer');
const rendererPreference = 'ttyp.renderer';
let canvasRenderer: CanvasAddon | undefined;
let webglRenderer: WebglAddon | undefined;
function disposeRenderer(addon: CanvasAddon | WebglAddon | undefined) {
    try {
        addon?.dispose();
    } catch {
        return;
    }
}
function disposeRenderers() {
    disposeRenderer(canvasRenderer);
    canvasRenderer = undefined;
    disposeRenderer(webglRenderer);
    webglRenderer = undefined;
}
function refreshRenderer() {
    term.refresh(0, Math.max(0, term.rows - 1));
    layout();
}
function setRenderer(type: string) {
    disposeRenderers();
    if (type === 'canvas' || type === 'webgl') {
        try {
            if (type === 'canvas') {
                canvasRenderer = new CanvasAddon();
                term.loadAddon(canvasRenderer);
            } else {
                webglRenderer = new WebglAddon();
                webglRenderer.onContextLoss(() => {
                    webglRenderer?.dispose();
                    webglRenderer = undefined;
                    rendererSelect.value = 'dom';
                    savePreference(rendererPreference, 'dom');
                });
                term.loadAddon(webglRenderer);
            }
        } catch {
            disposeRenderers();
            rendererSelect.value = 'dom';
            savePreference(rendererPreference, 'dom');
        }
    }
    refreshRenderer();
}
try {
    const savedRenderer = localStorage.getItem(rendererPreference);
    if (savedRenderer && Array.from(rendererSelect.options).some(option => option.value === savedRenderer))
        rendererSelect.value = savedRenderer;
} catch {
    rendererSelect.value = 'dom';
}
rendererSelect.onchange = () => {
    setRenderer(rendererSelect.value);
    savePreference(rendererPreference, rendererSelect.value);
};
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
let writtenOutput = 0;
let pendingOutput = 0;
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
let lastFullState = 0;
let resizeStateTimer: number | undefined;
const fullStateInterval = 10000;
const draftsSessionKey = 'ttyp.session.drafts';
const draftRequestsSessionKey = 'ttyp.session.draft-requests';
const promptHistorySessionKey = 'ttyp.session.prompt-history';
const readingSessionKey = 'ttyp.session.reading-places';
const activitySessionKey = 'ttyp.session.activity-seen';
function sessionGet<T>(key: string): T | undefined {
    try {
        const value = sessionStorage.getItem(key);
        return value ? (JSON.parse(value) as T) : undefined;
    } catch {
        return undefined;
    }
}
function sessionSet(key: string, value: unknown) {
    try {
        sessionStorage.setItem(key, JSON.stringify(value));
    } catch {
        return;
    }
}
interface TabState {
    id: string;
    name: string;
    active: boolean;
    command?: string;
    path?: string;
    dead?: boolean;
    deadStatus?: number;
    bell?: boolean;
    activityAt?: number;
    silence?: boolean;
}
let tabs: TabState[] = [];
const seenActivity = new Map<string, number>(
    Object.entries(sessionGet<Record<string, number>>(activitySessionKey) ?? {}).filter(([, time]) =>
        Number.isFinite(time)
    )
);
function saveSeenActivity() {
    sessionSet(activitySessionKey, Object.fromEntries(seenActivity));
}
const drafts = new Map<string, string>(Object.entries(sessionGet<Record<string, string>>(draftsSessionKey) ?? {}));
interface DraftRequest {
    text: string;
    id: string;
}
const storedDraftRequests = sessionGet<Record<string, DraftRequest>>(draftRequestsSessionKey) ?? {};
const draftRequests = new Map<string, DraftRequest>(
    Object.entries(storedDraftRequests).filter(
        ([, item]) => item && typeof item.text === 'string' && typeof item.id === 'string' && item.id.length >= 8
    )
);
function saveDraftRequests() {
    sessionSet(draftRequestsSessionKey, Object.fromEntries(draftRequests));
}
function submissionRequestId(tab: string, text: string) {
    const existing = draftRequests.get(tab);
    if (existing?.text === text) return existing.id;
    const id =
        globalThis.crypto?.randomUUID?.() ??
        `ttyp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    draftRequests.set(tab, { text, id });
    saveDraftRequests();
    return id;
}
const draft = element<HTMLTextAreaElement>('draft');
const composer = element('composer');
const draftLabel = element('draft-label');
const keyboardLabel = element('keyboard-label');
const insert = element<HTMLButtonElement>('insert');
const insertRun = element<HTMLButtonElement>('insert-run');
const promptDialog = element<HTMLDialogElement>('prompt-dialog');
const promptList = element('prompt-list');
interface PromptHistoryItem {
    text: string;
    time: number;
    tab: string;
}
let promptHistory = (sessionGet<PromptHistoryItem[]>(promptHistorySessionKey) ?? []).filter(
    item => item && typeof item.text === 'string' && typeof item.tab === 'string' && Number.isFinite(item.time)
);
function saveDrafts() {
    sessionSet(draftsSessionKey, Object.fromEntries(drafts));
}
function savePromptHistory() {
    let total = 0;
    promptHistory = promptHistory.filter(item => {
        total += item.text.length;
        return total <= 150000;
    });
    sessionSet(promptHistorySessionKey, promptHistory.slice(0, 30));
    promptHistory = promptHistory.slice(0, 30);
}
function addPromptHistory(text: string, tab: string) {
    if (!text || promptHistory[0]?.text === text) return;
    promptHistory.unshift({ text, time: Date.now(), tab });
    savePromptHistory();
}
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
function restoreReadingPlaces() {
    const places = new Map<string, ReadingPlace>();
    let generation = 0;
    const stored = sessionGet<Record<string, ReadingPlace>>(readingSessionKey) ?? {};
    for (const [id, place] of Object.entries(stored)) {
        if (!place || typeof place.text !== 'string' || !Number.isFinite(place.generation)) continue;
        generation = Math.max(generation, place.generation);
        places.set(id, {
            styles: Array.isArray(place.styles) ? place.styles : undefined,
            generation: place.generation,
            text: place.text,
            pending: false,
            earlier: false,
            partial: Boolean(place.partial || place.earlier),
            top: Number.isFinite(place.top) ? place.top : 0,
            anchor:
                place.anchor && Number.isFinite(place.anchor.offset) && Number.isFinite(place.anchor.inset)
                    ? { offset: place.anchor.offset, inset: place.anchor.inset }
                    : undefined,
        });
    }
    return { places, generation };
}
const restoredReading = restoreReadingPlaces();
const readingPlaces = restoredReading.places;
let readerGeneration = restoredReading.generation;
function saveReadingPlaces() {
    const stored: Record<string, ReadingPlace> = {};
    let size = 0;
    for (const [id, place] of readingPlaces) {
        if (place.text === undefined || place.text.length > 600000) continue;
        const copy: ReadingPlace = { ...place, pending: false, earlier: false };
        let serialized = JSON.stringify(copy);
        if (serialized.length > 200000 && copy.styles) {
            copy.styles = undefined;
            serialized = JSON.stringify(copy);
        }
        if (size + serialized.length > 900000) break;
        size += serialized.length;
        stored[id] = copy;
    }
    sessionSet(readingSessionKey, stored);
}
const earlier = element<HTMLButtonElement>('earlier');
const refresh = element<HTMLButtonElement>('refresh');
let historyOffset: number | undefined;
let flight: { op: string; fields: Record<string, unknown> } | undefined;
const queue: { op: string; fields: Record<string, unknown> }[] = [];
let activity = true;
let stopKeyRepeat: (() => void) | undefined;

function refreshStateSoon() {
    window.clearTimeout(resizeStateTimer);
    resizeStateTimer = window.setTimeout(() => {
        if (management?.readyState !== WebSocket.OPEN) return;
        if (busy) refreshStateSoon();
        else request('state');
    }, 250);
}
function layout() {
    const previousWantedCols = wantedCols;
    const previousWantedRows = wantedRows;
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
    if (wantedCols !== previousWantedCols || wantedRows !== previousWantedRows) refreshStateSoon();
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
    if (op === 'state') window.clearTimeout(resizeStateTimer);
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
function writeTerminal(data: Uint8Array) {
    writtenOutput += data.length;
    if (writtenOutput <= 100000) {
        term.write(data);
        return;
    }
    term.write(data, () => {
        pendingOutput = Math.max(pendingOutput - 1, 0);
        if (pendingOutput < 4 && terminal?.readyState === WebSocket.OPEN) terminal.send(encoder.encode('3'));
    });
    pendingOutput++;
    writtenOutput = 0;
    if (pendingOutput > 10 && terminal?.readyState === WebSocket.OPEN) terminal.send(encoder.encode('2'));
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
        writeTerminal(bytes.subarray(1));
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
        writtenOutput = 0;
        pendingOutput = 0;
        resetKeys();
        if (tabs.length && !stopped) {
            status('Reconnecting…');
            management?.close();
        }
    };
}
let audioContext: AudioContext | undefined;
let attentionInitialized = false;
const previousAttention = new Map<string, string>();
function syncSeenActivity() {
    let changed = false;
    for (const id of Array.from(seenActivity.keys())) {
        if (!tabs.some(tab => tab.id === id)) {
            seenActivity.delete(id);
            changed = true;
        }
    }
    for (const tab of tabs) {
        if (!tab.activityAt) continue;
        const seen = seenActivity.get(tab.id);
        if (seen === undefined || (tab.active && tab.activityAt > seen)) {
            seenActivity.set(tab.id, tab.activityAt);
            changed = true;
        }
    }
    if (changed) saveSeenActivity();
}
function attentionKind(tab: TabState) {
    if (tab.dead) return 'dead';
    if (!tab.active && tab.bell) return 'bell';
    if (!tab.active && tab.activityAt && tab.activityAt > (seenActivity.get(tab.id) ?? 0)) return 'activity';
    return '';
}
function prepareAttentionSound() {
    try {
        audioContext ??= new AudioContext();
        void audioContext.resume();
    } catch {
        return;
    }
}
let lastAttentionSound = 0;
function playAttentionSound() {
    if (document.hidden || Date.now() - lastAttentionSound < 750) return;
    lastAttentionSound = Date.now();
    try {
        audioContext ??= new AudioContext();
        void audioContext.resume();
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.frequency.value = 880;
        gain.gain.setValueAtTime(0.035, audioContext.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + 0.16);
        oscillator.connect(gain).connect(audioContext.destination);
        oscillator.start();
        oscillator.stop(audioContext.currentTime + 0.17);
    } catch {
        return;
    }
}
function updateAttentionAlerts() {
    const current = new Map<string, string>();
    let alert = false;
    for (const tab of tabs) {
        const kind = attentionKind(tab);
        if (!kind) continue;
        current.set(tab.id, kind);
        const changed = previousAttention.get(tab.id) !== kind;
        if ((kind === 'bell' || kind === 'dead') && changed) alert = true;
        if (kind === 'dead' && changed && attentionInitialized) queueDeadToast(tab);
    }
    if (alert && attentionInitialized) playAttentionSound();
    previousAttention.clear();
    for (const [id, kind] of current) previousAttention.set(id, kind);
    attentionInitialized = true;
}
function openTabMenu(id: string) {
    menuTab = id;
    const tab = tabs.find(item => item.id === menuTab);
    const details = [tab?.command, tab?.path].filter(Boolean).join(' · ');
    element('tab-details').textContent = details;
    element<HTMLButtonElement>('rename-tab').disabled = !menuTab;
    element<HTMLButtonElement>('close-tab').disabled = !menuTab;
    if (!menu.open) menu.showModal();
}
const deadBanner = element('dead-banner');
const deadMessage = element('dead-message');
const restartTab = element<HTMLButtonElement>('restart-tab');
const closeDeadTab = element<HTMLButtonElement>('close-dead-tab');
let deadBannerTab = '';
function deadStatusMessage(tab: TabState) {
    if (tab.deadStatus === undefined || tab.deadStatus < 0) return 'Process exited.';
    return tab.deadStatus ? `Process exited with status ${tab.deadStatus}.` : 'Process exited cleanly.';
}
function updateDeadBanner() {
    const tab = tabs.find(item => item.active && item.dead);
    deadBannerTab = tab?.id ?? '';
    deadBanner.hidden = !tab;
    restartTab.disabled = closeDeadTab.disabled = !tab;
    if (tab) deadMessage.textContent = deadStatusMessage(tab);
}
const deadToast = element('dead-toast');
const deadToastMessage = element('dead-toast-message');
const toastView = element<HTMLButtonElement>('toast-view');
const toastRestart = element<HTMLButtonElement>('toast-restart');
const toastClose = element<HTMLButtonElement>('toast-close');
const toastDismiss = element<HTMLButtonElement>('toast-dismiss');
const toastButtons = [toastView, toastRestart, toastClose, toastDismiss];
let deadToastTab = '';
const deadToastQueue: string[] = [];
function inactiveDeadTab(id: string) {
    const tab = tabs.find(item => item.id === id);
    return tab?.dead && !tab.active ? tab : undefined;
}
function updateDeadToast() {
    let tab = deadToastTab ? inactiveDeadTab(deadToastTab) : undefined;
    if (!tab) {
        deadToastTab = '';
        while (deadToastQueue.length) {
            const candidate = inactiveDeadTab(deadToastQueue.shift() ?? '');
            if (candidate) {
                deadToastTab = candidate.id;
                tab = candidate;
                break;
            }
        }
    }
    deadToast.hidden = !tab;
    for (const button of toastButtons) button.disabled = !tab;
    if (!tab) return;
    const additional = deadToastQueue.filter(id => inactiveDeadTab(id)).length;
    deadToastMessage.textContent = `${tab.name}: ${deadStatusMessage(tab)}${
        additional ? ` (+${additional} more)` : ''
    }`;
}
function queueDeadToast(tab: TabState) {
    if (tab.active || deadToastTab === tab.id || deadToastQueue.includes(tab.id)) return;
    deadToastQueue.push(tab.id);
}
function updateTabs() {
    syncSeenActivity();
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
            let pressTimer: number | undefined;
            let longPress = false;
            button.addEventListener('pointerdown', event => {
                if (!event.isPrimary || event.button !== 0) return;
                longPress = false;
                window.clearTimeout(pressTimer);
                pressTimer = window.setTimeout(() => {
                    longPress = true;
                    openTabMenu(tab.id);
                }, 550);
            });
            for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const)
                button.addEventListener(type, () => window.clearTimeout(pressTimer));
            button.onclick = () => {
                if (longPress) {
                    longPress = false;
                    return;
                }
                request('select', { id: tab.id });
            };
        }
        if (button.textContent !== tab.name) button.textContent = tab.name;
        if (button.ariaPressed !== String(tab.active)) button.ariaPressed = String(tab.active);
        const attention = attentionKind(tab);
        if (attention) {
            const description = attention === 'dead' ? 'process exited' : `${attention} detected`;
            button.dataset.attention = attention;
            button.title = `${tab.name}: ${description}`;
            button.ariaLabel = `${tab.name}, ${description}`;
        } else {
            delete button.dataset.attention;
            button.removeAttribute('title');
            button.removeAttribute('aria-label');
        }
        if (strip.children[index] !== button) strip.insertBefore(button, strip.children.item(index));
    });
    updateAttentionAlerts();
    if (selected && active !== selected)
        strip.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (active !== selected) resetKeys();
    active = selected;
    updateDeadBanner();
    updateDeadToast();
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
            const completeRequest = () => {
                flight = undefined;
                const next = queue.shift();
                if (next) request(next.op, next.fields);
                updateInsert();
            };
            const version = state.version ? `ttyp ${state.version}` : '';
            if (serverVersion.textContent !== version) serverVersion.textContent = version;
            if (!Array.isArray(state.tabs)) {
                completeRequest();
                return;
            }
            lastFullState = Date.now();
            tabs = state.tabs;
            let removedReadingPlace = false;
            for (const id of readingPlaces.keys()) {
                if (!tabs.some(tab => tab.id === id)) {
                    readingPlaces.delete(id);
                    removedReadingPlace = true;
                }
            }
            if (removedReadingPlace) saveReadingPlaces();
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
            if (flight?.op === 'capture' && flight.fields.visible) {
                if (!state.error && typeof state.text === 'string') void copyVisibleText(state.text);
                else void copyVisibleText(visibleScreenText());
            }
            if ((flight?.op === 'insert' || flight?.op === 'insert-run') && !state.error) {
                const id = String(flight.fields.id);
                const text = typeof flight.fields.text === 'string' ? flight.fields.text : '';
                addPromptHistory(text, tabs.find(tab => tab.id === id)?.name ?? id);
                if (drafts.get(id) === flight.fields.text) drafts.delete(id);
                if (draftRequests.get(id)?.text === text) {
                    draftRequests.delete(id);
                    saveDraftRequests();
                }
                if (draftId === id && draft.value === flight.fields.text) draft.value = '';
                saveDrafts();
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
                    saveReadingPlaces();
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
                    } else if (followReader && flight.op === 'capture') {
                        historyScroll.scrollTop = historyScroll.scrollHeight;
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
            completeRequest();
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
    prepareAttentionSound();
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
term.onBell(() => playAttentionSound());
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
key('Ctrl+R', '\x12');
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
const snippetsToggle = element('snippets-toggle');
const snippetButtons = element('snippets');
type SnippetMode = 'run' | 'type' | 'draft';
interface Snippet {
    label: string;
    text: string;
    mode: SnippetMode;
}
const snippetPreference = 'ttyp.snippets';
const defaultSnippets: Snippet[] = [
    { label: 'Yes', text: 'yes', mode: 'run' },
    { label: 'No', text: 'no', mode: 'run' },
    { label: 'Continue', text: 'continue', mode: 'run' },
    { label: '/btw', text: '/btw ', mode: 'draft' },
];
function normalizeSnippets(value: unknown) {
    if (!Array.isArray(value)) throw new Error('Use a JSON array of snippets.');
    return value.slice(0, 16).map((item, index) => {
        const snippet = item as Partial<Snippet>;
        if (
            !snippet ||
            typeof snippet.label !== 'string' ||
            !snippet.label.trim() ||
            snippet.label.length > 32 ||
            typeof snippet.text !== 'string' ||
            !snippet.text ||
            snippet.text.length > 4000 ||
            !['run', 'type', 'draft'].includes(String(snippet.mode))
        )
            throw new Error(`Snippet ${index + 1} needs a label, text, and a mode of run, type, or draft.`);
        return { label: snippet.label.trim(), text: snippet.text, mode: snippet.mode as SnippetMode };
    });
}
function loadSnippets() {
    try {
        const saved = localStorage.getItem(snippetPreference);
        return saved ? normalizeSnippets(JSON.parse(saved)) : defaultSnippets.map(snippet => ({ ...snippet }));
    } catch {
        return defaultSnippets.map(snippet => ({ ...snippet }));
    }
}
let snippets = loadSnippets();
function saveSnippets() {
    savePreference(snippetPreference, JSON.stringify(snippets));
}
function insertSnippetInDraft(text: string) {
    if (!active) return;
    if (!keyTray.hidden) toggleKeys.click();
    if (composer.hidden) {
        draftId = active;
        draft.value = drafts.get(draftId) ?? '';
        composer.hidden = false;
    }
    const start = draft.selectionStart ?? draft.value.length;
    const end = draft.selectionEnd ?? start;
    draft.setRangeText(text, start, end, 'end');
    drafts.set(draftId, draft.value);
    saveDrafts();
    updateInsert();
    draft.focus();
}
function runSnippet(snippet: Snippet) {
    if (snippet.mode === 'draft') insertSnippetInDraft(snippet.text);
    else send(snippet.mode === 'run' ? `${snippet.text}\r` : snippet.text);
}
function renderSnippets() {
    snippetButtons.replaceChildren();
    for (const snippet of snippets) {
        const button = document.createElement('button');
        button.addEventListener('mousedown', event => event.preventDefault());
        const label = document.createElement('span');
        label.textContent = snippet.label;
        const mode = document.createElement('span');
        mode.className = 'snippet-mode';
        mode.textContent = snippet.mode === 'run' ? '⏎' : snippet.mode === 'type' ? 'abc' : '✎';
        button.append(label, mode);
        button.onclick = () => runSnippet(snippet);
        snippetButtons.append(button);
    }
    const edit = document.createElement('button');
    edit.className = 'edit-snippets';
    edit.textContent = 'Edit snippets';
    edit.onclick = () => {
        element<HTMLTextAreaElement>('snippet-json').value = JSON.stringify(snippets, null, 2);
        element('snippet-error').textContent = '';
        element<HTMLDialogElement>('snippet-dialog').showModal();
    };
    snippetButtons.append(edit);
}
function showSnippets(show: boolean) {
    snippetButtons.hidden = !show;
    snippetsToggle.setAttribute('aria-expanded', String(show));
}
snippetsToggle.onclick = () => showSnippets(snippetButtons.hidden);
element('snippet-save').onclick = () => {
    const editor = element<HTMLTextAreaElement>('snippet-json');
    try {
        snippets = normalizeSnippets(JSON.parse(editor.value));
        saveSnippets();
        renderSnippets();
        element<HTMLDialogElement>('snippet-dialog').close();
    } catch (error) {
        element('snippet-error').textContent = error instanceof Error ? error.message : String(error);
    }
};
element('snippet-reset').onclick = () => {
    snippets = defaultSnippets.map(snippet => ({ ...snippet }));
    saveSnippets();
    renderSnippets();
    element<HTMLTextAreaElement>('snippet-json').value = JSON.stringify(snippets, null, 2);
    element('snippet-error').textContent = 'Defaults restored.';
};
element('snippet-cancel').onclick = () => element<HTMLDialogElement>('snippet-dialog').close();
renderSnippets();
for (const toggle of [toggleKeys, extraKeys, snippetsToggle])
    toggle.addEventListener('mousedown', event => event.preventDefault());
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
    if (show && pinSnippetsControl.checked) showSnippets(true);
    if (!show) {
        resetKeys();
        showMoreKeys(false);
        showSnippets(false);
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
pinSnippetsControl.onchange = () => {
    savePreference(pinSnippetsPreference, String(pinSnippetsControl.checked));
    if (pinSnippetsControl.checked && !keyTray.hidden) showSnippets(true);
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
function visibleScreenText() {
    const buffer = term.buffer.active;
    const lines: string[] = [];
    for (let row = 0; row < term.rows; row++) {
        const line = buffer.getLine(buffer.viewportY + row);
        if (line) lines.push(line.translateToString(true));
    }
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return lines.join('\n');
}
async function copyVisibleText(text: string) {
    try {
        await navigator.clipboard.writeText(text);
        status('Copied visible screen.');
        menu.close();
    } catch {
        status('Could not copy the visible screen.');
    }
}
element('copy-screen').onclick = () => {
    if (!request('capture', { id: menuTab || active, visible: 1 })) void copyVisibleText(visibleScreenText());
};
element('new').onclick = () => request('create');
element('new-tab-here').onclick = () => {
    if (request('create', { here: 1 })) menu.close();
};
element('menu').onclick = () => openTabMenu(active);
const restoreControls = element<HTMLButtonElement>('restore-controls');
let automaticFocus = false;
let automaticFocusBlocked = false;
function setFocusMode(enabled: boolean) {
    resetKeys();
    root.classList.toggle('focus-mode', enabled);
    restoreControls.hidden = !enabled;
    if (enabled) restoreControls.focus({ preventScroll: true });
    layout();
}
function updateLandscapeFocus() {
    if (!phone) return;
    if (!landscape.matches) automaticFocusBlocked = false;
    if (!landscapeFocusControl.checked || !landscape.matches) {
        if (automaticFocus) {
            automaticFocus = false;
            setFocusMode(false);
        }
        return;
    }
    if (!automaticFocusBlocked && !root.classList.contains('focus-mode')) {
        automaticFocus = true;
        setFocusMode(true);
    }
}
element('enter-focus').onclick = () => {
    menu.close();
    setFocusMode(true);
};
restoreControls.onclick = () => {
    if (automaticFocus) {
        automaticFocus = false;
        automaticFocusBlocked = true;
    }
    setFocusMode(false);
    element('menu').focus({ preventScroll: true });
};
landscapeFocusControl.onchange = () => {
    savePreference(landscapeFocusPreference, String(landscapeFocusControl.checked));
    updateLandscapeFocus();
};
landscape.addEventListener('change', updateLandscapeFocus);
updateLandscapeFocus();
let wakeLockSentinel: WakeLockSentinel | undefined;
async function requestWakeLock() {
    if (!wakeLockControl.checked || document.hidden || wakeLockSentinel || !('wakeLock' in navigator)) return;
    try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (!wakeLockControl.checked) {
            void sentinel.release();
            return;
        }
        wakeLockSentinel = sentinel;
        sentinel.addEventListener('release', () => {
            if (wakeLockSentinel === sentinel) wakeLockSentinel = undefined;
        });
    } catch {
        wakeLockControl.checked = false;
        savePreference(wakeLockPreference, 'false');
        status('This browser could not keep the screen awake.');
    }
}
wakeLockControl.onchange = () => {
    savePreference(wakeLockPreference, String(wakeLockControl.checked));
    if (wakeLockControl.checked) void requestWakeLock();
    else if (wakeLockSentinel) void wakeLockSentinel.release();
};
if (!('wakeLock' in navigator)) {
    wakeLockControl.checked = false;
    wakeLockControl.disabled = true;
} else if (wakeLockControl.checked) void requestWakeLock();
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
restartTab.onclick = () => {
    if (deadBannerTab && request('restart', { id: deadBannerTab })) restartTab.disabled = closeDeadTab.disabled = true;
};
closeDeadTab.onclick = () => {
    if (deadBannerTab && request('close', { id: deadBannerTab })) restartTab.disabled = closeDeadTab.disabled = true;
};
function requestToastAction(op: 'restart' | 'close') {
    if (deadToastTab && request(op, { id: deadToastTab })) for (const button of toastButtons) button.disabled = true;
}
toastRestart.onclick = () => requestToastAction('restart');
toastClose.onclick = () => requestToastAction('close');
toastView.onclick = () => {
    if (deadToastTab && request('select', { id: deadToastTab })) {
        deadToastTab = '';
        updateDeadToast();
    }
};
toastDismiss.onclick = () => {
    deadToastTab = '';
    updateDeadToast();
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
    saveDrafts();
    updateInsert();
};
element('dismiss').onclick = () => {
    composer.hidden = true;
};
function submitDraft(op: 'insert' | 'insert-run') {
    const text = draft.value;
    if (request(op, { id: draftId, text, requestId: submissionRequestId(draftId, text) })) updateInsert();
}
insert.onclick = () => submitDraft('insert');
insertRun.onclick = () => submitDraft('insert-run');
function showPromptHistory() {
    promptList.replaceChildren();
    if (!promptHistory.length) {
        const empty = document.createElement('p');
        empty.className = 'empty-prompts';
        empty.textContent = 'Composer submissions you insert successfully will appear here for this browser session.';
        promptList.append(empty);
    }
    promptHistory.forEach(item => {
        const choice = document.createElement('button');
        choice.className = 'prompt-choice';
        const text = document.createElement('span');
        text.className = 'prompt-text';
        text.textContent = item.text;
        const meta = document.createElement('span');
        meta.className = 'prompt-meta';
        meta.textContent = `${item.tab} · ${new Date(item.time).toLocaleString()}`;
        choice.append(text, meta);
        choice.onclick = () => {
            draft.value = item.text;
            drafts.set(draftId, draft.value);
            saveDrafts();
            updateInsert();
            promptDialog.close();
            draft.focus();
        };
        promptList.append(choice);
    });
    promptDialog.showModal();
}
element('prompts').onclick = showPromptHistory;
element('prompts-done').onclick = () => promptDialog.close();
element('clear-prompts').onclick = () => {
    if (!promptHistory.length || !confirm('Clear composer prompt history for this browser session?')) return;
    promptHistory = [];
    savePromptHistory();
    promptDialog.close();
};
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
const follow = element<HTMLButtonElement>('follow');
let followReader = false;
function setFollowReader(enabled: boolean) {
    followReader = enabled;
    follow.setAttribute('aria-pressed', String(enabled));
}
follow.onclick = () => {
    setFollowReader(!followReader);
    if (followReader) captureHistory();
};
setInterval(() => {
    if (!followReader || !dialog.open) return;
    const place = readingPlaces.get(readId);
    const queued = [flight, ...queue].some(
        action =>
            action &&
            ['capture', 'earlier'].includes(action.op) &&
            action.fields.id === readId &&
            action.fields.generation === place?.generation
    );
    if (place && !place.pending && !queued) captureHistory();
}, 2500);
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
    saveReadingPlaces();
}
element('read').onclick = () => showHistory();
dialog.addEventListener('cancel', rememberReadingPlace);
dialog.addEventListener('close', () => {
    if (!dialog.open) {
        setFollowReader(false);
        closeFind();
    }
});
refresh.onclick = () => captureHistory();
earlier.onclick = () => captureHistory(true);
element('read-close').onclick = () => {
    rememberReadingPlace();
    dialog.close();
    term.scrollToBottom();
};
const terminalScreen = element('screen');
let touchStart: { x: number; y: number; edge: boolean } | undefined;
function selectAdjacentTab(direction: number) {
    const index = tabs.findIndex(tab => tab.active);
    const target = tabs[index + direction];
    if (target) request('select', { id: target.id });
}
function fingerDistance(touches: TouchList) {
    return Math.hypot(touches[1].clientX - touches[0].clientX, touches[1].clientY - touches[0].clientY);
}
function firstVisibleCharacter(inset = 2) {
    const rect = historyScroll.getBoundingClientRect();
    const range = document.caretRangeFromPoint?.(rect.left + 2, rect.top + inset);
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
    const minimumSize = phone ? 6 : 12;
    const size = Math.max(minimumSize, Math.min(20, Math.floor((16 * width) / Math.max(1, naturalWidth))));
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
    let pinch: { distance: number; size: number; anchor?: Range; anchorY?: number; anchorRatio?: number } | undefined;
    surface.addEventListener(
        'touchstart',
        event => {
            pinch = undefined;
            if (event.touches.length === 2) {
                const distance = fingerDistance(event.touches);
                if (distance > 0) {
                    const anchor = reading ? firstVisibleCharacter() : undefined;
                    const anchorRect = anchor?.getBoundingClientRect();
                    const anchorY = anchorRect ? historyScroll.getBoundingClientRect().top + 2 : undefined;
                    pinch = {
                        distance,
                        size: reading ? parseFloat(getComputedStyle(output).fontSize) : Number(textSize.value),
                        anchor,
                        anchorY,
                        anchorRatio:
                            anchorRect && anchorY !== undefined && anchorRect.height
                                ? (anchorY - anchorRect.top) / anchorRect.height
                                : undefined,
                    };
                }
                event.preventDefault();
            }
        },
        { capture: true, passive: false }
    );
    const correctPinchAnchor = () => {
        if (!reading || !pinch?.anchor || pinch.anchorY === undefined || pinch.anchorRatio === undefined) return;
        const rect = pinch.anchor.getBoundingClientRect();
        historyScroll.scrollTop += rect.top - (pinch.anchorY - pinch.anchorRatio * rect.height);
    };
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
            readerSize = nearest.value;
            readerFit.hidden = false;
            root.style.setProperty('--reader-font-size', `${readerSize}px`);
            savePreference(readerSizePreference, readerSize);
            correctPinchAnchor();
        },
        { capture: true, passive: false }
    );
    surface.addEventListener(
        'touchend',
        () => {
            if (!reading || !pinch) return;
            correctPinchAnchor();
            requestAnimationFrame(() => {
                correctPinchAnchor();
                requestAnimationFrame(correctPinchAnchor);
                pinch = undefined;
            });
        },
        { capture: true, passive: true }
    );
}
terminalScreen.addEventListener(
    'touchstart',
    event => {
        const touch = event.touches[0];
        const edge = touch.clientX < 28 || touch.clientX > terminalScreen.clientWidth - 28;
        touchStart =
            event.touches.length === 1 && (edge || terminalScreen.scrollTop === 0)
                ? { x: touch.clientX, y: touch.clientY, edge }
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
        const horizontal = touch.clientX - start.x;
        const offset = touch.clientY - start.y;
        if (
            start.edge &&
            term.modes.mouseTrackingMode === 'none' &&
            Math.abs(horizontal) >= 72 &&
            Math.abs(horizontal) > Math.abs(offset) * 1.5
        )
            selectAdjacentTab(horizontal < 0 ? 1 : -1);
        else if (offset >= 48 && offset > Math.abs(horizontal)) showHistory(offset);
    },
    { capture: true, passive: true }
);
function wheelPixels(event: WheelEvent) {
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? historyScroll.clientHeight : 1;
    return event.deltaY * unit;
}
let wheelBack = 0;
let wheelReset: number | undefined;
terminalScreen.addEventListener(
    'wheel',
    event => {
        if (
            dialog.open ||
            event.deltaY >= 0 ||
            event.ctrlKey ||
            event.metaKey ||
            term.modes.mouseTrackingMode !== 'none'
        )
            return;
        event.preventDefault();
        event.stopPropagation();
        wheelBack += Math.abs(wheelPixels(event));
        window.clearTimeout(wheelReset);
        wheelReset = window.setTimeout(() => {
            wheelBack = 0;
        }, 180);
        if (wheelBack >= 48) {
            const offset = Math.min(180, Math.round(wheelBack));
            wheelBack = 0;
            window.clearTimeout(wheelReset);
            showHistory(offset);
        }
    },
    { capture: true, passive: false }
);
document.addEventListener(
    'wheel',
    event => {
        if (!dialog.open || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        event.stopPropagation();
        historyScroll.scrollTop += wheelPixels(event);
    },
    { capture: true, passive: false }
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
    else {
        resume();
        void requestWakeLock();
    }
});
window.addEventListener('pagehide', () => {
    resetKeys();
    if (dialog.open) rememberReadingPlace();
    saveDrafts();
    saveReadingPlaces();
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
    else if (!busy && management?.readyState === WebSocket.OPEN) {
        if (document.hidden && Date.now() - lastResponse < 15000) return;
        request(!document.hidden && Date.now() - lastFullState >= fullStateInterval ? 'state' : 'ping');
    }
}, 5000);
void document.fonts.load(`${term.options.fontSize}px "TTYD Nerd Font"`).then(() => {
    layout();
    if (rendererSelect.value !== 'dom') setRenderer(rendererSelect.value);
});
layout();
void connect();
