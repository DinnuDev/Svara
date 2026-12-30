/* ==================================================================
   7. TIMELINE: one canvas, drawn for the visible time range only
   ================================================================== */
const TL = {
  RUL:28, GH:22, hits:[],
  el:()=>$('#tl'), sc:()=>$('#tlScroll'),
  heads(){return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--heads'))||236},
  shown(t){return t.vis!==false&&(S.ui.view==='all'||t.kind==='video'||t.kind==='dialogue'||t.kind==='dub'||(t.kind==='orig'&&!P().analyzed))},
  rows(){const p=P(),out=[];let y=this.RUL;if(S.ui.view!=='all'){p.tracks.filter(t=>this.shown(t)).forEach(t=>{const h=Math.round(t.h*S.ui.vz);out.push({t,y,h});y+=h});out.total=y;return out}const gs=[...new Set(p.tracks.map(t=>t.group))];gs.forEach(g=>{out.push({g,y,h:this.GH});y+=this.GH;if(p.collapsed[g])return;p.tracks.filter(t=>t.group===g&&t.vis!==false).forEach(t=>{const h=Math.round(t.h*S.ui.vz);out.push({t,y,h});y+=h})});out.total=y;return out},
  view(){const s=this.sc();return {x:s.scrollLeft,y:s.scrollTop,w:Math.max(50,s.clientWidth-this.heads()),h:s.clientHeight}},
  layout(){const p=P();if(!p)return;const r=this.rows(),v=this.view(),W=Math.max(ix().dur*S.ui.pps+260,v.w);$('#tlInner').style.width=this.heads()+W+'px';$('#tlInner').style.height=Math.max(r.total+30,v.h)+'px'},
  draw(){if(this.q||S.page!=='studio'||U.lower!=='timeline')return;this.q=requestAnimationFrame(()=>{this.q=0;this.paint()})},
  paint(){
    const p=P();if(!p)return;const c=this.el(),v=this.view(),d=Math.min(2,devicePixelRatio||1),pps=S.ui.pps,rows=this.rows();
    if(c.width!==(v.w*d|0)||c.height!==(v.h*d|0)){c.width=v.w*d;c.height=v.h*d;c.style.width=v.w+'px';c.style.height=v.h+'px'}
    const g=this.g=c.getContext('2d');g.setTransform(d,0,0,d,0,0);g.fillStyle='#15171a';g.fillRect(0,0,v.w,v.h);
    const t0=v.x/pps,t1=(v.x+v.w)/pps,X=t=>t*pps-v.x;this.F=getComputedStyle(document.body).fontFamily;
    const fps=p.fps||24,steps=[1/fps,5/fps,.5,1,2,5,10,15,30,60,120,300,600,1200],st=steps.find(s=>s*pps>=92)||1800,sub=st/(st===2||st===1?4:5);
    // lane backgrounds and grid
    for(const r of rows){const y=r.y-v.y;if(y>v.h||y+r.h<0)continue;g.fillStyle=r.g?'#1d2024':r.t.id===U.track?'#1f262c':r.t.kind==='dub'?'#1a1922':'#181b1e';g.fillRect(0,y,v.w,r.h-1)}
    g.fillStyle='#ffffff08';for(let t=Math.floor(t0/st)*st;t<=t1;t+=st)g.fillRect(Math.round(X(t)),this.RUL,1,v.h);
    // the selected line's original slot, carried down through every language
    const sl=U.line&&LN(U.line),sc=sl&&srcClip(sl);if(sc){g.fillStyle='#45b3dc14';g.fillRect(X(sc.start),this.RUL,sc.dur*pps,v.h);g.fillStyle='#45b3dc66';g.fillRect(Math.round(X(sc.start)),this.RUL,1,v.h);g.fillRect(Math.round(X(sc.start+sc.dur)),this.RUL,1,v.h)}
    this.hits=[];
    for(const r of rows){if(r.g)continue;const y=r.y-v.y;if(y>v.h||y+r.h<this.RUL)continue;
      g.save();g.beginPath();g.rect(0,Math.max(this.RUL,y),v.w,r.h);g.clip();if(!audible(p,r.t)&&r.t.kind!=='video')g.globalAlpha=.5;
      const a=ix().by.get(r.t.id)||[];
      if(r.t.kind==='dub')this.ghosts(p,r,y,t0,t1,X);
      // clips are sorted by start: jump near the window instead of walking the film
      let i=0;if(a.length>60){let lo=0,hi=a.length;while(lo<hi){const m=lo+hi>>1;if(a[m].start<t0-400)lo=m+1;else hi=m}i=lo}
      for(;i<a.length;i++){const k=a[i];if(k.start>t1)break;if(k.start+k.dur<t0)continue;this.clip(p,r,k,y+2,r.h-5,X,v)}
      // crossfades
      for(let j=1;j<a.length;j++){const A=a[j-1],B=a[j];if(B.start>t1)break;const o=A.start+A.dur-B.start;if(o>.02&&B.start<t1&&B.start+o>t0){const x=X(B.start),w=o*pps;g.strokeStyle='#ffffffb0';g.lineWidth=1;g.beginPath();g.moveTo(x,y+r.h-4);g.lineTo(x+w,y+3);g.moveTo(x,y+3);g.lineTo(x+w,y+r.h-4);g.stroke()}}
      g.restore()}
    if(!p.clips.length){g.fillStyle='#a3acb5';g.font='500 14px '+this.F;g.textAlign='center';g.fillText('Drop a video here, or choose Import media',v.w/2,v.h/2);g.textAlign='left'}
    // ruler
    g.fillStyle='#22262b';g.fillRect(0,0,v.w,this.RUL);g.fillStyle='#0d0f11';g.fillRect(0,this.RUL-1,v.w,1);g.font='500 12px '+getComputedStyle(document.documentElement).getPropertyValue('--cond');
    for(let t=Math.floor(t0/st)*st;t<=t1+st;t+=st){const x=Math.round(X(t));g.fillStyle='#6b7580';g.fillRect(x,14,1,13);for(let s=1;s<st/sub-.01;s++)g.fillRect(Math.round(X(t+s*sub)),21,1,6);g.fillStyle='#a3acb5';g.fillText(st>=1?tc(t,fps).slice(0,8).replace(/^00:/,''):tc(t,fps).slice(3),x+4,13)}
    if(this.snapX!=null){g.fillStyle='#ffd35c';g.fillRect(Math.round(X(this.snapX)),0,1,v.h)}
    if(this.bladeX!=null&&U.tool==='blade'){g.fillStyle='#fff9';g.fillRect(this.bladeX,this.RUL,1,v.h)}
    $('#ph').style.height=v.h+'px';this.head();this.mini();
  },
  // Lines without a voice in this language are shown as open slots, so gaps in the dub are visible
  ghosts(p,r,y,t0,t1,X){const g=this.g,o=ix().order,lang=r.t.lang,pps=S.ui.pps;let lo=0,hi=o.length;while(lo<hi){const m=lo+hi>>1;if(srcClip(o[m]).start<t0-30)lo=m+1;else hi=m}
    for(let i=lo;i<o.length;i++){const l=o[i],s=srcClip(l);if(s.start>t1)break;if(ix().dub.has(l.id+lang)||s.start+s.dur<t0)continue;const x=X(s.start),w=s.dur*pps,st=stateOf(l,lang),sel=U.line===l.id&&p.lang===lang;g.strokeStyle=sel?'#e9defe':st==='busy'?'#45b3dc':'#6f5ba6';g.lineWidth=sel?2:1;g.setLineDash(st==='text'?[]:[4,3]);if(w>3){g.strokeRect(x+1,y+4,w-2,r.h-10)}else{g.fillStyle='#6f5ba6';g.fillRect(x,y+4,Math.max(1,w),r.h-10)}g.setLineDash([]);
      this.hits.push({x,y,w,h:r.h,line:l.id,lang,t:r.t,ghost:1});if(w>26){g.save();g.beginPath();g.rect(x+4,y,w-8,r.h);g.clip();g.fillStyle=st==='text'?'#cbbdf3':'#918aa6';g.font='500 12px '+this.F;if(st==='text'||w>92)g.fillText(st==='busy'?'Working…':st==='text'?l.tr[lang].text:'Not translated',x+6,y+r.h/2+3);g.restore()}}},
  clip(p,r,k,y,h,X,v){
    const g=this.g,pps=S.ui.pps,x=X(k.start),w=Math.max(1.5,k.dur*pps),t=r.t,sel=U.sel.includes(k.id),l=k.line&&LN(k.line),x0=Math.max(0,x),x1=Math.min(v.w,x+w);
    let col=t.color;if(t.kind==='dialogue'&&l)col=p.speakers.find(s=>s.id===l.spk)?.color||col;
    const bg={video:'#24313d',orig:'#2a3036',dialogue:mixHex(col,'#1b1e22',.27),dub:t.color===TRACK_DEF.dub.color?'#3a2f59':mixHex(t.color,'#1b1e22',.35)}[t.kind]||mixHex(t.color,'#1b1e22',.26);
    this.hits.push({x,y,w,h,id:k.id,line:k.line,lang:t.lang,t,k});
    if(w<5&&t.kind!=='video'){g.fillStyle=t.kind==='dub'?'#a986f0':col;g.fillRect(x0,y+h*.18,Math.max(1,x1-x0-.4),h*.64);if(sel){g.fillStyle='#fff';g.fillRect(x0-1,y,3,h)}return}
    g.fillStyle=bg;g.fillRect(x0,y,x1-x0,h);
    const label=l?(t.kind==='dub'?(l.tr[t.lang]?.takes.find(z=>z.id===k.take)?.text||''):l.text):k.label||'',lh=w>30&&h>26?17:0;
    if(t.kind==='video')this.thumbs(p,k,x,y+lh,w,h-lh,v);
    else if(w>4){const mid=y+lh+(h-lh)/2,amp=(h-lh)/2-1,pk=t.kind==='orig'?U.peaks[p.id]:null,kd=kindOf(t),vol=db2g(k.gain);g.fillStyle={orig:'#97a5b3',dub:'#bda2f7',music:'#7fbcad',sfx:'#d0a470',ambient:'#848f99'}[t.kind]||mixHex(col,'#ffffff',.85);
      if(t.kind==='orig'&&!pk?.a){g.globalAlpha*=.6;g.fillRect(x0,mid,x1-x0,1);g.globalAlpha=audible(p,t)?1:.5}
      else{const st=w>v.w/3?1:1;for(let px=Math.floor(x0);px<x1;px+=st){const a=(px-x)/pps,b=(px+st-x)/pps;let e=0;if(pk){const m=pps<6?pk.m:pk.a,rt=pps<6?pk.rate/16:pk.rate;for(let i=(a+k.in)*rt|0,z=Math.max(i+1,(b+k.in)*rt|0);i<z;i++)if(m[i]>e)e=m[i]}else e=envAt(kd,k.seed||5,a+k.in,k.dur+k.in);
        if(k.fi&&a<k.fi)e*=a/k.fi;if(k.fo&&a>k.dur-k.fo)e*=Math.max(0,(k.dur-a)/k.fo);const q=Math.max(.5,Math.min(1,e*vol)*amp);g.fillRect(px,mid-q,st,q*2)}}}
    // time past the original slot
    if(t.kind==='dub'&&l){const s=srcClip(l),end=s?s.start+s.dur:0;if(s&&k.start+k.dur>end+.08&&w>6){const f=fitOf(l,k.start+k.dur-s.start);g.fillStyle=f.k==='bad'?'#ea6a63':'#e6a04a';const ox=Math.max(x,X(end));g.globalAlpha*=.28;g.fillRect(ox,y,x+w-ox,h);g.globalAlpha=audible(p,t)?1:.5;g.fillRect(ox,y+h-3,x+w-ox,3)}if(stateOf(l,t.lang)==='stale'){g.fillStyle='#e6a04a';g.beginPath();g.arc(x+w-8,y+8,3.5,0,7);g.fill()}}
    if(lh){g.fillStyle='#0007';g.fillRect(x0,y,x1-x0,lh);if(l){const s=p.speakers.find(z=>z.id===l.spk);g.fillStyle=s?.color||'#888';g.fillRect(x,y,3,h)}g.save();g.beginPath();g.rect(x0+3,y,x1-x0-6,lh);g.clip();g.fillStyle='#eef1f3';g.font='500 12px '+this.F;g.fillText(label,x0+8,y+13);g.restore()}
    if(k.fi||k.fo){g.strokeStyle='#ffffff80';g.lineWidth=1;g.beginPath();if(k.fi*pps>3){g.moveTo(x,y+h);g.lineTo(x+k.fi*pps,y+lh)}if(k.fo*pps>3){g.moveTo(x+w,y+h);g.lineTo(x+w-k.fo*pps,y+lh)}g.stroke()}
    g.lineWidth=1;g.strokeStyle='#0009';g.strokeRect(x+.5,y+.5,w-1,h-1);
    if(sel||(l&&U.line===l.id&&(t.kind==='dialogue'||p.lang===t.lang))){g.strokeStyle=sel?'#eaf7fd':'#45b3dc';g.lineWidth=sel?2:1.5;g.strokeRect(x+1,y+1,w-2,h-2);if(sel&&w>30&&t.kind!=='video'){g.fillStyle='#eaf7fd';for(const fx of [x+Math.max(4,k.fi*pps),x+w-Math.max(4,k.fo*pps)]){g.beginPath();g.arc(fx,y+lh+4,3.5,0,7);g.fill()}}}
  },
  thumbs(p,k,x,y,w,h,v){const g=this.g,tw=Math.round(h*16/9);if(tw<8)return;const pps=S.ui.pps,sc=p.media.find(m=>m.id===k.asset)?.scene||p.scene;for(let i=Math.max(0,Math.floor(-x/tw));i*tw<w&&x+i*tw<v.w;i++){const t=(i+.5)*tw/pps,q=SHOT_AT(t),key=sc+q+'_'+h;let c=THUMB.get(key);if(!c){c=document.createElement('canvas');c.width=tw*2;c.height=h*2;drawScene(c.getContext('2d'),tw*2,h*2,q,sc);THUMB.set(key,c)}const dw=Math.min(tw,w-i*tw);g.drawImage(c,0,0,dw*2,h*2,x+i*tw,y,dw,h);g.fillStyle='#0008';g.fillRect(x+i*tw,y,1,h)}},
  mini(){const c=$('#mini'),p=P();if(c.hidden){this.mk={};return}const[g,w,h]=hidpi(c);if(!w)return;const D=ix().dur,H=this.heads(),W=w-H,k=W/D;this.mk={H,W,D};g.fillStyle='#1b1e22';g.fillRect(0,0,H,h);g.fillStyle='#7f8993';g.font='12px '+this.F;if(H>120)g.fillText('Overview',10,14);
    const lang=p.lang;for(const l of ix().order){const s=srcClip(l),st=l.tr[lang]?.active?'#a986f0':l.tr[lang]?.text?'#5c4c86':'#4a525b';g.fillStyle=st;g.fillRect(H+s.start*k,4,Math.max(1,s.dur*k-.5),h-8)}
    const v=this.view(),x=H+v.x/S.ui.pps*k,vw=Math.max(6,v.w/S.ui.pps*k);g.fillStyle='#ffffff14';g.fillRect(x,0,vw,h);g.strokeStyle='#8b96a1';g.lineWidth=1;g.strokeRect(x+.5,.5,Math.min(vw,W-(x-H))-1,h-1);g.fillStyle='#ff5f57';g.fillRect(H+U.t*k,0,1,h)},
  head(){const v=this.view(),x=U.t*S.ui.pps-v.x,e=$('#ph');e.style.transform=`translateX(${x}px)`;e.hidden=x<-1||x>v.w},
  follow(){if(!U.follow)return;const v=this.view(),x=U.t*S.ui.pps-v.x;if(x>v.w-40||x<0)this.sc().scrollLeft=U.t*S.ui.pps-60},
  zoom(k,cx){const v=this.view(),x=cx??clamp(U.t*S.ui.pps-v.x,0,v.w),t=(v.x+x)/S.ui.pps;S.ui.pps=clamp(S.ui.pps*k,Math.min(.08,v.w/ix().dur*.9),900);this.layout();this.sc().scrollLeft=t*S.ui.pps-x;this.draw();const z=$('#zh');if(z){z.value=Math.log(S.ui.pps);fillRange(z)}},
  fit(){if(S.page!=='studio')return;const v=this.view();S.ui.pps=clamp((v.w-24)/ix().dur,.05,900);this.layout();this.sc().scrollLeft=0;renderTlTool();this.draw()},
  show(t){const v=this.view(),x=t*S.ui.pps;if(x<v.x+20||x>v.x+v.w-120)this.sc().scrollLeft=x-v.w*.3},
  hit(x,y){if(y<this.RUL)return {ruler:1};for(let i=this.hits.length-1;i>=0;i--){const h=this.hits[i];if(x>=h.x-2&&x<=h.x+h.w+2&&y>=h.y&&y<=h.y+h.h){if(h.k&&h.w>14&&!h.t.lock){const e=6,lh=h.h>26?17:0;if(U.sel.includes(h.id)&&h.t.kind!=='video'&&y>=h.y+lh-2&&y<h.y+lh+10){const a=h.x+Math.max(4,h.k.fi*S.ui.pps),b=h.x+h.w-Math.max(4,h.k.fo*S.ui.pps);if(Math.abs(x-a)<6)return{...h,part:'fi'};if(Math.abs(x-b)<6)return{...h,part:'fo'}}if(x<h.x+e)return{...h,part:'l'};if(x>h.x+h.w-e)return{...h,part:'r'}}return{...h,part:'body'}}}
    const vy=y+this.sc().scrollTop,r=this.rows().find(r=>r.t&&vy>=r.y&&vy<r.y+r.h);return {empty:1,t:r?.t}},
  snap(t,skip=[]){if(!S.ui.snap)return t;const lim=8/S.ui.pps,p=P();let best=null,bd=lim;const tr=c=>{const d=Math.abs(c-t);if(d<bd){bd=d;best=c}};tr(U.t);tr(0);const v=this.view(),a=v.x/S.ui.pps-1,b=(v.x+v.w)/S.ui.pps+1;p.clips.forEach(c=>{if(skip.includes(c.id)||c.start+c.dur<a||c.start>b)return;tr(c.start);tr(c.start+c.dur)});this.snapX=best;if(best!=null)return best;const f=p.fps||24;return Math.round(t*f)/f},
  // Touch: drag the lanes to scroll, pinch to zoom. A selected clip still drags as with a mouse.
  touch(c,s){const pts=new Map();let g=null;
    c.addEventListener('pointerdown',e=>{if(e.pointerType!=='touch'||!P())return;pts.set(e.pointerId,e);if(pts.size===2){const[a,b]=[...pts.values()];g={pinch:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)};this.drag=null;e.pan=1;e.stopImmediatePropagation();return}
      const h=this.hit(e.offsetX,e.offsetY);if(h.ruler||U.tool==='blade'||(h.k&&U.sel.includes(h.id)&&!h.t.lock))return;e.stopImmediatePropagation();closeMenu();c.setPointerCapture(e.pointerId);g={x:e.clientX,y:e.clientY,sx:s.scrollLeft,sy:s.scrollTop,h,ox:e.offsetX}},true);
    c.addEventListener('pointermove',e=>{if(e.pointerType!=='touch'||!pts.has(e.pointerId))return;pts.set(e.pointerId,e);if(!g)return;e.stopImmediatePropagation();if(g.pinch&&pts.size===2){const[a,b]=[...pts.values()],d=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);if(d>10){this.zoom(d/g.pinch,(a.clientX+b.clientX)/2-c.getBoundingClientRect().left);g.pinch=d}return}
      const dx=e.clientX-g.x,dy=e.clientY-g.y;if(!g.moved&&Math.hypot(dx,dy)<8)return;g.moved=1;s.scrollLeft=g.sx-dx;s.scrollTop=g.sy-dy},true);
    const up=e=>{if(!pts.delete(e.pointerId)||!g)return;const q=g;if(!pts.size)g=null;if(q.pinch||q.moved||e.type==='pointercancel')return;const h=q.h;if(h.ghost)selectLine(h.line,h.lang);else if(h.k)pickClip(h);else{if(h.t)selectTrack(h.t.id);seek((this.view().x+q.ox)/S.ui.pps,true)}};c.addEventListener('pointerup',up,true);c.addEventListener('pointercancel',up,true)},
  init(){
    const c=this.el(),s=this.sc();s.addEventListener('scroll',()=>this.draw(),{passive:true});
    s.addEventListener('wheel',e=>{if(e.ctrlKey||e.metaKey){e.preventDefault();this.zoom(Math.exp(-e.deltaY*.0022),e.clientX-c.getBoundingClientRect().left)}else if(e.altKey){e.preventDefault();S.ui.vz=clamp(S.ui.vz*Math.exp(-e.deltaY*.0015),.6,2.4);renderHeads();this.layout();this.draw();renderTlTool()}},{passive:false});
    c.addEventListener('pointermove',e=>{if(this.drag)return;const h=this.hit(e.offsetX,e.offsetY);c.style.cursor=h.ruler?'ew-resize':U.tool==='blade'?'crosshair':h.part==='l'||h.part==='r'?'col-resize':h.part==='fi'||h.part==='fo'?'grab':h.k&&!h.t.lock?'grab':h.ghost?'pointer':'default';if(U.tool==='blade'){this.bladeX=e.offsetX;this.draw()}});
    this.touch(c,s);c.addEventListener('pointerleave',()=>{if(this.bladeX!=null){this.bladeX=null;this.draw()}});
    c.addEventListener('dblclick',e=>{const h=this.hit(e.offsetX,e.offsetY);if(h.line){U.itab='text';selectLine(h.line,h.lang);$('#dstText')?.focus()}});
    c.addEventListener('contextmenu',e=>{e.preventDefault();const h=this.hit(e.offsetX,e.offsetY);if(h.k){pickClip(h);openMenu(clipMenu(h),e.clientX,e.clientY)}else if(h.ghost){selectLine(h.line,h.lang);openMenu(lineMenu(),e.clientX,e.clientY)}else if(h.t){selectTrack(h.t.id);openMenu(trackMenu(h.t),e.clientX,e.clientY)}});
    c.addEventListener('pointerdown',e=>{
      if(e.button||!P()||e.pan)return;closeMenu();c.focus({preventScroll:true});const p=P(),x=e.offsetX,y=e.offsetY,h=this.hit(x,y),time=ev=>(this.view().x+ev.clientX-c.getBoundingClientRect().left)/S.ui.pps;
      try{c.setPointerCapture(e.pointerId)}catch(_){}
      const end=fn=>{const up=()=>{c.removeEventListener('pointermove',mv);c.removeEventListener('pointerup',up);c.removeEventListener('pointercancel',up);this.drag=null;this.snapX=null;fn?.();this.draw()};c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up)};let mv=()=>{};
      if(h.ruler||(h.empty&&U.tool==='select')){if(h.empty){U.sel=[];if(h.t)selectTrack(h.t.id);else{U.focus=null;U.line=null;refresh()}}this.drag=1;seek(time(e),true);mv=ev=>seek(time(ev),true);c.addEventListener('pointermove',mv);return end()}
      if(h.ghost){selectLine(h.line,h.lang);return}
      if(!h.k)return;
      if(U.tool==='blade'){if(h.t.lock)return lockedMsg(h.t);splitAt(h.id,time(e));return}
      if(e.shiftKey||e.ctrlKey||e.metaKey){U.sel=U.sel.includes(h.id)?U.sel.filter(i=>i!==h.id):[...U.sel,h.id];refresh();return}
      if(!U.sel.includes(h.id))pickClip(h);else if(h.line&&U.line!==h.line)pickClip(h);
      if(h.t.lock){let told=0;mv=ev=>{if(!told&&Math.abs(ev.clientX-e.clientX)>5){told=1;lockedMsg(h.t)}};this.drag=1;c.addEventListener('pointermove',mv);return end()}
      const before=snap(),t00=time(e),set=p.clips.filter(k=>U.sel.includes(k.id)&&!trackOf(p,k.track)?.lock),o=set.map(k=>k.start),k=p.clips.find(z=>z.id===h.id),k0={...k};let moved=false;this.drag=1;
      mv=ev=>{const dt=time(ev)-t00;if(!moved&&Math.abs(ev.clientX-e.clientX)<4)return;moved=true;
        if(h.part==='body'){let n=k0.start+dt,a=this.snap(n,U.sel);const sx=this.snapX;if(sx==null){const b=this.snap(n+k0.dur,U.sel);if(this.snapX!=null)a=b-k0.dur}const d=Math.max(a-k0.start,-Math.min(...o));set.forEach((q,i)=>q.start=o[i]+d)}
        else if(h.part==='l'){const n=clamp(this.snap(k0.start+dt,[k.id]),Math.max(0,k0.start-(k0.asset||k0.in?k0.in:k0.start)),k0.start+k0.dur-.1);k.in=Math.max(0,k0.in+n-k0.start);k.start=n;k.dur=k0.dur-(n-k0.start)}
        else if(h.part==='r')k.dur=Math.max(.1,this.snap(k0.start+k0.dur+dt,[k.id])-k.start);
        else if(h.part==='fi')k.fi=clamp(k0.fi+dt,0,k.dur-k.fo);else if(h.part==='fo')k.fo=clamp(k0.fo-dt,0,k.dur-k.fi);
        touch();this.draw();hintTime(k)};
      c.addEventListener('pointermove',mv);end(()=>{if(moved){commit({body:'Move clip',l:'Trim clip start',r:'Trim clip end',fi:'Change fade in',fo:'Change fade out'}[h.part],before);refresh()}});
    });
    s.addEventListener('dragover',e=>{e.preventDefault()});s.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();if(e.dataTransfer.files.length)return importReal([...e.dataTransfer.files]);const id=e.dataTransfer.getData('text/asset'),m=P()?.media.find(x=>x.id===id);if(m){if(m.err)return toast(m.name+' can’t be used. '+m.err,'bad');const t=Math.max(0,(this.view().x+e.clientX-c.getBoundingClientRect().left)/S.ui.pps);edit('Add '+m.name,p=>placeMedia(p,m,t));computePeaks(P())}});
    const mi=$('#mini'),go=e=>{const m=this.mk,t=(e.clientX-mi.getBoundingClientRect().left-m.H)/m.W*m.D;s.scrollLeft=t*S.ui.pps-this.view().w/2};mi.onpointerdown=e=>{if(!this.mk)return;mi.setPointerCapture(e.pointerId);go(e);mi.onpointermove=go};mi.onpointerup=()=>mi.onpointermove=null;
  }
};
const THUMB=new Map(), POSTER=new Map(); // POSTER: one real frame per imported file, this session only
const SHOT_AT = t=>SHOTS.reduce((a,s)=>s[0]<=t%90?s[0]:a,0)+.5;
function mixHex(a,b,k){const f=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),x=f(a),y=f(b);return '#'+x.map((v,i)=>Math.round(v*k+y[i]*(1-k)).toString(16).padStart(2,'0')).join('')}
function hintTime(k){const e=$('#stTime');if(e)e.textContent=`${tc(k.start,P().fps)}, ${k.dur.toFixed(2)}s`}
const lockedMsg = t=>toast(`${t.name} is locked, so the picture stays in sync. Unlock it in the track header to edit.`,'warn','Unlock',()=>edit('Unlock '+t.name,p=>{trackOf(p,t.id).lock=false}));

/* ==================================================================
   8. VIDEO PREVIEW: a drawn stand-in scene, or the user's own file
   ================================================================== */
// start second, framing, who is on screen
const SHOTS=[[0,'wide'],[6,'M'],[9,'A'],[13,'M'],[17,'A'],[21,'wide'],[24.4,'D'],[29,'M'],[36,'two'],[46,'rail'],[52,'D'],[56,'rail'],[61.5,'M'],[67.5,'A'],[74,'wide']];
function drawScene(g,w,h,t,scene='platform',talk){
  const L2=(y0,y1,a,b)=>{const q=g.createLinearGradient(0,y0,0,y1);q.addColorStop(0,a);q.addColorStop(1,b);return q},R=(c,x,y,W,H)=>{g.fillStyle=c;g.fillRect(x*w,y*h,W*w,H*h)};
  if(scene.startsWith('real:')){const c=POSTER.get(scene.slice(5));g.fillStyle='#1a2027';g.fillRect(0,0,w,h);if(c)g.drawImage(c,0,0,w,h);return}
  g.save();
  const glow=(x,y,r,c)=>{const q=g.createRadialGradient(x*w,y*h,0,x*w,y*h,r*h);q.addColorStop(0,c);q.addColorStop(1,c.slice(0,7)+'00');g.fillStyle=q;g.fillRect((x*w-r*h),(y*h-r*h),2*r*h,2*r*h)};
  const man=(x,y,s,col,o={})=>{const u=s*h,cx=x*w,sway=Math.sin(t*1.1+x*9)*u*.006,b=talk===o.id?Math.sin(t*11)*u*.008:0;g.fillStyle=col;g.beginPath();g.moveTo(cx-u*.2,y*h);g.bezierCurveTo(cx-u*.21,y*h-u*.42,cx-u*.17,y*h-u*.5,cx-u*.05+sway,y*h-u*.53);g.lineTo(cx+u*.05+sway,y*h-u*.53);g.bezierCurveTo(cx+u*.17,y*h-u*.5,cx+u*.21,y*h-u*.42,cx+u*.2,y*h);g.fill();
    g.fillStyle=o.skin||'#8a5a41';g.fillRect(cx-u*.035+sway,y*h-u*.58,u*.07,u*.08);g.beginPath();g.ellipse(cx+sway,y*h-u*.66+b,u*.075,u*.098,0,0,7);g.fill();
    g.fillStyle=o.hair||'#140f12';g.beginPath();if(o.long){g.ellipse(cx+sway-(o.dir||1)*u*.012,y*h-u*.685+b,u*.09,u*.098,0,Math.PI*.96,Math.PI*2.04);g.fill();g.fillRect(cx+sway-(o.dir||1)*u*.095-(o.dir<0?u*.055:0),y*h-u*.69+b,u*.055,u*.25)}else{g.ellipse(cx+sway,y*h-u*.695+b,u*.081,u*.078,0,Math.PI,0);g.fill()}
    if(o.cap){g.fillStyle='#1d2b45';g.fillRect(cx+sway-u*.095,y*h-u*.745+b,u*.19,u*.05);g.fillRect(cx+sway-u*.08,y*h-u*.79+b,u*.16,u*.05);g.fillStyle='#d6a94a';g.fillRect(cx+sway-u*.015,y*h-u*.775+b,u*.03,u*.03)}
    if(o.scarf){g.fillStyle=o.scarf;g.beginPath();g.moveTo(cx-u*.11+sway,y*h-u*.52);g.quadraticCurveTo(cx+sway,y*h-u*.44,cx+u*.11+sway,y*h-u*.52);g.lineTo(cx+u*.08,y*h-u*.2);g.lineTo(cx+u*.02,y*h-u*.2);g.lineTo(cx+u*.02,y*h-u*.44);g.fill()}};
  if(scene==='kitchen'){g.fillStyle=L2(0,h,'#d8c3a0','#9c7850');g.fillRect(0,0,w,h);R('#5d8f97',.55,.1,.36,.36);R('#bfe0df',.57,.13,.32,.3);glow(.73,.28,.4,'#fff3c866');for(let i=0;i<9;i++)R(i%2?'#c9a878':'#d9bb8e',i/9,.5,.112,.13);R('#6b4227',0,.66,1,.34);R('#7e5232',0,.66,1,.025);man(.32,.7,.62,'#b5452f',{hair:'#2a1a12'});R('#e8e2d5',.27,.42,.1,.24);g.fillStyle='#2d3236';g.beginPath();g.ellipse(w*.62,h*.68,w*.1,h*.05,0,0,7);g.fill();R('#d99a2b',.55,.655,.14,.02);R('#4f8a45',.8,.6,.05,.09);R('#c4452e',.87,.62,.05,.07);g.restore();return}
  if(scene==='hall'){g.fillStyle='#0f1626';g.fillRect(0,0,w,h);R('#24426e',.18,.12,.64,.42);R('#3f6fae',.2,.15,.6,.36);for(let i=0;i<5;i++)R('#a8c8ee',.27+i*.1,.45-.05*i,.05,.05+.05*i);glow(.5,.5,.6,'#7ba6e03a');R('#0a0f1a',0,.72,1,.28);man(.5,.8,.42,'#1b2537');for(let i=0;i<14;i++){g.fillStyle='#05080f';g.beginPath();g.arc(w*(i/13),h*(.94+.02*(i%2)),h*.05,0,7);g.fill();g.fillRect(w*(i/13)-h*.07,h*.97,h*.14,h*.1)}g.restore();return}
  const street=scene==='street',s=SHOTS.reduce((a,x)=>x[0]<=t%90?x:a,SHOTS[0]),f=s[1],near=f!=='wide'&&f!=='rail',tr=clamp((t%90-46)/11,0,1);
  g.fillStyle=street?L2(0,h,'#2b2338','#6a4a4f'):L2(0,h,'#0d1c2e','#28455a');g.fillRect(0,0,w,h);
  const z=near?1.6:1,ox=near?(f==='A'?-.38:f==='D'?-.1:-.25):0,wx=x=>(x+ox*(z-1))*z*.9+(near?.05:.05);
  if(street){for(let i=0;i<9;i++){const H=.3+hash(i,4)*.35;R(i%2?'#201a2c':'#2a2236',i/8.5,.72-H,.125,H);for(let j=0;j<8;j++)if(hash(i,j+9)>.5)R('#e8b064',i/8.5+.02+(j%3)*.035,.75-H+(j/3|0)*.08,.018,.035)}R('#18151f',0,.72,1,.28);glow(.3,.42,.42,'#ffb35a55');glow(.8,.38,.36,'#ff7b5a44');for(let i=0;i<6;i++)R('#e8a35a22',.1+i*.16,.76+hash(i,2)*.12,.1,.012)}
  else{ // night railway platform
    for(let i=0;i<16;i++)R('#0a1624',i/16,.42-hash(i,1)*.12,.065,.2);for(let i=0;i<10;i++)R('#f2c26b',hash(i,7),.36+hash(i,8)*.08,.004,.008);
    R('#1c2c39',0,.52,1,.14);R('#66808f',0,.55,1,.006);R('#66808f',0,.6,1,.008);
    if(f==='rail'||t%90>46){const e=f==='rail'?tr:1,x=1.15-e*1.25;R('#6d2c2a',x,.3,2.2,.24);R('#cfa35a',x,.41,2.2,.018);for(let i=0;i<13;i++)R('#ffdf9a',x+.05+i*.165,.335,.09,.065);glow(x+.02,.47,.55,'#fff1c4aa')}
    g.fillStyle=L2(h*.64,h,'#34474f','#141d24');g.fillRect(0,h*.64,w,h*.36);R('#d9b352',0,.645,1,.012);
    R('#0b131b',0,0,1,near?.07:.12);for(let i=0;i<5;i++){const x=wx(.06+i*.24);R('#0f1a23',x,.05,.016*z,.68);g.strokeStyle='#0f1a23';g.lineWidth=h*.012*z;g.beginPath();g.moveTo(w*(x+.008*z),h*.24);g.lineTo(w*(x+.09*z),h*.09);g.stroke();const lx=x+.12*z;R('#1b2a35',lx,.1,.004,.07);glow(lx,.19,.3*z,'#ffcf7d66');R('#ffe9b8',lx-.012,.17,.024,.018);glow(lx,.82,.2*z,'#ffc87026')}
    if(!near){R('#3c2a22',.72,.7,.2,.02);R('#3c2a22',.74,.7,.01,.09);R('#3c2a22',.89,.7,.01,.09);g.fillStyle='#e9e2cf';g.beginPath();g.arc(w*.5,h*.2,h*.045,0,7);g.fill();g.strokeStyle='#111';g.lineWidth=h*.006;g.beginPath();g.moveTo(w*.5,h*.17);g.lineTo(w*.5,h*.2);g.lineTo(w*.5+h*.02,h*.21);g.stroke()}
  }
  const M=(x,y,q,dir=1)=>man(x,y,q,'#3f2a48',{long:1,dir,skin:'#a87251',scarf:'#a63f4c',id:'s1'}),A=(x,y,q)=>man(x,y,q,'#2c4038',{skin:'#7d5039',id:'s2'}),D=(x,y,q)=>man(x,y,q,'#26364f',{cap:1,skin:'#85573d',id:'s3'});
  if(f==='wide'){M(.4,.86,.44);A(.57,.86,.47);if(!street)D(.13,.78,.36)}else if(f==='M'){A(-.02,1.3,1.35);M(.6,1.22,1.18)}else if(f==='A'){M(1.02,1.3,1.3,-1);A(.4,1.22,1.2)}else if(f==='D'){glow(.25,.35,.6,'#ffcf7d40');D(.55,1.22,1.16)}else if(f==='two'){M(.32,1.12,.98);A(.67,1.14,1.02)}else{M(.2,.9,.4);A(.28,.9,.43)}
  g.strokeStyle='#cfe3f022';g.lineWidth=Math.max(.6,h*.002);g.beginPath();for(let i=0;i<70;i++){const x=hash(i,1)*1.1*w,y=((hash(i,2)+t*(1.3+hash(i,3)))%1)*h;g.moveTo(x,y);g.lineTo(x-h*.012,y+h*.055)}g.stroke();
  g.restore();
}
function activeVideo(){const p=P();if(!p)return null;for(const t of p.tracks.filter(t=>t.kind==='video'&&t.vis!==false&&!t.mute))for(const c of ix().by.get(t.id))if(c.start<=U.t&&c.start+c.dur>=U.t)return c;return null}
function layoutFrame(){const p=P(),s=$('#stage');if(!p||!s.clientWidth)return;const [a,b]=(p.res||'16x9').split('x').map(Number),r=(a/b)||16/9,k=U.pvZoom||1,h=U.pvZoom?s.clientHeight*k:Math.min(s.clientHeight,s.clientWidth/r);const f=$('#frame');f.style.width=h*r+'px';f.style.height=h+'px';$('#sub').style.fontSize=clamp(h*.055,12,34)+'px'}
function drawPreview(){
  const p=P();if(!p||S.page!=='studio')return;const c=$('#pv'),vd=$('#vid'),k=activeVideo(),m=k&&p.media.find(x=>x.id===k.asset),url=m&&U.urls[m.id];
  vd.hidden=!url;const [g,w,h]=hidpi(c);const cur=curLine();
  if(url){if(vd.dataset.id!==m.id){vd.src=url;vd.dataset.id=m.id}const want=U.t-k.start+k.in,o=T1(p,'orig');vd.playbackRate=U.rate;const duck=p.monitor!=='orig'&&cur&&dubClip(cur,p.monitor)?.15:1;vd.volume=clamp(o?trackGain(p,o)*duck*db2g(p.master.vol):0,0,1);if(Math.abs(vd.currentTime-want)>(U.playing?.3:.02))vd.currentTime=want;if(U.playing&&vd.paused)vd.play().catch(()=>{});if(!U.playing&&!vd.paused)vd.pause()}
  else if(k){vd.pause();drawScene(g,w,h,U.t-k.start+k.in,m?.scene||p.scene,cur?.spk);if(m?.real){g.fillStyle='#000b';g.fillRect(0,0,w,h);g.fillStyle='#fff';g.font='500 14px '+getComputedStyle(document.body).fontFamily;g.textAlign='center';g.fillText(m.noplay?'This browser can’t preview this format. The desktop app would build a proxy.':'Media offline. Import '+m.name+' again to relink it.',w/2,h/2)}}
  else{g.fillStyle='#08090a';g.fillRect(0,0,w,h);if(!p.clips.length){g.fillStyle='#7f8993';g.font='13px '+getComputedStyle(document.body).fontFamily;g.textAlign='center';g.fillText('No video yet',w/2,h/2)}}
  const sb=$('#sub');let txt='';if(S.set.subs&&cur){txt=p.monitor==='orig'||!p.monitor?cur.text:cur.tr[p.monitor]?.text||cur.text}if(sb.textContent!==txt)sb.textContent=txt;
}
function curLine(){const o=ix().order;let lo=0,hi=o.length;while(lo<hi){const m=lo+hi>>1;if(srcClip(o[m]).start<=U.t)lo=m+1;else hi=m}const l=o[lo-1];if(!l)return null;const c=srcClip(l),d=P().monitor&&P().monitor!=='orig'&&dubClip(l,P().monitor);return U.t<=Math.max(c.start+c.dur,d?d.start+d.dur:0)?l:null}
function syncTime(playing){const p=P();if(!p)return;const e=$('#tcNow');if(e)e.textContent=tc(U.t,p.fps);TL.head();if(playing)TL.follow();if(TL.mk&&!playing)TL.draw();drawPreview()}
