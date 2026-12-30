//! Finds the BPM and where the beats fall.
use rustfft::{num_complex::Complex, FftPlanner};

const HOP: usize = 256;
const N: usize = 1024;

/// How strongly something new starts, per 256 samples.
pub fn onsets(x: &[f32], sr: u32) -> (Vec<f32>, f64) {
    let fft = FftPlanner::new().plan_fft_forward(N);
    let win: Vec<f32> = (0..N).map(|i| 0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / N as f32).cos()).collect();
    // About 40 bands, spaced like hearing.
    let mel = |f: f32| 2595.0 * (1.0 + f / 700.0).log10();
    let top = mel(sr as f32 / 2.0);
    let band: Vec<usize> = (0..=N / 2).map(|k| ((mel(k as f32 * sr as f32 / N as f32) / top) * 39.99) as usize).collect();
    let (mut prev, mut out, mut buf) = (vec![0f32; 40], vec![], vec![Complex::new(0f32, 0.0); N]);
    let mut i = 0;
    while i + N <= x.len() {
        for k in 0..N {
            buf[k] = Complex::new(x[i + k] * win[k], 0.0);
        }
        fft.process(&mut buf);
        let mut b = vec![0f32; 40];
        for k in 1..=N / 2 {
            b[band[k]] += buf[k].norm_sqr();
        }
        let mut flux = 0.0;
        for k in 0..40 {
            b[k] = (1.0 + 100.0 * b[k]).ln();
            flux += (b[k] - prev[k]).max(0.0);
        }
        out.push(if i == 0 { 0.0 } else { flux });
        prev = b;
        i += HOP;
    }
    let rate = sr as f64 / HOP as f64;
    // Take away the local average, so quiet and loud parts count the same.
    let w = (rate * 0.5) as usize;
    let mut sum = vec![0f64; out.len() + 1];
    for (k, v) in out.iter().enumerate() {
        sum[k + 1] = sum[k] + *v as f64;
    }
    let o: Vec<f32> = (0..out.len())
        .map(|k| {
            let (a, b) = (k.saturating_sub(w), (k + w).min(out.len()));
            (out[k] - ((sum[b] - sum[a]) / (b - a) as f64) as f32).max(0.0)
        })
        .collect();
    let m = (o.iter().map(|v| (v * v) as f64).sum::<f64>() / o.len().max(1) as f64).sqrt().max(1e-9) as f32;
    (o.iter().map(|v| (v / m).min(5.0)).collect(), rate)
}

/// How well a steady pulse at `bpm` fits, and where its first beat falls.
fn pulse(o: &[f32], rate: f64, bpm: f64) -> (f64, f64) {
    let f = bpm / 60.0;
    let (mut re, mut im) = (0.0, 0.0);
    let step = -2.0 * std::f64::consts::PI * f / rate;
    for (i, v) in o.iter().enumerate() {
        let a = step * i as f64;
        re += *v as f64 * a.cos();
        im += *v as f64 * a.sin();
    }
    let phase = (-im.atan2(re) / (2.0 * std::f64::consts::PI)).rem_euclid(1.0);
    ((re * re + im * im).sqrt() / o.len().max(1) as f64, phase / f)
}

/// Fits the beat position for a BPM. Tries both halves of the beat and keeps the stronger one.
pub fn offset_for(o: &[f32], rate: f64, bpm: f64) -> f64 {
    let per = 60.0 / bpm;
    let score = |off: f64| {
        let (mut t, mut s, mut n) = (off, 0.0, 0);
        while ((t * rate) as usize) < o.len() {
            let i = (t * rate).round() as usize;
            for d in -1i64..=1 {
                let j = i as i64 + d;
                if j >= 0 && (j as usize) < o.len() {
                    s += o[j as usize] as f64 * if d == 0 { 1.0 } else { 0.5 };
                }
            }
            t += per;
            n += 1;
        }
        s / n.max(1) as f64
    };
    let steps = 48;
    let best = (0..steps).map(|k| k as f64 * per / steps as f64).max_by(|a, b| score(*a).total_cmp(&score(*b))).unwrap_or(0.0);
    // The analysis window looks ahead by about half its length.
    (best + N as f64 / 2.0 / (rate * HOP as f64) * 0.5).rem_euclid(per)
}

pub struct Beat {
    pub bpm: f64,
    pub offset: f64,
}
pub fn find(x: &[f32], sr: u32) -> Beat {
    let (o, rate) = onsets(x, sr);
    if o.len() < (rate * 3.0) as usize {
        return Beat { bpm: 120.0, offset: 0.0 };
    }
    let maxlag = (rate * 4.2) as usize;
    let ac: Vec<f64> = (0..maxlag.min(o.len() - 1)).map(|l| o.iter().zip(&o[l..]).map(|(a, b)| (a * b) as f64).sum::<f64>() / (o.len() - l) as f64).collect();
    let mean = ac.iter().skip(8).sum::<f64>() / ac.len().saturating_sub(8).max(1) as f64;
    let at = |lag: f64| {
        let i = lag as usize;
        if i + 1 >= ac.len() { 0.0 } else { (ac[i] * (1.0 - lag.fract()) + ac[i + 1] * lag.fract() - mean) / ac[0].max(1e-9) }
    };
    let near = |lag: f64| (-2..=2).map(|d| at(lag + d as f64 * 0.5)).fold(f64::MIN, f64::max);
    let mut best = (f64::MIN, 120.0);
    let mut b = 60.0;
    while b <= 190.0 {
        let lag = rate * 60.0 / b;
        // One beat, two beats and a whole bar should all repeat.
        let s = near(lag) + 0.8 * near(lag * 2.0) + 0.6 * near(lag * 4.0) + 0.3 * near(lag * 3.0) + 0.25 * near(lag * 0.5);
        let pr = (-0.5 * ((b / 115.0f64).log2() / 0.75).powi(2)).exp();
        if s * pr > best.0 {
            best = (s * pr, b);
        }
        b += 0.25;
    }
    let (rough, mut fine) = (best.1, (f64::MIN, best.1));
    let mut b = rough * 0.975;
    while b <= rough * 1.025 {
        let s = pulse(&o, rate, b).0 + 0.6 * pulse(&o, rate, b * 2.0).0 + 0.4 * pulse(&o, rate, b * 4.0).0;
        if s > fine.0 {
            fine = (s, b);
        }
        b += 0.02;
    }
    let mut bpm = fine.1;
    if (bpm - bpm.round()).abs() < 0.12 {
        bpm = bpm.round();
    }
    let bpm = (bpm * 100.0).round() / 100.0;
    Beat { bpm, offset: offset_for(&o, rate, bpm) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_bpm_of_clicks() {
        for bpm in [90.0, 107.0, 128.0] {
            let sr = 22050u32;
            let mut x = vec![0f32; sr as usize * 20];
            let mut t = 0.25;
            while t < 19.5 {
                let a = (t * sr as f64) as usize;
                for k in 0..900 {
                    x[a + k] += (k as f32 * 0.5).sin() * (-(k as f32) / 180.0).exp();
                }
                t += 60.0 / bpm;
            }
            let b = find(&x, sr);
            assert!((b.bpm - bpm).abs() < 0.3, "{bpm} became {}", b.bpm);
        }
    }
}
