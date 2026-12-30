//! Sign-in. The desktop app opens the system browser here; this server handles the provider,
//! then hands the app a one-time code that only the app instance that asked can redeem.
use crate::{oidc::Provider, util::*, App};
use axum::{extract::{FromRequestParts, Query, State}, http::{header, request::Parts, HeaderMap, StatusCode}, response::{Html, IntoResponse, Redirect, Response}, Json};
use serde::Deserialize;
use serde_json::json;
use sqlx::{Postgres, Row, Transaction};
use subtle::ConstantTimeEq;
use uuid::Uuid;

pub type Tx = Transaction<'static, Postgres>;

/// The signed-in person, with a database transaction already locked to their organization.
pub struct Me {
    pub org: Uuid,
    pub user: Uuid,
    pub session: Uuid,
    pub role: String,
    pub tx: Tx,
}
impl Me {
    pub fn is_admin(&self) -> bool {
        self.role == "owner" || self.role == "admin"
    }
    pub async fn audit(&mut self, action: &str, target: impl ToString, detail: serde_json::Value) -> ApiResult<()> {
        audit(&mut self.tx, self.org, Some(self.user), action, &target.to_string(), detail).await
    }
    pub async fn done<T>(self, v: T) -> ApiResult<Json<T>> {
        self.tx.commit().await?;
        Ok(Json(v))
    }
}
pub async fn audit(tx: &mut Tx, org: Uuid, actor: Option<Uuid>, action: &str, target: &str, detail: serde_json::Value) -> ApiResult<()> {
    sqlx::query("insert into audit (org_id, actor, action, target, detail) values ($1,$2,$3,$4,$5)").bind(org).bind(actor).bind(action).bind(target).bind(detail).execute(&mut **tx).await?;
    Ok(())
}

/// Opens a transaction that can only see one organization's rows.
pub async fn org_tx(app: &App, org: Uuid) -> ApiResult<Tx> {
    let mut tx = app.db.begin().await?;
    sqlx::query("select set_config('app.org_id', $1, true)").bind(org.to_string()).execute(&mut *tx).await?;
    Ok(tx)
}

impl FromRequestParts<App> for Me {
    type Rejection = ApiError;
    async fn from_request_parts(p: &mut Parts, app: &App) -> Result<Self, ApiError> {
        let t = p.headers.get(header::AUTHORIZATION).and_then(|h| h.to_str().ok()).and_then(|h| h.strip_prefix("Bearer ")).unwrap_or("");
        let Some(s) = sqlx::query("select * from session_for_access($1)").bind(hash(t)).fetch_optional(&app.db).await? else {
            return fail(StatusCode::UNAUTHORIZED, "Sign in again.");
        };
        let (org, user, session): (Uuid, Uuid, Uuid) = (s.get(0), s.get(1), s.get(2));
        let mut tx = org_tx(app, org).await?;
        let role = sqlx::query_scalar("select role from users where id = $1").bind(user).fetch_one(&mut *tx).await?;
        Ok(Me { org, user, session, role, tx })
    }
}

pub async fn provider(app: &App, tx: &mut Tx, org: Uuid) -> ApiResult<(Provider, Vec<String>, String)> {
    let r = sqlx::query("select issuer, client_id, client_secret_enc, allowed_domains, first_owner_email from orgs where id = $1").bind(org).fetch_one(&mut **tx).await?;
    let secret = r.get::<Option<Vec<u8>>, _>(2).map(|s| app.vault.open(org, &s)).transpose()?;
    Ok((Provider { issuer: r.get(0), client_id: r.get(1), secret }, r.get(3), r.get(4)))
}

const COOKIE: &str = "svara_login";

#[derive(Deserialize)]
pub struct StartQ {
    org: String,
    port: u16,
    state: String,
    challenge: String,
}
fn token_like(s: &str) -> bool {
    s.len() == 43 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
pub async fn start(State(app): State<App>, Query(q): Query<StartQ>) -> Response {
    match start_inner(&app, q).await {
        Ok(r) => r,
        Err(e) => page(e),
    }
}
async fn start_inner(app: &App, q: StartQ) -> ApiResult<Response> {
    if q.port < 1024 || !token_like(&q.state) || !token_like(&q.challenge) {
        return fail(StatusCode::BAD_REQUEST, "This sign-in link isn't valid. Start again from the app.");
    }
    let org: Option<Uuid> = sqlx::query_scalar("select org_id_for_slug($1)").bind(q.org.trim().to_lowercase()).fetch_one(&app.db).await?;
    let Some(org) = org else { return fail(StatusCode::NOT_FOUND, "No organization has that name. Check it with your administrator.") };
    let mut tx = org_tx(app, org).await?;
    let (p, _, _) = provider(app, &mut tx, org).await?;
    tx.commit().await?; // don't hold a connection while waiting for the provider
    let s = match app.oidc.start(&p).await {
        Ok(s) => s,
        Err(e) => {
            tracing::warn!("sign-in start for {org}: {e:#}");
            return fail(StatusCode::BAD_GATEWAY, "Your organization's sign-in provider can't be reached. Try again, or tell your administrator.");
        }
    };
    let mut tx = org_tx(app, org).await?;
    sqlx::query("delete from login_flows where expires < now()").execute(&mut *tx).await?;
    sqlx::query("delete from login_codes where expires < now()").execute(&mut *tx).await?;
    sqlx::query("insert into login_flows values ($1,$2,$3,$4,$5,$6,$7, now() + interval '10 minutes')")
        .bind(hash(&s.state)).bind(org).bind(&s.nonce).bind(&s.verifier).bind(q.port as i32).bind(&q.state).bind(&q.challenge).execute(&mut *tx).await?;
    tx.commit().await?;
    // Ties the provider's reply to this browser.
    let secure = if app.dev { "" } else { "; Secure" };
    let cookie = format!("{COOKIE}={}; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=600{secure}", s.state);
    Ok(([(header::SET_COOKIE, cookie)], Redirect::to(&s.url)).into_response())
}

#[derive(Deserialize)]
pub struct CallbackQ {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}
pub async fn callback(State(app): State<App>, headers: HeaderMap, Query(q): Query<CallbackQ>) -> Response {
    match callback_inner(&app, headers, q).await {
        Ok(url) => ([(header::SET_COOKIE, format!("{COOKIE}=; Path=/auth; Max-Age=0"))], Redirect::to(&url)).into_response(),
        Err(e) => page(e),
    }
}
async fn callback_inner(app: &App, headers: HeaderMap, q: CallbackQ) -> ApiResult<String> {
    let state = q.state.unwrap_or_default();
    let cookie = headers.get_all(header::COOKIE).iter().filter_map(|c| c.to_str().ok()).flat_map(|c| c.split(';')).find_map(|c| c.trim().strip_prefix("svara_login=")).unwrap_or("").to_owned();
    if state.is_empty() || !bool::from(cookie.as_bytes().ct_eq(state.as_bytes())) {
        return fail(StatusCode::BAD_REQUEST, "This sign-in expired or was started in another browser. Start again from the app.");
    }
    // Deleting the row makes each sign-in usable once.
    let Some(f) = sqlx::query("delete from login_flows where state_hash = $1 and expires > now() returning org_id, nonce, pkce_verifier, app_port, app_state, app_challenge").bind(hash(&state)).fetch_optional(&app.db).await? else {
        return fail(StatusCode::BAD_REQUEST, "This sign-in expired. Start again from the app.");
    };
    let org: Uuid = f.get(0);
    if let Some(e) = q.error {
        tracing::info!("provider refused sign-in for {org}: {e}");
        return fail(StatusCode::FORBIDDEN, "Your sign-in provider refused the request. Check with your administrator that you have access to Svara.");
    }
    let mut tx = org_tx(app, org).await?;
    let (p, domains, first_owner) = provider(app, &mut tx, org).await?;
    tx.commit().await?;
    let id = app.oidc.finish(&p, &domains, q.code.unwrap_or_default(), f.get(2), f.get(1)).await?;
    let mut tx = org_tx(app, org).await?;
    // After an organization switches provider, people keep their account through their work email, once.
    let known: bool = sqlx::query_scalar("select exists (select 1 from users where issuer = $1 and subject = $2)").bind(&p.issuer).bind(&id.subject).fetch_one(&mut *tx).await?;
    if !known {
        let n = sqlx::query("update users set issuer = $1, subject = $2 where id = (select id from users where lower(email) = $3 and issuer <> $1 order by last_login desc limit 1)").bind(&p.issuer).bind(&id.subject).bind(&id.email).execute(&mut *tx).await?.rows_affected();
        if n > 0 {
            audit(&mut tx, org, None, "account_moved_to_new_provider", &id.email, json!({ "issuer": p.issuer })).await?;
        }
    }
    let u = sqlx::query("insert into users (org_id, issuer, subject, email, name) values ($1,$2,$3,$4,$5) on conflict (org_id, issuer, subject) do update set email = excluded.email, name = excluded.name, last_login = now() returning id, disabled")
        .bind(org).bind(&p.issuer).bind(&id.subject).bind(&id.email).bind(&id.name).fetch_one(&mut *tx).await?;
    let user: Uuid = u.get(0);
    if u.get::<bool, _>(1) {
        return fail(StatusCode::FORBIDDEN, "Your account is turned off. Ask your administrator.");
    }
    if id.email.eq_ignore_ascii_case(&first_owner) {
        sqlx::query("update users set role = 'owner' where id = $1 and not exists (select 1 from users where role = 'owner')").bind(user).execute(&mut *tx).await?;
    }
    let code = random_token();
    sqlx::query("insert into login_codes values ($1,$2,$3,$4, now() + interval '2 minutes')").bind(hash(&code)).bind(org).bind(user).bind(f.get::<String, _>(5)).execute(&mut *tx).await?;
    audit(&mut tx, org, Some(user), "signed_in", &id.email, json!({})).await?;
    tx.commit().await?;
    Ok(format!("http://127.0.0.1:{}/callback?code={code}&state={}", f.get::<i32, _>(3), f.get::<String, _>(4)))
}

fn page(e: ApiError) -> Response {
    let (c, m) = match e {
        ApiError::Status(c, m) => (c, m),
        ApiError::Internal(e) => {
            tracing::error!("sign-in: {e:#}");
            (StatusCode::BAD_GATEWAY, "Sign-in didn't finish. Start again from the app.".into())
        }
        _ => (StatusCode::BAD_REQUEST, "Sign-in didn't finish.".into()),
    };
    // Every message above is fixed text, so nothing from the request is echoed here.
    (c, Html(format!("<!doctype html><meta charset=utf-8><title>Svara sign-in</title><body style=\"background:#141619;color:#e6e9ec;font:16px/1.6 system-ui;display:grid;place-items:center;min-height:90vh\"><main style=\"max-width:30em\"><h1 style=\"font-size:22px\">Sign-in didn't finish</h1><p>{m}</p></main>"))).into_response()
}

#[derive(Deserialize)]
pub struct TokenReq {
    code: String,
    verifier: String,
}
pub async fn token(State(app): State<App>, Json(r): Json<TokenReq>) -> ApiResult<Json<serde_json::Value>> {
    let Some(c) = sqlx::query("delete from login_codes where code_hash = $1 and expires > now() returning org_id, user_id, app_challenge").bind(hash(&r.code)).fetch_optional(&app.db).await? else {
        return fail(StatusCode::BAD_REQUEST, "This sign-in expired. Try again.");
    };
    if !bool::from(pkce_challenge(&r.verifier).as_bytes().ct_eq(c.get::<String, _>(2).as_bytes())) {
        return fail(StatusCode::BAD_REQUEST, "This sign-in expired. Try again.");
    }
    let (org, user): (Uuid, Uuid) = (c.get(0), c.get(1));
    let (a, f) = (random_token(), random_token());
    let mut tx = org_tx(&app, org).await?;
    sqlx::query("delete from sessions where expires < now() or (revoked and created_at < now() - interval '30 days')").execute(&mut *tx).await?;
    sqlx::query("insert into sessions (org_id, user_id, access_hash, access_expires, refresh_hash, expires) values ($1,$2,$3, now() + interval '15 minutes', $4, now() + make_interval(hours => $5))")
        .bind(org).bind(user).bind(hash(&a)).bind(hash(&f)).bind(app.session_hours).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(json!({ "access_token": a, "refresh_token": f, "expires_in": 900 })))
}

#[derive(Deserialize)]
pub struct RefreshReq {
    refresh_token: String,
}
pub async fn refresh(State(app): State<App>, Json(r): Json<RefreshReq>) -> ApiResult<Json<serde_json::Value>> {
    let h = hash(&r.refresh_token);
    let Some(s) = sqlx::query("select org_id, session_id from session_for_refresh($1)").bind(&h).fetch_optional(&app.db).await? else {
        return fail(StatusCode::UNAUTHORIZED, "Sign in again.");
    };
    let (org, id): (Uuid, Uuid) = (s.get(0), s.get(1));
    let mut tx = org_tx(&app, org).await?;
    let (a, f) = (random_token(), random_token());
    let n = sqlx::query("update sessions s set access_hash = $2, access_expires = now() + interval '15 minutes', refresh_hash = $3, previous_refresh_hash = $1 from users u where s.id = $4 and s.refresh_hash = $1 and not s.revoked and s.expires > now() and u.id = s.user_id and not u.disabled")
        .bind(&h).bind(hash(&a)).bind(hash(&f)).bind(id).execute(&mut *tx).await?.rows_affected();
    if n == 0 {
        // An already-used refresh token means it was copied. End the session for everyone holding it.
        sqlx::query("update sessions set revoked = true where id = $1").bind(id).execute(&mut *tx).await?;
        tx.commit().await?;
        return fail(StatusCode::UNAUTHORIZED, "Sign in again.");
    }
    tx.commit().await?;
    Ok(Json(json!({ "access_token": a, "refresh_token": f, "expires_in": 900 })))
}
pub async fn logout(mut me: Me) -> ApiResult<Json<serde_json::Value>> {
    sqlx::query("update sessions set revoked = true where id = $1").bind(me.session).execute(&mut *me.tx).await?;
    me.done(json!({ "ok": true })).await
}
