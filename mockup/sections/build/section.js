(()=>{'use strict';
const sec=document.getElementById('build');if(!sec||!window.PX)return;
const {clamp,mix,step,calm,seeded}=PX,NS='http://www.w3.org/2000/svg';
const q=(s,e=sec)=>e.querySelector(s),pin=q('.pin'),inner=q('.in'),list=q('.cards'),h2=q('h2');

/* When each drawing plays, in screen heights scrolled since the section reached the top.
   They overlap on purpose: the next one starts while the last is still settling. */
const RANGE=[[-.5,.55],[.31,1.34],[1.10,0]],OPEN=[-.46,-.02],RISE=1.88;/* 03 ends with the section, see measure() */
const GW=168,SIDE=56;

const f=n=>Math.round(n*100)/100,pt=p=>f(p[0])+' '+f(p[1]);
const lp=(a,b,u,v=u)=>[mix(a[0],b[0],u),mix(a[1],b[1],v)];
const attr=(e,o)=>{for(const k in o)e.setAttribute(k,o[k])};
const make=(tag,parent,o={})=>{const e=document.createElementNS(NS,tag);attr(e,o);parent.append(e);return e};
const tint=(a,b,t)=>t<=0?`var(--${a})`:t>=1?`var(--${b})`:`color-mix(in srgb,var(--${b}) ${f(t*100)}%,var(--${a}))`;
const show=(e,on)=>{e.style.display=on?'':'none'};
/* steady in the middle, soft at both ends */
const glide=(a,b,v)=>{const t=clamp((v-a)/(b-a));return .55*t+.45*t*t*(3-2*t)};
/* a smooth curve through points, sampled n times per span */
const curve=(P,n,closed)=>{const o=[],L=P.length,at=i=>closed?P[(i+L)%L]:P[clamp(i,0,L-1)];
 for(let i=0;i<(closed?L:L-1);i++){const a=at(i-1),b=at(i),c=at(i+1),d=at(i+2),k=closed?.36:.5;
  for(let j=0;j<n;j++){const t=j/n,t2=t*t,t3=t2*t;o.push([0,1].map(z=>(2*t3-3*t2+1)*b[z]+(t3-2*t2+t)*k*(c[z]-a[z])+(-2*t3+3*t2)*c[z]+(t3-t2)*k*(d[z]-b[z])))}}
 o.push(closed?o[0]:P[L-1]);return o};
/* the stretch of a timed line between two moments: X are points, T their moments */
const part=(X,T,a,b)=>{const n=T.length-1;a=Math.max(a,T[0]);b=Math.min(b,T[n]);if(b<=a)return'';
 const at=(i,v)=>lp(X[i],X[i+1],(v-T[i])/((T[i+1]-T[i])||1));let i=0;while(i<n-1&&T[i+1]<=a)i++;let d='M'+pt(at(i,a));
 for(i++;i<=n&&T[i]<b;i++)d+='L'+pt(X[i]);return d+'L'+pt(at(Math.min(i,n)-1,b))};
const tip=(X,T,v)=>{const n=T.length-1;if(v>=T[n])return X[n];if(v<=T[0])return X[0];let i=0;while(T[i+1]<v)i++;return lp(X[i],X[i+1],(v-T[i])/((T[i+1]-T[i])||1))};
/* a pen stroke as a filled shape, thinning to nothing at each end: from and to are lengths along X */
const lens=X=>{const L=[0];for(let i=1;i<X.length;i++)L[i]=L[i-1]+Math.hypot(X[i][0]-X[i-1][0],X[i][1]-X[i-1][1]);return L};
const brush=(X,from,to,w,la,lb,L=lens(X))=>{const n=X.length-1;from=Math.max(0,from);to=Math.min(L[n],to);if(to-from<.5)return'';
 const half=(to-from)/2;la=Math.min(la,half);lb=Math.min(lb,half);const D=[from,from+la,to-lb,to];for(let i=0;i<=n;i++)if(L[i]>from&&L[i]<to)D.push(L[i]);D.sort((a,b)=>a-b);
 const Q=[];let i=0,last=-1;for(const d of D){if(d-last<.05)continue;last=d;while(i<n-1&&L[i+1]<d)i++;Q.push([lp(X[i],X[i+1],(d-L[i])/((L[i+1]-L[i])||1)),w/2*Math.min(1,la?(d-from)/la:1,lb?(to-d)/lb:1)])}
 const A=[],B=[];Q.forEach(([p,h],k)=>{const a=Q[Math.max(0,k-1)][0],b=Q[Math.min(Q.length-1,k+1)][0],x=b[0]-a[0],y=b[1]-a[1],l=Math.hypot(x,y)||1;A.push([p[0]-y/l*h,p[1]+x/l*h]);B.push([p[0]+y/l*h,p[1]-x/l*h])});
 return'M'+A.concat(B.reverse()).map(pt).join('L')+'Z'};
/* fresh line is violet and cools behind its head */
const HOT=12,hot=(els,parts,head,len,w)=>els.forEach((e,j)=>{const d=parts.map(([X,T,h=head])=>part(X,T,h-len*(j+1)/HOT,h-len*j/HOT)).join('');show(e,!!d);if(d)attr(e,{d,'stroke-width':w,'stroke-opacity':f(1-(j+.35)/HOT)})});

/* three kinds of evidence, drawn: a page, a pair of price candles, an event. The same marks return as sources in 03. */
const MARKS={page:'M-8-11H4L8-7V11H-8ZM4-11V-7H8M-4-2H4M-4 3H4',candle:'M-5-11V-7M-5 5V9M-9-7H-1V5H-9ZM5-8V-4M5 8V12M1-4H9V8H1Z',event:'M-9 0A9 9 0 1 1 9 0A9 9 0 1 1-9 0ZM-2.5 0A2.5 2.5 0 1 1 2.5 0A2.5 2.5 0 1 1-2.5 0Z'};
const Mark=(parent,kind)=>{const m=make('path',parent,{d:MARKS[kind]}),o=make('circle',parent);m.style.fill='var(--bg)';
 return(p,size,k,r,seen,ink)=>{/* k: 0 is the drawn mark, 1 is the small dot */
  const s=size*(1-.75*k)*(.6+.4*seen),v=seen*(1-step(.35,.85,k));show(m,v>.01);attr(m,{transform:`translate(${pt(p)}) scale(${f(s)})`,'stroke-width':f(1.5/Math.max(.3,s))});m.style.stroke=ink;m.style.opacity=f(v);
  const dr=r*step(.3,.9,k)*seen;show(o,dr>.05);attr(o,{cx:f(p[0]),cy:f(p[1]),r:f(dr)});o.style.fill=ink}};

/* ===== 01 ===== one dot branches into evidence; a line gathers the evidence and becomes the card */
const NET={hub:[.40,.52],hubS:[73,39],
 big:[[.21,.34],[.15,.82],[.61,.30],[.67,.70],[.06,.17],[.055,.55],[.85,.15],[.945,.50],[.86,.84]],
 small:[[31,20],[28,60],[112,17],[118,55],[3,11],[6,38],[140,8],[144,43],[140,70]],
 from:[-1,-1,-1,-1,0,0,2,3,3],r:[7,5.5,8,6.5],kind:['page','candle','event','page','candle'],
 bend:[.10,-.12,-.10,.10,-.12,.14,-.10,-.14,.12],
 leaf:[[0,.30,.15],[0,.265,.55],[1,.255,.70],[-1,.375,.15],[-1,.465,.85],[2,.515,.11],[2,.735,.44],[3,.58,.87],[-1,.52,.56],[1,.315,.89],[2,.71,.10],[3,.745,.90]]};
const Net=c=>{const g=c.art;c.twig=make('path',g);c.lines=make('path',g);
 c.leaves=NET.leaf.map(()=>make('circle',g));c.dots=NET.r.map(()=>make('circle',g));c.marks=NET.kind.map(k=>Mark(g,k));c.hub=make('circle',g)};
/* grow 0-1; mx,my fold it into the card */
const net=(c,F,O,grow,mx,my,born=step(0,.12,grow))=>{
 const m=(mx+my)/2,ink=tint('ink','soft',m),at=(b,s)=>[mix(F?F.x+b[0]*F.w-O[0]:s[0],s[0],mx),mix(F?F.y+b[1]*F.h-O[1]:s[1],s[1],my)],S=F?F.k:1;
 const hub=at(NET.hub,NET.hubS),N=NET.big.map((b,i)=>at(b,NET.small[i]));
 const gr=NET.from.map((p,i)=>p<0?step(.10+i*.025,.46+i*.025,grow):step(.38+(i-4)*.03,.70+(i-4)*.03,grow));
 const limb=(a,b,bend,v)=>{const k=bend*(1-m),x=(a[0]+b[0])/2-(b[1]-a[1])*k,y=(a[1]+b[1])/2+(b[0]-a[0])*k,q1=lp(a,[x,y],v),q2=lp([x,y],b,v);return`M${pt(a)}Q${pt(q1)} ${pt(lp(q1,q2,v))}`};
 let d='';gr.forEach((v,i)=>{if(v>.002)d+=limb(NET.from[i]<0?hub:N[NET.from[i]],N[i],NET.bend[i],v)});
 show(c.lines,!!d);attr(c.lines,{d:d||'M0 0','stroke-width':f(mix(F?F.pen:1.25,1.25,m))});c.lines.style.stroke=ink;
 c.dots.forEach((e,i)=>{const r=mix(NET.r[i]*S,3.2,m)*step(.86,1,gr[i]);show(e,r>.05);attr(e,{cx:f(N[i][0]),cy:f(N[i][1]),r:f(r)});e.style.fill=ink});
 c.marks.forEach((k,i)=>k(N[i+4],1.35*S,step(0,.8,m),2.5,step(.84,1,gr[i+4]),ink));
 let td='';c.leaves.forEach((e,i)=>{const [p,x,y]=NET.leaf[i],a=p<0?hub:N[p],b=at([x,y],p<0?NET.hubS:NET.small[p]),v=F?step(.62+i*.012,.86+i*.012,grow)*(1-step(.25,.8,m)):0,end=lp(a,b,v);
  if(v>.01)td+=limb(a,b,(i%2?.14:-.14),v);const r=3.2*S*step(.6,1,v);show(e,r>.05);attr(e,{cx:f(end[0]),cy:f(end[1]),r:f(r)});e.style.fill=ink});
 show(c.twig,!!td);attr(c.twig,{d:td||'M0 0','stroke-width':f(F?F.pen*.62:1)});c.twig.style.stroke=ink;
 attr(c.hub,{cx:f(hub[0]),cy:f(hub[1]),r:f(mix(13*S,5.5,m)*born)});c.hub.style.fill='var(--accent)'};

/* ===== 02 ===== loose threads go in, three hoops gather them, most are dropped, one line comes out */
const HOOP=[[.27,.66],[.53,.42],[.77,.20]],SPARE=[0,0,1,1,0,0,1],OUT=.77,IN=.14;
const THREAD=[
 {p:[[0,-.96],[.12,-.86],[.24,-.90],[.36,-1]],drop:1},
 {p:[[0,-.66],[.13,-.30],[.27,-.40],[.40,-.10],[.53,-.20],[.66,-.09],[.77,0]]},
 {p:[[0,-.36],[.13,-.66],[.27,-.10],[.40,-.40],[.52,-.60],[.62,-.66]],drop:1},
 {p:[[0,-.04],[.13,.16],[.27,.14],[.40,-.04],[.53,.03],[.66,.07],[.77,0]]},
 {p:[[0,.28],[.13,-.06],[.27,.40],[.40,.10],[.53,.23],[.66,-.02],[.77,0]]},
 {p:[[0,.50],[.13,.80],[.27,.52],[.40,.34],[.52,.56],[.63,.70]],drop:1},
 {p:[[0,.84],[.12,.56],[.24,.84],[.37,1]],drop:1}];
const tau=u=>IN+(1-IN)*u;
THREAD.forEach(t=>{t.c=curve(t.p,9);t.T=t.c.map(p=>tau(p[0]));t.end=t.T[t.T.length-1]});
const Pipe=c=>{const g=c.art;c.back=HOOP.map(()=>make('path',g));
 c.th=THREAD.map(()=>({case:make('path',g,{'stroke-linecap':'butt'}),line:make('path',g)}));c.hot=Array.from({length:HOT},()=>make('path',g));
 c.front=HOOP.map(()=>[make('path',g,{'stroke-linecap':'butt'}),make('path',g)]);
 c.tips=THREAD.map(()=>make('circle',g));c.out=make('path',g);c.head=make('circle',g);
 for(const e of [...c.back,...c.front.map(x=>x[1])])e.style.stroke='var(--ink)';
 for(const e of [c.out,...c.hot])e.style.stroke='var(--accent)'};
/* head and tail run 0-1 along the threads; a shrinks it, b drops it in */
const pipe=(c,F,O,head,tail,a,b,feed)=>{const spare=f(1-step(.05,.6,a));/* the small drawing keeps four threads and two hoops */
 const x0=mix(F?F.x-O[0]:0,0,a),w=mix(F?F.w:160,160,a),hh=mix(F?F.h/2:38,38,a),cy=mix(F?F.y+F.h/2-O[1]:40,40,b),S=mix(F?F.k:1,.62,a),pen=mix(F?F.pen:1.25,1.25,a),ink=tint('ink','soft',a),loose=mix(F&&F.k<.7?3.6:6,2.6,a),bare=tint('bg','surface',b);
 const at=p=>[x0+p[0]*w,cy+p[1]*hh],lit=[];
 HOOP.forEach(([u,r],i)=>{const v=step(tau(u)-.12,tau(u)+.01,head),X=x0+u*w,ry=mix(r,[.66,.42,.32][i],a)*hh*(.35+.65*v),rx=Math.max(ry*.30,2.6)*v;
  c.front[i][0].style.stroke=bare;const half=s=>`M${f(X)} ${f(cy-ry)}A${f(rx)} ${f(ry)} 0 0 ${s} ${f(X)} ${f(cy+ry)}`,[k,l]=c.front[i];
  for(const [e,s] of [[c.back[i],0],[l,1],[k,1]]){show(e,v>.002);attr(e,{d:half(s),'stroke-width':f(e===k?pen+loose:pen*1.15)});if(e!==k)e.style.stroke=ink;e.style.opacity=f(step(0,.35,v)*(i===1?spare:1))}});
 THREAD.forEach((t,i)=>{const e=c.th[i],own=head-i*.02*(1-head);let X=t.c.map(at),T=t.T;
  if(feed&&a<=0){const r=feed[i].map(p=>[p[0]-O[0],p[1]-O[1]]);X=[...r.slice(0,-1),...X];T=[...r.slice(0,-1).map((_,j)=>IN*j/(r.length-1)),...T]}
  const d=part(X,T,Math.max(tail,feed?0:IN),own),gone=t.drop?step(t.end-.02,t.end+.16,own):0;
  show(e.line,!!d);show(e.case,!!d&&loose>0);if(d){attr(e.case,{d,'stroke-width':f(pen+loose)});attr(e.line,{d,'stroke-width':f(pen)})}
  e.line.style.stroke=ink;e.case.style.stroke=bare;const keep=SPARE[i]?spare:1;e.line.style.opacity=f((1-.42*gone)*keep);e.case.style.opacity=keep<1?0:1;if(own<T[T.length-1]+.2)lit.push([X,T,own]);
  const p=tip(X,T,own),k=c.tips[i],alive=(feed?step(0,.03,own):step(IN,IN+.04,own))*(t.drop?1:1-step(tau(OUT)-.03,tau(OUT),own))*keep;
  const r=(t.drop?mix(4,5,gone):4)*S*alive;show(k,r>.05);attr(k,{cx:f(p[0]),cy:f(p[1]),r:f(r),'stroke-width':f(pen)});
  k.style.fill=t.drop?tint('accent',b>.5?'surface':'bg',step(.1,.5,gone)):'var(--accent)';k.style.stroke=t.drop?tint('accent','soft',gone):'none'});
 hot(c.hot,a<1?lit.map(([X,T,h])=>[X,T,h+a*.2]):[],head,.17,f(pen));
 const o0=at([OUT,0]),o1=at([1,0]),e=lp(o0,o1,clamp((head-tau(OUT))/(1-tau(OUT)))),on=head>tau(OUT);
 show(c.out,on);attr(c.out,{d:'M'+pt(o0)+'L'+pt(e),'stroke-width':f(mix((F?F.pen:1.25)*1.7,2,a))});
 const r=mix(8*(F?F.k:1),4.5,a)*step(tau(OUT)-.02,tau(OUT)+.03,head);show(c.head,r>.05);attr(c.head,{cx:f(e[0]),cy:f(e[1]),r:f(r)});c.head.style.fill='var(--accent)'};

/* ===== 03 ===== a page is written by hand: one phrase struck out and replaced, claims tied to their sources */
const ROW=[-.74,0,.74];
/* [row, from, to, kind] in writing order */
const INK=[[0,0,.70,'w'],[1,0,.18,'w'],[1,.24,.42,'x'],[1,.43,.232,'s'],[1,.48,.74,'w'],[2,0,.52,'w']];
/* [after which piece, row, underline from, to, source height, kind] */
const TIE=[[0,0,.44,.70,-.74,'page'],[4,1,.50,.74,0,'candle'],[5,2,.26,.52,.74,'event']],SRC=.94;
/* a scrawl, not letters: ripples, arches and the odd tall or low stroke. [width, points up from the line] */
const HAND=[[.78,[[0,.14],[.30,.66],[.52,.10]]],[.62,[[0,.20],[.26,.46],[.44,.18]]],[.66,[[0,.12],[.26,.88],[.42,.08]]],[.78,[[0,.14],[.30,.58],[.52,.12]]],[1.1,[[0,.20],[.55,.30]]],[.58,[[0,.12],[.22,.74],[.36,.12]]],
 [.74,[[0,.1],[.40,1.75],[.36,.06]]],[.62,[[0,.20],[.26,.50],[.44,.14]]],[.84,[[0,.24],[.34,.70],[.30,-.85],[.56,.14]]],[.70,[[0,.12],[.28,.80],[.46,.10]]]];
/* letters are made for the size at hand, then only stretched */
const letters=(w,xh,long)=>{const rnd=seeded(412),out=[];let t=0;const adv=xh*1.12,add=(o,len)=>{o.t0=t;t+=len;o.t1=t;out.push(o);return o};
 INK.forEach(([r,a,b,kind],n)=>{const prev=out[out.length-1];if(prev){const from=prev.to,to=[a,ROW[r]],dist=Math.hypot((to[0]-from[0])*w,(to[1]-from[1])*xh*5);add({kind:'j',from,to:[a,ROW[r]],n},dist/4.6)}
  if(kind==='s'){const X=curve([[a,-.62],[mix(a,b,.5),-.35],[b,-.52]],10);add({kind,r,n,X,to:[b,ROW[r]]},Math.abs(b-a)*w/1.5);return}
  let x=a*w;const end=b*w;while(x<end-adv*1.5){const many=long?4+Math.floor(rnd()*6):3+Math.floor(rnd()*3);let P=[],z=0;
   for(let i=0;i<many;i++){const [wide,L]=HAND[Math.floor(rnd()*HAND.length)];for(const [px,py] of L)P.push([z+px*wide,py]);z+=wide}
   P.push([z+.1,.06]);let k=adv;if(x+z*k>end-adv*2.5)k=(end-x)/z;if(k<adv*.62)k=adv*.62;
   const X=curve(P,4).map(p=>[(x+p[0]*k+p[1]*xh*.34)/w,-p[1]]),len=z*k;add({kind,r,n,X,x0:x/w,x1:(x+len)/w,to:[(x+len)/w,ROW[r]]},len);x+=len+adv*.62;t+=adv*.2}});
 for(const o of out){o.t0/=t;o.t1/=t;if(o.X)o.T=o.X.map((_,i)=>mix(o.t0,o.t1,i/(o.X.length-1)))}
 const ends=[];out.forEach(o=>{if(o.kind!=='j')ends[o.n]=o.t1});
 /* underlines start and stop with whole words */
 const near=(n,v,k)=>out.filter(o=>o.n===n&&o.X).map(o=>o[k]).reduce((p,c)=>Math.abs(c-v)<Math.abs(p-v)?c:p);
 return{out,ties:TIE.map(([n,,u0,u1])=>[ends[n]-.015,ends[n]+.17,near(n,u0,'x0'),near(n,u1,'x1')])}};
const PAGES=[letters(1270,25,true),letters(300,14,false),letters(640,16,true)];/* a wide sheet, one with fewer, larger strokes for a narrow card, and one between */
/* the small drawing is the same page in a plainer hand: a few loose waves a word */
const WAVE=(()=>{const out=[];let t=0;for(const [r,a,b,kind] of INK){const cuts=kind==='w'&&b-a>.4?[[a,mix(a,b,.42)],[mix(a,b,.42)+.05,b]]:[[a,b]];
 for(const [u,v] of cuts){const n=Math.max(2,Math.round(Math.abs(v-u)*GW/5.4)),m=n*6,X=kind==='s'?[[a+.012,-.05],[b-.012,.05]]:Array.from({length:m+1},(_,i)=>{const z=i/m;return[mix(u,v,z),-Math.sin(z*n*Math.PI)*(.68+.32*Math.sin(i/6*1.9+u*9))]});
  const l=Math.abs(v-u);out.push({r,kind,X,t0:t,t1:t+=l});t+=.05}}
 t-=.05;for(const o of out){o.t0/=t;o.t1/=t;o.T=o.X.map((_,i)=>mix(o.t0,o.t1,i/(o.X.length-1)))}return out})();
const Doc=c=>{const g=c.art;c.rules=ROW.map(()=>make('path',g));for(const e of c.rules)e.style.stroke='var(--line)';c.tie=TIE.map(()=>make('path',g));c.old=make('path',g);c.pen=make('path',g);c.wOld=make('path',g);c.wPen=make('path',g);c.strike=make('path',g);c.wStrike=make('path',g);c.hot=Array.from({length:HOT},()=>make('path',g));
 c.fly=make('path',g);c.fly.style.fill='var(--accent)';
 c.src=TIE.map(t=>Mark(g,t[5]));c.nib=make('rect',g);for(const e of [c.strike,c.wStrike,...c.hot,...c.tie])e.style.stroke='var(--accent)';c.nib.style.fill='var(--accent)'};
/* w writes the page; a folds it down to the small drawing, whose middle comes to rest at y = end */
const doc=(c,F,O,w,a,lead,enter,end=40)=>{const D=c.doc||PAGES[0],x0=mix(F?F.x-O[0]:0,2,a),W=mix(F?F.w:GW,GW-4,a),hh=mix(F?F.h/2:34,34,a),cy=mix(F?F.y+F.h/2-O[1]:end,end,a);
 const S=F?F.k:1,pen=mix(F?F.pen:1.3,1.3,a),ink=tint('ink','soft',a),xh=F?F.xh*mix(1,.36,step(0,.36,a))*mix(1,.6,a):0,row=r=>cy+ROW[r]*hh;
 const fine=F?1-step(.24,.44,a):0,plain=F?step(.22,.42,a):1,struck=o=>f(1-.42*step(o.t0,o.t1,w));
 let dw='',dx='',ds='';const lit=[];let nib=[x0,row(0)];
 if(fine>0)for(const o of D.out){if(w<o.t0)break;const done=w>=o.t1;
  if(o.kind==='j'){const z=step(o.t0,o.t1,w),p=lp([x0+o.from[0]*W,cy+o.from[1]*hh],[x0+o.to[0]*W,cy+o.to[1]*hh],z);if(!done||o===D.out[D.out.length-1])nib=p;continue}
  const y=row(o.r),X=o.X.map(p=>[x0+p[0]*W,y+p[1]*xh]),d=part(X,o.T,0,w);
  if(o.kind==='w')dw+=d;else if(o.kind==='x')dx+=d;else ds+=d;if(w+a*.1<o.t1+.09&&o.kind!=='s')lit.push([X,o.T]);nib=tip(X,o.T,w)}
 for(const [e,d,v] of [[c.pen,dw,1],[c.old,dx,struck(D.out.find(o=>o.kind==='s'))],[c.strike,ds,1]]){show(e,!!d);if(d)attr(e,{d,'stroke-width':f(e===c.strike?pen*1.3:pen)});e.style.opacity=f(v*fine)}
 let pw='',px='',ps='';
 if(plain>0){const amp=mix(F?F.xh*.5:4.8,4.8,a);let now=[x0,row(0)];for(const o of WAVE){if(w<o.t0)break;const y=row(o.r),X=o.X.map(p=>[x0+p[0]*W,y+p[1]*(o.kind==='s'?amp*2:amp)]),d=part(X,o.T,0,w);if(o.kind==='w')pw+=d;else if(o.kind==='x')px+=d;else ps+=d;now=tip(X,o.T,w)}nib=F?lp(nib,now,plain):now}
 for(const [e,d,v] of [[c.wPen,pw,1],[c.wOld,px,struck(WAVE.find(o=>o.kind==='s'))],[c.wStrike,ps,1]]){show(e,!!d);if(d)attr(e,{d,'stroke-width':f(e===c.wStrike?pen*1.25:pen)});e.style.opacity=f(v*plain)}
 c.pen.style.stroke=c.old.style.stroke=c.wPen.style.stroke=c.wOld.style.stroke=ink;
 hot(c.hot,lit,w+a*.1,.085,f(pen));
 c.rules.forEach((e,i)=>{const v=lead?glide(.0+i*.10,.16+i*.10,lead.sheet):F?glide(i*.05,.12+i*.05,w):0,k=F?1-step(0,.4,a):0;show(e,v>0&&k>0);attr(e,{d:`M${f(x0)} ${f(row(i)+xh*.12)}H${f(x0+.76*W*v)}`,'stroke-width':1});e.style.opacity=f(k)});
 const fl=lead?brush(lead.X,lead.tail,lead.head,pen*1.25,lead.tail>0?Math.min(260,lead.tail*2):0,0,lead.L):'';show(c.fly,!!fl);if(fl){c.fly.setAttribute('d',fl);if(w<=0)nib=tip(lead.X,lead.L,lead.head)}
 TIE.forEach(([,r,,,sy],i)=>{const [t0,t1,u0,u1]=D.ties[i],v=F?glide(t0,t1,w):glide([.36,.76,1][i]-.02,[.36,.76,1][i]+.16,w*1.16),big=1-step(0,.5,a),y=row(r)+(F?F.xh*.62*big:0),b=mix(TIE[i][3]+(i>1?.09:.05),u1,big),A=[x0+mix(b,u0,big)*W,y],B=[x0+b*W,y],E=[x0+SRC*W,cy+sy*hh],gap=mix(15*S*1.2,2.4,a);
  const X=[A];for(let j=0;j<=16;j++){const z=j/16,s=1-z,e=[E[0]-gap,E[1]],h=(e[0]-B[0])*.55;X.push([s*s*s*B[0]+3*s*s*z*(B[0]+h)+3*s*z*z*(e[0]-h)+z*z*z*e[0],s*s*s*B[1]+3*s*s*z*B[1]+3*s*z*z*e[1]+z*z*z*e[1]])}
  const T=X.map((_,j)=>j?.38+.62*(j-1)/16:0),d=part(X,T,0,v),e=c.tie[i];show(e,!!d);if(d)attr(e,{d,'stroke-width':f(mix(pen*.75,1,a))});
  c.src[i](E,1.35*S,step(0,.8,a),2.8,step(.82,1,v),ink)});
 const nw=mix(9*S,2.6,a),nh=mix(9*S,14,a);nib=[nib[0]+(F?6*a:6),mix(nib[1],row(2)-1,F?a:step(.7,1,w))];
 attr(c.nib,{x:f(nib[0]-nw/2),y:f(nib[1]-nh/2),width:f(nw*enter),height:f(nh*enter),rx:f(mix(4.5*S,1,a))})};

/* ---------- cards ---------- */
const cards=[...sec.querySelectorAll('.card')].map((li,i)=>({li,i,svg:q('.glyph',li),h3:q('h3',li),p:q('p',li),num:q('.num',li),state:'',key:null,replay:0,made:[]}));
/* the card's outline: points clockwise from the left end of the top left corner, with their lengths */
const rim=(W,H)=>{const r=15.5,x0=.5,y0=.5,x1=W-.5,y1=H-.5,P=[],arc=(cx,cy,a)=>{for(let i=0;i<=12;i++){const t=(a+i*7.5)*Math.PI/180;P.push([cx+r*Math.cos(t),cy+r*Math.sin(t)])}};
 arc(x0+r,y0+r,180);arc(x1-r,y0+r,270);P.push([x1,H/2]);arc(x1-r,y1-r,0);arc(x0+r,y1-r,90);P.push([x0,H/2]);P.push(P[0]);
 const L=lens(P),total=L[L.length-1],at=d=>{d=((d%total)+total)%total;let i=1;while(i<L.length-1&&L[i]<d)i++;return lp(P[i-1],P[i],(d-L[i-1])/((L[i]-L[i-1])||1))};
 /* a stretch of it, either way around */
 const run=(a,b)=>{const up=b>=a,D=[];for(let k=-2;k<=2;k++)for(let i=1;i<L.length;i++){const d=L[i]+k*total;if(up?d>a&&d<b:d<a&&d>b)D.push(d)}D.sort((x,y)=>up?x-y:y-x);return[a,...D,b].map(at)};
 return{total,at,run,right:L[25],low:(L[39]+L[40])/2,foot:[L[33],L[46]],
  /* six runs that match the six corners of the line around the network */
  six:(A=>A.flatMap((a,k)=>{const b=k<5?A[k+1]:A[0]+total;return Array.from({length:SIDE},(_,j)=>at(mix(a,b,j/SIDE)))}))([L[6],L[19],L[26],L[33],L[46],L[53]])}};

/* the line that gathers the network: one hand-drawn loop, with the same six runs as the card's outline */
const lasso=F=>[[-135,90],[-45,45],[0,45],[45,90],[135,45],[180,45]].flatMap(([a,n])=>Array.from({length:SIDE},(_,j)=>{const t=(a+n*j/SIDE)*Math.PI/180,x=Math.cos(t),y=Math.sin(t),e=.58;
 return[F.x+F.w*(.5+.497*Math.sign(x)*Math.abs(x)**e*(1+.012*Math.sin(t*2+1))),F.y+F.h*(.52+.475*Math.sign(y)*Math.abs(y)**e*(1+.05*Math.sin(t+.6)))]}));
let G=null,stop=null,lastDrop=-1;
const measure=()=>{
 lastDrop=-1;let end=0;const vw=innerWidth,vh=innerHeight,wide=vw>=880;sec.classList.remove('pinned');sec.style.height='';list.style.transform='';
 const hy=Math.round(clamp(vh*.095,48,88)),gap=parseFloat(getComputedStyle(list).marginTop),ch=list.offsetHeight,rest=hy+h2.offsetHeight+gap;
 const drop=Math.min(470,vh-clamp(vh*.05,22,46)-rest-ch),pinned=wide&&drop+gap-34>=165;
 if(pinned){sec.classList.add('pinned');pin.style.setProperty('--hy',hy+'px');/* the row closes up at about the speed of the page, so the next section never catches it */
  end=RISE+Math.max(.27,drop/vh);sec.style.height=Math.round(rest+ch+vh*(end+.05))+'px'}
 const base=(pinned?pin:sec).getBoundingClientRect(),cs=getComputedStyle(cards[0].li),pad=parseFloat(cs.paddingLeft)+1,padT=parseFloat(cs.paddingTop)+1;
 G={pinned,vh,drop,end,pad,padT,cols:wide?3:1};
 cards.forEach((c,i)=>{const r=c.li.getBoundingClientRect(),W=r.width,H=r.height;c.W=W;c.H=H;c.x=r.left-base.left;c.y=r.top-base.top;
  c.rim=rim(W,H);c.hL=c.h3.offsetLeft;c.hW=c.h3.offsetWidth;attr(c.edge,{width:f(W),height:f(H)});attr(c.ring,{x:.5,y:.5,width:f(W-1),height:f(H-1),rx:15.5});
  /* F: where the large drawing lives. Pinned: the space between heading and cards. Stacked: the top of the card. */
  let F;if(pinned){const top=hy+h2.offsetHeight+18,ib=inner.getBoundingClientRect();F={x:ib.left+parseFloat(getComputedStyle(inner).paddingLeft)-base.left,y:top,w:ib.width,h:rest+drop-20-top}}
  else F={x:pad-4,y:24,w:Math.min(W-pad-52,680),h:c.h3.offsetTop-24-8};
  F.k=pinned?clamp(F.h/310,.72,1.1):F.w<420?.5:.62;F.pen=pinned?clamp(F.h/150,1.6,2.1):1.5;
  const from=-base.left-24,top=rest+drop;/* loose lines come in from the edge of the window */
  if(i===1&&pinned){F.w-=10;F.y+=4;F.h-=26;
   c.feed=THREAD.map(th=>{const y=v=>F.y+F.h/2+v*F.h/2,e=[F.x,y(th.c[0][1])],s=[from,y(th.c[0][1]*.92)],dx=e[0]-s[0],k=(th.c[1][1]-th.c[0][1])/(th.c[1][0]-th.c[0][0])*F.h/2/F.w,p1=[s[0]+dx*.4,s[1]],p2=[e[0]-dx*.4,e[1]-dx*.4*k];
    return Array.from({length:15},(_,j)=>{const z=j/14,o=1-z;return[0,1].map(v=>o*o*o*s[v]+3*o*o*z*p1[v]+3*o*z*z*p2[v]+z*z*z*e[v])})});
   /* one more line runs under them, turns down beside the card and becomes its outline */
   c.lead=[[from,top-24]];for(let j=0;j<=12;j++){const q=j/12*Math.PI/2;c.lead.push([c.x+.5-26+26*Math.sin(q),top-24+40*(1-Math.cos(q))])}}
  else if(i===1){c.feed=null;F.y+=4;F.h-=8}
  if(i===2){c.doc=PAGES[pinned?0:F.w>520?2:1];if(pinned){F.y+=16;F.h-=40;F.xh=Math.min(F.h*.105,F.w/50)}else{F.y+=10;F.h-=22;F.pen=F.w<420?1.3:1.4;F.xh=Math.min(F.h*.17,F.w/(F.w>520?40:21))}}
  c.F=F;
  if(i===0){c.runs=c.rim.six;c.lasso=lasso(F);
   c.gaps.forEach((set,k)=>set.forEach((e,n)=>{const o=cards[n>>1];if(!pinned&&n>1)return show(e,false);show(e,true);const z=k?-1:0,dx=o.li.offsetLeft-c.li.offsetLeft+z*pad+1,dy=z*padT+1,t=n%2?o.num:o.h3,g=n%2?7:9;
    attr(e,{x:f(t.offsetLeft+dx-g),y:f(t.offsetTop+dy-4),width:f(t.offsetWidth+g*2),height:f(t.offsetHeight+(n%2?8:2))})}))}
  c.key=null})};

/* ---------- each card, from its own 0 to 1 ---------- */
const title=(c,u)=>{c.h3.style.background='';c.h3.style.backgroundPosition=f((1-u)*100)+'% 0'};
/* one or two pen strokes, or the finished border */
const outline=(c,d,cold)=>{show(c.ring,d===true);show(c.morph,!!d&&d!==true);if(d===true){c.ring.style.stroke=tint('accent','line',cold);c.ring.style.strokeWidth=f(mix(1.5,1,cold))}else if(d)attr(c.morph,{d})};
const fall=t=>step(.70,.94,t),SOFT=70;
const opened=s=>G.pinned?glide(OPEN[0],OPEN[1],s):1,risen=s=>G.pinned?glide(RISE,G.end,s):0;
/* how far drawing 02 is folded: across, down */
const fold=t=>[step(.70,.90,t),step(.74,.95,t)];
const PLAY=[
 (c,O,t,s)=>{/* the dot starts where the small drawing will end, and the row moves down to make room for it */
  const up=G.pinned?step(0,.52,opened(s)):1,mx=step(.60,.84,t),my=fall(t);net(c,c.F,O,glide(.15,.54,t),1-up*(1-mx),1-up*(1-my),step(0,G.pinned?.07:.1,t));
  const j=glide(.44,.64,t),k=step(.94,1,t),o=[O[0]-G.pad,O[1]-G.padT],n=c.lasso.length;
  /* the line opens underneath before it comes down, so it never crosses a title, and closes under the card */
  const gap=step(.63,.74,t)*(1-step(.89,.99,t));let d='';
  if(j>0){const w=mix(c.F.pen*.85,1.5,my),P=c.lasso.map((p,i)=>lp([p[0]-o[0],p[1]-o[1]],c.runs[i],mx,my));
   if(j<1){const L=j*n,z=Math.floor(L),X=P.slice(0,z+1);X.push(lp(P[z%n],P[(z+1)%n],L-z));d=brush(X,0,1e5,w,0,SOFT)}
   else if(gap>0){const a=SIDE*(3.5+.5*gap),b=n+SIDE*(3.5-.5*gap),X=[];const at=v=>{const z=Math.floor(v);return lp(P[z%n],P[(z+1)%n],v-z)};X.push(at(a));for(let i=Math.floor(a)+1;i<b;i++)X.push(P[i%n]);X.push(at(b));d=brush(X,0,1e5,w,SOFT*Math.min(1,gap*3),SOFT*Math.min(1,gap*3))}
   else if(my>=1)d=true;else d=brush([...P,...P.slice(0,4)],0,1e5,w,0,0)}
  outline(c,d,k);
  c.li.style.setProperty('--fill',f(step(.86,1,t)));title(c,step(.86,1,t));c.p.style.opacity=f(step(.86,1,t))},
 (c,O,t)=>{const [a,b]=fold(t),head=mix(G.pinned?0:IN,1,glide(0,.67,t)),leave=step(.54,.72,t),R=c.rim;
  pipe(c,c.F,O,head,G.pinned?IN*leave:0,a,b,c.feed);
  /* down the side, along the foot under the threads, up the other side: the top stays open until the drawing is in */
  const lead=G.pinned?c.lead.map(p=>[p[0]-c.x,p[1]-O[1]+G.padT]).slice(0,-1):[],back=R.total-R.right,X=[...lead,...R.run(0,-(R.total+SOFT))],L=lens(X),l0=lead.length?L[lead.length]:0;
  const k=clamp(G.pinned?(head-.09)/.85:(head-IN)/(1-IN)/.95),shut=G.pinned?step(.83,.985,t):step(.55,.80,t),drawn=mix(0,l0+back,k)+shut*(R.total-back+SOFT),tail=l0*(G.pinned?leave:0);
  outline(c,shut>=1?true:brush(X,tail,drawn,1.5,(tail>0||!G.pinned?SOFT:0)*(1-shut),SOFT,L),step(.94,1,t));
  const foot=clamp((drawn-l0-(R.total-R.foot[1]))/(R.foot[1]-R.foot[0]));/* how far along the bottom edge it is */
  c.li.style.setProperty('--fill',f(step(0,1,foot)));c.li.style.setProperty('--lid',f(G.pinned?shut:1));c.p.style.opacity=f(step(.15,1,foot));
  const tx=foot*c.W*1.1-30;if(tx<=0)title(c,0);else if(tx>=c.hW+60)title(c,1);else{const s=tint('ga','gb',clamp(tx/c.hW)),e=step(0,60,tx);c.h3.style.background=`linear-gradient(90deg,${tint('ink','ga',e)},${tint('ink',tx/c.hW>.5?'gb':'ga',e)} ${f(Math.max(0,tx-50))}px,var(--ink) ${f(tx+30)}px)`;c.h3.style.webkitBackgroundClip=c.h3.style.backgroundClip='text'}},
 (c,O,t,s)=>{const R=c.rim,pinned=G.pinned,q=pinned?(s-RANGE[2][0])/(RISE-RANGE[2][0]):0,up=risen(s);
  const w=pinned?glide(.15,.98,q)*1.16:glide(.02,.72,t)*1.16,a=pinned?step(0,.78,up):step(.74,.95,t);let lead=null;
  if(pinned){/* the line that came out of 02 carries on from its dot, still attached, and becomes the first written word */
   const p=cards[1],F=p.F,[ax,by]=fold((s-RANGE[1][0])/(RANGE[1][1]-RANGE[1][0])),e=[c.F.x-O[0],c.F.y+c.F.h/2*(1+ROW[0])-O[1]],
    d=[mix(F.x,p.x+G.pad,ax)+mix(F.w,160,ax)-O[0],mix(F.y+F.h/2,p.y+G.drop+G.padT+40,by)-O[1]],y=c.F.y-14-O[1],c1=[d[0]+mix(150,60,ax),y-10],c2=[e[0]-14,y-8];
   const X=Array.from({length:49},(_,j)=>{const z=j/48,o=1-z;return[0,1].map(v=>o*o*o*d[v]+3*o*o*z*c1[v]+3*o*z*z*c2[v]+z*z*z*e[v])}),L=lens(X),T=L[48];lead={X,L,head:T*glide(0,.16,q),tail:T*step(.17,.34,q),sheet:q*2.2-.1}}
  doc(c,c.F,O,w,a,lead,lead?1:step(0,.04,t),pinned?40-O[1]+c.y+G.padT:40);
  /* both sides run down with the writing and meet at the foot; the top closes over the page once it is in */
  const k=pinned?glide(.06,.90,q):glide(0,.72,t),down=k*(R.total-R.low+SOFT*.6),shut=pinned?step(.80,1,up):1,over=shut*(R.right+SOFT);
  outline(c,k<=0?false:k>=1&&(shut>=1||!pinned)?true:pinned?brush(R.run(0,-down),0,1e5,1.5*step(0,.16,k),SOFT*(1-shut),SOFT*(1-step(.9,1,k)))+brush(R.run(R.right-over,R.right+down),0,1e5,1.5*step(0,.16,k),SOFT,SOFT*(1-step(.9,1,k)))
   :brush(R.run(R.right/2+4,-down),0,1e5,1.5,0,SOFT*(1-step(.9,1,k)))+brush(R.run(R.right/2-4,R.right+down),0,1e5,1.5,0,SOFT*(1-step(.9,1,k))),step(.93,1,pinned?up:t));
  c.li.style.setProperty('--fill',f(step(0,.5,k)));c.li.style.setProperty('--lid',f(shut));c.p.style.opacity=f(step(.50,.95,k));title(c,step(.42,.92,k))}];

const tidy=c=>{for(const k of ['--fill','--lid'])c.li.style.removeProperty(k);c.p.removeAttribute('style');c.h3.removeAttribute('style');show(c.ring,false);show(c.morph,false)};
const enterState=(c,s)=>{if(c.state===s)return;c.state=s;c.replay=0;tidy(c);c.li.classList.toggle('waiting',s==='wait');c.li.classList.toggle('drawing',s==='draw');
 if(s==='rest'){c.li.classList.add('done');void c.li.offsetWidth;c.li.classList.add('ready');c.li.setAttribute('data-cursor','card')}
 else{c.li.classList.remove('done','ready');c.li.removeAttribute('data-cursor')}
 if(s==='wait'){title(c,0);c.p.style.opacity=0}};

/* ---------- the finished small drawing, and its replay on hover ----------
   The drawings in section.html (class "still") are this function's output at e = 1. If a drawing changes here, copy it over again. */
const still=(c,e)=>{const O=[0,0];if(c.i===0)net(c,null,O,e,1,1);if(c.i===1)pipe(c,null,O,mix(IN,1,e),0,1,1,null);if(c.i===2)doc(c,null,O,e,1,null,1)};
const enter=e=>{if(e.pointerType!=='mouse'||calm.matches)return;const c=cards.find(c=>c.li===e.currentTarget);if(c.state==='rest'&&!c.replay){c.replay=performance.now();PX.redraw()}};

/* ---------- the loop ---------- */

const tick=F=>{
 /* glides with PX.lag, except while the row closes up: there it must keep pace with the page itself */
 const top=sec.getBoundingClientRect().top,h=G.vh,lag=G.pinned&&F?(F.lag||0)*(1-step(RISE-.35,RISE-.02,-top/h)):0,s=-(top+lag)/h;let drop=0;
 if(G.pinned){drop=G.drop*opened(s)*(1-risen(s));if(drop!==lastDrop){list.style.transform=drop?`translateY(${f(drop)}px)`:'';lastDrop=drop}}
 const maxY=G.pinned?0:document.documentElement.scrollHeight-innerHeight;
 cards.forEach((c,i)=>{let t,O;const a=RANGE[i][0],b=RANGE[i][1]||G.end;
  if(G.pinned){t=clamp((s-a)/(b-a));O=[c.x+G.pad,c.y+drop+G.padT]}
  else{/* builds while its top climbs from near the bottom of the screen to a little past the middle; cards in a row take turns */
   const y=top+c.y,row=G.cols>1,span=row?Math.max(h*.30,180):Math.max(h*.44,240),col=row?i*.35*span:0,first=h*.95-col,room=y+scrollY-maxY+4,end=Math.max(first-span,room),start=Math.max(first,end+span*.5);t=clamp((start-y)/(start-end));O=[G.pad,G.padT]}
  if(c.replay&&t>=1){const u=(performance.now()-c.replay)/1300;if(u<1){c.li.classList.add('drawing');still(c,glide(0,1,u))}else{c.replay=0;c.li.classList.remove('drawing')}return}
  const key=t<=0?'wait':t>=1?'rest':t+':'+drop+':'+s*(G.pinned?1:0);if(key===c.key)return;c.key=key;
  if(t<=0)return enterState(c,'wait');if(t>=1)return enterState(c,'rest');
  enterState(c,'draw');PLAY[i](c,O,t,s)})};

/* ---------- set up and take down ---------- */
const teardown=()=>{if(stop)stop();stop=null;G=null;lastDrop=-1;
 for(const c of cards){if(c.edge)c.edge.remove();if(c.art)c.art.remove();c.made.forEach(e=>e.remove());c.made=[];c.edge=c.art=null;for(const k of ['--fill','--lid'])c.li.style.removeProperty(k);c.p.removeAttribute('style');c.h3.removeAttribute('style');
  c.li.classList.remove('done','ready','drawing','waiting');c.li.setAttribute('data-cursor','card');c.state='';c.key=null;c.replay=0;c.li.removeEventListener('pointerenter',enter)}
 list.style.transform='';sec.classList.remove('live','pinned');sec.style.height=''};
const setup=()=>{teardown();if(calm.matches)return;
 try{
  sec.classList.add('live');
  cards.forEach((c,i)=>{c.art=make('g',c.svg,{class:'art'});[Net,Pipe,Doc][i](c);
   c.edge=make('svg',c.li,{class:'edge','aria-hidden':'true'});c.ring=make('rect',c.edge);
   if(i===0){/* the line passes around the title and the number, never through them */c.gaps=[[c.edge,'build-gap'],[c.svg,'build-gap2']].map(([at,id])=>{const m=make('mask',at,{id,maskUnits:'userSpaceOnUse',x:-3000,y:-3000,width:8000,height:8000});c.made.push(m);make('rect',m,{x:-3000,y:-3000,width:8000,height:8000,fill:'#fff'});return[0,1,2,3,4,5].map(()=>make('rect',m,{rx:6,fill:'#000'}))});c.art.setAttribute('mask','url(#build-gap2)')}
   c.morph=make('path',c.edge);if(i===0)c.morph.setAttribute('mask','url(#build-gap)');c.morph.style.fill='var(--accent)';show(c.ring,false);show(c.morph,false);
   c.li.addEventListener('pointerenter',enter)});
  measure();tick();
  stop=PX.frame(sec,F=>{try{tick(F)}catch(e){teardown();console.error('build',e)}});PX.redraw();
 }catch(e){teardown();console.error('build',e)}};
let timer=0,size=innerWidth+'x'+innerHeight;
addEventListener('resize',()=>{clearTimeout(timer);timer=setTimeout(()=>{const now=innerWidth+'x'+innerHeight;
 /* a phone's address bar changes only the height; the stacked layout does not need rebuilding for that */
 const barOnly=G&&!G.pinned&&innerWidth<880&&now.split('x')[0]===size.split('x')[0];size=now;if(!barOnly)setup()},120)},{passive:true});
calm.addEventListener('change',setup);
setup();
if(document.fonts)document.fonts.ready.then(()=>{if(G){measure();tick();PX.redraw()}});
})();
