//! Recognises a song that was added before, also when it is only a part of it or the sound of a video.
use crate::audio;
use rustfft::{num_complex::Complex, FftPlanner};
use std::{collections::HashMap, fs, path::Path};

const SR: u32 = 5512;
const N: usize = 2048;
const HOP: usize = 64;
/// Seconds between two marks.
pub const STEP: f64 = HOP as f64 / SR as f64;

/// One 32-bit mark per 12 ms: does the difference between two neighbouring tones go up or down?
pub fn marks(x: &[f32], sr: u32) -> Vec<u32> {
    let x = audio::resample(x, sr, SR);
    let fft = FftPlanner::new().plan_fft_forward(N);
    let win: Vec<f32> = (0..N).map(|i| 0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / N as f32).cos()).collect();
    let edge: Vec<usize> = (0..=33).map(|b| (300.0 * (2000.0f32 / 300.0).powf(b as f32 / 33.0) / SR as f32 * N as f32).round() as usize).collect();
    let (mut out, mut last, mut buf) = (vec![], [0f32; 33], vec![Complex::new(0f32, 0.0); N]);
    let mut i = 0;
    while i + N <= x.len() {
        for k in 0..N {
            buf[k] = Complex::new(x[i + k] * win[k], 0.0);
        }
        fft.process(&mut buf);
        let mut e = [0f32; 33];
        for b in 0..33 {
            e[b] = buf[edge[b]..edge[b + 1].max(edge[b] + 1)].iter().map(|c| c.norm_sqr()).sum();
        }
        let mut m = 0u32;
        for b in 0..32 {
            m |= (((e[b] - e[b + 1]) - (last[b] - last[b + 1]) > 0.0) as u32) << b;
        }
        out.push(m);
        last = e;
        i += HOP;
    }
    out
}

/// Where `part` starts inside `whole`, in seconds. Below zero when `part` begins earlier.
pub fn find(part: &[u32], whole: &[u32]) -> Option<f64> {
    if part.len() < 250 || whole.len() < 250 {
        return None;
    }
    let mut at: HashMap<u32, Vec<i32>> = HashMap::new();
    for (i, m) in whole.iter().enumerate() {
        if (4..=28).contains(&m.count_ones()) {
            at.entry(*m).or_default().push(i as i32);
        }
    }
    let mut votes: HashMap<i32, u32> = HashMap::new();
    for (i, m) in part.iter().enumerate() {
        // The mark itself, and the marks that differ in one place.
        for f in 0..33 {
            let k = if f == 32 { *m } else { m ^ (1 << f) };
            for w in at.get(&k).map(|v| &v[..v.len().min(60)]).unwrap_or(&[]) {
                *votes.entry(w - i as i32).or_default() += 1;
            }
        }
    }
    let mut top: Vec<(i32, u32)> = votes.into_iter().collect();
    top.sort_by_key(|v| std::cmp::Reverse(v.1));
    let mut best = (1.0f64, 0i32);
    for (o, _) in top.into_iter().take(12) {
        for o in o - 2..=o + 2 {
            let (a, b) = (0.max(-o) as usize, (part.len() as i32).min(whole.len() as i32 - o));
            if b - (a as i32) < 250 {
                continue;
            }
            let n = b as usize - a;
            let bad: u32 = (a..b as usize).map(|i| (part[i] ^ whole[(i as i32 + o) as usize]).count_ones()).sum();
            let rate = bad as f64 / (n * 32) as f64;
            if rate < best.0 {
                best = (rate, o);
            }
        }
    }
    (best.0 < 0.34).then_some(best.1 as f64 * STEP)
}

pub fn save(path: &Path, m: &[u32]) {
    let _ = fs::write(path, m.iter().flat_map(|v| v.to_le_bytes()).collect::<Vec<u8>>());
}
pub fn load(path: &Path) -> Option<Vec<u32>> {
    Some(fs::read(path).ok()?.chunks_exact(4).map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A made-up tune: every quarter second three other tones.
    fn tune(seed: u32, secs: usize) -> Vec<f32> {
        let sr = 11025usize;
        let mut s = seed;
        let mut r = move || { s = s.wrapping_mul(1664525).wrapping_add(1013904223); (s >> 16) as f32 / 65536.0 };
        let mut x = vec![0f32; secs * sr];
        for c in x.chunks_mut(sr / 4) {
            for _ in 0..3 {
                let f = 300.0 * (6.0f32).powf(r());
                c.iter_mut().enumerate().for_each(|(i, v)| *v += (i as f32 * f * 6.2832 / sr as f32).sin() * (-(i as f32) / 2000.0).exp());
            }
        }
        x
    }

    #[test]
    fn finds_a_part_and_refuses_another_song() {
        let song = tune(7, 40);
        // From second 12, softer, with some noise.
        let part: Vec<f32> = song[12 * 11025..26 * 11025].iter().enumerate().map(|(i, v)| v * 0.4 + ((i * 7919 % 1000) as f32 / 1000.0 - 0.5) * 0.05).collect();
        let (w, p) = (marks(&song, 11025), marks(&part, 11025));
        let at = find(&p, &w).expect("same song");
        assert!((at - 12.0).abs() < 0.05, "{at}");
        assert!(find(&marks(&tune(99, 20), 11025), &w).is_none());
    }
}
