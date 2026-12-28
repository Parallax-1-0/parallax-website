/* The ending: the 63 bars and dots of the three pods become the bricks of the logo. */
(()=>{'use strict';
const {run,glide}=PODS,{clamp,mix,step,MARK,pointer}=PX,root=document.getElementById('end'),talk=root.querySelector('.fade');
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),PAPER=hex('#fbfafc'),VIOLET=hex('#6c4fd6'),rgb=(a,b,t)=>`rgb(${a.map((v,i)=>Math.round(mix(v,b[i],t)))})`;
/* the faces of the logo as four-sided shapes (corners from top left, clockwise), cut across their longer side into 63 bricks */
const face=(n,...p)=>({p,c:hex(MARK[n][1])});
const FACES=[face(4,[22,28],[34,28],[34,92],[22,92]),face(4,[34,80],[70,80],[70,92],[34,92]),face(7,[30,8],[78,8],[78,20],[30,20]),face(7,[66,20],[78,20],[78,72],[66,72]),face(0,[34,28],[40,22],[40,74],[34,80]),face(1,[70,80],[76,74],[76,86],[70,92]),face(2,[28,22],[40,22],[34,28],[22,28]),face(3,[40,74],[76,74],[70,80],[34,80]),face(5,[78,8],[84,2],[84,66],[78,72]),face(6,[36,2],[84,2],[78,8],[30,8])];
const BRICKS=(()=>{const size=f=>{const [a,b,c,d]=f.p;return Math.abs((a[0]-c[0])*(b[1]-d[1])-(b[0]-d[0])*(a[1]-c[1]))/2},all=FACES.reduce((s,f)=>s+size(f),0),want=FACES.map(f=>size(f)/all*63),n=want.map(v=>Math.max(1,Math.floor(v)));
 while(n.reduce((a,b)=>a+b)<63){let k=0;want.forEach((v,i)=>{if(v-n[i]>want[k]-n[k])k=i});n[k]++}while(n.reduce((a,b)=>a+b)>63)n[n.indexOf(Math.max(...n))]--;
 const at=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t)],out=[];
 FACES.forEach((f,i)=>{const [a,b,c,d]=f.p,wide=Math.hypot(b[0]-a[0],b[1]-a[1])>Math.hypot(d[0]-a[0],d[1]-a[1]);for(let k=0;k<n[i];k++){const t=k/n[i],u=(k+1)/n[i];out.push({c:f.c,p:wide?[at(a,b,t),at(a,b,u),at(d,c,u),at(d,c,t)]:[at(a,d,t),at(b,c,t),at(b,c,u),at(a,d,u)]})}});
 return out.map(o=>({...o,x:o.p.reduce((s,q)=>s+q[0],0)/4,y:o.p.reduce((s,q)=>s+q[1],0)/4}))})();
let L,order=null,lean=0,rise=0;
const layout=(W,H)=>{const phone=W<=700,gut=PX.quarter.gutter(),inner=Math.min(1280,W-2*gut),x1=(W+inner)/2;order=null;
 if(phone){const top=56,h=Math.min(H-talk.offsetHeight-max(48,H*.07)-top-44,W*1.05);L={k:h/90,x:gut,y:top}}
 else{const h=Math.min(H*.66,inner*.42),k=h/90;L={k,x:x1-62*k-inner*.04,y:(H-h)/2}}};
const max=Math.max,spot=p=>[L.x+(p[0]-22)*L.k,L.y+(p[1]-2)*L.k];
/* a shape with softened corners; with the full radius a square becomes a dot */
const shape=(g,p,r)=>{g.beginPath();if(r<.4){p.forEach((q,i)=>i?g.lineTo(...q):g.moveTo(...q))}else{const m=[(p[0][0]+p[3][0])/2,(p[0][1]+p[3][1])/2];g.moveTo(...m);for(let i=0;i<4;i++)g.arcTo(...p[i],...p[(i+1)%4],r)}g.closePath()};
/* reached with the keyboard before it has appeared: go to it */
talk.addEventListener('focusin',()=>{if(!talk.classList.contains('now')&&root.classList.contains('on'))document.getElementById('contact').scrollIntoView({behavior:'instant'})});
const FLY=[.10,.52],SPREAD=.36;
run(1.3,layout,(g,W,H,s,time,f,on)=>{
 talk.classList.toggle('now',s>.74);if(s<0)return;
 const done=on?step(.985,1.03,s):1;
 if(done<1){const from=PX.pods.pieces(W,H,time);
  /* left goes to left and right to right, so few paths cross. Fixed once per layout */
  if(!order){const a=from.map((o,i)=>i).sort((i,j)=>from[i].x-from[j].x),b=BRICKS.map((o,i)=>i).sort((i,j)=>BRICKS[i].x-BRICKS[j].x||BRICKS[i].y-BRICKS[j].y);order=[];a.forEach((i,k)=>order[i]=b[k])}
  PX.pods.rules(g,1-step(.02,.16,s));
  from.forEach((o,i)=>{const b=BRICKS[order[i]],t=glide((s-FLY[0]-SPREAD*(1-(b.y-2)/90))/FLY[1]),cx=o.x,cy=(o.y0+o.y1)/2,hw=o.w/2,hh=max(.5,(o.y1-o.y0)/2),to=b.p.map(spot),tx=spot([b.x,b.y]);
   const away=Math.sin(Math.PI*t),turn=away*(tx[0]>cx?.32:-.32)*(.7+.6*(i*7%10)/10),z=glide(t*1.55),ca=Math.cos(turn),sa=Math.sin(turn),X=mix(cx,tx[0],t),Y=mix(cy,tx[1],t)-away*H*.05;
   const c0=Math.cos(o.a||0),s0=Math.sin(o.a||0),p=[[-hw,-hh],[hw,-hh],[hw,hh],[-hw,hh]].map(([x,y])=>[x*c0-y*s0,x*s0+y*c0]).map((q,j)=>{const x=mix(q[0],to[j][0]-tx[0],z),y=mix(q[1],to[j][1]-tx[1],z);return[X+x*ca-y*sa,Y+x*sa+y*ca]});
   const r=Math.min(hw,hh)*o.r*(1-clamp(t*1.6)),base=PAPER.map((v,j)=>mix(v,VIOLET[j],o.v)),line=clamp(o.w*.09,1.15,2),edge=(1-o.v)*(1-step(.15,.75,t));
   shape(g,p,r);g.fillStyle=rgb(base,b.c,clamp(t*1.25));g.fill();if(t>.8){/* closes the seams between settled bricks */g.globalAlpha=step(.8,1,t);g.strokeStyle=g.fillStyle;g.lineWidth=.9;g.stroke();g.globalAlpha=1}if(edge>.01){g.globalAlpha=edge;g.strokeStyle='#17151c';g.lineWidth=line;g.stroke();g.globalAlpha=1}})}
 /* whole, its two parts sit at two depths and shift a little with the pointer */
 if(done>0){const go=on&&pointer.active?1:0;lean+=(pointer.nx*go-lean)*f.ease(4);rise+=(pointer.ny*go-rise)*f.ease(4);g.globalAlpha=done;
  MARK.map((m,i)=>[m,i]).sort((a,b)=>(b[1]>4)-(a[1]>4)).forEach(([m,i])=>{const d=(i>4?-1:1)*L.k*.55*done;g.beginPath();m[0].split(' ').forEach((q,j)=>{const [x,y]=spot(q.split(',').map(Number));j?g.lineTo(x+lean*d,y-rise*d):g.moveTo(x+lean*d,y-rise*d)});g.closePath();g.fillStyle=m[1];g.fill()});g.globalAlpha=1}
},'end',(g,W,H,s,time)=>{PX.pods.rules(g,1);for(const o of PX.pods.pieces(W,H,time))PODS.bar(g,o)});
})();
