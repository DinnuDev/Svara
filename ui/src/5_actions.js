/* ==================================================================
   5. ACTIONS
   ================================================================== */
const ACT = {}, CHG = {}, INP = {};
const go = pg => { S.page = pg; refresh(); queueSave(); };
let goTo = go; // replaced by the team features to load their page
ACT.page = e => goTo(e.dataset.page);

/* ---------- Downloads ---------- */
async function install(tag, title, parts) {
  const need = missing(parts); if (!need.length) return true; if (installJob(tag)) return false; const size = total(need); let done = 0;
  const pr = run('install', title, { parts: need.map(c => c.id) }, { on(e, j) { if (e.installed) { const c = need.find(c => c.id === e.installed); done += c.size; U.packs.installed[c.id] = c.size; } if (e.of) { const c = need.find(c => c.id === e.part); j.pr = (done + e.at) / size; j.stage = e.stage === 'Unpacking' ? `Unpacking ${c.name.toLowerCase()}` : `${mb(done + e.at)} of ${mb(size)}, ${c.name.toLowerCase()}`; } } });
  JOBS.at(-1).tag = tag; refresh(); const r = await pr; if (r?.installed) U.packs = { ...U.packs, installed: r.installed }; if (r) toast(title + ' downloaded', 'ok'); refresh(); return !!r;
}
/** Asks before downloading, and shows license terms that need agreement. Resolves true when everything is in place. */
function ensure(tag, title, parts, why) {
  const need = missing(parts); if (!parts.length && tag === 'core') { toast('The language list hasn’t been downloaded yet. Check your internet connection, then try again.', 'bad', 'Try again', () => ACT.packsRefresh()); return Promise.resolve(false); } if (!need.length) return Promise.resolve(true); if (installJob(tag)) { toast(title + ' is still downloading.', 'warn'); return Promise.resolve(false); }
  const terms = need.filter(c => c.terms && !S.terms[c.id]);
  return new Promise(res => { let ok = false; const d = dialog(dlg(`Download ${title}?`, `<p>${esc(why)}</p><p class="mut">${mb(total(need))}, once. It is saved on this computer and works offline afterwards.</p>${terms.map(c => `<div class="note"><div class="stack"><b>${esc(c.name)}</b><span>${esc(c.terms)}</span><span><button type="button" class="lnk" data-act="link" data-url="${esc(c.license_url)}">Read the ${esc(c.license)}</button></span></div></div><label class="chk"><input type="checkbox" required>I have read these terms and agree to them</label>`).join('')}`, `<button type="button" class="btn" data-close>Cancel</button><button class="btn pri">Download</button>`), { onSubmit() { ok = true; terms.forEach(c => { S.terms[c.id] = Date.now(); }); queueSave(); install(tag, title, parts).then(res); } }); d.addEventListener('close', () => { if (!ok) res(false); }); });
}
const needCore = () => ensure('core', 'the speech tools', coreParts(), 'Svara needs its speech and video tools before it can open a video.');
const needLang = id => { const l = L(id); return l ? ensure(id, l.name, l.components, `${l.name} hasn’t been downloaded yet.`) : Promise.resolve(false); };
ACT.coreGet = () => install('core', 'Speech tools', coreParts());
ACT.packGet = e => needLang(e.dataset.id);
ACT.packsRefresh = async () => { U.packErr = ''; try { const r = await call('packs_refresh'); U.packs = r; } catch (e) { U.packErr = String(e); } refresh(); };
ACT.packInfo = e => {
  const id = e.dataset.id, l = L(id), parts = id === 'core' ? coreParts() : l.components, name = l ? l.name : 'Speech tools';
  const d = dialog(dlg(name, `${l ? `<p class="mut">From <span class="path">packs/${esc(id)}.json</span> in the GitHub repository.</p>` : ''}${parts.length ? `<ul>${parts.map(c => `<li class="row" style="padding:9px 0;border-top:1px solid var(--line)"><div class="grow"><b>${esc(c.name)}</b><br><button type="button" class="lnk sm" data-act="link" data-url="${esc(c.license_url)}">${esc(c.license)}</button></div><span class="mut num">${mb(c.size)}</span>${U.packs.installed[c.id] ? `<button type="button" class="btn s" data-rm="${c.id}">Remove</button>` : '<span class="mut">Not downloaded</span>'}</li>`).join('')}</ul>` : '<p>There is nothing to download for this language yet. Svara understands it, but can’t translate into it or speak it.</p>'}`, '<button type="button" class="btn pri" data-close>Close</button>', 'div'));
  $$('[data-rm]', d).forEach(b => b.onclick = async () => { const c = parts.find(c => c.id === b.dataset.rm), also = U.packs.languages.filter(x => x.id !== id && x.components.some(y => y.id === c.id) && !missing(x.components).length).map(x => x.name); const rm = async () => { try { U.packs = { ...U.packs, installed: (await call('pack_remove', { ids: [c.id] })).installed }; toast(c.name + ' removed', 'ok'); } catch (x) { toast(String(x), 'bad'); } d.close(); refresh(); }; if (live().length) return toast('Wait until the current work has finished.', 'warn'); also.length ? confirmBox(`Remove ${c.name}?`, `${also.join(', ')} also ${also.length === 1 ? 'uses' : 'use'} it.`, 'Remove', () => { rm(); }) : rm(); });
};
ACT.link = e => call('open_link', { url: e.dataset.url }).catch(x => toast(String(x), 'bad'));
ACT.voices = e => {
  const l = L(e.dataset.id), v = voicesFor(l.id); let ask = 0;
  const d = dialog(dlg(`${l.name} voices`, `<label class="fld">Text to say<input class="in" id="vtx" value="${esc(l.sample)}" dir="auto"></label><ul style="max-height:46vh;overflow:auto">${v.map((x, i) => `<li class="row" style="padding:5px 0;border-top:1px solid var(--line)"><span class="grow">${esc(x.name)}</span><span class="mut">${x.pitch ? range(x.pitch) : ''}</span><button type="button" class="ib" data-v="${i}" aria-label="Hear ${esc(x.name)}">${ico('play')}</button></li>`).join('')}</ul>`, '<button type="button" class="btn pri" data-close>Close</button>', 'div'));
  $$('[data-v]', d).forEach(b => b.onclick = async () => { const n = ++ask; b.innerHTML = '<span class="spin"></span>'; const c = await tryVoice(v[+b.dataset.v], $('#vtx', d).value.trim() || l.sample); b.innerHTML = ico('play'); if (c && n === ask && d.isConnected) playFile(c); }); d.addEventListener('close', () => solo.pause());
};
async function tryVoice(v, text) { let ok = null; const file = `clips/${uid('t')}.wav`; await run('speak', 'Voice sample', { items: [{ id: 'x', text, part: v.part, engine: v.engine, lang: v.lang, sid: v.sid, speed: 1, max: null, start: null, end: null, file }] }, { pid: 'samples', quiet: true, on(e) { if (e.spoken) e.spoken.error ? toast(e.spoken.error, 'bad') : ok = base('samples') + file; } }); return ok; }

/* ---------- Projects ---------- */
ACT.newProject = async () => {
  if (!await needCore()) return; const path = await call('pick_video').catch(e => { toast(String(e), 'bad'); }); if (!path) return;
  const p = newProject(uid('p'), path.split(/[\\/]/).pop().replace(/\.[^.]+$/, '') || 'Untitled'); S.projects.push(p); openProject(p.id); changed(p); importVideo(p.id, path, true);
};
async function importVideo(pid, path, fresh) {
  const name = S.projects.find(p => p.id === pid).name; Object.assign(disk(pid), { ready: false, separated: false }); loadPicture(); refresh();
  const r = await run('import', 'Open ' + name, { path }, { pid }), p = S.projects.find(p => p.id === pid); if (!p) return;
  if (!r) { if (fresh) { await removeProject(pid); } refresh(); return; }
  if (p.info && Math.abs(p.info.dur - r.info.dur) > 1) toast(`This video is ${long(r.info.dur)} long, but the project was made for one of ${long(p.info.dur)}. Check that it is the right one.`, 'warn');
  const d = disk(pid); Object.assign(d, { ready: true, separated: false, source: { path, found: true }, n: (d.n || 0) + 1 }); p.info = r.info; changed(p); if (S.active === pid) { loadPicture(); loadTrack(pid); if (fresh) S.ui.pps = 60; } refresh();
}
ACT.findVideo = async () => { const p = P(); if (!p || !await needCore()) return; const path = await call('pick_video').catch(() => null); if (path) importVideo(p.id, path); };
function openProject(id) { if (!S.projects.some(p => p.id === id)) return; if (S.active !== id) { U.t = 0; U.line = null; U.q = ''; const q = $('#lineQ'); if (q) q.value = ''; atLine = undefined; } S.active = id; S.page = 'studio'; if (!S.open.includes(id)) S.open.push(id); loadPicture(); loadTrack(id); refresh(); queueSave(); }
ACT.openProject = e => openProject(e.dataset.id);
ACT.closeProject = e => { const id = e.dataset.id; S.open = S.open.filter(x => x !== id); if (S.active === id) { pause(); S.active = S.open.at(-1) || null; U.line = null; U.t = 0; if (!S.active) S.page = 'home'; loadPicture(); if (S.active) loadTrack(S.active); } refresh(); queueSave(); };
async function removeProject(id) { jobFor(id).forEach(j => stopJob(j.id)); if (S.active === id) { pause(); vid.removeAttribute('src'); vid.load(); aud.removeAttribute('src'); aud.load(); U.src = U.vsrc = ''; S.active = null; U.line = null; if (S.page === 'studio') S.page = 'home'; } S.projects = S.projects.filter(p => p.id !== id); S.open = S.open.filter(x => x !== id); unsaved.delete(id); delete U.disk[id]; delete HIST[id]; try { await call('delete_project', { pid: id }); } catch { /* it had no folder yet */ } queueSave(); refresh(); }
ACT.projMenu = e => { const p = S.projects.find(x => x.id === (e.dataset.id || S.active)), r = e.getBoundingClientRect(), here = p.id === S.active && S.page === 'studio'; openMenu([['Rename…', () => askText('Rename project', 'Name', p.name, v => { p.name = v; changed(p); refresh(); })], here && ['Find the dialogue again…', () => ACT.analyze(), { disabled: !disk(p.id).ready }], here && p.lang && ['Import subtitles as translation…', () => pickSrt()], here && p.lang && ['Speak every line again', () => speak(p.lines.filter(l => !l.keep && rd(l, p.lang).text.trim()).map(l => l.id))], here && p.lang && [`Remove ${langName(p.lang)}…`, () => confirmBox(`Remove ${langName(p.lang)}?`, 'Its translations and voice clips are removed from this project.', 'Remove', () => edit('Remove language', q => { const g = q.lang; q.targets = q.targets.filter(t => t !== g); q.lines.forEach(l => { delete l.tr[g]; }); q.speakers.forEach(s => { delete s.voice[g]; }); q.lang = q.targets[0] || null; }))], '-', ['Delete project…', () => confirmBox(`Delete ${p.name}?`, 'The project and everything Svara made for it are deleted from this computer. The original video is not touched.', 'Delete project', () => { removeProject(p.id); }), { danger: true, icon: 'trash' }]], r.left, r.bottom + 4, e); };

/* ---------- Find the dialogue ---------- */
ACT.analyze = async () => {
  const p = P(); if (!p || jobOf('analyze') || !await needCore()) return;
  dialog(dlg('Find the dialogue', `${p.lines.length ? `<div class="note warn">${ico('warn')}<span>This replaces the ${plural(p.lines.length, 'line')} in this project, with their translations. You can undo it.</span></div>` : ''}<label class="fld">Language spoken in the video<select class="in" name="lang"><option value="">Detect it</option>${U.packs.languages.map(l => opt(l.recognize, l.name, p.src)).join('')}</select></label><label class="fld">Number of speakers<select class="in" name="n"><option value="0">Detect it</option>${Array.from({ length: 20 }, (_, i) => opt(i + 1, i + 1)).join('')}</select></label><p class="mut sm">If you know them, choosing both gives a better result. A long film can take as long as the film itself on a slower computer.</p>`, '<button type="button" class="btn" data-close>Cancel</button><button class="btn pri">Start</button>'), { onSubmit(f) { analyze(p.id, f.get('lang') || null, +f.get('n') || null); } });
};
async function analyze(pid, lang, n) {
  const r = await run('analyze', 'Find the dialogue', { lang, speakers: n }, { pid }), p = S.projects.find(p => p.id === pid); if (!r || !p) { if (p) { const b = await call('boot').catch(() => null); disk(pid).separated = !!b?.projects.find(x => x.doc.id === pid)?.separated; } return false; } const before = JSON.stringify(p);
  disk(pid).separated = true; p.src = r.lang || lang; p.analyzed = true;
  p.speakers = r.speakers.map((s, i) => ({ id: 's' + (i + 1), n: s.id, name: 'Speaker ' + (i + 1), color: COLORS[i % COLORS.length], pitch: s.pitch, voice: {} })); const who = Object.fromEntries(p.speakers.map(s => [s.n, s.id])); p.speakers.forEach(s => delete s.n);
  p.lines = r.lines.map(l => ({ id: uid('l'), start: l.start, end: l.end, speaker: who[l.speaker], text: l.text, tr: {} })); sortLines(p);
  if (S.active === pid) { U.line = null; commit('Find the dialogue', before); } else changed(p); await loadTrack(pid); refresh(); toast(p.lines.length ? `Found ${plural(p.lines.length, 'line')} by ${plural(p.speakers.length, 'speaker')} in ${langName(p.src)}.` : 'No speech was found in this video.', p.lines.length ? 'ok' : 'warn'); return true;
}
ACT.separate = async () => { const p = P(); if (!p || !await needCore()) return; if (await run('analyze', 'Prepare the sound', { lang: null, speakers: null, only_separate: true }, { pid: p.id })) { disk(p.id).separated = true; loadTrack(p.id); refresh(); } };

/* ---------- Languages of a project ---------- */
ACT.addLang = () => { const p = P(); if (!p) return; const a = U.packs.languages.filter(l => !p.targets.includes(l.id) && l.recognize !== p.src); if (!a.length) return toast('The language list hasn’t been downloaded yet.', 'warn');
  dialog(dlg('Dub into', `<div class="lgrid">${a.map((l, i) => `<label class="lpick"><input type="radio" name="l" value="${l.id}" required ${i ? '' : 'autofocus'}><span><b>${esc(l.name)}</b> <span class="mut">${l.native === l.name ? "" : esc(l.native)}</span><br><span class="sm mut">${!l.voices.length ? 'Text only, no voice yet' : !l.translate ? 'Voice, but you add the translation' : missing(l.components).length ? mb(total(missing(l.components))) + ' to download' : 'Ready to use'}</span></span></label>`).join('')}</div>`, '<button type="button" class="btn" data-close>Cancel</button><button class="btn pri">Add language</button>'), { onSubmit(f) { const id = f.get('l'); if (!id) return false; edit('Add ' + langName(id), q => { q.targets.push(id); q.lang = id; assignVoices(q, id); }); needLang(id).then(ok => { if (ok) { const q = P(); if (q?.id === p.id && assignVoices(q, id)) { changed(q); refresh(); } } }); } }); };
CHG.lang = e => { if (e.value === '+' || !e.value) { e.value = P().lang || ''; return ACT.addLang(); } const p = P(); p.lang = e.value; pause(); changed(p); refresh(); };

/* ---------- Translate and speak ---------- */
async function translate(ids, again) {
  const p = P(), g = p.lang, src = U.packs.languages.find(l => l.recognize === p.src || l.id === p.src); if (!await needLang(g)) return false; if (!L(g).translate || !src?.translate) { ACT.trHelp(); return false; }
  if (!await ensure('translation', 'the translator', L(g).components.filter(c => c.id === 'translation'), 'The translator hasn’t been downloaded yet.')) return false;
  const items = p.lines.filter(l => ids ? ids.includes(l.id) : !l.keep && !rd(l, g).text.trim()).filter(l => l.text.trim()).map(l => ({ id: l.id, text: l.text })); if (!items.length) return true; const before = JSON.stringify(p); let n = 0;
  const r = await run('translate', items.length > 1 ? 'Translate into ' + langName(g) : 'Translate line', { src: src.translate, tgt: L(g).translate, items }, { pid: p.id, on(e) { const x = e.translated; if (!x) return; const q = S.projects.find(y => y.id === p.id), l = q?.lines.find(l => l.id === x.id); if (!l) return; const t = TR(l, g); if (again || !t.text.trim()) { t.text = x.text; n++; attach(q); changed(q); refresh(); } } });
  if (n && S.active === p.id) { hist().undo.push({ label: 'Translate', snap: before }); hist().redo = []; if (LN(U.line)) renderInsp(true); refresh(); } return !!r;
}
// Clips are remembered, so undoing a change or going back to an earlier voice brings the finished clip back.
const CLIPS = new Map(), clipId = (p, l, g) => p.id + l.id + g;
function attach(p = P()) { if (!p) return; for (const l of p.lines) for (const g in l.tr) { const t = l.tr[g], k = clipKey(l, g, p), m = CLIPS.get(clipId(p, l, g)); if (t.clip?.key !== k && m?.[k]) t.clip = m[k]; } }
function remember(p, l, g) { const c = l.tr[g]?.clip; if (!c) return; const id = clipId(p, l, g); if (!CLIPS.has(id)) CLIPS.set(id, {}); CLIPS.get(id)[c.key] = c; }
async function speak(ids) {
  const p = P(), g = p.lang; if (!L(g)?.voices.length) { toast(`No voice exists for ${langName(g)} yet. You can still export the translation as subtitles.`, 'warn'); return false; } if (!await needLang(g)) return false; if (assignVoices(p, g)) changed(p);
  const ls = p.lines.filter(l => ids ? ids.includes(l.id) && rd(l, g).text.trim() : ['text', 'stale'].includes(stateOf(l, g, p))); if (!ls.length) return true; const keys = {};
  const items = ls.map(l => { const v = voiceOf(l, g, p), i = voiceInfo(g, v), t = rd(l, g); keys[l.id] = clipKey(l, g, p); return { id: l.id, text: t.text.trim(), part: v.part, engine: i.engine, lang: i.lang, sid: v.sid, speed: t.speed || 1, max: +roomFor(l).toFixed(2), start: l.start, end: l.end, file: `clips/${uid('c')}.wav` }; });
  const r = await run('speak', items.length > 1 ? `Speak ${plural(items.length, 'line')} in ${langName(g)}` : 'Speak line', { items }, { pid: p.id, on(e) { const x = e.spoken; if (!x) return; const q = S.projects.find(y => y.id === p.id), l = q?.lines.find(l => l.id === x.id); if (x.error) return toast(x.error, 'warn'); if (!l) return; TR(l, g).clip = { file: x.file, dur: x.dur, speed: x.speed, peaks: x.peaks, key: keys[x.id] }; remember(q, l, g); attach(q); changed(q); refresh(); } });
  return !!r;
}
ACT.dub = async () => { const p = P(); if (!p?.lang || jobFor(p.id).some(j => !j.quiet)) return; const g = p.lang, e = p.lines.some(l => stateOf(l, g) === 'empty'); if (e && !await translate()) return; if (S.active !== p.id || P().lang !== g) return; if (await speak() && S.active === p.id) { S.ui.dubbed = true; const bad = P().lines.filter(l => !l.keep && fitOf(l, g)?.k === 'bad').length; toast(bad ? `${langName(g)} is ready. ${plural(bad, 'line')} ${bad === 1 ? 'is' : 'are'} too long and shown in red.` : `${langName(g)} is ready. Press play to watch it.`, bad ? 'warn' : 'ok'); refresh(); } };
ACT.trHelp = () => { const p = P(); dialog(dlg('Add your own translation', `<p>Svara doesn’t have a translator from ${esc(langName(p.src))} to ${esc(langName(p.lang))} yet. You can:</p><ul class="stack" style="list-style:disc;padding-left:20px"><li>Select each line and type its translation.</li><li>Export the original lines as subtitles, have them translated, and bring the file back in.</li></ul>`, '<button type="button" class="btn" data-k="out">Save original subtitles</button><button type="button" class="btn pri" data-k="in">Import subtitles</button>', 'div')).querySelectorAll('[data-k]').forEach(b => b.onclick = () => { b.closest('dialog').close(); b.dataset.k === 'in' ? pickSrt() : call('save_file', { name: `${p.name}.${p.src || 'original'}.srt`, text: srt(p, null) }).then(ok => ok && toast('Subtitles saved', 'ok'), e => toast(String(e), 'bad')); }); };

/* ---------- Subtitles ---------- */
const st = t => { const m = Math.round(t * 1000); return `${pad(m / 36e5 | 0)}:${pad((m / 6e4 | 0) % 60)}:${pad((m / 1000 | 0) % 60)},${pad(m % 1000, 3)}`; };
function srt(p, g) { return p.lines.map(l => [l, (g ? (l.keep ? '' : rd(l, g).text) : l.text).trim()]).filter(x => x[1]).map(([l, t], i) => `${i + 1}\n${st(l.start)} --> ${st(l.end)}\n${t}\n`).join('\n'); }
function parseSrt(s) { return s.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map(b => { const m = b.match(/(?:(\d+):)?(\d+):(\d+)[,.](\d+)\s*-->\s*(?:(\d+):)?(\d+):(\d+)[,.](\d+)[^\n]*\n([\s\S]+)/); if (!m) return null; const f = (h, i, s, x) => (+h || 0) * 3600 + +i * 60 + +s + +('0.' + x); return { a: f(m[1], m[2], m[3], m[4]), b: f(m[5], m[6], m[7], m[8]), t: m[9].replace(/<[^>]+>/g, '').replace(/\s*\n\s*/g, ' ').trim() }; }).filter(Boolean); }
function pickSrt() { const f = $('#srtPick'); f.value = ''; f.onchange = async () => { const file = f.files[0]; if (!file) return; importSrt(await file.text()); }; f.click(); }
function importSrt(text) { const c = parseSrt(text), p = P(); if (!c.length) return toast('No subtitles were found in this file. Choose an .srt or .vtt file.', 'bad'); let n = 0; edit('Import subtitles', q => { for (const l of q.lines) { const m = c.filter(x => Math.min(x.b, l.end) - Math.max(x.a, l.start) > Math.min(x.b - x.a, l.end - l.start) * .5); if (m.length) { TR(l, q.lang).text = m.map(x => x.t).join(' '); n++; } } attach(q); return n > 0; }); toast(n ? `${n} of ${p.lines.length} lines now have a translation.` : 'The times in this file don’t match any line.', n ? 'ok' : 'warn'); }

/* ---------- Lines ---------- */
ACT.line = e => select(e.dataset.id);
ACT.deselect = () => { U.line = null; refresh(); };
const stepLine = d => { const p = P(); if (!p?.lines.length) return; const i = p.lines.findIndex(l => l.id === U.line); select(p.lines[clamp(i < 0 ? (d > 0 ? Math.max(0, p.lines.findIndex(l => l.end > U.t)) : p.lines.length - 1) : i + d, 0, p.lines.length - 1)].id); };
ACT.prevLine = () => stepLine(-1); ACT.nextLine = () => stepLine(1);
const redraw = label => { renderInsp(true); refresh(); };
ACT.addLine = () => { const p = P(); if (!p?.info) return; const id = uid('l'); edit('Add line', q => { if (!q.speakers.length) q.speakers.push({ id: 's1', name: 'Speaker 1', color: COLORS[0], pitch: null, voice: {} }); const near = q.lines.filter(l => l.start <= U.t).at(-1), a = Math.min(U.t, p.info.dur - .5); q.lines.push({ id, start: +a.toFixed(3), end: +Math.min(a + 2, p.info.dur).toFixed(3), speaker: near?.speaker || q.speakers[0].id, text: '', tr: {} }); q.analyzed = true; sortLines(q); }); select(id, { force: true, keep: true }); };
ACT.splitLine = () => { const l = LN(U.line), t = U.t; if (!l) return; if (t < l.start + .2 || t > l.end - .2) return toast('Move the playhead inside the line first.', 'warn'); const f = (t - l.start) / (l.end - l.start), cut = s => { const w = s.trim().split(/\s+/), n = clamp(Math.round(w.length * f), 1, Math.max(1, w.length - 1)); return [w.slice(0, n).join(' '), w.slice(n).join(' ')]; }; edit('Split line', p => { const x = LN(l.id), n = { ...x, id: uid('l'), start: +t.toFixed(3), tr: {} }; [x.text, n.text] = cut(x.text); for (const g in x.tr) { const [a, b] = cut(x.tr[g].text || ''); x.tr[g] = { ...x.tr[g], text: a, offset: 0 }; n.tr[g] = { text: b, speed: x.tr[g].speed, gain: x.tr[g].gain }; } x.end = +t.toFixed(3); p.lines.push(n); sortLines(p); }); redraw(); };
ACT.mergeLine = () => { const l = LN(U.line), n = l && nextOf(l); if (!n) return; edit('Join lines', p => { l.end = Math.max(l.end, n.end); l.text = (l.text + ' ' + n.text).trim(); for (const g of p.targets) { const a = rd(l, g), b = rd(n, g); if (a.text || b.text) l.tr[g] = { ...a, text: (a.text + ' ' + b.text).trim() }; } p.lines = p.lines.filter(x => x.id !== n.id); }); redraw(); };
ACT.deleteLine = () => { const id = U.line; if (!LN(id)) return; edit('Delete line', p => { p.lines = p.lines.filter(l => l.id !== id); U.line = null; }); toast('Line deleted. The original voice plays there again.', 'pri', 'Undo', undo); };
ACT.lineMenu = e => { const l = LN(U.line), r = e.getBoundingClientRect(); openMenu([['Split at the playhead', () => ACT.splitLine(), { icon: 'split', k: 'S' }], ['Join with the next line', () => ACT.mergeLine(), { disabled: !nextOf(l) }], ['Add a line at the playhead', () => ACT.addLine(), { icon: 'plus' }], '-', ['Delete line', () => ACT.deleteLine(), { danger: true, icon: 'trash' }]], r.right - 230, r.bottom + 4, e); };
ACT.sayLine = () => { if (!jobOf('speak')) speak([U.line]).then(ok => { const l = LN(U.line); if (ok && l && rd(l, P().lang).clip) ACT.hearDub(); }); };
ACT.trLine = () => translate([U.line], true).then(() => renderInsp(true));
ACT.hearDub = () => { const c = rd(LN(U.line), P().lang).clip; if (c) playFile(base() + c.file); };
ACT.hearOrig = () => { const l = LN(U.line); if (!l) return; const d = S.ui.dubbed; S.ui.dubbed = false; seek(l.start); play(l.end).then(() => { S.ui.dubbed = d; renderTransport(); }); };
ACT.hearIn = () => { const l = LN(U.line); S.ui.dubbed = true; seek(Math.max(0, l.start - 1)); play(Math.max(l.end, l.start + (rd(l, P().lang).clip?.dur || 0)) + 1); };
// Typing is one undo step from focus to blur.
let typed = null;
const typing = (label, fn) => e => { if (!typed) typed = { label, before: snap(), id: S.active }; fn(LN(U.line), e.value); attach(); changed(); lineState(); clearTimeout(typing.t); typing.t = setTimeout(renderLeft, 250); };
const typedDone = () => { if (!typed) return; const t = typed; typed = null; if (t.id === S.active && t.before !== snap()) commit(t.label, t.before); refresh(); };
INP.lnSrc = typing('Edit original line', (l, v) => { l.text = v; }); INP.lnDst = typing('Edit translation', (l, v) => { TR(l, P().lang).text = v; });
INP.lnSpeed = typing('Change speed', (l, v) => { TR(l, P().lang).speed = +v; }); INP.lnGain = typing('Change volume', (l, v) => { TR(l, P().lang).gain = +v; });
INP.mix = e => { if (!typed) typed = { label: 'Change volume', before: snap(), id: S.active }; P().mix[e.dataset.k] = +e.value; e.dataset.tip = dB(+e.value); changed(); };
INP.lineQ = e => { U.q = e.value; renderLeft(); };
CHG.lnSp = e => { if (e.value === '+') { e.value = LN(U.line).speaker; return askText('New speaker', 'Name', 'Speaker ' + (P().speakers.length + 1), v => { edit('New speaker', p => { const id = uid('s'); p.speakers.push({ id, name: v, color: COLORS[p.speakers.length % COLORS.length], pitch: null, voice: {} }); LN(U.line).speaker = id; p.targets.forEach(g => assignVoices(p, g)); attach(p); }); redraw(); }); } edit('Change speaker', p => { LN(U.line).speaker = e.value; attach(p); }); redraw(); };
CHG.lnKeep = e => { edit(e.checked ? 'Keep original voice' : 'Dub this line', () => { LN(U.line).keep = e.checked; }); redraw(); };
const setTime = k => e => { const l = LN(U.line), v = parseTC(e.value), d = P().info.dur; if (v === null || (k === 'start' ? v > l.end - .2 : v < l.start + .2 || v > d)) { toast(k === 'start' ? 'The start has to be before the end.' : 'The end has to be after the start, and inside the video.', 'warn'); e.value = tc(l[k]); return; } edit('Change line time', p => { LN(U.line)[k] = v; sortLines(p); }); redraw(); };
CHG.lnStart = setTime('start'); CHG.lnEnd = setTime('end');

/* ---------- Speakers ---------- */
ACT.ltab = e => { U.ltab = e.dataset.v; renderLeft(); };
CHG.spName = e => { const v = e.value.trim(); if (!v) { e.value = SP(e.dataset.id).name; return; } edit('Rename speaker', () => { SP(e.dataset.id).name = v; }); };
CHG.voice = e => { const [part, sid] = e.value.split('|'); edit('Change voice', p => { SP(e.dataset.id).voice[p.lang] = part ? { part, sid: +sid } : null; attach(p); }); };
ACT.spHear = e => { const p = P(), l = p.lines.filter(l => l.speaker === e.dataset.id).sort((a, b) => (b.end - b.start) - (a.end - a.start))[0]; if (!l) return toast('This speaker has no lines.', 'warn'); const d = S.ui.dubbed; S.ui.dubbed = false; seek(l.start); play(Math.min(l.end, l.start + 6)).then(() => { S.ui.dubbed = d; renderTransport(); }); };
ACT.tryVoice = async e => { const p = P(), g = p.lang, s = SP(e.dataset.id), l = p.lines.find(l => l.speaker === s.id && rd(l, g).text.trim()); e.innerHTML = '<span class="spin"></span>'; const c = await tryVoice(voiceInfo(g, s.voice[g]), l ? rd(l, g).text : L(g).sample); renderLeft(); if (c) playFile(c); };
ACT.spMenu = e => { const p = P(), s = SP(e.dataset.id), r = e.getBoundingClientRect(), o = p.speakers.filter(x => x.id !== s.id); openMenu([...(o.length ? [{ hd: 'Same person as' }, ...o.map(x => [x.name, () => edit('Join speakers', q => { q.lines.forEach(l => { if (l.speaker === s.id) l.speaker = x.id; }); q.speakers = q.speakers.filter(y => y.id !== s.id); attach(q); })])] : [{ hd: 'There is only one speaker' }])], r.right - 210, r.bottom + 4, e); };

/* ---------- Export ---------- */
const ISO3 = { en: 'eng', hi: 'hin', te: 'tel', ta: 'tam', kn: 'kan', ml: 'mal', bn: 'ben', mr: 'mar', gu: 'guj', pa: 'pan', es: 'spa', fr: 'fre', de: 'ger', ja: 'jpn', ko: 'kor', ar: 'ara', zh: 'chi', ru: 'rus', it: 'ita', pt: 'por', ur: 'urd' };
ACT.export = () => {
  const p = P(), g = p.lang; if (!canDub(p)) return; const c = p.lines.map(l => stateOf(l, g)), no = c.filter(s => s === 'empty' || s === 'text').length, old = c.filter(s => s === 'stale').length, mkv = !/mp4|mov/.test(p.info.container);
  dialog(dlg('Export', `<label class="fld">Format<select class="in" name="f">${opt('mp4', 'MP4 video', mkv ? 'mkv' : 'mp4')}${opt('mov', 'MOV video')}${opt('mkv', 'MKV video', mkv ? 'mkv' : 'mp4')}${opt('wav', 'WAV, sound only')}${opt('srt', 'SRT subtitles')}</select></label><div class="stack vo"><label class="chk"><input type="checkbox" name="o" checked>Include the original sound as a second track</label><label class="chk"><input type="checkbox" name="s">Include ${esc(langName(g))} subtitles</label><p class="mut sm">The picture is copied exactly as it is in the original, and checked afterwards.</p></div>${no ? `<div class="note warn">${ico('warn')}<span>${plural(no, 'line')} ${no === 1 ? 'has' : 'have'} no ${esc(langName(g))} voice yet. The original voice is heard there.</span></div>` : ''}${old ? `<div class="note warn">${ico('warn')}<span>${plural(old, 'line')} changed after being spoken. The earlier version is used.</span></div>` : ''}`, '<button type="button" class="btn" data-close>Cancel</button><button class="btn pri">Choose where to save</button>'), {
    onOpen(d) { $('[name=f]', d).onchange = e => { $('.vo', d).hidden = /wav|srt/.test(e.target.value); }; },
    onSubmit(f) { exportTo(p.id, g, f.get('f'), !!f.get('o'), !!f.get('s')); } });
};
async function exportTo(pid, g, ext, keep, subs) {
  const p = S.projects.find(p => p.id === pid), name = `${p.name} (${langName(g)})`; if (ext === 'srt') return call('save_file', { name: name + '.srt', text: srt(p, g) }).then(ok => ok && toast('Subtitles saved', 'ok'), e => toast(String(e), 'bad'));
  const path = await call('pick_save', { name, ext }).catch(e => { toast(String(e), 'bad'); }); if (!path) return; if (U.playing) pause(); aud.removeAttribute('src'); aud.load(); U.src = ''; delete MIXED[pid + g];
  const r = await run('export', 'Export ' + name, { lang: g, mix: mixSpec(p, g), path, export: { lang3: ISO3[g] || 'und', src3: ISO3[p.src] || 'und', keep_original: keep, subs: subs ? srt(p, g) : null } }, { pid }); if (!r) return;
  dialog(dlg('Exported', `<p>${esc(r.path)}</p>${r.same === undefined ? '' : r.same ? `<div class="note ok">${ico('check')}<span>Checked: the picture is identical to the original, bit for bit.</span></div>` : `<div class="note">${ico('info')}<span>The picture was copied without re-encoding. Its container changed, so it couldn’t be compared bit for bit.</span></div>`}`, '<button type="button" class="btn" data-close>Close</button><button class="btn pri">Show the file</button>'), { onSubmit() { call('show_file', { path: r.path }).catch(e => toast(String(e), 'bad')); } });
}

/* ---------- Everything else ---------- */
ACT.play = () => U.playing ? pause() : play(); ACT.toStart = () => seek(0); ACT.back5 = () => seek(U.t - 5); ACT.fwd5 = () => seek(U.t + 5);
ACT.hear = e => { const on = U.playing; if (on) pause(); S.ui.dubbed = e.dataset.v === '1'; atLine = undefined; renderTransport(); head(); if (on) play(); queueSave(); };
ACT.undo = () => { undo(); if (LN(U.line)) renderInsp(true); }; ACT.redo = () => { redo(); if (LN(U.line)) renderInsp(true); };
ACT.zoomIn = () => zoom(1.5); ACT.zoomOut = () => zoom(1 / 1.5); ACT.zoomFit = () => zoom(0); ACT.pane = e => setPane(e.dataset.v);
ACT.jobs = () => { const b = $('#jobs'); b.hidden = !b.hidden; renderJobs(); }; ACT.stopJob = e => stopJob(e.dataset.id);
document.addEventListener('click', e => { const t = e.target.closest('[data-act]'); if (menuEl && !e.target.closest('.menu')) closeMenu(); if (!t || t.disabled) return; const f = ACT[t.dataset.act]; if (f) { e.stopPropagation(); f(t, e); } });
document.addEventListener('change', e => { const t = e.target.closest('[data-chg]'); if (t) CHG[t.dataset.chg]?.(t, e); if (e.target.matches('input[type=range][data-inp]')) typedDone(); });
document.addEventListener('input', e => { const t = e.target.closest('[data-inp]'); if (!t) return; if (t.type === 'range') { t.style.setProperty('--v', (t.value - t.min) / (t.max - t.min) * 100 + '%'); const o = t.parentElement.querySelector('output'); if (o) o.textContent = t.dataset.inp === 'lnSpeed' ? times(t.value) : dB(+t.value); } INP[t.dataset.inp]?.(t, e); });
document.addEventListener('focusout', e => { if (e.target.matches('textarea')) typedDone(); });
document.addEventListener('keydown', e => {
  const t = e.target, txt = t.matches('textarea,select,input:not([type=range],[type=checkbox])'), mod = e.ctrlKey || e.metaKey, k = e.key;
  if (mod && k.toLowerCase() === 's') { e.preventDefault(); typedDone(); return save(); } if ($('dialog[open]') || S.page !== 'studio' && !(k === 'Enter' && t.matches('[role=button]'))) return;
  if (k === 'Enter' && t.matches('[role=button]')) return t.click(); if (txt) { if (k === 'Escape') t.blur(); return; }
  if (mod && k.toLowerCase() === 'z') { e.preventDefault(); return e.shiftKey ? ACT.redo() : ACT.undo(); } if (mod && k.toLowerCase() === 'y') { e.preventDefault(); return ACT.redo(); } if (mod || e.altKey) return; if (t.matches('input[type=range]') && /Arrow/.test(k)) return;
  const f = { ' ': () => t.matches('button') && t.id !== 'playBtn' ? 0 : ACT.play(), ArrowDown: () => stepLine(1), ArrowUp: () => stepLine(-1), ArrowLeft: () => seek(U.t - 1), ArrowRight: () => seek(U.t + 1), Home: () => seek(0), Enter: () => t.matches('button:not(.ln)') ? 0 : $('#lnDst')?.focus(), Delete: () => ACT.deleteLine(), Backspace: () => ACT.deleteLine(), s: () => ACT.splitLine(), Escape: () => ACT.deselect() }[k]; if (f && f() !== 0) e.preventDefault();
});
let tipT = 0; document.addEventListener('pointerover', e => { const t = e.target.closest?.('[data-tip]'); clearTimeout(tipT); $('#tip').hidden = true; if (t && e.pointerType === 'mouse') tipT = setTimeout(() => { if (!t.isConnected) return; const b = $('#tip'), r = t.getBoundingClientRect(); b.textContent = t.dataset.tip; b.hidden = false; const w = b.offsetWidth; b.style.left = clamp(r.left + r.width / 2 - w / 2, 4, innerWidth - w - 4) + 'px'; b.style.top = (r.bottom + 30 > innerHeight ? r.top - b.offsetHeight - 6 : r.bottom + 6) + 'px'; }, 450); });
$$('.split').forEach(s => { const k = s.dataset.split, put = v => { S.ui[k] = v; document.documentElement.style.setProperty('--' + k, k === 'upper' ? v + '%' : v + 'px'); TL.dirty = true; }, lim = v => k === 'upper' ? clamp(v, 25, 75) : clamp(v, 230, innerWidth * .4); if (S.ui[k]) put(S.ui[k]);
  s.onpointerdown = e => { s.setPointerCapture(e.pointerId); s.classList.add('drag'); s.onpointermove = m => put(lim(k === 'left' ? m.clientX - $('#leftPane').getBoundingClientRect().left : k === 'right' ? innerWidth - m.clientX : (m.clientY - $('#work').getBoundingClientRect().top) / $('#work').clientHeight * 100)); s.onpointerup = () => { s.onpointermove = null; s.classList.remove('drag'); queueSave(); }; };
  s.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); put(lim(S.ui[k] + d * (k === 'upper' ? 2 : k === 'right' ? -10 : 10))); queueSave(); } }; });
addEventListener('beforeunload', () => { typedDone(); if (U.dirty) save(); });

/* ---------- Start ---------- */
async function boot() {
  TL.init(); setPane('timeline'); if (!TA) { document.body.innerHTML = '<div class="empty"><h3>Svara is a desktop app</h3><p>Install it to use it. This page can’t work in a browser.</p></div>'; return; }
  await TA.event.listen('job', onJob); let b; try { b = await call('boot'); } catch (e) { refresh(); toast(String(e), 'bad'); return; }
  U.media = b.media; U.data = b.data; U.version = b.version; U.packs = b.packs; const s = b.settings;
  for (const x of b.projects) { const p = x.doc; if (p?.format !== 2 || !Array.isArray(p.lines)) continue; S.projects.push(p); U.disk[p.id] = { ready: x.ready && !!x.source, separated: x.separated, source: x.source }; p.lines.forEach(l => { for (const g in l.tr) remember(p, l, g); }); }
  Object.assign(S.ui, s.ui || {}); Object.assign(S, { cloud: s.cloud || {}, cloudUser: s.cloudUser || null, terms: s.terms || {}, open: (s.open || []).filter(i => S.projects.some(p => p.id === i)) });
  for (const k of ['left', 'right']) document.documentElement.style.setProperty('--' + k, S.ui[k] + 'px'); document.documentElement.style.setProperty('--upper', S.ui.upper + '%');
  if (S.open.includes(s.active)) openProject(s.active); refresh(); window.SVARA_READY = true; if (!b.check) ACT.packsRefresh(); return b;
}
