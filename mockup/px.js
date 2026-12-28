/* Shared helpers. One animation loop for the whole page. */
(()=>{'use strict';
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),mix=(a,b,t)=>a+(b-a)*t,step=(a,b,v)=>{const t=clamp((v-a)/(b-a));return t*t*(3-2*t)};
const mq=matchMedia('(prefers-reduced-motion: reduce)'),calm={get matches(){return mq.matches||!!window.__calm},addEventListener:(...a)=>mq.addEventListener(...a)};
/* pointer: viewport px, plus nx,ny from -1 to 1 (ny up). active is false on touch and after 7s of stillness. */
const pointer={x:innerWidth/2,y:innerHeight/2,nx:0,ny:0,last:-1e9,down:false,get active(){return performance.now()-this.last<7000}};
addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;pointer.x=e.clientX;pointer.y=e.clientY;pointer.nx=e.clientX/innerWidth*2-1;pointer.ny=1-e.clientY/innerHeight*2;pointer.last=performance.now()},{passive:true});
addEventListener('pointerdown',()=>pointer.down=true,{passive:true});addEventListener('pointerup',()=>pointer.down=false,{passive:true});
document.documentElement.addEventListener('pointerleave',()=>pointer.last=-1e9);
/* PX.frame(el, fn): fn runs each frame while el is on screen (only on scroll/resize when motion is reduced).
   fn gets {t: seconds since first shown, dt, p: 0-1 progress through a tall pinned element (0 when its top meets the
   top of the screen, 1 when its bottom meets the bottom), w, h, dpr, calm, ease(k): share to move toward a target
   this frame, independent of frame rate}. Returns a function that stops it. */
/* PX.lag: how many px the drawings trail the real scroll position. A mouse wheel moves the page in jumps of about 100px;
   this spring (critically damped, so it never overshoots) turns them into one continuous glide. The page itself always
   scrolls normally. Off for touch, where scrolling is already continuous, and for jumps longer than a screen or so. */
const touchOnly=matchMedia('(pointer: coarse)');let soft=null,speed=0,lag=0;
const glideTo=dt=>{const y=scrollY;if(soft===null||calm.matches||touchOnly.matches||Math.abs(y-soft)>innerHeight*1.4){soft=y;speed=0;lag=0;return}
 const w=11,x=soft-y,e=Math.exp(-w*dt),k=(speed+w*x)*dt;soft=y+(x+k)*e;speed=(speed-w*k)*e;if(Math.abs(soft-y)<.08&&Math.abs(speed)<2){soft=y;speed=0}lag=y-soft};
const list=new Set();let dirty=true,prev=0;const ms=[];
const frame=(el,fn)=>{const o={el,fn,t0:null};list.add(o);dirty=true;return()=>list.delete(o)};
const loop=now=>{requestAnimationFrame(loop);const still=calm.matches,dt=Math.min(.1,(now-prev)/1000);prev=now;if(still&&!dirty)return;dirty=false;const s=performance.now();glideTo(dt);
 for(const o of list){const r=o.el.getBoundingClientRect();if(r.bottom<-50||r.top>innerHeight+50)continue;o.t0??=now;const span=r.height-innerHeight;
  try{o.fn({t:(now-o.t0)/1000,dt,p:span>1?clamp(-(r.top+lag)/span):clamp((innerHeight-r.top-lag)/(innerHeight+r.height)),lag,w:innerWidth,h:innerHeight,dpr:Math.min(devicePixelRatio||1,2),calm:still,ease:k=>still?1:1-Math.exp(-dt*k)})}catch(e){list.delete(o);console.error('PX.frame',e)}}
 ms.push(performance.now()-s);if(ms.length>400)ms.shift()};
requestAnimationFrame(loop);for(const e of ['scroll','resize'])addEventListener(e,()=>dirty=true,{passive:true});calm.addEventListener('change',()=>dirty=true);if(document.fonts)document.fonts.ready.then(()=>dirty=true);
/* PX.fit(canvas, dpr): match the canvas to its CSS size; true when it changed */
const fit=(cv,dpr)=>{const w=Math.round(cv.clientWidth*dpr),h=Math.round(cv.clientHeight*dpr);if(cv.width===w&&cv.height===h)return false;cv.width=w;cv.height=h;return true};
/* the logo as flat shapes [polygon, color] in a 22..84 by 2..92 box; first five shapes are the front piece */
const MARK=[['34,28 34,80 40,74 40,22','#7659dd'],['70,80 70,92 76,86 76,74','#7659dd'],['22,28 34,28 40,22 28,22','#efe9ff'],['34,80 70,80 76,74 40,74','#e2d9ff'],['22,28 34,28 34,80 70,80 70,92 22,92','#bba7ff'],['78,8 78,72 84,66 84,2','#5a3fc4'],['30,8 78,8 84,2 36,2','#cbbbff'],['30,8 78,8 78,72 66,72 66,20 30,20','#8b6ff2']];
/* repeatable random numbers, so made-up data looks the same on every visit */
const seeded=a=>()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
window.PX={clamp,mix,step,calm,pointer,frame,fit,MARK,seeded,small:()=>innerWidth<=860,ms,cursors:{},redraw:()=>dirty=true};
document.addEventListener('click',e=>{const a=e.target.closest('a[href^="#"]');if(!a)return;const t=document.querySelector(a.getAttribute('href'));if(!t)return;e.preventDefault();t.scrollIntoView({behavior:calm.matches?'auto':'smooth'})});
})();
