//! Looks up lyrics in LRCLIB, a free lyrics database without an account.
use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Rec {
    id: i64,
    track_name: Option<String>,
    artist_name: Option<String>,
    duration: Option<f64>,
    #[serde(default)]
    instrumental: bool,
    plain_lyrics: Option<String>,
    synced_lyrics: Option<String>,
}
#[derive(Serialize)]
pub struct Hit {
    pub id: i64,
    pub title: String,
    pub artist: String,
    pub duration: f64,
    pub timed: bool,
    pub text: String,
}

pub fn agent(secs: u64) -> ureq::Agent {
    agent_with(secs, true)
}
/// `system` uses the certificates of Windows, which also works behind most virus scanners. The other way uses a built-in list.
pub fn agent_with(secs: u64, system: bool) -> ureq::Agent {
    ureq::Agent::config_builder()
        .tls_config(ureq::tls::TlsConfig::builder().root_certs(if system { ureq::tls::RootCerts::PlatformVerifier } else { ureq::tls::RootCerts::WebPki }).build())
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(secs)))
        .user_agent(concat!("Subtok/", env!("CARGO_PKG_VERSION"), " (personal desktop app)"))
        .build()
        .into()
}

pub fn search(title: &str, artist: &str, duration: f64) -> Result<Vec<Hit>> {
    let base = std::env::var("SUBTOK_LYRICS").unwrap_or_else(|_| "https://lrclib.net".into());
    let ask = |system: bool| {
        let mut q = agent_with(25, system).get(format!("{base}/api/search"));
        q = if title.trim().is_empty() { q.query("q", artist.trim()) } else { q.query("track_name", title.trim()) };
        if !title.trim().is_empty() && !artist.trim().is_empty() {
            q = q.query("artist_name", artist.trim());
        }
        q.call()
    };
    let recs: Vec<Rec> = ask(true)
        .or_else(|_| ask(false))
        .map_err(|e| anyhow!("The lyrics site didn't answer ({e})."))?
        .body_mut()
        .with_config()
        .limit(20_000_000)
        .read_json()
        .map_err(|_| anyhow!("The lyrics site sent something I can't read."))?;
    let mut hits: Vec<Hit> = vec![];
    for r in recs {
        let timed = r.synced_lyrics.as_deref().is_some_and(|s| !s.trim().is_empty());
        let text = if timed { r.synced_lyrics } else { r.plain_lyrics }.unwrap_or_default();
        if r.instrumental || text.trim().is_empty() {
            continue;
        }
        let h = Hit { id: r.id, title: r.track_name.unwrap_or_default(), artist: r.artist_name.unwrap_or_default(), duration: r.duration.unwrap_or(0.0), timed, text };
        // The database holds many copies of the same song.
        if !hits.iter().any(|o| o.title.eq_ignore_ascii_case(&h.title) && o.artist.eq_ignore_ascii_case(&h.artist) && o.timed == h.timed && (o.duration - h.duration).abs() < 3.0) {
            hits.push(h);
        }
    }
    // Same length first. A short part of a song never has the same length, then the site's own order stays.
    hits.sort_by_key(|h| ((h.duration - duration).abs() > 3.0, !h.timed));
    hits.truncate(12);
    Ok(hits)
}

pub struct Line {
    pub at: Option<f64>,
    pub words: Vec<String>,
}
/// Reads plain lyrics or lyrics with [mm:ss.xx] times.
pub fn lines(text: &str) -> Vec<Line> {
    let mut out = vec![];
    for raw in text.lines() {
        let mut rest = raw.trim();
        let mut at = None;
        while let Some(r) = rest.strip_prefix('[') {
            let Some((tag, after)) = r.split_once(']') else { break };
            if let Some((m, s)) = tag.split_once(':') {
                if let (Ok(m), Ok(s)) = (m.trim().parse::<f64>(), s.trim().parse::<f64>()) {
                    at = at.or(Some(m * 60.0 + s));
                }
            }
            rest = after.trim_start();
        }
        // Word times such as <00:12.30> are left out.
        let mut t = String::new();
        let mut skip = false;
        for c in rest.chars() {
            match c {
                '<' => skip = true,
                '>' if skip => skip = false,
                _ if !skip => t.push(c),
                _ => {}
            }
        }
        let words: Vec<String> = t.split_whitespace().map(crate::whisper::clean).filter(|w| !w.is_empty()).collect();
        if !words.is_empty() {
            out.push(Line { at, words });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_times_and_skips_empty_lines() {
        let l = lines("[ar: someone]\n[01:02.50] Hello, big world!\n\n[00:05.00]\nno time <00:01.00>here");
        assert_eq!(l.len(), 2);
        assert_eq!(l[0].at, Some(62.5));
        assert_eq!(l[0].words, ["Hello", "big", "world"]);
        assert_eq!(l[1].at, None);
        assert_eq!(l[1].words, ["no", "time", "here"]);
    }
}
