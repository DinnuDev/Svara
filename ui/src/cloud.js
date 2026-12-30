'use strict';
/* ==================================================================
   Team features, desktop app only: sign-in, organizations, sharing, sync.
   Tokens never reach this file. The Rust side keeps them and makes every request.
   ================================================================== */
(() => {
const T = window.__TAURI__?.core; if (!T) return;
const C = { st: { signed_in: false }, me: null, list: [], members: [], groups: [], tab: 'members', sync: '', log: [], sso: null };
const cloud = () => S.cloud || (S.cloud = {}), link = (id = S.active) => cloud()[id];
const canEdit = l => !l || l.role !== 'viewer', isAdmin = () => ['owner', 'admin'].includes(C.me?.role);
const ROLE = { viewer: 'Can view', editor: 'Can edit', owner: 'Owner', admin: 'Admin', member: 'Member' };

/* ---------- Requests ---------- */
async function api(method, path, body) {
  let r; try { r = await T.invoke('api', { method, path, body: body === undefined ? null : body }); } catch (e) { throw Object.assign(new Error(String(e)), { status: 0 }); }
  if (r.status === 401) { C.me = null; C.st.signed_in = false; refresh(); }
  if (r.status >= 400) throw Object.assign(new Error(r.body?.error || 'The server had a problem. Try again.'), { status: r.status, body: r.body });
  return r.body;
}
const act = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg, 'ok'); return true; } catch (e) { toast(e.message, 'bad'); return false; } };
// (name, text) => T.invoke('save_file', { name, text }).then(done => done && toast(name + ' saved', 'ok'), e => toast(String(e), 'bad'));

/* ---------- Project documents ---------- */
// Only the work travels: lines, times, translations and the choice of voice. The video, its sound and the voice clips stay on each computer.
const toDoc = p => ({ format: 2, project: { ...p, lines: p.lines.map(l => ({ ...l, tr: Object.fromEntries(Object.entries(l.tr).map(([g, { clip, ...t }]) => [g, t])) })) } });
const print = p => JSON.stringify({ ...toDoc(p).project, modified: 0, lang: 0, sid: 0 });
// A shared document comes from someone else's computer. Only fields that are always escaped may hold markup characters.
const FREE = new Set(['name', 'text']);
function clean(v, key = '') {
  if (typeof v === 'string') return FREE.has(key) ? v : v.replace(/[<>"'&`]/g, '');
  if (Array.isArray(v)) return v.map(x => clean(x, key));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => !/[<>"'&`]/.test(k) && k !== '__proto__').map(([k, x]) => [k, clean(x, k)]));
  return v;
}
const pidOf = id => Object.keys(cloud()).find(k => cloud()[k].id === id) || S.projects.find(p => p.sid === id)?.id; // the local copy linked to a server project
function adopt(id, r) { // put a downloaded project into the app
  const d = clean(r.doc), p = d?.project, list = Array.isArray; if (d?.format !== 2 || !p || !list(p.targets) || !list(p.lines) || !list(p.speakers)) throw new Error(d?.format === 1 ? 'This project was shared from Svara 1, which could not process real video. Share it again from this version.' : 'This project was made with a newer version of Svara. Update the app to open it.');
  p.lines.forEach(l => { l.tr = l.tr || {}; l.text = String(l.text ?? ''); l.start = +l.start || 0; l.end = Math.max(l.start + .1, +l.end || 0); for (const t of Object.values(l.tr)) { delete t.clip; t.text = String(t.text ?? ''); } }); p.speakers.forEach(x => { x.voice = x.voice || {}; if (!/^#[0-9a-f]{6}$/i.test(x.color)) x.color = COLORS[0]; }); p.mix = { background: 0, voice: 0, rest: 0, ...p.mix };
  p.id = pidOf(id) || 'c' + id; p.name = r.name; p.sid = id; const i = S.projects.findIndex(x => x.id === p.id); if (i < 0) S.projects.push(p); else { const own = S.projects[i]; if (own.targets.includes(own.lang) && p.targets.includes(own.lang)) p.lang = own.lang; S.projects[i] = p; }
  attach(p); cloud()[p.id] = { id, version: r.version, role: r.role, by: r.updated_by }; SENT[p.id] = print(p); delete HIST[p.id]; touch(); queueSave(p.id); return p;
}
const SENT = {};
// A project that came from someone else is removed from this computer. One that was made here stays, just no longer shared.
function drop(pid) { delete cloud()[pid]; if (pid.startsWith('c')) removeProject(pid); else queueSave(pid); touch(); }

/* ---------- Sync: save soon after a change, check for others' changes ---------- */
let pushT = 0, pushing = false;
function mark(pid = S.active) { const l = link(pid); if (!l || !canEdit(l)) return; l.dirty = true; C.sync = 'Waiting to sync'; clearTimeout(pushT); pushT = setTimeout(pushAll, 1500); }
async function pushAll() {
  if (pushing || !C.st.signed_in) return; pushing = true;
  try { for (const [pid, l] of Object.entries(cloud())) if (l.dirty && !l.conflict) await push(pid, l); } finally { pushing = false; renderStatus(); }
}
async function push(pid, l, force) {
  const p = S.projects.find(x => x.id === pid); if (!p) return; l.dirty = false; const now = print(p); if (!force && SENT[pid] === now) { C.sync = 'Synced'; renderStatus(); return; } C.sync = 'Syncing'; renderStatus();
  try { const r = await api('PUT', '/v1/projects/' + l.id, { name: p.name, doc: toDoc(p), base_version: force || l.version }); l.version = r.version; SENT[pid] = now; l.conflict = false; C.sync = 'Synced'; queueSave(); }
  catch (e) { if (e.status === 404) return lost(pid); l.dirty = true; C.sync = e.status === 0 ? 'Offline, will sync later' : 'Not synced'; if (e.status === 409) conflict(pid, l, e.body); else if (e.status === 403) { l.role = 'viewer'; l.dirty = false; toast('You can now only view ' + p.name + '. Your last change was not shared.', 'warn'); refresh(); } else if (e.status) toast(e.message, 'bad'); }
}
function lost(pid) { const n = S.projects.find(p => p.id === pid)?.name, own = !pid.startsWith('c'); drop(pid); refresh(); toast(own ? `${n} is no longer shared. Your copy on this computer stays.` : `${n} is no longer shared with you, so it was removed from this computer.`, 'warn'); }
function conflict(pid, l, b) {
  l.conflict = true; const p = S.projects.find(x => x.id === pid);
  const d = dialog(dlg('Two people changed this project', `<p>${esc(b.updated_by || 'A teammate')} saved <b>${esc(p.name)}</b> ${ago(+new Date(b.updated_at)).toLowerCase()}, while you were also editing it.</p><p class="mut">Nothing is lost either way. The version you don’t pick is kept.</p>`, `<button type="button" class="btn" data-k="mine">Use mine, keep theirs in history</button><button type="button" class="btn pri" data-k="theirs">Use theirs, keep mine as a copy</button>`, 'div'));
  d.addEventListener('cancel', e => e.preventDefault());
  $$('[data-k]', d).forEach(x => x.onclick = async () => { d.close(); if (x.dataset.k === 'mine') { await push(pid, l, b.version); refresh(); return; }
    await act(async () => { const r = await api('GET', '/v1/projects/' + l.id), copy = JSON.parse(JSON.stringify(p)); copy.id = uid('p'); copy.name = p.name + ' (my changes)'; delete copy.sid; const open = S.active === pid; adopt(l.id, r); C.sync = 'Synced'; S.projects.push(copy); queueSave(copy.id); if (open) openProject(pid); }, 'Opened the shared version. Yours is saved as a copy.'); refresh(); queueSave(); });
  d.querySelector('[data-close]')?.remove();
}
async function pull() {
  if (!C.st.signed_in || pushing) return; const pid = S.active, l = link(pid); if (!l || l.dirty || l.conflict || typed || TL.drag || live().some(j => j.pid === pid) || $('dialog[open]')) return;
  try { const r = await api('GET', `/v1/projects/${l.id}?since=${l.version}`); if (S.active !== pid || l.dirty) return; if (r.role !== l.role) { l.role = r.role; refresh(); }
    if (r.doc) { adopt(l.id, r); if (!LN(U.line)) U.line = null; else renderInsp(true); refresh(); toast(`Updated with changes from ${r.updated_by || 'a teammate'}.`, 'ok'); queueSave(); } C.sync = 'Synced'; renderStatus(); }
  catch (e) { if (e.status === 404) lost(pid); else if (e.status === 0) { C.sync = 'Offline'; renderStatus(); } }
}
setInterval(pull, 15000); setInterval(() => { if (Object.values(cloud()).some(l => l.dirty && !l.conflict)) pushAll(); }, 20000);

/* ---------- Sign-in ---------- */
async function start() { try { C.st = await T.invoke('cloud_status'); } catch { return; } if (C.st.signed_in) await loadMe(true); refresh(); }
async function loadMe(quiet) {
  try { const me = await api('GET', '/v1/me'), who = me.org.id + ':' + me.id; if (S.cloudUser && S.cloudUser !== who) Object.keys(cloud()).forEach(drop); S.cloudUser = who; C.me = me; await loadList(); pushAll(); }
  catch (e) { if (!quiet) toast(e.message, 'bad'); else if (e.status === 0) C.sync = 'Offline'; }
}
async function loadList() { C.list = await api('GET', '/v1/projects'); for (const [pid, l] of Object.entries(cloud())) { const r = C.list.find(x => x.id === l.id); if (r) l.role = r.role; else lost(pid); } }
ACT.signIn = () => {
  const d = dialog(dlg('Sign in to your organization', `<label class="fld">Server address<input class="in" id="ciS" name="server" required value="${esc(C.st.server || 'https://')}" placeholder="https://svara.example.com"></label><label class="fld">Organization name<input class="in" id="ciO" name="org" required value="${esc(C.st.org || '')}" placeholder="acme" autocapitalize="off" spellcheck="false"></label><p class="mut sm" id="ciM">Your browser opens so you can sign in with your work account. Svara never sees your password.</p>`, `<button type="button" class="btn" data-close>Cancel</button><button class="btn pri" id="ciGo">Continue in browser</button>`), {
    onSubmit(f) { const go = $('#ciGo', d), m = $('#ciM', d); go.disabled = true; go.innerHTML = '<span class="spin"></span>Waiting for your browser'; m.style.color = ''; m.textContent = 'Finish signing in there, then come back here.';
      T.invoke('sign_in', { server: f.get('server').trim(), org: f.get('org').trim().toLowerCase() }).then(async st => { C.st = st; await loadMe(); d.close(); refresh(); if (C.me) toast(`Signed in to ${C.me.org.name} as ${C.me.name}.`, 'ok'); if (!st.secure_storage) toast('This computer has no password store, so you’ll need to sign in again next time.', 'warn'); }, e => { if (!d.isConnected) return; go.disabled = false; go.textContent = 'Try again'; m.textContent = String(e); m.style.color = '#ffaaa4'; }); return false; } });
  d.addEventListener('close', () => { if (!C.st.signed_in) T.invoke('cancel_sign_in').catch(() => {}); });
};
ACT.signOut = async () => {
  await pushAll(); const un = Object.entries(cloud()).filter(([, l]) => l.dirty).length, fin = async () => { await T.invoke('sign_out').catch(() => {}); Object.keys(cloud()).forEach(drop); S.cloudUser = null; C.st = { ...C.st, signed_in: false }; C.me = null; C.list = []; C.sync = ''; if (S.page === 'team') S.page = 'home'; save(); refresh(); toast('Signed out. Projects shared by others were removed from this computer.', 'ok'); };
  if (un) confirmBox('Sign out with unsynced changes?', `${plural(un, 'shared project')} ${un === 1 ? 'has' : 'have'} changes that haven’t reached the server. They will be lost.`, 'Sign out anyway', () => { fin(); }); else fin();
};
ACT.account = e => { const r = e.getBoundingClientRect(); openMenu([{ hd: `${C.me.name}, ${C.me.email}` }, { hd: `${C.me.org.name}, ${ROLE[C.me.role].toLowerCase()}` }, '-', ['Team', () => goTo('team'), { icon: 'users' }], ['Sign out', () => ACT.signOut(), { icon: 'out' }]], r.right - 220, r.bottom + 4, e); };

/* ---------- Sharing ---------- */
ACT.share = async () => {
  const p = P(); if (!p) return; if (!C.me) return ACT.signIn(); const l = link();
  if (!l) return confirmLike('Share ' + p.name + '?', `This puts the project on ${C.me.org.name}’s server: its lines, times, translations and voice choices. Your video, its sound and the voice clips stay on this computer, so each person needs their own copy of the video. Only people you choose can open it.`, 'Put on server', () => { act(async () => {
    const r = await api('POST', '/v1/projects', { name: p.name, doc: toDoc(p) }); cloud()[p.id] = { id: r.id, version: r.version, role: 'owner' }; p.sid = r.id; SENT[p.id] = print(p); C.sync = 'Synced'; queueSave(p.id); refresh(); await loadList(); shareDialog(); }); });
  shareDialog();
};
async function shareDialog() {
  const p = P(), l = link(), own = l.role === 'owner', d = dialog('<div></div>', {});
  const draw = async () => {
    let acc; try { [acc, C.members, C.groups] = await Promise.all([api('GET', `/v1/projects/${l.id}/access`), api('GET', '/v1/members'), api('GET', '/v1/groups')]); } catch (e) { toast(e.message, 'bad'); d.close(); return; }
    const has = new Set(acc.map(a => a.user_id || a.group_id)), ppl = C.members.filter(m => !m.disabled && !has.has(m.id)), gs = C.groups.filter(g => !has.has(g.id));
    d.innerHTML = dlg('Share ' + p.name, `${own ? `<div class="row wrap"><select class="in grow" id="shW" aria-label="Person or group">${gs.length ? `<optgroup label="Groups">${gs.map(g => `<option value="g:${g.id}">${esc(g.name)}, ${plural(g.members.length, 'person').replace('persons', 'people')}</option>`).join('')}</optgroup>` : ''}${ppl.length ? `<optgroup label="People">${ppl.map(m => `<option value="u:${m.id}">${esc(m.name)} (${esc(m.email)})</option>`).join('')}</optgroup>` : ''}${!gs.length && !ppl.length ? '<option value="">Everyone already has access</option>' : ''}</select><select class="in" id="shR" style="width:112px" aria-label="Access"><option value="editor">Can edit</option><option value="viewer">Can view</option></select><button type="button" class="btn pri" id="shAdd" ${!gs.length && !ppl.length ? 'disabled' : ''}>Share</button></div><p class="mut sm">People appear here after they sign in to Svara for the first time.</p>` : '<div class="note">Only a project owner can change who has access.</div>'}
    <ul>${acc.map(a => `<li class="row" style="padding:8px 0;border-top:1px solid var(--line)">${ico(a.group_id ? 'users' : 'user')}<span class="grow ell"><b>${esc(a.name)}</b>${a.email ? ` <span class="mut">${esc(a.email)}</span>` : ' <span class="mut">Group</span>'}${a.user_id === C.me.id ? ' <span class="mut">(you)</span>' : ''}</span>${own ? `<select class="in" style="width:112px" data-w="${a.user_id ? 'u:' + a.user_id : 'g:' + a.group_id}" aria-label="Access for ${esc(a.name)}">${['viewer', 'editor', ...(a.user_id ? ['owner'] : [])].map(r => opt(r, ROLE[r], a.role)).join('')}<option value="-">Remove</option></select>` : `<span class="mut">${ROLE[a.role]}</span>`}</li>`).join('')}</ul>`, `<button type="button" class="btn" id="shH">Version history</button><span class="grow"></span><button type="button" class="btn pri" data-close>Done</button>`, 'div');
    const put = async (w, role) => { const b = w[0] === 'u' ? { user_id: w.slice(2) } : { group_id: w.slice(2) }; await act(() => api('PUT', `/v1/projects/${l.id}/access`, role === '-' ? b : { ...b, role })); draw(); };
    const add = $('#shAdd', d); if (add) add.onclick = () => put($('#shW', d).value, $('#shR', d).value); $$('[data-w]', d).forEach(s => s.onchange = () => put(s.dataset.w, s.value)); $('#shH', d).onclick = () => { d.close(); historyDialog(); };
  }; draw();
}
async function historyDialog() {
  const p = P(), l = link(); await pushAll(); let v; try { v = await api('GET', `/v1/projects/${l.id}/versions`); } catch (e) { return toast(e.message, 'bad'); }
  const d = dialog(dlg('Version history', `<p class="mut">The last 50 saves of ${esc(p.name)}. Restoring adds a new version, so nothing is overwritten.</p><ul>${v.map((x, i) => `<li class="row" style="padding:7px 0;border-top:1px solid var(--line)"><span class="num" style="width:44px">${x.version}</span><span class="grow">${esc(x.saved_by || 'Unknown')} <span class="mut">${new Date(x.saved_at).toLocaleString()}</span></span>${i ? (canEdit(l) ? `<button type="button" class="btn s" data-v="${x.version}">Restore</button>` : '') : '<span class="tag ok">Current</span>'}</li>`).join('')}</ul>`, '<button type="button" class="btn pri" data-close>Close</button>', 'div'));
  $$('[data-v]', d).forEach(b => b.onclick = () => { d.close(); act(async () => { await api('POST', `/v1/projects/${l.id}/versions/${b.dataset.v}/restore`); adopt(l.id, await api('GET', '/v1/projects/' + l.id)); openProject(pidOf(l.id)); }, `Version ${b.dataset.v} restored.`); });
}
ACT.openCloud = e => act(async () => { const id = e.dataset.id, has = pidOf(id); if (has && link(has)) return openProject(has); const mine = has && S.projects.find(p => p.id === has), was = mine && print(mine), old = mine && JSON.stringify(mine), p = adopt(id, await api('GET', '/v1/projects/' + id)); if (mine && was !== print(p)) { const k = JSON.parse(old); k.id = uid('p'); k.name += ' (from this computer)'; delete k.sid; S.projects.push(k); queueSave(k.id); toast('The shared version was opened. Changes you made while signed out are kept as a separate copy.', 'warn'); } openProject(p.id); });
ACT.refreshCloud = () => act(async () => { await loadList(); refresh(); });

/* ---------- Team page ---------- */
PAGES.team = () => {
  if (!C.me) return `<h1>Team</h1><div class="empty">${ico('users')}<h3>Work with your team</h3><p>Sign in with your work account to share projects with people and groups in your organization.</p>${btn('signIn', 'Sign in', { c: 'pri' })}</div>`;
  const tabs = [['members', 'Members'], ['groups', 'Groups'], ...(C.me.role === 'owner' ? [['sso', 'Sign-in']] : []), ...(isAdmin() ? [['log', 'Activity']] : [])], ad = isAdmin(); let b = '';
  if (C.tab === 'members') b = `<div class="panel tw"><table class="rt"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Last sign-in</th><th>Status</th><th></th></tr></thead><tbody>${C.members.map(m => `<tr><td><b>${esc(m.name)}</b>${m.id === C.me.id ? ' <span class="mut">(you)</span>' : ''}</td><td class="mut">${esc(m.email)}</td><td>${ad && (C.me.role === 'owner' || m.role !== 'owner') ? `<select class="in" style="width:120px" data-chg="tmRole" data-id="${m.id}" aria-label="Role of ${esc(m.name)}">${(C.me.role === 'owner' ? ['member', 'admin', 'owner'] : ['member', 'admin']).map(r => opt(r, ROLE[r], m.role)).join('')}</select>` : ROLE[m.role]}</td><td class="mut">${ago(+new Date(m.last_login))}</td><td><span class="tag ${m.disabled ? '' : 'ok'}">${m.disabled ? 'Turned off' : 'Active'}</span></td><td class="act">${ad && m.id !== C.me.id ? btn('tmOff', m.disabled ? 'Turn on' : 'Turn off', { c: 's', d: `data-id="${m.id}"` }) : ''}</td></tr>`).join('')}</tbody></table></div><p class="mut sm">Anyone your sign-in provider lets in joins as a member. Admins manage people and groups, but can’t open projects that aren’t shared with them.</p>`;
  if (C.tab === 'groups') b = `${ad ? `<div>${btn('tgNew', 'New group', { i: 'plus' })}</div>` : ''}${C.groups.length ? `<div class="vgrid">${C.groups.map(g => `<article class="panel"><div class="hd"><h2 class="ell">${esc(g.name)}</h2>${ad ? ib('tgDel', 'trash', 'Delete ' + g.name, { d: `data-id="${g.id}"` }) : ''}</div><div class="bd stack">${g.members.map(id => { const m = C.members.find(x => x.id === id); return m ? `<div class="row"><span class="grow ell">${esc(m.name)}</span>${ad ? ib('tgRem', 'x', 'Remove ' + m.name, { s: 1, d: `data-id="${g.id}" data-u="${id}"` }) : ''}</div>` : ''; }).join('') || '<p class="mut">No members yet.</p>'}${ad ? `<select class="in" data-chg="tgAdd" data-id="${g.id}" aria-label="Add someone to ${esc(g.name)}"><option value="">Add a person…</option>${C.members.filter(m => !g.members.includes(m.id) && !m.disabled).map(m => opt(m.id, m.name)).join('')}</select>` : ''}</div></article>`).join('')}</div>` : `<div class="empty">${ico('users')}<h3>No groups yet</h3><p>Share a project with a group, and everyone in it gets access.</p></div>`}`;
  if (C.tab === 'sso' && C.sso) b = `<div class="two"><form class="panel" id="ssoF"><div class="hd"><h2>OpenID Connect provider</h2></div><div class="bd g2"><label class="fld full">Issuer address<input class="in" id="soI" value="${esc(C.sso.issuer)}" required></label><label class="fld">Client ID<input class="in" id="soC" value="${esc(C.sso.client_id)}" required></label><label class="fld">Client secret<input class="in" id="soS" type="password" autocomplete="off" placeholder="${C.sso.has_secret ? 'Saved. Leave empty to keep it.' : 'Not set'}"></label><label class="fld full">Allowed email domains, separated by commas<input class="in" id="soD" value="${esc(C.sso.allowed_domains.join(', '))}" required></label><div class="full">${btn('ssoSave', 'Check and save', { c: 'pri' })}</div></div></form><aside class="panel"><div class="hd"><h2>At your provider</h2></div><div class="bd stack"><p>Register Svara as a web application and use this redirect address:</p><pre>${esc(C.sso.redirect_uri)}</pre><p class="mut sm">Allow the openid, email and profile scopes. Changing the issuer signs everyone else out.</p></div></aside></div>`;
  if (C.tab === 'log') b = `<div class="panel tw"><table class="rt"><thead><tr><th>Action</th><th>By</th><th>Target</th><th>When</th></tr></thead><tbody>${C.log.map(x => `<tr><td>${esc((x.action[0].toUpperCase() + x.action.slice(1)).replace(/_/g, ' '))}</td><td>${esc(x.actor || 'System')}</td><td class="mut ell" style="max-width:340px">${esc(C.list.find(p => p.id === x.target)?.name || x.target || '')}</td><td class="mut">${new Date(x.at).toLocaleString()}</td></tr>`).join('')}</tbody></table></div>`;
  return `<div class="ph-row"><div class="grow"><h1>${esc(C.me.org.name)}</h1><p>Signed in as ${esc(C.me.email)}, ${ROLE[C.me.role].toLowerCase()}</p></div>${btn('signOut', 'Sign out')}</div><div class="utabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-act="teamTab" data-v="${k}" aria-selected="${C.tab === k}">${l}</button>`).join('')}</div>${b}`;
};
async function loadTeam() { if (!C.me) return; await act(async () => { [C.members, C.groups] = await Promise.all([api('GET', '/v1/members'), api('GET', '/v1/groups')]); if (C.tab === 'sso') C.sso = await api('GET', '/v1/org/sso'); if (C.tab === 'log') C.log = await api('GET', '/v1/audit'); if (S.page === 'team') refresh(); }); }
ACT.teamTab = e => { C.tab = e.dataset.v; refresh(); loadTeam(); };
ACT.tgNew = () => askText('New group', 'Name', '', v => { act(() => api('POST', '/v1/groups', { name: v })).then(loadTeam); });
ACT.tgDel = e => { const g = C.groups.find(g => g.id === e.dataset.id); confirmBox(`Delete ${g.name}?`, 'Everyone in it loses access to projects shared with this group.', 'Delete group', () => { act(() => api('DELETE', '/v1/groups/' + g.id)).then(loadTeam); }); };
ACT.tgRem = e => act(() => api('DELETE', `/v1/groups/${e.dataset.id}/members/${e.dataset.u}`)).then(loadTeam);
ACT.tmOff = e => { const m = C.members.find(m => m.id === e.dataset.id), go = () => { act(() => api('PATCH', '/v1/members/' + m.id, { disabled: !m.disabled })).then(loadTeam); }; m.disabled ? go() : confirmBox(`Turn off ${m.name}’s account?`, 'They are signed out everywhere at once and can’t sign in again. Their projects stay.', 'Turn off', go); };
ACT.ssoSave = () => act(async () => { const s = $('#soS').value; await api('PUT', '/v1/org/sso', { issuer: $('#soI').value, client_id: $('#soC').value, allowed_domains: $('#soD').value.split(','), ...(s ? { client_secret: s } : {}) }); await loadTeam(); }, 'Sign-in settings checked and saved.');
CHG.tmRole = e => act(() => api('PATCH', '/v1/members/' + e.dataset.id, { role: e.value })).then(loadTeam);
CHG.tgAdd = e => { if (e.value) act(() => api('PUT', `/v1/groups/${e.dataset.id}/members/${e.value}`)).then(loadTeam); };

/* ---------- Hooks into the editor ---------- */
ICON.user = '<circle cx="8" cy="5.2" r="2.7"/><path d="M2.8 14c.3-3.2 2.4-4.8 5.200-4.800s4.900 1.600 5.200 4.800"/>';
NAV.splice(3, 0, ['team', 'Team', 'users']);
const wrap = (f, g) => (...a) => g(f, ...a), viewOnly = () => { if (canEdit(link())) return false; toast('You can only view this project. Ask its owner for edit access.', 'warn'); return true; };
commit = wrap(commit, (f, label, before) => { if (viewOnly()) { swap(before); return; } f(label, before); });
changed = wrap(changed, (f, p = P()) => { f(p); if (p) mark(p.id); });
undo = wrap(undo, f => { f(); mark(); }); redo = wrap(redo, f => { f(); mark(); });
translate = wrap(translate, (f, ...a) => viewOnly() ? Promise.resolve(false) : f(...a));
goTo = pg => { go(pg); if (pg === 'team') loadTeam(); if (pg === 'home' && C.me) loadList().then(() => S.page === pg && refresh(), () => {}); };
renderMenubar = wrap(renderMenubar, f => { f(); $('#acctSlot').innerHTML = C.me ? `<button class="btn s quiet" id="acct" data-act="account" aria-haspopup="menu" aria-label="Account: ${esc(C.me.name)}">${ico('users')}<span class="opt">${esc(C.me.org.name)}</span></button>` : btn('signIn', 'Sign in', { c: 's quiet', i: 'users' }); });
renderPTool = wrap(renderPTool, f => { f(); const l = link(); $('#ptool .exp')?.insertAdjacentHTML('beforebegin', (l && !canEdit(l) ? '<span class="tag">View only</span>' : '') + (P() ? btn('share', l ? 'Shared' : 'Share', { i: 'users', c: 'shr', tip: l ? 'See and change who has access' : 'Share with people in your organization' }) : '')); });
renderStatus = wrap(renderStatus, f => { f(); if (link() && C.sync) $('#stTime')?.insertAdjacentHTML('beforebegin', `<span id="syncSt">${esc(C.sync)}</span>`); });
const shared = () => { if (!C.me) return ''; const on = new Set(Object.values(cloud()).map(l => l.id)); return `<section class="panel"><div class="hd"><h2>Shared in ${esc(C.me.org.name)}</h2>${btn('refreshCloud', 'Refresh', { c: 's quiet' })}</div>${C.list.length ? `<div class="tw"><table class="rt"><thead><tr><th>Project</th><th>Access</th><th>Last change</th><th>Status</th><th></th></tr></thead><tbody>${C.list.map(p => `<tr><td><b>${esc(p.name)}</b></td><td>${ROLE[p.role]}</td><td class="mut">${ago(+new Date(p.updated_at))}${p.updated_by ? ' by ' + esc(p.updated_by) : ''}</td><td><span class="tag ${on.has(p.id) ? 'ok' : ''}">${on.has(p.id) ? 'On this computer' : 'On the server'}</span></td><td class="act">${btn('openCloud', 'Open', { c: 's', d: `data-id="${p.id}"` })}</td></tr>`).join('')}</tbody></table></div>` : '<div class="bd mut">Nothing is shared yet. Open a project and choose Share.</div>'}</section>`; };
PAGES.home = wrap(PAGES.home, f => f() + shared());
window.SVARA_CLOUD = start;
})();
