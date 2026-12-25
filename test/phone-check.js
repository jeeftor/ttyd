// Real server + tmux integration. Uses a disposable, uniquely named tmux server.
const assert = require('node:assert/strict');
const {spawn, execFileSync} = require('node:child_process');
const {once} = require('node:events');
const {readFileSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const WebSocket = require('ws');
const binary = process.env.TTYP_BINARY || './build-phone/ttyp';
const socketName = `ttyp-test-${process.pid}`;
const port = 17862;
const origin = `http://127.0.0.1:${port}`;
const basePath = '/mobile';
const historyLimit = () => execFileSync('tmux',['-L',socketName,'display-message','-p','-t','phone','#{history_limit}'],{encoding:'utf8'}).trim();
let server;
const sockets = [];
function start() {
    server = spawn(binary, ['-i', '127.0.0.1', '-p', String(port), '--tmux-socket', socketName, '--base-path', basePath], {stdio: ['ignore', 'ignore', 'pipe']});
    server.stderr.on('data', data => { if(process.env.DEBUG) process.stderr.write(data); });
}
async function ready() {
    for(let i=0; i<100; i++) {
        try {const r = await fetch(`${origin}${basePath}/token`); if(r.ok)return;} catch {}
        await delay(100);
    }
    throw Error('Server did not start');
}
async function verifyIcons() {
    const html = await (await fetch(`${origin}${basePath}/`)).text();
    const favicon = readFileSync('html/src/ttyp-favicon.png').toString('base64');
    assert.ok(html.includes(`data:image/png;base64,${favicon}`));
    const artwork = readFileSync('html/src/ttyp-apple-touch-icon.png');
    const revision = require('node:crypto').createHash('sha256').update(artwork).digest('hex').slice(0,12);
    assert.ok(html.includes(`href="apple-touch-icon.png?v=${revision}"`));
    const icon = await fetch(`${origin}${basePath}/apple-touch-icon.png?v=${revision}`);
    assert.equal(icon.status,200);
    assert.equal(icon.headers.get('content-type'),'image/png');
    assert.deepEqual(Buffer.from(await icon.arrayBuffer()),readFileSync('html/src/ttyp-apple-touch-icon.png'));
    assert.ok(html.includes('rel="manifest" href="manifest.webmanifest"'));
    const manifest = await fetch(`${origin}${basePath}/manifest.webmanifest`);
    assert.equal(manifest.status,200);
    assert.equal(manifest.headers.get('content-type'),'application/manifest+json');
    const data = await manifest.json();
    assert.equal(data.display,'standalone');
    assert.equal(data.icons[0].src,'apple-touch-icon.png');
}
async function manage(phone, cols, rows) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${basePath}/ws`, 'tty', {origin});
    sockets.push(ws); await once(ws, 'open');
    ws.send(Buffer.from(JSON.stringify({AuthToken:'', manage:true})));
    return async (op, fields={}) => {
        const response = once(ws, 'message');
        ws.send(JSON.stringify({op, phone, cols, rows, ...fields}));
        const [data] = await Promise.race([response, delay(15000).then(()=>{throw Error(`Timeout: ${op}`);})]);
        return JSON.parse(data);
    };
}
(async()=>{
    start(); await ready();
    await verifyIcons();
    const forbidden = new WebSocket(`ws://127.0.0.1:${port}${basePath}/ws`, 'tty', {origin:'https://untrusted.example'});
    const denied = await new Promise(resolve => { forbidden.on('unexpected-response', (_,response)=>{resolve(response.statusCode);response.destroy();}); forbidden.on('error',()=>resolve(403)); });
    assert.notEqual(denied,101);
    const phone = await manage(1, 42, 20);
    let state = await phone('state'); assert.equal(state.tabs.length,1);
    assert.equal(historyLimit(),'5000');
    assert.equal(typeof state.tabs[0].command,'string');
    assert.ok(state.tabs[0].path.startsWith('/'));
    assert.ok(state.tabs[0].activityAt>0);
    const pong = await phone('ping');
    assert.equal(pong.pong,true);
    assert.equal(pong.tabs,undefined);
    const first = state.tabs[0].id;
    const desktop = await manage(0, 120, 40);
    state = await desktop('state'); assert.equal(state.cols,42); assert.equal(state.rows,20);
    state = await phone('create'); assert.equal(state.tabs.length,2);
    const second = state.tabs.find(t=>t.id!==first).id;
    await phone('rename', {id: second, name:'Devin test'});
    await phone('select', {id:first});
    state = await desktop('state'); assert.equal(state.tabs.find(t=>t.active).id,first);
    state = await phone('insert', {id:second,text:'echo TTYP_DRAFT'}); assert.ok(!state.error);
    state = await phone('capture', {id:second}); assert.match(state.text,/echo TTYP_DRAFT/);
    assert.ok(!state.text.split('\n').includes('TTYP_DRAFT'));
    const visible = await phone('capture', {id:second,visible:1});
    assert.ok(!visible.error && visible.text.length<=state.text.length);
    state = await phone('capture', {id:first}); assert.doesNotMatch(state.text,/TTYP_DRAFT/);
    execFileSync('tmux',['-L',socketName,'send-keys','-t',second,'C-u']);
    state = await phone('insert', {id:second,text:'echo TTYP_IDEMPOTENT',requestId:'phone-check-idempotent'});
    assert.ok(!state.error);
    state = await phone('insert', {id:second,text:'echo TTYP_IDEMPOTENT',requestId:'phone-check-idempotent'});
    assert.equal(state.duplicate,true);
    state = await phone('capture', {id:second});
    assert.equal((state.text.match(/TTYP_IDEMPOTENT/g)||[]).length,1);
    execFileSync('tmux',['-L',socketName,'send-keys','-t',second,'C-u']);
    state = await phone('insert', {id:second,text:'echo TTYP_IDEMPOTENT_B',requestId:'phone-check-idempotent'});
    assert.notEqual(state.duplicate,true);
    state = await phone('capture', {id:second});
    assert.equal((state.text.match(/TTYP_IDEMPOTENT_B/g)||[]).length,1);
    execFileSync('tmux',['-L',socketName,'send-keys','-t',second,'C-u']);
    state = await phone('insert-run', {id:second,text:"printf '%s%s\\n' TTYP_ DRAFT_RUN"}); assert.ok(!state.error);
    for(let i=0;i<50;i++) {
        state = await phone('capture', {id:second});
        if(state.text.split('\n').includes('TTYP_DRAFT_RUN')) break;
        await delay(100);
    }
    assert.ok(state.text.split('\n').includes('TTYP_DRAFT_RUN'));
    state = await phone('capture', {id:first}); assert.doesNotMatch(state.text,/TTYP_DRAFT_RUN/);
    await phone('select', {id:second});
    execFileSync('tmux',['-L',socketName,'send-keys','-t',second,'cd /tmp','Enter']);
    const currentPath = () => execFileSync('tmux',['-L',socketName,'display-message','-p','-t',second,'#{pane_current_path}'],{encoding:'utf8'}).trim();
    for(let i=0;i<50 && currentPath()!=='/tmp';i++) await delay(100);
    assert.equal(currentPath(),'/tmp');
    state = await phone('create', {here:1});
    assert.equal(state.tabs.length,3);
    let hereTab = state.tabs.find(t=>t.id!==first && t.id!==second);
    for(let i=0;i<50 && hereTab.path!=='/tmp';i++) {
        state = await phone('state');
        hereTab = state.tabs.find(t=>t.id===hereTab.id);
        await delay(100);
    }
    assert.equal(hereTab.path,'/tmp');
    state = await phone('close', {id:hereTab.id});
    assert.equal(state.tabs.length,2);
    state = await phone('restart', {id:second});
    assert.ok(state.error,'Restarting a live terminal should fail');
    execFileSync('tmux',['-L',socketName,'send-keys','-t',second,'exit','Enter']);
    for(let i=0;i<50 && !state.tabs.find(t=>t.id===second)?.dead;i++) {
        state = await phone('state');
        await delay(100);
    }
    assert.equal(state.tabs.find(t=>t.id===second).dead,true);
    const rawDeadStatus = () => execFileSync('tmux',['-L',socketName,'display-message','-p','-t',second,'#{pane_dead_status}'],{encoding:'utf8'}).trim();
    let expectedDeadStatus = rawDeadStatus()==='' ? -1 : Number.parseInt(rawDeadStatus(),10);
    for(let i=0;i<50 && state.tabs.find(t=>t.id===second)?.deadStatus!==expectedDeadStatus;i++) {
        state = await phone('state');
        const raw = rawDeadStatus();
        expectedDeadStatus = raw==='' ? -1 : Number.parseInt(raw,10);
        await delay(100);
    }
    assert.equal(state.tabs.find(t=>t.id===second).deadStatus,expectedDeadStatus);
    state = await phone('restart', {id:second});
    assert.ok(!state.error,state.error);
    for(let i=0;i<50 && state.tabs.find(t=>t.id===second)?.dead;i++) {
        state = await phone('state');
        await delay(100);
    }
    assert.equal(state.tabs.find(t=>t.id===second).dead,false);
    state = await phone('close', {id:'@999999'}); assert.ok(state.error);
    for(const ws of sockets)ws.close(); await delay(200);
    server.kill('SIGTERM'); await once(server,'exit');
    start(); await ready();
    const resumed = await manage(0,100,30);
    state = await resumed('state'); assert.equal(state.tabs.length,2);
    assert.ok(state.tabs.some(t=>t.name==='Devin test'));
    const wide = await manage(1,500,30);
    await wide('state',{activity:1});
    const tmux = (...args) => execFileSync('tmux',['-L',socketName,...args],{encoding:'utf8',maxBuffer:8*1024*1024});
    tmux('send-keys','-t',first,`awk 'BEGIN {for(i=1;i<=3200;i++) printf "%04d %0400d\\n", i, 0; print "END-OF-PAGES"}'`,'Enter');
    for(let i=0;i<100 && !tmux('capture-pane','-p','-t',first).split('\n').includes('END-OF-PAGES');i++) await delay(100);
    const snapshot = tmux('capture-pane','-p','-J','-S','-5000','-t',first);
    assert.ok(Buffer.byteLength(snapshot)>1048576);
    let page = await wide('capture',{id:first,paged:1});
    assert.ok(page.earlier);
    assert.match(page.text,/END-OF-PAGES/);
    tmux('send-keys','-t',first,'echo after-snapshot','Enter');
    let combined = page.text;
    while(page.earlier) {
        page = await wide('earlier',{id:first});
        assert.ok(!page.error && page.text.length>0);
        combined = page.text + combined;
    }
    assert.equal(combined,snapshot);
    tmux('send-keys','-t',first,`awk 'BEGIN {printf "%c[31m",27;for(i=1;i<=900;i++) printf "RED-%04d %0100d\\n",i,0; printf "%c[0mCLEAR-END\\n",27}'`,'Enter');
    for(let i=0;i<100 && !tmux('capture-pane','-p','-t',first).includes('RED-0900');i++) await delay(100);
    page = await wide('capture',{id:first,paged:1,styled:1});
    assert.ok(page.earlier && page.text.includes('RED-0900'));
    assert.deepEqual(page.styles[0],[0,0,1,-1],'The newest page inherits red from the previous page');
    assert.ok(!page.text.includes('\x1b'));
    await resumed('close',{id:first}); state=await resumed('close',{id:second}); assert.equal(state.tabs.length,0);
    state=await resumed('create'); assert.equal(state.tabs.length,1);
    assert.equal(historyLimit(),'5000');
    console.log('PASS: icons under a base path, tabs, mirrored selection, targeted paste, phone sizing, restart persistence, empty workspace');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
    for(const ws of sockets)ws.terminate();
    server?.kill('SIGTERM');
    try {execFileSync('tmux',['-L',socketName,'kill-server'],{stdio:'ignore'});}catch{}
});
