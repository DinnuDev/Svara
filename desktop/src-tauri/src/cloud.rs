//! Connection to the Svara server. The interface never sees a token: it asks for a path, this module adds the credentials.
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{path::PathBuf, time::{Duration, Instant}};
use tokio::{io::{AsyncReadExt, AsyncWriteExt}, net::TcpListener, sync::{Mutex, Notify}};
use url::{Host, Url};

const SERVICE: &str = "app.svara.desktop";
type R<T> = Result<T, String>;

#[derive(Default, Clone, Serialize, Deserialize)]
struct Config {
    server: String,
    org: String,
}
#[derive(Default)]
struct Session {
    cfg: Config,
    access: Option<(String, Instant)>,
    refresh: Option<String>, // also in the system password store when there is one
    secure: bool,
}
pub struct Cloud {
    s: Mutex<Session>,
    cancel: Notify,
    file: PathBuf,
    http: reqwest::Client,
}
#[derive(Serialize)]
pub struct Status {
    server: String,
    org: String,
    signed_in: bool,
    secure_storage: bool,
}
#[derive(Serialize, Debug)]
pub struct Reply {
    pub status: u16,
    pub body: Value,
}

fn token() -> String {
    let mut b = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut b);
    URL_SAFE_NO_PAD.encode(b)
}
fn vault(c: &Config) -> Option<keyring::Entry> {
    keyring::Entry::new(SERVICE, &format!("{}|{}", c.server, c.org)).ok()
}

/// Only https, except for a server on this same computer during development.
pub fn server_address(s: &str) -> R<String> {
    let u = Url::parse(s.trim()).map_err(|_| "Enter the full server address, like https://svara.example.com.")?;
    let local = match u.host() {
        Some(Host::Domain(d)) => d == "localhost",
        Some(Host::Ipv4(i)) => i.is_loopback(),
        Some(Host::Ipv6(i)) => i.is_loopback(),
        None => false,
    };
    if u.scheme() != "https" && !(u.scheme() == "http" && local) {
        return Err("The server address must start with https://".into());
    }
    if u.host().is_none() || !u.username().is_empty() || u.password().is_some() || u.path() != "/" || u.query().is_some() || u.fragment().is_some() {
        return Err("Enter only the server address, like https://svara.example.com.".into());
    }
    Ok(u.origin().ascii_serialization())
}
/// The interface can only reach the API of the server the person signed in to.
pub fn api_url(server: &str, path: &str) -> R<Url> {
    let base = Url::parse(server).map_err(|_| "Sign in first.")?;
    let u = base.join(path).map_err(|_| "Bad request.")?;
    if u.origin() != base.origin() || !u.path().starts_with("/v1/") {
        return Err("Bad request.".into());
    }
    Ok(u)
}

impl Cloud {
    pub fn load(file: PathBuf) -> Self {
        let cfg: Config = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let refresh = if cfg.server.is_empty() { None } else { vault(&cfg).and_then(|e| e.get_password().ok()) };
        let http = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(30)).build().expect("http client");
        Self { s: Mutex::new(Session { cfg, access: None, secure: refresh.is_some(), refresh }), cancel: Notify::new(), file, http }
    }
    pub async fn status(&self) -> Status {
        let s = self.s.lock().await;
        Status { server: s.cfg.server.clone(), org: s.cfg.org.clone(), signed_in: s.refresh.is_some(), secure_storage: s.secure }
    }
    pub fn cancel(&self) {
        self.cancel.notify_waiters();
    }

    fn keep(&self, s: &mut Session, v: &Value) -> R<()> {
        let (a, r) = (v["access_token"].as_str(), v["refresh_token"].as_str());
        let (Some(a), Some(r)) = (a, r) else { return Err("The server sent an unexpected answer.".into()) };
        let life = v["expires_in"].as_u64().unwrap_or(900).saturating_sub(60);
        s.access = Some((a.into(), Instant::now() + Duration::from_secs(life)));
        s.refresh = Some(r.into());
        // Without a password store the session lasts until the app closes. It is never written to a plain file.
        s.secure = vault(&s.cfg).map(|e| e.set_password(r).is_ok()).unwrap_or(false);
        Ok(())
    }

    /// Opens the system browser and waits on a private local port for the one-time code (RFC 8252 with PKCE).
    pub async fn sign_in(&self, server: &str, org: &str, open: impl FnOnce(&str) -> R<()>) -> R<Status> {
        let server = server_address(server)?;
        if org.is_empty() || !org.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') {
            return Err("Organization names use lowercase letters, numbers and dashes.".into());
        }
        let l = TcpListener::bind(("127.0.0.1", 0)).await.map_err(|e| format!("Couldn't open a local port for sign-in: {e}"))?;
        let port = l.local_addr().map_err(|e| e.to_string())?.port();
        let (state, verifier) = (token(), token());
        let mut u = Url::parse(&server).unwrap().join("/auth/start").unwrap();
        u.query_pairs_mut().append_pair("org", org).append_pair("port", &port.to_string()).append_pair("state", &state).append_pair("challenge", &URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())));
        self.http.get(format!("{server}/healthz")).send().await.and_then(|r| r.error_for_status()).map_err(|_| "Can't reach that server. Check the address and your connection.")?;
        open(u.as_str())?;
        let code = tokio::select! {
            r = wait_for_code(l, &state) => r?,
            _ = tokio::time::sleep(Duration::from_secs(600)) => return Err("Sign-in took too long. Try again.".into()),
            _ = self.cancel.notified() => return Err("Sign-in cancelled.".into()),
        };
        let r = self.http.post(format!("{server}/auth/token")).json(&json!({ "code": code, "verifier": verifier })).send().await.map_err(|_| "Lost the connection during sign-in. Try again.")?;
        let good = r.status().is_success();
        let v: Value = r.json().await.map_err(|_| "The server sent an unexpected answer.")?;
        if !good {
            return Err(v["error"].as_str().unwrap_or("Sign-in failed. Try again.").into());
        }
        let mut s = self.s.lock().await;
        s.cfg = Config { server, org: org.into() };
        self.keep(&mut s, &v)?;
        if let Some(d) = self.file.parent() {
            let _ = std::fs::create_dir_all(d);
        }
        let _ = std::fs::write(&self.file, serde_json::to_vec(&s.cfg).unwrap());
        drop(s);
        Ok(self.status().await)
    }

    /// Returns a valid access token. The lock makes simultaneous requests share one renewal.
    async fn access(&self) -> R<Option<(String, String)>> {
        let mut s = self.s.lock().await;
        if let Some((a, t)) = &s.access {
            if *t > Instant::now() {
                return Ok(Some((s.cfg.server.clone(), a.clone())));
            }
        }
        let Some(r) = s.refresh.clone() else { return Ok(None) };
        let res = self.http.post(format!("{}/auth/refresh", s.cfg.server)).json(&json!({ "refresh_token": r })).send().await.map_err(|_| "Can't reach the server.")?;
        if res.status().as_u16() == 401 {
            forget(&mut s);
            return Ok(None);
        }
        if !res.status().is_success() {
            return Err("Can't reach the server.".into());
        }
        let v: Value = res.json().await.map_err(|_| "The server sent an unexpected answer.")?;
        self.keep(&mut s, &v)?;
        Ok(Some((s.cfg.server.clone(), s.access.as_ref().unwrap().0.clone())))
    }

    pub async fn api(&self, method: &str, path: &str, body: Option<Value>) -> R<Reply> {
        let m = match method {
            "GET" | "POST" | "PUT" | "PATCH" | "DELETE" => reqwest::Method::from_bytes(method.as_bytes()).unwrap(),
            _ => return Err("Bad request.".into()),
        };
        let signed_out = || Reply { status: 401, body: json!({ "error": "Sign in again." }) };
        let Some((server, a)) = self.access().await? else { return Ok(signed_out()) };
        let mut rq = self.http.request(m, api_url(&server, path)?).bearer_auth(a);
        if let Some(b) = body {
            rq = rq.json(&b);
        }
        let r = rq.send().await.map_err(|_| "Can't reach the server.")?;
        let status = r.status().as_u16();
        if status == 401 {
            forget(&mut *self.s.lock().await);
        }
        Ok(Reply { status, body: r.json().await.unwrap_or(Value::Null) })
    }

    pub async fn sign_out(&self) {
        if let Ok(Some((server, a))) = self.access().await {
            let _ = self.http.post(format!("{server}/auth/logout")).bearer_auth(a).send().await;
        }
        forget(&mut *self.s.lock().await);
    }
}
fn forget(s: &mut Session) {
    s.access = None;
    s.refresh = None;
    if let Some(e) = vault(&s.cfg) {
        let _ = e.delete_credential();
    }
}

async fn wait_for_code(l: TcpListener, state: &str) -> R<String> {
    loop {
        let Ok((mut c, _)) = l.accept().await else { continue };
        let mut buf = vec![0u8; 4096];
        let n = match tokio::time::timeout(Duration::from_secs(3), c.read(&mut buf)).await {
            Ok(Ok(n)) => n,
            _ => continue,
        };
        let line = String::from_utf8_lossy(&buf[..n]);
        let path = line.lines().next().and_then(|l| l.strip_prefix("GET ")).and_then(|l| l.split(' ').next()).unwrap_or("");
        let u = Url::parse("http://127.0.0.1").unwrap().join(path).ok();
        let get = |k: &str| u.as_ref().filter(|u| u.path() == "/callback").and_then(|u| u.query_pairs().find(|p| p.0 == k).map(|p| p.1.into_owned()));
        // Anything without our own random state is ignored, so a web page can't inject a code.
        let code = if get("state").as_deref() == Some(state) { get("code") } else { None };
        let (st, msg) = if code.is_some() { ("200 OK", "<h1>You're signed in</h1><p>You can close this tab and go back to Svara.</p>") } else { ("404 Not Found", "<h1>Not found</h1>") };
        let page = format!("<!doctype html><meta charset=utf-8><title>Svara</title><body style=\"background:#141619;color:#e6e9ec;font:16px/1.6 system-ui;display:grid;place-items:center;min-height:90vh;text-align:center\"><main>{msg}</main>");
        let _ = c.write_all(format!("HTTP/1.1 {st}\r\nContent-Type: text/html\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}", page.len()).as_bytes()).await;
        let _ = c.shutdown().await;
        if let Some(code) = code {
            return Ok(code);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn server_addresses() {
        assert_eq!(server_address("https://svara.example.com/").unwrap(), "https://svara.example.com");
        assert!(server_address("http://127.0.0.1:8099").is_ok());
        for bad in ["http://svara.example.com", "http://localhost.evil.com", "https://u:p@x.com", "https://x.com/path", "file:///etc", "svara.example.com", ""] {
            assert!(server_address(bad).is_err(), "{bad}");
        }
    }
    #[test]
    fn interface_cannot_leave_the_api() {
        let s = "https://svara.example.com";
        assert!(api_url(s, "/v1/projects?since=1").is_ok());
        for bad in ["/auth/refresh", "https://evil.com/v1/x", "//evil.com/v1/x", "/v1/../auth/refresh", "/v1/%2e%2e/auth/refresh", "\\\\evil.com/v1/", "@evil.com/v1/"] {
            assert!(api_url(s, bad).is_err(), "{bad}");
        }
    }
    /// Full sign-in against a running server: SVARA_TEST_SERVER=http://127.0.0.1:8099 cargo test -- --ignored
    #[tokio::test]
    #[ignore]
    async fn signs_in_for_real() {
        let server = std::env::var("SVARA_TEST_SERVER").unwrap();
        let f = std::env::temp_dir().join(format!("svara-test-{}.json", token()));
        let c = Cloud::load(f.clone());
        assert_eq!(c.api("GET", "/v1/me", None).await.unwrap().status, 401);
        // Stands in for the browser: follows redirects and keeps cookies.
        let st = c.sign_in(&server, "globex", |u| {
            let u = u.to_owned();
            tokio::spawn(async move { browser(u).await });
            Ok(())
        }).await.unwrap();
        assert!(st.signed_in);
        let me = c.api("GET", "/v1/me", None).await.unwrap();
        assert_eq!((me.status, me.body["org"]["slug"].as_str()), (200, Some("globex")));
        assert!(!std::fs::read_to_string(&f).unwrap().contains("token"), "tokens must not be written to the settings file");
        // Force a renewal, with several requests at once.
        c.s.lock().await.access = None;
        let (a, b, d) = tokio::join!(c.api("GET", "/v1/me", None), c.api("GET", "/v1/projects", None), c.api("GET", "/v1/groups", None));
        assert!([a, b, d].iter().all(|r| r.as_ref().unwrap().status == 200));
        c.sign_out().await;
        assert_eq!(c.api("GET", "/v1/me", None).await.unwrap().status, 401);
    }
    async fn browser(mut u: String) {
        let h = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).build().unwrap();
        let mut cookie = String::new();
        for _ in 0..6 {
            let r = h.get(&u).header("cookie", &cookie).send().await.unwrap();
            if let Some(c) = r.headers().get("set-cookie") {
                cookie = c.to_str().unwrap().split(';').next().unwrap().into();
            }
            match r.headers().get("location") {
                Some(l) => u = l.to_str().unwrap().into(),
                None => return,
            }
        }
    }
}
