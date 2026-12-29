// Scrolls the wheel through Map -> Write and records the line's tip and the slide, frame by frame. node smooth-how.mjs PAGE
import {readFileSync} from 'node:fs';
let src=readFileSync(new URL('./smooth-opening.mjs',import.meta.url),'utf8');const i=src.indexOf("await send('Page.addScriptToEvaluateOnNewDocument'");const head=src.slice(src.indexOf('\n')+1,i);
const body=`await send('Page.addScriptToEvaluateOnNewDocument',{source:"window.__a=[];const P=CanvasRenderingContext2D.prototype,ar=P.arc,cl=P.clearRect;let last=null,t0=0;P.clearRect=function(...a){if(this.canvas.closest('#how, #how-it-works')){__a.push(last);last=null}return cl.apply(this,a)};P.arc=function(x,y,r,...b){if(r===4.5&&this.canvas.closest('#how, #how-it-works')){const m=this.getTransform();last=[performance.now(),(m.a*x+m.e)/m.a,y]}return ar.call(this,x,y,r,...b)}"});
await send('Page.navigate',{url:'file://'+resolve(process.argv[2])});await zz(1800);
const S=1.42,E=2.5;await ev("(()=>{const r=document.querySelector('#how, #how-it-works').getBoundingClientRect();scrollTo({top:r.top+scrollY+(r.height-innerHeight)*"+S+"/5.6,behavior:'instant'})})()");await zz(600);await ev('__a.length=0');
const px=await ev("(document.querySelector('#how, #how-it-works').offsetHeight-innerHeight)*"+(E-S)+"/5.6"),n=Math.round(px/100);
for(let k=0;k<n;k++){await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:700,y:500,deltaX:0,deltaY:100});await zz(120)}await zz(700);
const r=JSON.parse(await ev('JSON.stringify(__a)')),v=r.slice(1).map((q,j)=>q&&r[j]?(q[1]-r[j][1])/Math.max(1,(q[0]-r[j][0])/16.7):0),abs=v.map(Math.abs).sort((a,b)=>a-b);let turns=0,s=0;for(const x of v)if(Math.abs(x)>.6){const g=Math.sign(x);if(s&&g!==s)turns++;s=g}
console.log(process.argv[2],{wheelClicks:n,frames:r.length,fastestTipPxPerFrame:Math.round(abs.at(-1)),typicalFast95:Math.round(abs[Math.floor(abs.length*.95)]),timesTheTipReverses:turns});const ok=turns<=2;console.log(ok?'PASS':'FAIL: the line reversed more than twice');end(ok);`;
const f=new URL('./.smooth-how-run.mjs',import.meta.url);(await import('node:fs')).writeFileSync(f,head+body);await import(f);
