/* Solid arrow: a pointer with real depth, seen from a different side wherever it is on the screen.
   Everything drawn is a function of position and of what is under the pointer. No trails, no lag. */
(()=>{'use strict';
const {clamp,mix}=PX,NS='http://www.w3.org/2000/svg',RAD=Math.PI/180;
const PRESS='a[href],button:not(:disabled),summary,label[for],[role=button],input[type=button]:not(:disabled),input[type=submit]:not(:disabled),input[type=reset]:not(:disabled),input[type=checkbox]:not(:disabled),input[type=radio]:not(:disabled)';
const FIELD='input:not([type=button],[type=submit],[type=reset],[type=checkbox],[type=radio]),textarea,select,[contenteditable]:not([contenteditable=false])';
/* the arrow: tip, lower left, notch, right. Symmetrical about its own axis. */
const T=[0,0],L=[0,24],N=[7.3,18],R=[17,17];
const f=n=>Math.round(n*100)/100;
const poly=(...p)=>'M'+p.map(q=>f(q[0])+' '+f(q[1])).join('L')+'Z';
const FACE=poly(T,L,N,R);
const el=(tag,at,parent)=>{const e=document.createElementNS(NS,tag);for(const k in at)e.setAttribute(k,at[k]);if(parent)parent.appendChild(e);return e};
const set=(e,k,v)=>{v=String(v);if(e.getAttribute(k)!==v)e.setAttribute(k,v)};

/* A value that follows its target exactly, except right after a change of state (key), when the jump is eased
   away. So position never lags, and state changes are still soft. */
const soft=()=>{let key=null,shown=null,res=null,rate=16;
 const fn=(target,k,nk,r)=>{if(key!==null&&nk!==key){res=target.map((v,i)=>shown[i]-v);rate=r}res||=target.map(()=>0);key=nk;
  const s=1-k(rate);res=res.map(v=>Math.abs(v*s)<.04?0:v*s);return shown=target.map((v,i)=>v+res[i])};
 fn.moving=()=>!!res&&res.some(v=>v);fn.reset=()=>{key=shown=res=null};return fn};

/* ------------------------------------------------------------------ the arrow
   The white face is an ordinary pointer and its tip is the exact hot spot. Behind it is a block, drawn in the logo's
   violets, running back toward a point below the middle of the screen (or of the card under the pointer). Because that
   point is always below, the depth never closes up: in the middle you look at the underside, and moving sideways
   swings one flank or the other into view. Nothing is ever drawn above the tip. */
function solid(svg){
 const join={'stroke-linejoin':'round','stroke-linecap':'round'};
 /* the outline of the whole block: a pale rim (only over filled controls), then ink, then flat faces with no seams */
 const rim=el('path',{...join,fill:'none',stroke:'#ffffff','stroke-width':6.6,visibility:'hidden'},svg);
 const ink=el('path',{...join,fill:'#17151c',stroke:'#17151c','stroke-width':2.7},svg);
 const walls=[0,1,2].map(()=>el('path',{...join,'stroke-width':.5},svg));
 el('path',{...join,fill:'#ffffff',stroke:'#ffffff','stroke-width':.3,d:FACE},svg);
 /* each edge with its outward normal and its color from the logo */
 const EDGES=[[T,L,-1,0,'#9d82f0'],[L,N,.63,.77,'#5a3fc4'],[N,R,.1,.99,'#8b6ff2'],[R,T,.71,-.71,'#bba7ff']];
 const E=soft();let card=null,was=false;
 return{moving:E.moving,reset(){E.reset();card=null;was=false},
  draw(s,k){
   const box=s.card||s.chart,boxEl=s.cardEl||s.chartEl;let a=22*RAD,deep=8;
   if(!s.calm){
    /* u: -1 at the right edge, 1 at the left. v: 0 at the top, 1 at the bottom, where the point is nearest. */
    const u=clamp(((box?box.left+box.width/2:s.w/2)-s.x)/((box?box.width:s.w)/2),-1,1),
     v=clamp((s.y-(box?box.top:0))/(box?box.height:s.h));
    a=Math.sin(u*Math.PI/2)*(u>0?66:48)*mix(.8,1.1,v)*RAD;deep=mix(8,13,Math.abs(u)**1.5)+mix(1.5,0,v)}
   if(s.press)deep=box?Math.max(11,deep):s.calm?14:Math.max(16,deep*1.35);if(s.down)deep=2;
   const state=s.press+'|'+s.down+'|'+(boxEl?s.id(boxEl):0),rate=s.down?43:was?19:boxEl!==card?12:16;
   const [ex,ey]=E([Math.sin(a)*deep,Math.cos(a)*deep],k,state,rate);card=boxEl;was=s.down;
   /* the walls that face us, farthest first */
   const far=e=>(e[0][0]+e[1][0])*ex+(e[0][1]+e[1][1])*ey,seen=EDGES.filter(e=>e[2]*ex+e[3]*ey>.02).sort((p,q)=>far(p)-far(q));
   let all=FACE;
   walls.forEach((w,i)=>{const e=seen[i];if(!e)return set(w,'d','');const[P,Q]=e,d=poly(P,Q,[Q[0]+ex,Q[1]+ey],[P[0]+ex,P[1]+ey]);all+=d;set(w,'fill',e[4]);set(w,'stroke',e[4]);set(w,'d',d)});
   set(ink,'d',all);set(rim,'d',s.filled?all:'');
   /* never "visible": that would show through a hidden parent */
   set(rim,'visibility',s.filled?'inherit':'hidden');
  }};
}

/* ------------------------------------------------------------------ shared plumbing */
function make(name,build){
 let live=null;
 const stop=()=>{if(!live)return;const l=live;live=null;l.ac.abort();l.off();l.root.remove();document.documentElement.classList.remove('pxc','pxc-on')};
 const start=()=>{
  if(live||!matchMedia('(hover:hover) and (pointer:fine)').matches||matchMedia('(forced-colors: active)').matches)return;
  const html=document.documentElement,root=document.createElement('div');root.id='pxc';root.setAttribute('aria-hidden','true');
  const svg=el('svg',{focusable:'false'},root);document.body.appendChild(root);html.classList.add('pxc');
  const view=build(svg),ac=new AbortController(),o={signal:ac.signal,capture:true,passive:true};
  const ids=new WeakMap();let nid=0;
  const s={x:0,y:0,w:innerWidth,h:innerHeight,press:false,down:false,card:null,chart:null,cardEl:null,chartEl:null,field:false,filled:false,calm:false,
   id:n=>{if(!ids.has(n))ids.set(n,++nid);return ids.get(n)}};
  let target=null,control=null,shown=false,has=false,canSelect=false,selecting=false,stale=false;
  const hide=()=>{if(!shown&&!html.classList.contains('pxc-on'))return;shown=false;root.style.visibility='hidden';html.classList.remove('pxc-on');view.reset()};
  const move=()=>{svg.style.transform=`translate3d(${s.x}px,${s.y}px,0)`};
  const look=()=>{const t=target&&target.closest?target:document.body;
   s.field=!!t.closest(FIELD);const hit=s.field?null:t.closest(PRESS);s.press=!!hit;
   if(hit!==control){control=hit;const c=hit&&getComputedStyle(hit);s.filled=!!c&&(c.backgroundImage!=='none'||!/^(transparent|rgba\(.*, 0\))$/.test(c.backgroundColor))}
   s.cardEl=t.closest('[data-cursor=card]');s.chartEl=t.closest('[data-cursor=chart]')};
  const paint=k=>{try{
    if(!has||selecting)return;
    html.classList.add('pxc-on');
    if(s.field){if(shown){shown=false;root.style.visibility='hidden';view.reset()}return}
    s.w=html.clientWidth;s.h=innerHeight;s.calm=PX.calm.matches;
    s.card=s.cardEl&&s.cardEl.getBoundingClientRect();s.chart=s.chartEl&&s.chartEl.getBoundingClientRect();
    move();view.draw(s,s.calm?()=>1:k);
    if(!shown){shown=true;root.style.visibility='visible'}
   }catch(e){stop();console.error('cursor',e)}};
  const still=()=>0;
  const on=(t,type,fn)=>t.addEventListener(type,fn,o);
  const at=e=>{s.x=e.clientX;s.y=e.clientY;target=e.target;has=true;look()};
  on(window,'pointermove',e=>{
   if(e.pointerType==='touch'){has=false;hide();return}
   at(e);
   if(!(e.buttons&1)){s.down=false;canSelect=false;selecting=false}
   else if(canSelect&&!selecting){const sel=getSelection();if(sel&&!sel.isCollapsed){selecting=true;hide()}}
   paint(still)});
  on(window,'pointerdown',e=>{
   if(e.pointerType==='touch'){has=false;hide();return}
   at(e);if(e.button===0){s.down=true;canSelect=!s.press&&!s.field}paint(still);PX.redraw()});
  const up=e=>{if(e.pointerType==='touch')return;s.down=false;canSelect=false;const was=selecting;selecting=false;if(was)at(e);paint(still);PX.redraw()};
  on(window,'pointerup',up);
  on(window,'pointercancel',()=>{s.down=false;has=false;hide()});
  on(window,'dragstart',()=>{s.down=false;has=false;hide()});
  on(window,'contextmenu',()=>{s.down=false;canSelect=false;paint(still)});
  const gone=()=>{has=false;s.down=false;selecting=false;hide()};
  on(html,'pointerleave',e=>{if(e.target===html)gone()});on(window,'blur',e=>{if(e.target===window)gone()});
  on(window,'scroll',()=>{stale=true;PX.redraw()});
  on(window,'resize',()=>{stale=true;PX.redraw()});
  /* the page can change under a mouse that is not moving: a card becomes ready, a control appears or is switched off */
  const again=()=>{stale=true;PX.redraw()};
  on(window,'pointerover',e=>{if(e.pointerType!=='touch')again()});
  const watch=new MutationObserver(again);watch.observe(document.body,{subtree:true,attributes:true,attributeFilter:['data-cursor','disabled']});
  const off=PX.frame(root,q=>{
   if(!has||selecting)return;
   if(stale){stale=false;target=document.elementFromPoint(s.x,s.y)||document.body;look()}
   else if(!view.moving())return;
   paint(q.ease)});
  live={ac,off:()=>{off();watch.disconnect()},root};
  /* if the mouse was just here (a switch made by click), carry on from the same spot */
  if(PX.pointer.active){s.x=PX.pointer.x;s.y=PX.pointer.y;target=document.elementFromPoint(s.x,s.y);has=true;look();paint(still)}
 };
 return{name,start,stop};
}
PX.cursors.solid=make('Solid arrow',solid);
})();
