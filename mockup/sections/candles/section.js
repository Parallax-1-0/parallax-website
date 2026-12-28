(()=>{'use strict';
const root=document.getElementById('candles');if(!root)return;
const cv=root.querySelector('canvas'),own=cv.getContext('2d'),lines=[...root.querySelectorAll('.say p')],{clamp,mix,step,calm,seeded}=PX;if(!own)return;let g=own;
const INK='#17151c',SOFT='#5f5c69',VIOLET='#6c4fd6',PAPER='#fbfafc',N=63,MID=31,GROUP=21;

/* The story, in screens of scrolling after the section reaches the top. Everything follows from this one number,
   so scrolling back up plays it backwards. The CSS height is 100vh plus END. */
const T={draw:[-.55,.22],fold:[.26,.66],back:[.68,1.26],part:[1.44,1.90]},END=2.05;
const at=(s,[a,b])=>clamp((s-a)/(b-a)),glide=t=>t*t*t*(t*(t*6-15)+10);

/* 63 made-up trading days. The level wanders up and down and ends near where it began. */
const R=seeded(29),bell=()=>(R()+R()+R()+R()-2)/.58,days=[];
{let last=0;for(let i=0;i<N;i++){const target=2.7*Math.sin(i/N*Math.PI*2*1.5+.2)-1.1*Math.sin(i/N*Math.PI*2*3.1+.5)+.9*Math.sin(i*.83),open=last+bell()*.12,close=mix(open,target,.42)+bell()*.62;
 days.push({o:open,c:close,h:Math.max(open,close)+Math.abs(bell())*.42+.08,l:Math.min(open,close)-Math.abs(bell())*.42-.08});last=close}}
/* the middle day, minute by minute: a walk from its open to its close that touches its high and its low once */
const PATH=[];{const d=days[MID];d.c=d.o+1.15;d.h=d.c+.52;d.l=d.o-.60;days[MID+1].o=d.c+.05;const e=days[MID+1];e.h=Math.max(e.h,e.o+.1);e.l=Math.min(e.l,e.o-.1);
 const M=340,key=[[0,d.o],[.10,d.o+.22],[.27,d.l],[.40,d.o+.35],[.50,d.o+.12],[.74,d.h],[.86,d.c-.28],[1,d.c]];let w=0;
 for(let i=0;i<=M;i++){const t=i/M;let k=0;while(k<key.length-2&&t>key[k+1][0])k++;const [a,b]=[key[k],key[k+1]],q=(t-a[0])/(b[0]-a[0]);w=w*.86+bell()*.055;
  PATH.push([t,mix(a[1],b[1],q*q*(3-2*q))+w*Math.min(1,Math.sin(Math.PI*q)*1.6+.25*(t>.02&&t<.98?1:0))])}
 d.h=Math.max(...PATH.map(p=>p[1]));d.l=Math.min(...PATH.map(p=>p[1]))}
const range=a=>{const h=Math.max(...a.map(d=>d.h)),l=Math.min(...a.map(d=>d.l));return{r:h-l,m:(h+l)/2}};
const ALL=range(days),DAY=range([days[MID]]),PART=[0,1,2].map(k=>range(days.slice(k*GROUP,(k+1)*GROUP)));

const next=document.getElementById('pods')?.hasAttribute('data-follows');let mode='';
const setMode=()=>{const m=calm.matches?'still':'on';if(m===mode)return;mode=m;root.classList.toggle('on',m==='on');root.classList.toggle('still',m==='still');PX.redraw()};
setMode();calm.addEventListener('change',setMode);

const gutter=()=>parseFloat(getComputedStyle(root.querySelector('.note')).paddingLeft);
const candle=(x,yo,yc,yh,yl,w,up,a)=>{
 const top=Math.min(yo,yc),h=Math.max(1,Math.abs(yo-yc)),line=clamp(w*.055,1.15,2.5);g.globalAlpha=a;
 g.strokeStyle=up?VIOLET:INK;g.lineWidth=line;g.beginPath();g.moveTo(x,yh);g.lineTo(x,yl);g.stroke();
 if(up){g.fillStyle=VIOLET;g.fillRect(x-w/2,top,w,h)}else{g.fillStyle=PAPER;g.fillRect(x-w/2,top,w,h);const i=line/2;g.strokeRect(x-w/2+i,top+i,Math.max(.5,w-line),Math.max(.5,h-line))}
 g.globalAlpha=1};

/* one frame of the story, on any canvas of the same size */
function paint(ctx,W,H,s,time){g=ctx;
 const phone=W<=700,foot=phone?150:140,cy=(H-foot)/2+(phone?18:14),room=(H-foot)*(phone?.72:.74),cx=W/2;
 const drawn=step(0,1,at(s,T.draw)),fold=glide(at(s,T.fold)),z=at(s,T.back),zoom=glide(z),part=glide(at(s,T.part));

 /* the view: from one day to all of them. Both directions shrink by a steady ratio, as a camera pulling back would */
 const gut=gutter(),slot0=Math.min(W*.42,230),slot1=(W-2*gut)/N,slot=slot0*(slot1/slot0)**zoom;
 const k0=room/DAY.r,k1=room/ALL.r,k=k0*(k1/k0)**zoom,q=k0===k1?zoom:(1/k-1/k0)/(1/k1-1/k0),mid=mix(DAY.m,ALL.m,q);
 /* three columns, on the same grid as the cards */
 const inner=Math.min(1280,W-2*gut),gap=phone?26:Math.min(120,W*.08),col=(inner-2*gap)/3,slot2=col/GROUP;
 const place=i=>{const n=Math.floor(i/GROUP),x1=cx+(i-MID)*slot,x2=cx+(n-1)*(col+gap)+(i-n*GROUP-10)*slot2;return mix(x1,x2,part)};
 const Y=(v,i)=>{const n=PART[Math.floor(i/GROUP)],y1=cy-(v-mid)*k;return part?mix(y1,cy-(v-n.m)*room*.62/n.r,part):y1};
 const body=mix(slot,slot2,part)*.62;

 /* the other days, from the middle outward */
 if(z>0)for(let i=0;i<N;i++){if(i===MID)continue;const x=place(i);if(x<-slot||x>W+slot)continue;
  const n=Math.abs(i-MID),a=step(0,1,clamp((z-.04-n*.0125)/.2));if(a<=0)continue;let {o,c,h,l}=days[i];
  /* the last day of the chart, and later of each group, is still trading */
  const live=i===N-1?1:(i+1)%GROUP===0?part:0;if(live){c+=live*(.34*Math.sin(time*1.1+i)+.20*Math.sin(time*2.7+i*2));h=Math.max(h,c+.05);l=Math.min(l,c-.05)}
  const m=(o+c)/2,e=v=>Y(mix(m,v,a),i);candle(x,e(o),e(c),e(h),e(l),body,c>=o,a)}

 /* the middle day: a line, then a candle */
 const d=days[MID],x=place(MID),y=v=>Y(v,MID),shut=step(.62,1,fold);
 if(shut>0)candle(x,y(d.o),y(d.c),y(d.h),y(d.l),Math.max(1,body*shut),true,step(.55,.9,fold));
 if(fold<1&&drawn>0){const span=mix(W-2*gut-(phone?0:120),0,fold),n=drawn*(PATH.length-1),e=Math.floor(n);
  g.globalAlpha=1-step(.86,1,fold);g.strokeStyle=VIOLET;g.lineWidth=phone?2:2.75;g.lineJoin=g.lineCap='round';g.beginPath();
  let px=0,py=0;for(let i=0;i<=Math.min(e+1,PATH.length-1);i++){const last=i>e,r=last?n-e:1,p=PATH[i],b=PATH[Math.max(0,i-1)];px=x+(mix(b[0],p[0],r)-.5)*span;py=y(mix(b[1],p[1],r));i?g.lineTo(px,py):g.moveTo(px,py)}g.stroke();
  g.fillStyle=VIOLET;g.globalAlpha*=1-step(.1,.5,fold);g.beginPath();g.arc(px,py,phone?4.5:6,0,7);g.fill();g.globalAlpha=1}

 /* what the parts of a candle are, while it is large */
 const tag=step(.70,1,fold)*(1-step(.02,.20,z));
 if(tag>0){g.font=`400 ${phone?14:16}px Inter,system-ui,sans-serif`;g.textBaseline='middle';g.globalAlpha=tag;g.lineWidth=1;g.strokeStyle='#bdb8c9';g.fillStyle=SOFT;
  for(const [word,v,side] of [['High',d.h,1],['Close',d.c,1],['Open',d.o,-1],['Low',d.l,-1]]){const wick=word==='High'||word==='Low',x0=x+side*(wick?10:body/2+10),x1=x+side*(body/2+(phone?26:44));g.beginPath();g.moveTo(x0,y(v));g.lineTo(x1,y(v));g.stroke();g.textAlign=side>0?'left':'right';g.fillText(word,x1+side*8,y(v))}
  g.globalAlpha=1}

 /* the drawing thins out above the words, so nothing ever runs through them */
 const e0=H-foot+(phone?6:0);g.save();g.globalCompositeOperation='destination-out';const fade=g.createLinearGradient(0,e0-46,0,e0+6);fade.addColorStop(0,'rgba(0,0,0,0)');fade.addColorStop(1,'#000');g.fillStyle=fade;g.fillRect(0,e0-46,W,H-e0+46);g.restore()}

/* where the 63 candles stand once they have parted, for the section that follows */
const parted=(W,H,time)=>{const phone=W<=700,foot=phone?150:140,cy=(H-foot)/2+(phone?18:14),room=(H-foot)*(phone?.72:.74),inner=Math.min(1280,W-2*gutter()),gap=phone?26:Math.min(120,W*.08),col=(inner-2*gap)/3,sl=col/GROUP;
 return days.map((d,i)=>{const n=Math.floor(i/GROUP);let {o,c,h,l}=d;if(i===N-1||(i+1)%GROUP===0){c+=.34*Math.sin(time*1.1+i)+.20*Math.sin(time*2.7+i*2);h=Math.max(h,c+.05);l=Math.min(l,c-.05)}
  const y=v=>cy-(v-PART[n].m)*room*.62/PART[n].r;return{x:W/2+(n-1)*(col+gap)+(i-n*GROUP-10)*sl,y0:Math.min(y(o),y(c)),y1:Math.max(y(o),y(c)),h0:y(h),h1:y(l),w:sl*.62,r:0,v:c>=o?1:0}})};
PX.quarter={paint,parted,END,gutter};

PX.frame(root,f=>{
 const W=cv.clientWidth,H=cv.clientHeight;if(!W)return;PX.fit(cv,f.dpr);own.setTransform(f.dpr,0,0,f.dpr,0,0);own.clearRect(0,0,W,H);
 const s=mode==='still'?1.35:-(root.getBoundingClientRect().top+f.lag)/innerHeight;paint(own,W,H,s,mode==='still'?0:performance.now()/1000);

 const now=s<T.fold[0]+.24?0:s<T.back[0]+.26?1:next&&s>1.64?3:2;if(next)root.classList.toggle('left',now===3);if(mode==='on')lines.forEach((p,i)=>p.classList.toggle('now',i===now))});
})();
