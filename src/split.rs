//! Takes the music away and keeps the voice.
use crate::engine;
use anyhow::Result;
use ort::value::Tensor;
use rustfft::{num_complex::Complex, FftPlanner};
use std::path::Path;

const N: usize = 7680;
const HOP: usize = 1024;
const F: usize = 3072;
const T: usize = 256;
type C = Complex<f32>;

/// `x` is stereo at 44.1 kHz. Gives back the voice in mono.
pub fn vocals(model: &Path, gpu: bool, x: &[Vec<f32>; 2], progress: &mut dyn FnMut(f32) -> Result<()>) -> Result<Vec<f32>> {
    let mut session = engine::session(model, gpu)?;
    let seg = HOP * (T - 1);
    let (trim, len) = (N / 2, x[0].len());
    let gen = seg - 2 * trim;
    let mut pl = FftPlanner::new();
    let (fwd, inv) = (pl.plan_fft_forward(N), pl.plan_fft_inverse(N));
    let win: Vec<f32> = (0..N).map(|i| 0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / N as f32).cos()).collect();
    let mut norm = vec![0f32; seg + N];
    for t in 0..T {
        for k in 0..N {
            norm[t * HOP + k] += win[k] * win[k];
        }
    }
    let chunks = len.div_ceil(gen);
    let mut out = vec![0f32; len];
    let mut buf = vec![C::new(0.0, 0.0); N];
    for c in 0..chunks {
        progress(c as f32 / chunks as f32)?;
        let mut input = vec![0f32; 4 * F * T];
        for ch in 0..2 {
            // One stretch of sound with room on both sides, mirrored at the ends.
            let at = |i: isize| -> f32 {
                let i = if i < 0 { -i } else if i >= seg as isize { 2 * (seg as isize - 1) - i } else { i };
                let j = (c * gen) as isize + i - trim as isize;
                if j < 0 || j as usize >= len { 0.0 } else { x[ch][j as usize] }
            };
            for t in 0..T {
                for k in 0..N {
                    buf[k] = C::new(at((t * HOP + k) as isize - (N / 2) as isize) * win[k], 0.0);
                }
                fwd.process(&mut buf);
                for f in 3..F {
                    input[(ch * 2 * F + f) * T + t] = buf[f].re;
                    input[((ch * 2 + 1) * F + f) * T + t] = buf[f].im;
                }
            }
        }
        let tensor = Tensor::from_array(([1usize, 4, F, T], input))?;
        let res = session.run(ort::inputs![tensor])?;
        let (_, y) = res[0].try_extract_tensor::<f32>()?;
        for ch in 0..2 {
            let mut wave = vec![0f32; seg + N];
            for t in 0..T {
                buf.fill(C::new(0.0, 0.0));
                for f in 0..F {
                    let v = C::new(y[(ch * 2 * F + f) * T + t], if f == 0 { 0.0 } else { y[((ch * 2 + 1) * F + f) * T + t] });
                    buf[f] = v;
                    if f > 0 {
                        buf[N - f] = v.conj();
                    }
                }
                inv.process(&mut buf);
                for k in 0..N {
                    wave[t * HOP + k] += buf[k].re / N as f32 * win[k];
                }
            }
            for i in 0..gen.min(len - c * gen) {
                let j = i + trim + N / 2;
                out[c * gen + i] += wave[j] / norm[j].max(1e-6) * 0.5;
            }
        }
    }
    progress(1.0)?;
    Ok(out)
}
