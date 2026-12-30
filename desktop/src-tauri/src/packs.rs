//! Language packs. Each language is a JSON file in the GitHub repository that lists the parts it needs, with their size,
//! checksum and license. The app downloads the list, then only the parts a person asks for.
use crate::media::Res;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Component as PathPart, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

const SOURCE: &str = "https://raw.githubusercontent.com/DinnuDev/Svara/main/packs/";
fn e2s(e: impl std::fmt::Display) -> String { e.to_string() }

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Part { pub id: String, pub name: String, pub url: String, pub size: u64, pub sha256: String, #[serde(default)] pub platform: Option<String>, #[serde(default)] pub strip: usize, #[serde(default)] pub file: Option<String>, #[serde(default)] pub license: String, #[serde(default)] pub license_url: String, #[serde(default)] pub terms: Option<String> }

pub fn platform() -> String { format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH) }
pub fn safe_id(s: &str) -> bool { !s.is_empty() && s.len() < 80 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') }

#[derive(Clone)]
pub struct Packs { pub root: PathBuf, http: reqwest::Client }

impl Packs {
    pub fn new(root: PathBuf) -> Res<Self> {
        std::fs::create_dir_all(root.join("parts")).map_err(e2s)?;
        std::fs::create_dir_all(root.join("lists")).map_err(e2s)?;
        Ok(Self { root, http: reqwest::Client::builder().user_agent(concat!("Svara/", env!("CARGO_PKG_VERSION"))).connect_timeout(std::time::Duration::from_secs(20)).read_timeout(std::time::Duration::from_secs(60)).build().map_err(e2s)? })
    }
    fn source(&self) -> String { std::env::var("SVARA_PACKS").unwrap_or_else(|_| SOURCE.into()) }
    pub fn dir(&self, id: &str) -> PathBuf { self.root.join("parts").join(id) }
    pub fn have(&self, id: &str) -> bool { self.dir(id).join(".part.json").exists() }

    /// Downloads the language list. Without a connection, the last downloaded copy is used.
    pub async fn refresh(&self) -> Res<Value> {
        let get = |n: String| async move { self.http.get(self.source() + &n).send().await?.error_for_status()?.bytes().await };
        let save = |n: &str, b: &[u8]| -> Res<Value> { let v: Value = serde_json::from_slice(b).map_err(|e| format!("{n}: {e}"))?; if v["format"] != 1 { return Err("The language list needs a newer version of Svara.".into()); } std::fs::write(self.root.join("lists").join(n), b).map_err(e2s)?; Ok(v) };
        let r: Res<()> = async {
            let i = get("index.json".into()).await.map_err(e2s)?;
            let idx: Value = serde_json::from_slice(&i).map_err(e2s)?;
            save("core.json", &get("core.json".into()).await.map_err(e2s)?)?;
            for l in idx["languages"].as_array().into_iter().flatten() {
                let id = l["id"].as_str().filter(|i| safe_id(i)).ok_or("The language list is damaged.")?;
                save(&format!("{id}.json"), &get(format!("{id}.json")).await.map_err(e2s)?)?;
            }
            save("index.json", &i).map(|_| ())
        }.await;
        let mut v = self.list();
        if let Err(e) = r { if v["core"].is_null() { return Err(format!("The language list couldn't be downloaded from GitHub. Check your internet connection. ({e})")); } v["offline"] = json!(true); }
        Ok(v)
    }
    fn read(&self, n: &str) -> Value { std::fs::read(self.root.join("lists").join(n)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null) }
    /// What is known and what is on this computer.
    pub fn list(&self) -> Value {
        let idx = self.read("index.json");
        let langs: Vec<Value> = idx["languages"].as_array().into_iter().flatten().filter_map(|l| l["id"].as_str().filter(|i| safe_id(i)).map(|i| self.read(&format!("{i}.json")))).filter(|v| !v.is_null()).collect();
        let mut core = self.read("core.json");
        if let Some(a) = core["components"].as_array_mut() { a.retain(|c| c["platform"].is_null() || c["platform"] == json!(platform())); }
        let have: BTreeMap<String, u64> = std::fs::read_dir(self.root.join("parts")).into_iter().flatten().flatten().filter_map(|e| { let p: Part = serde_json::from_slice(&std::fs::read(e.path().join(".part.json")).ok()?).ok()?; Some((p.id, p.size)) }).collect();
        json!({ "core": core["components"], "languages": langs, "installed": have, "platform": platform(), "source": self.source() })
    }
    fn part(&self, id: &str) -> Res<Part> {
        let l = self.list();
        let all = l["core"].as_array().into_iter().flatten().chain(l["languages"].as_array().into_iter().flatten().flat_map(|l| l["components"].as_array().into_iter().flatten()));
        let p: Part = all.filter(|c| c["id"] == id).find_map(|c| serde_json::from_value(c.clone()).ok()).ok_or(format!("{id} isn't in the language list."))?;
        if !safe_id(&p.id) || !(p.url.starts_with("https://") || std::env::var("SVARA_PACKS").is_ok()) || p.file.as_ref().is_some_and(|f| f.contains(['/', '\\']) || f.starts_with('.')) { return Err("The language list is damaged.".into()); }
        Ok(p)
    }
    /// Downloads one part, checks it, unpacks it, and only then puts it in place. An interrupted download carries on where it stopped.
    pub async fn install(&self, id: &str, stop: &AtomicBool, mut tick: impl FnMut(&str, u64, u64)) -> Res<()> {
        let p = self.part(id)?;
        if self.have(id) { return Ok(()); }
        let file = self.root.join(format!("{id}.download"));
        let mut sha = Sha256::new();
        let mut at = 0u64;
        if let Ok(f) = std::fs::File::open(&file) { let mut f = std::io::BufReader::with_capacity(1 << 20, f); at = std::io::copy(&mut f, &mut sha).map_err(e2s)?; if at > p.size { at = 0; sha = Sha256::new(); } }
        for attempt in 0.. {
            if at == p.size { break; }
            let r = self.fetch(&p, &file, &mut at, &mut sha, stop, &mut tick).await;
            if stop.load(Ordering::Relaxed) { return Err("Stopped".into()); }
            match r { Ok(()) if at == p.size => break, Ok(()) | Err(_) if attempt < 4 => tokio::time::sleep(std::time::Duration::from_secs(1 << attempt)).await, Ok(()) => return Err(format!("{} arrived incomplete. Try again.", p.name)), Err(e) => return Err(format!("{} couldn't be downloaded. {e}", p.name)) }
        }
        if format!("{:x}", sha.finalize()) != p.sha256 { let _ = std::fs::remove_file(&file); return Err(format!("{} didn't match its checksum, so it was deleted. Try again.", p.name)); }
        tick("Unpacking", p.size, p.size);
        let (me, part, f) = (self.clone(), p.clone(), file.clone());
        tokio::task::spawn_blocking(move || me.unpack(&part, &f)).await.map_err(e2s)??;
        let _ = std::fs::remove_file(&file);
        Ok(())
    }
    async fn fetch(&self, p: &Part, file: &Path, at: &mut u64, sha: &mut Sha256, stop: &AtomicBool, tick: &mut impl FnMut(&str, u64, u64)) -> Res<()> {
        let mut q = self.http.get(&p.url);
        if *at > 0 { q = q.header("Range", format!("bytes={at}-")); }
        let mut r = q.send().await.map_err(|e| if e.is_connect() { "Check your internet connection.".to_string() } else { e.to_string() })?.error_for_status().map_err(e2s)?;
        if *at > 0 && r.status().as_u16() != 206 { *at = 0; *sha = Sha256::new(); }
        let mut f = std::fs::OpenOptions::new().create(true).write(true).truncate(false).open(file).map_err(e2s)?;
        f.set_len(*at).map_err(e2s)?;
        std::io::Seek::seek(&mut f, std::io::SeekFrom::End(0)).map_err(e2s)?;
        while let Some(b) = r.chunk().await.map_err(e2s)? {
            if stop.load(Ordering::Relaxed) { return Ok(()); }
            f.write_all(&b).map_err(|e| if e.kind() == std::io::ErrorKind::StorageFull { "The disk is full.".to_string() } else { e.to_string() })?;
            sha.update(&b);
            *at += b.len() as u64;
            tick("Downloading", *at, p.size);
        }
        Ok(())
    }
    fn unpack(&self, p: &Part, f: &Path) -> Res<()> {
        let tmp = self.root.join(format!("{}.unpack", p.id));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).map_err(e2s)?;
        if let Some(n) = &p.file {
            let to = tmp.join(n);
            std::fs::copy(f, &to).map_err(e2s)?;
            #[cfg(unix)]
            { use std::os::unix::fs::PermissionsExt; std::fs::set_permissions(&to, std::fs::Permissions::from_mode(0o755)).map_err(e2s)?; }
        } else {
            let mut t = tar::Archive::new(bzip2::read::BzDecoder::new(std::io::BufReader::new(std::fs::File::open(f).map_err(e2s)?)));
            for e in t.entries().map_err(e2s)? {
                let mut e = e.map_err(e2s)?;
                let path = e.path().map_err(e2s)?.into_owned();
                let parts: Vec<_> = path.components().filter(|c| !matches!(c, PathPart::CurDir)).skip(p.strip).collect();
                // Only plain files and folders below the target are unpacked.
                if parts.is_empty() || !parts.iter().all(|c| matches!(c, PathPart::Normal(_))) || !(e.header().entry_type().is_file() || e.header().entry_type().is_dir()) { continue; }
                let to = tmp.join(parts.iter().collect::<PathBuf>());
                if e.header().entry_type().is_dir() { std::fs::create_dir_all(&to).map_err(e2s)?; continue; }
                std::fs::create_dir_all(to.parent().unwrap()).map_err(e2s)?;
                std::io::copy(&mut e, &mut std::fs::File::create(&to).map_err(e2s)?).map_err(e2s)?;
            }
        }
        std::fs::write(tmp.join(".part.json"), serde_json::to_vec(p).map_err(e2s)?).map_err(e2s)?;
        let to = self.dir(&p.id);
        let _ = std::fs::remove_dir_all(&to);
        std::fs::rename(&tmp, &to).map_err(e2s)
    }
    pub fn remove(&self, id: &str) -> Res<()> { if !safe_id(id) { return Err("Unknown part".into()); } match std::fs::remove_dir_all(self.dir(id)) { Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e2s(e)), _ => Ok(()) } }
}
