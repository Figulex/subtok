//! Listens to the voice and writes down the words.
use anyhow::{anyhow, bail, Result};
use serde::{Deserialize, Serialize};
use std::{
    io::{BufRead, BufReader},
    path::Path,
    process::{Command, Stdio},
};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Heard {
    pub t: String,
    pub s: f64,
    pub e: f64,
    /// How sure the model is, 0 to 1.
    pub p: f32,
    /// First word of a line.
    #[serde(default)]
    pub nl: bool,
}

/// All paths are relative to `root`, so odd letters in the user's folder name can't break anything.
#[allow(clippy::too_many_arguments)]
pub fn listen(exe: &Path, root: &Path, model: &str, dir: &str, sound: &str, lang: &str, gpu: bool, on: &mut dyn FnMut(f32) -> Result<()>) -> Result<(Vec<Heard>, String)> {
    let out = format!("{dir}/heard-raw");
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(2, 12) / if gpu { 2 } else { 1 };
    let mut c = Command::new(exe);
    c.current_dir(root).args(["-m", model, "-f", &format!("{dir}/{sound}"), "-l", lang, "-ojf", "-of", &out, "-pp", "-mc", "0", "-t", &threads.max(2).to_string()]);
    if !gpu {
        c.arg("-ng");
    }
    c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // no black window
    }
    let file = root.join(format!("{out}.json"));
    let _ = std::fs::remove_file(&file);
    let mut child = c.spawn().map_err(|e| anyhow!("The listening program could not start: {e}"))?;
    let mut last = String::new();
    let mut rd = BufReader::new(child.stderr.take().unwrap());
    let mut line = vec![];
    while rd.read_until(b'\n', &mut line).unwrap_or(0) > 0 {
        let s = String::from_utf8_lossy(&line).trim().to_string();
        line.clear();
        if let Some((_, p)) = s.split_once("progress =") {
            if let Ok(v) = p.trim().trim_end_matches('%').trim().parse::<f32>() {
                if let Err(e) = on(v / 100.0) {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(e);
                }
            }
        } else if s.to_lowercase().contains("error") || s.contains("failed") {
            last = s;
        }
    }
    let st = child.wait()?;
    if !st.success() || !file.exists() {
        bail!("Listening stopped early. {last}");
    }
    let r = parse(&std::fs::read(&file)?);
    let _ = std::fs::remove_file(&file);
    r
}

fn cjk(c: char) -> bool {
    matches!(c as u32, 0x3040..=0x30ff | 0x3400..=0x9fff | 0xf900..=0xfaff | 0x0e00..=0x0e7f)
}

pub fn parse(raw: &[u8]) -> Result<(Vec<Heard>, String)> {
    // A letter can be cut in two between tokens, so every byte is kept as its own character until words are whole.
    let text: String = raw.iter().map(|b| *b as char).collect();
    let bytes = |s: &str| s.chars().map(|c| c as u8).collect::<Vec<u8>>();
    let v: serde_json::Value = serde_json::from_str(&text)?;
    let lang = v["result"]["language"].as_str().unwrap_or("en").to_string();
    let mut words: Vec<Heard> = vec![];
    for seg in v["transcription"].as_array().unwrap_or(&vec![]) {
        let (mut cur, mut first): (Vec<(Vec<u8>, f64, f64, f32)>, bool) = (vec![], true);
        let mut depth = false;
        for t in seg["tokens"].as_array().unwrap_or(&vec![]) {
            let b = bytes(t["text"].as_str().unwrap_or(""));
            if b.starts_with(b"[_") {
                continue;
            }
            // Skip sound descriptions such as [Music], (applause) and *hums*.
            let s = String::from_utf8_lossy(&b).to_string();
            let star = s.matches('*').count();
            if s.contains(['[', '(']) || (star == 1 && !depth) {
                depth = !s.contains([']', ')']);
                continue;
            }
            if depth {
                if s.contains([']', ')', '*']) {
                    depth = false;
                }
                continue;
            }
            let (a, z) = (t["offsets"]["from"].as_f64().unwrap_or(0.0) / 1000.0, t["offsets"]["to"].as_f64().unwrap_or(0.0) / 1000.0);
            let p = t["p"].as_f64().unwrap_or(0.0) as f32;
            let whole = cur.last().map(|c| std::str::from_utf8(&c.0).map(|s| s.chars().last().is_some_and(cjk)).unwrap_or(false)).unwrap_or(true);
            if b.starts_with(b" ") || whole {
                cur.push((b, a, z, p));
            } else {
                let c = cur.last_mut().unwrap();
                c.0.extend(b);
                c.2 = z;
                c.3 = c.3.min(p);
            }
        }
        for (b, s, e, p) in cur {
            let t = clean(&String::from_utf8_lossy(&b));
            if t.is_empty() {
                continue;
            }
            words.push(Heard { t, s, e: e.max(s + 0.05), p, nl: first });
            first = false;
        }
    }
    // The model sometimes gets stuck and repeats one word for a long time. Keep the first eight.
    let mut out: Vec<Heard> = vec![];
    let mut same = 0;
    for w in words {
        same = if out.last().is_some_and(|l| key(&l.t) == key(&w.t)) { same + 1 } else { 0 };
        if same < 8 {
            out.push(w);
        }
    }
    Ok((out, lang))
}

/// Takes off notes, quotes and commas, but keeps apostrophes and hyphens inside words.
pub fn clean(w: &str) -> String {
    let w: String = w.chars().map(|c| if c == '’' || c == '‘' { '\'' } else { c }).filter(|c| *c != '\u{fffd}').collect();
    let keep = |c: char| c.is_alphanumeric() || c == '\'';
    let t = w.trim_start_matches(|c: char| !keep(c)).trim_end_matches(|c: char| !(keep(c) || c == '-'));
    if t.chars().any(|c| c.is_alphanumeric()) { t.trim_end_matches('-').to_string() + if t.ends_with('-') && t.len() < 4 { "-" } else { "" } } else { String::new() }
}
/// The word as it is compared: small letters, no marks.
pub fn key(w: &str) -> String {
    w.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_words() {
        assert_eq!(clean("\"Hello,"), "Hello");
        assert_eq!(clean("don\u{2019}t"), "don't");
        assert_eq!(clean("\u{266a}"), "");
        assert_eq!(key("Don't!"), "dont");
    }

    #[test]
    fn joins_tokens_and_drops_sound_notes() {
        let j = r#"{"result":{"language":"en"},"transcription":[{"tokens":[
            {"text":"[_BEG_]","offsets":{"from":0,"to":0},"p":1},
            {"text":" [Music]","offsets":{"from":0,"to":500},"p":0.9},
            {"text":" beau","offsets":{"from":500,"to":700},"p":0.9},
            {"text":"tiful","offsets":{"from":700,"to":900},"p":0.4},
            {"text":" day","offsets":{"from":900,"to":1200},"p":0.8}]}]}"#;
        let (w, lang) = parse(j.as_bytes()).unwrap();
        assert_eq!(lang, "en");
        assert_eq!(w.iter().map(|w| w.t.as_str()).collect::<Vec<_>>(), ["beautiful", "day"]);
        assert_eq!((w[0].s, w[0].e, w[0].p, w[0].nl), (0.5, 0.9, 0.4, true));
    }
}
