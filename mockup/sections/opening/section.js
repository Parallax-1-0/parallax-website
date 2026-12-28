(()=>{'use strict';
const root=document.getElementById('opening');if(!root)return;
const $=s=>root.querySelector(s),pin=$('.pin'),one=$('.one'),cv=$('canvas'),words=$('.words'),row=$('.row'),cap=$('.cap'),cue=$('.cue'),say=$('.say'),text=$('.text'),h1=$('h1'),fitEl=$('.fit'),own=$('.own'),white=$('.white'),solid=$('.bigmark'),[front,back]=solid.children;
const [edgeL,edgeR]=root.querySelectorAll('.marks i'),[noise,signal]=root.querySelectorAll('.marks span');
const {clamp,mix,step,MARK}=PX,TAU=Math.PI*2;
const gl=cv.getContext('webgl2',{alpha:true,antialias:false});if(!gl)return;
/* the canvas lies over the violet screen, so the logo can cross its edge */
pin.append(cv);

/* The story, in hundredths of a screen of scrolling. Everything below is read from the scroll position alone,
   so scrolling back up plays it backwards. The two lengths, for wide and for narrow
   screens, must match the 500vh and 472vh heights in the CSS. Each stage lasts several clicks of a mouse wheel:
   shorter than about 0.5 screens and it jumps instead of moving. */
const LEN=[400,372],T={loosen:[0,40],apart:[2,100],win:[84,124],rest:[104,176],open:[168,226],squeeze:[222,290],rise:[268,338],words:[280,304],wordsTall:[256,280],violet:[318,386],violetTall:[262,356]};
const at=(v,[a,b])=>clamp((v-a)/(b-a)),ease=(v,k)=>step(0,1,at(v,k));
/* like ease, but steady through the middle half, so the fastest moment is slower */
const even=(v,k)=>{const x=at(v,k),r=.25,m=1/(1-r);return x<r?m*x*x/(2*r):x>1-r?1-m*(1-x)*(1-x)/(2*r):m*(x-r/2)};

const VS=`#version 300 es
precision highp float;
in vec4 a;      /* u: place along the market, n: noise, s: a random number, piece of the logo (1 front, -1 back) */
in vec2 g;      /* place in the logo, in logo heights */
in vec4 c;      /* logo color, and its strength when white */
uniform vec2 res,spread,tilt,touch;uniform float dpr,sway,time,apart,squeeze,rise,level,loosen,loose,reach,pack;
uniform vec3 win,band,logo0,logo1;
out vec4 vc;
const float TAU=6.28318530718;
float wave(float u){return .070*sin(TAU*(1.55*u+.012*sway))+.036*sin(TAU*(3.7*u-.010*sway)+1.)+.012*sin(TAU*(7.9*u+.008*sway));}
/* starts and stops with no jolt in speed or in acceleration */
float glide(float t){t=clamp(t,0.,1.);return t*t*t*(t*(t*6.-15.)+10.);}
float ln(float u){return band.x+band.y*wave(u);}
void main(){
 float u=a.x,n=a.y,s=a.z,r1=fract(s*91.7),r2=fract(s*37.3),r3=fract(s*13.1);
 vec2 deep=tilt*a.w;
 /* 1. the logo, loosened a little near the pointer */
 vec2 P=logo0.xy+(g+deep)*logo0.z;
 float near=1.-smoothstep(0.,1.,distance(P,touch)/reach);near*=near*loose;
 float turn=TAU*r1+time*(.35+.5*r2)*(r3<.5?1.:-1.);
 P+=vec2(cos(turn),sin(turn))*near*reach*(.08+.85*r2*r2);
 P+=vec2(sin(time*1.3+s*80.),cos(time*1.1+s*130.))*.35;
 /* the first touch of scroll shakes every point a little, and some of them a lot */
 P+=vec2(cos(TAU*r1),sin(TAU*r1))*loosen*logo0.z*(.004+.085*r2*r2*r2*r2);
 /* 2. it comes apart: down to the height of the market first, then out along it */
 float far=clamp(abs(u*res.x-P.x)/(.75*res.x),0.,1.);
 /* neighbors leave together, so it opens like cloth and not like static */
 float f=clamp(apart*1.42-.42*(.16*r3+.56*(1.-far)+.28*(g.y+.5)),0.,1.);
 float yk=glide(f/.94),xk=glide((f-.03)/.97);
 float x=mix(P.x,u*res.x,xk);
 float w=win.z>.5?smoothstep(win.x,win.x+win.z,x)*(1.-smoothstep(win.y-win.z,win.y,x)):0.;
 float off=n*(.55+.45*abs(sin(5.*u+.7)))*(n<0.?spread.x:spread.y)+.0015*sin(time*1.7+s*90.);
 float grain=(r1-.5)*2.2;
 float y=mix(P.y,(ln(x/res.x)+off*(1.-w*.99))*res.y+grain*w,yk)+pow(sin(f*3.14159),2.)*(r2-.5)*.07*res.y;
 P=vec2(x,y);
 float lg=1.-glide(f);
 vec3 violet=vec3(.620,.541,.922),pale=vec3(.949,.922,1.);
 vec3 col=mix(mix(violet,pale,w),mix(c.rgb,violet,near*.7),lg);
 float al=mix(mix(.85,1.,w),1.,lg);
 /* 3. the clean line draws in to the width of the logo and pours out the logo's foot below it,
    then rises and leaves the rest behind. It never drops. */
 if(squeeze>0.){
  vec2 G=logo1.xy+(g+deep)*logo1.z;
  float halfW=.3445*logo1.z,xl=mix(0.,logo1.x-halfW,squeeze),xr=mix(res.x,logo1.x+halfW,squeeze);
  float xs=mix(u*res.x,G.x,squeeze),amp=band.y*mix(1.,.34,squeeze)*res.y,dip=.125*amp;
  float base=mix(mix(band.x*res.y,logo1.y+.32*logo1.z,squeeze),logo1.y-.5*logo1.z-dip-6.,rise);
  float yl=base+amp*wave((xs-xl)/(xr-xl))+grain;
  float pour=smoothstep(0.,1.,(squeeze-.25)/.75*1.5-.5*r2),fall=max(G.y-yl,0.)*pour;
  float left=smoothstep(0.,26.,fall);
  P=vec2(xs,yl+fall);
  col=mix(pale,c.rgb,left);al=1.;lg=left;
 }
 /* 4. below the violet edge the points turn white and settle into the solid logo that the page shows there */
 float below=P.y-level;
 col=mix(col,vec3(1.),smoothstep(-1.,1.,below));al*=1.-smoothstep(6.,84.,below);
 gl_Position=vec4(P.x/res.x*2.-1.,1.-P.y/res.y*2.,0,1);
 gl_PointSize=(1.5+2.*s*s)*mix(clamp(res.y/900.,1.,1.3),1.2*clamp((squeeze>0.?logo1.z:logo0.z)*pack,.6,1.4),lg)*dpr;
 vc=vec4(col,al);
}`;
const FS=`#version 300 es
precision mediump float;in vec4 vc;out vec4 o;void main(){float d=length(gl_PointCoord-.5);float al=vc.a*smoothstep(.5,.32,d);if(al<.01)discard;o=vec4(vc.rgb,al);}`;

const pr=gl.createProgram();
for(const [type,src] of [[gl.VERTEX_SHADER,VS],[gl.FRAGMENT_SHADER,FS]]){const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);
 if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)){console.error(gl.getShaderInfoLog(sh));return}gl.attachShader(pr,sh)}
gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS)){console.error(gl.getProgramInfoLog(pr));return}

/* points: an even scatter over the logo's faces. Left to right order is the same in the logo and in the market,
   so the logo is pulled open into prices and nothing has to cross over. The small jitter keeps the scatter from
   lining up into stripes. */
const N=PX.small()?14000:21000,R=PX.seeded(11),pts=[];
const faces=MARK.map(([q,col],i)=>({p:q.split(' ').map(k=>k.split(',').map(Number)),c:[1,3,5].map(j=>parseInt(col.slice(j,j+2),16)/255),w:[.55,.55,.8,.8,1,.42,.68,.96][i],d:i<5?1:-1}));
const inside=(P,x,y)=>{let r=false;for(let i=0,j=P.length-1;i<P.length;j=i++){const [a,b]=P[i],[c,d]=P[j];if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)r=!r}return r};
const gauss=()=>Math.sqrt(-2*Math.log(1-R()))*Math.cos(TAU*R());
for(let i=0,h=0;i<N;i++){let x,y,f;do{h++;x=22+((h*.7548776662)%1)*62+(R()-.5)*.34;y=2+((h*.5698402909)%1)*90+(R()-.5)*.34;f=null;for(let k=faces.length-1;k>=0;k--)if(inside(faces[k].p,x,y)){f=faces[k];break}}while(!f);
 pts.push({x,y,f,o:x+(R()-.5)*16})}
pts.sort((a,b)=>a.o-b.o);
const data=new Float32Array(N*10);
pts.forEach(({x,y,f},i)=>data.set([(i+R())/N*1.01-.005,clamp(gauss()/2.6,-1,1),R(),f.d,(x-53)/90,(y-47)/90,...f.c,f.w],i*10));
gl.useProgram(pr);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
let pos=0;for(const [name,size] of [['a',4],['g',2],['c',4]]){const l=gl.getAttribLocation(pr,name);gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,size,gl.FLOAT,false,40,pos);pos+=size*4}
gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
const loc={},U=(n,...v)=>{const l=loc[n]??=gl.getUniformLocation(pr,n);gl['uniform'+v.length+'f'](l,...v)};

let lost=false,geo=null,key='';
const styled=[words,cap,cue,say,own,white,text,solid];
const mode=()=>{const on=!lost&&!PX.calm.matches&&innerHeight>=560;
 root.classList.toggle('gl',!lost);root.classList.toggle('on',on);root.classList.toggle('calm',!lost&&PX.calm.matches);(on?pin:one).append(cv);
 if(!on){root.classList.remove('lit');for(const el of styled)el.removeAttribute('style');for(const g of [front,back])g.removeAttribute('transform')}
 key='';PX.redraw()};
mode();PX.calm.addEventListener('change',mode);addEventListener('resize',mode);
cv.addEventListener('webglcontextlost',()=>{lost=true;mode()});
if(document.fonts)document.fonts.ready.then(()=>{key='';PX.redraw()});

/* where things sit: the logo and the market both go below the words, whatever size those are */
const layout=(W,H,on)=>{
 h1.style.fontSize='';
 if(W>900&&(on||PX.calm.matches&&innerHeight>=560)){const size=parseFloat(getComputedStyle(h1).fontSize);h1.style.fontSize=Math.min(128,size*words.clientWidth/(fitEl.offsetWidth-.075*size))+'px'}
 const wide=W>900,phone=W<=600,end=words.offsetTop+words.offsetHeight,calm=PX.calm.matches,tall=calm&&innerHeight>=560,F=tall?H/1.6:H,foot=F-(on?(wide?40:84):52);
 let top=end+30,bot=Math.min(tall?H:.925*H,cap.offsetTop-20);top=tall?F+24:Math.min(Math.max(top,on?.44*H:0),bot-.2*H);
 /* a: wave height, up/down: how far noise reaches */
 const span=(bot-top-26)/H,g=phone?{a:.75,up:.12,down:.12,k:.5,full:.417}:{a:1,up:.12,down:.135,k:.4828,full:.493};
 const s=Math.min(1,span/g.full),c=(top+26+bot)/2/H+(g.k-.5)*span;
 const short=!on&&!tall,vh=innerHeight,t0=wide?h1.offsetTop+words.offsetTop+h1.offsetHeight+38:end+26,h0=Math.min(foot-t0,.68*F,W*1.1),x0=W*(wide?.74:.5);
 const sayTop=text.offsetTop,h2=wide?.64*H:Math.min(.4*H,sayTop-96-56);
 geo={c,a:g.a*s,up:g.up*s,down:g.down*s,top,bot,half:W*(phone?.27:.13),wide,
  logo0:short?[W*.81,100+(vh-124)/2,Math.min(vh-124,W*.42)]:[x0,wide?t0+h0/2:(t0+foot)/2,h0],logo1:wide?[W*.74,.52*H,h2]:[W*.5,96+(sayTop-96)/2+4,h2],sayTop,
  brand:own.getBoundingClientRect().top-one.getBoundingClientRect().top,brandH:own.offsetHeight};
 if(on)solid.style.cssText=`left:${geo.logo1[0]}px;top:${geo.logo1[1]}px;bottom:auto;height:${h2}px;translate:-50% -50%`};

/* touch: a sideways drag or a tap moves the window (and loosens the logo). Up and down stays ordinary scrolling */
const finger={x:0,y:0,x0:0,y0:0,down:false,drag:false,until:0},put=(e,ms)=>{finger.x=e.clientX;finger.y=e.clientY;finger.until=performance.now()+ms};
const onTouch=(type,fn)=>pin.addEventListener(type,e=>{if(e.pointerType==='touch'&&!e.target.closest('a'))fn(e)},{passive:true});
onTouch('pointerdown',e=>{finger.x0=e.clientX;finger.y0=e.clientY;finger.down=true;finger.drag=false});
onTouch('pointermove',e=>{if(!finger.down)return;const dx=Math.abs(e.clientX-finger.x0);if(dx>8&&dx>Math.abs(e.clientY-finger.y0))finger.drag=true;if(finger.drag)put(e,3000)});
onTouch('pointerup',e=>{if(finger.drag||Math.hypot(e.clientX-finger.x0,e.clientY-finger.y0)<8)put(e,3000);finger.down=finger.drag=false});
onTouch('pointercancel',()=>{finger.down=finger.drag=false;finger.until=0});

let hand=0,hx=null,touched=0,tx=0,ty=0,tilt=[0,0],seen=null,shown='';
PX.frame(root,f=>{if(lost)return;
 const W=one.clientWidth,H=one.clientHeight,dpr=f.dpr,calm=f.calm,on=root.classList.contains('on'),k=W+'x'+H;
 if(k!==key){key=k;layout(W,H,on)}
 const box=one.getBoundingClientRect(),time=calm?0:f.t;
 /* how far the story has gone. Unpinned, it runs until the market has reached the top of the screen */
 const v=calm?0:on?f.p*LEN[geo.wide?0:1]:118*clamp(-box.top/(geo.top-10));

 const M=PX.pointer,byTouch=performance.now()<finger.until,P=byTouch?finger:M,px=P.x-box.left,py=P.y-box.top,live=!calm&&(byTouch||M.active)&&py>96&&py<H&&P.y>0;
 /* loosened points: around the pointer, or a small spot wandering over the logo by itself */
 const [lx,ly,lh]=geo.logo0,ax=lx+lh*.3*Math.sin(time*.31+.9),ay=ly-lh*.36*Math.cos(time*.23);
 if(!seen){seen=1;tx=ax;ty=ay}
 touched+=((live?1:0)-touched)*f.ease(3);tx+=((live?px:ax)-tx)*f.ease(live?9:2);ty+=((live?py:ay)-ty)*f.ease(live?9:2);
 tilt=[tilt[0]+((live?(P.x/innerWidth*2-1)*.012:0)-tilt[0])*f.ease(4),tilt[1]+((live?(P.y/innerHeight*2-1)*.005:0)-tilt[1])*f.ease(4)];

 /* the window: it crosses the market as you scroll, or goes where the pointer is */
 const half0=geo.half,lo=Math.min(half0+(W>600?24:0),W/2),hi=W-lo,open=calm?0:even(v,T.open),come=calm?1:ease(v,T.win),past=half0*.45+40;
 const auto=calm?.62*W:clamp(W*mix(.30,.68,ease(v,T.rest))+.012*W*Math.sin(time*.6),lo,hi);
 if(hx==null)hx=auto;
 hx+=((live?clamp(px,lo,hi):auto)-hx)*f.ease(live?7:2.2);hand=clamp(hand+(live?1:-1)*f.dt/.7);
 const cx=mix(auto,hx,step(0,1,hand)),half=half0*come;
 const L=mix(cx-half,-past,open),Rr=mix(cx+half,W+past,open),soft=mix(half,half0,open)*.42;
 const mt=geo.top,mh=geo.bot-mt+8,mo=come*(1-step(.5,1,open));
 for(const [el,x] of [[edgeL,L],[edgeR,Rr]]){el.style.opacity=.75*mo;el.style.height=mh.toFixed(1)+'px';el.style.transform=`translate(${x.toFixed(1)}px,${mt.toFixed(1)}px)`}
 const gut=words.offsetLeft+parseFloat(getComputedStyle(words).paddingLeft),so=step(.5,1,come)*(1-step(.5,1,open));
 signal.style.opacity=so;signal.style.transform=`translate(${Math.max(gut,L+14).toFixed(1)}px,${(mt+3).toFixed(1)}px)`;
 noise.style.opacity=so*step(gut+44,gut+66,L)*(1-step(0,.6,open));noise.style.transform=`translate(${(L-14-noise.offsetWidth).toFixed(1)}px,${(mt+3).toFixed(1)}px)`;

 /* violet: one straight level that comes up from the foot of the screen and brings the statement with it */
 const level=on?mix(H+4,-4,even(v,geo.wide?T.violet:T.violetTall)):H+99;
 if(on){
  say.style.clipPath=`inset(${clamp(level,0,H).toFixed(1)}px 0 0 0)`;
  /* the statement rides up just under the edge and eases to a stop at its place, so the edge never cuts a letter */
  const d=(level+36-geo.sayTop)/26;text.style.transform=`translateY(${(26*(d>20?d:Math.log1p(Math.exp(d)))).toFixed(1)}px)`;
  front.setAttribute('transform',`translate(${(tilt[0]*90).toFixed(2)} ${(tilt[1]*90).toFixed(2)})`);back.setAttribute('transform',`translate(${(-tilt[0]*90).toFixed(2)} ${(-tilt[1]*90).toFixed(2)})`);
  const cut=clamp(level-geo.brand,0,geo.brandH).toFixed(1);
  white.style.clipPath=`inset(${cut}px 0 0 0)`;own.style.clipPath=`inset(0 0 ${(geo.brandH-cut).toFixed(1)}px 0)`;
  root.classList.toggle('lit',level<48);
  const go=ease(v,geo.wide?T.words:T.wordsTall);words.style.opacity=1-go;words.style.transform=`translateY(${(-18*go).toFixed(1)}px)`;words.style.visibility=go>=1?'hidden':'';
  cue.style.opacity=1-ease(v,[5,20]);cap.style.opacity=ease(v,[76,90])*(1-ease(v,[222,240]));
 }

 PX.fit(cv,dpr);gl.viewport(0,0,cv.width,cv.height);
 gl.disable(gl.SCISSOR_TEST);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
 /* nothing is ever drawn in the header's 96px */
 gl.enable(gl.SCISSOR_TEST);gl.scissor(0,0,cv.width,Math.max(0,cv.height-Math.round(96*dpr)));
 U('res',W,H);U('dpr',dpr);U('sway',2.6*Math.sin(time*.25));U('time',time);
 const lo1=at(v,T.loosen);U('loosen',Math.sin(lo1*Math.PI/2));U('apart',at(v,T.apart));U('squeeze',even(v,T.squeeze));U('rise',even(v,T.rise));U('level',level);
 U('touch',tx,ty);U('loose',mix(.42,1,touched));U('reach',lh*mix(.2,.3,touched));U('tilt',...tilt);U('pack',Math.sqrt(21000/N)/560);
 U('win',L,Rr,come>0?Math.max(soft,.6):0);U('band',geo.c,geo.a,0);U('spread',geo.up,geo.down);U('logo0',...geo.logo0);U('logo1',...geo.logo1);
 gl.drawArrays(gl.POINTS,0,N);
 /* reduced motion: the logo stands in the first screen and the market is a second still below it */
 if(calm){U('apart',1);U('loosen',0);gl.drawArrays(gl.POINTS,0,N)}});
})();
