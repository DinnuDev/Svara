/* ==================================================================
   5. SIMULATED DUBBING ENGINE
   Every AI result below is generated from seeds and the sample script.
   Each job kind mirrors one production service interface.
   ================================================================== */
/* ---------- Envelopes: one source of truth for waveforms, meters and sound ---------- */
function envAt(kind,seed,t,d){
  const h=(a,b)=>{let x=Math.sin(a*127.1+b*311.7)*43758.5453;return x-Math.floor(x)};
  if(kind==='speech'){const r=4.6+h(seed,3)*1.4,p=t*r,i=Math.floor(p),f=p-i;if(h(seed+9,i)<.13&&i>0)return .015;return (.3+.7*h(seed,i))*Math.pow(Math.sin(Math.PI*f),.55)*Math.min(1,t*14,Math.max(0,(d-t)*9))}
  if(kind==='music'){const b=t*1.4,f=b-Math.floor(b);return Math.min(1,t/1.5,Math.max(0,(d-t)/2.5))*(.3+.14*Math.sin(t*.45+seed)+.34*Math.exp(-4*f)*(.5+.5*h(seed,Math.floor(b)))+.1*h(seed,Math.floor(t*30)))}
  if(kind==='sfx'){const p=t*(1+h(seed,1)*2),i=Math.floor(p),f=p-i;return Math.min(1,(d-t)*4)*Math.exp(-f*3.2)*(.35+.65*h(seed,i))*(.75+.25*h(seed,Math.floor(t*70)))}
  return .13+.05*h(seed,Math.floor(t*22))+.05*Math.sin(t*.7+seed);
}
/* Peak extraction for the full-length original audio runs in a Web Worker */
function peakJob(list,d,rate){
  const n=Math.ceil(d*rate),a=new Float32Array(n);
  for(const [k,seed,s,l,g] of list)for(let i=Math.max(0,Math.floor(s*rate)),e=Math.min(n,Math.ceil((s+l)*rate));i<e;i++)a[i]=Math.min(1,Math.max(a[i],envAt(k,seed,i/rate-s,l)*g)+a[i]*.05);
  return a;
}
const mip = a=>{const m=new Float32Array(Math.ceil(a.length/16));for(let i=0;i<m.length;i++){let v=0;for(let j=i*16;j<i*16+16&&j<a.length;j++)if(a[j]>v)v=a[j];m[i]=v}return m};
function computePeaks(p){
  const v=p.clips.find(c=>trackOf(p,c.track)?.kind==='orig'); if(!v||U.peaks[p.id]||p.media.find(m=>m.id===v.asset)?.real) return;
  const d=v.dur, list=bedClips(d,p.scene).map(b=>[b.k,b.seed,b.start,b.dur,b.k==='music'?.55:.8]); sceneLines(d).forEach(l=>list.push(['speech',l.seed,l.start,l.dur,1]));
  U.peaks[p.id]={wait:1};
  const put=a=>{U.peaks[p.id]={rate:50,a,m:mip(a)};TL.draw()};
  try{const w=new Worker(URL.createObjectURL(new Blob([envAt.toString()+';'+peakJob.toString()+';onmessage=e=>{const a=peakJob(...e.data);postMessage(a,[a.buffer])}'],{type:'text/javascript'})));w.onmessage=e=>{put(e.data);w.terminate()};w.onerror=()=>{put(peakJob(list,d,50))};w.postMessage([list,d,50])}catch(e){put(peakJob(list,d,50))}
}
/* ---------- Sample scene content, repeated to fill longer media ---------- */
function sceneLines(d){const out=[];for(let o=0,r=0;o<d;o+=SCENE_LEN,r++)SCENE.forEach((s,k)=>{const j=r?(hash(r,k)-.5)*1.2:0,start=+(o+s[1]+j).toFixed(3);if(start+s[2]<d)out.push({k,spk:s[0],start,dur:s[2],emotion:s[3],conf:r?+(.72+hash(r+5,k)*.27).toFixed(2):s[4],seed:Math.round(hash(r+1,k+1)*1e4)})});return out}
function bedClips(d){const out=[{k:'ambient',start:0,dur:d,seed:3,label:'Night rain'}];for(let o=0,r=0;o<d;o+=SCENE_LEN,r++){const a=(l,s,n,x)=>{const du=Math.min(n,d-o-s);if(du>1)out.push({k:x,start:o+s,dur:du,seed:7+r*3+s,label:l})};a('Theme, strings',0,23,'music');a('Theme, low piano',33,17,'music');a('Theme, full',58,30,'music');a('Footsteps',2,3.4,'sfx');a('Station bell',22.4,2,'sfx');a('Train arriving',47.5,11,'sfx');a('Horn',60,1.6,'sfx');a('Doors',73,2.2,'sfx')}return out}

/* ---------- Media ---------- */
function addClip(p,o){const c={id:uid('c'),start:0,dur:1,in:0,gain:0,fi:0,fo:0,...o};p.clips.push(c);return c}
function placeMedia(p,m,at){
  const video=!m.audio, main=T1(p,'video'), empty=!p.clips.some(c=>c.track===main.id);
  if(video&&empty){addClip(p,{track:main.id,start:0,dur:m.dur,label:m.name,asset:m.id});const o=T1(p,'orig');if(o&&m.ch)addClip(p,{track:o.id,start:0,dur:m.dur,label:'Original audio, '+m.name,asset:m.id});p.scene=m.scene||'platform';return}
  S.ui.view='all';if(video){const v2=p.tracks.find(t=>t.kind==='video'&&t!==main)||p.tracks[0];v2.vis=true;addClip(p,{track:v2.id,start:at??U.t,dur:m.dur,label:m.name,asset:m.id});return}
  const t=T1(p,'music');addClip(p,{track:t.id,start:at??U.t,dur:m.dur,label:m.name,asset:m.id,seed:m.seed||9});
}
function fakeAsset(f){const[n,d,r,fps,ch,sr,gb,scene,err]=f;return {id:uid('m'),name:n,dur:d,res:r,fps,ch,sr,gb,scene,err:err||null,ext:n.split('.').pop().toUpperCase(),audio:AUDIO_EXT.includes(n.split('.').pop().toUpperCase()),path:'/Volumes/Media/'+n,hash:'b3:'+Math.round(hash(n.length,d)*1e12).toString(16),seed:Math.round(hash(n.length,2)*99),proxy:false}}
JOB.import={ms:1500,stages:['Reading container','Checking streams','Hashing for duplicate check','Linking media'],done(j,p){
  const m=j.data.asset,dupe=p.media.find(x=>x.name===m.name&&x.gb===m.gb);
  if(dupe){toast(m.name+' is already in this project. The existing link was kept.','warn');return}
  const b=JSON.stringify(p);p.media.push(m);U.asset=m.id;
  if(m.err){j.st='failed';j.err=m.err;toast(m.name+' can’t be used. '+m.err,'bad')}else{const first=!m.audio&&!p.clips.length;if(first)placeMedia(p,m);toast(first?m.name+' linked and placed on V1. Next, analyze it.':m.name+' linked to the project','ok',first?'Analyze media':null,()=>ACT.analyze())}
  commit('Import '+m.name,b);computePeaks(p);if(S.active===j.pid)TL.fit()}};
async function importReal(files){
  for(const f of files){
    const ext=f.name.split('.').pop().toUpperCase(),a={...fakeAsset([f.name,0,'',0,2,48000,f.size/1e9,'platform']),path:f.name+' (chosen in this browser)',real:true};a.scene=a.audio?'':'real:'+a.id;
    if(!FORMATS.includes(ext))a.err=ext+' is not a supported format. Use '+FORMATS.join(', ')+'.';
    else{const url=URL.createObjectURL(f),el=document.createElement(a.audio?'audio':'video');el.preload='metadata';
      const ok=await new Promise(r=>{el.onloadedmetadata=()=>r(true);el.onerror=()=>r(false);setTimeout(()=>r(false),6000);el.src=url});
      if(ok&&isFinite(el.duration)){a.dur=el.duration;a.res=a.audio?'':`${el.videoWidth}x${el.videoHeight}`;U.urls[a.id]=url;a.fps=a.audio?0:null;a.sr=null;a.ch=2;if(!a.audio)await new Promise(r=>{el.onseeked=()=>{const c=document.createElement('canvas');c.width=320;c.height=180;try{const k=Math.max(320/el.videoWidth,180/el.videoHeight),w=el.videoWidth*k,h=el.videoHeight*k;c.getContext('2d').drawImage(el,160-w/2,90-h/2,w,h);POSTER.set(a.id,c)}catch(e){}r()};setTimeout(r,3000);el.currentTime=Math.min(el.duration*.3,30)})}
      else{a.dur=SCENE_LEN;a.res=a.audio?'':'Unknown';a.fps=null;a.sr=null;a.noplay=true}}
    if(f.size<9e7&&U.urls[a.id]&&P()){const pid=S.active;f.arrayBuffer().then(b=>audioCtx().decodeAudioData(b)).then(buf=>{const r=50,ch=buf.getChannelData(0),st=buf.sampleRate/r|0,out=new Float32Array(Math.ceil(ch.length/st));let mx=.01;for(let i=0;i<out.length;i++){let v=0;for(let j=0;j<st;j+=4){const x=Math.abs(ch[i*st+j]||0);if(x>v)v=x}out[i]=v;if(v>mx)mx=v}for(let i=0;i<out.length;i++)out[i]/=mx;U.peaks[pid]={rate:r,a:out,m:mip(out),real:1};TL.draw()}).catch(()=>{})}
    enqueue('import','Import '+f.name,{asset:a});
  }
}
/* ---------- Analysis ---------- */
JOB.analyze={ms:7600,stages:ANALYSIS,done(j,p){
  const b=JSON.stringify(p),v=p.clips.find(c=>c.track===T1(p,'video').id);if(!v){toast('Analysis stopped: there is no video on V1.','bad');return}
  populate(p,v.dur,v.start);commit('Analyze media',b);
  const real=p.media.find(m=>m.id===v.asset)?.real;
  toast(`Analysis finished: ${p.speakers.length} speakers and ${plural(p.lines.length,'line')}.`+(real?' Lines come from the sample script, not your file.':''),'ok');
  if(S.active===p.id){touch();const f=ix().order[0];if(f)selectLine(f.id)}}};
function populate(p,d,off=0,voices){
  const a2=T1(p,'dialogue'),beds={music:T1(p,'music'),sfx:T1(p,'sfx'),ambient:T1(p,'ambient')};
  const drop=new Set(p.tracks.filter(t=>['dialogue','sfx','ambient','dub'].includes(t.kind)||t.kind==='music').map(t=>t.id));p.clips=p.clips.filter(c=>!drop.has(c.track)||c.asset);p.lines=[];
  p.speakers=[0,1,2].map(i=>{let vid=voices?.[i];if(!vid){vid=uid('v');S.voices.push({...VOICE_SEED[i],id:vid,name:'Speaker '+pad(i+1)+' ('+p.name.slice(0,18)+')',consent:{status:'none',holder:'',ref:'',date:''}})}return {id:'s'+(i+1),name:'Speaker '+pad(i+1),color:SPK_COLORS[i],voice:vid}});
  sceneLines(d).forEach(s=>{const id=uid('l');p.lines.push({id,spk:'s'+(s.spk+1),text:lookup([{k:s.k,a:0,b:1}],p.src),refs:[{k:s.k,a:0,b:1}],emotion:s.emotion,conf:s.conf,seed:s.seed,tr:{}});addClip(p,{track:a2.id,start:off+s.start,dur:s.dur,line:id,seed:s.seed})});
  bedClips(d).forEach(b=>beds[b.k]&&addClip(p,{track:beds[b.k].id,start:off+b.start,dur:b.dur,label:b.label,seed:b.seed,fi:b.k==='music'?1.5:0,fo:b.k==='music'?2:0}));
  p.analyzed=true;p.detected={lang:p.src,conf:.98};const o=T1(p,'orig'),v=p.clips.find(c=>c.track===T1(p,'video').id),real=p.media.find(m=>m.id===v?.asset)?.real;
  if(o)o.mute=!real; if(real)[a2,...Object.values(beds)].forEach(t=>t&&(t.mute=true));
}
/* ---------- Translation ---------- */
function translateLine(p,l,lang){const o=p.trOpt,t=TR(l,lang);let alt=-1;if(o.formal==='Formal')alt=1;let s=lookup(l.refs,lang,alt);if(s===null)s=lookup(l.refs,'en',alt);if(o.lip&&alt<0&&ALTS[lang]&&estimate(s,lang)>slot(l).own+slot(l).gap-.1)s=lookup(l.refs,lang,0);t.text=t.auto=s;t.edited=false;t.approved=false}
JOB.translate={ms:1100,stages:['Reading surrounding lines','Translating','Checking length against the shot'],done(j,p){const b=JSON.stringify(p),l=p.lines.find(x=>x.id===j.data.line);if(!l)return;translateLine(p,l,j.data.lang);commit('Translate line',b)}};
/* ---------- Voice generation ---------- */
const engineFor = lang => {const sel=S.models.find(m=>m.id===S.set.engine);if(sel)return sel;return S.models.find(m=>m.cat===3&&m.inst&&m.langs.includes(lang)&&(m.com||!S.set.commercial))||null};
function voiceGate(l,lang){ // reasons a take can't be generated, each with its fix
  const p=P(),sp=p.speakers.find(s=>s.id===l.spk),v=V(vsOf(l,lang).profile||sp?.voice),e=engineFor(lang),pk=S.packs[lang],t=trRead(l,lang);
  if(!t.text)return{why:'Translate this line first.',act:'translate',label:'Translate'};
  if(!v)return{why:'This speaker has no voice profile.',act:'goSpeakers',label:'Choose a profile'};
  if(v.consent.status!=='ok')return{why:`Nobody has confirmed permission to clone ${v.name}’s voice.`,act:'consent',arg:v.id,label:'Record permission'};
  if(!e)return{why:`No installed cloning model supports ${L(lang).name}${S.set.commercial?' under a commercial licence':''}.`,act:'goModels',label:'Open AI models'};
  if(!e.langs.includes(lang))return{why:`${e.name} doesn’t support ${L(lang).name}.`,act:'engineAuto',label:'Choose automatically'};
  if(S.set.commercial&&!e.com)return{why:`The ${e.name} licence is non-commercial, and this workspace is set to commercial use.`,act:'engineAuto',label:'Choose automatically'};
  if(pk&&pk.c.tts.st!=='installed')return{why:`The ${L(lang).name} voice component isn’t installed.`,act:'installTts',arg:lang,label:'Install it'};
  return null;
}
function makeTake(p,l,lang,vs,i){
  const t=TR(l,lang),sp=p.speakers.find(s=>s.id===l.spk),v=V(vs.profile||sp.voice),e=engineFor(lang),n=t.takes.reduce((m,x)=>Math.max(m,x.n),0)+1,seed=Math.round(hash(l.seed+n*13,lang.charCodeAt(0)+lang.charCodeAt(1))*1e5),r=k=>hash(seed,k)-.5;
  let d=estimate(t.text,lang,vs)*(1+r(1)*.1);const own=slot(l).own;if(p.trOpt.lip&&d>own)d=Math.max(own,d*.92);
  const sc=(a,b)=>Math.round(clamp(a+b*8,41,98));
  return {id:uid('k'),n,seed,text:t.text,dur:+d.toFixed(2),settings:{...vs,profile:v.id},at:Date.now(),model:e.name,ver:e.ver,profile:v.name,
    scores:{sim:sc(68+vs.sim*.28-Math.abs(vs.pitch)*2.2-(vs.delivery==='Shouting'||vs.delivery==='Whispering'?4:0),r(2)),nat:sc(95-Math.max(0,vs.sim-80)*.45-Math.abs(vs.speed-1)*34,r(3)),pros:sc(66+vs.expr*.2+vs.emo*.12,r(4)),pron:sc(76+vs.pron*.2,r(5))},file:`Media/Generated/${lang}/${l.id}_t${n}.wav`};
}
const rank = k=>k.scores.sim*.4+k.scores.nat*.3+k.scores.pros*.2+k.scores.pron*.1;
JOB.generate={ms:2600,stages:['Loading speaker embedding','Planning target-language prosody','Synthesizing takes','Vocoding','Scoring similarity'],done(j,p){
  const b=JSON.stringify(p),{line,lang,vs}=j.data,l=p.lines.find(x=>x.id===line);if(!l)return;for(let i=0;i<vs.takes;i++)TR(l,lang).takes.push(makeTake(p,l,lang,vs,i));commit(`Generate ${plural(vs.takes,'take')}`,b);
  if(S.active===p.id&&U.line===line&&p.lang===lang)U.itab='takes';toast(`${plural(vs.takes,'take')} ready for line ${ix().no.get(line)+1}. Listen, then choose one.`,'ai')}};
function setTake(p,l,lang,id){
  const t=TR(l,lang),k=t.takes.find(x=>x.id===id);if(!k)return;t.active=id;
  let tr=langTrack(p,lang);if(!tr){tr=dubTrack(lang);p.tracks.push(tr)}
  const s=srcClip(l),old=p.clips.find(c=>c.track===tr.id&&c.line===l.id);
  if(old){old.dur=k.dur;old.take=id;old.seed=k.seed;old.in=0}else addClip(p,{track:tr.id,start:s.start,dur:k.dur,line:l.id,take:id,seed:k.seed,fi:.02,fo:.05});
}
JOB.batch={ms:6000,stages:['Loading speaker embeddings','Translating','Synthesizing','Choosing takes','Aligning to picture'],
  step(j,f,p){if(!p)return;const n=Math.floor(f*j.data.lines.length);j.data.at=j.data.at||0;if(j.data.at>=n)return;j.data.before=j.data.before||JSON.stringify(p);const act=S.active;S.active=p.id;touch();
    while(j.data.at<n){const id=j.data.lines[j.data.at++],l=p.lines.find(x=>x.id===id);if(!l||!srcClip(l))continue;const lang=j.data.lang,t=TR(l,lang);if(!t.text)translateLine(p,l,lang);if(j.data.voice&&!voiceGate(l,lang)){const vs=vsOf(l,lang),ks=[makeTake(p,l,lang,vs,0)];t.takes.push(ks[0]);ks.push(makeTake(p,l,lang,vs,1));t.takes.push(ks[1]);setTake(p,l,lang,ks.sort((a,b)=>rank(b)-rank(a))[0].id);touch()}}
    S.active=act;touch();if(act===p.id)TL.draw()},
  done(j,p){this.step(j,1,p);if(j.data.voice&&p.monitor!==j.data.lang)setMonitor(p,j.data.lang);const skipped=p.lines.filter(l=>j.data.lines.includes(l.id)&&!l.tr[j.data.lang]?.active);if(j.data.before)commit(j.data.voice?'Dub remaining lines':'Translate remaining lines',j.data.before);delete j.data.before;const n=j.data.lines.length-skipped.length;
    if(!j.data.voice)toast(`${plural(j.data.lines.length,'line')} translated into ${L(j.data.lang).name}.`,'ok');else toast(`${plural(n,'line')} dubbed into ${L(j.data.lang).name}.`+(skipped.length?` ${skipped.length} skipped: ${voiceGate(skipped[0],j.data.lang)?.why||'no voice'}`:''),skipped.length?'warn':'ok')}};
/* ---------- Voice profiles, packs, models, export ---------- */
JOB.profile={ms:3200,global:1,stages:['Isolating clean speech','Extracting speaker embedding','Measuring pitch and texture','Saving profile'],done(j){S.voices.push(j.data.voice);toast(j.data.voice.name+' is ready in the voice library.','ok')}};
JOB.pack={ms:3000,global:1,stages:['Downloading','Checking signature','Installing'],done(j){const{lang,comp,update}=j.data,p=S.packs[lang];if(update){p.update=false;p.ver=p.ver.replace(/\d+$/,x=>+x+1)}else p.c[comp].st='installed';toast(`${L(lang).name} ${update?'pack updated':COMPONENTS[comp].toLowerCase()+' installed'}.`,'ok')}};
JOB.verify={ms:1500,global:1,stages:['Hashing files','Comparing manifest'],done(j){toast(j.data.name+' passed verification. All files match the manifest.','ok')}};
JOB.model={ms:4200,global:1,stages:['Downloading weights','Checking signature','Running a self-test'],done(j){const m=S.models.find(x=>x.id===j.data.model);m.inst=1;if(!S.models.some(x=>x.cat===m.cat&&x.use))m.use=1;toast(m.name+' installed.','ok')}};
JOB.export={ms:7000,stages:['Rendering mix','Measuring loudness','Normalizing','Encoding audio','Writing container','Checking video hash'],done(j,p){p.exports.unshift({...j.data,at:Date.now()});p.touched=true;toast(`${j.data.file} finished. ${j.data.copy?'The video stream was copied without re-encoding.':''} This is a simulated export, so no file was written.`,'ok')}};

/* ---------- Seed projects ---------- */
function seedState(){
  S={v:1,langs:{...LANG_SEED},voices:JSON.parse(JSON.stringify(VOICE_SEED)),models:JSON.parse(JSON.stringify(MODEL_SEED)),packs:packSeed(),jobs:[],projects:[],open:[],active:null,page:'home',
    ui:{pps:11,vz:1.1,snap:true,left:280,right:356,upper:42,view:'dub',browser:true,v:2},
    set:{autosave:true,mode:'Offline',gpu:'Auto-detect',engine:'auto',commercial:true,failures:false,simSpeed:1,subs:true,proxy:true,cache:'~/Svara/Cache',cacheGb:18.6,cores:8,backups:10}};
  const p=mkProject({name:'Aakhri Platform',targets:['te','ta','en'],modified:Date.now()-26*6e4,gb:4.9});S.projects.push(p);S.active=p.id;S.open=[p.id];
  const m=fakeAsset(FAKE_FILES[0]);p.media.push(m,fakeAsset(FAKE_FILES[6]),fakeAsset(FAKE_FILES[11]));placeMedia(p,m);populate(p,90,0,['v1','v2','v3']);
  p.speakers.forEach((s,i)=>s.name=['Meera','Arjun','Station master'][i]);p.speakers.forEach((s,i)=>s.color=SPK_COLORS[i]);touch();
  const fill=(lang,nText,nVoice)=>p.lines.forEach((l,i)=>{if(i>=nText)return;touch();const t=TR(l,lang);t.text=t.auto=lookup(l.refs,lang);if(i<nVoice&&!voiceGate(l,lang)){const vs=vsOf(l,lang),a=makeTake(p,l,lang,vs,0);t.takes.push(a);const b=makeTake(p,l,lang,vs,1);t.takes.push(b);setTake(p,l,lang,(rank(a)>rank(b)?a:b).id);touch()}});
  fill('te',9,8);fill('ta',7,4);fill('en',4,0);setMonitor(p,'te');
  S.projects.push(feature());
  const k=mkProject({name:'Coastal Kitchen S02E04',src:'en',targets:['hi','es'],res:'1920x1080',fps:25,modified:Date.now()-3*864e5,created:Date.now()-5*864e5,scene:'kitchen',gb:6.3});const km=fakeAsset(FAKE_FILES[3]);k.media.push(km);placeMedia(k,km);S.projects.push(k);
  const h=mkProject({name:'Investor keynote',src:'en',targets:['ja','de'],res:'1920x1080',fps:30,modified:Date.now()-16*864e5,created:Date.now()-30*864e5,scene:'hall',gb:2.2});S.projects.push(h);touch();
  const t=Date.now();[['export','Export Aakhri_Platform_ta.mov',52],['batch','Dub 7 lines into Telugu',74],['analyze','Analyze Aakhri_Platform_R1.mov',96],['pack','Install Telugu voice component',190]].forEach(([kind,title,m],i)=>S.jobs.push({id:'s'+i,kind,title,data:{},pid:p.id,pr:1,st:i===0?'canceled':'done',stage:'',at:t-m*6e4,end:t-m*6e4+4e4,ms:1}));
}
function feature(id){ // 2 h 14 m film with 1,000+ lines, to exercise timeline virtualization
  const p=mkProject({...(id?{id}:{}),name:'Monsoon Files (feature)',targets:['te','kn','bn'],modified:Date.now()-2*864e5,created:Date.now()-9*864e5,scene:'street',gb:58.4,gen:1});
  const keep=S.active;const m=fakeAsset(FAKE_FILES[2]);p.media.push(m);placeMedia(p,m);p.scene='street';populate(p,8040,0,['v1','v2','v3']);p.speakers.forEach((s,i)=>s.name=['Meera','Arjun','Station master'][i]);
  const tr=langTrack(p,'te'),src=new Map(p.clips.filter(c=>c.line).map(c=>[c.line,c]));
  p.lines.slice(0,640).forEach(l=>{const c=src.get(l.id);l.tr.te={text:lookup(l.refs,'te'),takes:[],active:null};l.tr.te.auto=l.tr.te.text;if(l.spk==='s3')return;const d=+Math.min(c.dur*1.12,estimate(l.tr.te.text,'te')).toFixed(2),k={id:l.id+'k',n:1,seed:l.seed+5,text:l.tr.te.text,dur:d,settings:{...VOICE_DEFAULT,emotion:l.emotion,profile:l.spk==='s1'?'v1':'v2'},at:Date.now()-864e5,model:'IndicF5',ver:'1.0',profile:l.spk==='s1'?'Meera':'Arjun',scores:{sim:88,nat:90,pros:84,pron:91},file:`Media/Generated/te/${l.id}_t1.wav`};l.tr.te.takes.push(k);l.tr.te.active=k.id;p.clips.push({id:l.id+'d',track:tr.id,start:c.start,dur:d,in:0,gain:0,fi:.02,fo:.05,line:l.id,take:k.id,seed:k.seed})});
  S.active=keep;setMonitor(p,'te');return p;
}
function setMonitor(p,m){p.monitor=m;p.tracks.forEach(t=>{if(t.kind==='dub')t.mute=t.lang!==m});const a=T1(p,'dialogue');if(a&&!p.media.some(x=>x.real))a.mute=m!=='orig';}

/* ==================================================================
   6. AUDIO: transport clock and Web Audio placeholder sound
   ================================================================== */
const AU={ctx:null,ch:new Map(),buf:new Map(),src:[],done:new Set()};
function audioCtx(){if(!AU.ctx){const C=window.AudioContext||window.webkitAudioContext;AU.ctx=new C();const c=AU.ctx;AU.lim=c.createDynamicsCompressor();AU.out=c.createGain();AU.lim.connect(AU.out).connect(c.destination);AU.rev=c.createConvolver();const n=c.sampleRate*1.4|0,b=c.createBuffer(2,n,c.sampleRate);for(let k=0;k<2;k++){const d=b.getChannelData(k);for(let i=0;i<n;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/n,3)*.35}AU.rev.buffer=b;AU.rev.connect(AU.lim)}return AU.ctx}
const anySolo = p=>p.tracks.some(t=>t.solo);
const audible = (p,t)=>!t.mute&&t.vis!==false&&(!anySolo(p)||t.solo);
const trackGain = (p,t)=>audible(p,t)?db2g(t.vol+t.gain):0;
function chain(t){let n=AU.ch.get(t.id);if(n)return n;const c=audioCtx(),f=(ty,fr)=>{const b=c.createBiquadFilter();b.type=ty;b.frequency.value=fr;return b};n={hp:f('highpass',20),lo:f('lowshelf',180),mid:f('peaking',1600),hi:f('highshelf',6000),comp:c.createDynamicsCompressor(),g:c.createGain(),pan:c.createStereoPanner(),send:c.createGain()};n.hp.connect(n.lo).connect(n.mid).connect(n.hi).connect(n.comp).connect(n.g).connect(n.pan).connect(AU.lim);n.pan.connect(n.send).connect(AU.rev);AU.ch.set(t.id,n);return n}
function updateMix(){
  const p=P();if(!AU.ctx||!p)return;const at=AU.ctx.currentTime,set=(a,v)=>a.setTargetAtTime(v,at,.015);
  p.tracks.forEach(t=>{if(t.kind==='video')return;const n=chain(t);set(n.g.gain,trackGain(p,t));set(n.pan.pan,t.pan/100);set(n.lo.gain,t.fx.lo);set(n.mid.gain,t.fx.mid);set(n.hi.gain,t.fx.hi);set(n.hp.frequency,20+t.fx.nr*1.6);set(n.send.gain,t.fx.rev/100);n.comp.threshold.value=-t.fx.comp*.4;n.comp.ratio.value=1+t.fx.comp/12});
  set(AU.out.gain,db2g(p.master.vol)*.8);AU.lim.threshold.value=p.master.limit?p.master.ceil:0;AU.lim.ratio.value=p.master.limit?20:1;
}
/* A formant tone that babbles in time with the waveform. It marks where speech falls; it is not speech. */
function voiceBuf(seed,d,mean,vs={}){
  const key=['v',seed,d.toFixed(2),mean,vs.breath,vs.pitch].join();if(AU.buf.has(key))return AU.buf.get(key);const c=audioCtx(),sr=22050,n=Math.max(1,sr*d|0),b=c.createBuffer(1,n,sr),o=b.getChannelData(0),VW=[[730,1090,2440],[530,1840,2480],[390,1990,2550],[570,840,2410],[300,870,2240],[660,1720,2410]];
  let ph=0;const z=[0,0,0,0,0,0],co=[0,0,0,0,0,0];const r=4.6+hash(seed,3)*1.4,f=mean*Math.pow(2,(vs.pitch||0)/12),br=(vs.breath??20)/100*.25,sc=mean>170?1.14:1;let e=0,f0=f;
  for(let i=0;i<n;i++){const t=i/sr;if(i%64===0){const s=Math.floor(t*r),v=VW[hash(seed+4,s)*6|0];for(let k=0;k<3;k++){const bw=70+k*40,R=Math.exp(-Math.PI*bw/sr);co[k*2]=2*R*Math.cos(2*Math.PI*v[k]*sc/sr);co[k*2+1]=-R*R}e=envAt('speech',seed,t,d);f0=f*(1.12-.2*t/d+.13*(hash(seed,s)-.5)+.02*Math.sin(t*33))}
    ph+=f0/sr;ph-=Math.floor(ph);const x=((ph<.6?ph/.6:(1-ph)/.4)-.5)*(1-br)+(Math.random()-.5)*br*2;let y=0;for(let k=0;k<3;k++){const v=x+co[k*2]*z[k*2]+co[k*2+1]*z[k*2+1];z[k*2+1]=z[k*2];z[k*2]=v;y+=v*[.05,.03,.015][k]}o[i]=y*e*.55}
  AU.buf.set(key,b);if(AU.buf.size>60)AU.buf.delete(AU.buf.keys().next().value);return b}
function bedBuf(kind,seed,d,off){const len=Math.min(d-off,30),key=[kind,seed,off.toFixed(1),len.toFixed(1)].join();if(AU.buf.has(key))return AU.buf.get(key);const c=audioCtx(),sr=16000,n=Math.max(1,sr*len|0),b=c.createBuffer(1,n,sr),o=b.getChannelData(0),CH=[[110,165,220,261.6],[87.3,130.8,220,261.6],[98,146.8,196,246.9],[82.4,123.5,196,246.9]];let lp=0,e=0;
  for(let i=0;i<n;i++){const t=off+i/sr;if(i%80===0)e=envAt(kind,seed,t,d);if(kind==='music'){const h=CH[(t/4|0)%4];let y=0;for(const q of h)y+=Math.sin(6.2832*q*t)+.3*Math.sin(12.566*q*t);o[i]=y*.045*e}else{lp+=(Math.random()*2-1-lp)*(kind==='sfx'?.22:.5);o[i]=lp*e*(kind==='sfx'?.7:.35)}}
  AU.buf.set(key,b);return b}
const kindOf = t=>({dialogue:'speech',dub:'speech',music:'music',sfx:'sfx',ambient:'ambient'})[t.kind];
function meanOf(p,l,k){const v=V(k?.settings?.profile||p.speakers.find(s=>s.id===l?.spk)?.voice);return v?.mean||150}
function schedule(t){ // look ahead a quarter second and start clips on the audio clock
  const p=P(),x=ix(),c=AU.ctx;if(!c)return;
  p.tracks.forEach(tr=>{const k=kindOf(tr);if(!k||!audible(p,tr))return;const a=x.by.get(tr.id);for(const cl of a){if(cl.start>t+.25*U.rate)break;const off0=Math.max(0,t-cl.start);if(cl.start+cl.dur<=t+.03)continue;const seg=k==='speech'?0:Math.floor(off0/30),key=cl.id+(k==='speech'?'':':'+seg);if(AU.done.has(key))continue;AU.done.add(key);
    const l=cl.line&&x.line.get(cl.line),take=cl.take&&l?.tr[tr.lang]?.takes.find(z=>z.id===cl.take);let b,off=off0+cl.in,when=c.currentTime+Math.max(0,cl.start-t)/U.rate;
    if(k==='speech')b=voiceBuf(cl.seed,Math.max(cl.dur+cl.in,.2),meanOf(p,l,take),take?.settings);else{b=bedBuf(k,cl.seed||5,cl.dur,off0);off=0}
    const s=c.createBufferSource(),g=c.createGain();s.buffer=b;s.playbackRate.value=U.rate;const v=db2g(cl.gain);g.gain.setValueAtTime(off0<cl.fi&&cl.fi?v*off0/cl.fi:v,when);if(cl.fi>off0)g.gain.linearRampToValueAtTime(v,when+(cl.fi-off0)/U.rate);const left=cl.dur-off0;if(cl.fo&&left>cl.fo){g.gain.setValueAtTime(v,when+(left-cl.fo)/U.rate);g.gain.linearRampToValueAtTime(0,when+left/U.rate)}
    s.connect(g).connect(chain(tr).hp);s.start(when,Math.min(off,b.duration),Math.min(left,b.duration)+.01);AU.src.push(s);s.onended=()=>{AU.src=AU.src.filter(z=>z!==s)}}});
}
function hush(){AU.src.forEach(s=>{try{s.stop()}catch(e){}});AU.src=[];AU.done.clear()}
let base=0,baseT=0;
function play(){const p=P();if(!p||!p.clips.length){toast('There is nothing to play yet. Import a video first.','warn');return}stopPreview();if(U.t>=ix().dur-.05)U.t=0;try{audioCtx().resume();updateMix()}catch(e){}U.playing=true;base=performance.now();baseT=U.t;AU.done.clear();renderTransport();requestAnimationFrame(frame)}
function pause(){U.playing=false;hush();$('#vid').pause();U.meters={};renderTransport();paintMeters()}
function seek(t,snapF){const p=P();if(!p)return;const f=p.fps||24;U.t=clamp(snapF?Math.round(t*f)/f:t,0,ix().dur);if(U.playing){hush();base=performance.now();baseT=U.t}syncTime()}
function frame(now){
  if(!U.playing)return;const p=P();if(!p){pause();return}U.t=baseT+(now-base)/1000*U.rate;
  if(U.t>=ix().dur){U.t=ix().dur;pause();syncTime();return}
  try{schedule(U.t)}catch(e){}meterTick(p);paintMeters();syncTime(true);requestAnimationFrame(frame);
}
function meterTick(p){const x=ix();let sum=0;p.tracks.forEach(t=>{const g=trackGain(p,t);let v=0;if(g){const a=x.by.get(t.id);if(t.kind==='orig'){const pk=U.peaks[p.id];if(pk?.a&&a.length)v=pk.a[(U.t-a[0].start)*pk.rate|0]||0}else{const k=kindOf(t);if(k)for(const c of a){if(c.start>U.t)break;if(c.start+c.dur>U.t)v=Math.max(v,envAt(k,c.seed||5,U.t-c.start,c.dur)*db2g(c.gain))}}}v*=g;sum+=v*v;U.meters[t.id]=Math.max(v,(U.meters[t.id]||0)*.86)});U.meters.master=Math.max(Math.sqrt(sum)*db2g(p.master.vol),(U.meters.master||0)*.86);if(p.master.limit)U.meters.master=Math.min(U.meters.master,db2g(p.master.ceil))}
const mPct = v=>v<=.001?0:clamp((20*Math.log10(v)+54)/54*100,0,100);
function paintMeters(){$$('[data-meter]').forEach(e=>{const v=mPct(U.meters[e.dataset.meter]||0);e.firstElementChild.style.clipPath=`inset(${100-v}% 0 0 0)`;const b=e.children[1];if(b){const h=U.peakHold[e.dataset.meter]=Math.max(v,(U.peakHold[e.dataset.meter]||0)-(U.playing?.35:100));b.style.bottom=h+'%'}})}
/* Single-take audition */
function stopPreview(){if(U.preview){try{U.preview.s.stop()}catch(e){}const k=U.preview;U.preview=null;clearTimeout(k.tm);renderPreviewState()}}
function audition(id,seed,d,mean,vs){if(U.preview?.id===id){stopPreview();return}stopPreview();if(U.playing)pause();try{const c=audioCtx();c.resume();updateMix();const s=c.createBufferSource();s.buffer=voiceBuf(seed,d,mean,vs);s.connect(AU.lim);s.start();U.preview={id,s,at:performance.now(),d,tm:setTimeout(stopPreview,d*1000)}}catch(e){toast('This browser blocked audio. Click play again.','warn')}renderPreviewState();requestAnimationFrame(tickPrev)}
function tickPrev(){if(!U.preview)return;$$(`[data-wave="${U.preview.id}"]`).forEach(c=>drawWave(c,(performance.now()-U.preview.at)/1000/U.preview.d));requestAnimationFrame(tickPrev)}
function renderPreviewState(){$$('[data-aud]').forEach(b=>{const on=U.preview?.id===b.dataset.aud;b.innerHTML=ico(on?'stop':'play')+(b.dataset.lbl?`<span>${on?'Stop':b.dataset.lbl}</span>`:'')});$$('[data-wave]').forEach(c=>drawWave(c))}
function hidpi(c){const w=c.clientWidth,h=c.clientHeight,d=Math.min(2,devicePixelRatio||1);if(c.width!==(w*d|0)||c.height!==(h*d|0)){c.width=w*d;c.height=h*d}const g=c.getContext('2d');g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);return [g,w,h]}
function drawWave(c,pos){const [g,w,h]=hidpi(c),seed=+c.dataset.seed,d=+c.dataset.dur;for(let x=0;x<w;x+=3){const a=Math.max(.03,envAt('speech',seed,x/w*d,d))*h*.46;g.fillStyle=pos!==undefined&&x/w<pos?'#efe7ff':c.dataset.col||'#a986f0';g.fillRect(x,h/2-a,2,a*2)}}
function paint(root=document){$$('[data-wave]',root).forEach(c=>drawWave(c));$$('canvas[data-scene]',root).forEach(c=>{const [g,w,h]=hidpi(c);if(w)drawScene(g,w,h,+c.dataset.t||34,c.dataset.scene)});$$('canvas[data-prosody]',root).forEach(drawProsody)}
