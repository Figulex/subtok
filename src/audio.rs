//! Reading songs, changing sample rates, small WAV files and the waveform picture.
use anyhow::{anyhow, bail, Context, Result};
use std::{fs, io::Write, path::Path};
use symphonia::core::{
    codecs::audio::AudioDecoderOptions,
    errors::Error as SErr,
    formats::{probe::Hint, TrackType},
    io::MediaSourceStream,
    meta::StandardTag,
};

pub struct Audio {
    pub ch: [Vec<f32>; 2],
    pub sr: u32,
}
#[derive(Default, Clone)]
pub struct Tags {
    pub title: String,
    pub artist: String,
}

impl Audio {
    pub fn mono(&self) -> Vec<f32> {
        self.ch[0].iter().zip(&self.ch[1]).map(|(a, b)| (a + b) * 0.5).collect()
    }
    pub fn secs(&self) -> f64 {
        self.ch[0].len() as f64 / self.sr as f64
    }
    pub fn resampled(self, to: u32) -> Audio {
        if self.sr == to {
            return self;
        }
        let [a, b] = &self.ch;
        Audio { ch: [resample(a, self.sr, to), resample(b, self.sr, to)], sr: to }
    }
}

pub fn decode(path: &Path) -> Result<(Audio, Tags)> {
    let mut hint = Hint::new();
    if let Some(e) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(e);
    }
    let mss = MediaSourceStream::new(Box::new(fs::File::open(path)?), Default::default());
    let mut format = symphonia::default::get_probe()
        .probe(&hint, mss, Default::default(), Default::default())
        .map_err(|_| anyhow!("I can't read this kind of file. Try MP3, WAV, FLAC, M4A, OGG or MP4."))?;
    let mut tags = Tags::default();
    read_tags(&mut format, &mut tags);
    let track = format.default_track(TrackType::Audio).ok_or_else(|| anyhow!("There is no sound in this file."))?;
    let id = track.id;
    let params = track.codec_params.as_ref().and_then(|p| p.audio()).ok_or_else(|| anyhow!("There is no sound in this file."))?;
    let mut dec = symphonia::default::get_codecs()
        .make_audio_decoder(params, &AudioDecoderOptions::default())
        .map_err(|_| anyhow!("I can't read the sound format in this file. Try converting it to MP3 first."))?;
    let (mut l, mut r, mut sr, mut buf) = (vec![], vec![], 0u32, Vec::<f32>::new());
    loop {
        let packet = match format.next_packet() {
            Ok(Some(p)) => p,
            Ok(None) | Err(SErr::ResetRequired) => break,
            // A cut-off download: keep what was read.
            Err(_) if !l.is_empty() => break,
            Err(e) => return Err(e).context("The file is damaged"),
        };
        if packet.track_id != id {
            continue;
        }
        let Ok(b) = dec.decode(&packet) else { continue };
        let n = b.spec().channels().count().max(1);
        sr = b.spec().rate();
        buf.resize(b.samples_interleaved(), 0.0);
        b.copy_to_slice_interleaved(&mut buf);
        for f in buf.chunks_exact(n) {
            l.push(f[0]);
            r.push(if n > 1 { f[1] } else { f[0] });
        }
    }
    read_tags(&mut format, &mut tags);
    if l.is_empty() || sr == 0 {
        bail!("There is no sound in this file.");
    }
    for v in l.iter_mut().chain(r.iter_mut()) {
        if !v.is_finite() {
            *v = 0.0;
        }
    }
    Ok((Audio { ch: [l, r], sr }, tags))
}

fn read_tags(format: &mut Box<dyn symphonia::core::formats::FormatReader + '_>, out: &mut Tags) {
    let mut md = format.metadata();
    if let Some(rev) = md.skip_to_latest() {
        for t in rev.media.tags.iter().chain(rev.per_track.iter().flat_map(|p| p.metadata.tags.iter())) {
            match &t.std {
                Some(StandardTag::TrackTitle(s)) if out.title.is_empty() => out.title = s.trim().to_string(),
                Some(StandardTag::Artist(s)) if out.artist.is_empty() => out.artist = s.trim().to_string(),
                _ => {}
            }
        }
    }
}

/// Windowed-sinc sample rate conversion.
pub fn resample(x: &[f32], from: u32, to: u32) -> Vec<f32> {
    if from == to || x.is_empty() {
        return x.to_vec();
    }
    let ratio = to as f64 / from as f64;
    let cut = ratio.min(1.0) * 0.96;
    let half = (24.0 / cut).ceil() as isize;
    const PH: usize = 512;
    let w = (2 * half + 1) as usize;
    let mut table = vec![0f32; (PH + 1) * w];
    for p in 0..=PH {
        let frac = p as f64 / PH as f64;
        let mut sum = 0.0;
        for k in 0..w {
            let d = k as f64 - half as f64 - frac;
            let s = if d.abs() < 1e-9 { cut } else { (std::f64::consts::PI * d * cut).sin() / (std::f64::consts::PI * d) };
            let u = (d / (half as f64 + 1.0)).clamp(-1.0, 1.0);
            let win = 0.42 + 0.5 * (std::f64::consts::PI * u).cos() + 0.08 * (2.0 * std::f64::consts::PI * u).cos();
            table[p * w + k] = (s * win) as f32;
            sum += s * win;
        }
        for k in 0..w {
            table[p * w + k] /= sum as f32;
        }
    }
    let n = (x.len() as f64 * ratio).round() as usize;
    (0..n)
        .map(|i| {
            let pos = i as f64 / ratio;
            let base = pos.floor();
            let row = (((pos - base) * PH as f64).round() as usize) * w;
            let start = base as isize - half;
            let mut acc = 0f32;
            if start >= 0 && start as usize + w <= x.len() {
                for (a, b) in x[start as usize..start as usize + w].iter().zip(&table[row..row + w]) {
                    acc += a * b;
                }
            } else {
                for k in 0..w {
                    let j = start + k as isize;
                    if j >= 0 && (j as usize) < x.len() {
                        acc += x[j as usize] * table[row + k];
                    }
                }
            }
            acc
        })
        .collect()
}

pub fn write_wav(path: &Path, x: &[f32], sr: u32) -> Result<()> {
    let mut b = Vec::with_capacity(44 + x.len() * 2);
    let n = (x.len() * 2) as u32;
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + n).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&sr.to_le_bytes());
    b.extend_from_slice(&(sr * 2).to_le_bytes());
    b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&n.to_le_bytes());
    for v in x {
        b.extend_from_slice(&((v.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
    }
    fs::File::create(path)?.write_all(&b)?;
    Ok(())
}
/// Reads back the files written by `write_wav`.
pub fn read_wav(path: &Path) -> Result<Vec<f32>> {
    let b = fs::read(path)?;
    if b.len() < 44 {
        bail!("short wav");
    }
    Ok(b[44..].chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / 32767.0).collect())
}

/// Loudest point per slice, 100 slices a second, 0 to 255.
pub fn peaks(x: &[f32], sr: u32) -> Vec<u8> {
    let step = (sr / 100).max(1) as usize;
    let p: Vec<f32> = x.chunks(step).map(|c| c.iter().fold(0f32, |m, v| m.max(v.abs()))).collect();
    let top = p.iter().cloned().fold(0.01, f32::max);
    p.iter().map(|v| (v / top * 255.0) as u8).collect()
}
/// Loudness (RMS) per 10 ms.
pub fn loudness(x: &[f32], sr: u32) -> Vec<f32> {
    let step = (sr / 100).max(1) as usize;
    let r: Vec<f32> = x.chunks(step).map(|c| (c.iter().map(|v| v * v).sum::<f32>() / c.len() as f32).sqrt()).collect();
    (0..r.len()).map(|i| { let (a, b) = (i.saturating_sub(1), (i + 2).min(r.len())); r[a..b].iter().sum::<f32>() / (b - a) as f32 }).collect()
}
