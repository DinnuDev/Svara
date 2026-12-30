//! Talks to each organization's OpenID Connect provider.
use crate::util::{fail, ApiResult};
use anyhow::{anyhow, Context};
use axum::http::StatusCode;
use openidconnect::{core::*, *};
use std::net::{IpAddr, SocketAddr};

type Client = CoreClient<EndpointSet, EndpointNotSet, EndpointNotSet, EndpointNotSet, EndpointMaybeSet, EndpointMaybeSet>;

/// Provider addresses are typed in by customers, so they must never reach this server's own network.
struct PublicOnly;
impl reqwest::dns::Resolve for PublicOnly {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        let host = name.as_str().to_owned();
        Box::pin(async move {
            let all: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), 0)).await?.collect();
            if all.is_empty() || all.iter().any(|a| !is_public(a.ip())) {
                return Err("address is not public".into());
            }
            Ok(Box::new(all.into_iter()) as reqwest::dns::Addrs)
        })
    }
}
pub fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let o = v.octets();
            !(v.is_private() || v.is_loopback() || v.is_link_local() || v.is_unspecified() || v.is_broadcast() || v.is_multicast() || v.is_documentation()
                || o[0] == 0 || o[0] >= 240 || (o[0] == 100 && (64..128).contains(&o[1])) || (o[0] == 192 && o[1] == 0 && o[2] == 0) || (o[0] == 198 && (18..20).contains(&o[1])))
        }
        IpAddr::V6(v) => match v.to_ipv4_mapped() {
            Some(m) => is_public(m.into()),
            None => (v.segments()[0] & 0xe000) == 0x2000 && v.segments()[0] != 0x2002 && !(v.segments()[0] == 0x2001 && v.segments()[1] < 0x0200),
        },
    }
}

#[derive(Clone)]
pub struct Oidc {
    http: reqwest::Client,
    dev: bool,
    redirect: RedirectUrl,
}

pub struct Provider {
    pub issuer: String,
    pub client_id: String,
    pub secret: Option<String>,
}
pub struct Identity {
    pub subject: String,
    pub email: String,
    pub name: String,
}
pub struct Start {
    pub url: String,
    pub state: String,
    pub nonce: String,
    pub verifier: String,
}

impl Oidc {
    pub fn new(public_url: &str, dev: bool) -> anyhow::Result<Self> {
        let mut b = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(std::time::Duration::from_secs(10));
        if !dev {
            b = b.https_only(true).no_proxy().dns_resolver(std::sync::Arc::new(PublicOnly));
        }
        Ok(Self { http: b.build()?, dev, redirect: RedirectUrl::new(format!("{public_url}/auth/callback"))? })
    }

    pub fn check_issuer(&self, issuer: &str) -> anyhow::Result<()> {
        let u = url::Url::parse(issuer).context("The issuer isn't a valid address")?;
        if self.dev {
            return Ok(());
        }
        if u.scheme() != "https" || !u.username().is_empty() || u.query().is_some() || u.fragment().is_some() {
            return Err(anyhow!("The issuer must be a plain https address"));
        }
        // Literal addresses skip DNS, so they are checked here.
        match u.host() {
            Some(url::Host::Domain(_)) => Ok(()),
            Some(url::Host::Ipv4(i)) if is_public(i.into()) => Ok(()),
            Some(url::Host::Ipv6(i)) if is_public(i.into()) => Ok(()),
            _ => Err(anyhow!("The issuer must be a public address")),
        }
    }

    /// Reads the provider's published settings and signing keys.
    pub async fn client(&self, p: &Provider) -> anyhow::Result<Client> {
        self.check_issuer(&p.issuer)?;
        let md = CoreProviderMetadata::discover_async(IssuerUrl::new(p.issuer.clone())?, &self.http).await.map_err(|e| anyhow!("provider discovery failed: {e:?}"))?;
        if !self.dev && md.token_endpoint().map(|t| t.url().scheme() != "https").unwrap_or(true) {
            return Err(anyhow!("provider has no https token endpoint"));
        }
        Ok(CoreClient::from_provider_metadata(md, ClientId::new(p.client_id.clone()), p.secret.clone().map(ClientSecret::new)).set_redirect_uri(self.redirect.clone()))
    }

    pub async fn start(&self, p: &Provider) -> anyhow::Result<Start> {
        let c = self.client(p).await?;
        let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
        let (url, state, nonce) = c
            .authorize_url(CoreAuthenticationFlow::AuthorizationCode, CsrfToken::new_random, Nonce::new_random)
            .add_scope(Scope::new("email".into()))
            .add_scope(Scope::new("profile".into()))
            .set_pkce_challenge(challenge)
            .url();
        Ok(Start { url: url.to_string(), state: state.secret().clone(), nonce: nonce.secret().clone(), verifier: verifier.secret().clone() })
    }

    /// Exchanges the code and checks signature, issuer, audience, expiry and nonce.
    pub async fn finish(&self, p: &Provider, domains: &[String], code: String, verifier: String, nonce: String) -> ApiResult<Identity> {
        let c = self.client(p).await?;
        let r = c
            .exchange_code(AuthorizationCode::new(code))
            .map_err(|e| anyhow!("{e:?}"))?
            .set_pkce_verifier(PkceCodeVerifier::new(verifier))
            .request_async(&self.http)
            .await
            .map_err(|e| anyhow!("code exchange failed: {e:?}"))?;
        let token = r.extra_fields().id_token().ok_or_else(|| anyhow!("provider sent no id_token"))?;
        let claims = token.claims(&c.id_token_verifier(), &Nonce::new(nonce)).map_err(|e| anyhow!("id_token rejected: {e}"))?;

        let Some(email) = claims.email().map(|e| e.as_str().trim().to_lowercase()) else {
            return fail(StatusCode::FORBIDDEN, "Your sign-in provider didn't share an email address. Ask your administrator to add the email claim.");
        };
        if claims.email_verified() == Some(false) {
            return fail(StatusCode::FORBIDDEN, "Your email address isn't verified with your sign-in provider.");
        }
        let domain = email.rsplit_once('@').map(|x| x.1.to_owned()).unwrap_or_default();
        if !domains.iter().any(|d| d.eq_ignore_ascii_case(&domain)) {
            return fail(StatusCode::FORBIDDEN, "Your email domain isn't allowed for this organization.");
        }
        // Google issues tokens for anyone, so an address alone doesn't prove Workspace membership.
        if p.issuer.trim_end_matches('/') == "https://accounts.google.com" {
            let hd = raw_claim(token, "hd");
            if claims.email_verified() != Some(true) || !domains.iter().any(|d| Some(d.to_lowercase()) == hd) {
                return fail(StatusCode::FORBIDDEN, "Sign in with your organization's Google Workspace account.");
            }
        }
        let name = claims.name().and_then(|n| n.get(None)).map(|n| n.as_str().to_owned()).unwrap_or_else(|| email.clone());
        Ok(Identity { subject: claims.subject().as_str().to_owned(), email, name: name.chars().take(120).collect() })
    }
}

/// Reads one extra claim from a token whose signature has already been verified.
fn raw_claim(token: &CoreIdToken, key: &str) -> Option<String> {
    use base64::Engine;
    let t = token.to_string();
    let body = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(t.split('.').nth(1)?).ok()?;
    serde_json::from_slice::<serde_json::Value>(&body).ok()?.get(key)?.as_str().map(|s| s.to_lowercase())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn private_addresses_are_refused() {
        for a in ["127.0.0.1", "10.0.0.8", "169.254.169.254", "192.168.1.1", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"] {
            assert!(!is_public(a.parse().unwrap()), "{a}");
        }
        for a in ["8.8.8.8", "2606:4700::1111"] {
            assert!(is_public(a.parse().unwrap()), "{a}");
        }
        let o = Oidc::new("https://svara.example.com", false).unwrap();
        for u in ["http://login.example.com", "https://127.0.0.1/", "https://[::1]/", "https://a:b@example.com", "file:///etc/passwd"] {
            assert!(o.check_issuer(u).is_err(), "{u}");
        }
        assert!(o.check_issuer("https://login.example.com/tenant/v2.0").is_ok());
    }
}
