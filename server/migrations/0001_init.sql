-- Svara schema. Every tenant table carries org_id and has row-level security.
-- The server connects as svara_app, which owns nothing and cannot bypass these policies.

create table orgs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  name text not null check (length(name) between 1 and 120),
  issuer text not null,
  client_id text not null,
  client_secret_enc bytea,                       -- AES-256-GCM, bound to the org id
  allowed_domains text[] not null check (cardinality(allowed_domains) > 0),
  first_owner_email text not null,               -- becomes owner on first sign-in
  created_at timestamptz not null default now()
);

create table users (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  issuer text not null,
  subject text not null,                         -- the provider's permanent id; email can change
  email text not null,
  name text not null default '',
  role text not null default 'member' check (role in ('owner','admin','member')),
  disabled boolean not null default false,
  created_at timestamptz not null default now(),
  last_login timestamptz not null default now(),
  unique (org_id, issuer, subject),
  unique (org_id, id)
);

create table groups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  unique (org_id, id)
);
create unique index groups_name on groups (org_id, lower(name));

-- Composite foreign keys make it impossible to link rows from two organizations.
create table group_members (
  org_id uuid not null,
  group_id uuid not null,
  user_id uuid not null,
  primary key (group_id, user_id),
  foreign key (org_id, group_id) references groups (org_id, id) on delete cascade,
  foreign key (org_id, user_id) references users (org_id, id) on delete cascade
);
create index group_members_user on group_members (user_id);

create table projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  doc jsonb not null,
  version integer not null default 1,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (org_id, id),
  foreign key (org_id, updated_by) references users (org_id, id)
);

create table project_versions (
  org_id uuid not null,
  project_id uuid not null,
  version integer not null,
  name text not null,
  doc jsonb not null,
  saved_by uuid,
  saved_at timestamptz not null default now(),
  primary key (project_id, version),
  foreign key (org_id, project_id) references projects (org_id, id) on delete cascade
);

create table project_access (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  project_id uuid not null,
  user_id uuid,
  group_id uuid,
  role text not null check (role in ('viewer','editor','owner')),
  check (num_nonnulls(user_id, group_id) = 1),
  check (group_id is null or role <> 'owner'),
  unique (project_id, user_id),
  unique (project_id, group_id),
  foreign key (org_id, project_id) references projects (org_id, id) on delete cascade,
  foreign key (org_id, user_id) references users (org_id, id) on delete cascade,
  foreign key (org_id, group_id) references groups (org_id, id) on delete cascade
);
create index project_access_user on project_access (user_id);
create index project_access_group on project_access (group_id);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  user_id uuid not null,
  access_hash bytea not null unique,             -- only hashes of tokens are stored
  access_expires timestamptz not null,
  refresh_hash bytea not null unique,
  previous_refresh_hash bytea,
  expires timestamptz not null,
  revoked boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (org_id, user_id) references users (org_id, id) on delete cascade
);
create index sessions_user on sessions (user_id);
create index sessions_previous on sessions (previous_refresh_hash);

create table audit (
  id bigint generated always as identity primary key,
  org_id uuid not null references orgs(id) on delete cascade,
  actor uuid,
  action text not null,
  target text,
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);
create index audit_recent on audit (org_id, id desc);

-- Short-lived sign-in state, looked up by hash before the organization is known.
create table login_flows (
  state_hash bytea primary key,
  org_id uuid not null references orgs(id) on delete cascade,
  nonce text not null,
  pkce_verifier text not null,
  app_port integer not null,
  app_state text not null,
  app_challenge text not null,
  expires timestamptz not null
);
create table login_codes (
  code_hash bytea primary key,
  org_id uuid not null references orgs(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  app_challenge text not null,
  expires timestamptz not null
);

create function current_org() returns uuid language sql stable
  as $$ select nullif(current_setting('app.org_id', true), '')::uuid $$;

do $$
declare t text;
begin
  foreach t in array array['users','groups','group_members','projects','project_versions','project_access','sessions','audit'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant on %I using (org_id = current_org()) with check (org_id = current_org())', t);
  end loop;
end $$;
alter table orgs enable row level security;
create policy tenant on orgs using (id = current_org()) with check (id = current_org());

-- The only three lookups that happen before the organization is known.
create function org_id_for_slug(p_slug text) returns uuid
  language sql stable security definer set search_path = pg_catalog, public
  as $$ select id from public.orgs where slug = p_slug $$;
create function session_for_access(p_hash bytea) returns table (org_id uuid, user_id uuid, session_id uuid)
  language sql stable security definer set search_path = pg_catalog, public
  as $$ select s.org_id, s.user_id, s.id from public.sessions s join public.users u on u.id = s.user_id
        where s.access_hash = p_hash and not s.revoked and not u.disabled and s.access_expires > now() and s.expires > now() $$;
create function session_for_refresh(p_hash bytea) returns table (org_id uuid, session_id uuid)
  language sql stable security definer set search_path = pg_catalog, public
  as $$ select s.org_id, s.id from public.sessions s where s.refresh_hash = p_hash or s.previous_refresh_hash = p_hash $$;

-- Effective role on a project: the strongest of direct access and group access.
create function project_role(p_project uuid, p_user uuid) returns text language sql stable
  as $$ select a.role from project_access a
        where a.project_id = p_project
          and (a.user_id = p_user or a.group_id in (select group_id from group_members where user_id = p_user))
        order by array_position(array['owner','editor','viewer'], a.role) limit 1 $$;

revoke all on all functions in schema public from public;
grant usage on schema public to svara_app;
grant execute on function current_org(), org_id_for_slug(text), session_for_access(bytea), session_for_refresh(bytea), project_role(uuid, uuid) to svara_app;
grant select, update on orgs to svara_app;
grant select, insert, update on users to svara_app;
grant select, insert, update, delete on groups, group_members, projects, project_versions, project_access, sessions, login_flows, login_codes to svara_app;
grant select, insert on audit to svara_app;      -- append-only for the server
