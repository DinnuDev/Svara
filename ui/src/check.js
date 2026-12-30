/* Runs the whole workflow by itself on one video and reports what happened. Used by the automatic tests on Windows, macOS
   and Linux. It does nothing unless the app was started with SVARA_CHECK_AUTO set. */
window.SVARA_RUN_CHECK = async () => {
  const log = {}, step = (k, v) => { log[k] = v; call('check_log', { text: k + ': ' + JSON.stringify(v) }); }, need = (c, m) => { if (!c) throw new Error(m); };
  const until = async (f, m, s = 30) => { for (let i = 0; i < s * 5; i++) { if (f()) return; await new Promise(r => setTimeout(r, 200)); } throw new Error('Waited too long: ' + m); };
  try {
    step('starts empty', S.projects.length === 0); await ACT.packsRefresh(); need(U.packs.languages.length, U.packErr || 'No languages');
    need(await install('core', 'Speech tools', coreParts()), 'Speech tools: ' + (JOBS.at(-1)?.error || "")); need(await install('te', 'Telugu', L('te').components), 'Telugu: ' + (JOBS.at(-1)?.error || "")); step('installed', Object.keys(U.packs.installed));
    const path = await call('pick_video'), p0 = newProject(uid('p'), 'Check'); S.projects.push(p0); openProject(p0.id); await importVideo(p0.id, path); need(P()?.info, 'Import: ' + (JOBS.at(-1)?.error || "")); step('video', P().info);
    need(await analyze(P().id, null, null), 'Dialogue: ' + (JOBS.at(-1)?.error || "")); step('heard', [P().src, P().speakers.length, P().lines.map(l => l.text)]); need(P().src === 'hi' && P().lines.length >= 5, 'The dialogue is wrong');
    edit('Add Telugu', p => { p.targets.push('te'); p.lang = 'te'; assignVoices(p, 'te'); }); S.terms.translation = Date.now(); await ACT.dub(); step('translated', P().lines.map(l => rd(l, 'te').text)); need(P().lines.every(l => stateOf(l, 'te') === 'voiced'), 'Not every line has a voice: ' + (JOBS.at(-1)?.error || "")); step('clips', P().lines.map(l => +rd(l, 'te').clip.dur.toFixed(2)));
    S.ui.dubbed = true; seek(0); await play(); await until(() => U.t > 2 && vid.currentTime > 1.5, `playback, sound at ${aud.currentTime}, picture at ${vid.currentTime}, ${aud.error?.message || ''} ${vid.error?.message || ''}`, 20); step('plays', { sound: aud.currentTime, picture: vid.currentTime, width: vid.videoWidth, file: aud.src.split('/').pop() }); pause();
    const out = await call('pick_save', { name: 'Check', ext: 'mp4' }), r = await run('export', 'Export', { lang: 'te', mix: mixSpec(P(), 'te'), path: out, export: { lang3: 'tel', src3: 'hin', keep_original: true, subs: srt(P(), 'te') } }, { pid: P().id }); need(r, 'Export: ' + (JOBS.at(-1)?.error || "")); step('exported', r); need(r.same, 'The picture changed');
    await save(); await call('check_done', { ok: true });
  } catch (e) { step('FAILED', String(e.message || e)); step('jobs', JOBS.map(j => [j.kind, j.state, j.stage, j.error])); await call('check_done', { ok: false }); }
};
