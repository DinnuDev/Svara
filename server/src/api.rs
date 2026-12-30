//! Members, groups, projects and sharing. Every handler runs inside the caller's organization.
use crate::{auth::Me, oidc::Provider, util::*, App};
use axum::{extract::{Path, Query, State}, http::StatusCode, Json};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{Row, types::Json as J};
use uuid::Uuid;

type Out = ApiResult<Json<Value>>;

pub async fn me(mut me: Me) -> Out {
    let r: Value = sqlx::query_scalar("select json_build_object('id',u.id,'email',u.email,'name',u.name,'role',u.role,'org',json_build_object('id',o.id,'slug',o.slug,'name',o.name)) from users u join orgs o on o.id=u.org_id where u.id=$1").bind(me.user).fetch_one(&mut *me.tx).await?;
    me.done(r).await
}

/* ---------- Members ---------- */
pub async fn members(mut me: Me) -> Out {
    let r: Value = sqlx::query_scalar("select coalesce(json_agg(json_build_object('id',id,'email',email,'name',name,'role',role,'disabled',disabled,'last_login',last_login) order by lower(name)),'[]') from users").fetch_one(&mut *me.tx).await?;
    me.done(r).await
}
#[derive(Deserialize)]
pub struct MemberPatch {
    role: Option<String>,
    disabled: Option<bool>,
}
pub async fn patch_member(mut me: Me, Path(id): Path<Uuid>, Json(b): Json<MemberPatch>) -> Out {
    if !me.is_admin() {
        return forbidden("Only organization admins can change members.");
    }
    // Serialize role changes so two people can't both remove the last owner.
    sqlx::query("select id from orgs for update").execute(&mut *me.tx).await?;
    let Some(t) = sqlx::query("select role, email from users where id=$1").bind(id).fetch_optional(&mut *me.tx).await? else { return not_found() };
    let old: String = t.get(0);
    if me.role != "owner" && (old == "owner" || b.role.as_deref() == Some("owner")) {
        return forbidden("Only an owner can change owners.");
    }
    if let Some(r) = &b.role {
        sqlx::query("update users set role=$2 where id=$1").bind(id).bind(r).execute(&mut *me.tx).await?;
    }
    if let Some(d) = b.disabled {
        sqlx::query("update users set disabled=$2 where id=$1").bind(id).bind(d).execute(&mut *me.tx).await?;
        if d {
            sqlx::query("update sessions set revoked=true where user_id=$1").bind(id).execute(&mut *me.tx).await?;
        }
    }
    let owners: i64 = sqlx::query_scalar("select count(*) from users where role='owner' and not disabled").fetch_one(&mut *me.tx).await?;
    if owners == 0 {
        return fail(StatusCode::BAD_REQUEST, "An organization needs at least one active owner.");
    }
    me.audit("member_changed", t.get::<String, _>(1), json!({ "role": b.role, "disabled": b.disabled })).await?;
    me.done(json!({ "ok": true })).await
}

/* ---------- Groups ---------- */
pub async fn groups(mut me: Me) -> Out {
    let r: Value = sqlx::query_scalar("select coalesce(json_agg(json_build_object('id',g.id,'name',g.name,'members',(select coalesce(json_agg(user_id),'[]') from group_members m where m.group_id=g.id)) order by lower(g.name)),'[]') from groups g").fetch_one(&mut *me.tx).await?;
    me.done(r).await
}
#[derive(Deserialize)]
pub struct Name {
    name: String,
}
pub async fn create_group(mut me: Me, Json(b): Json<Name>) -> Out {
    if !me.is_admin() {
        return forbidden("Only organization admins can create groups.");
    }
    let id: Uuid = sqlx::query_scalar("insert into groups (org_id,name) values ($1,$2) returning id").bind(me.org).bind(b.name.trim()).fetch_one(&mut *me.tx).await?;
    me.audit("group_created", b.name.trim(), json!({})).await?;
    me.done(json!({ "id": id })).await
}
pub async fn delete_group(mut me: Me, Path(id): Path<Uuid>) -> Out {
    if !me.is_admin() {
        return forbidden("Only organization admins can delete groups.");
    }
    let Some(n) = sqlx::query_scalar::<_, String>("delete from groups where id=$1 returning name").bind(id).fetch_optional(&mut *me.tx).await? else { return not_found() };
    me.audit("group_deleted", n, json!({})).await?;
    me.done(json!({ "ok": true })).await
}
pub async fn add_group_member(mut me: Me, Path((g, u)): Path<(Uuid, Uuid)>) -> Out {
    if !me.is_admin() {
        return forbidden("Only organization admins can change groups.");
    }
    sqlx::query("insert into group_members (org_id,group_id,user_id) values ($1,$2,$3) on conflict do nothing").bind(me.org).bind(g).bind(u).execute(&mut *me.tx).await?;
    me.audit("group_member_added", g, json!({ "user": u })).await?;
    me.done(json!({ "ok": true })).await
}
pub async fn remove_group_member(mut me: Me, Path((g, u)): Path<(Uuid, Uuid)>) -> Out {
    if !me.is_admin() {
        return forbidden("Only organization admins can change groups.");
    }
    sqlx::query("delete from group_members where group_id=$1 and user_id=$2").bind(g).bind(u).execute(&mut *me.tx).await?;
    me.audit("group_member_removed", g, json!({ "user": u })).await?;
    me.done(json!({ "ok": true })).await
}

/* ---------- Projects ---------- */
/// Returns the caller's role, or "not found" so people can't probe for projects they can't see.
async fn role_on(me: &mut Me, id: Uuid, need: &str) -> ApiResult<String> {
    let r: Option<String> = sqlx::query_scalar("select project_role(id,$2) from projects where id=$1 and deleted_at is null").bind(id).bind(me.user).fetch_optional(&mut *me.tx).await?.flatten();
    let Some(r) = r else { return not_found() };
    let rank = |x: &str| match x { "owner" => 3, "editor" => 2, _ => 1 };
    if rank(&r) < rank(need) {
        return forbidden(if need == "owner" { "Only a project owner can do that." } else { "You can view this project but not change it." });
    }
    Ok(r)
}
#[derive(Deserialize)]
pub struct Save {
    name: String,
    doc: Value,
    #[serde(default)]
    base_version: i32,
}
fn check(b: &Save) -> ApiResult<()> {
    if !b.doc.is_object() || b.name.trim().is_empty() || b.name.chars().count() > 200 {
        return fail(StatusCode::BAD_REQUEST, "The project needs a name and valid content.");
    }
    Ok(())
}
pub async fn projects(mut me: Me) -> Out {
    let r: Value = sqlx::query_scalar("select coalesce(json_agg(json_build_object('id',p.id,'name',p.name,'version',p.version,'role',r.role,'updated_at',p.updated_at,'updated_by',u.name) order by p.updated_at desc),'[]') from projects p cross join lateral (select project_role(p.id,$1) role) r left join users u on u.id=p.updated_by where p.deleted_at is null and r.role is not null").bind(me.user).fetch_one(&mut *me.tx).await?;
    me.done(r).await
}
pub async fn create_project(mut me: Me, Json(b): Json<Save>) -> Out {
    check(&b)?;
    let id: Uuid = sqlx::query_scalar("insert into projects (org_id,name,doc,updated_by) values ($1,$2,$3,$4) returning id").bind(me.org).bind(b.name.trim()).bind(J(&b.doc)).bind(me.user).fetch_one(&mut *me.tx).await?;
    sqlx::query("insert into project_access (org_id,project_id,user_id,role) values ($1,$2,$3,'owner')").bind(me.org).bind(id).bind(me.user).execute(&mut *me.tx).await?;
    keep_version(&mut me, id).await?;
    me.audit("project_created", id, json!({ "name": b.name.trim() })).await?;
    me.done(json!({ "id": id, "version": 1, "role": "owner" })).await
}
async fn keep_version(me: &mut Me, id: Uuid) -> ApiResult<()> {
    sqlx::query("insert into project_versions (org_id,project_id,version,name,doc,saved_by) select org_id,id,version,name,doc,updated_by from projects where id=$1").bind(id).execute(&mut *me.tx).await?;
    sqlx::query("delete from project_versions where project_id=$1 and version <= (select version from projects where id=$1) - 50").bind(id).execute(&mut *me.tx).await?;
    Ok(())
}
#[derive(Deserialize)]
pub struct GetQ {
    since: Option<i32>,
}
pub async fn get_project(mut me: Me, Path(id): Path<Uuid>, Query(q): Query<GetQ>) -> Out {
    let role = role_on(&mut me, id, "viewer").await?;
    let r = sqlx::query("select p.name,p.version,p.updated_at,u.name,case when $2::int is null or p.version > $2 then p.doc end from projects p left join users u on u.id=p.updated_by where p.id=$1").bind(id).bind(q.since).fetch_one(&mut *me.tx).await?;
    let v = json!({ "id": id, "role": role, "name": r.get::<String,_>(0), "version": r.get::<i32,_>(1), "updated_at": r.get::<chrono::DateTime<chrono::Utc>,_>(2), "updated_by": r.get::<Option<String>,_>(3), "doc": r.get::<Option<Value>,_>(4) });
    me.done(v).await
}
/// Saves only if nobody else saved first, so one person can't silently overwrite another.
pub async fn save_project(mut me: Me, Path(id): Path<Uuid>, Json(b): Json<Save>) -> Out {
    check(&b)?;
    role_on(&mut me, id, "editor").await?;
    let v: Option<i32> = sqlx::query_scalar("update projects set name=$2,doc=$3,version=version+1,updated_by=$4,updated_at=now() where id=$1 and version=$5 returning version").bind(id).bind(b.name.trim()).bind(J(&b.doc)).bind(me.user).bind(b.base_version).fetch_optional(&mut *me.tx).await?;
    let Some(v) = v else {
        let r = sqlx::query("select p.version,u.name,p.updated_at from projects p left join users u on u.id=p.updated_by where p.id=$1").bind(id).fetch_one(&mut *me.tx).await?;
        return Err(ApiError::Conflict(json!({ "error": "Someone else saved this project first.", "version": r.get::<i32,_>(0), "updated_by": r.get::<Option<String>,_>(1), "updated_at": r.get::<chrono::DateTime<chrono::Utc>,_>(2) })));
    };
    keep_version(&mut me, id).await?;
    me.done(json!({ "version": v })).await
}
pub async fn delete_project(mut me: Me, Path(id): Path<Uuid>) -> Out {
    role_on(&mut me, id, "owner").await?;
    sqlx::query("update projects set deleted_at=now() where id=$1").bind(id).execute(&mut *me.tx).await?;
    me.audit("project_deleted", id, json!({})).await?;
    me.done(json!({ "ok": true })).await
}
pub async fn versions(mut me: Me, Path(id): Path<Uuid>) -> Out {
    role_on(&mut me, id, "viewer").await?;
    let r: Value = sqlx::query_scalar("select coalesce(json_agg(json_build_object('version',v.version,'saved_at',v.saved_at,'saved_by',u.name) order by v.version desc),'[]') from project_versions v left join users u on u.id=v.saved_by where v.project_id=$1").bind(id).fetch_one(&mut *me.tx).await?;
    me.done(r).await
}
pub async fn restore(mut me: Me, Path((id, v)): Path<(Uuid, i32)>) -> Out {
    role_on(&mut me, id, "editor").await?;
    let n: Option<i32> = sqlx::query_scalar("update projects p set name=o.name,doc=o.doc,version=p.version+1,updated_by=$3,updated_at=now() from project_versions o where p.id=$1 and o.project_id=p.id and o.version=$2 returning p.version").bind(id).bind(v).bind(me.user).fetch_optional(&mut *me.tx).await?;
    let Some(n) = n else { return not_found() };
    keep_version(&mut me, id).await?;
    me.audit("project_restored", id, json!({ "from_version": v })).await?;
    me.done(json!({ "version": n })).await
}

/* ---------- Sharing ---------- */
pub async fn access(mut me: Me, Path(id): Path<Uuid>) -> Out {
    role_on(&mut me, id, "viewer").await?;
    let r: Value = sqlx::query_scalar("select coalesce(json_agg(json_build_object('id',a.id,'role',a.role,'user_id',a.user_id,'group_id',a.group_id,'name',coalesce(u.name,g.name),'email',u.email) order by a.group_id nulls first,lower(coalesce(u.name,g.name))),'[]') from project_access a left join users u on u.id=a.user_id left join groups g on g.id=a.group_id where a.project_id=$1").bind(id).fetch_one(&mut *me.tx).await?;
    me.done(r).await
}
#[derive(Deserialize)]
pub struct Share {
    user_id: Option<Uuid>,
    group_id: Option<Uuid>,
    role: Option<String>, // none removes access
}
pub async fn share(mut me: Me, Path(id): Path<Uuid>, Json(b): Json<Share>) -> Out {
    // Lock first, so "at least one owner" holds under concurrent changes.
    sqlx::query("select id from projects where id=$1 for update").bind(id).execute(&mut *me.tx).await?;
    let leaving = b.role.is_none() && b.user_id == Some(me.user);
    role_on(&mut me, id, if leaving { "viewer" } else { "owner" }).await?;
    if b.user_id.is_some() == b.group_id.is_some() {
        return fail(StatusCode::BAD_REQUEST, "Choose one person or one group.");
    }
    sqlx::query("delete from project_access where project_id=$1 and (user_id=$2 or group_id=$3)").bind(id).bind(b.user_id).bind(b.group_id).execute(&mut *me.tx).await?;
    if let Some(r) = &b.role {
        sqlx::query("insert into project_access (org_id,project_id,user_id,group_id,role) values ($1,$2,$3,$4,$5)").bind(me.org).bind(id).bind(b.user_id).bind(b.group_id).bind(r).execute(&mut *me.tx).await?;
    }
    let owners: i64 = sqlx::query_scalar("select count(*) from project_access where project_id=$1 and role='owner'").bind(id).fetch_one(&mut *me.tx).await?;
    if owners == 0 {
        return fail(StatusCode::BAD_REQUEST, "A project needs at least one owner.");
    }
    me.audit("project_shared", id, json!({ "user": b.user_id, "group": b.group_id, "role": b.role })).await?;
    me.done(json!({ "ok": true })).await
}

/* ---------- Organization settings ---------- */
pub async fn get_sso(mut me: Me, State(app): State<App>) -> Out {
    if me.role != "owner" {
        return forbidden("Only an owner can see sign-in settings.");
    }
    let r: Value = sqlx::query_scalar("select json_build_object('issuer',issuer,'client_id',client_id,'has_secret',client_secret_enc is not null,'allowed_domains',allowed_domains) from orgs").fetch_one(&mut *me.tx).await?;
    let mut r = r;
    r["redirect_uri"] = json!(format!("{}/auth/callback", app.public_url));
    me.done(r).await
}
#[derive(Deserialize)]
pub struct Sso {
    issuer: String,
    client_id: String,
    client_secret: Option<String>, // none keeps the stored one
    allowed_domains: Vec<String>,
}
pub async fn put_sso(mut me: Me, State(app): State<App>, Json(b): Json<Sso>) -> Out {
    if me.role != "owner" {
        return forbidden("Only an owner can change sign-in settings.");
    }
    let domains = clean_domains(&b.allowed_domains)?;
    let email: String = sqlx::query_scalar("select email from users where id=$1").bind(me.user).fetch_one(&mut *me.tx).await?;
    if !domains.iter().any(|d| email.ends_with(&format!("@{d}"))) {
        return fail(StatusCode::BAD_REQUEST, "Keep your own email domain in the list, or you would lock yourself out.");
    }
    let old: String = sqlx::query_scalar("select issuer from orgs").fetch_one(&mut *me.tx).await?;
    let issuer = b.issuer.trim().to_owned();
    if old != issuer && b.client_secret.is_none() {
        // Never send a stored secret to a newly entered address.
        return fail(StatusCode::BAD_REQUEST, "Enter the client secret again when you change the issuer.");
    }
    let p = Provider { issuer: issuer.clone(), client_id: b.client_id.trim().into(), secret: None };
    if let Err(e) = app.oidc.client(&p).await {
        tracing::warn!("sso check for {}: {e:#}", me.org);
        return fail(StatusCode::BAD_REQUEST, "That issuer didn't answer with valid OpenID Connect settings. Nothing was changed.");
    }
    sqlx::query("update orgs set issuer=$1,client_id=$2,allowed_domains=$3").bind(&issuer).bind(&p.client_id).bind(&domains).execute(&mut *me.tx).await?;
    if let Some(s) = b.client_secret {
        let sealed = if s.is_empty() { None } else { Some(app.vault.seal(me.org, &s)?) };
        sqlx::query("update orgs set client_secret_enc=$1").bind(sealed).execute(&mut *me.tx).await?;
    }
    if old != issuer {
        // Everyone else signs in again, through the new provider.
        sqlx::query("update sessions set revoked=true where id<>$1").bind(me.session).execute(&mut *me.tx).await?;
    }
    me.audit("sso_changed", &issuer, json!({ "client_id": p.client_id, "domains": domains })).await?;
    me.done(json!({ "ok": true })).await
}
pub fn clean_domains(d: &[String]) -> ApiResult<Vec<String>> {
    let v: Vec<String> = d.iter().map(|x| x.trim().trim_start_matches('@').to_lowercase()).filter(|x| !x.is_empty()).collect();
    let public = ["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "proton.me"];
    if v.is_empty() || v.iter().any(|x| !x.contains('.') || x.chars().any(|c| !(c.is_ascii_alphanumeric() || c == '.' || c == '-'))) {
        return fail(StatusCode::BAD_REQUEST, "Enter at least one email domain, like example.com.");
    }
    if v.iter().any(|x| public.contains(&x.as_str())) {
        return fail(StatusCode::BAD_REQUEST, "Public email domains can't be used, because anyone could sign in.");
    }
    Ok(v)
}
pub async fn audit_log(mut me: Me) -> Out {
    if !me.is_admin() {
        return forbidden("Only organization admins can see the activity log.");
    }
    let r: Value = sqlx::query_scalar("select coalesce(json_agg(x),'[]') from (select a.at,a.action,a.target,a.detail,u.name actor from audit a left join users u on u.id=a.actor order by a.id desc limit 100) x").fetch_one(&mut *me.tx).await?;
    me.done(r).await
}
