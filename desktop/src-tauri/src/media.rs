//! Everything that reads or writes video and audio with FFmpeg, plus the mixer. The original video is only ever read.
use crate::wav;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub type Res<T> = Result<T, String>;
fn e2s(e: impl std::fmt::Display) -> String { e.to_string() }

/// A child process that never opens a console window on Windows.
pub fn command(p: &Path) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(p);
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    c
}
fn last_lines(s: &str) -> String { let v: Vec<&str> = s.lines().map(str::trim).filter(|l| !l.is_empty()).collect(); v[v.len().saturating_sub(2)..].join(" ") }

pub fn run(exe: &Path, args: &[&str]) -> Res<Vec<u8>> {
    let o = command(exe).args(args).stdin(Stdio::null()).output().map_err(|e| format!("{}: {e}", exe.display()))?;
    if o.status.success() { Ok(o.stdout) } else { Err(last_lines(&String::from_utf8_lossy(&o.stderr))) }
}
/// Runs FFmpeg with progress. `keep` gets the child so it can be stopped from elsewhere.
pub fn run_progress(exe: &Path, args: &[String], secs: f64, keep: impl FnOnce(std::process::Child) -> std::sync::Arc<std::sync::Mutex<std::process::Child>>, mut tick: impl FnMut(f64)) -> Res<()> {
    let mut c = command(exe).args(["-y", "-nostdin", "-loglevel", "error", "-progress", "pipe:1"]).args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(e2s)?;
    let (out, mut err) = (c.stdout.take().unwrap(), c.stderr.take().unwrap());
    let errs = std::thread::spawn(move || { let mut s = String::new(); let _ = err.read_to_string(&mut s); s });
    let c = keep(c);
    for l in BufReader::new(out).lines().map_while(Result::ok) {
        if let Some(us) = l.strip_prefix("out_time_us=").and_then(|v| v.parse::<f64>().ok()) { tick((us / 1e6 / secs.max(0.1)).clamp(0.0, 1.0)); }
    }
    let ok = c.lock().unwrap().wait().map_err(e2s)?.success();
    let e = errs.join().unwrap_or_default();
    if ok { Ok(()) } else { Err(last_lines(&e)) }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Info { pub dur: f64, pub w: u32, pub h: u32, pub fps: f64, pub vcodec: String, pub acodec: String, pub channels: u32, pub rate: u32, pub size: u64, pub container: String, pub web: bool }

pub fn probe(ffprobe: &Path, file: &Path) -> Res<Info> {
    let o = run(ffprobe, &["-v", "error", "-show_format", "-show_streams", "-of", "json", &file.to_string_lossy()]).map_err(|_| "This file isn't a video Svara can read.".to_string())?;
    let j: Value = serde_json::from_slice(&o).map_err(e2s)?;
    let all = j["streams"].as_array().cloned().unwrap_or_default();
    let v = all.iter().find(|s| s["codec_type"] == "video" && s["disposition"]["attached_pic"] != 1).ok_or("This file has no video in it.")?;
    let a = all.iter().find(|s| s["codec_type"] == "audio").ok_or("This video has no sound, so there is nothing to dub.")?;
    let s = |v: &Value, k: &str| v[k].as_str().unwrap_or("").to_string();
    let r = s(v, "avg_frame_rate"); let (n, d) = r.split_once('/').unwrap_or((&r, "1"));
    let fps = n.parse::<f64>().unwrap_or(0.0) / d.parse::<f64>().unwrap_or(1.0).max(1e-9);
    let container = s(&j["format"], "format_name");
    let (vcodec, acodec) = (s(v, "codec_name"), s(a, "codec_name"));
    let web = container.contains("mp4") && vcodec == "h264" && matches!(s(v, "pix_fmt").as_str(), "yuv420p" | "yuvj420p") && v["height"].as_u64().unwrap_or(0) <= 1080;
    Ok(Info { dur: s(&j["format"], "duration").parse().map_err(|_| "The length of this video couldn't be read.")?, w: v["width"].as_u64().unwrap_or(0) as u32, h: v["height"].as_u64().unwrap_or(0) as u32, fps: if (1.0..=240.0).contains(&fps) { fps } else { 25.0 }, vcodec, acodec, channels: a["channels"].as_u64().unwrap_or(0) as u32, rate: s(a, "sample_rate").parse().unwrap_or(0), size: std::fs::metadata(file).map_or(0, |m| m.len()), container, web })
}

/// Loudest sample for each hundredth of a second, 0 to 255, for drawing waveforms.
pub fn peaks(p: &Path) -> Res<Vec<u8>> {
    let mut r = wav::Reader::open(p).map_err(e2s)?;
    let step = (r.rate / 100) as usize; let (mut out, mut at) = (vec![], 0);
    while at < r.frames { let x = r.read(at, step * 1000).map_err(e2s)?; out.extend(x.chunks(step * r.channels).map(|c| (c.iter().fold(0f32, |m, v| m.max(v.abs())) * 255.0) as u8)); at += step as u64 * 1000; }
    out.truncate((r.frames / step as u64) as usize + 1);
    Ok(out)
}

/* ---------- Mixer ---------- */
#[derive(Deserialize, Clone)]
pub struct Clip { pub file: String, pub start: f64, pub gain: f32 }
#[derive(Deserialize, Clone)]
pub struct Mix {
    pub clips: Vec<Clip>,
    /// Times where the original voice is replaced.
    pub cover: Vec<(f64, f64)>,
    pub background: f32, pub voice: f32,
    /// Level of the original voice where nothing was dubbed.
    pub rest: f32,
}

pub fn mix(dir: &Path, m: &Mix, out: &str, mut tick: impl FnMut(f64) -> bool) -> Res<()> {
    let open = |n: &str| wav::Reader::open(&dir.join(n)).map_err(e2s);
    let (mut voc, mut bg) = (open("vocals.wav")?, open("background.wav")?);
    let (rate, total, n) = (bg.rate as f64, bg.frames, 1usize << 17);
    if bg.channels != 2 || voc.channels != 2 { return Err("The separated audio is damaged. Analyze the video again.".into()); }
    let mut clips: Vec<(u64, u64, f32, wav::Reader)> = vec![];
    for c in &m.clips { let r = open(&c.file)?; if r.rate != bg.rate { return Err("A voice clip has the wrong format. Make it again.".into()); } let a = (c.start.max(0.0) * rate) as u64; clips.push((a, a + r.frames, c.gain * m.voice, r)); }
    let mut cover: Vec<(f64, f64)> = m.cover.iter().map(|(a, b)| (a * rate, b * rate)).collect();
    cover.sort_by(|a, b| a.0.total_cmp(&b.0));
    let fade = rate * 0.03;
    let tmp = dir.join(format!("{out}.part"));
    let mut w = wav::Writer::create(&tmp, bg.rate, 2).map_err(e2s)?;
    let (mut at, mut lim) = (0u64, 1f32);
    while at < total {
        let k = n.min((total - at) as usize);
        let mut y = bg.read(at, k).map_err(e2s)?;
        let v = voc.read(at, k).map_err(e2s)?;
        let near: Vec<_> = cover.iter().filter(|c| c.1 + fade > at as f64 && c.0 - fade < (at + k as u64) as f64).collect();
        for i in 0..k {
            let t = (at + i as u64) as f64;
            let g = near.iter().map(|c| ((c.0 - t).max(t - c.1) / fade).clamp(0.0, 1.0)).fold(1.0, f64::min) as f32 * m.rest;
            for c in 0..2 { y[i * 2 + c] = y[i * 2 + c] * m.background + v[i * 2 + c] * g; }
        }
        for (a, b, g, r) in clips.iter_mut().filter(|c| c.1 > at && c.0 < at + k as u64) {
            let s = (*a).max(at); let e = (*b).min(at + k as u64);
            for (i, x) in r.mono(s - *a, (e - s) as usize).map_err(e2s)?.iter().enumerate() { let j = ((s - at) as usize + i) * 2; y[j] += x * *g; y[j + 1] += x * *g; }
        }
        // Limiter: turns down at once for a peak, recovers over about a tenth of a second.
        for f in y.chunks_exact_mut(2) { let p = f[0].abs().max(f[1].abs()).max(1e-9); lim = (lim + 0.00025).min(1.0).min(0.97 / p); f[0] *= lim; f[1] *= lim; }
        w.write(&y).map_err(e2s)?;
        at += k as u64;
        if !tick(at as f64 / total as f64) { let _ = std::fs::remove_file(&tmp); return Err("Stopped".into()); }
    }
    w.finish().map_err(e2s)?;
    std::fs::rename(tmp, dir.join(out)).map_err(e2s)
}

/* ---------- Export ---------- */
#[derive(Deserialize, Clone)]
pub struct Export { pub lang3: String, pub src3: String, pub keep_original: bool, pub subs: Option<String> }

pub fn export_args(video: &Path, mix: &Path, srt: Option<&Path>, x: &Export, out: &Path) -> Vec<String> {
    let mp4 = out.extension().is_some_and(|e| !e.eq_ignore_ascii_case("mkv"));
    let p = |p: &Path| p.to_string_lossy().into_owned();
    let mut a: Vec<String> = vec!["-i".into(), p(video), "-i".into(), p(mix)];
    if let Some(s) = srt { a.extend(["-i".into(), p(s)]); }
    let mut add = |v: &[&str]| a.extend(v.iter().map(|s| s.to_string()));
    add(&["-map", "0:v:0", "-map", "1:a:0"]);
    if x.keep_original { add(&["-map", "0:a:0"]); }
    if srt.is_some() { add(&["-map", "2:s:0", "-c:s", if mp4 { "mov_text" } else { "srt" }, "-metadata:s:s:0", &format!("language={}", x.lang3)]); }
    // The picture is copied bit for bit. Only the sound is new.
    add(&["-map_metadata", "0", "-map_chapters", "0", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-metadata:s:a:0", &format!("language={}", x.lang3), "-disposition:a:0", "default"]);
    if x.keep_original { add(&["-metadata:s:a:1", &format!("language={}", x.src3), "-disposition:a:1", "0"]); }
    if mp4 { add(&["-movflags", "+faststart"]); }
    a.push(p(out));
    a
}
/// A checksum of the compressed picture data, to show that an export didn't change it.
pub fn picture_hash(ffmpeg: &Path, f: &Path) -> Res<String> {
    let o = run(ffmpeg, &["-v", "error", "-i", &f.to_string_lossy(), "-map", "0:v:0", "-c", "copy", "-bsf:v", "null", "-f", "streamhash", "-hash", "sha256", "-"])?;
    Ok(String::from_utf8_lossy(&o).trim().rsplit('=').next().unwrap_or("").to_string())
}
pub fn proxy_args(src: &Path, out: &Path) -> Vec<String> {
    ["-i", &src.to_string_lossy(), "-map", "0:v:0", "-vf", "scale=-2:'min(720,ih)'", "-c:v", "libx264", "-preset", "veryfast", "-crf", "25", "-pix_fmt", "yuv420p", "-g", "48", "-an", "-movflags", "+faststart", "-f", "mp4", &out.to_string_lossy()].iter().map(|s| s.to_string()).collect()
}
/// Small pictures for the project list and the timeline: one JPEG holding 40 frames side by side, and a poster.
pub fn pictures(ffmpeg: &Path, src: &Path, dir: &Path, dur: f64) -> Res<()> {
    let s = src.to_string_lossy();
    run(ffmpeg, &["-y", "-v", "error", "-ss", &format!("{:.2}", dur * 0.15), "-i", &s, "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "4", &dir.join("poster.jpg").to_string_lossy()])?;
    let film = dir.join("film.part"); std::fs::create_dir_all(&film).map_err(e2s)?;
    for i in 0..40 { let _ = run(ffmpeg, &["-y", "-v", "error", "-ss", &format!("{:.2}", dur * (i as f64 + 0.5) / 40.0), "-i", &s, "-frames:v", "1", "-vf", "scale=128:72:force_original_aspect_ratio=increase,crop=128:72", &film.join(format!("{i:02}.jpg")).to_string_lossy()]); }
    let r = run(ffmpeg, &["-y", "-v", "error", "-i", &film.join("%02d.jpg").to_string_lossy(), "-frames:v", "1", "-vf", "tile=40x1", "-q:v", "5", &dir.join("film.jpg").to_string_lossy()]);
    let _ = std::fs::remove_dir_all(&film);
    r.map(|_| ())
}
pub fn sound_args(src: &Path, out: &Path) -> Vec<String> {
    ["-i", &src.to_string_lossy(), "-map", "0:a:0", "-af", "aresample=async=1:first_pts=0", "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", "-f", "wav", &out.to_string_lossy()].iter().map(|s| s.to_string()).collect()
}

pub fn exe(dir: &Path, name: &str) -> PathBuf { dir.join(if cfg!(windows) { format!("{name}.exe") } else { name.to_string() }) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_mix_replaces_the_voice_only_where_it_was_dubbed() {
        let d = std::env::temp_dir().join(format!("svara-mix-{}", std::process::id())); std::fs::create_dir_all(&d).unwrap();
        let tone = |n: &str, v: f32, ch: u16, secs: usize| { let mut w = wav::Writer::create(&d.join(n), 44100, ch).unwrap(); w.write(&vec![v; 44100 * secs * ch as usize]).unwrap(); w.finish().unwrap(); };
        tone("vocals.wav", 0.2, 2, 4); tone("background.wav", 0.1, 2, 4); tone("c.wav", 0.4, 1, 1);
        let m = Mix { clips: vec![Clip { file: "c.wav".into(), start: 1.0, gain: 1.0 }], cover: vec![(1.0, 2.0)], background: 1.0, voice: 1.0, rest: 1.0 };
        mix(&d, &m, "mix.wav", |_| true).unwrap();
        let mut r = wav::Reader::open(&d.join("mix.wav")).unwrap();
        let mut at = |t: f64| r.read((t * 44100.0) as u64, 1).unwrap()[0];
        assert!((at(0.5) - 0.3).abs() < 0.01 && (at(1.5) - 0.5).abs() < 0.01 && (at(3.0) - 0.3).abs() < 0.01);
        std::fs::remove_dir_all(&d).unwrap();
    }
    #[test]
    fn export_copies_the_picture() {
        let a = export_args(Path::new("a.mp4"), Path::new("m.wav"), None, &Export { lang3: "tel".into(), src3: "hin".into(), keep_original: true, subs: None }, Path::new("o.mp4"));
        let i = a.iter().position(|x| x == "-c:v").unwrap();
        assert_eq!(a[i + 1], "copy");
        assert_eq!(a.last().unwrap(), "o.mp4");
    }
}
