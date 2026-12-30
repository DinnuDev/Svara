/* ==================================================================
   2. PLAYER AND TIMELINE. The picture always comes from the video, the sound always from one audio file:
   the original sound, or the finished mix. What you hear is exactly what gets exported.
   ================================================================== */
const vid = $('#vid'), aud = $('#aud'), solo = new Audio();
const base = (pid = S.active) => U.media + pid + '/';
const MIXED = {}; let mixNo = 0, wantPlay = 0;
function mixSpec(p, lang) {
  const on = p.lines.filter(l => !l.keep && l.tr[lang]?.clip), m = p.mix, g = v => v <= -40 ? 0 : db(v);
  const at = l => Math.max(0, l.start + (l.tr[lang].offset || 0));
  return { clips: on.map(l => ({ file: l.tr[lang].clip.file, start: at(l), gain: db(l.tr[lang].gain || 0) })), cover: on.map(l => [Math.min(l.start, at(l)) - .06, Math.max(l.end, at(l) + l.tr[lang].clip.dur) + .06]), background: g(m.background), voice: g(m.voice), rest: g(m.rest) };
}
const canDub = p => !!p?.lang && disk(p.id).separated && p.lines.some(l => l.tr[p.lang]?.clip);
async function soundFor(p) { // the file to play, mixing first if something changed
  if (!S.ui.dubbed || !canDub(p)) return 'audio.wav';
  const spec = mixSpec(p, p.lang), key = JSON.stringify(spec), id = p.id + p.lang;
  if (MIXED[id]?.key !== key) {
    aud.removeAttribute('src'); aud.load(); U.src = '';
    if (!await run('mix', 'Mix', { lang: p.lang, mix: spec }, { pid: p.id, quiet: true })) return null;
    MIXED[id] = { key, n: ++mixNo };
  }
  return `mix-${p.lang}.wav?${MIXED[id].n}`;
}
function loadPicture() { const p = P(); solo.pause(); if (U.playing) pause(); if (!p || !disk().ready) { vid.removeAttribute('src'); vid.load(); aud.removeAttribute('src'); aud.load(); U.src = U.vsrc = ''; return; } const v = base() + 'source'; if (U.vsrc !== v + (disk().n || 0)) { U.vsrc = v + (disk().n || 0); vid.src = v + '?' + (disk().n || 0); vid.muted = true; vid.currentTime = U.t; } }
async function play(until) {
  const p = P(); if (!p || !disk().ready) return; const me = ++wantPlay; solo.pause(); loadPicture();
  const f = await soundFor(p); if (!f || me !== wantPlay || P() !== p && P()?.id !== p.id) return;
  const src = base() + f; if (U.src !== src) { U.src = src; aud.src = src; }
  if (U.t >= p.info.dur - .1) U.t = 0; U.until = until || null; aud.currentTime = U.t; vid.currentTime = U.t;
  try { await aud.play(); if (me !== wantPlay) return aud.pause(); vid.play().catch(() => {}); U.playing = true; renderTransport(); requestAnimationFrame(tick); } catch (e) { if (me === wantPlay && e.name !== 'AbortError') toast('The sound couldn’t be played. ' + e.message, 'bad'); }
}
function pause() { wantPlay++; aud.pause(); vid.pause(); solo.pause(); if (U.playing) { U.playing = false; vid.currentTime = U.t; } U.until = null; renderTransport(); }
function seek(t, quiet) { const p = P(); if (!p?.info) return; U.t = clamp(t, 0, p.info.dur); if (U.playing) { aud.currentTime = U.t; U.until = null; } vid.currentTime = U.t; head(); if (!quiet) follow(); }
function tick() {
  if (!U.playing) return; U.t = aud.currentTime; if (Math.abs(vid.currentTime - U.t) > .12 && !vid.seeking) vid.currentTime = U.t; if (vid.paused && !vid.ended) vid.play().catch(() => {});
  if (aud.ended || (U.until && U.t >= U.until)) { pause(); return; } head(); follow(); requestAnimationFrame(tick);
}
let atLine;
function head() { // everything that moves with the playhead
  const p = P(); if (!p) return; const n = $('#tcNow'); if (n) n.textContent = tc(U.t); TL.head();
  let lo = 0, hi = p.lines.length; while (lo < hi) { const m = (lo + hi) >> 1; p.lines[m].start <= U.t ? lo = m + 1 : hi = m; } const l = p.lines[lo - 1], on = l && U.t < l.end + .25 ? l : null;
  if (on !== atLine) { atLine = on; $('#sub').textContent = on ? (S.ui.dubbed && p.lang && !on.keep && rd(on, p.lang).text) || on.text : ''; }
}
function follow() { const s = $('#tlScroll'), x = U.t * S.ui.pps; if (x < s.scrollLeft || x > s.scrollLeft + s.clientWidth - 40) s.scrollLeft = x - 60; }
function playFile(src, end) { pause(); solo.src = src; solo.onended = end || null; solo.play().catch(e => e.name !== 'AbortError' && toast('The clip couldn’t be played. ' + e.message, 'bad')); }

/* ---------- Timeline ---------- */
const TOP = new WeakMap(), loudest = d => { if (!TOP.has(d)) TOP.set(d, Math.max(40, d.reduce((a, b) => b > a ? b : a, 0))); return TOP.get(d); };
const CP = new WeakMap(), clipPeaks = c => { if (!CP.has(c)) CP.set(c, bytes(c.peaks)); return CP.get(c); };
const ROW = [['ruler', 24], ['film', 46], ['orig', 62], ['back', 34], ['dub', 62]];
const TL = {
  dirty: true, drag: null, film: {},
  y(k) { let y = 0; for (const [n, h] of ROW) { if (n === k) return [y, h]; y += h; } return [y, 0]; },
  head() { const s = $('#tlScroll'); $('#ph').style.transform = `translateX(${U.t * S.ui.pps - s.scrollLeft}px)`; $('#ph').hidden = !P()?.info; },
  size() { const p = P(); $('#tlInner').style.width = (p?.info ? p.info.dur * S.ui.pps + 80 : 0) + 'px'; this.dirty = true; },
  draw() {
    const s = $('#tlScroll'), c = $('#tl'), p = P(), w = s.clientWidth, h = ROW.reduce((a, r) => a + r[1], 0); if (!w || S.page !== 'studio') return; const r = devicePixelRatio || 1;
    if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = w * r; c.height = h * r; c.style.width = w + 'px'; c.style.height = h + 'px'; }
    const g = c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); if (!p?.info) return;
    const z = S.ui.pps, x0 = s.scrollLeft, D = p.info.dur, X = t => t * z - x0, a = x0 / z, b = Math.min(D, (x0 + w) / z);
    // ruler
    g.fillStyle = '#1b1e22'; g.fillRect(0, 0, w, 24); g.font = '500 11px "IBM Plex Sans Condensed",sans-serif'; g.textBaseline = 'middle';
    const st = [.5, 1, 2, 5, 10, 30, 60, 120, 300, 600].find(v => v * z > 70) || 1200; for (let t = Math.floor(a / st) * st; t <= b; t += st) { g.fillStyle = '#4a525c'; g.fillRect(X(t), 15, 1, 9); g.fillStyle = '#a3acb5'; g.fillText(tc(t).replace(/\.0$/, ''), X(t) + 5, 11); }
    // pictures
    const [fy, fh] = this.y('film'), img = this.film[p.id]; if (img?.ok) { const tw = 128 * (fh - 4) / 72, n = 40; for (let i = Math.floor(x0 / tw); i * tw < x0 + w; i++) { const t = (i + .5) * tw / z; if (i * tw / z > D) break; g.drawImage(img, 128 * clamp(Math.floor(t / D * n), 0, n - 1), 0, 128, 72, i * tw - x0, fy + 2, tw - 1, fh - 4); } }
    const wave = (d, y, hh, col, from = 0, to = D, at = 0) => { if (!d) return; const loud = loudest(d); g.fillStyle = col; const i0 = Math.max(0, Math.floor(X(from))), i1 = Math.min(w, Math.ceil(X(to))), k = 100 / z; for (let x = i0; x < i1; x++) { const u = (x + x0 - at * z) * k; let m = 0; for (let j = Math.max(0, Math.floor(u)); j <= u + k && j < d.length; j++) if (d[j] > m) m = d[j]; const v = Math.max(1, m / loud * hh); g.fillRect(x, y + (hh - v) / 2, 1, v); } };
    const pk = U.peaks[p.id] || {}, sep = pk.vocals, [oy, oh] = this.y('orig'), [by, bh] = this.y('back'), [dy, dh] = this.y('dub');
    g.fillStyle = '#121417'; g.fillRect(0, by, w, bh); g.fillStyle = '#17191d'; g.fillRect(0, oy, w, oh); g.fillRect(0, dy, w, dh);
    wave(sep || pk.audio, oy + 20, oh - 24, '#5c6670'); wave(pk.background, by + 3, bh - 6, '#4f8074');
    const blk = (x, y, ww, hh, col, on, text, dim) => { g.globalAlpha = dim ? .45 : 1; g.fillStyle = col + (on ? '66' : '2e'); g.fillRect(x, y, ww, hh); g.fillStyle = col; g.fillRect(x, y, ww, 2); g.fillRect(x, y, 2, hh); if (on) { g.strokeStyle = '#e6e9ec'; g.lineWidth = 1.5; g.strokeRect(x + .75, y + .75, ww - 1.5, hh - 1.5); } if (ww > 26) { g.save(); g.beginPath(); g.rect(x + 6, y, ww - 10, hh); g.clip(); g.fillStyle = '#e6e9ec'; g.font = '12px "IBM Plex Sans","Noto Sans Telugu","Noto Sans Tamil","Noto Sans Devanagari",sans-serif'; g.fillText(text, x + 7, y + 11); g.restore(); } g.globalAlpha = 1; };
    for (const l of p.lines) {
      if (l.end < a - 30 || l.start > b) continue; const col = SP(l.speaker, p)?.color || '#8a97a5', on = l.id === U.line; if (l.end >= a) blk(X(l.start), oy + 2, Math.max(3, (l.end - l.start) * z), oh - 4, col, on, l.text);
      if (!p.lang) continue; const t = rd(l, p.lang), cl = t.clip, s2 = l.start + (t.offset || 0), st = stateOf(l, p.lang, p);
      if (l.keep) blk(X(l.start), dy + 2, (l.end - l.start) * z, dh - 4, '#7f8993', on, 'Original voice kept', true);
      else if (cl) { const bad = fitOf(l, p.lang).k === 'bad'; blk(X(s2), dy + 2, cl.dur * z, dh - 4, bad ? '#ea6a63' : '#a986f0', on, t.text, st === 'stale'); wave(clipPeaks(cl), dy + 22, dh - 27, bad ? '#ea6a63' : '#a986f0', s2, s2 + cl.dur, s2); }
      else if (t.text) { g.setLineDash([4, 3]); g.strokeStyle = '#57468a'; g.lineWidth = 1; g.strokeRect(X(l.start) + .5, dy + 4.5, (l.end - l.start) * z - 1, dh - 9); g.setLineDash([]); if ((l.end - l.start) * z > 40) { g.save(); g.beginPath(); g.rect(X(l.start), dy, (l.end - l.start) * z - 4, dh); g.clip(); g.fillStyle = '#a3acb5'; g.fillText(t.text, X(l.start) + 7, dy + dh / 2); g.restore(); } }
    }
    this.head();
  },
  hit(x, y) { const p = P(), z = S.ui.pps, t = (x + $('#tlScroll').scrollLeft) / z, [oy, oh] = this.y('orig'), [dy, dh] = this.y('dub'); if (!p?.info) return null; if (y >= oy && y < oy + oh) for (let i = p.lines.length; i--;) { const l = p.lines[i]; if (t >= l.start - 4 / z && t <= l.end + 4 / z) { const a = Math.abs(t - l.start) * z, b = Math.abs(t - l.end) * z, e = Math.min(7, (l.end - l.start) * z / 4); return { l, part: a <= e ? 'start' : b <= e ? 'end' : 'move', t }; } }
    if (y >= dy && y < dy + dh && p.lang) for (let i = p.lines.length; i--;) { const l = p.lines[i], c = rd(l, p.lang), s = l.start + (c.offset || 0), e = c.clip ? s + c.clip.dur : l.end; if (t >= s && t <= e) return { l, part: c.clip ? 'dub' : 'none', t }; } return { t }; },
  init() {
    const c = $('#tl'), s = $('#tlScroll'), pos = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    s.addEventListener('scroll', () => { this.dirty = true; });
    s.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(-e.deltaY * .004), e.clientX - s.getBoundingClientRect().left); } else if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); s.scrollLeft += e.deltaY; } }, { passive: false });
    new ResizeObserver(() => { this.dirty = true; }).observe(s);
    c.addEventListener('pointermove', e => { if (!this.drag) { const h = this.hit(...pos(e)); c.style.cursor = !h?.l ? 'default' : h.part === 'start' || h.part === 'end' ? 'ew-resize' : 'pointer'; return; }
      const d = this.drag, p = P(), dt = (e.clientX - d.x) / S.ui.pps, l = LN(d.id); if (d.part === 'seek') return seek(this.hit(...pos(e)).t, true); if (!d.moved && Math.abs(e.clientX - d.x) < 4) return; if (d.ro || !l) return; d.moved = true;
      if (d.part === 'start') l.start = clamp(d.a + dt, 0, l.end - .2); else if (d.part === 'end') l.end = clamp(d.b + dt, l.start + .2, p.info.dur); else if (d.part === 'move') { l.start = clamp(d.a + dt, 0, p.info.dur - (d.b - d.a)); l.end = l.start + d.b - d.a; } else if (d.part === 'dub') TR(l, p.lang).offset = +clamp(d.o + dt, -l.start, 5).toFixed(2); this.dirty = true; });
    c.addEventListener('pointerdown', e => { if (e.button) return; const [x, y] = pos(e), h = this.hit(x, y); if (!h) return; c.focus(); c.setPointerCapture(e.pointerId); if (!h.l) { this.drag = { part: 'seek', x: e.clientX }; seek(h.t, true); return; } const l = h.l; select(l.id, { keep: true }); if (!U.playing) seek(clamp(h.t, l.start, l.end), true); this.drag = { part: h.part, id: l.id, x: e.clientX, a: l.start, b: l.end, o: rd(l, P().lang).offset || 0, before: snap(), ro: h.part === 'none' }; });
    const up = () => { const d = this.drag; this.drag = null; if (d?.moved) { const p = P(); p.lines.forEach(l => { l.start = +l.start.toFixed(3); l.end = +l.end.toFixed(3); }); sortLines(p); commit(d.part === 'dub' ? 'Move dubbed voice' : d.part === 'move' ? 'Move line' : 'Change line length', d.before); refresh(); } };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('dblclick', e => { const h = this.hit(...pos(e)); if (h?.l) { const l = h.l; seek(l.start); play(Math.max(l.end, l.start + (rd(l, P().lang).clip?.dur || 0)) + .1); } });
    const loop = () => { if (this.dirty) { this.dirty = false; this.draw(); } requestAnimationFrame(loop); }; loop();
  }
};
function zoom(f, at) { const p = P(), s = $('#tlScroll'); if (!p?.info) return; const o = S.ui.pps, x = at ?? clamp(U.t * o - s.scrollLeft, 0, s.clientWidth); S.ui.pps = clamp(o * f, Math.min(20, (s.clientWidth - 10) / p.info.dur), 400); TL.size(); s.scrollLeft = (s.scrollLeft + x) / o * S.ui.pps - x; }
async function loadTrack(pid) { // waveforms and pictures for the timeline
  const p = S.projects.find(x => x.id === pid); if (!p || !disk(pid).ready) return; const n = disk(pid).n || 0; if (U.peaks[pid]?.n === n && !!U.peaks[pid].vocals === disk(pid).separated) return;
  try { const r = await call('load_peaks', { pid }); U.peaks[pid] = { n, audio: bytes(r.audio), vocals: bytes(r.vocals), background: bytes(r.background) }; } catch { /* drawn without waveforms */ }
  if (!TL.film[pid] || TL.film[pid].n !== n) { const i = new Image(); i.n = n; i.onload = () => { i.ok = true; TL.dirty = true; }; i.src = base(pid) + 'film.jpg?' + n; TL.film[pid] = i; } TL.dirty = true;
}
