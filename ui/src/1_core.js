'use strict';
/* ==================================================================
   1. CORE: helpers, project documents, undo, saving, jobs.
   Nothing in this interface is sample data. Projects, languages, voices and progress all come from the desktop side.
   ================================================================== */
const TA = window.__TAURI__, call = (cmd, args) => TA.core.invoke(cmd, args);
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), pad = (n, l = 2) => String(n).padStart(l, '0');
let _u = 0; const uid = p => p + Date.now().toString(36) + (_u++).toString(36);
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const tc = t => { t = Math.max(0, t); const d = Math.floor(t * 10 + 1e-4) % 10; return `${t >= 3600 ? (t / 3600 | 0) + ':' : ''}${pad((t / 60 | 0) % 60)}:${pad(Math.floor(t + 1e-4) % 60)}.${d}`; };
const parseTC = s => { const p = s.trim().split(':').map(Number); return p.length > 3 || p.some(x => !Number.isFinite(x) || x < 0) ? null : p.reduce((a, b) => a * 60 + b, 0); };
const long = s => s >= 3600 ? `${s / 3600 | 0} h ${pad((s / 60 | 0) % 60)} min` : s >= 60 ? `${s / 60 | 0} min ${pad(Math.round(s) % 60)} s` : `${Math.round(s)} s`;
const mb = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
const ago = ts => { const m = (Date.now() - ts) / 6e4; return m < 1 ? 'Just now' : m < 60 ? `${m | 0} min ago` : m < 1440 ? `${m / 60 | 0} h ago` : m < 2880 ? 'Yesterday' : new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };
const db = v => Math.pow(10, v / 20), bytes = b64 => b64 ? Uint8Array.from(atob(b64), c => c.charCodeAt(0)) : null;
const names = new Intl.DisplayNames(['en'], { type: 'language' });
const langName = id => { const l = L(id); if (l) return l.name; try { return names.of(id); } catch { return id; } };

const ICON = {
  logo:'<path d="M2 9v-2M5 12V4M8 14V2M11 11V5M14 9V7" stroke="#45b3dc" stroke-width="1.8"/><path d="M8 14V2M11 11V5" stroke="#a986f0" stroke-width="1.8"/>',
  home:'<path d="M2.5 7.5 8 3l5.5 4.5V13h-4V9.5h-3V13h-4z"/>',folder:'<path d="M2 4h4l1.5 1.5H14V13H2z"/>',film:'<path d="M2 3h12v10H2zM5 3v10M11 3v10M2 6.3h3M2 9.7h3M11 6.3h3M11 9.7h3"/>',
  dub:'<path d="M2 4h9M2 8h6M2 12h4M10 9.5v2M12 8v5M14 9.5v2"/>',lang:'<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c2 2 2.5 4 2.5 6S10 12 8 14c-2-2-2.5-4-2.5-6S6 4 8 2z"/>',
  voice:'<rect x="6" y="2" width="4" height="7" rx="2"/><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5"/>',chip:'<rect x="4" y="4" width="8" height="8"/><path d="M6 4V1.8M10 4V1.8M6 14.2V12M10 14.2V12M4 6H1.8M4 10H1.8M14.2 6H12M14.2 10H12"/>',
  out:'<path d="M8 10V2M5 5l3-3 3 3M3 9v5h10V9"/>',gear:'<path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7"/><circle cx="10.5" cy="4.5" r="1.7"/><circle cx="5.5" cy="11.5" r="1.7"/>',
  get:'<path d="M8 2.500v7.500M4.800 7 8 10.200 11.200 7M3 13.500h10"/>',side:'<rect x="2" y="3" width="12" height="10"/><path d="M6 3v10"/>',play:'<path class="f" d="M4.5 2.5v11l9-5.5z"/>',pause:'<path class="f" d="M4 3h3v10H4zM9 3h3v10H9z"/>',stop:'<path class="f" d="M3.5 3.5h9v9h-9z"/>',fwd:'<path class="f" d="M3 3v10l6-5zM10.5 3H12v10h-1.5z"/>',back:'<path class="f" d="M13 3v10L7 8zM4 3h1.5v10H4z"/>',start:'<path d="M4 3v10"/><path class="f" d="M13 3v10L6 8z"/>',end:'<path d="M12 3v10"/><path class="f" d="M3 3v10l7-5z"/>',
  full:'<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',fit:'<rect x="2.5" y="4" width="11" height="8"/><path d="M5 8h6"/>',undo:'<path d="M3 6h6.5a3.5 3.5 0 0 1 0 7H6M3 6l3-3M3 6l3 3"/>',redo:'<path d="M13 6H6.500a3.500 3.500 0 0 0 0 7H10M13 6l-3-3M13 6l-3 3"/>',
  save:'<path d="M2.500 2.500h9l2 2v9h-11zM5 2.500v4h5v-4M5 13.500V9.500h6v4"/>',plus:'<path d="M8 3v10M3 8h10"/>',minus:'<path d="M3 8h10"/>',x:'<path d="M4 4l8 8M12 4l-8 8"/>',check:'<path d="M3 8.500l3.500 3.500L13 4.500"/>',
  arrow:'<path class="f" d="M4 2l8.500 6.500-4 .6L6.300 13z"/>',blade:'<path d="M8 2v12M4 5.500 8 2l4 3.500"/>',split:'<path d="M8 2v12M5 5H2v6h3M11 5h3v6h-3"/>',dup:'<path d="M5.500 5.500h8v8h-8zM10.500 5.500v-3h-8v8h3"/>',trash:'<path d="M2.500 4h11M6 4V2.500h4V4M4 4l.7 9.500h6.600L12 4"/>',magnet:'<path d="M3 2.500v5a5 5 0 0 0 10 0v-5h-3v5a2 2 0 0 1-4 0v-5zM3 5h3M10 5h3"/>',
  lock:'<rect x="3.500" y="7" width="9" height="6.500"/><path d="M5.500 7V5a2.500 2.500 0 0 1 5 0v2"/>',eye:'<path d="M1.500 8S4 3.800 8 3.800 14.500 8 14.500 8 12 12.200 8 12.200 1.500 8 1.500 8z"/><circle cx="8" cy="8" r="1.800"/>',more:'<path class="f" d="M3 7h2v2H3zM7 7h2v2H7zM11 7h2v2h-2z"/>',down:'<path d="M4 6l4 4 4-4"/>',right:'<path d="M6 4l4 4-4 4"/>',
  spark:'<path d="M8 2v3M8 11v3M2 8h3M11 8h3M4 4l1.800 1.800M10.200 10.200 12 12M12 4l-1.800 1.800M5.800 10.200 4 12"/>',warn:'<path d="M8 2.500 14 13H2zM8 6.500v3M8 11.200v.1"/>',info:'<circle cx="8" cy="8" r="6"/><path d="M8 7.200v3.600M8 5v.1"/>',search:'<circle cx="7" cy="7" r="4"/><path d="M10 10l3.500 3.500"/>',mix:'<path d="M4 2v12M8 2v12M12 2v12"/><path class="f" d="M2.500 9h3v2h-3zM6.500 4h3v2h-3zM10.500 7h3v2h-3z"/>',
  follow:'<path d="M2 8h8M7 5l3 3-3 3M13 3v10"/>',users:'<circle cx="6" cy="5.500" r="2.500"/><path d="M1.500 13.500c0-3 2-4.500 4.500-4.500s4.500 1.500 4.500 4.500M10.500 3.200a2.500 2.500 0 0 1 0 4.600M12 9.500c1.500.6 2.500 2 2.500 4"/>',compare:'<path d="M2 3h5v10H2zM9 3h5v10H9z"/>',refresh:'<path d="M13 8a5 5 0 1 1-1.500-3.500M13 2.500v3h-3"/>',list:'<path d="M5.500 4H14M5.500 8H14M5.500 12H14M2 4h.1M2 8h.1M2 12h.1"/>',shield:'<path d="M8 2l5 2v4c0 3-2 5-5 6-3-1-5-3-5-6V4zM5.800 8l1.600 1.600L10.500 6.500"/>'
};
const ico = n => `<svg class="i" viewBox="0 0 16 16" aria-hidden="true">${ICON[n]||''}</svg>`;

/* ---------- State ---------- */
const S = { projects: [], open: [], active: null, page: 'home', cloud: {}, cloudUser: null, terms: {}, ui: { left: 300, right: 360, upper: 66, pps: 60, dubbed: true } };
const U = { t: 0, playing: false, line: null, ltab: 'lines', pane: 'timeline', q: '', packs: { core: [], languages: [], installed: {} }, media: '', data: '', version: '', disk: {}, peaks: {}, saved: 0, dirty: false, packErr: '' };
const P = () => S.projects.find(p => p.id === S.active);
const L = id => U.packs.languages.find(l => l.id === id);
const LN = id => P()?.lines.find(l => l.id === id);
const SP = (id, p = P()) => p?.speakers.find(s => s.id === id);
const COLORS = ['#d3a765', '#6db6d0', '#c88fc9', '#86b97c', '#d98476', '#8f9be0', '#bfae5c', '#5fb8a2'];
const disk = (pid = S.active) => U.disk[pid] || (U.disk[pid] = { ready: false, separated: false, source: null });
const newProject = (id, name) => ({ format: 2, id, name, created: Date.now(), modified: Date.now(), info: null, src: null, analyzed: false, targets: [], lang: null, speakers: [], lines: [], mix: { background: 0, voice: 0, rest: 0 } });

/* ---------- Lines ---------- */
const TR = (l, lang) => l.tr[lang] || (l.tr[lang] = { text: '' });
const rd = (l, lang) => l.tr[lang] || { text: '' };
const voiceOf = (l, lang, p = P()) => SP(l.speaker, p)?.voice?.[lang] || null;
// What a clip was made from. When any of it changes, the clip is out of date.
const clipKey = (l, lang, p = P()) => { const v = voiceOf(l, lang, p), t = rd(l, lang); return v ? JSON.stringify([t.text.trim(), v.part, v.sid, t.speed || 1]) : ''; };
function stateOf(l, lang, p = P()) { if (l.keep) return 'keep'; const t = rd(l, lang); if (!t.text.trim()) return 'empty'; if (!t.clip) return 'text'; return t.clip.key === clipKey(l, lang, p) ? 'voiced' : 'stale'; }
const STATE = { keep: ['Original voice kept', ''], empty: ['Not translated', ''], text: ['Needs a voice', 'warn'], stale: ['Changed since it was spoken', 'warn'], voiced: ['Ready', 'ok'] };
const progressOf = (p, lang) => ({ n: p.lines.filter(l => ['voiced', 'keep'].includes(stateOf(l, lang, p))).length, total: p.lines.length });
const sortLines = p => p.lines.sort((a, b) => a.start - b.start);
const nextOf = l => { const a = P().lines, i = a.indexOf(l); return a[i + 1]; };
const roomFor = l => { const n = nextOf(l), end = P().info?.dur ?? l.end + 1; return Math.max(l.end - l.start, Math.min(l.end + 1.2, n ? n.start - .08 : end) - l.start); };
function fitOf(l, lang) { const c = rd(l, lang).clip; if (!c) return null; const over = c.dur - (l.end - l.start), room = roomFor(l) - (l.end - l.start); return over <= .15 ? { k: 'ok', msg: 'Fits the original timing' } : over <= room + .05 ? { k: 'ok', msg: `Runs ${over.toFixed(1)} s into the pause that follows` } : { k: 'bad', msg: `${(over - room).toFixed(1)} s too long. It overlaps the next line.` }; }

/* ---------- Editing with undo ---------- */
const HIST = {}, hist = () => HIST[S.active] || (HIST[S.active] = { undo: [], redo: [] }), snap = () => JSON.stringify(P());
function commit(label, before) { const h = hist(); h.undo.push({ label, snap: before }); if (h.undo.length > 100) h.undo.shift(); h.redo = []; changed(); }
function edit(label, fn) { const b = snap(); if (fn(P()) === false) return; commit(label, b); refresh(); }
function changed(p = P()) { if (p) p.modified = Date.now(); touch(); queueSave(p?.id); }
function swap(s) { const i = S.projects.findIndex(p => p.id === S.active); S.projects[i] = JSON.parse(s); if (!LN(U.line)) U.line = null; touch(); refresh(); queueSave(S.active); }
function undo() { const e = hist().undo.pop(); if (!e) return; hist().redo.push({ label: e.label, snap: snap() }); swap(e.snap); say('Undid ' + e.label.toLowerCase()); }
function redo() { const e = hist().redo.pop(); if (!e) return; hist().undo.push({ label: e.label, snap: snap() }); swap(e.snap); say('Redid ' + e.label.toLowerCase()); }
const touch = () => { TL.dirty = true; };

/* ---------- Saving: every change goes to disk a moment later ---------- */
let saveT = 0; const unsaved = new Set();
function queueSave(pid) { if (pid) unsaved.add(pid); U.dirty = true; clearTimeout(saveT); saveT = setTimeout(save, 800); }
async function save() {
  clearTimeout(saveT); const ids = [...unsaved]; unsaved.clear();
  try {
    for (const id of ids) { const p = S.projects.find(x => x.id === id); if (p) await call('save_project', { pid: id, doc: JSON.stringify(p) }); }
    await call('save_settings', { doc: { open: S.open, active: S.active, cloud: S.cloud, cloudUser: S.cloudUser, terms: S.terms, ui: S.ui } });
    U.dirty = unsaved.size > 0; U.saved = Date.now();
  } catch (e) { ids.forEach(i => unsaved.add(i)); toast(String(e), 'bad', 'Try again', save); }
  renderStatus();
}

/* ---------- Jobs: work done by the desktop side ---------- */
const JOBS = [];
const live = () => JOBS.filter(j => j.state === 'queued' || j.state === 'running');
const jobOf = (kind, pid = S.active) => live().find(j => j.kind === kind && j.pid === pid);
/** Starts a job. Resolves with its result, or with null if it was stopped or failed (the person has been told). */
function run(kind, title, work, { pid = null, on, quiet } = {}) {
  return new Promise(resolve => {
    const j = { id: uid('j'), kind, title, pid, state: 'queued', stage: 'Waiting', pr: 0, at: Date.now(), on, resolve, quiet };
    JOBS.push(j); if (JOBS.length > 40) JOBS.splice(0, JOBS.findIndex(x => x.state !== 'queued' && x.state !== 'running') + 1);
    call('start', { id: j.id, pid, work: { kind, ...work } }).catch(e => finish(j, { state: 'failed', error: String(e) })); jobsChanged(true);
  });
}
function finish(j, e) { j.state = e.state; j.error = e.error; j.pr = e.state === 'done' ? 1 : j.pr; if (e.state === 'failed') toast(e.error, 'bad'); jobsChanged(true); j.resolve(e.state === 'done' ? e.result ?? true : null); }
function onJob({ payload: e }) {
  const j = JOBS.find(x => x.id === e.id); if (!j) return;
  if (e.state !== 'running') return finish(j, e);
  const first = j.state !== 'running'; j.state = 'running'; if (e.stage) j.stage = e.stage; if (e.pr !== undefined) j.pr = e.pr;
  j.on?.(e, j); jobsChanged(first);
}
const stopJob = id => call('stop', { id }), jobFor = pid => live().filter(j => j.pid === pid);

/* ---------- Feedback ---------- */
function say(m){$('#live').textContent=m}
let noteT=0;
function toast(msg,kind='pri',label,fn){if(!label&&kind!=='bad'&&kind!=='warn'&&innerWidth>=1100&&msg.length<120){U.note={msg,kind};clearTimeout(noteT);noteT=setTimeout(()=>{U.note=null;renderStatus()},6000);renderStatus();say(msg);return}const d=document.createElement('div');d.className='toast';d.style.setProperty('--c',`var(--${kind})`);d.innerHTML=`<span>${esc(msg)}</span>`;if(label){const b=document.createElement('button');b.className='btn s';b.textContent=label;b.onclick=()=>{d.remove();fn()};d.append(b)}$('#toasts').append(d);while($('#toasts').children.length>(innerWidth<700?1:2))$('#toasts').firstChild.remove();setTimeout(()=>d.remove(),label?8000:4200)}
function dialog(html,{wide,onSubmit,onOpen}={}){const d=document.createElement('dialog');if(wide)d.className='wide';d.innerHTML=html;document.body.append(d);d.addEventListener('close',()=>d.remove());d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-close]'))d.close()});const f=$('form',d);if(f)f.onsubmit=e=>{e.preventDefault();if(onSubmit(new FormData(f),f,d)!==false)d.close()};d.showModal();onOpen?.(d);paint(d);if(document.activeElement?.matches('[data-close]')){d.tabIndex=-1;d.focus()}return d}
const dlg = (title,body,foot,tag='form')=>`<${tag} class="dl"><div class="dh"><h2>${esc(title)}</h2><button type="button" class="ib" data-close aria-label="Close">${ico('x')}</button></div><div class="db">${body}</div><div class="df">${foot}</div></${tag}>`;
function confirmBox(title,body,action,fn){dialog(dlg(title,`<p class="mut">${esc(body)}</p>`,`<button type="button" class="btn" data-close>Cancel</button><button class="btn bad">${esc(action)}</button>`),{onSubmit:fn})}
function askText(title,label,val,fn){dialog(dlg(title,`<label class="fld"><span>${esc(label)}</span><input class="in" name="v" value="${esc(val)}" required autofocus></label>`,`<button type="button" class="btn" data-close>Cancel</button><button class="btn pri">Save</button>`),{onSubmit:f=>{const v=f.get('v').trim();if(!v)return false;fn(v)},onOpen:d=>$('input',d).select()})}
let menuEl=null,menuFrom=null;
function closeMenu(){menuEl?.remove();menuEl=null;menuFrom?.setAttribute('aria-expanded','false');menuFrom=null}
// items: [label, fn, {k,disabled,danger,icon,check}] | '-' | {hd:'text'}
function openMenu(items,x,y,from){
  closeMenu();const m=document.createElement('div');m.className='menu';m.setAttribute('role','menu');
  items.filter(Boolean).forEach(it=>{if(it==='-'){m.append(document.createElement('hr'));return}if(it.hd){const h=document.createElement('div');h.className='hd';h.textContent=it.hd;m.append(h);return}const[l,fn,o={}]=it,b=document.createElement('button');b.setAttribute('role','menuitem');b.innerHTML=(o.check!==undefined?`<span style="width:14px;display:inline-grid">${o.check?ico('check'):''}</span>`:o.icon?ico(o.icon):'')+`<span>${esc(l)}</span>`+(o.k?`<span class="k">${o.k}</span>`:'');b.disabled=!!o.disabled;if(o.danger)b.className='danger';b.onclick=()=>{closeMenu();fn()};m.append(b)});
  document.body.append(m);const r=m.getBoundingClientRect();m.style.left=clamp(x,4,innerWidth-r.width-4)+'px';m.style.top=clamp(y,4,innerHeight-r.height-4)+'px';menuEl=m;menuFrom=from||null;from?.setAttribute('aria-expanded','true');$('button:not([disabled])',m)?.focus({preventScroll:true});
  m.onkeydown=e=>{const b=$$('button:not([disabled])',m),i=b.indexOf(document.activeElement);if(e.key==='ArrowDown'){e.preventDefault();b[(i+1)%b.length].focus()}else if(e.key==='ArrowUp'){e.preventDefault();b[(i-1+b.length)%b.length].focus()}else if(e.key==='Escape'){closeMenu();from?.focus()}e.stopPropagation()};
}
const confirmLike = (t, b, a, fn) => dialog(dlg(t, `<p class="mut">${esc(b)}</p>`, `<button type="button" class="btn" data-close>Cancel</button><button class="btn pri">${esc(a)}</button>`), { onSubmit: fn });
