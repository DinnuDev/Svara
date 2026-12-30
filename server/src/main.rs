//! svara-server            run the service
//! svara-server migrate    create or upgrade the schema (uses DATABASE_ADMIN_URL)
//! svara-server org-create --slug acme --name "Acme" --issuer https://... --client-id ... --domains acme.com --owner ana@acme.com
mod api;
mod auth;
mod oidc;
mod util;

use anyhow::{anyhow, bail, Context};
use axum::{http::{header, HeaderValue}, routing::*, Router};
use sqlx::{postgres::{PgConnectOptions, PgPoolOptions, PgSslMode}, Connection, PgConnection, PgPool, Row};
use std::{env, time::Duration};
use tower_http::{limit::RequestBodyLimitLayer, set_header::SetResponseHeaderLayer, timeout::TimeoutLayer, trace::TraceLayer};

#[derive(Clone)]
pub struct App {
    pub db: PgPool,
    pub oidc: oidc::Oidc,
    pub vault: util::Vault,
    pub public_url: String,
    pub session_hours: i32,
    pub dev: bool,
}
fn dev() -> bool {
    env::var("SVARA_DEV").as_deref() == Ok("1")
}

/// Database traffic to another machine must be encrypted and the server's certificate checked.
fn db_options(var: &str) -> anyhow::Result<PgConnectOptions> {
    let o: PgConnectOptions = env::var(var).with_context(|| format!("{var} is not set"))?.parse().with_context(|| format!("{var} isn't a valid PostgreSQL address"))?;
    let h = o.get_host();
    let local = h == "localhost" || h == "127.0.0.1" || h == "::1" || h.starts_with('/') || env::var("SVARA_DB_PRIVATE_NETWORK").as_deref() == Ok("1");
    if !local && !matches!(o.get_ssl_mode(), PgSslMode::VerifyFull) {
        bail!("{var} points to another machine without a verified connection. Add ?sslmode=verify-full (and &sslrootcert=/path/ca.pem for a private certificate authority).");
    }
    Ok(o)
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt().with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info,sqlx=warn".into())).init();
    let args: Vec<String> = env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        None | Some("serve") => serve().await,
        Some("migrate") => migrate().await,
        Some("org-create") => org_create(&args[1..]).await,
        Some(x) => bail!("Unknown command {x}. Use serve, migrate or org-create."),
    }
}

async fn migrate() -> anyhow::Result<()> {
    let mut c = PgConnection::connect_with(&db_options("DATABASE_ADMIN_URL")?).await?;
    let pw = env::var("SVARA_APP_DB_PASSWORD").context("SVARA_APP_DB_PASSWORD is not set. It becomes the password of the svara_app database user.")?;
    let mut tx = c.begin().await?;
    sqlx::query("select set_config('svara.pw',$1,true)").bind(pw).execute(&mut *tx).await?;
    sqlx::query("do $$ begin if not exists (select 1 from pg_roles where rolname='svara_app') then create role svara_app login nosuperuser nobypassrls nocreatedb nocreaterole; end if; execute format('alter role svara_app password %L', current_setting('svara.pw')); end $$").execute(&mut *tx).await?;
    tx.commit().await?;
    sqlx::migrate!("./migrations").run(&mut c).await?;
    println!("Database is ready. Run the server as the svara_app user.");
    Ok(())
}

async fn org_create(a: &[String]) -> anyhow::Result<()> {
    let get = |k: &str| a.iter().position(|x| x == k).and_then(|i| a.get(i + 1)).cloned().ok_or_else(|| anyhow!("Missing {k}"));
    let (slug, name, issuer, client, owner) = (get("--slug")?, get("--name")?, get("--issuer")?, get("--client-id")?, get("--owner")?.to_lowercase());
    let domains = api::clean_domains(&get("--domains")?.split(',').map(String::from).collect::<Vec<_>>()).map_err(|_| anyhow!("--domains needs company email domains, like example.com. Public ones such as gmail.com aren't allowed."))?;
    if !domains.iter().any(|d| owner.ends_with(&format!("@{d}"))) {
        bail!("--owner must use one of the allowed domains.");
    }
    oidc::Oidc::new("https://localhost", dev())?.check_issuer(&issuer)?;
    // Read from the environment so the secret doesn't end up in shell history.
    let secret = env::var("SVARA_CLIENT_SECRET").ok().filter(|s| !s.is_empty());
    let mut c = PgConnection::connect_with(&db_options("DATABASE_ADMIN_URL")?).await?;
    let mut tx = c.begin().await?;
    let id: uuid::Uuid = sqlx::query_scalar("insert into orgs (slug,name,issuer,client_id,allowed_domains,first_owner_email) values ($1,$2,$3,$4,$5,$6) returning id").bind(&slug).bind(&name).bind(&issuer).bind(&client).bind(&domains).bind(&owner).fetch_one(&mut *tx).await.context("Could not create the organization. Is the short name already used?")?;
    if let Some(s) = secret {
        sqlx::query("update orgs set client_secret_enc=$2 where id=$1").bind(id).bind(util::Vault::from_env()?.seal(id, &s)?).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    println!("Created {name}. People sign in with the organization name \"{slug}\". {owner} becomes the owner on first sign-in.");
    Ok(())
}

async fn serve() -> anyhow::Result<()> {
    let public_url = env::var("SVARA_PUBLIC_URL").context("SVARA_PUBLIC_URL is not set, for example https://svara.example.com")?.trim_end_matches('/').to_owned();
    if !public_url.starts_with("https://") && !dev() {
        bail!("SVARA_PUBLIC_URL must start with https://");
    }
    let db = PgPoolOptions::new().max_connections(20).acquire_timeout(Duration::from_secs(5)).connect_with(db_options("DATABASE_URL")?).await.context("Could not connect to the database")?;
    // Row-level security doesn't apply to superusers or table owners. Refuse to start rather than run without it.
    let r = sqlx::query("select r.rolsuper or r.rolbypassrls or exists (select 1 from pg_tables t where t.schemaname='public' and t.tableowner=current_user), (select count(*) from pg_class where relnamespace='public'::regnamespace and relrowsecurity) from pg_roles r where r.rolname=current_user").fetch_one(&db).await?;
    if r.get::<bool, _>(0) {
        bail!("DATABASE_URL uses an administrator account, which would switch off the separation between organizations. Use the svara_app user.");
    }
    if r.get::<i64, _>(1) < 9 {
        bail!("The database schema is missing or incomplete. Run: svara-server migrate");
    }
    let session_hours = env::var("SVARA_SESSION_HOURS").ok().and_then(|x| x.parse().ok()).unwrap_or(168).clamp(1, 720);
    let app = App { db, oidc: oidc::Oidc::new(&public_url, dev())?, vault: util::Vault::from_env()?, public_url, session_hours, dev: dev() };
    if app.dev {
        tracing::warn!("SVARA_DEV=1: safety checks for sign-in providers are off. Never use this in production.");
    }
    let addr = env::var("SVARA_LISTEN").unwrap_or_else(|_| "127.0.0.1:8080".into());
    let l = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!("listening on {addr}");
    axum::serve(l, router(app)).with_graceful_shutdown(async { let _ = tokio::signal::ctrl_c().await; }).await?;
    Ok(())
}

fn router(app: App) -> Router {
    let h = |k: header::HeaderName, v: &'static str| SetResponseHeaderLayer::overriding(k, HeaderValue::from_static(v));
    Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .route("/auth/start", get(auth::start))
        .route("/auth/callback", get(auth::callback))
        .route("/auth/token", post(auth::token))
        .route("/auth/refresh", post(auth::refresh))
        .route("/auth/logout", post(auth::logout))
        .route("/v1/me", get(api::me))
        .route("/v1/members", get(api::members))
        .route("/v1/members/{id}", patch(api::patch_member))
        .route("/v1/groups", get(api::groups).post(api::create_group))
        .route("/v1/groups/{id}", delete(api::delete_group))
        .route("/v1/groups/{id}/members/{user}", put(api::add_group_member).delete(api::remove_group_member))
        .route("/v1/projects", get(api::projects).post(api::create_project))
        .route("/v1/projects/{id}", get(api::get_project).put(api::save_project).delete(api::delete_project))
        .route("/v1/projects/{id}/access", get(api::access).put(api::share))
        .route("/v1/projects/{id}/versions", get(api::versions))
        .route("/v1/projects/{id}/versions/{version}/restore", post(api::restore))
        .route("/v1/org/sso", get(api::get_sso).put(api::put_sso))
        .route("/v1/audit", get(api::audit_log))
        .with_state(app)
        .layer(axum::extract::DefaultBodyLimit::disable())
        .layer(RequestBodyLimitLayer::new(16 * 1024 * 1024))
        .layer(TimeoutLayer::with_status_code(axum::http::StatusCode::REQUEST_TIMEOUT, Duration::from_secs(30)))
        .layer(h(header::CACHE_CONTROL, "no-store"))
        .layer(h(header::X_CONTENT_TYPE_OPTIONS, "nosniff"))
        .layer(h(header::REFERRER_POLICY, "no-referrer"))
        .layer(h(header::CONTENT_SECURITY_POLICY, "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"))
        // Paths only: sign-in codes travel in the query string and must not reach the logs.
        .layer(TraceLayer::new_for_http().make_span_with(|r: &axum::http::Request<_>| tracing::info_span!("http", method = %r.method(), path = r.uri().path())))
}
