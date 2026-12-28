(()=>{'use strict';
const {clamp,mix,step:sm,calm,pointer,frame,fit,seeded}=PX;
const root=document.getElementById('how');if(!root)return;
const stage=root.querySelector('.stage'),cv=root.querySelector('.draw'),g=cv.getContext('2d'),track=root.querySelector('.track');
const lis=[...track.children],stills=lis.map(l=>l.querySelector('figure canvas')),btns=[...root.querySelectorAll('nav button')];
if(!g)return;
const F='Geist,Inter,system-ui,sans-serif',T='Inter,system-ui,sans-serif';
let C={ink:'#eeedf2',soft:'#a9a6b4',line:'#2c2a33',accent:'#9d82f0',bg:'#0d0c11'};
const readColors=()=>{const s=getComputedStyle(root);for(const k in C){const v=s.getPropertyValue('--'+k).trim();if(v)C[k]=v}};
let c=g; /* context the draw functions paint into */

/* ---------- small drawing helpers ---------- */
const seg=(pts,col,w,a=1,dash)=>{c.save();c.globalAlpha*=a;c.strokeStyle=col;c.lineWidth=w;c.lineJoin=c.lineCap='round';if(dash){c.setLineDash(dash);c.lineCap='butt'}c.beginPath();pts.forEach((p,i)=>c[i?'lineTo':'moveTo'](p[0],p[1]));c.stroke();c.restore()};
/* labels in a drawing that is sliding fade as whole words before the screen edge can cut them. OX: how far the drawing is from rest. tie: left edge shared by labels that belong together */
let OX=0,tie=null;
const edge=(l,r)=>{const m=clamp(W*.06,28,86),near=(rest,d)=>d>=rest?1:sm(4,Math.max(8,Math.min(m,rest)),d);if(tie!==null)l=Math.min(l,tie);return near(l,l+OX)*near(W-r,W-r-OX)};
const txt=(s,x,y,size,col,a=1,align='left',fam=T,wt=400,halo)=>{if(a<=.01)return;c.save();c.font=`${wt} ${size}px ${fam}`;
 if(OX){const w=c.measureText(s).width,l=align==='left'?x:align==='right'?x-w:x-w/2;a*=edge(l,l+w);if(a<=.01){c.restore();return}}
 c.globalAlpha*=a;c.textAlign=align;c.textBaseline='alphabetic';if(halo){c.strokeStyle=C.bg;c.lineWidth=5;c.lineJoin='round';c.strokeText(s,x,y)}c.fillStyle=col;c.fillText(s,x,y);c.restore()};
const dot=(x,y,r,col)=>{c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,7);c.fill()};
/* smooth S between two levels */
const bend=(x0,y0,x1,y1,n=28)=>Array.from({length:n+1},(_,i)=>{const t=i/n;return[mix(x0,x1,t),mix(y0,y1,t*t*(3-2*t))]});
const length=p=>{let L=0;for(let i=1;i<p.length;i++)L+=Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1])*(p[i][2]||1);return L};
/* THE LINE: paint the stretch from share f0 to share f of a path. p[i][2] sets how slowly the pen crosses that segment. Returns the tip. */
function ink(p,f,{w=2.5,col=C.ink,from=0}={}){if(f<=0||p.length<2)return null;const L=length(p),start=L*from;let left=L*Math.min(1,f),skip=start,tip=p[0];const pts=[];
 for(let i=1;i<p.length;i++){const a=p[i-1],b=p[i],l=Math.hypot(b[0]-a[0],b[1]-a[1])*(b[2]||1),t=l>0?Math.min(1,left/l):1,s=l>0?Math.min(1,skip/l):0;
  if(s<t){if(!pts.length)pts.push([mix(a[0],b[0],s),mix(a[1],b[1],s)]);pts.push([mix(a[0],b[0],t),mix(a[1],b[1],t)])}
  tip=[mix(a[0],b[0],t),mix(a[1],b[1],t)];left-=l;skip=Math.max(0,skip-l);if(left<=0)break}
 if(pts.length>1)seg(pts,col,w);return tip}
/* share of a left-to-right path that ends at x */
const upTo=(p,x)=>{let L=0;for(let i=1;i<p.length;i++){const a=p[i-1],b=p[i],l=Math.hypot(b[0]-a[0],b[1]-a[1])*(b[2]||1);if(b[0]>=x){L+=l*clamp((x-a[0])/Math.max(1e-6,b[0]-a[0]));break}L+=l}return L/Math.max(1,length(p))};
/* text that is written behind the pen: solid up to a soft edge, never a hard slice */
const written=(s,x,y,size,px,done,fam=F,wt=400)=>{const g0=c.createLinearGradient(px-70,0,px,0);g0.addColorStop(0,C.ink);g0.addColorStop(1,'rgba(238,237,242,0)');txt(s,x,y,size,done?C.ink:g0,1,'left',fam,wt)};
const wide=(s,size,fam=T,wt=400)=>{c.font=`${wt} ${size}px ${fam}`;return c.measureText(s).width};

/* ---------- precomputed data, rebuilt when the size changes ---------- */
let D={},key='';
/* the height, as a share of the drawing, at which the line crosses from each step to the next */
const LV=[0,.5,.15,.95,.42,.42];
function build(W,band){
 const phone=W<600,bh=band.b-band.t,k=Math.min(1,bh/475),tall=W/bh<2.1,gut=clamp(W*.04,20,56);
 D={phone,tall,k,bh,gut,lv:LV.map(v=>band.t+v*bh)};
 if(tall){D.lv[1]=band.t+.32*bh;D.lv[3]=band.t+.93*bh}
 /* 1: candles. The marked stretch is a small move, easy to miss without the labels. */
 const gap=Math.round(clamp(W*.0223,phone?21:20,48)),x0=phone?34:W<=860?74:Math.max(.17*W,226),n=Math.floor((W*(phone?.93:.935)-x0)/gap)+1,R=seeded(41);
 const key1=[[0,.4],[.07,.66],[.13,.52],[.24,.93],[.31,.8],[.44,.12],[.52,.36],[.6,.33],[.74,.44],[.81,.38],[.9,.55],[1,.47]];
 const base=t=>{let i=1;while(i<key1.length-1&&key1[i][0]<t)i++;const a=key1[i-1],b=key1[i];return mix(a[1],b[1],clamp((t-a[0])/(b[0]-a[0])))};
 const f1=Math.round(n*(phone?.55:.62)),f2=f1+(phone?3:4);let o=.5;
 const can=[];for(let i=0;i<n;i++){const calmer=i>=f1-1,cl=i===n-1?.47:clamp(base(i/(n-1))+(R()-.5)*(calmer?.07:.13),.11,.93),h=clamp(Math.min(o,cl)-R()*(calmer?.05:.075)-.012,.05,.92),l=clamp(Math.max(o,cl)+R()*(calmer?.05:.075)+.012,.22,.985);
  can.push({x:x0+i*gap,o,c:cl,h,l,up:cl<=o});o=cl}
 const jit=Array.from({length:600},()=>R()-.5);
 D.one={can,x0,gap,f1,f2,jit,x1:x0+(n-1)*gap,close:(f2-f1)*gap<112,top:(f2-f1)*gap<112?Math.min(62,bh*.2):0};
 /* 2: cloud. at: where each company sits once the turn is finished; z: how deep it was */
 const R2=seeded(7),half=.42*W,cx=.5*W;
 const at=tall?[[.17,.1],[.74,.24],[.26,.42],[.64,.58],[.18,.76],[.8,.9]]:[[.155,.25],[.385,.55],[.235,.9],[.615,.75],[.475,.12],[.86,.29]],zc=[.55,-.7,.3,.05,.75,-.5];
 const nodes=at.map((p,i)=>[(p[0]*W-cx)/half,(p[1]-.5)*bh/half,zc[i]]);
 const rr=phone?[10,15]:[13*Math.max(.85,k),21*Math.max(.8,k)],pts=[],per=phone?70:130,strays=phone?300:760;
 nodes.forEach((nd,j)=>{const r=rr[j===3?1:0]/half,m=j===3?per*2:per;for(let i=0;i<m;i++){const an=R2()*6.283,q=Math.sqrt(R2())*r;
  pts.push([nd[0]+Math.cos(an)*q,nd[1]+Math.sin(an)*q,nd[2]+(R2()*2-1)*.2,j===3?2:1,1.4+1.2*R2(),R2()-.5+R2()-.5,R2()-.5+R2()-.5])}});
 for(let i=0;i<strays;i++)pts.push([(R2()*2-1)*1.12,(R2()*2-1)*bh*.49/half,(R2()*2-1)*.85,0,1.4+R2(),0,0]);
 D.two={nodes,pts,half,cx,rr,yh:bh*.49/half};
}

/* ---------- the six drawings. draw(q,W,band,time,a,b): q is the drawing, a the line arriving, b the line leaving ---------- */
let turnExtra=0,drain=1,carry=-1; /* carry: how far the approved block has travelled from step 4 to step 5; -1 while it is still in step 4 */
let ride=-1; /* how far the track has slid from step 2 to step 3; -1 when it is not sliding there */
let box4=null;
/* the page the thesis is written on. Step 2 needs its right edge too, so it is measured once per layout */
const sheet=(W,band)=>{if(D.sheet)return D.sheet;
 const {phone,tall,bh,lv,gut}=D,claims=['Data centers need more power.','Utilities are ordering more transformers.','Few plants can make them.','Prices have barely reacted.'];
 const src=['Contract, March','Company filing, April','Trade report, May','Price history'];
 const x0=tall?gut:.165*W,pad=tall?(phone?14:22):28,room=tall?W-gut*2-pad*2:Math.min(.6*W,W-x0-pad*2-40-wide(src[1],16));
 let fs=tall?28:Math.min(38,bh*.082);fs=Math.min(fs,fs*room/wide(claims[1],fs,F));if(tall)fs=Math.min(fs,(lv[3]-lv[2])/4*.35);
 const x1=tall?W-gut:x0+pad*2+wide(claims[1],fs,F),y0=lv[2],yb=lv[3],gap=(yb-y0)/4,top=band.t+(tall?-4:4),fold=phone?12:20;
 return D.sheet={phone,tall,lv,gut,claims,src,x0,x1,pad,fs,y0,yb,gap,top,fold}};
/* where the tip is while it rides along, in px from the left of step 2 */
const rideX=(W,band)=>mix(D.exit,W+sheet(W,band).x1,ride);
/* a pen slows into each corner and out of it again */
const pace=(k,q)=>{const p=mix(k[0],k[k.length-1],q);let i=0;while(i<k.length-2&&p>k[i+1])i++;const t=clamp((p-k[i])/(k[i+1]-k[i]));return mix(k[i],k[i+1],.4*t+.6*t*t*(3-2*t))};
const DRAW=[
/* 1. read the market */
(q,W,band,time,a,b,still)=>{
 const {phone,one:o,bh,lv}=D,Y=v=>band.t+o.top+v*(bh-o.top),n=o.can.length,y0=Y(.5);
 const tick=Math.sin(time*2.3)*5+Math.sin(time*5.9)*3,live=still?0:tick*sm(.8,.95,q);
 /* pen: the drop from the section above, then the price */
 const r=phone?12:24,sx=W<=860?(phone?9:D.gut-18):o.x0-r-4, /* small screens: down the margin, clear of the heading */
  drop=[[sx,0],[sx,y0-r]];for(let i=1;i<=8;i++){const t=i/8*Math.PI/2;drop.push([sx+r-r*Math.cos(t),y0-r+r*Math.sin(t)])}drop.push([o.x0,y0]);
 const kk=clamp(q/.88),share=.16,pre=still?1:clamp(kk/share),penX=still?o.x1:o.x0+clamp((kk-share)/(1-share))*(o.x1-o.x0),on=pre>=1;
 const lead=W-o.x1,tipx=on?penX+b*(lead+130):-1e9;
 const close=i=>Y(o.can[i].c)+(i===n-1?live:0);
 const ma=i=>{let s=0;for(let j=i-2;j<=i+2;j++)s+=Y(o.can[clamp(j,0,n-1)].c);return s/5};
 const at=(x,fn)=>{const u=clamp((x-o.x0)/o.gap,0,n-1),i=Math.min(n-2,u|0);return mix(fn(i),fn(i+1),u-i)};
 const yAt=x=>{const w=still?0:clamp((x-(tipx-120))/120),calmY=at(x,ma),raw=at(x,close)+o.jit[(x/5|0)%600]*14;let y=mix(calmY,raw,w);
  y=mix(y0,y,clamp((x-o.x0)/40));return mix(y,close(n-1),clamp((x-(o.x1-16))/16))};
 /* candles exist only where the pen has been */
 const bw=Math.round(o.gap*.6),mark=sm(o.can[o.f2].x,o.can[o.f2].x+o.gap*2.5,penX);
 if(on)for(let i=0;i<n;i++){const d=o.can[i],seen=sm(-6,o.gap*1.1,penX+(i?0:20)+b*400-d.x+(penX>=o.x1?40:0));if(seen<=0)continue;
  const hot=i>=o.f1&&i<=o.f2,cl=i===n-1?d.c+live/(bh-o.top):d.c,yo=Y(d.o),yc=Y(cl),ym=(yo+yc)/2,hh=Math.max(1.5,Math.abs(yc-yo)/2)*seen,x=Math.round(d.x);
  const paint=(col,al)=>{c.globalAlpha=al;c.fillStyle=col;c.fillRect(x-.75,mix(ym,Y(d.h),seen),1.5,(Y(d.l)-Y(d.h))*seen);c.fillRect(x-bw/2,ym-hh,bw,hh*2)};
  c.save();paint(d.up?'#9790ae':'#625c78',seen*(hot?1-mark*.999:mix(1,.82,mark)));if(hot&&mark>0)paint(d.up?'#c4b4fa':C.accent,seen*mark);c.restore()}
 /* what arrived, and when */
 const fy=band.t+(phone?50:56);
 [o.f1,o.f2].forEach((fi,j)=>{const d=o.can[fi],u=on?sm(d.x,d.x+o.gap*2,penX):0;if(u<=0)return;const x=Math.round(d.x)+.5,top=fy+10,end=Y(d.h)-7;
  const lw=wide(j?'News report':'Filing published',phone?14:15),lx=o.close?x+(j?-6:6-lw):x-lw/2;seg([[x,top],[x,mix(top,end,u)]],C.soft,1,.9*(OX?edge(lx,lx+lw):1));txt(j?'News report':'Filing published',o.close?x+(j?-6:6):x,fy,phone?14:15,C.ink,u,o.close?(j?'left':'right'):'center')});
 if(mark>0){const xa=o.can[o.f1].x,xb=o.can[o.f2].x,xm=(xa+xb)/2,y=band.t+(phone?20:22),h=(xb-xa)/2*mark;
  seg([[xm-h,y+7],[xm-h,y],[xm+h,y],[xm+h,y+7]],C.accent,1.5);txt('Something changed',xm,y-9,phone?14:15,C.ink,mark,'center',T,500)}
 /* the line */
 const price=[];for(let x=o.x0;x<o.x1;x+=3)price.push([x,yAt(x)]);price.push([o.x1,close(n-1)]);
 let tip=null;
 if(!still){const style=c.createLinearGradient(0,0,0,160);style.addColorStop(0,'#6c4fd6');style.addColorStop(1,C.ink);tip=ink(drop,pre,{col:style,from:drain,w:mix(2.5,1.6,drain)})}
 if(on){tip=ink(price,upTo(price,penX),{w:1.6})||tip;if(b>0)tip=ink(bend(o.x1,close(n-1),W,lv[1]),b)}
 return q>0?tip:null},
/* 2. map the connections */
(q,W,band,time,a,b,still)=>{
 const {phone,tall,bh,lv,gut,two:o}=D,k=still?1:sm(.14,.7,q),mid=band.t+bh/2;
 const yaw=(64*(1-k)+(still?0:turnExtra*k))*Math.PI/180,pit=10*(1-k)*Math.PI/180,cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pit),sp=Math.sin(pit);
 const pr=(x,y,z)=>{const s=1+z*.24,X=x*s,Y=y*s,x2=X*cy+z*sy,z2=z*cy-X*sy,y3=Y*cp+z2*sp,z3=z2*cp-Y*sp,d=1+z3*.24;return[o.cx+x2/d*o.half,mid+y3/d*o.half,z3]};
 const reveal=still?1:clamp(a*.5+q*4);
 if(reveal<=0)return null;
 /* the space the companies sit in: a box while it turns, one flat sheet when it lines up */
 const box=(1-k)*reveal;if(box>.01){const B=[],ed=c.createLinearGradient(0,band.t-26,0,band.t+30);ed.addColorStop(0,'rgba(169,166,180,0)');ed.addColorStop(1,C.soft);for(const z of[-.55,.55])for(const [x,y] of[[-.98,-.66],[.98,-.66],[.98,.66],[-.98,.66]])B.push(pr(x,y*o.yh,z));
  for(let i=0;i<4;i++)for(const [m,n] of[[i,(i+1)%4],[i+4,(i+1)%4+4],[i,i+4]])seg([B[m],B[n]],ed,1,.34*box)}
 /* scattered points; each company's own points gather as the angle comes right */
 const G=[[],[],[],[]],haze=Math.pow(1-k,1.6)*.16;for(const p of o.pts){const s=pr(p[0]+p[5]*haze,p[1]+p[6]*haze,p[2]);if(s[0]<-4||s[0]>W+4||s[1]<band.t-18||s[1]>band.b+8)continue;G[p[3]?p[3]===2?3:(s[2]<0&&k<.9?2:1):0].push(s[0],s[1],p[4])}
 const spray=(j,al,col)=>{c.save();c.globalAlpha=al*reveal;c.fillStyle=col;const l=G[j];for(let i=0;i<l.length;i+=3)c.fillRect(l[i]-l[i+2]/2,l[i+1]-l[i+2]/2,l[i+2],l[i+2]);c.restore()};
 spray(0,.34,C.soft);
 const N=o.nodes.map(n=>pr(...n)),chain=N.map(p=>[p[0],p[1]]),f=still?1:clamp(q/.42),cl=length(chain);
 let tip=ink([[0,lv[1]],chain[0]],a);
 D.exit=N[5][0];
 if(a>=1){tip=ink(chain,f)||tip;if(ride>0){const out=bend(N[5][0],N[5][1],W,lv[2]);tip=ink(out,upTo(out,Math.min(W,rideX(W,band))))}else if(b>0)tip=ink(bend(N[5][0],N[5][1],W,lv[2]),b)}
 const solid=sm(.72,1,k);
 if(solid>0)N.forEach((p,i)=>{c.save();c.globalAlpha=solid;const r=o.rr[i===3?1:0];dot(p[0],p[1],r+(i===3?1:.5),i===3?C.accent:'#4a4263');c.restore()});
 spray(1,mix(.6,1,k),k<.9?'#b7a9e6':'#d8cffa');spray(2,mix(.85,1,k),'#d8cffa');spray(3,1,k>.9?'#b9a4ff':'#a98ff5');
 /* names travel with the companies. Two are readable during the turn; the rest join as it lines up */
 const names=['Data center operator','Utility','Grid builder','Transformer maker','Steel supplier','Mine'],la=sm(.72,.96,k);
 const R1=o.rr[0]+9,R3=o.rr[1]+11;
 const pos=tall?[[R1-2,-9,'left'],[R1,5,'left'],[-R1,5,'right'],[-10,-R3+1,'left'],[phone?-gut*2+4:0,R1+13,phone?'left':'center'],[0,R1+13,'center']]
  :[[0,-R1-2,'center'],[R1,2,'left'],[-R1,5,'right'],[R3,6,'left'],[-R1,5,'right'],[0,R1+13,'center']];
 let run=0;names.forEach((s,i)=>{if(i)run+=Math.hypot(chain[i][0]-chain[i-1][0],chain[i][1]-chain[i-1][1]);
  const hit=clamp((f*(cl+60)-run)/60+(i?0:1)),al=hit*(i===3||i===0?Math.max(.85*sm(.3,.5,k),la):la)*(i===3&&tall&&!still?1-sm(0,.4,b):1),fs=(phone?14:16)+(i===3&&!phone?2:0),wt=i===3?500:400;if(al<=.01)return;
  const [dx,dy,al2]=pos[i],w=wide(s,fs,T,wt);let x=N[i][0]+dx;const l=al2==='left'?x:al2==='right'?x-w:x-w/2;x+=Math.max(0,12-l)-Math.max(0,l+w-(W-12));
  txt(s,x,N[i][1]+dy,fs,C.ink,al,al2,T,wt,true)});
 /* the evidence, each on its own link */
 const notes=phone||W<960?['New contract, March','Raised spending, April','Placed an order, April','Delays grew, May','Backlog grew, May']:['Signed a power contract, March','Raised its spending plan, April','Placed a large order, April','Extended delivery times, May','Order backlog grew, May'];
 const np=tall?[[-5,21,'right'],[14,17,'left'],[-12,20,'right'],[13,17,'left'],[6,-11,'left']]:[[16,-5,'left'],[16,6,'left'],[10,25,'left'],[16,5,'left'],[8,-10,'left']];
 notes.forEach((s,i)=>{if(tall&&bh<300&&i%2)s='';const u=still?1:sm(.68+i*.05,.78+i*.05,q);if(u<=0)return;const x=(N[i][0]+N[i+1][0])/2,y=(N[i][1]+N[i+1][1])/2,h=4.5*u;
  c.save();c.fillStyle=C.bg;c.strokeStyle=C.ink;c.lineWidth=1.5;c.beginPath();c.rect(x-h,y-h,h*2,h*2);c.fill();c.stroke();c.restore();
  txt(s,x+np[i][0],y+np[i][1],phone?13:14,C.soft,u,np[i][2],T,400,true)});
 return a>0?tip:null},
/* 3. write the thesis. As it slides in, the tip of the line keeps pace with the slide: on screen it only drifts from the last
   company to the right edge of the page while everything passes under it. The claims are written once the page has settled */
(q,W,band,time,a,b,still)=>{
 const {phone,tall,lv,gut,claims,src,x0,x1,pad,fs,y0,yb,gap,top,fold}=sheet(W,band);
 /* one pen: the title rule, then each claim. At the end of a line it lifts, and comes down again at the left edge */
 const main=[[x0,y0]],S=[],E=[];S.push(0);main.push([x1,y0,.8]);E.push(length(main));
 for(let r=1;r<5;r++){const y=y0+r*gap;main.push([x0,y-gap,1e-4]);main.push([x0,y,.6]);S.push(length(main));main.push([x1,y,1]);E.push(length(main))}
 const L=length(main),lift=P=>{if(ride>0||q<=0)return 1;if(q<.05)return 1-q/.05;let k=1;for(let r=0;r<4;r++)k=Math.min(k,Math.abs(P-E[r])/(.1*(x1-x0)));return clamp(k)},knots=[E[0]];for(let r=1;r<5;r++)knots.push(S[r],E[r]);
 if(ride>0)a=clamp((rideX(W,band)-W)/x0);
 const f=still?1:((ride>0?E[0]*clamp((rideX(W,band)-W-x0)/(x1-x0)):E[0])+pace(knots,clamp((q-.05)/.95))-E[0])/L,u=r=>clamp((f*L-S[r])/(E[r]-S[r])),px=r=>mix(x0,x1,u(r));
 /* while the page slides away its words hold back inside it as long as they fit, so it does not empty before it has gone */
 const stay=w=>OX<0?Math.max(x0+pad,Math.min(clamp(W*.06,28,86)-OX,x1-pad-w)):x0+pad;
 const u0=a>=1?u(0):0;
 if(u0>0){c.save();const w=(x1-x0)*u0;c.beginPath();c.rect(x0,top-2,w+1,yb-top+4);c.clip();
  c.beginPath();c.moveTo(x0,top);c.lineTo(x1-fold,top);c.lineTo(x1,top+fold);c.lineTo(x1,yb);c.lineTo(x0,yb);c.closePath();c.fillStyle='#15131b';c.fill();
  c.strokeStyle='#4b4658';c.lineWidth=1;c.stroke();c.beginPath();c.moveTo(x1-fold,top);c.lineTo(x1-fold,top+fold);c.lineTo(x1,top+fold);c.stroke();c.restore();
  const ts=phone?15:18;written('Transformer maker',stay(wide('Transformer maker',ts,T,500)),y0-Math.max(9,(y0-top-ts*.7)/2),ts,px(0),u0>=1,T,500)}
 let tip=ink([[0,y0],[x0,y0]],a);
 if(a>=1){
  claims.forEach((s,i)=>{const r=i+1,v=u(r),y=y0+r*gap;if(v<=0)return;const below=tall,by=below?y-Math.max(20,Math.min(phone?29:36,gap*.38)):y-Math.max(12,gap*.17);
   const xs=stay(wide(s,fs,F));written(s,xs,by,fs,px(r),v>=1);const sa=sm(.8,1,v);
   if(below)txt(src[i],xs,y-Math.max(6,Math.min(phone?9:11,gap*.12)),gap<60?12:phone?13:15,'#b9a4ff',sa);
   else{seg([[x1,y],[x1+(i<3?18:0),y]],C.soft,1,sa);dot(x1,y,3*sa,C.ink);txt(src[i],x1+28,y-(i<3?-5:12),16,C.soft,sa)}});
  tip=ink(main,f)||tip;if(tip)tip[2]=still?1:lift(f*L);if(b>0)tip=ink([[x1,yb],[W,yb]],b)}
 return a>0?tip:null},
/* 4. challenge it */
(q,W,band,time,a,b,still)=>{
 const {phone,tall,bh,k,lv,gut}=D,rowH=clamp(bh*.066,19,30),by=tall?band.t+rowH*4+bh*.15:lv[4],under=tall||W<960,floor=band.t+bh*.97-(under?20:0);
 const su=tall?[.15,.3,.45,.6]:[.175,.32,.465,.61],sx=su.map(u=>u*W),xa=(tall?.09:.12)*W,xb=(tall?.67:.69)*W,hgt=floor-by;
 const names=['Demand','Orders','Supply','Price'],qs=['What if demand slows?','What if orders are canceled?','What if new plants open?','Is it already in the price?'],at=[.06,.2,.34,.5];
 const deep=Math.min(hgt*.58,150),rest=deep*.74,dips=at.map((t,j)=>j===2?(q<.46?deep*sm(t+.03,.46,q):mix(deep,rest,sm(.46,.56,q))):Math.min(20,hgt*.12)*sm(t+.03,t+.06,q)*(1-sm(t+.07,t+.13,q)));
 const sp=sx[1]-sx[0];
 const sag=x=>dips.reduce((s,d,j)=>{const u=Math.abs(x-sx[j])/(sp*(j===2?1.4:1.05));return s+(u<1?d*(.5+.5*Math.cos(Math.PI*u)):0)},0)*sm(xa,xa+40,x)*(1-sm(xb-40,xb,x));
 const Y=x=>by+sag(x),seen=a>=1?mix(xa,xb,clamp(q/.12)):0,fsz=phone?13:15;
 /* ground and supports */
 if(a>0){seg([[xa,floor],[mix(xa,xb,clamp(q*8)),floor]],'#4b4658',1);
  sx.forEach((x,j)=>{const g1=still?1:clamp((seen-x+40)/60);if(g1<=0)return;const y=Y(x),weak=j===2?clamp(dips[2]/rest):0,h=floor-y,bow=weak*Math.min(34,hgt*.17);
   seg([[x,mix(floor,y,g1)],[x+bow*g1,y+h*.52],[x,floor]].filter((_,i)=>i!==1||bow>0),weak>.1?C.accent:C.soft,weak>.1?2.5:2,.95);
   if(under)txt(names[j],x,floor+16,fsz,j===2&&weak>.5?C.ink:C.soft,g1,'center');else txt(names[j],x+(j===2?-11:11),floor-11,16,C.ink,g1,j===2?'right':'left')});
  if(!tall)txt('Weakest point',sx[2]-12,by+rest+(hgt-rest)*.45+5,W<1000?15:16,'#b9a4ff',sm(.48,.56,q),'right',T,500)}
 /* the four questions. Each one presses on the beam where it applies */
 const vx=gut+Math.max(...qs.map(s=>wide(s,phone?14:17)))+18;
 at.forEach((t,j)=>{const u=still?1:sm(t-.02,t+.06,q);if(u<=0)return;const x=sx[j],land=Y(x)-7,ty=tall?band.t+12+rowH*j:band.t+bh*(j%2?.155:.045),from=tall?by-bh*.095:ty+(j===2?12:34),v=still?1:sm(t+.09,t+.14,q);
  const y=mix(from,land,u);if(y>from){const hw=wide(qs[j],W<1000?15:17)/2,e=tall||!OX?u:u*edge(x-hw,x+hw);seg([[x,from],[x,y]],C.soft,1.25,e);seg([[x-5,y-7],[x,y],[x+5,y-7]],C.soft,1.5,e)}
  tie=tall?gut:x-wide(qs[j],W<1000?15:17)/2;
  if(tall){txt(qs[j],gut,ty,phone?14:17,C.ink,u);txt(j===2?'Weakest point':'Holds',vx,ty,phone?14:17,j===2?'#b9a4ff':C.soft,j===2?(still?1:sm(.48,.56,q)):v,'left',T,j===2?500:400)}
  else{txt(qs[j],x,ty,W<1000?15:17,C.ink,u,'center');if(j!==2)txt('Holds',x,ty+22,15,C.soft,v,'center')}tie=null});
 /* how much the idea deserves. The declined part goes before the approved block sets off, so the block leaves on its own */
 const bx=(tall?.745:.765)*W,bw=(tall?.2:.135)*W,off=still?0:sm(3.63,3.69,sd),ba=still?1:sm(.54,.6,q),open=ba*(1-off),fill=still?1:sm(.58,.7,q),cut=floor-hgt*.4;
 if(ba>0){c.save();c.globalAlpha=open;c.strokeStyle=C.soft;c.lineWidth=1.25;c.setLineDash([4,4]);c.strokeRect(bx+.5,by+.5,bw,hgt);c.restore();
  box4=[bx+1,floor,bw-1,hgt*.4];if(fill>0&&(still||carry<0)){c.save();c.fillStyle='#9379e4';c.fillRect(bx+1,floor-hgt*.4*fill,bw-1,hgt*.4*fill);c.restore()}
  txt('Size requested',bx+bw/2,by-12,fsz,C.soft,open,'center');const va=still?1:sm(.66,.74,q);
  txt('Declined',bx+bw/2,(by+cut)/2+5,fsz,C.soft,va*(1-off),'center');if(still||carry<0)txt('Approved',bx+bw/2,(cut+floor)/2+5,fsz,'#17151c',va,'center',T,500)}
 if(a<=0)return null;
 const main=[...bend(0,lv[3],xa,by)];for(let x=xa+4;x<xb;x+=4)main.push([x,Y(x)]);main.push([xb,by],[bx+bw,by]);
 const penX=a<1?xa*a:mix(seen,bx+bw,still?1:sm(.48,.6,q));
 let tip=ink(main,upTo(main,penX));if(b>0)tip=ink([[bx+bw,by],[W,lv[4]]],b);return tip},
/* 5. execute. The order is dealt out along one trading day; then the pen is the time, and each part goes out when it is reached */
(q,W,band,time,a,b,still)=>{
 const {phone,tall,bh,k,lv,gut}=D,N=phone?9:11,mid=lv[4],floor=band.t+bh*.97-20,fs=phone?13:15;
 const u0=(tall?.07:.25)*W,u1=(tall?.93:.94)*W,cell=(u1-u0)/N,barW=cell*.66,tx=i=>u0+cell*(i+.5),Hm=(floor-mid)*.86;
 const vol=i=>{const t=Math.abs(2*i/(N-1)-1);return Hm*(.34+.66*Math.pow(t,1.7))*(1-.09*(i%3===1))};
 const part=i=>vol(i)*.27,area=Array.from({length:N},(_,i)=>part(i)*barW).reduce((s,v)=>s+v,0);
 /* the approved block, on its way from step 4 or standing on the floor */
 const bw1=Math.min(tall?.34*W:170,.34*W),fly=!still&&carry>=0&&box4,v=fly?sm(0,1,carry):1,from=fly?box4:[0,0,bw1,0];
 const bw=mix(from[2],bw1,v),h0=mix(from[3],area/bw1,v),sl=bw/N,bx=mix(from[0]-W,tall?W/2-bw1/2:gut,v),byy=mix(from[1],floor,v)-Math.sin(v*Math.PI)*18*k;
 const wait=tall?.15:.05,pen=a<1?.04*W*a:mix(.04*W,W*.965,still?1:clamp((q-wait)/(.86-wait))),land=i=>tx(i)-barW*.2;
 if(a>0||carry>=0){seg([[tall?u0:gut,floor+.5],[u1,floor+.5]],'#4b4658',1,a);
  for(let i=0;i<N;i++){const g1=still?1:sm(land(i)-cell*1.8,land(i)-cell*.5,pen)*sm(.12,.2,q),h=vol(i)*g1;if(h>0){c.fillStyle='#34303f';c.fillRect(tx(i)-barW/2,floor-h,barW,h)}}
  const cutIn=still?1:sm(0,.05,q);
  /* dealt in order, outermost first, so no part ever crosses another. Pale until its time comes */
  for(let i=0;i<N;i++){const late=tall?1-Math.abs(2*i/(N-1)-1):1-i/(N-1),t=still?1:sm(.03+late*.05,.15+late*.05,q),out=still?1:sm(land(i)-cell*.45,land(i)+cell*.15,pen);
   const x=mix(bx+i*sl,tx(i)-barW/2,t),w=mix(sl-1.6*cutIn+(cutIn?0:.6),barW,t),h=mix(h0,part(i),t);
   c.save();c.globalAlpha=1-.58*t*(1-out);c.fillStyle='#9379e4';c.fillRect(x,mix(byy,floor,t)-h,w,h);c.restore()}
  /* its name goes with it: "Approved" picks up the word "order" on the way */
  const la=(still?0:1-sm(0,.05,q))*(carry>=0||a>=1?1:0);if(la>0){const wa=wide('Approved',fs,T,500),wo=wide(' order',fs,T,500),e=sm(.35,.8,v),x=bx+bw/2-(wa+wo*e)/2,y=byy-h0/2+5;txt('Approved',x,y,fs,'#17151c',la,'left',T,500);txt(' order',x+wa,y,fs,'#17151c',la*e,'left',T,500)}
  const lb=still?1:sm(.5,.66,q),lc=still?1:sm(.3,.42,q),ld=still?1:sm(.2,.3,q);
  if(tall){txt('Everyone else’s trades',W/2,floor-vol(Math.max(0,(N>>1)-Math.ceil(wide('Everyone else’s trades',fs)/2/cell-.2)))-9,fs,C.soft,still?1:sm(.7,.82,q),'center');txt('The order, in parts',W/2,floor+17,fs,'#b9a4ff',ld,'center',T,500);
   if(W>340){txt(phone?'Open':'Market opens',u0,floor+17,fs,C.soft,a);txt(phone?'Close':'Market closes',u1,floor+17,fs,C.soft,lb,'right')}}
  else{txt('Everyone else’s trades',u0-4,floor-vol(0)+14,fs,C.soft,lc,'right');txt('The order, in parts',u0-4,floor-part(0)/2+5,fs,'#b9a4ff',ld,'right',T,500);
   txt('Market opens',u0+cell*.17,floor+19,fs,C.soft,a);txt('Market closes',u1-cell*.17,floor+19,fs,C.soft,lb,'right')}
  txt('Price',gut,mid-13,fs,C.ink,a,'left',T,500,true)}
 /* what a single order would have done: one push that falls back to the same level */
 const H0=(mid-band.t)*(tall?.86:.9),hx0=tx(tall?1:0)-cell*.4,hx1=tx(N-3),hu=clamp((pen-hx0)/(hx1-hx0));
 if(hu>0){const p=[];for(let i=0;i<=80;i++){const u=i/80,pk=.2;if(u>hu)break;p.push([mix(hx0,hx1,u),mid-H0*(u<pk?sm(0,pk,u):Math.pow(1-(u-pk)/(1-pk),2.2))])}
  if(p.length>1)seg(p,C.soft,1.5,.9,[5,5]);txt(phone?'If sent all at once':'If sent as one order',mix(hx0,hx1,.2)+(phone?18:26),mid-H0+6,fs,C.soft,still?1:sm(.3,.42,hu))}
 txt('Sent in parts',u1,mid-(phone?17:20),fs,C.ink,still?1:sm(.72,.86,q),'right',T,500,true);
 const ripple=x=>{let y=0;for(let i=0;i<N;i++){const age=(pen-land(i))/cell;if(age<=0)continue;const d=(x-tx(i))/(cell*.2);if(Math.abs(d)<2.6)y-=sm(0,.35,age)*Math.exp(-d*d)*((phone?4.5:7)+(phone?5:9)*(1-sm(.35,1.25,age)))}return y};
 if(a<=0)return null;
 const main=[[0,mid]],xE=W*.965;for(let x=3;x<xE;x+=3)main.push([x,mid+ripple(x)]);main.push([xE,mid]);
 let tip=ink(main,upTo(main,pen));if(b>0)tip=ink([[xE,mid],[W,lv[5]]],b);return tip},
/* 6. manage the position */
(q,W,band,time,a,b,still)=>{
 const {phone,tall,bh,k,lv,gut}=D,xs=tall?gut:Math.max(.225*W,gut+wide('Prices have barely reacted',17)+26),xe=tall?W-gut-14:Math.min(.8*W,W-gut-160);
 const way=tall?[.42,.13,.31,.1,.27,.18]:[.42,.42,.25,.31,.1,.17,.12,.3,.25,.38,.23,.29,.12,.23,.19],fs=phone?14:17,rad=phone?14:20;
 const xw=tall?0:gut+wide('The position',15,T,500)-24,Y=x=>{const u=clamp((x-xw)/(xe-xw))*(way.length-1),i=Math.min(way.length-2,u|0),t=u-i,p=j=>way[clamp(j,0,way.length-1)],p0=p(i-1),p1=p(i),p2=p(i+1),p3=p(i+2);
  return band.t+bh*.5*(2*p1+(p2-p0)*t+(2*p0-5*p1+4*p2-p3)*t*t+(3*p1-p0-3*p2+p3)*t*t*t)};
 const pen=a<1?.04*W*a:mix(.04*W,xe,still?1:clamp(q/.78)),end=still?1:sm(.78,.86,q),rev=still?1:sm(.86,.96,q);
 /* the reasons are straight: each one is either true or it is not. The first is the one that stops */
 const names=['Few plants can make them','Demand is rising','Orders are growing','Prices have barely reacted'],n=tall?6:9,step=(xe-xs)/n;
 if(a>0){names.forEach((s,j)=>{const y=band.t+bh*(tall?.55+j*.14:.55+j*.135),bad=j===0,xt=xe-step;
   {const ny=tall?y-Math.min(9,bh*.03):y+6;txt(s,gut,ny,fs,C.ink,bad?a*(1-end*.999):a);if(bad&&end>0)txt(s,gut,ny,fs,'#b9a4ff',end)}
   if(pen>xs){const e=Math.min(pen,xe);seg([[xs,y],[bad?Math.min(e,xt):e,y]],C.soft,1.5,.9);if(bad&&e>xt)seg([[xt,y],[e-(pen>=xe?6:0),y]],C.accent,2.5);
    for(let i=1;i<=n;i++){const x=xs+i*step,u=clamp((pen-x+1)/14+(still?1:0));if(u<=0||(bad&&i===n))continue;seg([[x,y-(tall?0:6)*u],[x,y+6*u]],C.ink,1.5,.95)}}
   if(bad){if(end>0){const top=Y(xe)+rad;c.save();c.globalAlpha=end;c.strokeStyle=C.accent;c.lineWidth=2;c.beginPath();c.arc(xe,y,5.5,0,7);c.stroke();c.restore();
     seg([[xe,y-6],[xe,mix(y-6,top,rev)]],C.accent,1.5)}}
   const v=tall?[xe-(bad?14:0),y-Math.min(9,bh*.03),'right']:[xe+20,y+6,'left'];
   txt(bad?'No longer true':'Still true',v[0],v[1],fs,bad?'#b9a4ff':C.soft,end,v[2],T,bad?500:400)});
  txt('The position',tall?gut:gut,tall?band.t+bh*.055:Y(gut)-18,phone?14:15,C.ink,a*(tall?sm(.1,.25,still?1:q):1),'left',T,500,true)}
 if(a<=0)return null;
 const main=[[0,Y(0)]];for(let x=4;x<xe;x+=4)main.push([x,Y(x)]);main.push([xe,Y(xe)]);
 const tip=ink(main,upTo(main,pen)),y=Y(xe);
 if(rev>0){c.save();c.globalAlpha=rev;c.strokeStyle=C.ink;c.lineWidth=2;c.beginPath();c.arc(xe,y,rad*(.6+.4*rev),0,7);c.stroke();c.restore();
  dot(xe,y,4.5+(still?0:Math.sin(time*2.4)*rev),C.ink);
  if(tall)txt('Position reviewed',xe+rad,y-rad-11,phone?14:17,C.ink,rev,'right',T,500,true);else txt('Position reviewed',xe+rad+14,y+6,17,C.ink,rev,'left',T,500,true)}
 return rev>=1?null:tip}];

const draw=(i,q,ox,W,band,time,a=1,b=1,still=false)=>{OX=ox;tie=null;c.save();c.translate(ox,0);const tip=DRAW[i](q,W,band,time,a,b,still);c.restore();OX=0;return tip?[tip[0]+ox,tip[1],tip[2]??1]:null};

/* ---------- scroll to steps ---------- */
/* camera in step widths: holds on a step, then travels, easing at both ends. half(i): the scroll at which it is midway */
const HOLD=[.6,.5,.6,.64,.6],cam=s=>{const i=Math.floor(s),f=s-i;if(i>=5)return 5;return i+sm(HOLD[i],1,f)},half=i=>i+(1+HOLD[i])/2;
/* each drawing starts as it slides in and is finished well before the track moves again */
const qOf=(i,s)=>i===2?clamp((s-1.95)/.52):clamp((s-(i-(i===4?.02:.2)))/(i===3?.62:i===4?.52:.56)),LAST=5.6;

let W=0,H=0,band={t:150,b:625},sd=null,cur=-1;
function layout(){
 W=stage.clientWidth;H=stage.clientHeight;const v={};let cap;
 if(W<=600){cap=H-266;band={t:136,b:cap-22}}
 else if(W<=860){cap=H-246;band={t:142,b:cap-24}}
 else{const f=Math.min(clamp(W*.056,40,84),H*.115);v['--h3']=f+'px';cap=H>=760?H-212:H-114-Math.max(f,78);band={t:H>=760?150:126,b:cap-24};v['--ht']=(H>=760?108:92)+'px'}
 v['--cap']=cap+'px';for(const k of ['--h3','--ht','--cap'])v[k]?stage.style.setProperty(k,v[k]):stage.style.removeProperty(k);
 build(W,band)}
function pinned(F){
 const r=root.getBoundingClientRect(),h=stage.clientHeight,y=r.top+(F.lag||0),p=clamp(-y/Math.max(1,r.height-h)),s=p*LAST,arrive=clamp(1-y/h);
 sd=s;/* already glides: see PX.lag */
 const changed=fit(cv,F.dpr),k=W+'x'+H;if(changed||stage.clientWidth!==W||stage.clientHeight!==H||key!=='pin'+k){layout();key='pin'+W+'x'+H}
 g.setTransform(F.dpr,0,0,F.dpr,0,0);g.clearRect(0,0,W,H);c=g;
 const cm=cam(sd),cx=Math.round(cm*W*F.dpr)/F.dpr;
 turnExtra+=((performance.now()-pointer.last<900?pointer.nx*1.5:0)-turnExtra)*F.ease(4);if(Math.abs(turnExtra)<.002)turnExtra=0;
 drain=sm(.02,.3,sd);
 carry=cx>3*W?clamp((sd-3.68)/.29):-1;
 /* state of each step: the flat stretches share the pause between one drawing and the next */
 const st=[];for(let i=0;i<6;i++)st.push({q:i?qOf(i,sd):.56*sm(.25,1,arrive)+.44*clamp(sd/.38),a:i?0:1,b:0});
 for(let i=0;i<5;i++){const gg=clamp((sd-(i+(i===3?.6:.56)))/(i===3?.33:.24));st[i].b=clamp(gg*2);st[i+1].a=clamp(gg*2-1)}
 ride=sd>1+HOLD[1]&&sd<2?cm-1:-1;if(ride>0){st[1].b=Math.min(.99,ride*2.5);st[2].a=0}else if(sd>=2)st[2].a=1;
 let tip=null;
 for(let i=0;i<6;i++){const ox=i*W-cx;if(ox>=W||ox<=-W)continue;const t=draw(i,st[i].q,ox,W,band,F.t,st[i].a,st[i].b);if(t&&(st[i].b<1||i===5))tip=t}
 if(tip)dot(tip[0],tip[1],4.5*tip[2],C.ink);
 let now=0;while(now<5&&sd>=half(now))now++;
 btns.forEach((b,i)=>{const from=i?half(i-1):0,to=i<5?half(i):LAST-.1;b.style.setProperty('--f',clamp((sd-from)/(to-from)).toFixed(3))});
 /* the title and paragraph hold their place and change over halfway through the travel, so there is always exactly one to read */
 if(now!==cur){if(cur>=0)root.classList.add('set'); /* the first caption is simply there; only later ones change over */
  cur=now;lis.forEach((l,i)=>{l.classList.toggle('on',i===now);l.classList.toggle('past',i<now)});btns.forEach((b,i)=>i===now?b.setAttribute('aria-current','step'):b.removeAttribute('aria-current'))}
}
let stillKey='';
function stillDraw(F){
 const w=stills[0].clientWidth,h=stills[0].clientHeight,k=w+'x'+h+'x'+F.dpr+(document.fonts?document.fonts.status:'');
 if(k===stillKey)return;stillKey=k;
 const b={t:26,b:h-14};build(w,b);key='still';
 stills.forEach((s,i)=>{fit(s,F.dpr);c=s.getContext('2d');c.setTransform(F.dpr,0,0,F.dpr,0,0);c.clearRect(0,0,w,h);draw(i,1,0,w,b,0,1,D.tall&&i<2?0:1,true)});c=g}
/* a window too short for a pinned screen (a phone on its side) gets the finished drawings, stacked */
const probe=root.querySelector('.probe'),want=()=>calm.matches||probe.clientHeight<(probe.clientWidth<=860?620:540)?'still':'pin';
let mode='';
function setMode(){
 mode=want();root.classList.remove('set');root.classList.toggle('pin',mode==='pin');root.classList.toggle('still',mode==='still');
 lis.forEach(l=>l.classList.remove('on','past'));sd=null;key='';stillKey='';cur=-1;
 btns.forEach(b=>{b.removeAttribute('aria-current');b.style.removeProperty('--f')})}
readColors();setMode();calm.addEventListener('change',setMode);
if(document.fonts)document.fonts.ready.then(()=>{stillKey='';PX.redraw()});
frame(root,F=>{if(want()!==mode){const at=cur,r=root.getBoundingClientRect(),inside=r.top<innerHeight*.5&&r.bottom>innerHeight*.5;setMode();if(inside&&at>=0)mode==='pin'?scrollTo({top:yFor(at),behavior:'instant'}):lis[at].scrollIntoView()}mode==='pin'?pinned(F):stillDraw(F)});

/* ---------- buttons ---------- */
const yFor=i=>{const r=root.getBoundingClientRect();return r.top+scrollY+(r.height-stage.clientHeight)*(i+.48)/LAST};
let timer=0;
btns.forEach((b,i)=>b.addEventListener('click',()=>{
 if(mode==='still'){lis[i].scrollIntoView({behavior:'auto'});return}
 const r=root.getBoundingClientRect(),inside=r.top<=1&&r.bottom>=stage.clientHeight-1;
 clearTimeout(timer);stage.classList.remove('gone');
 if(inside&&Math.abs(i-cur)<2){scrollTo({top:yFor(i),behavior:'smooth'});return}
 stage.classList.add('gone');timer=setTimeout(()=>{scrollTo({top:yFor(i),behavior:'instant'});sd=i+.48;PX.redraw();requestAnimationFrame(()=>stage.classList.remove('gone'))},90)}));
/* a button focused from outside the pinned stretch brings the stage into place */
root.querySelector('nav').addEventListener('focusin',e=>{if(mode!=='pin'||!e.target.matches(':focus-visible'))return;const r=root.getBoundingClientRect();
 if(r.top>1||r.bottom<stage.clientHeight-1)scrollTo({top:yFor(r.top>1?0:5),behavior:'instant'})});
})();
