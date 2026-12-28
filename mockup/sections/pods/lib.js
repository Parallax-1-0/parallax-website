/* Three pictures made of the same bars, and the hand-over from the candlesticks. */
const PODS=(()=>{'use strict';const {clamp,mix,step,calm}=PX,INK='#17151c',VIOLET='#6c4fd6',PAPER='#fbfafc',glide=t=>{t=clamp(t);return t*t*t*(t*(t*6-15)+10)};
/* one bar of a picture. b: the box {x: left, y: bottom, w, h}. live 0..1 and time set it moving */
const worth=u=>.40+.16*u,price=(u,m)=>worth(u)+.30*Math.sin(u*7.6+.5+m)*(.55+.45*u);
/* Robotic Arm: 21 pieces in units of the picture's height, x from its left edge and y up from the ground.
   Two violet blocks move among three stacks, always to the empty one, so the motion never has to start over with a jump. */
const ARM=(()=>{const S=.12,L1=.50,L2=.46,FOOT=[.17,.29],AT=[.50,.72,.94],HIGH=.76,GRIP=.13,TURN=6.4;
 const top=k=>S*(k+1),smooth=(a,b,t)=>glide((t-a)/(b-a));
 /* one move: [from, to, the block that travels, where the other one waits]. Six moves bring both blocks home */
 const MOVES=[[1,2,0,0],[0,1,1,2],[2,0,0,1],[1,2,1,0],[0,1,0,2],[2,0,1,1]];
 const state=time=>{const n=time/TURN,k=((Math.floor(n)%6)+6)%6,t=(n-Math.floor(n))*TURN,[from,to,block,rest]=MOVES[k],last=MOVES[(k+5)%6][1];
  /* over to the block, down, close, up, across, down, open, up */
  const x=mix(mix(AT[last],AT[from],smooth(0,1.3,t)),AT[to],smooth(2.9,4.5,t)),dip=smooth(1.1,2,t)*(1-smooth(2.3,3.1,t)),drop=smooth(4.3,5.2,t)*(1-smooth(5.5,6.4,t));
  const y=HIGH-dip*(HIGH-top(from)-S/2-GRIP)-drop*(HIGH-top(to)-S/2-GRIP),shut=smooth(2,2.3,t)*(1-smooth(5.2,5.5,t)),held=t>2.15&&t<5.35;
  const blocks=[];blocks[block]=held?[x,y-GRIP]:t<=2.15?[AT[from],top(from)+S/2]:[AT[to],top(to)+S/2];blocks[1-block]=[AT[rest],top(rest)+S/2];return{x,y,shut,blocks}};
 const link=(p,q,w)=>({x:(p[0]+q[0])/2,y:(p[1]+q[1])/2,w,h:Math.hypot(q[0]-p[0],q[1]-p[1]),a:Math.atan2(q[0]-p[0],q[1]-p[1]),r:1,v:0}),disc=(p,d,v)=>({x:p[0],y:p[1],w:d,h:d,r:1,v}),block=(x,y,v)=>({x,y,w:S*.94,h:S*.94,r:0,v});
 const pose=time=>{const {x,y,shut,blocks}=state(time),[fx,fy]=FOOT,dx=x-fx,dy=y-fy,d=Math.min(L1+L2-.002,Math.hypot(dx,dy)),u=(d*d+L1*L1-L2*L2)/(2*d),h=Math.sqrt(Math.max(0,L1*L1-u*u)),elbow=[fx+(dx*u-dy*h)/d,fy+(dy*u+dx*h)/d],wrist=[x,y],open=S*mix(.72,.56,shut);
  return[...AT.flatMap((q,k)=>Array.from({length:k+1},(_,j)=>block(q,S*(j+.5),0))),block(...blocks[0],1),block(...blocks[1],1),
   {x:fx,y:.025,w:.34,h:.05,r:0,v:0},{x:fx,y:.16,w:.15,h:.22,r:0,v:0},link(FOOT,elbow,.115),link(elbow,wrist,.085),
   disc(FOOT,.17,0),disc(FOOT,.07,1),disc(elbow,.14,0),disc(elbow,.055,1),disc(wrist,.10,0),
   {x,y:y-.055,w:S*1.6,h:.032,r:0,v:0},{x:x-open,y:y-.105,w:.026,h:.10,r:0,v:0},{x:x+open,y:y-.105,w:.026,h:.10,r:0,v:0},disc(wrist,.04,1)]};
 let kept=null,at=NaN;
 return{REST:4,piece:(i,b,time)=>{if(at!==time){kept=pose(time);at=time}const o=kept[i],k=Math.min(b.h,b.w/1.02),x0=b.left?b.x:b.x+(b.w-k*1.02)/2,y=b.y-o.y*k;return{x:x0+o.x*k,y0:y-o.h*k/2,y1:y+o.h*k/2,w:o.w*k,r:o.r,v:o.v,a:o.a||0}},
  /* which candle becomes which piece: left stays left, so few paths cross */
  take:(()=>{const p=pose(4),out=[];p.map((o,i)=>i).sort((i,j)=>p[i].x-p[j].x).forEach((i,k)=>out[i]=k);return out})()}})();
const POSE=[
 /* Frontier: a robotic arm that sorts blocks. See ARM */
 (i,n,b,time)=>ARM.piece(i,b,time),
 /* Value macro: bars measure the gap between a price and what it is worth. Below worth is violet */
 (i,n,b,time,live)=>{const u=i/(n-1),p=price(u,live*Math.sin(time*.7)*.9),q=worth(u),lo=Math.min(p,q),hi=Math.max(p,q,lo+.012);return{x:b.x+b.w*(i+.5)/n,y0:b.y-b.h*hi,y1:b.y-b.h*lo,w:b.w/n*.62,r:0,v:step(.004,-.004,p-q)}},
 /* Social arbitrage: people, and how far something has spread among them */
 (i,n,b,time,live)=>{const R=Math.min(b.w,b.h)/2*.94,k=Math.sqrt((i+.5)/n),a=i*2.39996,e=.52+.34*Math.sin(time*1.1)*live,d=R*1.77/Math.sqrt(n)*.62,x=b.x+(b.left?R/.94:b.w/2)+R*k*Math.cos(a)*(b.left?1:Math.min(1.35,b.w/b.h)),y=b.y-b.h/2+R*k*Math.sin(a);return{x,y0:y-d/2,y1:y+d/2,w:d,r:1,v:1-step(e-.08,e+.08,k)}}];
const blend=(a,b,t)=>{const o={};for(const k of ['x','y0','y1','w','r','v'])o[k]=mix(a[k],b[k],t);o.h0=mix(a.h0??a.y0,b.h0??b.y0,t);o.h1=mix(a.h1??a.y1,b.h1??b.y1,t);o.a=mix(a.a||0,b.a||0,t);return o};
const bar=(g,o,al=1)=>{const h=Math.max(1,o.y1-o.y0),line=clamp(o.w*.09,1.15,2),r=Math.min(o.w,h)/2*o.r;
 if(o.a){const y=(o.y0+o.y1)/2;g.save();g.translate(o.x,y);g.rotate(o.a);g.translate(-o.x,-y);bar(g,{...o,a:0},al);g.restore();return}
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
return{ARM,POSE,blend,bar,rule,run,glide}})();
