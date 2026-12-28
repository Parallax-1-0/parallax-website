/* Three pictures made of the same bars, and the hand-over from the candlesticks. */
const PODS=(()=>{'use strict';const {clamp,mix,step,calm}=PX,INK='#17151c',VIOLET='#6c4fd6',PAPER='#fbfafc',glide=t=>{t=clamp(t);return t*t*t*(t*(t*6-15)+10)};
/* one bar of a picture. b: the box {x: left, y: bottom, w, h}. live 0..1 and time set it moving */
const worth=u=>.40+.16*u,price=(u,m)=>worth(u)+.30*Math.sin(u*7.6+.5+m)*(.55+.45*u);
const POSE=[
 /* Frontier: few use it, then everyone does. The early ones are violet */
 (i,n,b,time,live)=>{const u=i/(n-1),s=1/(1+Math.exp(-(u-.56)*10.5)),e=.36+.13*Math.sin(time*1.1)*live,y0=b.y-b.h*(.035+.93*s);return{x:b.x+b.w*(i+.5)/n,y0,y1:b.y,w:b.w/n*.62,r:0,v:1-step(e-.03,e+.03,u)}},
 /* Value macro: bars measure the gap between a price and what it is worth. Below worth is violet */
 (i,n,b,time,live)=>{const u=i/(n-1),p=price(u,live*Math.sin(time*.7)*.9),q=worth(u),lo=Math.min(p,q),hi=Math.max(p,q,lo+.012);return{x:b.x+b.w*(i+.5)/n,y0:b.y-b.h*hi,y1:b.y-b.h*lo,w:b.w/n*.62,r:0,v:step(.004,-.004,p-q)}},
 /* Social arbitrage: people, and how far something has spread among them */
 (i,n,b,time,live)=>{const R=Math.min(b.w,b.h)/2*.94,k=Math.sqrt((i+.5)/n),a=i*2.39996,e=.52+.34*Math.sin(time*1.1)*live,d=R*1.77/Math.sqrt(n)*.62,x=b.x+(b.left?R/.94:b.w/2)+R*k*Math.cos(a)*(b.left?1:Math.min(1.35,b.w/b.h)),y=b.y-b.h/2+R*k*Math.sin(a);return{x,y0:y-d/2,y1:y+d/2,w:d,r:1,v:1-step(e-.08,e+.08,k)}}];
const blend=(a,b,t)=>{const o={};for(const k of ['x','y0','y1','w','r','v'])o[k]=mix(a[k],b[k],t);o.h0=mix(a.h0??a.y0,b.h0??b.y0,t);o.h1=mix(a.h1??a.y1,b.h1??b.y1,t);return o};
const bar=(g,o,al=1)=>{const h=Math.max(1,o.y1-o.y0),line=clamp(o.w*.09,1.15,2),r=Math.min(o.w,h)/2*o.r;
 const box=(x,y,w,h,r)=>{g.beginPath();r>.3?g.roundRect(x,y,w,h,r):g.rect(x,y,w,h)};
 if(o.h0<o.y0-.5||o.h1>o.y1+.5){g.globalAlpha=al;g.strokeStyle=o.v>.5?VIOLET:INK;g.lineWidth=line;g.beginPath();g.moveTo(o.x,o.h0);g.lineTo(o.x,o.h1);g.stroke()}
 if(o.v<1){g.globalAlpha=al;box(o.x-o.w/2+line/2,o.y0+line/2,Math.max(.5,o.w-line),Math.max(.5,h-line),r);g.fillStyle=PAPER;g.fill();g.globalAlpha=al*(1-o.v);g.strokeStyle=INK;g.lineWidth=line;g.stroke()}
 if(o.v>0){g.globalAlpha=al*o.v;box(o.x-o.w/2,o.y0,o.w,h,r);g.fillStyle=VIOLET;g.fill()}g.globalAlpha=1};
/* the line that belongs to a picture: the ground, or what the price is worth */
const rule=(g,kind,b,al,w=1.5)=>{if(al<=0||kind===2)return;g.globalAlpha=al;g.strokeStyle=INK;g.lineWidth=w;g.lineCap='round';g.beginPath();if(kind===0){g.moveTo(b.x,b.y);g.lineTo(b.x+b.w*al,b.y)}else{g.moveTo(b.x,b.y-b.h*worth(0));g.lineTo(b.x+b.w*al,b.y-b.h*worth(al))}g.stroke();g.globalAlpha=1};
/* run(end, layout, draw): draw(g,W,H,s,time,f) with s in screens since the candlesticks stopped */
const run=(end,layout,draw,id='pods',before=(g,W,H,s,time)=>PX.quarter.paint(g,W,H,PX.quarter.END+s,time))=>{const root=document.getElementById(id),cv=root.querySelector('canvas'),g=cv.getContext('2d');let mode='',size='';
 const set=()=>{const m=calm.matches?'still':'on';if(m===mode)return;mode=m;size='';root.classList.toggle('on',m==='on');root.classList.toggle('still',m==='still');root.style.height=m==='on'?`calc(${end*100}vh + 100svh)`:'';PX.redraw()};set();calm.addEventListener('change',set);
 if(document.fonts)document.fonts.ready.then(()=>{size='';PX.redraw()});
 PX.frame(root,f=>{const W=cv.clientWidth,H=cv.clientHeight,top=root.getBoundingClientRect().top,on=mode==='on';if(!W)return;
  if(on){const live=top<=.5;root.classList.toggle('live',live);if(!live)return}
  if(size!==W+'x'+H){size=W+'x'+H;layout(W,H)}
  PX.fit(cv,f.dpr);g.setTransform(f.dpr,0,0,f.dpr,0,0);g.clearRect(0,0,W,H);const s=on?-(top+f.lag)/innerHeight:end,time=on?performance.now()/1000:0;
  if(s<0)before(g,W,H,s,time);draw(g,W,H,s,time,f,on)})};
return{POSE,blend,bar,rule,run,glide}})();
