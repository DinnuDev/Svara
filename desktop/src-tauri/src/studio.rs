//! Projects on disk, background jobs, and the small local server that lets the window play a project's video and sound.
use crate::media::{self, Res};
use crate::packs::{safe_id, Packs};
use base64::Engine as _;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

fn e2s(e: impl std::fmt::Display) -> String { e.to_string() }
type Held = Arc<Mutex<Child>>;
#[derive(Default)]
struct Running { stop: AtomicBool, child: Mutex<Option<Held>> }
impl Running {
    fn hold(&self, c: Child) -> Held { let h = Arc::new(Mutex::new(c)); *self.child.lock().unwrap() = Some(h.clone()); if self.stopped() { let _ = h.lock().unwrap().kill(); } h }
    fn stop(&self) { self.stop.store(true, Ordering::Relaxed); if let Some(c) = self.child.lock().unwrap().as_ref() { let _ = c.lock().unwrap().kill(); } }
    fn stopped(&self) -> bool { self.stop.load(Ordering::Relaxed) }
}

pub struct Studio { data: PathBuf, packs: Packs, jobs: Mutex<HashMap<String, Arc<Running>>>, one: Arc<tokio::sync::Mutex<()>>, media: String }

impl Studio {
    pub fn open(data: PathBuf) -> Res<Self> {
        std::fs::create_dir_all(data.join("projects")).map_err(|e| format!("{}: {e}", data.display()))?;
        let token = (0..4).map(|_| format!("{:08x}", rand::random::<u32>())).collect::<String>();
        let l = TcpListener::bind("127.0.0.1:0").map_err(e2s)?;
        let media = format!("http://127.0.0.1:{}/{token}/", l.local_addr().map_err(e2s)?.port());
        let root = data.join("projects");
        std::thread::spawn(move || for s in l.incoming().flatten() { let (r, t) = (root.clone(), token.clone()); std::thread::spawn(move || { let _ = serve(s, &r, &t); }); });
        Ok(Self { packs: Packs::new(data.join("models"))?, data, jobs: Default::default(), one: Default::default(), media })
    }
    fn dir(&self, pid: &str) -> Res<PathBuf> { if safe_id(pid) { Ok(self.data.join("projects").join(pid)) } else { Err("Unknown project".into()) } }
    pub fn stop_all(&self) { for j in self.jobs.lock().unwrap().values() { j.stop(); } }
    fn tool(&self, n: &str) -> Res<PathBuf> { if self.packs.have(n) { Ok(media::exe(&self.packs.dir(n), n)) } else { Err("The speech tools aren't installed yet. Open Languages to download them.".into()) } }
    fn part(&self, n: &str) -> Res<PathBuf> { if self.packs.have(n) { Ok(self.packs.dir(n)) } else { Err(format!("A part is missing ({n}). Open Languages to download it.")) } }
}
fn write_safely(p: &Path, b: &[u8]) -> Res<()> { let t = p.with_extension("tmp"); std::fs::write(&t, b).and_then(|_| std::fs::rename(&t, p)).map_err(|e| format!("Couldn't save: {e}")) }

/* ---------- Commands ---------- */

#[tauri::command]
pub async fn boot(s: State<'_, Studio>) -> Res<Value> {
    let mut list = vec![];
    for e in std::fs::read_dir(s.data.join("projects")).map_err(e2s)?.flatten() {
        let Ok(b) = std::fs::read(e.path().join("project.json")) else { continue };
        let Ok(p) = serde_json::from_slice::<Value>(&b) else { continue };
        list.push(json!({ "doc": p, "ready": e.path().join("audio.wav").exists(), "separated": e.path().join("vocals.wav").exists() && e.path().join("background.wav").exists(), "source": std::fs::read_to_string(e.path().join("source.txt")).ok().map(|p| json!({ "path": p, "found": Path::new(&p).exists() })) }));
    }
    let settings: Value = std::fs::read(s.data.join("settings.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(json!({}));
    Ok(json!({ "projects": list, "settings": settings, "packs": s.packs.list(), "media": s.media, "data": s.data, "version": env!("CARGO_PKG_VERSION"), "check": std::env::var("SVARA_CHECK_AUTO").is_ok() }))
}
#[tauri::command]
pub async fn save_settings(s: State<'_, Studio>, doc: Value) -> Res<()> { write_safely(&s.data.join("settings.json"), &serde_json::to_vec(&doc).map_err(e2s)?) }
#[tauri::command]
pub async fn save_project(s: State<'_, Studio>, pid: String, doc: String) -> Res<()> {
    let d = s.dir(&pid)?;
    std::fs::create_dir_all(&d).map_err(e2s)?;
    write_safely(&d.join("project.json"), doc.as_bytes())
}
/// Deletes Svara's own working files. The original video is somewhere else and stays.
#[tauri::command]
pub async fn delete_project(s: State<'_, Studio>, pid: String) -> Res<()> { std::fs::remove_dir_all(s.dir(&pid)?).map_err(e2s) }
#[tauri::command]
pub async fn load_peaks(s: State<'_, Studio>, pid: String) -> Res<Value> {
    let d = s.dir(&pid)?;
    let get = |n: &str| std::fs::read(d.join(n)).ok().map(|b| base64::engine::general_purpose::STANDARD.encode(b));
    Ok(json!({ "audio": get("audio.peaks"), "vocals": get("vocals.peaks"), "background": get("background.peaks") }))
}
#[tauri::command]
pub async fn packs_refresh(s: State<'_, Studio>) -> Res<Value> { s.packs.refresh().await }
#[tauri::command]
pub async fn pack_remove(s: State<'_, Studio>, ids: Vec<String>) -> Res<Value> { for i in ids { s.packs.remove(&i)?; } Ok(s.packs.list()) }
#[tauri::command]
pub async fn pick_video(app: AppHandle) -> Res<Option<String>> {
    if let Ok(p) = std::env::var("SVARA_CHECK") { return Ok(Some(p)); }
    let f = app.dialog().file().add_filter("Video", &["mp4", "m4v", "mov", "mkv", "webm", "avi", "mpg", "mpeg", "ts", "m2ts", "mts", "wmv", "flv", "3gp", "ogv"]).blocking_pick_file();
    Ok(f.and_then(|p| p.into_path().ok()).map(|p| p.to_string_lossy().into_owned()))
}
#[tauri::command]
pub async fn pick_save(app: AppHandle, name: String, ext: String) -> Res<Option<String>> {
    let name: String = name.chars().filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control()).collect();
    let name = format!("{name}.{ext}");
    if let Ok(d) = std::env::var("SVARA_CHECK_OUT") { return Ok(Some(Path::new(&d).join(name).to_string_lossy().into_owned())); }
    let p = app.dialog().file().add_filter(ext.to_uppercase(), &[&ext]).set_file_name(name).blocking_save_file();
    Ok(p.and_then(|p| p.into_path().ok()).map(|p| if p.extension().is_none() { p.with_extension(&ext) } else { p }.to_string_lossy().into_owned()))
}
#[tauri::command]
pub async fn show_file(app: AppHandle, path: String) -> Res<()> { app.opener().reveal_item_in_dir(path).map_err(e2s) }
/// Opens a license page. Only web addresses, and only in the person's browser.
#[tauri::command]
pub async fn open_link(app: AppHandle, url: String) -> Res<()> { if !url.starts_with("https://") { return Err("Unknown address".into()); } app.opener().open_url(url, None::<&str>).map_err(e2s) }
#[tauri::command]
pub async fn stop(s: State<'_, Studio>, id: String) -> Res<()> { if let Some(j) = s.jobs.lock().unwrap().get(&id) { j.stop(); } Ok(()) }

/// For the automatic test runs only (see ui/src/check.js).
#[tauri::command]
pub async fn check_log(text: String) -> Res<()> {
    if let Ok(d) = std::env::var("SVARA_CHECK_OUT") { let mut f = std::fs::OpenOptions::new().create(true).append(true).open(Path::new(&d).join("check.txt")).map_err(e2s)?; writeln!(f, "{text}").map_err(e2s)?; }
    Ok(())
}
#[tauri::command]
pub async fn check_done(app: AppHandle, ok: bool) -> Res<()> { if std::env::var("SVARA_CHECK_AUTO").is_ok() { check_log(if ok { "PASSED".into() } else { "Stopped".into() }).await?; app.exit(if ok { 0 } else { 1 }); } Ok(()) }

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Work {
    Install { parts: Vec<String> },
    Import { path: String },
    Analyze { lang: Option<String>, speakers: Option<i32>, #[serde(default)] only_separate: bool },
    Translate { src: String, tgt: String, items: Vec<Value> },
    Speak { items: Vec<Line> },
    Mix { lang: String, mix: media::Mix },
    Export { lang: String, mix: media::Mix, export: media::Export, path: String },
}
#[derive(Deserialize)]
pub struct Line { id: String, text: String, part: String, engine: String, lang: Option<String>, sid: i32, speed: f32, max: Option<f32>, start: Option<f64>, end: Option<f64>, file: String }

/// Starts a job and returns at once. Everything that happens afterwards arrives as "job" events.
#[tauri::command]
pub async fn start(app: AppHandle, s: State<'_, Studio>, id: String, pid: Option<String>, work: Work) -> Res<()> {
    let run = Arc::new(Running::default());
    s.jobs.lock().unwrap().insert(id.clone(), run.clone());
    let dir = match &pid { Some(p) => s.dir(p)?, None => PathBuf::new() };
    let one = s.one.clone();
    tauri::async_runtime::spawn(async move {
        let send = { let (a, i) = (app.clone(), id.clone()); move |v: Value| { let mut v = v; v["id"] = json!(i); let _ = a.emit("job", v); } };
        let r = if let Work::Install { parts } = work {
            install(&app, &parts, &run, &send).await
        } else {
            let _turn = one.lock().await; // one heavy job at a time, in the order they were started
            if run.stopped() { Err("Stopped".into()) } else {
                send(json!({ "state": "running" }));
                let (a, r, d, f) = (app.clone(), run.clone(), dir, send.clone());
                tokio::task::spawn_blocking(move || work_on(&a.state::<Studio>(), work, &d, &r, &f)).await.unwrap_or_else(|_| Err("Something went wrong in this step. Try again.".into()))
            }
        };
        app.state::<Studio>().jobs.lock().unwrap().remove(&id);
        send(match r { Ok(v) => json!({ "state": "done", "result": v }), Err(_) if run.stopped() => json!({ "state": "stopped" }), Err(e) => json!({ "state": "failed", "error": e }) });
    });
    Ok(())
}

async fn install(app: &AppHandle, parts: &[String], run: &Running, send: &(impl Fn(Value) + Sync)) -> Res<Value> {
    let s = app.state::<Studio>();
    send(json!({ "state": "running" }));
    for p in parts {
        let mut last = std::time::Instant::now() - std::time::Duration::from_secs(1);
        s.packs.install(p, &run.stop, |stage, at, of| if last.elapsed().as_millis() > 200 || at == of { last = std::time::Instant::now(); send(json!({ "state": "running", "part": p, "stage": stage, "at": at, "of": of })); }).await?;
        send(json!({ "state": "running", "installed": p }));
    }
    Ok(s.packs.list())
}

fn engine(job: Value, run: &Running, mut on: impl FnMut(&Value)) -> Res<()> {
    let mut c = media::command(&std::env::current_exe().map_err(e2s)?).arg("--engine").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| format!("The speech engine couldn't start: {e}"))?;
    let (mut i, o, mut e) = (c.stdin.take().unwrap(), c.stdout.take().unwrap(), c.stderr.take().unwrap());
    let errs = std::thread::spawn(move || { let mut s = vec![]; let _ = e.read_to_end(&mut s); String::from_utf8_lossy(&s).into_owned() });
    let c = run.hold(c);
    i.write_all(job.to_string().as_bytes()).map_err(e2s)?;
    drop(i);
    let mut end = None;
    for l in BufReader::new(o).lines().map_while(Result::ok) {
        let Ok(v) = serde_json::from_str::<Value>(&l) else { continue };
        if v["done"] == true { end = Some(Ok(())); } else if let Some(e) = v["error"].as_str() { end = Some(Err(e.to_string())); } else { on(&v); }
    }
    let _ = c.lock().unwrap().wait();
    let errs = errs.join().unwrap_or_default();
    if std::env::var("SVARA_LOG").is_ok() { eprintln!("{errs}"); }
    end.unwrap_or_else(|| Err(if run.stopped() { "Stopped".into() } else { "The speech engine stopped unexpectedly. This is most often caused by too little free memory. Close other apps and try again.".into() }))
}

fn work_on(s: &Studio, w: Work, d: &Path, run: &Running, send: &dyn Fn(Value)) -> Res<Value> {
    let step = |stage: &str, pr: f64| send(json!({ "state": "running", "stage": stage, "pr": pr }));
    let clip_ok = |f: &str| f.starts_with("clips/") && f.ends_with(".wav") && safe_id(&f[6..f.len() - 4]);
    match w {
        Work::Install { .. } => unreachable!(),
        Work::Import { path } => {
            let (ff, src) = (s.tool("ffmpeg")?, PathBuf::from(&path));
            step("Reading the video", 0.0);
            let info = media::probe(&s.tool("ffprobe")?, &src)?;
            std::fs::create_dir_all(d.join("clips")).map_err(e2s)?;
            // Everything made from an earlier video is out of date now. Voice clips stay.
            for n in ["source.txt", "audio.wav", "vocals.wav", "background.wav", "vocals.peaks", "background.peaks", "proxy.mp4", "film.jpg", "poster.jpg"] { let _ = std::fs::remove_file(d.join(n)); }
            let ff_run = |args: Vec<String>, stage: &str, a: f64, b: f64| media::run_progress(&ff, &args, info.dur, |c| run.hold(c), |p| step(stage, a + (b - a) * p));
            let snd = if info.web { 0.8 } else { 0.35 };
            ff_run(media::sound_args(&src, &d.join("audio.part")), "Reading the sound", 0.02, snd)?;
            std::fs::rename(d.join("audio.part"), d.join("audio.wav")).map_err(e2s)?;
            std::fs::write(d.join("audio.peaks"), media::peaks(&d.join("audio.wav"))?).map_err(e2s)?;
            step("Taking pictures for the timeline", snd);
            let _ = media::pictures(&ff, &src, d, info.dur);
            if !info.web && !run.stopped() {
                ff_run(media::proxy_args(&src, &d.join("proxy.part")), "Making a smaller copy for smooth playback", snd + 0.05, 1.0)?;
                std::fs::rename(d.join("proxy.part"), d.join("proxy.mp4")).map_err(e2s)?;
            }
            if run.stopped() { return Err("Stopped".into()); }
            std::fs::write(d.join("source.txt"), &path).map_err(e2s)?;
            Ok(json!({ "info": info, "path": path }))
        }
        Work::Analyze { lang, speakers, only_separate } => {
            let mut out = Value::Null;
            engine(json!({ "job": "analyze", "lib": s.part("speech-library")?, "ffmpeg": s.tool("ffmpeg")?, "dir": d, "separate": s.part("separate")?, "segment": s.part("speakers-segment")?, "embed": s.part("speakers-embed")?, "asr": s.part("asr-turbo")?, "lang": lang, "speakers": speakers, "only_separate": only_separate }), run, |v| {
                if let Some(a) = v.get("analysis") { out = a.clone(); } else { step(v["stage"].as_str().unwrap_or(""), v["pr"].as_f64().unwrap_or(0.0)); }
            })?;
            for n in ["vocals", "background"] { std::fs::write(d.join(format!("{n}.peaks")), media::peaks(&d.join(format!("{n}.wav")))?).map_err(e2s)?; }
            Ok(out)
        }
        Work::Translate { src, tgt, items } => {
            engine(json!({ "job": "translate", "lib": s.part("speech-library")?, "model": s.part("translation")?, "src": src, "tgt": tgt, "items": items }), run, |v| {
                if let Some(t) = v.get("translated") { send(json!({ "state": "running", "translated": t })); } else { step(v["stage"].as_str().unwrap_or(""), v["pr"].as_f64().unwrap_or(0.0)); }
            })?;
            Ok(Value::Null)
        }
        Work::Speak { items } => {
            std::fs::create_dir_all(d.join("clips")).map_err(e2s)?;
            let mut v = vec![];
            for i in &items {
                if !clip_ok(&i.file) || !safe_id(&i.part) { return Err("Unknown voice".into()); }
                v.push(json!({ "id": i.id, "text": i.text, "engine": i.engine, "model": s.part(&i.part)?, "lang": i.lang, "sid": i.sid, "speed": i.speed.clamp(0.5, 2.0), "max": i.max, "start": i.start, "end": i.end, "out": d.join(&i.file) }));
            }
            let voc = d.join("vocals.wav");
            engine(json!({ "job": "speak", "lib": s.part("voice-library")?, "espeak": s.part("espeak-data").ok(), "vocals": voc.exists().then_some(voc), "items": v }), run, |v| {
                if let Some(t) = v.get("spoken") { let mut t = t.clone(); if let Some(i) = items.iter().find(|i| t["id"] == i.id) { t["file"] = json!(i.file); if let Ok(p) = media::peaks(&d.join(&i.file)) { t["peaks"] = json!(base64::engine::general_purpose::STANDARD.encode(p)); } } send(json!({ "state": "running", "spoken": t })); }
                else { step(v["stage"].as_str().unwrap_or(""), v["pr"].as_f64().unwrap_or(0.0)); }
            })?;
            Ok(Value::Null)
        }
        Work::Mix { lang, mix } => {
            if !safe_id(&lang) || !mix.clips.iter().all(|c| clip_ok(&c.file)) { return Err("Unknown clip".into()); }
            media::mix(d, &mix, &format!("mix-{lang}.wav"), |p| { step("Mixing", p); !run.stopped() })?;
            Ok(json!({ "file": format!("mix-{lang}.wav") }))
        }
        Work::Export { lang, mix, export, path } => {
            if !safe_id(&lang) || !mix.clips.iter().all(|c| clip_ok(&c.file)) { return Err("Unknown clip".into()); }
            let (ff, out) = (s.tool("ffmpeg")?, PathBuf::from(&path));
            let src = PathBuf::from(std::fs::read_to_string(d.join("source.txt")).map_err(|_| "Choose the original video first.")?);
            if !src.exists() { return Err(format!("The original video is no longer at {}. Choose where it is now, then export again.", src.display())); }
            if out.exists() && std::fs::canonicalize(&out).ok() == std::fs::canonicalize(&src).ok() { return Err("That is the original video. Choose another name so it isn't overwritten.".into()); }
            let name = format!("mix-{lang}.wav");
            media::mix(d, &mix, &name, |p| { step("Mixing the sound", p * 0.4); !run.stopped() })?;
            if out.extension().is_some_and(|e| e.eq_ignore_ascii_case("wav")) { std::fs::copy(d.join(&name), &out).map_err(e2s)?; return Ok(json!({ "path": path })); }
            let srt = d.join("export.srt");
            if let Some(t) = &export.subs { std::fs::write(&srt, t).map_err(e2s)?; }
            // Written under a temporary name, so a stopped export never leaves half a video behind.
            let ext = out.extension().and_then(|e| e.to_str()).unwrap_or("mp4").to_string();
            let part = out.with_extension(format!("part.{ext}"));
            let info = media::probe(&s.tool("ffprobe")?, &src)?;
            let r = media::run_progress(&ff, &media::export_args(&src, &d.join(&name), export.subs.as_ref().map(|_| srt.as_path()), &export, &part), info.dur, |c| run.hold(c), |p| step("Writing the video", 0.4 + p * 0.45));
            if run.stopped() || r.is_err() { let _ = std::fs::remove_file(&part); }
            if let Err(e) = r { return Err(if ext != "mkv" && e.contains("codec") { "This video's format can't be stored in an MP4 file without changing the picture. Export as MKV instead.".into() } else { e }); }
            step("Checking the picture is unchanged", 0.9);
            let same = matches!((media::picture_hash(&ff, &src), media::picture_hash(&ff, &part)), (Ok(a), Ok(b)) if !a.is_empty() && a == b);
            std::fs::rename(&part, &out).map_err(e2s)?;
            Ok(json!({ "path": path, "same": same }))
        }
    }
}

/* ---------- Media server ---------- */

/// Serves files from project folders to this app's own window. It listens only on this computer, and every address holds a random key.
fn serve(mut s: TcpStream, root: &Path, token: &str) -> std::io::Result<()> {
    s.set_read_timeout(Some(std::time::Duration::from_secs(20)))?;
    let mut r = BufReader::new(s.try_clone()?);
    let (mut line, mut range, mut size) = (String::new(), None, 0);
    r.by_ref().take(4096).read_line(&mut line)?;
    loop {
        let mut h = String::new();
        size += r.by_ref().take(8192).read_line(&mut h)?;
        if h.trim().is_empty() || size > 32768 { break; }
        if let Some(v) = h.to_ascii_lowercase().strip_prefix("range:") { range = v.trim().strip_prefix("bytes=").and_then(|v| { let (a, b) = v.trim().split_once('-')?; Some((a.parse::<u64>().ok(), b.parse::<u64>().ok())) }); }
    }
    let mut w = line.split_whitespace();
    let (method, path) = (w.next().unwrap_or(""), w.next().unwrap_or("").split('?').next().unwrap_or(""));
    let p: Vec<&str> = path.trim_start_matches('/').split('/').collect();
    let ok_name = |n: &str| !n.starts_with('.') && n.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b));
    let file = match p.as_slice() {
        [t, pid, "source"] if *t == token && safe_id(pid) => { let d = root.join(pid); let x = d.join("proxy.mp4"); if x.exists() { Some(x) } else { std::fs::read_to_string(d.join("source.txt")).ok().map(PathBuf::from) } }
        [t, pid, rest @ ..] if *t == token && safe_id(pid) && (rest.len() == 1 || (rest.len() == 2 && rest[0] == "clips")) && rest.iter().all(|n| ok_name(n)) => Some(rest.iter().fold(root.join(pid), |d, n| d.join(n))),
        _ => None,
    };
    let Some(mut f) = file.and_then(|f| std::fs::File::open(f).ok()).filter(|_| method == "GET" || method == "HEAD") else { return s.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n") };
    let len = f.metadata()?.len();
    let (a, b) = match range { Some((Some(a), b)) => (a, b.unwrap_or(u64::MAX).min(len.saturating_sub(1))), Some((None, Some(n))) => (len.saturating_sub(n), len.saturating_sub(1)), _ => (0, len.saturating_sub(1)) };
    if len > 0 && a > b { return s.write_all(format!("HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{len}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes()); }
    let n = if len == 0 { 0 } else { b - a + 1 };
    let kind = match path.rsplit('.').next().unwrap_or("") { "wav" => "audio/wav", "jpg" => "image/jpeg", _ => "video/mp4" };
    let head = if range.is_some() { format!("206 Partial Content\r\nContent-Range: bytes {a}-{b}/{len}") } else { "200 OK".into() };
    s.write_all(format!("HTTP/1.1 {head}\r\nContent-Type: {kind}\r\nContent-Length: {n}\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n").as_bytes())?;
    if method == "GET" { f.seek(SeekFrom::Start(a))?; std::io::copy(&mut f.take(n), &mut s)?; }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn media_server_only_opens_project_files() {
        let d = std::env::temp_dir().join(format!("svara-srv-{}", std::process::id()));
        let s = Studio::open(d.clone()).unwrap();
        std::fs::create_dir_all(d.join("projects/p1/clips")).unwrap();
        std::fs::write(d.join("projects/p1/audio.wav"), b"0123456789").unwrap();
        std::fs::write(d.join("secret"), b"no").unwrap();
        let base = url::Url::parse(&s.media).unwrap();
        let get = |path: &str, range: &str| { let mut c = TcpStream::connect(("127.0.0.1", base.port().unwrap())).unwrap(); write!(c, "GET {path} HTTP/1.1\r\n{range}\r\n").unwrap(); let mut o = String::new(); c.read_to_string(&mut o).unwrap(); o };
        let t = base.path();
        assert!(get(&format!("{t}p1/audio.wav"), "").ends_with("\r\n\r\n0123456789"));
        let part = get(&format!("{t}p1/audio.wav"), "Range: bytes=2-4\r\n");
        assert!(part.starts_with("HTTP/1.1 206") && part.ends_with("\r\n\r\n234"));
        for bad in [format!("{t}../secret"), format!("{t}p1/../../secret"), "/wrong/p1/audio.wav".into(), format!("{t}p1/.hidden")] { assert!(get(&bad, "").starts_with("HTTP/1.1 404"), "{bad}"); }
        std::fs::remove_dir_all(&d).unwrap();
    }
}
