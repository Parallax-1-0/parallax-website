// Screenshots with a private headless Chrome. See help text below.
import {spawn} from 'node:child_process';import {mkdtempSync,readFileSync,writeFileSync,existsSync,rmSync,mkdirSync} from 'node:fs';import {tmpdir} from 'node:os';import {join,resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
const R=dirname(dirname(fileURLToPath(import.meta.url))),[page,prefix,...o]=process.argv.slice(2);
if(!page||!prefix){console.log(`node tools/screenshots.mjs index.html PREFIX [--size 1440x860] [--at LIST] [--calm] [--scale 0.6] [--wait 700]
 LIST is comma separated stops, taken in order; default "0". Each stop is one screenshot:
   #how@0.4            scroll to 40% through a tall pinned element (0 = top at top, 1 = bottom at bottom)
   0.5                 scroll to 50% of the whole page
   ...+m700x300        then move the mouse to 700,300 (real moves, in CSS px)
   ...+c700x300        then click there          ...+k:Tab   press a key       ...+w1500  wait 1500 ms more
 Example: --at "#how@0,#how@0.2,#how@0.2+m900x400+w800"
 --calm = reduced motion. --query "cursor=lens" adds a query string. Files: shots/PREFIX-1.png, -2.png ...`);process.exit(0)}
const opt=(n,d)=>{const i=o.indexOf('--'+n);return i<0?d:o[i+1]},calm=o.includes('--calm'),[W,H]=opt('size','1440x860').split('x').map(Number),scale=+opt('scale','0.6'),wait=+opt('wait','700'),stops=opt('at','0').split(','),q=opt('query','');
const dir=mkdtempSync(join(tmpdir(),'px-')),bin=['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Chromium.app/Contents/MacOS/Chromium'].find(existsSync);
const ch=spawn(bin,['--headless=new','--remote-debugging-port=0','--user-data-dir='+dir,'--no-first-run','--no-default-browser-check','--hide-scrollbars','--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist','--allow-file-access-from-files','--disable-background-networking','about:blank'],{stdio:'ignore'});
const zz=t=>new Promise(r=>setTimeout(r,t)),bye=c=>{try{ch.kill()}catch{}setTimeout(()=>{try{rmSync(dir,{recursive:true,force:true})}catch{}process.exit(c)},400)};setTimeout(()=>{console.log('TIMEOUT');bye(1)},150000);
try{const pf=join(dir,'DevToolsActivePort');for(let i=0;i<100&&!existsSync(pf);i++)await zz(100);const port=readFileSync(pf,'utf8').split('\n')[0];
let tg;for(let i=0;i<30&&!tg;i++){tg=(await(await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t=>t.type==='page');if(!tg)await zz(100)}
const ws=new WebSocket(tg.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);let id=0;const wait4={},logs=[];
ws.onmessage=m=>{const d=JSON.parse(m.data);if(d.id){wait4[d.id]?.(d);delete wait4[d.id]}else if(d.method==='Runtime.exceptionThrown')logs.push('EXCEPTION '+(d.params.exceptionDetails.exception?.description||d.params.exceptionDetails.text));else if(d.method==='Runtime.consoleAPICalled'&&['error','warning'].includes(d.params.type))logs.push(d.params.type+' '+d.params.args.map(a=>a.value||a.description).join(' '))};
const send=(method,params={})=>new Promise(r=>{wait4[++id]=r;ws.send(JSON.stringify({id,method,params}))}),ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true});if(r.result?.exceptionDetails)logs.push('EVAL '+r.result.exceptionDetails.exception?.description);return r.result?.result?.value};
await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:W,height:H,deviceScaleFactor:2,mobile:W<700});if(W<700)await send('Emulation.setTouchEmulationEnabled',{enabled:true});
if(calm)await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
await send('Page.navigate',{url:'file://'+resolve(R,page)+(q?'?'+q:'')});await zz(2200);mkdirSync(join(R,'shots'),{recursive:true});let n=0;
for(const s of stops){const [w,...acts]=s.split('+');
 const y=await ev(`(()=>{const s=${JSON.stringify(w)},i=s.lastIndexOf('@');let y;if(i>0){const e=document.querySelector(s.slice(0,i));if(!e)return'missing '+s;const r=e.getBoundingClientRect();y=r.top+scrollY+(r.height-innerHeight)*(+s.slice(i+1))}else y=(document.documentElement.scrollHeight-innerHeight)*(+s||0);scrollTo({top:y,behavior:'instant'});return Math.round(y)})()`);await zz(wait);
 for(const a of acts){const k=a[0],v=a.slice(1);if(k==='w')await zz(+v);else if(k==='k'){const key=a.slice(2);for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:{Tab:9,Enter:13,Escape:27}[key]||0})}else{const [x,yy]=v.split('x').map(Number);for(let i=1;i<=8;i++){await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x-40+i*5,y:yy-24+i*3});await zz(16)}if(k==='c')for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x,y:yy,button:'left',clickCount:1});await zz(700)}}
 const im=await send('Page.captureScreenshot',{format:'png',clip:{x:0,y:await ev('scrollY'),width:W,height:H,scale:scale/2*1}});const f=`shots/${prefix}-${++n}.png`;writeFileSync(join(R,f),Buffer.from(im.result.data,'base64'));console.log(f,s,'scrollY',y)}
await ev('window.PX&&(PX.ms.length=0)');await zz(1500);
console.log('page',await ev(`JSON.stringify({scrollWidth:document.documentElement.scrollWidth,innerWidth,heightInScreens:+(document.documentElement.scrollHeight/innerHeight).toFixed(1),scriptMsPerFrame:window.PX&&PX.ms.length?[...PX.ms].sort((a,b)=>a-b).map(x=>+x.toFixed(2)).filter((x,i,a)=>i===(a.length>>1)||i===Math.floor(a.length*.95)):null,frames:window.PX?.ms.length})`));
console.log(logs.length?'CONSOLE:\n'+[...new Set(logs)].slice(0,12).join('\n'):'console clean');bye(logs.length?1:0)}catch(e){console.log('FAILED',e.stack);bye(1)}
