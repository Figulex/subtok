//! Puts every word on the moment it is sung.
use crate::{engine, lyrics::Line, whisper::{key, Heard}};
use anyhow::{bail, Result};
use ort::value::Tensor;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, path::Path};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Word {
    pub t: String,
    pub s: f64,
    pub e: f64,
    #[serde(default)]
    pub bad: bool,
    #[serde(default)]
    pub nl: bool,
}
/// A word that still needs its time. `lo` and `hi` say where to look.
#[derive(Clone, Debug)]
pub struct Plan {
    pub t: String,
    pub nl: bool,
    pub lo: f64,
    pub hi: f64,
    /// How sure we are of the word itself, 0 to 1.
    pub p: f32,
    pub guess: Option<(f64, f64)>,
}

pub fn from_heard(h: &[Heard]) -> Vec<Plan> {
    h.iter().map(|w| Plan { t: w.t.clone(), nl: w.nl, lo: w.s - 1.6, hi: w.e + 1.6, p: w.p, guess: Some((w.s, w.e)) }).collect()
}

/// How alike two words are, 0 to 1.
fn alike(a: &str, b: &str) -> f32 {
    if a == b {
        return 1.0;
    }
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for i in 1..=a.len() {
        let mut d = row[0];
        row[0] = i;
        for j in 1..=b.len() {
            let v = (d + (a[i - 1] != b[j - 1]) as usize).min(row[j] + 1).min(row[j - 1] + 1);
            d = row[j];
            row[j] = v;
        }
    }
    1.0 - row[b.len()] as f32 / a.len().max(b.len()).max(1) as f32
}

/// Finds which part of the lyrics is in this sound, and where. None when the lyrics are of another song.
/// `whole` means the sound is as long as the song the lyrics are from.
pub fn fit(lines: &[Line], heard: &[Heard], dur: f64, whole: bool) -> Option<Vec<Plan>> {
    struct L { t: String, k: String, nl: bool, at: Option<f64> }
    let ly: Vec<L> = lines.iter().flat_map(|l| l.words.iter().enumerate().map(move |(i, w)| L { t: w.clone(), k: key(w), nl: i == 0, at: if i == 0 { l.at } else { None } })).collect();
    if ly.is_empty() {
        return None;
    }
    let hk: Vec<String> = heard.iter().map(|h| key(&h.t)).collect();
    let (n, m) = (ly.len(), hk.len());
    // Best local match between both word lists.
    let mut sc = vec![0f32; (n + 1) * (m + 1)];
    let mut from = vec![0u8; (n + 1) * (m + 1)];
    let w = m + 1;
    let mut best = (0f32, 0, 0);
    for i in 1..=n {
        for j in 1..=m {
            let a = alike(&ly[i - 1].k, &hk[j - 1]);
            let d = sc[(i - 1) * w + j - 1] + if a >= 0.55 { 2.0 * a } else { -0.7 };
            let (u, l) = (sc[(i - 1) * w + j] - 0.5, sc[i * w + j - 1] - 0.5);
            let v = d.max(u).max(l).max(0.0);
            sc[i * w + j] = v;
            from[i * w + j] = if v == 0.0 { 0 } else if v == d { 1 } else if v == u { 2 } else { 3 };
            if v > best.0 {
                best = (v, i, j);
            }
        }
    }
    let mut pair: Vec<Option<usize>> = vec![None; n];
    let (mut i, mut j, mut hits) = (best.1, best.2, 0);
    while i > 0 && j > 0 && from[i * w + j] != 0 {
        match from[i * w + j] {
            1 => {
                if alike(&ly[i - 1].k, &hk[j - 1]) >= 0.55 {
                    pair[i - 1] = Some(j - 1);
                    hits += 1;
                }
                i -= 1;
                j -= 1;
            }
            2 => i -= 1,
            _ => j -= 1,
        }
    }
    let need = (m.min(n) as f32 * 0.22).max(2.0).min(m as f32) as usize;
    if hits < need || hits == 0 {
        // Nothing usable was heard, but timed lyrics of the same length still tell where the lines are.
        if whole && ly.iter().any(|l| l.at.is_some()) && (m < 8 || hits * 5 >= m) {
            let mut out = vec![];
            let ats: Vec<f64> = lines.iter().map(|l| l.at.unwrap_or(f64::NAN)).collect();
            for (k, l) in lines.iter().enumerate() {
                let a = if ats[k].is_nan() { continue } else { ats[k] };
                let z = ats[k + 1..].iter().find(|v| !v.is_nan()).copied().unwrap_or(dur).min(a + 12.0);
                for (q, t) in l.words.iter().enumerate() {
                    let s = a + (z - a) * 0.8 * q as f64 / l.words.len() as f64;
                    out.push(Plan { t: t.clone(), nl: q == 0, lo: a - 0.8, hi: z + 0.8, p: 0.3, guess: Some((s, s + 0.3)) });
                }
            }
            return Some(out);
        }
        return None;
    }
    let (a0, z0) = (pair.iter().position(|p| p.is_some())?, pair.iter().rposition(|p| p.is_some())?);
    let (mut a, mut z) = (a0, z0);
    if whole {
        (a, z) = (0, n - 1);
    } else {
        // Words were heard before the first match or after the last one: take that many more from the lyrics.
        let before = pair[a0].unwrap();
        a = a.saturating_sub(before);
        z = (z + (m - 1 - pair[z0].unwrap())).min(n - 1);
        // Finish a line that is nearly complete.
        for _ in 0..2 {
            if !ly[a].nl && a > 0 { a -= 1; }
            if z + 1 < n && !ly[z + 1].nl { z += 1; }
        }
    }
    let mut out: Vec<Plan> = (a..=z)
        .map(|i| {
            let l = &ly[i];
            match pair[i] {
                Some(j) => {
                    let h = &heard[j];
                    Plan { t: l.t.clone(), nl: l.nl || i == a, lo: h.s - 1.6, hi: h.e + 1.6, p: 0.6 + 0.4 * alike(&l.k, &hk[j]), guess: Some((h.s, h.e)) }
                }
                None => Plan { t: l.t.clone(), nl: l.nl || i == a, lo: 0.0, hi: dur, p: 0.45, guess: None },
            }
        })
        .collect();
    out[0].nl = true;
    Some(out)
}

pub struct Model {
    vocab: HashMap<char, usize>,
    session: ort::session::Session,
}
const BLANK: usize = 0;
const SPACE: usize = 4;
const FPS: f64 = 50.0;

impl Model {
    pub fn load(model: &Path, tokens: &Path) -> Result<Model> {
        let mut vocab = HashMap::new();
        for l in std::fs::read_to_string(tokens)?.lines() {
            if let Some((k, i)) = l.rsplit_once(' ') {
                let mut c = k.chars();
                if let (Some(a), None, Ok(i)) = (c.next(), c.next(), i.parse()) {
                    vocab.insert(a, i);
                }
            }
        }
        Ok(Model { vocab, session: engine::session(model, false)? })
    }

    fn letters(&self, w: &str) -> Vec<usize> {
        w.to_lowercase().chars().filter(|c| c.is_alphanumeric() || *c == '\'').filter_map(|c| self.vocab.get(&c).copied()).collect()
    }

    /// Scores of the needed letters, 50 times a second.
    fn listen(&mut self, x: &[f32], cols: &[usize], on: &mut dyn FnMut(f32) -> Result<()>) -> Result<Vec<Vec<f32>>> {
        const SR: usize = 16000;
        let (core, side) = (16 * SR, 3 * SR);
        let total = (x.len() as f64 / SR as f64 * FPS) as usize;
        let mut out: Vec<Vec<f32>> = Vec::with_capacity(total);
        let mut c = 0;
        while out.len() < total {
            on((c * core) as f32 / x.len() as f32)?;
            let (a, b) = ((c * core).saturating_sub(side), ((c + 1) * core + side).min(x.len()));
            let mut part = x[a..b].to_vec();
            part.resize(part.len().max(SR), 0.0);
            let n = part.len();
            let res = self.session.run(ort::inputs![Tensor::from_array(([1usize, n], part))?])?;
            let (shape, y) = res[0].try_extract_tensor::<f32>()?;
            let (t, v) = (shape[1] as usize, shape[2] as usize);
            let skip = (c * core - a) / 320;
            let want = (core / 320).min(total - out.len());
            for i in 0..want {
                let i = (skip + i).min(t - 1);
                let row = &y[i * v..(i + 1) * v];
                let top = row.iter().cloned().fold(f32::MIN, f32::max);
                let sum = top + row.iter().map(|q| (q - top).exp()).sum::<f32>().ln();
                out.push(cols.iter().map(|k| (row[*k] - sum).max(-16.0)).collect());
            }
            c += 1;
        }
        Ok(out)
    }

    /// Gives every planned word a start and an end. `loud` is the loudness of the voice per 10 ms.
    pub fn time(&mut self, x: &[f32], plan: &[Plan], loud: &[f32], on: &mut dyn FnMut(f32) -> Result<()>) -> Result<Vec<Word>> {
        if plan.is_empty() {
            return Ok(vec![]);
        }
        let dur = x.len() as f64 / 16000.0;
        let spelled: Vec<Vec<usize>> = plan.iter().map(|p| self.letters(&p.t)).collect();
        let mut cols = vec![BLANK, SPACE];
        for c in spelled.iter().flatten() {
            if !cols.contains(c) {
                cols.push(*c);
            }
        }
        let lp = self.listen(x, &cols, on)?;
        let col = |c: usize| cols.iter().position(|k| *k == c).unwrap();
        // One entry per letter: which column, which word, first of its word.
        let mut st: Vec<(usize, usize, bool)> = vec![];
        for (w, s) in spelled.iter().enumerate() {
            for (k, c) in s.iter().enumerate() {
                st.push((col(*c), w, k == 0));
            }
        }
        let mut spans = vec![None; plan.len()];
        if !st.is_empty() {
            let mut lo: Vec<f64> = plan.iter().map(|p| p.lo).collect();
            let mut hi: Vec<f64> = plan.iter().map(|p| p.hi).collect();
            for i in 1..lo.len() {
                lo[i] = lo[i].max(lo[i - 1]);
            }
            for i in (0..hi.len() - 1).rev() {
                hi[i] = hi[i].min(hi[i + 1]);
            }
            spans = match path(&lp, &st, &lo, &hi, plan.len()) {
                Some(s) => s,
                None => match path(&lp, &st, &vec![0.0; plan.len()], &vec![dur + 1.0; plan.len()], plan.len()) {
                    Some(s) => s,
                    None => bail!("There are more words than fit in this song. Are these the right lyrics?"),
                },
            };
        }
        Ok(finish(plan, &spans, loud, dur))
    }
}

type Span = Option<(f64, f64, f32)>;

/// Best path through the letters in order (forced alignment).
fn path(lp: &[Vec<f32>], st: &[(usize, usize, bool)], lo: &[f64], hi: &[f64], words: usize) -> Option<Vec<Span>> {
    const NO: f32 = -1e30;
    let (t, k) = (lp.len(), st.len());
    let s = 2 * k + 1; // even: silence, odd: letter
    let mut cur = vec![NO; s];
    let mut back = vec![0u8; t * s];
    let quiet = |row: &[f32], i: usize| {
        // Between words the space counts as silence too.
        let edge = i == 0 || i == 2 * k || st[i / 2].2;
        if edge { row[0].max(row[1]) } else { row[0] }
    };
    let ok = |i: usize, f: usize| {
        let w = st[i / 2].1;
        let at = f as f64 / FPS;
        at >= lo[w] && at <= hi[w]
    };
    cur[0] = quiet(&lp[0], 0);
    if ok(1, 0) {
        cur[1] = lp[0][st[0].0];
    }
    let mut next = vec![NO; s];
    for f in 1..t {
        let row = &lp[f];
        for i in 0..s {
            let (mut b, mut m) = (cur[i], 0u8);
            if i > 0 && cur[i - 1] > b {
                (b, m) = (cur[i - 1], 1);
            }
            if i % 2 == 1 && i > 2 && st[i / 2].0 != st[i / 2 - 1].0 && cur[i - 2] > b {
                (b, m) = (cur[i - 2], 2);
            }
            next[i] = if b <= NO / 2.0 || (i % 2 == 1 && !ok(i, f)) { NO } else { b + if i % 2 == 0 { quiet(row, i) } else { row[st[i / 2].0] } };
            back[f * s + i] = m;
        }
        std::mem::swap(&mut cur, &mut next);
    }
    let mut i = if cur[s - 1] >= cur[s - 2] { s - 1 } else { s - 2 };
    if cur[i] <= NO / 2.0 {
        return None;
    }
    let mut out: Vec<Option<(usize, usize, f32, usize)>> = vec![None; words];
    for f in (0..t).rev() {
        if i % 2 == 1 {
            let (c, w, _) = st[i / 2];
            let p = lp[f][c].exp();
            let o = out[w].get_or_insert((f, f, 0.0, 0));
            o.0 = f;
            o.2 += p;
            o.3 += 1;
        }
        i -= back[f * s + i] as usize;
    }
    Some(out.into_iter().map(|o| o.map(|(a, b, p, n)| (a as f64 / FPS, (b + 1) as f64 / FPS, p / n as f32))).collect())
}

fn finish(plan: &[Plan], spans: &[Span], loud: &[f32], dur: f64) -> Vec<Word> {
    let n = plan.len();
    let mut out: Vec<Word> = vec![];
    for i in 0..n {
        let (s, e, bad) = match spans[i] {
            Some((s, e, q)) => (s, e, plan[i].p * 0.55 + q * 0.6 < 0.42),
            None => {
                let g = plan[i].guess.unwrap_or_else(|| { let s = out.last().map(|w| w.e).unwrap_or(0.0); (s, s + 0.25) });
                (g.0, g.1, true)
            }
        };
        let s = onset(loud, s, out.last().map(|w| w.s + 0.06).unwrap_or(0.0)).min(dur - 0.05).max(0.0);
        out.push(Word { t: plan[i].t.clone(), s, e: e.max(s + 0.06), bad, nl: plan[i].nl });
    }
    // An unclear word far away from the rest of its line belongs next to it.
    for i in (0..n).rev() {
        let q = spans[i].map(|s| s.2).unwrap_or(0.0);
        if q > 0.45 {
            continue;
        }
        let before = if i > 0 { out[i].s - out[i - 1].s } else { f64::MAX };
        if i + 1 < n && !out[i + 1].nl && out[i + 1].s - out[i].s > 1.4 && (out[i].nl || before > 1.4) {
            out[i].s = (out[i + 1].s - 0.32).max(out[i].s);
            out[i].e = out[i + 1].s;
            out[i].bad = true;
        }
    }
    // Keep a word on screen while it is held, up to the next one.
    for i in 0..n {
        let next = if i + 1 < n { out[i + 1].s } else { dur };
        let at = |t: f64| loud.get((t * 100.0) as usize).copied().unwrap_or(0.0);
        let top = (0..=((out[i].e - out[i].s) * 100.0) as usize).map(|k| at(out[i].s + k as f64 / 100.0)).fold(0.0, f32::max);
        let mut e = out[i].e;
        while e < next && e < out[i].e + 2.5 && at(e) > top * 0.3 {
            e += 0.01;
        }
        if next - e < 0.12 {
            e = next;
        }
        out[i].e = e.min(next.max(out[i].s + 0.05)).min(dur);
    }
    for w in &mut out {
        w.s = (w.s * 1000.0).round() / 1000.0;
        w.e = (w.e * 1000.0).round() / 1000.0;
    }
    out
}

/// Moves a start to the moment the voice gets louder, when that is very close by.
fn onset(loud: &[f32], s: f64, floor: f64) -> f64 {
    let i = (s * 100.0) as isize;
    let g = |k: isize| if k < 0 { 0.0 } else { loud.get(k as usize).copied().unwrap_or(0.0) };
    let top = loud.iter().cloned().fold(0.0, f32::max);
    let (mut best, mut at) = (top * 0.03, i - 3);
    for k in i - 12..=i + 3 {
        let rise = (g(k + 2) - g(k - 2)) * (1.0 - (k - i + 4).abs() as f32 / 24.0);
        if rise > best {
            (best, at) = (rise, k);
        }
    }
    (at as f64 / 100.0).max(floor)
}

/// Cuts heard words into lines at the pauses. Long stretches are cut at their longest pause.
pub fn lines(w: &mut [Word]) {
    for i in 1..w.len() {
        if w[i].s - w[i - 1].e > 0.6 {
            w[i].nl = true;
        }
    }
    let mut a = 0;
    while a < w.len() {
        let z = (a + 1..w.len()).find(|i| w[*i].nl).unwrap_or(w.len());
        if z - a > 9 {
            let cut = (a + 3..z - 2).max_by(|x, y| (w[*x].s - w[*x - 1].e + 0.2 * (w[*x].s - w[*x - 1].s)).total_cmp(&(w[*y].s - w[*y - 1].e + 0.2 * (w[*y].s - w[*y - 1].s)))).unwrap();
            w[cut].nl = true;
        } else {
            a = z;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lyrics;

    const SONG: &str = "copper engines under cold machines\nnobody remembers what the paper means\nseven windows and a box of keys\nevery morning falling from the trees";
    fn heard(t: &str) -> Vec<Heard> {
        t.split(' ').enumerate().map(|(i, w)| Heard { t: w.into(), s: i as f64 * 0.4, e: i as f64 * 0.4 + 0.3, p: 0.8, nl: i == 0 }).collect()
    }

    #[test]
    fn finds_the_part_that_is_sung() {
        let p = fit(&lyrics::lines(SONG), &heard("nobody remember what a paper means seven window and a box"), 10.0, false).unwrap();
        let t: Vec<&str> = p.iter().map(|w| w.t.as_str()).collect();
        assert_eq!(t.join(" "), "nobody remembers what the paper means seven windows and a box of keys");
        assert!(p[0].nl && p[6].nl && !p[1].nl);
    }

    #[test]
    fn refuses_lyrics_of_another_song() {
        assert!(fit(&lyrics::lines(SONG), &heard("dance with me tonight under yellow lamps until sunrise baby"), 10.0, false).is_none());
    }
}
