//! 16-bit WAV files, read and written a piece at a time so a feature film never has to fit in memory.
use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Result, Seek, SeekFrom, Write};
use std::path::Path;

pub struct Reader { f: BufReader<File>, data: u64, pub rate: u32, pub channels: usize, pub frames: u64 }

impl Reader {
    pub fn open(p: &Path) -> Result<Self> {
        let bad = |m: &str| std::io::Error::new(std::io::ErrorKind::InvalidData, format!("{}: {m}", p.display()));
        let mut f = BufReader::with_capacity(1 << 18, File::open(p)?);
        let mut h = [0u8; 12];
        f.read_exact(&mut h)?;
        if &h[..4] != b"RIFF" || &h[8..] != b"WAVE" { return Err(bad("not a WAV file")); }
        let (mut rate, mut channels) = (0, 0);
        loop {
            let mut c = [0u8; 8];
            f.read_exact(&mut c)?;
            let len = u32::from_le_bytes([c[4], c[5], c[6], c[7]]) as u64;
            if &c[..4] == b"fmt " {
                let mut b = vec![0u8; len as usize];
                f.read_exact(&mut b)?;
                channels = u16::from_le_bytes([b[2], b[3]]) as usize;
                rate = u32::from_le_bytes([b[4], b[5], b[6], b[7]]);
                if u16::from_le_bytes([b[14], b[15]]) != 16 { return Err(bad("only 16-bit audio is supported here")); }
            } else if &c[..4] == b"data" {
                if channels == 0 { return Err(bad("no format information")); }
                let data = f.stream_position()?;
                let left = f.get_ref().metadata()?.len().saturating_sub(data);
                return Ok(Self { f, data, rate, channels, frames: len.min(left) / (2 * channels as u64) });
            } else {
                f.seek_relative((len + (len & 1)) as i64)?;
            }
        }
    }
    /// Interleaved samples from `at`, silence past the end.
    pub fn read(&mut self, at: u64, n: usize) -> Result<Vec<f32>> {
        let mut out = vec![0f32; n * self.channels];
        if at < self.frames {
            let have = ((self.frames - at) as usize).min(n) * self.channels;
            self.f.seek(SeekFrom::Start(self.data + at * 2 * self.channels as u64))?;
            let mut b = vec![0u8; have * 2];
            self.f.read_exact(&mut b)?;
            for (o, s) in out.iter_mut().zip(b.chunks_exact(2)) { *o = i16::from_le_bytes([s[0], s[1]]) as f32 / 32768.0; }
        }
        Ok(out)
    }
    pub fn mono(&mut self, at: u64, n: usize) -> Result<Vec<f32>> {
        let c = self.channels;
        Ok(self.read(at, n)?.chunks_exact(c).map(|f| f.iter().sum::<f32>() / c as f32).collect())
    }
}

pub struct Writer { f: BufWriter<File>, bytes: u32 }

impl Writer {
    pub fn create(p: &Path, rate: u32, channels: u16) -> Result<Self> {
        let mut f = BufWriter::with_capacity(1 << 18, File::create(p)?);
        f.write_all(b"RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0")?;
        f.write_all(&channels.to_le_bytes())?;
        f.write_all(&rate.to_le_bytes())?;
        f.write_all(&(rate * channels as u32 * 2).to_le_bytes())?;
        f.write_all(&(channels * 2).to_le_bytes())?;
        f.write_all(b"\x10\0data\0\0\0\0")?;
        Ok(Self { f, bytes: 0 })
    }
    pub fn write(&mut self, s: &[f32]) -> Result<()> {
        for x in s { self.f.write_all(&((x.clamp(-1.0, 1.0) * 32767.0).round() as i16).to_le_bytes())?; }
        self.bytes += s.len() as u32 * 2;
        Ok(())
    }
    pub fn finish(mut self) -> Result<()> {
        self.f.flush()?;
        let f = self.f.get_mut();
        f.seek(SeekFrom::Start(4))?;
        f.write_all(&(36 + self.bytes).to_le_bytes())?;
        f.seek(SeekFrom::Start(40))?;
        f.write_all(&self.bytes.to_le_bytes())
    }
}

pub fn rms(x: &[f32]) -> f32 { if x.is_empty() { 0.0 } else { (x.iter().map(|v| (v * v) as f64).sum::<f64>() / x.len() as f64).sqrt() as f32 } }

/// Windowed-sinc sample rate conversion for one short clip.
pub fn resample(x: &[f32], from: u32, to: u32) -> Vec<f32> {
    if from == to || x.is_empty() { return x.to_vec(); }
    let (step, cut) = (from as f64 / to as f64, (to as f64 / from as f64).min(1.0) * 0.96);
    let half = (16.0 / cut).ceil();
    (0..(x.len() as f64 / step) as usize).map(|i| {
        let c = i as f64 * step;
        let (a, b) = ((c - half).ceil().max(0.0) as usize, ((c + half) as usize).min(x.len() - 1));
        (a..=b).map(|j| {
            let d = j as f64 - c;
            let w = 0.5 + 0.5 * (std::f64::consts::PI * d / half).cos();
            let t = std::f64::consts::PI * d * cut;
            x[j] as f64 * w * cut * if t.abs() < 1e-9 { 1.0 } else { t.sin() / t }
        }).sum::<f64>() as f32
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn round_trip_and_reading_past_the_end() {
        let p = std::env::temp_dir().join(format!("svara-wav-{}.wav", std::process::id()));
        let mut w = Writer::create(&p, 44100, 2).unwrap();
        w.write(&[0.5, -0.5, 0.25, -0.25]).unwrap();
        w.finish().unwrap();
        let mut r = Reader::open(&p).unwrap();
        assert_eq!((r.frames, r.rate, r.channels), (2, 44100, 2));
        let x = r.read(1, 3).unwrap();
        assert!((x[0] - 0.25).abs() < 1e-3 && x[2..].iter().all(|v| *v == 0.0));
        std::fs::remove_file(p).unwrap();
    }
    #[test]
    fn resampling_keeps_pitch_and_level() {
        let tone = |rate: u32| (0..rate).map(|i| (i as f32 * 440.0 * std::f32::consts::TAU / rate as f32).sin() * 0.5).collect::<Vec<_>>();
        let y = resample(&tone(22050), 22050, 44100);
        let want = tone(44100);
        let err = y[2000..40000].iter().zip(&want[2000..40000]).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
        assert!(y.len() == 44100 && err < 0.01, "{} {err}", y.len());
    }
}
