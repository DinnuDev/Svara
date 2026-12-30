//! The speech engine. It runs in a separate process (`svara --engine`), so a crash in a model can't take the app down,
//! cancelling is instant, and its memory is given back when the job ends.
//! One JSON job comes in on stdin. Progress and results go out as JSON lines on stdout.
#![allow(clippy::missing_safety_doc)]
use crate::{speech_sys as sp, voice_sys as vo, wav};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::ffi::{c_void, CStr, CString};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

type Res<T> = Result<T, String>;
fn e2s(e: impl std::fmt::Display) -> String { e.to_string() }

#[derive(Deserialize)]
#[serde(tag = "job", rename_all = "snake_case")]
enum Job {
    Analyze { lib: PathBuf, ffmpeg: PathBuf, dir: PathBuf, separate: PathBuf, segment: PathBuf, embed: PathBuf, asr: PathBuf, lang: Option<String>, speakers: Option<i32>, #[serde(default)] only_separate: bool },
    Translate { lib: PathBuf, model: PathBuf, src: String, tgt: String, items: Vec<Text> },
    Speak { lib: PathBuf, espeak: Option<PathBuf>, vocals: Option<PathBuf>, items: Vec<Say> },
}
#[derive(Deserialize)]
struct Text { id: String, text: String }
#[derive(Deserialize)]
struct Say { id: String, text: String, engine: String, model: PathBuf, lang: Option<String>, sid: i32, speed: f32, max: Option<f32>, start: Option<f64>, end: Option<f64>, out: PathBuf }

fn emit(v: Value) { let o = std::io::stdout(); let mut o = o.lock(); let _ = writeln!(o, "{v}"); let _ = o.flush(); }
fn progress(stage: &str, pr: f64) { emit(json!({ "stage": stage, "pr": pr })); }

pub fn main() -> i32 {
    let mut s = String::new();
    let r = std::io::stdin().read_to_string(&mut s).map_err(e2s).and_then(|_| serde_json::from_str::<Job>(&s).map_err(e2s)).and_then(|j| match j {
        Job::Analyze { lib, ffmpeg, dir, separate, segment, embed, asr, lang, speakers, only_separate } => unsafe { analyze(&lib, &ffmpeg, &dir, &separate, &segment, &embed, &asr, lang, speakers, only_separate) },
        Job::Translate { lib, model, src, tgt, items } => translate(&lib, &model, &src, &tgt, &items),
        Job::Speak { lib, espeak, vocals, items } => unsafe { speak(&lib, espeak.as_deref(), vocals.as_deref(), &items) },
    });
    match r { Ok(()) => { emit(json!({ "done": true })); 0 } Err(e) => { emit(json!({ "error": e })); 1 } }
}

/// Keeps C strings alive for as long as the library reads them.
#[derive(Default)]
struct Strs(Vec<CString>);
impl Strs {
    fn s(&mut self, s: &str) -> *const std::ffi::c_char { let c = CString::new(s.replace('\0', "")).unwrap_or_default(); let p = c.as_ptr(); self.0.push(c); p }
    fn p(&mut self, p: &Path) -> *const std::ffi::c_char { let s = p.to_string_lossy().into_owned(); self.s(&s) }
}
fn threads() -> i32 { std::thread::available_parallelism().map_or(2, |n| n.get()).clamp(1, 8) as i32 }
unsafe fn text(p: *const std::ffi::c_char) -> String { if p.is_null() { String::new() } else { CStr::from_ptr(p).to_string_lossy().trim().to_string() } }
/// The one file in `dir` whose name starts with and ends with the given parts.
fn find(dir: &Path, start: &str, end: &str) -> Res<PathBuf> {
    let mut v: Vec<_> = std::fs::read_dir(dir).map_err(|e| format!("{}: {e}", dir.display()))?.flatten().map(|e| e.path()).filter(|p| p.file_name().is_some_and(|n| { let n = n.to_string_lossy(); n.starts_with(start) && n.ends_with(end) })).collect();
    v.sort_by_key(|p| (!p.to_string_lossy().contains("int8"), p.clone()));
    v.into_iter().next().ok_or_else(|| format!("{} has no {start}*{end} file. Remove it on the Languages page and download it again.", dir.display()))
}
/// The library folder holds `lib/`. ONNX Runtime is loaded first, by full path, so no other copy on the computer is picked up.
fn lib_file(dir: &Path, name: &str) -> PathBuf {
    let n = if cfg!(windows) { format!("{name}.dll") } else if cfg!(target_os = "macos") { format!("lib{name}.dylib") } else { format!("lib{name}.so") };
    dir.join("lib").join(n)
}
unsafe fn load(dir: &Path) -> Res<libloading::Library> {
    for n in ["onnxruntime", "sherpa-onnx-c-api"] {
        let p = lib_file(dir, n);
        #[cfg(windows)]
        let l = libloading::os::windows::Library::load_with_flags(&p, libloading::os::windows::LOAD_WITH_ALTERED_SEARCH_PATH).map(libloading::Library::from);
        #[cfg(unix)]
        let l = libloading::os::unix::Library::open(Some(&p), libloading::os::unix::RTLD_NOW | libloading::os::unix::RTLD_GLOBAL).map(libloading::Library::from);
        let l = l.map_err(|e| format!("Couldn't load the speech library: {e}"))?;
        if n == "sherpa-onnx-c-api" { return Ok(l); }
        std::mem::forget(l);
    }
    unreachable!()
}

/* ---------- Analyze: separate voices, find speakers, write down what they say ---------- */

#[derive(Clone, Copy, Debug, PartialEq)]
struct Seg { a: f64, b: f64, who: i32 }

/// Joins a speaker's neighbouring pieces into lines, and drops scraps too short to hold a word.
fn to_lines(mut s: Vec<Seg>) -> Vec<Seg> {
    s.sort_by(|x, y| x.a.total_cmp(&y.a));
    let mut out: Vec<Seg> = vec![];
    for x in s {
        if let Some(l) = out.last_mut() { if l.who == x.who && x.a - l.b < 0.45 && x.b - l.a < 9.0 { l.b = l.b.max(x.b); continue; } }
        out.push(x);
    }
    out.retain(|x| x.b - x.a >= 0.3);
    out
}
/// Splits anything longer than `max` seconds at its quietest moment. The recognizer hears at most 30 seconds at once.
fn split_long(s: Seg, x: &[f32], rate: f64, max: f64) -> Vec<Seg> {
    if s.b - s.a <= max { return vec![s]; }
    let (lo, hi, w) = (s.a + (s.b - s.a) * 0.3, s.a + (s.b - s.a) * 0.7, 0.1);
    let mut best = (f32::MAX, (s.a + s.b) / 2.0);
    let mut t = lo;
    while t < hi {
        let (i, j) = (((t * rate) as usize).min(x.len()), (((t + w) * rate) as usize).min(x.len()));
        let r = wav::rms(&x[i..j]);
        if r < best.0 { best = (r, t + w / 2.0); }
        t += w / 2.0;
    }
    [split_long(Seg { b: best.1, ..s }, x, rate, max), split_long(Seg { a: best.1, ..s }, x, rate, max)].concat()
}
/// Median pitch of voiced frames, in Hz. Used to suggest a voice in the same range.
pub fn pitch(x: &[f32], rate: u32) -> Option<f32> {
    let (r, w) = (rate as usize, rate as usize / 25);
    let (lo, hi) = (r / 400, r / 65);
    let loud = wav::rms(x);
    let mut f: Vec<f32> = x.windows(w + hi).step_by(w * 2).filter_map(|c| {
        let a = &c[..w];
        if wav::rms(a) < loud * 0.7 { return None; }
        let corr = |k: usize| { let b = &c[k..k + w]; let (mut ab, mut bb, mut aa) = (0.0, 1e-9, 1e-9); for i in 0..w { ab += a[i] * b[i]; bb += b[i] * b[i]; aa += a[i] * a[i]; } ab / (aa * bb).sqrt() };
        let v: Vec<f32> = (lo..hi).map(corr).collect();
        let top = v.iter().cloned().fold(0.0, f32::max);
        if top < 0.7 { return None; }
        // The first peak close to the best one, so a multiple of the period isn't mistaken for it.
        let i = (1..v.len() - 1).find(|&i| v[i] > top * 0.9 && v[i] >= v[i - 1] && v[i] >= v[i + 1])?;
        Some(rate as f32 / (lo + i) as f32)
    }).collect();
    if f.len() < 5 { return None; }
    f.sort_by(f32::total_cmp);
    Some(f[f.len() / 2])
}

#[allow(clippy::too_many_arguments)]
unsafe fn analyze(lib: &Path, ffmpeg: &Path, dir: &Path, separate: &Path, segment: &Path, embed: &Path, asr: &Path, lang: Option<String>, speakers: Option<i32>, only_separate: bool) -> Res<()> {
    let l = sp::Speech::from_library(load(lib)?).map_err(e2s)?;
    let mut st = Strs::default();
    let cpu = st.s("cpu");
    if !dir.join("vocals.wav").exists() || !dir.join("background.wav").exists() { separate_voices(&l, &mut st, dir, separate)?; }
    if only_separate { return Ok(()); }

    progress("Finding speakers", 0.35);
    let mono = dir.join("vocals16.wav");
    crate::media::run(ffmpeg, &["-y", "-i", &dir.join("vocals.wav").to_string_lossy(), "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", &mono.to_string_lossy()])?;
    let mut r = wav::Reader::open(&mono).map_err(e2s)?;
    let n = r.frames as usize;
    let x = r.mono(0, n).map_err(e2s)?;
    drop(r);
    let _ = std::fs::remove_file(&mono);

    let mut c = sp::SherpaOnnxOfflineSpeakerDiarizationConfig::default();
    c.segmentation.pyannote.model = st.p(&find(segment, "model", ".onnx")?);
    c.segmentation.num_threads = threads(); c.segmentation.provider = cpu;
    c.embedding.model = st.p(&find(embed, "", ".onnx")?);
    c.embedding.num_threads = threads(); c.embedding.provider = cpu;
    c.clustering.num_clusters = speakers.filter(|n| *n > 0).unwrap_or(-1); c.clustering.threshold = 0.6;
    c.min_duration_on = 0.2; c.min_duration_off = 0.4;
    let d = l.SherpaOnnxCreateOfflineSpeakerDiarization(&c);
    if d.is_null() { return Err("The speaker detection model couldn't be opened.".into()); }
    unsafe extern "C" fn tick(a: i32, b: i32, _: *mut c_void) -> i32 { progress("Finding speakers", 0.35 + 0.2 * a as f64 / b.max(1) as f64); 0 }
    let res = l.SherpaOnnxOfflineSpeakerDiarizationProcessWithCallback(d, x.as_ptr(), x.len() as i32, Some(tick), std::ptr::null_mut());
    let mut segs = vec![];
    if !res.is_null() {
        let n = l.SherpaOnnxOfflineSpeakerDiarizationResultGetNumSegments(res);
        let p = l.SherpaOnnxOfflineSpeakerDiarizationResultSortByStartTime(res);
        if n > 0 && !p.is_null() { segs = std::slice::from_raw_parts(p, n as usize).iter().map(|s| Seg { a: s.start as f64, b: s.end as f64, who: s.speaker }).collect(); }
    }
    let loud = wav::rms(&x);
    let end = x.len() as f64 / 16000.0;
    // The detector tends to start a moment late and stop a moment early.
    let segs = segs.into_iter().map(|s| Seg { a: (s.a - 0.08).max(0.0), b: s.b + 0.12, ..s }).collect();
    let lines: Vec<Seg> = to_lines(segs).into_iter().flat_map(|s| split_long(s, &x, 16000.0, 12.0)).map(|s| Seg { b: s.b.min(end), ..s }).collect();
    let cut = |s: &Seg, pad: f64| { let i = ((s.a - pad).max(0.0) * 16000.0) as usize; let j = (((s.b + pad) * 16000.0) as usize).min(x.len()); &x[i.min(j)..j] };
    if lines.is_empty() { emit(json!({ "analysis": { "lang": lang, "lines": [], "speakers": [] } })); return Ok(()); }

    progress("Opening the speech recognizer", 0.56);
    let mut c = sp::SherpaOnnxOfflineRecognizerConfig::default();
    c.feat_config.sample_rate = 16000; c.feat_config.feature_dim = 80;
    c.model_config.whisper.encoder = st.p(&find(asr, "", "encoder.int8.onnx")?);
    c.model_config.whisper.decoder = st.p(&find(asr, "", "decoder.int8.onnx")?);
    c.model_config.tokens = st.p(&find(asr, "", "tokens.txt")?);
    c.model_config.whisper.language = st.s(""); c.model_config.whisper.task = st.s("transcribe"); c.model_config.whisper.tail_paddings = -1;
    c.model_config.num_threads = threads(); c.model_config.provider = cpu; c.decoding_method = st.s("greedy_search");
    let rec = l.SherpaOnnxCreateOfflineRecognizer(&c);
    if rec.is_null() { return Err("The speech recognition model couldn't be opened. It needs about 3 GB of free memory.".into()); }
    let opts: Vec<(CString, CString)> = [("max_tokens_per_second", "40"), ("max_context_tokens", "448")].iter().map(|(a, b)| (CString::new(*a).unwrap(), CString::new(*b).unwrap())).collect();
    let hear = |audio: &[f32], lang: Option<&str>| -> (String, String) {
        let s = l.SherpaOnnxCreateOfflineStream(rec);
        for (k, v) in &opts { l.SherpaOnnxOfflineStreamSetOption(s, k.as_ptr(), v.as_ptr()); }
        if let Some(x) = lang { let (k, v) = (CString::new("language").unwrap(), CString::new(x).unwrap_or_default()); l.SherpaOnnxOfflineStreamSetOption(s, k.as_ptr(), v.as_ptr()); }
        l.SherpaOnnxAcceptWaveformOffline(s, 16000, audio.as_ptr(), audio.len() as i32);
        l.SherpaOnnxDecodeOfflineStream(rec, s);
        let r = l.SherpaOnnxGetOfflineStreamResult(s);
        let out = if r.is_null() { Default::default() } else { (text((*r).text), text((*r).lang)) };
        if !r.is_null() { l.SherpaOnnxDestroyOfflineRecognizerResult(r); }
        l.SherpaOnnxDestroyOfflineStream(s);
        out
    };
    // One language for the whole video: short lines alone are easy to mistake.
    let lang = match lang {
        Some(l) => l,
        None => {
            progress("Detecting the language", 0.6);
            let mut votes: HashMap<String, f64> = HashMap::new();
            let step = (lines.len() / 24).max(1);
            for k in 0..3 {
                let mut a: Vec<f32> = vec![];
                for s in lines.iter().skip(k * step * 8).step_by(step) { if a.len() > 25 * 16000 { break; } a.extend_from_slice(cut(s, 0.1)); }
                a.truncate(28 * 16000);
                if a.len() > 8000 { let n = a.len() as f64; *votes.entry(hear(&a, None).1).or_default() += n; }
            }
            votes.into_iter().filter(|v| !v.0.is_empty()).max_by(|a, b| a.1.total_cmp(&b.1)).map(|v| v.0).ok_or("The spoken language couldn't be detected. Choose it yourself and try again.")?
        }
    };
    let (mut out, total) = (vec![], lines.len());
    for (i, s) in lines.iter().enumerate() {
        let before = if i > 0 { lines[i - 1].b } else { 0.0 };
        let after = lines.get(i + 1).map_or(end, |n| n.a);
        progress(&format!("Writing down line {} of {total}", i + 1), 0.62 + 0.36 * i as f64 / total as f64);
        let a = cut(&Seg { a: (s.a - 0.35).max(before.min(s.a)), b: (s.b + 0.35).min(after.max(s.b)), ..*s }, 0.03);
        if wav::rms(a) < loud * 0.04 { continue; }
        let t = hear(a, Some(&lang)).0;
        if t.chars().any(char::is_alphanumeric) { out.push(json!({ "start": (s.a * 1000.0).round() / 1000.0, "end": (s.b * 1000.0).round() / 1000.0, "speaker": s.who, "text": t })); }
    }
    let mut who: Vec<i32> = out.iter().map(|o| o["speaker"].as_i64().unwrap_or(0) as i32).collect();
    who.sort(); who.dedup();
    let sp: Vec<Value> = who.iter().map(|w| { let mut a: Vec<f32> = vec![]; for s in lines.iter().filter(|s| s.who == *w) { a.extend_from_slice(cut(s, 0.0)); if a.len() > 60 * 16000 { break; } } json!({ "id": w, "pitch": pitch(&a, 16000) }) }).collect();
    emit(json!({ "analysis": { "lang": lang, "lines": out, "speakers": sp } }));
    Ok(())
}

unsafe fn separate_voices(l: &sp::Speech, st: &mut Strs, dir: &Path, model: &Path) -> Res<()> {
    progress("Separating voices from music", 0.0);
    let mut c = sp::SherpaOnnxOfflineSourceSeparationConfig::default();
    c.model.spleeter.vocals = st.p(&find(model, "vocals", ".onnx")?);
    c.model.spleeter.accompaniment = st.p(&find(model, "accompaniment", ".onnx")?);
    c.model.num_threads = threads(); c.model.provider = st.s("cpu");
    let ss = l.SherpaOnnxCreateOfflineSourceSeparation(&c);
    if ss.is_null() { return Err("The voice separation model couldn't be opened.".into()); }
    let mut r = wav::Reader::open(&dir.join("audio.wav")).map_err(e2s)?;
    let (rate, len, ov) = (r.rate as usize, r.rate as usize * 40, r.rate as usize); // 40 seconds at a time, crossfaded over 1 second
    let mut w = [wav::Writer::create(&dir.join("vocals.part"), r.rate, 2).map_err(e2s)?, wav::Writer::create(&dir.join("background.part"), r.rate, 2).map_err(e2s)?];
    let mut tail: [Vec<f32>; 2] = [vec![], vec![]];
    let (mut at, total) = (0u64, r.frames);
    while at < total {
        let last = at + len as u64 >= total;
        let n = if last { (total - at) as usize } else { len };
        let x = r.read(at, n.max(rate)).map_err(e2s)?; // the model needs at least a moment of sound
        let ch = r.channels;
        let side = |k: usize| x.chunks_exact(ch).map(|f| f[k.min(ch - 1)]).collect::<Vec<f32>>();
        let (a, b) = (side(0), side(1));
        let o = l.SherpaOnnxOfflineSourceSeparationProcess(ss, [a.as_ptr(), b.as_ptr()].as_ptr(), 2, a.len() as i32, rate as i32);
        if o.is_null() || (*o).num_stems < 2 { return Err("Voice separation failed.".into()); }
        for (k, w) in w.iter_mut().enumerate() {
            let s = &*(*o).stems.add(k);
            let get = |c: usize| std::slice::from_raw_parts(*s.samples.add(c.min(s.num_channels as usize - 1)), s.n as usize);
            let (a, b) = (get(0), get(1));
            let mut y: Vec<f32> = (0..n).flat_map(|i| [a.get(i).copied().unwrap_or(0.0), b.get(i).copied().unwrap_or(0.0)]).collect();
            let f = tail[k].len() / 2;
            for i in 0..f.min(n) { let g = (i as f32 + 0.5) / f as f32; for c in 0..2 { y[i * 2 + c] = y[i * 2 + c] * g + tail[k][i * 2 + c] * (1.0 - g); } }
            tail[k] = if last { vec![] } else { y.split_off((n - ov) * 2) };
            w.write(&y).map_err(e2s)?;
        }
        l.SherpaOnnxDestroySourceSeparationOutput(o);
        at += if last { n } else { n - ov } as u64;
        progress("Separating voices from music", 0.34 * at as f64 / total as f64);
    }
    for w in w { w.finish().map_err(e2s)?; }
    for n in ["vocals", "background"] { std::fs::rename(dir.join(format!("{n}.part")), dir.join(format!("{n}.wav"))).map_err(e2s)?; }
    Ok(())
}

/* ---------- Translate ---------- */

fn translate(lib: &Path, model: &Path, src: &str, tgt: &str, items: &[Text]) -> Res<()> {
    use ort::{session::{builder::GraphOptimizationLevel, Session}, value::Tensor};
    progress("Opening the translator", 0.02);
    let env = ort::init_from(lib_file(lib, "onnxruntime")).map_err(e2s)?.build().map_err(e2s)?;
    let open = |n: &str| -> Res<Session> { Session::builder(&env).map_err(e2s)?.with_optimization_level(GraphOptimizationLevel::Level3).map_err(e2s)?.with_intra_threads(threads() as usize).map_err(e2s)?.commit_from_file(model.join(n)).map_err(|e| format!("The translation model couldn't be opened: {e}")) };
    let (mut enc, mut dec) = (open("encoder.onnx")?, open("decoder.onnx")?);
    let tk = tokenizers::Tokenizer::from_file(model.join("tokenizer.json")).map_err(e2s)?;
    let tag = |k: &str, l: &str| tk.token_to_id(&format!("<{k}={l}>")).map(i64::from).ok_or(format!("The translator doesn't know the language {l}."));
    let (s_id, t_id) = (tag("src", src)?, tag("tgt", tgt)?);
    const KV: [usize; 5] = [6, 1, 1, 512, 256];
    for (i, it) in items.iter().enumerate() {
        progress(&format!("Translating line {} of {}", i + 1, items.len()), 0.05 + 0.95 * i as f64 / items.len() as f64);
        let mut ids = vec![2, s_id, t_id];
        ids.extend(tk.encode(it.text.as_str(), false).map_err(e2s)?.get_ids().iter().take(400).map(|x| *x as i64));
        ids.push(1);
        let shape = [1usize, ids.len()];
        let mask = || Tensor::from_array((shape, vec![1i64; shape[1]])).map_err(e2s);
        let mut o = enc.run(ort::inputs!["tokens" => Tensor::from_array((shape, ids)).map_err(e2s)?, "attention_mask" => mask()?]).map_err(e2s)?;
        let (ck, cv) = (o.remove("n_layer_cross_k").ok_or("bad encoder")?, o.remove("n_layer_cross_v").ok_or("bad encoder")?);
        drop(o);
        let zero = || Tensor::from_array((KV, vec![0f32; KV.iter().product()])).map(|t| t.into_dyn()).map_err(e2s);
        let (mut k, mut v, mut next, mut out, m) = (zero()?, zero()?, 2i64, vec![], mask()?);
        for step in 0..480i64 {
            let mut o = dec.run(ort::inputs!["tokens" => Tensor::from_array(([1usize, 1], vec![next])).map_err(e2s)?, "in_n_layer_self_k_cache" => &k, "in_n_layer_self_v_cache" => &v, "n_layer_cross_k" => &ck, "n_layer_cross_v" => &cv, "attention_mask" => &m, "offset" => Tensor::from_array(([1usize], vec![step])).map_err(e2s)?]).map_err(e2s)?;
            let logits = o["logits"].try_extract_tensor::<f32>().map_err(e2s)?.1;
            next = logits.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).map_or(1, |x| x.0 as i64);
            if next == 1 { break; }
            out.push(next as u32);
            let (nk, nv) = (o.remove("out_n_layer_self_k_cache").ok_or("bad decoder")?, o.remove("out_n_layer_self_v_cache").ok_or("bad decoder")?);
            drop(o);
            (k, v) = (nk, nv);
        }
        emit(json!({ "translated": { "id": it.id, "text": tk.decode(&out, true).map_err(e2s)?.trim() } }));
    }
    Ok(())
}

/* ---------- Speak ---------- */

unsafe fn speak(lib: &Path, espeak: Option<&Path>, vocals: Option<&Path>, items: &[Say]) -> Res<()> {
    progress("Opening the voice", 0.02);
    let l = vo::Voice::from_library(load(lib)?).map_err(e2s)?;
    let mut orig = vocals.and_then(|p| wav::Reader::open(p).ok());
    let mut order: Vec<&Say> = items.iter().collect();
    order.sort_by(|a, b| a.model.cmp(&b.model));
    let mut open: Option<(PathBuf, *const vo::SherpaOnnxOfflineTts)> = None;
    for (i, it) in order.iter().enumerate() {
        progress(&format!("Speaking line {} of {}", i + 1, items.len()), 0.05 + 0.95 * i as f64 / items.len() as f64);
        if open.as_ref().is_none_or(|o| o.0 != it.model) {
            if let Some((_, t)) = open.take() { l.SherpaOnnxDestroyOfflineTts(t); }
            let mut st = Strs::default();
            let mut c = vo::SherpaOnnxOfflineTtsConfig::default();
            c.model.num_threads = threads(); c.model.provider = st.s("cpu"); c.max_num_sentences = 1;
            if it.engine == "supertonic" {
                let s = &mut c.model.supertonic;
                s.duration_predictor = st.p(&find(&it.model, "duration_predictor", ".onnx")?); s.text_encoder = st.p(&find(&it.model, "text_encoder", ".onnx")?);
                s.vector_estimator = st.p(&find(&it.model, "vector_estimator", ".onnx")?); s.vocoder = st.p(&find(&it.model, "vocoder", ".onnx")?);
                s.tts_json = st.p(&it.model.join("tts.json")); s.unicode_indexer = st.p(&it.model.join("unicode_indexer.bin")); s.voice_style = st.p(&it.model.join("voice.bin"));
            } else {
                c.model.vits.model = st.p(&find(&it.model, "", ".onnx")?); c.model.vits.tokens = st.p(&it.model.join("tokens.txt"));
                c.model.vits.data_dir = st.p(espeak.ok_or("Pronunciation rules are missing. Download the language again.")?);
            }
            let t = l.SherpaOnnxCreateOfflineTts(&c);
            if t.is_null() { return Err("The voice couldn't be opened. Remove it on the Languages page and download it again.".into()); }
            open = Some((it.model.clone(), t));
        }
        let t = open.as_ref().unwrap().1;
        let say = |speed: f32| -> Option<(Vec<f32>, u32)> {
            let mut st = Strs::default();
            let mut g = vo::SherpaOnnxGenerationConfig { silence_scale: 0.2, speed, sid: it.sid, num_steps: 8, ..Default::default() };
            if let Some(x) = &it.lang { g.extra = st.s(&json!({ "lang": x }).to_string()); }
            let a = l.SherpaOnnxOfflineTtsGenerateWithConfig(t, st.s(&it.text), &g, None, std::ptr::null_mut());
            if a.is_null() { return None; }
            let out = ((*a).n > 0).then(|| (std::slice::from_raw_parts((*a).samples, (*a).n as usize).to_vec(), (*a).sample_rate as u32));
            l.SherpaOnnxDestroyOfflineTtsGeneratedAudio(a);
            out.map(|(x, r)| (trim(x, r), r))
        };
        let Some((mut x, mut rate)) = say(it.speed).filter(|a| !a.0.is_empty()) else { emit(json!({ "spoken": { "id": it.id, "error": "The voice produced no sound for this text." } })); continue };
        // Too long for its place in the video: say it again, faster, up to a natural limit.
        let mut speed = it.speed;
        if let Some(max) = it.max {
            for _ in 0..2 {
                let d = x.len() as f32 / rate as f32;
                if d <= max || speed >= 1.4 { break; }
                speed = (speed * d / max * 1.03).min(1.4);
                if let Some((y, r)) = say(speed).filter(|a| !a.0.is_empty()) { (x, rate) = (y, r); }
            }
        }
        // As loud as the original line, without clipping.
        let mut want = 0.09;
        if let (Some(r), Some(a), Some(b)) = (orig.as_mut(), it.start, it.end) {
            let k = r.rate as f64;
            if let Ok(o) = r.mono((a * k) as u64, ((b - a) * k) as usize) { let v = active_rms(&o, r.rate); if v > 0.003 { want = v.clamp(0.02, 0.2); } }
        }
        let peak = x.iter().fold(1e-6f32, |m, v| m.max(v.abs()));
        let g = (want / active_rms(&x, rate).max(1e-4)).min(0.95 / peak);
        let y: Vec<f32> = wav::resample(&x, rate, 44100).iter().map(|v| v * g).collect();
        let tmp = it.out.with_extension("part");
        let mut w = wav::Writer::create(&tmp, 44100, 1).map_err(e2s)?;
        w.write(&y).map_err(e2s)?;
        w.finish().map_err(e2s)?;
        std::fs::rename(&tmp, &it.out).map_err(e2s)?;
        emit(json!({ "spoken": { "id": it.id, "dur": y.len() as f64 / 44100.0, "speed": speed, "pitch": pitch(&x, rate) } }));
    }
    Ok(())
}
/// Cuts silence from both ends, leaving a few milliseconds.
fn trim(x: Vec<f32>, rate: u32) -> Vec<f32> {
    let lim = x.iter().fold(0f32, |m, v| m.max(v.abs())) * 0.015;
    let (Some(a), Some(b)) = (x.iter().position(|v| v.abs() > lim), x.iter().rposition(|v| v.abs() > lim)) else { return vec![] };
    let pad = rate as usize / 40;
    x[a.saturating_sub(pad)..(b + pad).min(x.len())].to_vec()
}
/// Loudness of the parts where someone is speaking, ignoring the pauses.
fn active_rms(x: &[f32], rate: u32) -> f32 {
    let mut v: Vec<f32> = x.chunks((rate / 50) as usize).map(wav::rms).collect();
    let top = v.iter().cloned().fold(0.0, f32::max);
    v.retain(|r| *r > top * 0.1);
    wav::rms(&v)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pieces_become_lines() {
        let s = |a, b, who| Seg { a, b, who };
        assert_eq!(to_lines(vec![s(2.0, 3.0, 0), s(0.0, 1.8, 0), s(3.1, 4.0, 1), s(4.1, 4.2, 0)]), vec![s(0.0, 3.0, 0), s(3.1, 4.0, 1)]);
    }
    #[test]
    fn long_speech_splits_where_it_is_quiet() {
        let x: Vec<f32> = (0..30 * 1000).map(|i| if (13_000..13_400).contains(&i) { 0.0 } else { 0.5 }).collect();
        let v = split_long(Seg { a: 0.0, b: 30.0, who: 0 }, &x, 1000.0, 20.0);
        assert_eq!(v.len(), 2);
        assert!(v[0].b == v[1].a && v[0].b > 13.0 && v[0].b < 13.4);
    }
    #[test]
    fn pitch_of_a_buzz() {
        let x: Vec<f32> = (0..32000).map(|i| ((i % 133) as f32 / 133.0 - 0.5) * 0.5).collect(); // 16000 / 133 = 120 Hz
        assert!((pitch(&x, 16000).unwrap() - 120.3).abs() < 2.0);
    }
}
