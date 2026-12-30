// End-to-end checks against a real PostgreSQL and a mock identity provider.
// Needs: DATABASE_ADMIN_URL pointing to an EMPTY database, and a built server binary.
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';

const ADMIN = process.env.DATABASE_ADMIN_URL, BIN = process.env.SVARA_BIN || 'target/debug/svara-server';
const PSQL = process.env.PSQL || 'psql', DEMO = process.argv.includes('--demo'); // --demo: skip the checks and leave a server running to click around in
if (!ADMIN) throw new Error('Set DATABASE_ADMIN_URL');
let bad = 0, n = 0;
const ok = (name, v) => { n++; if (!v) bad++; console.log((v ? 'ok   ' : 'FAIL ') + name); };
const b64 = x => Buffer.from(x).toString('base64url'), sha = x => crypto.createHash('sha256').update(x).digest('base64url'), tok = () => crypto.randomBytes(32).toString('base64url');

/* ---------- Mock provider: signs whoever we tell it to ---------- */
const good = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), evil = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
let person = {}, twist = {}; const codes = new Map();
function idp(port) {
  const iss = `http://127.0.0.1:${port}`;
  http.createServer((q, r) => {
    const u = new URL(q.url, iss), js = (c, o) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
    if (u.pathname === '/.well-known/openid-configuration') return js(200, { issuer: iss, authorization_endpoint: iss + '/authorize', token_endpoint: iss + '/token', jwks_uri: iss + '/jwks', response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'] });
    if (u.pathname === '/jwks') return js(200, { keys: [{ ...good.publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' }] });
    if (u.pathname === '/authorize') { const c = tok(); codes.set(c, Object.fromEntries(u.searchParams)); r.writeHead(302, { location: `${u.searchParams.get('redirect_uri')}?code=${c}&state=${encodeURIComponent(u.searchParams.get('state'))}` }); return r.end(); }
    if (u.pathname === '/token') {
      let b = ''; q.on('data', d => b += d).on('end', () => {
        const f = new URLSearchParams(b), a = codes.get(f.get('code')); codes.delete(f.get('code'));
        if (!a || sha(f.get('code_verifier') || '') !== a.code_challenge) return js(400, { error: 'invalid_grant' });
        const now = Date.now() / 1000 | 0, h = b64(JSON.stringify({ alg: 'RS256', kid: 'k1' })), p = b64(JSON.stringify({ iss, aud: a.client_id, iat: now, exp: now + 300, nonce: a.nonce, sub: person.sub, email: person.email, name: person.name, email_verified: true, ...twist.claims }));
        js(200, { access_token: 'x', token_type: 'Bearer', id_token: `${h}.${p}.${crypto.sign('sha256', Buffer.from(h + '.' + p), (twist.key || good).privateKey).toString('base64url')}` });
      }); return;
    }
    if (u.pathname === '/person') { person = Object.fromEntries(u.searchParams); return js(200, person); } // test control: who signs in next
    js(404, {});
  }).listen(port, '127.0.0.1');
  return iss;
}
const iss1 = idp(9101), iss2 = idp(9102);

/* ---------- Server ---------- */
const PORT = process.env.PORT || 8099, S = `http://127.0.0.1:${PORT}`, APPURL = (() => { const u = new URL(ADMIN); u.username = 'svara_app'; u.password = 'app-pw'; return u.href; })();
const env = { ...process.env, SVARA_DEV: '1', SVARA_PUBLIC_URL: S, SVARA_LISTEN: `127.0.0.1:${PORT}`, SVARA_SECRET_KEY: crypto.randomBytes(32).toString('base64'), SVARA_APP_DB_PASSWORD: 'app-pw', DATABASE_URL: APPURL, RUST_LOG: 'warn' };
const run = (a, e = {}) => execFileSync(BIN, a, { env: { ...env, ...e }, stdio: 'pipe' }).toString();
const fails = (a, e) => { try { run(a, e); return ''; } catch (x) { return x.stderr.toString() + x.stdout; } };
run(['migrate']); run(['migrate']);
const org = (slug, issuer, domains, owner) => run(['org-create', '--slug', slug, '--name', slug.toUpperCase(), '--issuer', issuer, '--client-id', 'svara', '--domains', domains, '--owner', owner], { SVARA_CLIENT_SECRET: 's3cret-' + slug });
org('acme', iss1, 'acme.test', 'ana@acme.test'); org('globex', iss2, 'globex.test', 'gus@globex.test');
ok('refuses to run as a database administrator', /administrator account/.test(fails(['serve'], { DATABASE_URL: ADMIN })));
ok('refuses an unencrypted remote database', /verified connection/.test(fails(['serve'], { DATABASE_URL: 'postgres://svara_app:x@db.example.com/svara' })));
ok('refuses gmail.com as a company domain', /Public ones/.test(fails(['org-create', '--slug', 'x1', '--name', 'x', '--issuer', iss1, '--client-id', 'x', '--domains', 'gmail.com', '--owner', 'a@gmail.com'])));
const srv = spawn(BIN, [], { env, stdio: ['ignore', 'inherit', 'inherit'] });
for (let i = 0; i < 50; i++) { try { if ((await fetch(S + '/healthz')).ok) break; } catch {} await new Promise(r => setTimeout(r, 100)); }

/* ---------- Helpers ---------- */
async function login(slug, who, o = {}) { // does what the desktop app and browser do
  person = who; twist = o.twist || {}; const v = tok(), st = tok();
  const a = await fetch(`${S}/auth/start?org=${slug}&port=45678&state=${st}&challenge=${sha(v)}`, { redirect: 'manual' });
  if (a.status !== 303) return { status: a.status };
  const ck = a.headers.get('set-cookie').split(';')[0], b = await fetch(a.headers.get('location'), { redirect: 'manual' }), cb = b.headers.get('location');
  const c = await fetch(cb, { redirect: 'manual', headers: o.noCookie ? {} : { cookie: ck } });
  if (c.status !== 303) return { status: c.status, page: await c.text(), cb, ck };
  const back = new URL(c.headers.get('location'));
  const t = await fetch(S + '/auth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: back.searchParams.get('code'), verifier: o.wrongVerifier ? tok() : v }) });
  return { status: t.status, ...(await t.json()), back, state: st, cb, ck, code: back.searchParams.get('code'), v };
}
const call = async (t, m, p, body) => { const r = await fetch(S + p, { method: m, headers: { authorization: 'Bearer ' + (t.access_token || t), 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return { s: r.status, b: await r.json().catch(() => null) }; };
const Ana = { sub: 'u1', email: 'ana@acme.test', name: 'Ana' }, Ben = { sub: 'u2', email: 'ben@acme.test', name: 'Ben' }, Cy = { sub: 'u3', email: 'cy@acme.test', name: 'Cy' }, Gus = { sub: 'u1', email: 'gus@globex.test', name: 'Gus' };

if (!DEMO) try {
  /* ---------- Sign-in ---------- */
  const ana = await login('acme', Ana), ben = await login('acme', Ben), cy = await login('acme', Cy), gus = await login('globex', Gus);
  ok('people sign in through their own provider', [ana, ben, cy, gus].every(x => x.status === 200));
  ok('app state is returned unchanged', ana.back.searchParams.get('state') === ana.state && ana.back.hostname === '127.0.0.1');
  const me = (await call(ana, 'GET', '/v1/me')).b; ok('first owner is recognised', me.role === 'owner' && me.org.slug === 'acme'); ok('others join as members', (await call(ben, 'GET', '/v1/me')).b.role === 'member');
  ok('same subject at two providers stays two people', (await call(gus, 'GET', '/v1/me')).b.org.slug === 'globex');
  ok('unknown organization', (await login('nope', Ana)).status === 404);
  ok('forged signature rejected', (await login('acme', Ana, { twist: { key: evil } })).status !== 200);
  ok('wrong audience rejected', (await login('acme', Ana, { twist: { claims: { aud: 'other' } } })).status !== 200);
  ok('wrong issuer rejected', (await login('acme', Ana, { twist: { claims: { iss: iss2 } } })).status !== 200);
  ok('expired token rejected', (await login('acme', Ana, { twist: { claims: { exp: 1000 } } })).status !== 200);
  ok('replayed nonce rejected', (await login('acme', Ana, { twist: { claims: { nonce: 'old' } } })).status !== 200);
  ok('other email domains rejected', (await login('acme', { ...Ben, sub: 'z', email: 'ben@evil.test' })).status === 403);
  ok('look-alike domain rejected', (await login('acme', { ...Ben, sub: 'z', email: 'ben@notacme.test' })).status === 403);
  ok('unverified email rejected', (await login('acme', Ben, { twist: { claims: { email_verified: false } } })).status === 403);
  ok('reply in a different browser rejected', (await login('acme', Ben, { noCookie: true })).status === 400);
  ok('code is useless without the app that asked', (await login('acme', Ben, { wrongVerifier: true })).status === 400);
  ok('sign-in code works once', (await fetch(S + '/auth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: ana.code, verifier: ana.v }) })).status === 400);
  ok('provider reply works once', (await fetch(ana.cb, { redirect: 'manual', headers: { cookie: ana.ck } })).status === 400);
  ok('no token, no access', (await call('', 'GET', '/v1/projects')).s === 401);

  /* ---------- Projects and sharing ---------- */
  const doc = { project: { name: 'Aakhri Platform', lines: ['తెలుగు'] } }, p = (await call(ana, 'POST', '/v1/projects', { name: 'Aakhri Platform', doc })).b, P = '/v1/projects/' + p.id;
  const ids = Object.fromEntries((await call(ana, 'GET', '/v1/members')).b.map(m => [m.name, m.id])), gusId = (await call(gus, 'GET', '/v1/me')).b.id;
  ok('not shared means not found', (await call(ben, 'GET', P)).s === 404 && (await call(ben, 'GET', '/v1/projects')).b.length === 0);
  ok('members cannot create groups', (await call(ben, 'POST', '/v1/groups', { name: 'x' })).s === 403);
  const g = (await call(ana, 'POST', '/v1/groups', { name: 'Telugu team' })).b.id; await call(ana, 'PUT', `/v1/groups/${g}/members/${ids.Ben}`);
  ok('duplicate group name refused', (await call(ana, 'POST', '/v1/groups', { name: 'telugu TEAM' })).s === 409);
  ok('share with a group', (await call(ana, 'PUT', P + '/access', { group_id: g, role: 'viewer' })).s === 200);
  const seen = await call(ben, 'GET', P); ok('group member can open it', seen.s === 200 && seen.b.role === 'viewer' && seen.b.doc.project.lines[0] === 'తెలుగు');
  ok('viewer cannot save', (await call(ben, 'PUT', P, { name: 'x', doc, base_version: 1 })).s === 403);
  ok('viewer cannot share', (await call(ben, 'PUT', P + '/access', { user_id: ids.Cy, role: 'editor' })).s === 403);
  ok('people outside the group still see nothing', (await call(cy, 'GET', P)).s === 404);
  await call(ana, 'PUT', P + '/access', { user_id: ids.Ben, role: 'editor' });
  ok('strongest role wins', (await call(ben, 'GET', P)).b.role === 'editor');
  ok('editor saves', (await call(ben, 'PUT', P, { name: 'v2', doc, base_version: 1 })).b.version === 2);
  const c = await call(ana, 'PUT', P, { name: 'stale', doc, base_version: 1 }); ok('stale save is refused, with who saved', c.s === 409 && c.b.updated_by === 'Ben' && c.b.version === 2);
  const race = await Promise.all(Array.from({ length: 8 }, () => call(ana, 'PUT', P, { name: 'race', doc, base_version: 2 }))); ok('simultaneous saves: exactly one wins', race.filter(r => r.s === 200).length === 1 && race.filter(r => r.s === 409).length === 7);
  ok('unchanged project sends no document', (await call(ana, 'GET', P + '?since=3')).b.doc === null);
  ok('restore an earlier version', (await call(ben, 'POST', P + '/versions/1/restore')).b.version === 4 && (await call(ana, 'GET', P)).b.name === 'Aakhri Platform');
  ok('last project owner cannot be removed', (await call(ana, 'PUT', P + '/access', { user_id: ids.Ana })).s === 400);
  await call(ana, 'PUT', P + '/access', { user_id: ids.Cy, role: 'viewer' }); ok('people can leave a project', (await call(cy, 'PUT', P + '/access', { user_id: ids.Cy })).s === 200 && (await call(cy, 'GET', P)).s === 404);
  await call(ana, 'DELETE', `/v1/groups/${g}/members/${ids.Ben}`); await call(ana, 'PUT', P + '/access', { user_id: ids.Ben }); ok('removing access takes effect at once', (await call(ben, 'GET', P)).s === 404);

  /* ---------- Separation between organizations ---------- */
  const cross = await Promise.all([call(gus, 'GET', P), call(gus, 'PUT', P, { name: 'x', doc, base_version: 4 }), call(gus, 'DELETE', P), call(gus, 'GET', P + '/versions'), call(gus, 'GET', P + '/access'), call(gus, 'PUT', P + '/access', { user_id: gusId, role: 'owner' }), call(gus, 'PATCH', '/v1/members/' + ids.Ben, { role: 'member' }), call(gus, 'DELETE', '/v1/groups/' + g)]);
  ok('another organization gets "not found" everywhere', cross.every(x => x.s === 404));
  ok('cannot share outside the organization', (await call(ana, 'PUT', P + '/access', { user_id: gusId, role: 'viewer' })).s === 400);
  ok('cannot add an outsider to a group', (await call(ana, 'PUT', `/v1/groups/${g}/members/${gusId}`)).s === 400);
  ok('member lists stay separate', (await call(gus, 'GET', '/v1/members')).b.length === 1);
  const sql = q => execFileSync(PSQL, [APPURL, '-Atc', q], { stdio: 'pipe' }).toString().trim(), refused = q => { try { sql(q); return false; } catch { return true; } };
  const tables = ['orgs', 'users', 'groups', 'group_members', 'projects', 'project_versions', 'project_access', 'sessions', 'audit'];
  ok('database itself hides every tenant row without an organization', tables.every(t => sql(`select count(*) from ${t}`) === '0'));
  const gorg = (await call(gus, 'GET', '/v1/me')).b.org.id; ok('database hides other organizations even from raw SQL', sql(`set app.org_id='${gorg}'; select count(*) from projects`).endsWith('0') && sql(`set app.org_id='${gorg}'; select count(*) from users`).endsWith('1'));
  ok('database refuses writes into another organization', refused(`set app.org_id='${gorg}'; insert into groups (org_id,name) values ('${me.org.id}','x')`));
  ok('activity log cannot be rewritten', refused(`set app.org_id='${gorg}'; delete from audit`) && refused(`set app.org_id='${gorg}'; update audit set action='x'`));
  const every = execFileSync(PSQL, [ADMIN, '-Atc', "select count(*) from pg_class c where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity and relname not in ('login_flows','login_codes','_sqlx_migrations')"]).toString().trim(); ok('no table was left without row security', every === '0');
  ok('provider secrets are encrypted', execFileSync(PSQL, [ADMIN, '-Atc', "select count(*) from orgs where position('s3cret'::bytea in client_secret_enc) > 0"]).toString().trim() === '0');

  /* ---------- Roles, SSO settings, sessions ---------- */
  ok('members cannot see sign-in settings', (await call(ben, 'GET', '/v1/org/sso')).s === 403);
  const sso = (await call(ana, 'GET', '/v1/org/sso')).b; ok('owner sees settings but never the secret', sso.has_secret === true && !JSON.stringify(sso).includes('s3cret'));
  ok('changing issuer needs the secret again', (await call(ana, 'PUT', '/v1/org/sso', { issuer: iss2, client_id: 'svara', allowed_domains: ['acme.test'] })).s === 400);
  ok('owner cannot lock themselves out', (await call(ana, 'PUT', '/v1/org/sso', { issuer: iss1, client_id: 'svara', allowed_domains: ['other.test'] })).s === 400);
  ok('a dead issuer is refused', (await call(ana, 'PUT', '/v1/org/sso', { issuer: 'http://127.0.0.1:1', client_id: 'svara', client_secret: 'x', allowed_domains: ['acme.test'] })).s === 400);
  await call(ana, 'PATCH', '/v1/members/' + ids.Ben, { role: 'admin' }); ok('admin cannot make owners', (await call(ben, 'PATCH', '/v1/members/' + ids.Cy, { role: 'owner' })).s === 403 && (await call(ben, 'PATCH', '/v1/members/' + ids.Ana, { role: 'member' })).s === 403);
  ok('last owner cannot step down', (await call(ana, 'PATCH', '/v1/members/' + ids.Ana, { role: 'member' })).s === 400);
  ok('admins do not see private projects', (await call(ben, 'GET', P)).s === 404);
  const rf = async t => { const r = await fetch(S + '/auth/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: t }) }); return { status: r.status, ...(await r.json()) }; };
  const r1 = await rf(cy.refresh_token); ok('session renews', r1.status === 200 && (await call(r1, 'GET', '/v1/me')).s === 200);
  ok('a copied refresh token ends the session', (await rf(cy.refresh_token)).status === 401 && (await call(r1, 'GET', '/v1/me')).s === 401 && (await rf(r1.refresh_token)).status === 401);
  const cy2 = await login('acme', Cy); await call(ana, 'PATCH', '/v1/members/' + ids.Cy, { disabled: true });
  ok('turning off an account works at once', (await call(cy2, 'GET', '/v1/me')).s === 401 && (await rf(cy2.refresh_token)).status === 401 && (await login('acme', Cy)).status === 403);
  await call(ben, 'POST', '/auth/logout'); ok('sign out ends the session', (await call(ben, 'GET', '/v1/me')).s === 401);
  ok('switching provider keeps accounts by work email', (await call(ana, 'PUT', '/v1/org/sso', { issuer: iss2, client_id: 'svara', client_secret: 'new', allowed_domains: ['acme.test'] })).s === 200 && (await (async () => { const a2 = await login('acme', { ...Ana, sub: 'new-id' }); return (await call(a2, 'GET', '/v1/me')).b.id; })()) === ids.Ana);
  ok('activity log records changes', (await call(ana, 'GET', '/v1/audit')).b.some(x => x.action === 'sso_changed'));
} catch (e) { bad++; console.log('FAIL', e); }
if (!DEMO) console.log(`${n - bad} of ${n} passed`);
if (DEMO) console.log('Server still running at', S); else { srv.kill(); process.exit(bad ? 1 : 0); }
