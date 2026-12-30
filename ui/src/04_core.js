/* ==================================================================
   4. CORE: helpers, state, undo, persistence, jobs
   ================================================================== */
const $ = (s,r=document)=>r.querySelector(s), $$ = (s,r=document)=>[...r.querySelectorAll(s)];
const esc = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
let _u = 0; const uid = p => p+Date.now().toString(36)+(_u++).toString(36);
function hash(a,b=0){let x=Math.sin(a*127.1+b*311.7)*43758.5453;return x-Math.floor(x)}
const pad = (n,l=2)=>String(n).padStart(l,'0');
function tc(t,fps=24){t=Math.max(0,t);const f=Math.floor(t*fps+1e-4),s=Math.floor(f/fps);return `${pad(s/3600|0)}:${pad((s/60|0)%60)}:${pad(s%60)}:${pad(f%fps)}`}
function parseTC(s,fps=24){const p=s.trim().split(':').map(Number);if(p.some(isNaN))return null;if(p.length===4)return p[0]*3600+p[1]*60+p[2]+p[3]/fps;if(p.length===3)return p[0]*60+p[1]+p[2]/fps;return p.length===2?p[0]*60+p[1]:p[0]}
const dur = s => s>=3600?`${s/3600|0}h ${pad((s/60|0)%60)}m`:s>=60?`${s/60|0}m ${pad(Math.round(s%60))}s`:`${s.toFixed(1)}s`;
const size = gb => gb>=1?gb.toFixed(1)+' GB':gb*1000>=1?Math.round(gb*1000)+' MB':Math.max(1,Math.round(gb*1e6))+' KB';
const ago = ts => {const m=(Date.now()-ts)/6e4;return m<1?'Just now':m<60?`${m|0} min ago`:m<1440?`${m/60|0} h ago`:m<2880?'Yesterday':new Date(ts).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})};
const db2g = d => d<=-60?0:Math.pow(10,d/20);
const plural = (n,w)=>`${n.toLocaleString()} ${w}${n===1?'':'s'}`;

/* ---------- State ---------- */
let S;                          // persisted application state
const U = {                     // session-only UI state
  t:0, playing:false, rate:1, sel:[], line:null, track:null, focus:null, ltab:'script', pane:'timeline', itab:'text', tool:'select', lower:'timeline',
  q:'', filt:'all', pvZoom:0, follow:true, asset:null, preview:null, dirty:false, urls:{}, peaks:{}, meters:{}, peakHold:{}, voiceTab:null, libQ:'', projQ:''
};
const KEY = 'svara.prototype.v1';
const P = () => S.projects.find(p=>p.id===S.active);
const V = id => S.voices.find(v=>v.id===id);

const TRACK_DEF = {
  video:{color:'#6d8fb0',h:54}, orig:{color:'#8a97a5',h:42}, dialogue:{color:'#d3a765',h:52}, music:{color:'#6aa396',h:34}, sfx:{color:'#b98f63',h:34}, ambient:{color:'#86909a',h:30}, dub:{color:'#a986f0',h:52}
};
function mkTrack(kind,name,group,extra={}){
  return {id:uid('t'),kind,name,group,color:TRACK_DEF[kind].color,h:TRACK_DEF[kind].h,mute:false,solo:false,lock:false,vis:true,vol:0,gain:0,pan:0,
    fx:{lo:0,mid:0,hi:0,comp:0,nr:0,rev:0},route:kind==='dub'?'Dub bus':kind==='dialogue'?'Dialogue bus':'M&E bus',...extra};
}
function mkProject(o){
  const p={id:uid('p'),name:'Untitled',loc:'~/Svara Projects',src:'hi',targets:['te'],res:'3840x2160',fps:24,sr:48000,ch:'Stereo',created:Date.now(),modified:Date.now(),scene:'platform',
    media:[],tracks:[],clips:[],lines:[],speakers:[],collapsed:{},analyzed:false,lang:null,trOpt:{formal:'Match speaker',honor:true,idiom:true,culture:true,context:true,scope:'Dialogue',lip:true},
    master:{vol:0,limit:true,ceil:-1,lufs:-16},exports:[],...o};
  p.lang=p.targets[0]||null;
  if(!p.tracks.length){
    p.tracks=[mkTrack('video','V2 Additional','Video',{vis:false}),mkTrack('video','V1 Original video','Video',{lock:true}),mkTrack('orig','A1 Original audio','Original audio'),mkTrack('dialogue','A2 Original dialogue','Original audio'),mkTrack('music','A3 Music','Original audio'),mkTrack('sfx','A4 Sound effects','Original audio'),mkTrack('ambient','A5 Ambience','Original audio')];
    p.targets.forEach(l=>p.tracks.push(dubTrack(l)));
  }
  return p;
}
const dubTrack = l => mkTrack('dub',L(l).name+' dialogue','Dubbed dialogue',{lang:l});
const T1 = (p,k)=>p.tracks.filter(t=>t.kind===k).pop();
const trackOf = (p,id)=>p.tracks.find(t=>t.id===id);
const langTrack = (p,l)=>p.tracks.find(t=>t.kind==='dub'&&t.lang===l);
const projDur = p => Math.max(20,p.clips.reduce((m,c)=>Math.max(m,c.start+c.dur),0));

/* Lookup index, rebuilt lazily after each edit */
let IX=null;
function ix(){
  const p=P(); if(IX&&IX.p===p) return IX;
  IX={p,line:new Map(),by:new Map(),src:new Map(),dub:new Map(),dur:p?projDur(p):20};
  if(!p) return IX;
  p.lines.forEach(l=>IX.line.set(l.id,l)); p.tracks.forEach(t=>IX.by.set(t.id,[]));
  const kinds=new Map(p.tracks.map(t=>[t.id,t]));
  p.clips.forEach(c=>{IX.by.get(c.track)?.push(c); const t=kinds.get(c.track); if(!t||!c.line) return; if(t.kind==='dialogue') IX.src.set(c.line,c); else if(t.kind==="dub"&&!IX.dub.has(c.line+t.lang)) IX.dub.set(c.line+t.lang,c)});
  IX.by.forEach(a=>a.sort((a,b)=>a.start-b.start));
  IX.order=p.lines.filter(l=>IX.src.has(l.id)).sort((a,b)=>IX.src.get(a.id).start-IX.src.get(b.id).start); IX.no=new Map(IX.order.map((l,i)=>[l.id,i]));
  return IX;
}
const touch = ()=>{IX=null};
const srcClip = l => ix().src.get(l.id), dubClip = (l,lang)=>ix().dub.get(l.id+lang), LN = id => ix().line.get(id);

/* ---------- Text and timing helpers ---------- */
function syllables(s,lang){
  let n=0;
  if(/[\u0900-\u0D7F]/.test(s)){ // Indic: base letters that are not joined to the previous one by a virama
    for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);if(c<0x900||c>0xD7F)continue;const o=(c-0x900)%0x80;if(o>=5&&o<=0x39){const prev=s.charCodeAt(i-1);if((prev-0x900)%0x80!==0x4D)n++}}
    return Math.max(1,Math.round(n*(['hi','mr','gu','pa','bn'].includes(lang)?.82:.94)));
  }
  if(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(s)) return Math.max(1,Math.round((s.match(/[\u3040-\u30ff\uac00-\ud7af]/g)||[]).length+(s.match(/[\u4e00-\u9fff]/g)||[]).length*(lang==='ja'?1.7:1)));
  if(/[\u0600-\u06ff]/.test(s)) return Math.max(1,Math.round((s.match(/[\u0621-\u064a]/g)||[]).length*.62));
  return Math.max(1,(s.toLowerCase().match(/[aeiouyáéíóúüäöàâèêëîïôûùœæ]+/g)||[]).length);
}
const phonemes = (s,l)=>Math.round(syllables(s,l)*2.25);
function estimate(text,lang,vs=VOICE_DEFAULT){const commas=(text.match(/[,，、।.?？!！。]/g)||[]).length;return +(syllables(text,lang)/L(lang).rate/vs.speed+.12+Math.max(0,commas-1)*(.16+vs.pause/100*.3)).toFixed(2)}
function slot(l){ // room for a line: its own slot plus silence before the next line
  const c=srcClip(l), o=ix().order, i=ix().no.get(l.id), n=o[i+1]&&srcClip(o[i+1]);
  return {start:c.start,own:c.dur,gap:n?Math.max(0,n.start-c.start-c.dur):6};
}
function fitOf(l,d){const s=slot(l),over=d-s.own;return over<=.08?{k:'ok',msg:over<-.6?`Ends ${(-over).toFixed(1)}s early`:'Fits the original timing'}:over<=s.gap-.1?{k:'warn',msg:`Runs ${over.toFixed(1)}s into the pause after it`}:{k:'bad',msg:`Overlaps the next line by ${(over-s.gap).toFixed(1)}s`}}

/* Simulated translation: looks up the sample script, following splits and merges */
function lookup(refs,lang,alt=-1){
  const table=SCRIPT[lang]; if(!table) return null;
  return refs.map(r=>{const full=alt>=0&&ALTS[lang]?ALTS[lang][r.k][alt]:table[r.k]; if(r.a===0&&r.b===1) return full;
    const cjk=lang==='ja'||lang==='zh', w=cjk?[...full]:full.split(' '); return w.slice(Math.round(r.a*w.length),Math.max(Math.round(r.a*w.length)+1,Math.round(r.b*w.length))).join(cjk?'':' ')}).join(' ');
}
const TR = (l,lang)=>l.tr[lang]||(l.tr[lang]={text:'',auto:'',takes:[],active:null,vs:null});
const trRead = (l,lang)=>l.tr[lang]||{text:'',auto:'',takes:[],active:null,vs:null};
const vsOf = (l,lang)=>({...VOICE_DEFAULT,emotion:l.emotion,...(trRead(l,lang).vs||{})});
function stateOf(l,lang){const t=l.tr[lang];if(busy(l.id,lang))return 'busy';if(!t||!t.text)return 'empty';if(!t.active)return 'text';const k=t.takes.find(x=>x.id===t.active);return k&&k.text!==t.text?'stale':'voiced'}
const STATE_LABEL={busy:['Working','pri'],empty:['Not translated',''],text:['Needs voice','warn'],stale:['Text changed','warn'],voiced:['Voiced','ok']};
function progressOf(p,lang){let n=0;p.lines.forEach(l=>{if(l.tr[lang]?.active)n++});return {n,total:p.lines.length}}

/* ---------- Editing with undo ---------- */
const HIST = {}; // project id -> {undo:[{label,snap}], redo:[]}
const hist = ()=>HIST[S.active]||(HIST[S.active]={undo:[],redo:[]});
const snap = ()=>JSON.stringify(P());
function commit(label,before){const h=hist(),cap=before.length>4e5?10:80;h.undo.push({label,snap:before});if(h.undo.length>cap)h.undo.shift();h.redo=[];changed()}
function edit(label,fn){const b=snap();if(fn(P())===false)return;commit(label,b);refresh()}
function changed(){const p=P();if(p){p.modified=Date.now();p.touched=true}U.dirty=true;touch();queueSave()}
function swap(s){const i=S.projects.findIndex(p=>p.id===S.active);S.projects[i]=JSON.parse(s);touch();const x=ix();U.sel=U.sel.filter(id=>P().clips.some(c=>c.id===id));if(!x.line.has(U.line)){U.line=null;if(U.focus==='line')U.focus=null}if(!trackOf(P(),U.track))U.track=null;if(!P().targets.includes(P().lang))P().lang=P().targets[0]||null;updateMix();refresh();U.dirty=true;queueSave()}
function undo(){const h=hist(),e=h.undo.pop();if(!e)return;h.redo.push({label:e.label,snap:snap()});swap(e.snap);say('Undid '+e.label.toLowerCase())}
function redo(){const h=hist(),e=h.redo.pop();if(!e)return;h.undo.push({label:e.label,snap:snap()});swap(e.snap);say('Redid '+e.label.toLowerCase())}

/* ---------- Persistence: autosave to browser storage ---------- */
let saveT=0;
function queueSave(){clearTimeout(saveT);if(S.set.autosave)saveT=setTimeout(()=>save(false),1200)}
function save(loud){
  clearTimeout(saveT);
  try{
    // The feature-length sample is rebuilt from its seed unless it has been edited.
    const out={...S,projects:S.projects.map(p=>p.gen&&!p.touched?{id:p.id,gen:1,stub:1}:p),jobs:S.jobs.slice(-30)};
    localStorage.setItem(KEY,JSON.stringify(out)); U.dirty=false; U.saved=Date.now();
    if(loud)toast('Project saved','ok');
  }catch(e){toast('Could not save. Browser storage is full or blocked. Use File, Save project copy, to keep your work.','bad')}
  renderStatus(); renderMenubar();
}
function load(){
  try{const r=JSON.parse(localStorage.getItem(KEY)); if(!r||!r.projects) return false; S=r;
    S.projects=S.projects.map(p=>p.stub?feature(p.id):p);
    if(S.ui.v!==2)Object.assign(S.ui,{left:280,right:356,upper:42,vz:1.1,view:'dub',browser:true,v:2});
    S.jobs.forEach(j=>{if(j.st==='running'||j.st==='queued')j.st='interrupted'});
    return true}catch(e){return false}
}

/* ---------- Background jobs: two at a time, cancellable, resumable ---------- */
const JOB = {}; // kind -> {ms, stages, step(job,fraction), done(job)}
function enqueue(kind,title,data={},opt={}){const j={id:uid('j'),kind,title,data,pid:S.active,pr:0,st:'queued',stage:'Waiting',at:Date.now(),ms:opt.ms||JOB[kind].ms};S.jobs.push(j);if(S.jobs.length>60)S.jobs=S.jobs.filter(x=>x.st!=='done').concat(S.jobs.filter(x=>x.st==='done').slice(-20));tickJobs();renderStatus();return j}
const live = () => S.jobs.filter(j=>j.st==='running'||j.st==='queued');
function busy(line,lang){for(const j of S.jobs)if((j.st==='running'||j.st==='queued')&&j.data.lang===lang&&(j.data.line===line||(j.data.lines&&j.data.lines.includes(line))))return j;return null}
let lastTick=performance.now();
function tickJobs(){
  const now=performance.now(),dt=now-lastTick;lastTick=now;let ch=false;
  let run=S.jobs.filter(j=>j.st==='running');
  for(const j of S.jobs)if(j.st==='queued'&&run.length<2){j.st='running';run.push(j);ch=true}
  for(const j of run){
    const K=JOB[j.kind];j.pr=Math.min(1,j.pr+Math.min(dt,400)/j.ms*S.set.simSpeed);
    if(K.stages)j.stage=K.stages[Math.min(K.stages.length-1,j.pr*K.stages.length|0)];
    const home=S.projects.find(p=>p.id===j.pid); if(j.pid&&!home&&!K.global){j.st='canceled';ch=true;continue}
    K.step?.(j,j.pr,home);
    if(S.set.failures&&j.pr>.6&&!j.tried&&['generate','export'].includes(j.kind)){j.tried=1;j.st='failed';j.err='Simulated failure: the inference worker ran out of GPU memory.';toast(j.title+' failed. The inference worker ran out of GPU memory.','bad','Retry',()=>retryJob(j.id));ch=true;continue}
    if(j.pr>=1){j.st='done';j.end=Date.now();const active=S.active;S.active=home?home.id:active;touch();try{K.done(j,home)}finally{S.active=active;touch()}U.dirty=true;queueSave();ch=true}
  }
  if(run.length||ch){renderStatus();if(!$('#jobs').hidden)renderJobs();liveProgress()}
  if(ch)refresh();
}
function retryJob(id){const j=S.jobs.find(x=>x.id===id);if(j){j.st='queued';j.pr=0;j.err=null;tickJobs();refresh()}}
// update progress bars in place, without rebuilding panels
function liveProgress(){$$('[data-job]').forEach(e=>{const j=S.jobs.find(x=>x.id===e.dataset.job);if(!j)return;const b=$('.bar>i',e);if(b)b.style.width=j.pr*100+'%';const n=$('.pct',e);if(n)n.textContent=Math.round(j.pr*100)+'%';const s=$('.stg',e);if(s)s.textContent=j.stage;$$('.step',e).forEach((d,i,a)=>{const at=j.pr*a.length;d.className='step '+(at>=i+1?'done':at>=i?'run':'');const sp=$('.sp',d);if(sp)sp.textContent=at>=i+1?'100%':at>i?Math.round((at-i)*100)+'%':''})})}

/* ---------- Feedback ---------- */
function say(m){$('#live').textContent=m}
let noteT=0;
function toast(msg,kind='pri',label,fn){if(!label&&kind!=='bad'&&kind!=='warn'&&innerWidth>=1100&&msg.length<120){U.note={msg,kind};clearTimeout(noteT);noteT=setTimeout(()=>{U.note=null;renderStatus()},6000);renderStatus();say(msg);return}const d=document.createElement('div');d.className='toast';d.style.setProperty('--c',`var(--${kind})`);d.innerHTML=`<span>${esc(msg)}</span>`;if(label){const b=document.createElement('button');b.className='btn s';b.textContent=label;b.onclick=()=>{d.remove();fn()};d.append(b)}$('#toasts').append(d);while($('#toasts').children.length>(innerWidth<700?1:2))$('#toasts').firstChild.remove();setTimeout(()=>d.remove(),label?8000:4200)}
function dialog(html,{wide,onSubmit,onOpen}={}){const d=document.createElement('dialog');if(wide)d.className='wide';d.innerHTML=html;document.body.append(d);d.addEventListener('close',()=>d.remove());d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-close]'))d.close()});const f=$('form',d);if(f)f.onsubmit=e=>{e.preventDefault();if(onSubmit(new FormData(f),f,d)!==false)d.close()};d.showModal();onOpen?.(d);paint(d);if(document.activeElement?.matches('[data-close]')){d.tabIndex=-1;d.focus()}return d}
const dlg = (title,body,foot,tag='form')=>`<${tag} class="dl"><div class="dh"><h2>${esc(title)}</h2><button type="button" class="ib" data-close aria-label="Close">${ico('x')}</button></div><div class="db">${body}</div><div class="df">${foot}</div></${tag}>`;
function confirmBox(title,body,action,fn){dialog(dlg(title,`<p class="mut">${esc(body)}</p>`,`<button type="button" class="btn" data-close>Cancel</button><button class="btn bad">${esc(action)}</button>`),{onSubmit:fn})}
function askText(title,label,val,fn){dialog(dlg(title,`<label class="fld"><span>${esc(label)}</span><input class="in" name="v" value="${esc(val)}" required autofocus></label>`,`<button type="button" class="btn" data-close>Cancel</button><button class="btn pri">Save</button>`),{onSubmit:f=>{const v=f.get('v').trim();if(!v)return false;fn(v)},onOpen:d=>$('input',d).select()})}
function textBox(title,note,text,file){const framed=window.self!==window.top;dialog(dlg(title,`<p class="mut">${esc(note)}</p><pre style="max-height:46vh;overflow:auto">${esc(text)}</pre>`,`<button type="button" class="btn" data-copy>Copy</button>${framed?'':`<button type="button" class="btn pri" data-dl>Download ${esc(file)}</button>`}`,'div'),{wide:true,onOpen:d=>{$('[data-copy]',d).onclick=()=>navigator.clipboard.writeText(text).then(()=>toast('Copied','ok'),()=>toast('The browser blocked copying. Select the text instead.','warn'));const b=$('[data-dl]',d);if(b)b.onclick=()=>{if(window.SVARA_SAVE)return window.SVARA_SAVE(file,text);const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text]));a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}}})}
let menuEl=null,menuFrom=null;
function closeMenu(){menuEl?.remove();menuEl=null;menuFrom?.setAttribute('aria-expanded','false');menuFrom=null}
// items: [label, fn, {k,disabled,danger,icon,check}] | '-' | {hd:'text'}
function openMenu(items,x,y,from){
  closeMenu();const m=document.createElement('div');m.className='menu';m.setAttribute('role','menu');
  items.filter(Boolean).forEach(it=>{if(it==='-'){m.append(document.createElement('hr'));return}if(it.hd){const h=document.createElement('div');h.className='hd';h.textContent=it.hd;m.append(h);return}const[l,fn,o={}]=it,b=document.createElement('button');b.setAttribute('role','menuitem');b.innerHTML=(o.check!==undefined?`<span style="width:14px;display:inline-grid">${o.check?ico('check'):''}</span>`:o.icon?ico(o.icon):'')+`<span>${esc(l)}</span>`+(o.k?`<span class="k">${o.k}</span>`:'');b.disabled=!!o.disabled;if(o.danger)b.className='danger';b.onclick=()=>{closeMenu();fn()};m.append(b)});
  document.body.append(m);const r=m.getBoundingClientRect();m.style.left=clamp(x,4,innerWidth-r.width-4)+'px';m.style.top=clamp(y,4,innerHeight-r.height-4)+'px';menuEl=m;menuFrom=from||null;from?.setAttribute('aria-expanded','true');$('button:not([disabled])',m)?.focus({preventScroll:true});
  m.onkeydown=e=>{const b=$$('button:not([disabled])',m),i=b.indexOf(document.activeElement);if(e.key==='ArrowDown'){e.preventDefault();b[(i+1)%b.length].focus()}else if(e.key==='ArrowUp'){e.preventDefault();b[(i-1+b.length)%b.length].focus()}else if(e.key==='Escape'){closeMenu();from?.focus()}e.stopPropagation()};
}
