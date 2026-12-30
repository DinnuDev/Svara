//! Tokens, hashing, encryption at rest and the API error type.
use aes_gcm::{aead::{Aead, KeyInit, Payload}, Aes256Gcm, Nonce};
use anyhow::{anyhow, Context};
use axum::{http::StatusCode, response::{IntoResponse, Response}, Json};
use base64::{engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD}, Engine};
use rand::{rngs::OsRng, RngCore};
use sha2::{Digest, Sha256};
use uuid::Uuid;

pub fn random_token() -> String {
    let mut b = [0u8; 32];
    OsRng.fill_bytes(&mut b);
    URL_SAFE_NO_PAD.encode(b)
}

pub fn hash(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

pub fn pkce_challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

/// Encrypts provider secrets. The org id is authenticated too, so a ciphertext can't be moved between orgs.
#[derive(Clone)]
pub struct Vault(Aes256Gcm);

impl Vault {
    pub fn from_env() -> anyhow::Result<Self> {
        let raw = std::env::var("SVARA_SECRET_KEY").context("SVARA_SECRET_KEY is not set. Create one with: openssl rand -base64 32")?;
        let key = STANDARD.decode(raw.trim()).context("SVARA_SECRET_KEY is not valid base64")?;
        if key.len() != 32 {
            return Err(anyhow!("SVARA_SECRET_KEY must be 32 bytes, base64 encoded"));
        }
        Ok(Self(Aes256Gcm::new_from_slice(&key)?))
    }
    pub fn seal(&self, org: Uuid, plain: &str) -> anyhow::Result<Vec<u8>> {
        let mut nonce = [0u8; 12];
        OsRng.fill_bytes(&mut nonce);
        let ct = self.0.encrypt(Nonce::from_slice(&nonce), Payload { msg: plain.as_bytes(), aad: org.as_bytes() }).map_err(|_| anyhow!("encryption failed"))?;
        Ok([nonce.as_slice(), &ct].concat())
    }
    pub fn open(&self, org: Uuid, sealed: &[u8]) -> anyhow::Result<String> {
        if sealed.len() < 13 {
            return Err(anyhow!("stored secret is damaged"));
        }
        let (nonce, ct) = sealed.split_at(12);
        let p = self.0.decrypt(Nonce::from_slice(nonce), Payload { msg: ct, aad: org.as_bytes() }).map_err(|_| anyhow!("stored secret can't be decrypted. Was SVARA_SECRET_KEY changed?"))?;
        Ok(String::from_utf8(p)?)
    }
}

/// Errors carry a message a person can act on. Internal causes are logged, never returned.
pub enum ApiError {
    Status(StatusCode, String),
    Conflict(serde_json::Value),
    Internal(anyhow::Error),
}
pub type ApiResult<T> = Result<T, ApiError>;

pub fn fail<T>(code: StatusCode, msg: &str) -> ApiResult<T> {
    Err(ApiError::Status(code, msg.into()))
}
pub fn not_found<T>() -> ApiResult<T> {
    fail(StatusCode::NOT_FOUND, "Not found, or not shared with you.")
}
pub fn forbidden<T>(msg: &str) -> ApiResult<T> {
    fail(StatusCode::FORBIDDEN, msg)
}

impl From<sqlx::Error> for ApiError {
    fn from(e: sqlx::Error) -> Self {
        if let sqlx::Error::Database(d) = &e {
            if d.is_unique_violation() {
                return Self::Status(StatusCode::CONFLICT, "That name is already used.".into());
            }
            if d.is_foreign_key_violation() || d.is_check_violation() {
                return Self::Status(StatusCode::BAD_REQUEST, "That value isn't allowed.".into());
            }
        }
        Self::Internal(e.into())
    }
}
impl From<anyhow::Error> for ApiError {
    fn from(e: anyhow::Error) -> Self {
        Self::Internal(e)
    }
}
impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        match self {
            Self::Status(c, m) => (c, Json(serde_json::json!({ "error": m }))).into_response(),
            Self::Conflict(v) => (StatusCode::CONFLICT, Json(v)).into_response(),
            Self::Internal(e) => {
                tracing::error!("{e:#}");
                (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": "The server had a problem. Try again." }))).into_response()
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn secrets_are_bound_to_their_org() {
        std::env::set_var("SVARA_SECRET_KEY", STANDARD.encode([7u8; 32]));
        let v = Vault::from_env().unwrap();
        let (a, b) = (Uuid::new_v4(), Uuid::new_v4());
        let s = v.seal(a, "hunter2").unwrap();
        assert_eq!(v.open(a, &s).unwrap(), "hunter2");
        assert!(v.open(b, &s).is_err());
    }
    #[test]
    fn pkce_matches_rfc7636() {
        assert_eq!(pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }
}
