
(()=>{'use strict';
const {ARM,POSE,blend,bar,rule,run,glide}=PODS,{clamp}=PX,root=document.getElementById('pods'),li=[...root.querySelectorAll('li')],head=root.querySelector('.head .in');
let box=[];const hot=[0,0,0];let over=-1;
const layout=(W,H)=>{const phone=W<=700,gut=PX.quarter.gutter(),inner=Math.min(1280,W-2*gut),x0=(W-inner)/2;
 if(phone){const y0=head.parentElement.offsetTop+head.offsetHeight+22,rh=(H-y0-14)/3;box=[0,1,2].map(i=>{const th=li[i].offsetHeight,h=Math.max(44,Math.min(120,rh-th-22)),y=y0+i*rh+h;Object.assign(li[i].style,{left:x0+'px',top:y+8+'px',width:inner+'px'});return{x:x0,y,w:inner,h,left:true,hit:[0,y0+i*rh,W,rh]}})}
 else{const gap=Math.min(120,W*.08),col=(inner-2*gap)/3,y=H*.67,h=Math.min(H*.36,col*1.05,340);box=[0,1,2].map(i=>{const x=x0+i*(col+gap);Object.assign(li[i].style,{left:x+'px',top:y+30+'px',width:col+'px'});return{x,y,w:col,h,hit:[x,y-h,col,h+150]}})}};
root.addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;const r=root.querySelector('.pin').getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;over=box.findIndex(({hit:[a,b,w,h]})=>x>a&&x<a+w&&y>b&&y<b+h)});root.addEventListener('pointerleave',()=>over=-1);
/* phones: the groups have to pass each other to reach their rows, so they go nearly together and the words wait */
const start=i=>.16+i*(innerWidth<=700?.05:.26),say=i=>innerWidth<=700?.62+i*.16:start(i)+.24;
/* when the ending follows, the words leave first and the pictures stay for it to pick up */
const ends=!!document.getElementById('end'),END=ends?1.8:1.36;
let turned=ARM.REST,before=null;const clock=time=>{if(!time)return ARM.REST;if(before!==null)turned+=clamp(time-before,0,.1)*(1+hot[0]*.8);before=time;return turned};
PX.pods={pieces:(W,H,time)=>{if(!box.length)layout(W,H);const arm=clock(time);return Array.from({length:63},(_,i)=>POSE[i/21|0](i%21,21,box[i/21|0],i<21?arm:time,hot[i/21|0]))},rules:(g,al)=>box.forEach((b,k)=>rule(g,k,b,al))};
run(END,layout,(g,W,H,s,time,f,on)=>{
 const here=!on||!ends||s<1.46;head.classList.toggle('now',s>.22&&here);li.forEach((l,i)=>l.classList.toggle('now',s>say(i)&&here));if(s<0)return;
 const C=on?PX.quarter.parted(W,H,time):null,arm=clock(time);
 for(let k=0;k<3;k++){hot[k]+=((over===k&&on?1:0)-hot[k])*f.ease(5);const t0=start(k);rule(g,k,box[k],glide((s-t0-.22)/.32));
  for(let i=0;i<21;i++){const p=POSE[k](i,21,box[k],k?time:arm,hot[k]);bar(g,C?blend(C[k*21+(k?i:ARM.take[i])],p,glide((s-t0-i*.006)/.42)):p)}}});
})();
