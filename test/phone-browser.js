const {chromium, webkit} = require('playwright');
const assert = require('node:assert/strict');
const {spawn, execFileSync} = require('node:child_process');
const {once} = require('node:events');
const net = require('node:net');
const {setTimeout: delay} = require('node:timers/promises');
const fs = require('node:fs/promises');
const socket = `ttyp-browser-${process.pid}`;
const binary = process.env.TTYP_BINARY || './build-phone/ttyp';
const tmux = (...args) => execFileSync('tmux',['-L',socket,...args],{encoding:'utf8'});
function unusedPort() {
    return new Promise((resolve,reject)=>{
        const probe = net.createServer();
        probe.once('error',reject);
        probe.listen(0,'127.0.0.1',()=>{
            const address = probe.address();
            const port = typeof address === 'object' && address ? address.port : 0;
            probe.close(()=>port ? resolve(port) : reject(new Error('Could not allocate a test port')));
        });
    });
}
let server, browser, serverFailure, serverExited;
let serverOutput = '';
(async()=>{
    const port = await unusedPort();
    server = spawn(binary, ['-i','127.0.0.1','-p',String(port),'--tmux-socket',socket],{stdio:['ignore','ignore','pipe']});
    server.on('error',error=>{serverFailure = error;});
    server.on('exit',()=>{serverExited = true;});
    server.stderr.on('data',data=>{
        serverOutput += data;
        if(process.env.DEBUG)process.stderr.write(data);
    });
    let ready = false;
    for(let i=0;i<100;i++) {
        if(serverFailure) throw serverFailure;
        if(serverExited) throw new Error('TTYP exited before the browser test server became ready');
        try {
            if((await fetch(`http://127.0.0.1:${port}/token`)).ok) {
                ready = true;
                break;
            }
        }catch{}
        await delay(100);
    }
    if(serverFailure) throw serverFailure;
    if(serverExited) throw new Error('TTYP exited before the browser test server became ready');
    if(!ready) throw new Error('TTYP browser test server did not become ready');
    const engine = process.env.BROWSER === 'webkit' ? webkit : chromium;
    browser = await engine.launch({headless:true, ...(process.env.CHROME_HEADLESS_SHELL ? {executablePath:process.env.CHROME_HEADLESS_SHELL}: {})});
    const desktopProbe = await browser.newPage({viewport:{width:1280,height:800}});
    await desktopProbe.goto(`http://127.0.0.1:${port}/`);
    await desktopProbe.locator('#tabs button').first().waitFor();
    await desktopProbe.locator('#new').click();
    await desktopProbe.waitForFunction(()=>document.querySelectorAll('#tabs button').length===2);
    const wideTab = await desktopProbe.locator('#tabs button').nth(1).getAttribute('data-id');
    const wideLine = 'W'.repeat(220);
    tmux('send-keys','-t',wideTab,`printf '%s\\n' '${wideLine}'`,'Enter');
    await desktopProbe.waitForFunction(text=>document.querySelector('.xterm-rows').textContent.includes(text),wideLine.slice(0,120));
    await desktopProbe.locator('#read').click();
    await desktopProbe.waitForFunction(text=>document.querySelector('#output').textContent.includes(text),wideLine.slice(0,120));
    const desktopReader = await desktopProbe.evaluate(()=>({
        font:parseFloat(getComputedStyle(document.querySelector('#output')).fontSize),
        width:document.querySelector('#reader').getBoundingClientRect().width
    }));
    assert.ok(desktopReader.width>1000,`Desktop reader width: ${desktopReader.width}`);
    assert.ok(desktopReader.font>=12,`Desktop reader font: ${desktopReader.font}`);
    tmux('kill-window','-t',wideTab);
    await desktopProbe.close();
    const context = await browser.newContext({viewport:{width:390,height:844},screen:{width:390,height:844},isMobile:true,hasTouch:true});
    const phone = await context.newPage();
    await phone.addInitScript(()=>{
        // Headless WebKit on macOS still reports zero touch points for a touch context.
        if (!navigator.maxTouchPoints) Object.defineProperty(navigator,'maxTouchPoints',{value:1});
        window.testSockets=[];
        window.WebSocket=class extends WebSocket {
            constructor(...args) { super(...args); window.testSockets.push(this); }
        };
    });
    const touch = engine === chromium ? await context.newCDPSession(phone) : null;
    let inserts=0;
    const errors=[];phone.on('pageerror',error=>errors.push(error.message));
    const sent = [];
    let management, resizeRequests = 0, redraws = 0;
    const isState = ({payload}) => typeof payload === 'string' && payload.includes('"tabs"');
    phone.on('websocket',ws=>{
        ws.on('framesent',({payload})=>{
            if(typeof payload==='string' && JSON.parse(payload).op==='insert') inserts++;
            if(Buffer.isBuffer(payload) && payload[0]===48) sent.push(payload.subarray(1).toString());
            if(Buffer.isBuffer(payload) && payload[0]===49) resizeRequests++;
        });
        ws.on('framereceived',frame=>{
            if(isState(frame)) management = ws;
            if(Buffer.isBuffer(frame.payload) && frame.payload[0]===48 && frame.payload.includes('\x1b[H')) redraws++;
        });
    });
    await phone.goto(`http://127.0.0.1:${port}/`);
    await phone.locator('#tabs button').first().waitFor();
    assert.equal(await phone.getByRole('button',{name:'New tab',exact:true}).isVisible(),true);
    const keys = phone.getByRole('button',{name:'Keys',exact:true});
    const tray = phone.getByRole('region',{name:'Terminal keys'});
    const terminalInput = phone.locator('.xterm-helper-textarea');
    const grid = () => phone.locator('#grid').textContent().then(status=>status.split(' · ')[0]);
    await phone.waitForFunction(()=>document.querySelector('#status').textContent==='');
    await phone.evaluate(async()=>{ await document.fonts.ready; });
    // Capturing output waits for a server response with the fitted terminal size.
    assert.equal(await phone.evaluate(()=>{
        document.querySelector('#read').click();
        return document.querySelector('#copy').disabled;
    }),true);
    await phone.waitForFunction(()=>document.querySelector('#output').textContent!=='Loading…');
    assert.equal(await phone.locator('#copy').isEnabled(),true);
    if(touch) {
        await context.grantPermissions(['clipboard-read','clipboard-write']);
        await phone.locator('#copy').tap();
        await phone.waitForFunction(()=>document.querySelector('#copy-status').textContent==='Copied.');
        assert.equal(await phone.evaluate(()=>navigator.clipboard.readText()),await phone.locator('#output').textContent());
    }
    await phone.locator('#read-close').tap();
    await management.waitForEvent('framereceived',{predicate:isState});
    const originalTab = await phone.locator('#tabs button').first().elementHandle();
    await originalTab.focus();
    const idle = {resizeRequests,redraws};
    await management.waitForEvent('framereceived',{predicate:isState});
    await delay(100);
    assert.deepEqual({resizeRequests,redraws},idle,'A steady viewport should stay quiet across heartbeats');
    assert.equal(await originalTab.evaluate(el=>el===document.activeElement),true);
    const pinch = async (from, to, y=250) => {
        const points = span => [1,2].map(id=>({id,x:190+(id===1?-span:span),y}));
        await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(from)});
        await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(to)});
        await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    };
    if(touch) {
        await pinch(70,28);
        assert.equal(await phone.locator('#text-size').inputValue(),'6');
        await pinch(30,70);
        assert.equal(await phone.locator('#text-size').inputValue(),'14');
        await pinch(40,65);
        assert.equal(await phone.locator('#text-size').inputValue(),'20');
        assert.equal(await phone.evaluate(()=>visualViewport.scale),1);
        await pinch(60,42);
        assert.equal(await phone.locator('#text-size').inputValue(),'14');
        assert.equal(await phone.locator('#reader').isVisible(),false);
        await management.waitForEvent('framereceived',{predicate:isState});
        const unzoomedGrid = await grid();
        await touch.send('Emulation.setPageScaleFactor',{pageScaleFactor:1.8});
        await phone.waitForFunction(()=>visualViewport.scale>1.5);
        await management.waitForEvent('framereceived',{predicate:isState});
        assert.equal(await grid(),unzoomedGrid,'Browser zoom should preserve the shared grid');
        await touch.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
        await phone.waitForFunction(()=>visualViewport.scale===1);
    }
    await phone.locator('#menu').tap();
    const version = execFileSync(binary,['--version'],{encoding:'utf8'}).trim().replace('ttyp version ','ttyp ');
    assert.equal(await phone.locator('#server-version').innerText(),version);
    assert.match(await phone.locator('#grid').innerText(),/^\d+ × \d+ · (Phone|Shared workspace)$/);
    await phone.getByRole('button',{name:'Done',exact:true}).tap();
    const screen = await phone.locator('#screen').boundingBox();
    const header = await phone.locator('nav').boundingBox();
    const toolbar = await phone.locator('footer').boundingBox();
    assert.ok(header.height+toolbar.height<=86,'The phone header and toolbar should leave more room for the terminal');
    const initialGrid = await grid();
    assert.equal(await tray.isVisible(),false);
    await keys.tap();
    assert.equal(await tray.isVisible(),true);
    const esc = await phone.getByRole('button',{name:'Esc',exact:true}).boundingBox();
    assert.equal(esc.height,40);
    assert.deepEqual(await phone.locator('#screen').boundingBox(),screen);
    await phone.getByRole('button',{name:'More keys',exact:true}).tap();
    assert.equal(await phone.getByRole('button',{name:'Ctrl+D',exact:true}).isVisible(),true);
    assert.deepEqual(await phone.locator('#screen').boundingBox(),screen);
    await keys.tap();
    assert.equal(await tray.isVisible(),false);
    assert.equal(await grid(),initialGrid);
    await phone.locator('#compose').click();
    await phone.locator('#draft').fill('echo phone-browser-heck');
    const destination = await originalTab.textContent();
    assert.equal(await phone.locator('#draft-label').textContent(),`Draft for “${destination}”`);
    const shortDraft = await phone.locator('#draft').boundingBox();
    await phone.getByRole('button',{name:'Expand',exact:true}).tap();
    assert.ok((await phone.locator('#draft').boundingBox()).height>shortDraft.height);
    await management.waitForEvent('framereceived',{predicate:isState});
    assert.equal(await grid(),initialGrid);
    assert.deepEqual(await phone.locator('#screen').boundingBox(),screen);
    await phone.getByRole('button',{name:'Collapse',exact:true}).tap();
    assert.equal((await phone.locator('#draft').boundingBox()).height,shortDraft.height);
    assert.equal(await phone.locator('#insert').evaluate(button=>{
        button.click();
        button.click();
        return button.disabled;
    }),true);
    await phone.waitForFunction(()=>document.querySelector('#draft').value==='');
    assert.equal(inserts,1);
    await phone.locator('#prompts').click();
    const promptChoice = phone.locator('.prompt-choice').first();
    assert.equal(await promptChoice.locator('.prompt-text').textContent(),'echo phone-browser-heck');
    await promptChoice.click();
    assert.equal(await phone.locator('#draft').inputValue(),'echo phone-browser-heck');
    await phone.locator('#draft').fill('');
    await phone.locator('#dismiss').click();
    await terminalInput.evaluate(input=>input.blur());
    await keys.tap();
    assert.equal(await phone.getByRole('button',{name:'Ctrl+D',exact:true}).isVisible(),false);
    const left = phone.getByRole('button',{name:'←',exact:true});
    for(let i=0;i<4;i++) await left.tap();
    assert.equal(await tray.isVisible(),true);
    assert.equal(await terminalInput.evaluate(input=>document.activeElement===input),false);
    await phone.locator('#keyboard').tap();
    await phone.keyboard.type('c');
    await phone.getByRole('button',{name:'Enter',exact:true}).tap();
    assert.equal(await terminalInput.evaluate(input=>document.activeElement===input),true);
    await keys.tap();
    assert.equal(await terminalInput.evaluate(input=>document.activeElement===input),true);
    await phone.locator('#read').click();
    await phone.locator('#refresh').tap();
    await phone.waitForFunction(()=>document.querySelector('#output').textContent.includes('phone-browser-check'));
    await phone.locator('#read-close').click();
    await keys.tap();
    const ctrl = phone.getByRole('button',{name:'Ctrl',exact:true});
    const beforeCtrl = sent.length;
    await ctrl.tap();
    assert.equal(await ctrl.getAttribute('aria-pressed'),'true');
    await phone.keyboard.type('az');
    assert.equal(await ctrl.getAttribute('aria-pressed'),'false');
    await phone.getByRole('button',{name:'Ctrl+C',exact:true}).tap();
    await delay(100);
    assert.deepEqual(sent.slice(beforeCtrl),['\x01','z','\x03']);
    await phone.getByRole('button',{name:'Ctrl+R',exact:true}).tap();
    await phone.getByRole('button',{name:'Ctrl+C',exact:true}).tap();
    await delay(100);
    assert.deepEqual(sent.slice(-2),['\x12','\x03']);
    for(const [label,code] of [['↑','A'],['↓','B']]) {
        const arrow = phone.getByRole('button',{name:label,exact:true});
        const count = () => sent.filter(data=>data===`\x1b[${code}` || data===`\x1bO${code}`).length;
        const before = count();
        await arrow.tap();
        await delay(100);
        assert.equal(count(),before+1);
        if(touch) {
            const {x,y,width,height} = await arrow.boundingBox();
            await touch.send('Input.dispatchTouchEvent',{
                type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]
            });
        } else {
            await arrow.hover();
            await phone.mouse.down();
        }
        await delay(730);
        if(touch) await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        else await phone.mouse.up();
        await delay(100);
        assert.ok(count()>before+2);
        const released = count();
        await delay(250);
        assert.equal(count(),released);
    }
    await phone.locator('#snippets-toggle').tap();
    await phone.getByRole('button',{name:'Edit snippets',exact:true}).tap();
    await phone.locator('#snippet-json').fill(JSON.stringify([
        {label:'TypeMark',text:'snippet-test',mode:'type'},
        {label:'DraftMark',text:'snippet draft',mode:'draft'},
    ]));
    await phone.getByRole('button',{name:'Save',exact:true}).tap();
    const beforeSnippet = sent.length;
    await phone.getByRole('button',{name:/TypeMark/}).tap();
    await delay(100);
    assert.deepEqual(sent.slice(beforeSnippet),['snippet-test']);
    await phone.getByRole('button',{name:'Ctrl+C',exact:true}).tap();
    await phone.getByRole('button',{name:/DraftMark/}).tap();
    assert.equal(await phone.locator('#draft').inputValue(),'snippet draft');
    await phone.locator('#dismiss').tap();
    await phone.locator('#keyboard').tap();
    await phone.keyboard.type('for i in $(seq 1 300); do echo HISTORY-$i; done');
    await phone.keyboard.press('Enter');
    await phone.waitForFunction(()=>document.querySelector('.xterm-rows').textContent.includes('HISTORY-300'));
    const swipe = async (target,dx,dy) => {
        const bounds = await target.boundingBox();
        const x = bounds.x+bounds.width/2, y = bounds.y+bounds.height/2;
        if(touch) {
            await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
            for(let step=1;step<=10;step++)
                await touch.send('Input.dispatchTouchEvent',{
                    type:'touchMove',touchPoints:[{x:x+dx*step/10,y:y+dy*step/10}]
                });
            await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        } else {
            await target.evaluate((element,{x,y,dx,dy})=>{
                const start = new Event('touchstart',{bubbles:true});
                element.dispatchEvent(Object.assign(start,{touches:[{clientX:x,clientY:y}]}));
                const end = new Event('touchend',{bubbles:true});
                element.dispatchEvent(Object.assign(end,{touches:[],changedTouches:[{clientX:x+dx,clientY:y+dy}]}));
            },{x,y,dx,dy});
        }
    };
    const live = phone.locator('#screen');
    const history = phone.getByRole('dialog',{name:'Terminal history'});
    const historyScroll = history.locator('#history-scroll');
    const readerLine = () => historyScroll.evaluate(el=>{
        const rect = el.getBoundingClientRect();
        const r = document.caretRangeFromPoint(rect.left+2,rect.top+2);
        const before = document.createRange();
        before.selectNodeContents(document.querySelector('#output'));
        before.setEnd(r.startContainer,r.startOffset);
        const offset = before.toString().length;
        const text = document.querySelector('#output').textContent;
        return text.slice(text.lastIndexOf('\n',offset-1)+1).split('\n')[0];
    });
    await live.evaluate(element=>element.dispatchEvent(new WheelEvent('wheel',{deltaY:-120,bubbles:true,cancelable:true})));
    await history.waitFor({timeout:5000});
    await phone.waitForFunction(()=>document.querySelector('#output').textContent.includes('HISTORY-1\n'));
    const wheelStart = await historyScroll.evaluate(el=>el.scrollTop);
    await historyScroll.evaluate(element=>element.dispatchEvent(new WheelEvent('wheel',{deltaY:-120,bubbles:true,cancelable:true})));
    assert.ok(await historyScroll.evaluate(el=>el.scrollTop)<wheelStart);
    await historyScroll.evaluate(element=>element.dispatchEvent(new WheelEvent('wheel',{deltaY:120,bubbles:true,cancelable:true})));
    assert.ok(await historyScroll.evaluate(el=>el.scrollTop)>=wheelStart);
    await phone.getByRole('button',{name:'Jump to live',exact:true}).tap();
    await history.waitFor({state:'hidden',timeout:5000});
    await swipe(live,100,12);
    assert.equal(await history.isVisible(),false);
    await swipe(live,0,180);
    await history.waitFor({timeout:5000});
    await phone.waitForFunction(()=>document.querySelector('#output').textContent.includes('HISTORY-1\n'));
    const offset = await historyScroll.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop);
    assert.ok(Math.abs(offset-180)<=2);
    if(touch) {
        const settleScroll = () => historyScroll.evaluate(element=>new Promise(resolve=>{
            let timer;
            const finish = () => {
                element.removeEventListener('scroll',wait);
                resolve();
            };
            const wait = () => {
                clearTimeout(timer);
                timer = setTimeout(finish,250);
            };
            element.addEventListener('scroll',wait);
            wait();
        }));
        await historyScroll.evaluate(el=>el.scrollTop=el.scrollHeight/2);
        const firstLine = readerLine;
        const line = await firstLine();
        assert.match(line,/HISTORY-/);
        const rect = await historyScroll.boundingBox();
        const mid = rect.y+rect.height/2;
        const liveGrid = await grid();
        const liveResizes = resizeRequests;
        // Drive a manual zoom even if the automatic size started at the upper limit.
        await pinch(90,25,mid);
        await pinch(25,115,mid);
        assert.equal(await phone.locator('#output').evaluate(el=>getComputedStyle(el).fontSize),'20px');
        assert.equal(await phone.locator('#text-size').inputValue(),'14');
        assert.equal(await firstLine(),line);
        await pinch(60,48,mid);
        await management.waitForEvent('framereceived',{predicate:isState});
        assert.equal(await grid(),liveGrid);
        assert.equal(resizeRequests,liveResizes);
        assert.equal(await firstLine(),line);
        const oldScroll = await historyScroll.evaluate(el=>el.scrollTop);
        await swipe(historyScroll,0,160);
        await phone.waitForFunction(oldScroll=>document.querySelector('#history-scroll').scrollTop<oldScroll,oldScroll);
        await settleScroll();
        const older = await historyScroll.evaluate(el=>el.scrollTop);
        await swipe(historyScroll,0,-160);
        await phone.waitForFunction(older=>document.querySelector('#history-scroll').scrollTop>older,older);
        await settleScroll();
    }
    await phone.getByRole('button',{name:'Jump to live',exact:true}).tap();
    await history.waitFor({state:'hidden',timeout:5000});
    await phone.waitForFunction(()=>document.querySelector('.xterm-rows').textContent.includes('HISTORY-300'));
    if(touch) {
        await phone.locator('#menu').tap();
        await phone.getByRole('button',{name:'Copy visible screen'}).tap();
        await phone.waitForFunction(()=>navigator.clipboard.readText().then(text=>text.includes('HISTORY-300')),null,{timeout:5000});
    }
    await phone.locator('#new').click();
    await phone.waitForFunction(()=>document.querySelectorAll('#tabs button').length===2);
    await phone.locator('#menu').tap();
    phone.once('dialog',dialog=>dialog.accept('Phone test'));
    await phone.locator('#rename-tab').evaluate(button=>button.click());
    await phone.getByRole('button',{name:'Done',exact:true}).tap();
    await phone.locator('#tabs').getByRole('button',{name:'Phone test',exact:true}).waitFor();
    const inactiveId = await phone.locator('#tabs button').first().evaluate(el=>el.dataset.id);
    execFileSync('tmux',['-L',socket,'send-keys','-t',inactiveId,`printf 'attention\\n\\a'`,'Enter']);
    await phone.waitForFunction(id=>document.querySelector(`#tabs button[data-id="${id}"]`)?.dataset.attention==='bell',inactiveId,{timeout:15000});
    assert.match(await phone.locator('#tabs button').first().getAttribute('aria-label'),/bell detected$/);
    await phone.locator('#tabs').getByRole('button',{name:'Phone test',exact:true}).tap();
    await phone.waitForFunction(()=>[...document.querySelectorAll('#tabs button')].some(button=>button.textContent==='Phone test' && button.getAttribute('aria-pressed')==='true'));
    if(touch) {
        const edgeSwipe = async (x,dx)=>{
            const bounds = await live.boundingBox();
            const y = bounds.y+bounds.height/2;
            await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
            for(let step=1;step<=8;step++)
                await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*step/8,y}]});
            await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        };
        await edgeSwipe(8,130);
        await phone.waitForFunction(()=>document.querySelector('#tabs button').getAttribute('aria-pressed')==='true');
        const width = await live.evaluate(el=>el.clientWidth);
        await edgeSwipe(width-8,-130);
        await phone.waitForFunction(()=>[...document.querySelectorAll('#tabs button')][1].getAttribute('aria-pressed')==='true');
        const firstBounds = await phone.locator('#tabs button').first().boundingBox();
        const x = firstBounds.x+firstBounds.width/2, y = firstBounds.y+firstBounds.height/2;
        await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        await delay(650);
        await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        assert.equal(await phone.getByRole('dialog',{name:'Terminal menu'}).isVisible(),true);
        assert.ok((await phone.locator('#tab-details').textContent()).length>0);
        await phone.getByRole('button',{name:'Done',exact:true}).tap();
    }
    await phone.locator('#new').tap();
    await phone.waitForFunction(()=>document.querySelectorAll('#tabs button').length===3);
    const deadId = await phone.locator('#tabs button').nth(2).getAttribute('data-id');
    assert.equal(await phone.locator('#dead-banner').isVisible(),false);
    tmux('send-keys','-t',deadId,'exit 0','Enter');
    await phone.waitForFunction(id=>{
        const button=document.querySelector(`#tabs button[data-id="${id}"]`);
        return button?.dataset.attention==='dead' && !document.querySelector('#dead-banner').hidden;
    },deadId,{timeout:15000});
    await phone.waitForFunction(()=>['Process exited.','Process exited cleanly.'].includes(document.querySelector('#dead-message').textContent));
    await phone.locator('#restart-tab').tap();
    await phone.waitForFunction(id=>{
        const button=document.querySelector(`#tabs button[data-id="${id}"]`);
        return button?.dataset.attention!=='dead' && document.querySelector('#dead-banner').hidden;
    },deadId,{timeout:15000});
    tmux('send-keys','-t',deadId,'exit 3','Enter');
    await phone.waitForFunction(()=>!document.querySelector('#dead-banner').hidden,undefined,{timeout:15000});
    await phone.waitForFunction(()=>['Process exited.','Process exited with status 3.'].includes(document.querySelector('#dead-message').textContent));
    await phone.locator('#close-dead-tab').tap();
    await phone.waitForFunction(()=>document.querySelectorAll('#tabs button').length===2);
    assert.equal(await phone.locator('#dead-banner').isVisible(),false);
    const activeBeforeToast = await phone.locator('#tabs button[aria-pressed="true"]').getAttribute('data-id');
    const inactiveDeadId = tmux('new-window','-d','-P','-F','#{window_id}','-t','phone:').trim();
    tmux('rename-window','-t',inactiveDeadId,'Toast target');
    await delay(500);
    tmux('send-keys','-t',inactiveDeadId,'exit 0','Enter');
    await phone.waitForFunction(()=>!document.querySelector('#dead-toast').hidden,undefined,{timeout:15000});
    assert.match(await phone.locator('#dead-toast-message').textContent(),/^Toast target: Process exited/);
    assert.equal(await phone.locator('#dead-banner').isVisible(),false);
    await phone.locator('#toast-restart').tap();
    await phone.waitForFunction(id=>{
        const button=document.querySelector(`#tabs button[data-id="${id}"]`);
        return button?.dataset.attention!=='dead' && document.querySelector('#dead-toast').hidden;
    },inactiveDeadId,{timeout:15000});
    assert.equal(await phone.locator('#tabs button[aria-pressed="true"]').getAttribute('data-id'),activeBeforeToast);
    await delay(250);
    tmux('send-keys','-t',inactiveDeadId,'exit 3','Enter');
    await phone.waitForFunction(()=>!document.querySelector('#dead-toast').hidden,undefined,{timeout:15000});
    await phone.locator('#toast-close').tap();
    await phone.waitForFunction(id=>!document.querySelector(`#tabs button[data-id="${id}"]`),inactiveDeadId);
    assert.equal(await phone.locator('#dead-toast').isVisible(),false);
    const desktop=await browser.newPage({viewport:{width:1280,height:800}});
    await desktop.goto(`http://127.0.0.1:${port}/`);
    await desktop.locator('#tabs button').first().waitFor();
    await phone.locator('#compose').tap();
    await phone.locator('#draft').fill('draft for second tab');
    await desktop.locator('#tabs button').first().click();
    await phone.waitForFunction(()=>document.querySelector('#tabs button').getAttribute('aria-pressed')==='true');
    assert.equal(await phone.locator('#draft-label').textContent(),'Draft for “Phone test”');
    await phone.locator('#dismiss').tap();
    const draftTab = phone.locator('#tabs').getByRole('button',{name:'Phone test',exact:true});
    await draftTab.tap();
    await phone.waitForFunction(()=>[...document.querySelectorAll('#tabs button')].some(button=>button.textContent==='Phone test' && button.getAttribute('aria-pressed')==='true'));
    await phone.locator('#compose').tap();
    assert.equal(await phone.locator('#draft').inputValue(),'draft for second tab');
    await phone.locator('#draft').fill("printf '%s%s\\n' TTYP_ COMPOSE_RUN");
    await desktop.locator('#tabs button').first().click();
    await phone.waitForFunction(()=>document.querySelector('#tabs button').getAttribute('aria-pressed')==='true');
    assert.equal(await phone.getByRole('button',{name:'Insert & Run',exact:true}).count(),1);
    await phone.getByRole('button',{name:'Insert & Run',exact:true}).tap();
    await phone.waitForFunction(()=>document.querySelector('#draft').value==='');
    const paneLines = target => execFileSync('tmux',['-L',socket,'capture-pane','-p','-J','-t',target],{encoding:'utf8'}).split('\n');
    for(let i=0;i<50 && !paneLines('phone:Phone test').includes('TTYP_COMPOSE_RUN');i++) await delay(100);
    assert.ok(paneLines('phone:Phone test').includes('TTYP_COMPOSE_RUN'));
    assert.ok(!paneLines('phone:').includes('TTYP_COMPOSE_RUN'));
    await phone.locator('#dismiss').tap();
    const phoneGrid = await grid();
    await desktop.waitForFunction(grid=>document.querySelector('#grid').textContent.startsWith(grid),phoneGrid);
    await fs.mkdir('output/playwright',{recursive:true});
    await phone.screenshot({path:'output/playwright/ttyp-phone.png'});
    await keys.tap();
    await phone.screenshot({path:'output/playwright/ttyp-keys.png'});
    await keys.tap();
    const beforeResize = resizeRequests;
    await phone.setViewportSize({width:320,height:420});
    await delay(2500);
    assert.ok(resizeRequests>beforeResize,'A smaller viewport should still resize the terminal');
    const bounds=await phone.locator('footer').boundingBox(); assert.ok(bounds.y+bounds.height<=421);
    const controls = await phone.locator('footer button').evaluateAll(buttons=>
        buttons.map(button=>button.getBoundingClientRect().toJSON()));
    assert.equal(controls.length,4);
    for(const control of controls) {
        assert.equal(control.top,controls[0].top);
        assert.ok(control.width>=44 && control.height>=44);
        assert.ok(control.left>=0 && control.right<=320);
    }
    await phone.locator('#compose').tap();
    await phone.locator('#draft').focus();
    await phone.evaluate(()=>{
        Object.defineProperties(visualViewport,{
            height:{configurable:true,value:innerHeight-150},
            scale:{configurable:true,value:1},
            offsetTop:{configurable:true,value:0}
        });
        visualViewport.dispatchEvent(new Event('resize'));
    });
    assert.equal(await phone.locator('nav').isVisible(),false);
    assert.equal(await phone.locator('#read').isVisible(),false);
    await phone.getByRole('button',{name:'Expand',exact:true}).tap();
    for(const id of ['insert','insert-run','dismiss']) {
        const action = await phone.locator(`#${id}`).boundingBox();
        assert.ok(action.y+action.height<=270 && action.x+action.width<=320);
    }
    await phone.getByRole('button',{name:'Hide keyboard',exact:true}).tap();
    assert.equal(await phone.locator('#draft').evaluate(el=>document.activeElement===el),false);
    await phone.evaluate(()=>{
        delete visualViewport.height;
        delete visualViewport.scale;
        delete visualViewport.offsetTop;
        visualViewport.dispatchEvent(new Event('resize'));
    });
    assert.equal(await phone.locator('nav').isVisible(),true);
    await phone.locator('#dismiss').tap();
    await keys.tap();
    await phone.getByRole('button',{name:'More keys',exact:true}).tap();
    const trayBounds = await tray.boundingBox();
    assert.ok(trayBounds.y>=bounds.y-(await phone.locator('#screen').boundingBox()).height);
    assert.ok(trayBounds.y+trayBounds.height<=bounds.y);
    await phone.getByRole('button',{name:'Page Down',exact:true}).scrollIntoViewIfNeeded();
    await phone.screenshot({path:'output/playwright/ttyp-compact.png'});
    await keys.tap();
    await phone.locator('#menu').tap();
    const menuBounds = await phone.getByRole('dialog',{name:'Terminal menu'}).boundingBox();
    assert.ok(Math.abs(menuBounds.y+menuBounds.height-420)<=1);
    const roomyHeight = (await live.boundingBox()).height;
    const initialColumns = Number((await grid()).split(' × ')[0]);
    const compact = phone.getByRole('checkbox',{name:'Compact controls'});
    const textSize = phone.getByRole('combobox',{name:'Text size'});
    const pinSnippets = phone.getByRole('checkbox',{name:'Pin snippets'});
    const landscapeFocus = phone.getByRole('checkbox',{name:'Focus in landscape'});
    const wakeLock = phone.getByRole('checkbox',{name:'Keep screen awake'});
    assert.equal(await compact.isChecked(),false);
    assert.equal(await pinSnippets.isChecked(),false);
    assert.equal(await landscapeFocus.isChecked(),false);
    assert.equal(await wakeLock.isDisabled(),!(await phone.evaluate(()=>'wakeLock' in navigator)));
    assert.equal(await textSize.inputValue(),'14');
    await compact.check();
    await pinSnippets.check();
    const smaller = phone.getByRole('button',{name:'Decrease text size'});
    const larger = phone.getByRole('button',{name:'Increase text size'});
    for (const size of ['12','10','8','6']) {
        await smaller.tap();
        assert.equal(await textSize.inputValue(),size);
    }
    assert.equal(await smaller.isDisabled(),true);
    await phone.getByRole('button',{name:'Done',exact:true}).tap();
    await phone.locator('#compose').tap();
    await phone.locator('#draft').fill('session draft');
    await phone.reload();
    await phone.locator('#tabs button').first().waitFor();
    const font = id => phone.locator(id).evaluate(el=>getComputedStyle(el).fontSize);
    assert.equal(await font('.xterm-rows'),'6px');
    await phone.locator('#read').tap();
    if (touch) assert.equal(await font('#output'),'16px');
    else assert.equal(await phone.locator('#reader-fit').isVisible(),false);
    await phone.locator('#read-close').tap();
    await keys.tap();
    assert.equal(await phone.locator('#snippets').isVisible(),true);
    assert.equal(await phone.getByRole('button',{name:/TypeMark/}).isVisible(),true);
    await keys.tap();
    await phone.locator('#menu').tap();
    assert.equal(await pinSnippets.isChecked(),true);
    await pinSnippets.uncheck();
    assert.equal(await textSize.inputValue(),'6');
    await phone.locator('#renderer').selectOption('canvas');
    assert.ok(await phone.locator('#terminal canvas').count()>0);
    await phone.locator('#renderer').selectOption('dom');
    await phone.waitForFunction(before=>Number(document.querySelector('#grid').textContent.split(' × ')[0])>before,initialColumns);
    const minimumColumns = Number((await grid()).split(' × ')[0]);
    await phone.locator('#fit-columns').tap();
    if (minimumColumns < 80) {
        assert.equal(await textSize.inputValue(),'6','Use the smallest size if 80 columns cannot fit');
    }
    await phone.setViewportSize({width:480,height:420});
    await phone.locator('#fit-columns').tap();
    const fittedSize = Number(await textSize.inputValue());
    await management.waitForEvent('framereceived',{predicate:isState});
    await management.waitForEvent('framereceived',{predicate:isState});
    assert.ok(Number((await grid()).split(' × ')[0])>=80,`480px wide: selected ${fittedSize}px, grid ${await grid()}`);
    await larger.tap();
    assert.equal(Number(await textSize.inputValue()),fittedSize+2);
    await phone.waitForFunction(()=>Number(document.querySelector('#grid').textContent.split(' × ')[0])<80);
    await phone.setViewportSize({width:320,height:420});
    await phone.waitForFunction(()=>document.querySelector('#text-size').value==='6');
    await textSize.selectOption('18');
    await larger.tap();
    assert.equal(await larger.isDisabled(),true);
    assert.equal(await textSize.inputValue(),'20');
    await smaller.tap();
    await phone.getByRole('button',{name:'Done',exact:true}).tap();
    assert.equal((await live.boundingBox()).height-roomyHeight,10);
    assert.equal((await phone.locator('#tabs button').first().boundingBox()).height,32);
    assert.equal((await keys.boundingBox()).height,40);
    assert.equal(await font('.xterm-rows'),'18px');
    await phone.locator('#read').tap();
    if (touch) assert.equal(await font('#output'),'16px');
    await phone.locator('#read-close').tap();
    await phone.waitForFunction(before=>Number(document.querySelector('#grid').textContent.split(' × ')[0])<before,initialColumns);
    await keys.tap();
    assert.equal((await phone.getByRole('button',{name:'Esc',exact:true}).boundingBox()).height,36);
    await phone.locator('#menu').tap();
    await phone.getByRole('button',{name:'Focus mode',exact:true}).tap();
    assert.equal(await phone.locator('nav').isVisible(),false);
    assert.equal(await phone.locator('footer').isVisible(),false);
    assert.ok((await live.boundingBox()).height>roomyHeight);
    await phone.setViewportSize({width:600,height:320});
    const restore = phone.getByRole('button',{name:'Restore terminal controls'});
    await restore.tap();
    assert.equal(await phone.locator('footer').isVisible(),true);
    await phone.waitForFunction(size=>Number(document.querySelector('#text-size').value)===size,fittedSize+2);
    await phone.locator('#menu').tap();
    await textSize.selectOption('16');
    await phone.getByRole('button',{name:'Done',exact:true}).tap();
    await phone.setViewportSize({width:320,height:420});
    await phone.waitForFunction(()=>document.querySelector('#text-size').value==='18');
    await phone.locator('#menu').tap();
    await landscapeFocus.check();
    await phone.getByRole('button',{name:'Done',exact:true}).tap();
    await phone.setViewportSize({width:600,height:320});
    await phone.waitForFunction(()=>document.querySelector('#text-size').value==='16');
    await phone.waitForFunction(()=>!document.querySelector('nav').offsetParent);
    await phone.setViewportSize({width:320,height:420});
    await phone.waitForFunction(()=>document.querySelector('nav').offsetParent);
    await phone.locator('#menu').tap();
    await landscapeFocus.uncheck();
    await phone.getByRole('button',{name:'Done',exact:true}).tap();
    await phone.locator('#menu').tap();
    await phone.getByRole('button',{name:'Focus mode',exact:true}).tap();
    await phone.reload();
    assert.equal(await restore.isVisible(),false);
    await phone.locator('#tabs button').first().waitFor();
    assert.equal((await keys.boundingBox()).height,40);
    assert.equal(await font('.xterm-rows'),'18px');
    await phone.locator('#compose').tap();
    assert.equal(await phone.locator('#draft').inputValue(),'session draft');
    await phone.locator('#prompts').tap();
    assert.ok(await phone.locator('.prompt-choice .prompt-text').evaluateAll(nodes=>nodes.some(node=>node.textContent==='echo phone-browser-heck')));
    phone.once('dialog',dialog=>dialog.accept());
    await phone.locator('#clear-prompts').evaluate(button=>button.click());
    await phone.locator('#prompt-dialog').waitFor({state:'hidden'});
    await phone.locator('#prompts').tap();
    assert.equal(await phone.locator('.empty-prompts').isVisible(),true);
    await phone.locator('#prompts-done').tap();
    await phone.locator('#draft').fill('');
    await phone.locator('#dismiss').tap();
    await phone.locator('#menu').tap();
    assert.equal(await compact.isChecked(),true);
    assert.equal(await textSize.inputValue(),'18');
    await compact.uncheck();
    await textSize.selectOption('14');
    await phone.getByRole('button',{name:'Done',exact:true}).tap();
    assert.equal((await keys.boundingBox()).height,44);
    assert.equal(await font('.xterm-rows'),'14px');
    await phone.locator('#keyboard').tap();
    await phone.keyboard.type('echo RC');
    await phone.waitForFunction(()=>document.querySelector('.xterm-rows').textContent.includes('echo RC'));
    await phone.evaluate(()=>window.testSockets.at(-1).close());
    await phone.waitForFunction(()=>/Reconnect/i.test(document.querySelector('#status').textContent));
    await phone.evaluate(()=>window.dispatchEvent(new Event('online')));
    await phone.waitForFunction(()=>window.testSockets.length>=4 && document.querySelector('#status').textContent==='');
    await phone.locator('#keyboard').tap();
    await phone.keyboard.type('-1');
    await phone.keyboard.press('Enter');
    await phone.waitForFunction(()=>Array.from(document.querySelector('.xterm-rows').children).some(row=>row.textContent.trim()==='RC-1'));
    await swipe(live,0,90);
    await phone.waitForFunction(()=>!document.querySelector('#copy').disabled);
    assert.equal((await phone.locator('#output').textContent()).split('\n').filter(x=>x.trim()==='RC-1').length,1,(await phone.locator('#output').textContent()).slice(-1000));
    await phone.locator('#follow').tap();
    execFileSync('tmux',['-L',socket,'send-keys','-t','phone:','echo FOLLOW-REFRESH','Enter']);
    await phone.waitForFunction(()=>document.querySelector('#output').textContent.includes('FOLLOW-REFRESH'));
    assert.equal(await phone.locator('#follow').getAttribute('aria-pressed'),'true');
    await phone.locator('#follow').tap();
    await phone.locator('#read-close').tap();

    tmux('send-keys','-t','phone:',`awk 'BEGIN {for(i=1;i<=3500;i++) printf "PAGE-%04d %015d\\n",i,0; print "PAGING-DONE"}'`,'Enter');
    await phone.waitForFunction(()=>Array.from(document.querySelector('.xterm-rows').children).some(row=>row.textContent.trim()==='PAGING-DONE'));
    await swipe(live,0,90);
    await phone.waitForFunction(()=>document.querySelector('#output').textContent.includes('PAGE-3500'));
    assert.equal(await phone.locator('#copy').textContent(),'Copy loaded');
    assert.ok(!(await phone.locator('#output').textContent()).includes('PAGE-0001'));
    const savedText = await phone.locator('#output').textContent();
    const savedTop = await historyScroll.evaluate(el=>{el.scrollTop=800;return el.scrollTop;});
    await phone.locator('#read-close').tap();
    const originalTabIndex = await phone.locator('#tabs button').evaluateAll(buttons=>buttons.findIndex(b=>b.getAttribute('aria-pressed')==='true'));
    const otherTab = phone.locator('#tabs button').nth(originalTabIndex===0?1:0);
    await otherTab.tap();
    await phone.waitForFunction(i=>document.querySelectorAll('#tabs button')[i].getAttribute('aria-pressed')==='false',originalTabIndex);
    await phone.locator('#read').tap();
    await phone.waitForFunction(()=>!document.querySelector('#copy').disabled);
    assert.ok(!(await phone.locator('#output').textContent()).includes('PAGE-3500'));
    await phone.locator('#read-close').tap();
    await phone.locator('#tabs button').nth(originalTabIndex).tap();
    await phone.waitForFunction(i=>document.querySelectorAll('#tabs button')[i].getAttribute('aria-pressed')==='true',originalTabIndex);
    tmux('send-keys','-t','phone:','echo AFTER-BOOKMARK','Enter');
    await phone.locator('#read').tap();
    assert.equal(await phone.locator('#output').textContent(),savedText);
    assert.ok(Math.abs(await historyScroll.evaluate(el=>el.scrollTop)-savedTop)<=2);
    const position = await phone.evaluate(()=>{
        const scroll=document.querySelector('#history-scroll');
        scroll.scrollTop=200;
        const r=scroll.getBoundingClientRect();
        const range=document.caretRangeFromPoint(r.left+2,r.top+2);
        range.setEnd(range.startContainer,Math.min(range.startOffset+1,range.startContainer.length));
        window.readingRange=range;
        document.querySelector('#earlier').click();
        return range.getBoundingClientRect().top;
    });
    await phone.waitForFunction(()=>document.querySelector('#output').textContent.includes('PAGE-0001'));
    const restoredTop = await phone.evaluate(()=>window.readingRange.getBoundingClientRect().top);
    assert.ok(Math.abs(restoredTop-position)<=2,`Position after loading earlier: ${restoredTop}, before: ${position}`);
    assert.equal(await phone.locator('#copy').textContent(),'Copy all');
    await phone.locator('#read-close').tap();

    await swipe(live,0,90);
    await phone.waitForFunction(()=>document.querySelector('#copy').textContent==='Copy loaded' && document.querySelector('#output').textContent.includes('AFTER-BOOKMARK'));
    await phone.getByRole('button',{name:'Find in history'}).tap();
    const query = phone.getByRole('searchbox',{name:'Search history'});
    const marked = phone.locator('#output mark');
    await query.fill('page-349');
    assert.equal(await marked.textContent(),'PAGE-349');
    assert.equal(await phone.locator('#find-result').textContent(),'1 of 10');
    await phone.getByRole('button',{name:'Previous match'}).tap();
    assert.equal(await phone.locator('#find-result').textContent(),'10 of 10');
    await phone.getByRole('button',{name:'Next match'}).tap();
    assert.equal(await phone.locator('#find-result').textContent(),'1 of 10');
    await query.fill('PAGE-.*');
    assert.equal(await marked.count(),0);
    await query.fill('page-0001');
    await phone.getByRole('button',{name:'Search earlier'}).tap();
    await marked.waitFor();
    assert.equal(await marked.textContent(),'PAGE-0001');
    await phone.locator('#read-close').tap();

    tmux('send-keys','-t','phone:',`printf '\\033[1;38;2;12;34;56;48;5;22mCOLOUR\\033[0m-plain\\n'`,'Enter');
    await phone.waitForFunction(()=>Array.from(document.querySelector('.xterm-rows').children).some(row=>row.textContent.trim()==='COLOUR-plain'));
    await swipe(live,0,90);
    await phone.waitForFunction(()=>Array.from(document.querySelectorAll('#output span')).some(el=>el.textContent.includes('COLOUR') && getComputedStyle(el).color==='rgb(12, 34, 56)'));
    const colored = phone.locator('#output span').filter({hasText:'COLOUR'}).last();
    assert.equal(await colored.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 95, 0)');
    assert.equal(await colored.evaluate(el=>getComputedStyle(el).fontWeight),'700');
    assert.ok(!(await phone.locator('#output').textContent()).includes('\x1b'));
    await phone.locator('#find').tap();
    await query.fill('colour-plain');
    assert.equal((await marked.allTextContents()).join(''),'COLOUR-plain');
    await phone.locator('#find').tap();
    if(await phone.locator('#reader-fit').isVisible()) await phone.locator('#reader-fit').tap();
    assert.equal(await phone.locator('#reader-fit').isVisible(),false);
    const narrowFont = parseFloat(await font('#output'));
    await phone.setViewportSize({width:580,height:420});
    await phone.waitForFunction(before=>parseFloat(getComputedStyle(document.querySelector('#output')).fontSize)>before,narrowFont);
    await phone.waitForFunction(()=>getComputedStyle(document.querySelector('.xterm-rows')).fontSize==='16px');
    const persistedReaderText = await phone.locator('#output').textContent();
    await historyScroll.evaluate(el=>{el.scrollTop=600;});
    const persistedReaderLine = await readerLine();
    assert.notEqual(persistedReaderLine,persistedReaderText.split('\n')[0]);
    await phone.reload();
    await phone.locator('#tabs button').first().waitFor();
    await phone.waitForFunction(()=>document.querySelector('#status').textContent==='');
    await phone.locator('#read').tap();
    assert.equal(await phone.locator('#output').textContent(),persistedReaderText);
    assert.equal(await readerLine(),persistedReaderLine);
    assert.ok(await historyScroll.evaluate(el=>el.scrollTop)>0);
    await phone.locator('#read-close').tap();

    await phone.route('**/token',route=>route.fulfill({contentType:'text/html',body:'<p>Gateway sign in</p>'}));
    await phone.evaluate(()=>window.testSockets.at(-1).close());
    await phone.locator('#signin').waitFor();
    assert.equal(await phone.locator('#signin').getAttribute('href'),phone.url());
    await phone.unroute('**/token');
    await phone.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await phone.waitForFunction(()=>document.querySelector('#signin').hidden && document.querySelector('#status').textContent==='');
    assert.deepEqual(errors,[]);
    console.log('PASS: orientation text sizes, keyboard layout, expandable composer, history, shortcuts, tabs, mirroring');
})().catch(error=>{
    console.error(error);
    if(serverOutput && !process.env.DEBUG) console.error(`TTYP output:\n${serverOutput.slice(-4000)}`);
    process.exitCode=1;
}).finally(async()=>{
    await browser?.close();
    if(server && server.exitCode===null && server.signalCode===null) {
        const exited = once(server,'exit');
        server.kill('SIGTERM');
        if(!(await Promise.race([exited.then(()=>true),delay(2000).then(()=>false)]))) {
            server.kill('SIGKILL');
            await exited;
        }
    }
    try{execFileSync('tmux',['-L',socket,'kill-server'],{stdio:'ignore'});}catch{}
});
