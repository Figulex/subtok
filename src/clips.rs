//! Background videos: the user's own files, videos from Pixabay and Coverr, and TikTok videos that may be reused.
use crate::{app::{self, App}, lyrics::agent_with, setup};
use anyhow::{anyhow, bail, Result};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex},
    time::Instant,
};

#[derive(Clone, Serialize, Default)]
pub struct Busy {
    pub key: String,
    pub name: String,
    pub pct: f32,
    pub error: Option<String>,
}
#[derive(Clone)]
struct Found {
    url: String,
    name: String,
    from: String,
    page: String,
    thumb: String,
}
#[derive(Default)]
pub struct Clips {
    pub busy: Mutex<Vec<Busy>>,
    /// Search results, so the window can only ask for videos that were really found.
    found: Mutex<HashMap<String, Found>>,
    /// Sites ask to keep the same search for a day.
    kept: Mutex<HashMap<String, (Instant, Value)>>,
    /// One heavy job at a time, two downloads at a time would only fight over the disk.
    turn: Mutex<()>,
}

pub fn dir(app: &App) -> PathBuf {
    app.root.join("clips")
}
pub fn path(app: &App, id: &str) -> Result<PathBuf> {
    if id.is_empty() || id.len() > 40 || !id.bytes().all(|b| b.is_ascii_alphanumeric()) {
        bail!("no such video");
    }
    Ok(dir(app).join(id))
}
pub fn info(app: &App, id: &str) -> Result<Value> {
    app::load(&path(app, id)?.join("clip.json")).map_err(|_| anyhow!("This video is gone."))
}
pub fn list(app: &App) -> Vec<Value> {
    let mut v: Vec<Value> = fs::read_dir(dir(app)).into_iter().flatten().flatten().filter_map(|d| app::load(&d.path().join("clip.json")).ok()).collect();
    v.sort_by_key(|c| std::cmp::Reverse(c["added"].as_u64().unwrap_or(0)));
    v
}
/// Removes videos that never finished.
pub fn tidy(app: &App) {
    for d in fs::read_dir(dir(app)).into_iter().flatten().flatten() {
        if !d.path().join("clip.json").exists() {
            let _ = fs::remove_dir_all(d.path());
        }
    }
}

pub fn tool(app: &App, file: &str) -> Command {
    let mut c = Command::new(app.root.join(file));
    c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c
}

/// Length in seconds and whether there is a picture, read from what ffmpeg says about the file.
fn probe(app: &App, src: &Path) -> Result<(f64, bool)> {
    let o = tool(app, setup::FFMPEG).args(["-hide_banner", "-i"]).arg(src).stderr(Stdio::piped()).output()?;
    let t = String::from_utf8_lossy(&o.stderr).to_string();
    let secs = t.split("Duration: ").nth(1).and_then(|d| {
        let mut p = d.split(',').next()?.trim().split(':').map(|v| v.parse::<f64>().ok());
        Some(p.next()?? * 3600.0 + p.next()?? * 60.0 + p.next()??)
    });
    let video = t.lines().any(|l| l.contains("Video:") && !l.contains("attached pic"));
    Ok((secs.unwrap_or(0.0), video))
}

/// Makes the light copy for the preview and a small picture, then adds the video to the list.
fn finish(app: &App, id: &str, src: &Path, meta: Value) -> Result<Value> {
    if !app.root.join(setup::FFMPEG).exists() {
        bail!("Download the video saver first. Videos need it too.");
    }
    let d = path(app, id)?;
    let (secs, video) = probe(app, src)?;
    if !video || secs < 0.3 {
        bail!("There is no video in this file.");
    }
    let small = "scale='if(gt(iw,ih),-2,540)':'if(gt(iw,ih),540,-2)',fps=30";
    let ok = tool(app, setup::FFMPEG).args(["-loglevel", "error", "-y", "-i"]).arg(src)
        .args(["-map", "0:v:0", "-an", "-vf", small, "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "1600k", "-g", "12"]).arg(d.join("preview.webm")).status()?;
    let _ = tool(app, setup::FFMPEG).args(["-loglevel", "error", "-y", "-ss", &format!("{:.2}", secs * 0.3), "-i"]).arg(src)
        .args(["-map", "0:v:0", "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "4"]).arg(d.join("thumb.jpg")).status()?;
    if !ok.success() || !d.join("thumb.jpg").exists() {
        bail!("I can't read this video.");
    }
    let mut v = json!({ "id": id, "dur": secs, "file": src.file_name().map(|f| f.to_string_lossy().to_string()), "added": app::now() });
    for (k, x) in meta.as_object().into_iter().flatten() {
        v[k] = x.clone();
    }
    app::save(&d.join("clip.json"), &v)?;
    Ok(v)
}

fn have(app: &App, key: &str) -> Option<Value> {
    list(app).into_iter().find(|c| c["key"] == key)
}
fn new_id(key: &str) -> String {
    let h = Sha256::digest(key.as_bytes());
    format!("v{}", h[..10].iter().map(|b| format!("{b:02x}")).collect::<String>())
}

/// A file that was put in the "incoming" folder. The same file is never kept twice.
pub fn add_file(app: &App, from: &Path, name: &str) -> Result<Value> {
    let mut h = Sha256::new();
    let mut f = fs::File::open(from)?;
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 { break; }
        h.update(&buf[..n]);
    }
    drop(f);
    let key = format!("file:{}", h.finalize().iter().map(|b| format!("{b:02x}")).collect::<String>());
    let _t = app.clips.turn.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(c) = have(app, &key) {
        let _ = fs::remove_file(from);
        return Ok(c);
    }
    let id = new_id(&key);
    let d = path(app, &id)?;
    fs::create_dir_all(&d)?;
    let ext: String = name.rsplit_once('.').map(|(_, e)| e.to_lowercase()).unwrap_or_default().chars().filter(|c| c.is_ascii_alphanumeric()).take(5).collect();
    let src = d.join(format!("clip.{}", if ext.is_empty() { "mp4" } else { &ext }));
    fs::rename(from, &src)?;
    let short = name.rsplit_once('.').map(|(a, _)| a).unwrap_or(name);
    finish(app, &id, &src, json!({ "key": key, "name": short, "from": "Your file" })).inspect_err(|_| { let _ = fs::remove_dir_all(&d); })
}

fn note(app: &App, key: &str, f: impl FnOnce(&mut Busy)) {
    if let Some(b) = app.clips.busy.lock().unwrap().iter_mut().find(|b| b.key == key) {
        f(b);
    }
}
/// Runs `work` in the background for one video and shows how far it is.
fn background(app: &Arc<App>, key: String, name: String, meta: Value, work: impl FnOnce(&App, &Path) -> Result<PathBuf> + Send + 'static) {
    {
        let mut b = app.clips.busy.lock().unwrap();
        b.retain(|x| x.key != key || x.error.is_none());
        if b.iter().any(|x| x.key == key) || have(app, &key).is_some() {
            return;
        }
        b.push(Busy { key: key.clone(), name, ..Default::default() });
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let id = new_id(&key);
        let r = path(&app, &id).and_then(|d| {
            fs::create_dir_all(&d)?;
            let _t = app.clips.turn.lock().unwrap_or_else(|e| e.into_inner());
            let r = work(&app, &d).and_then(|src| { note(&app, &key, |b| b.pct = 0.9); finish(&app, &id, &src, meta) });
            if r.is_err() {
                let _ = fs::remove_dir_all(&d);
            }
            r
        });
        match r {
            Ok(_) => app.clips.busy.lock().unwrap().retain(|b| b.key != key),
            Err(e) => {
                app.log(&format!("video {key}: {e:#}"));
                note(&app, &key, |b| b.error = Some(e.to_string()));
            }
        }
    });
}

fn get(url: &str) -> std::result::Result<ureq::http::Response<ureq::Body>, ureq::Error> {
    agent_with(30, true).get(url).call().or_else(|e| match e { ureq::Error::StatusCode(_) => Err(e), _ => agent_with(30, false).get(url).call() })
}

/// Search on a stock video site. The results are kept for a day, as Pixabay asks.
pub fn search(app: &App, site: &str, q: &str, page: u32) -> Result<Value> {
    let q: String = q.trim().chars().take(100).collect();
    let id = format!("{site}|{}|{page}", q.to_lowercase());
    if let Some((t, v)) = app.clips.kept.lock().unwrap().get(&id) {
        if t.elapsed().as_secs() < 86_400 {
            return Ok(v.clone());
        }
    }
    let key = app.settings.lock().unwrap()["keys"][site].as_str().unwrap_or("").trim().to_string();
    if key.is_empty() {
        bail!("This site needs a free key first.");
    }
    let test = std::env::var("SUBTOK_FIND").ok();
    let bad = |e: ureq::Error| match e {
        ureq::Error::StatusCode(400 | 401 | 403) => anyhow!("The site didn't accept your key. Check that you copied all of it."),
        ureq::Error::StatusCode(429) => anyhow!("That was a lot of searches. Wait a minute and try again."),
        e => anyhow!("The site didn't answer ({e})."),
    };
    let s = |v: &Value| v.as_str().unwrap_or("").to_string();
    let mut hits = vec![];
    if site == "pixabay" {
        let base = test.unwrap_or_else(|| "https://pixabay.com".into());
        let v: Value = agent_with(30, true).get(format!("{base}/api/videos/")).query("key", &key).query("q", &q).query("safesearch", "true").query("per_page", "24").query("page", (page + 1).to_string()).call().map_err(bad)?.body_mut().read_json()?;
        for h in v["hits"].as_array().into_iter().flatten() {
            // Full HD is plenty: 4K files are many times bigger.
            let Some(f) = ["medium", "large", "small", "tiny"].iter().map(|k| &h["videos"][*k]).find(|f| f["url"].as_str().is_some_and(|u| !u.is_empty())) else { continue };
            let name = h["tags"].as_str().unwrap_or("video").split(',').take(3).collect::<Vec<_>>().join(",");
            hits.push((format!("pixabay:{}", h["id"]), Found { url: s(&f["url"]), name, from: format!("{} on Pixabay", s(&h["user"])), page: s(&h["pageURL"]), thumb: s(&h["videos"]["tiny"]["thumbnail"]) }, h["duration"].as_f64().unwrap_or(0.0)));
        }
    } else {
        let base = test.unwrap_or_else(|| "https://api.coverr.co".into());
        let v: Value = agent_with(30, true).get(format!("{base}/videos")).header("Authorization", format!("Bearer {key}")).query("query", &q).query("urls", "true").query("page_size", "24").query("page", page.to_string()).call().map_err(bad)?.body_mut().read_json()?;
        for h in v["hits"].as_array().into_iter().flatten() {
            let url = [s(&h["urls"]["mp4_download"]), s(&h["urls"]["mp4"])].into_iter().find(|u| !u.is_empty());
            let Some(url) = url else { continue };
            let n = s(&h["id"]);
            hits.push((format!("coverr:{n}"), Found { url, name: s(&h["title"]), from: "Coverr".into(), page: format!("https://coverr.co/videos/{n}"), thumb: s(&h["thumbnail"]) }, h["duration"].as_f64().or_else(|| h["duration"].as_str()?.parse().ok()).unwrap_or(0.0)));
        }
    }
    let out = json!(hits.iter().map(|(k, f, d)| json!({ "key": k, "name": f.name, "from": f.from, "dur": d })).collect::<Vec<_>>());
    app.clips.found.lock().unwrap().extend(hits.into_iter().map(|(k, f, _)| (k, f)));
    app.clips.kept.lock().unwrap().insert(id, (Instant::now(), out.clone()));
    Ok(out)
}

/// The small picture of a search result. It goes through the program, so the window never talks to other sites.
pub fn picture(app: &App, key: &str) -> Result<Vec<u8>> {
    let u = app.clips.found.lock().unwrap().get(key).map(|f| f.thumb.clone()).filter(|u| u.starts_with("http")).ok_or_else(|| anyhow!("no picture"))?;
    Ok(get(&u)?.body_mut().with_config().limit(5_000_000).read_to_vec()?)
}

/// Downloads search results that the user picked.
pub fn take(app: &Arc<App>, keys: &[String]) {
    for k in keys {
        let Some(f) = app.clips.found.lock().unwrap().get(k).cloned() else { continue };
        let meta = json!({ "key": k, "name": f.name, "from": f.from, "page": f.page });
        if k.starts_with("tiktok:") {
            tiktok_one(app, k.clone(), f, meta);
            continue;
        }
        let (key, url) = (k.clone(), f.url.clone());
        background(app, k.clone(), f.name.clone(), meta, move |app, d| {
            let mut r = get(&url).map_err(|e| anyhow!("The download didn't start ({e})."))?;
            let size = r.headers().get("content-length").and_then(|v| v.to_str().ok()?.parse::<u64>().ok()).unwrap_or(0);
            let p = d.join("clip.mp4");
            let (mut o, mut body, mut buf, mut got) = (fs::File::create(&p)?, r.body_mut().as_reader(), vec![0u8; 1 << 17], 0u64);
            loop {
                let n = body.read(&mut buf)?;
                if n == 0 { break; }
                o.write_all(&buf[..n])?;
                got += n as u64;
                note(app, &key, |b| b.pct = if size > 0 { 0.88 * got as f32 / size as f32 } else { 0.4 });
                if got > 1 << 30 { bail!("This video is bigger than 1 GB."); }
            }
            if size > 0 && got != size { bail!("The download stopped early. Try again."); }
            Ok(p)
        });
    }
}

// ---- TikTok, with yt-dlp

pub const YTDLP: &str = if cfg!(windows) { "engine/yt-dlp/yt-dlp.exe" } else { "engine/yt-dlp/yt-dlp" };

/// Gets the newest yt-dlp from its own release page and checks it. TikTok changes often, so an old one stops working.
pub fn get_ytdlp(app: &App) -> Result<()> {
    let base = "https://github.com/yt-dlp/yt-dlp/releases/latest/download";
    let file = if cfg!(windows) { "yt-dlp.exe" } else { "yt-dlp_linux" };
    let off = |e: ureq::Error| anyhow!("The download didn't work ({e}).");
    let sums = get(&format!("{base}/SHA2-256SUMS")).map_err(off)?.body_mut().read_to_string()?;
    let sum = sums.lines().find_map(|l| l.split_once("  ").filter(|(_, n)| n.trim() == file)).map(|(s, _)| s.to_string()).ok_or_else(|| anyhow!("The download page looks different than expected."))?;
    let data = get(&format!("{base}/{file}")).map_err(off)?.body_mut().with_config().limit(200_000_000).read_to_vec()?;
    if Sha256::digest(&data).iter().map(|b| format!("{b:02x}")).collect::<String>() != sum {
        bail!("The download was damaged. Try again.");
    }
    let to = app.root.join(YTDLP);
    fs::create_dir_all(to.parent().unwrap())?;
    let tmp = to.with_extension("new");
    fs::write(&tmp, data)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&tmp, fs::Permissions::from_mode(0o755))?;
    }
    fs::rename(tmp, to)?;
    Ok(())
}

/// Takes the TikTok video links out of any text: pasted links or a file of tiktok-to-ytdlp.
pub fn links(text: &str) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = vec![];
    for w in text.split(|c: char| c.is_whitespace() || "\"',<>[]{}".contains(c)) {
        let Some(rest) = w.strip_prefix("https://").or_else(|| w.strip_prefix("http://")) else { continue };
        let (host, p) = rest.split_once('/').unwrap_or((rest, ""));
        if host != "tiktok.com" && !host.ends_with(".tiktok.com") {
            continue;
        }
        let clean = p.split(['?', '#']).next().unwrap_or("").trim_end_matches('/').replace("\\/", "/");
        let id = match clean.split_once("/video/") {
            Some((_, n)) if !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()) => n.to_string(),
            // Short links: vm.tiktok.com/abc and tiktok.com/t/abc
            None if (host.starts_with("vm.") || host.starts_with("vt.") || clean.starts_with("t/")) && clean.len() > 3 => clean.replace('/', "-"),
            _ => continue,
        };
        if !out.iter().any(|o| o.0 == id) {
            out.push((id, format!("https://{host}/{clean}")));
        }
    }
    out
}

/// The newest videos of a creator.
pub fn tiktok(app: &App, who: &str) -> Result<Value> {
    let name: String = who.trim().trim_start_matches("https://").trim_start_matches("www.").trim_start_matches("tiktok.com/").trim_start_matches('@').split(['/', '?']).next().unwrap_or("").to_string();
    if name.is_empty() || !name.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '.') {
        bail!("Type the creator's name, like it is on TikTok.");
    }
    let mut c = tool(app, YTDLP);
    let o = c.args(["--flat-playlist", "-J", "--no-warnings", "--ignore-config", "--playlist-end", "40"]).arg(format!("https://www.tiktok.com/@{name}")).stdout(Stdio::piped()).stderr(Stdio::piped()).output().map_err(|e| anyhow!("The TikTok helper could not start: {e}"))?;
    let v: Value = serde_json::from_slice(&o.stdout).unwrap_or(Value::Null);
    let e = v["entries"].as_array().cloned().unwrap_or_default();
    if e.is_empty() {
        app.log(&format!("tiktok list: {}", String::from_utf8_lossy(&o.stderr)));
        bail!("TikTok didn't give a list for @{name}. The account may be private, or TikTok blocks it. Pasting links to single videos often still works.");
    }
    let mut out = vec![];
    for h in e {
        let id = h["id"].as_str().unwrap_or("").to_string();
        if id.is_empty() { continue; }
        let key = format!("tiktok:{id}");
        let title: String = h["title"].as_str().or(h["description"].as_str()).unwrap_or("video").chars().take(80).collect();
        let thumb = h["thumbnails"].as_array().and_then(|t| t.last()).and_then(|t| t["url"].as_str()).unwrap_or("").to_string();
        let f = Found { url: format!("https://www.tiktok.com/@{name}/video/{id}"), name: title.clone(), from: format!("@{name} on TikTok"), page: format!("https://www.tiktok.com/@{name}/video/{id}"), thumb };
        out.push(json!({ "key": key, "name": title, "from": f.from, "dur": h["duration"] }));
        app.clips.found.lock().unwrap().insert(key, f);
    }
    Ok(json!(out))
}

pub fn take_links(app: &Arc<App>, text: &str) -> Result<usize> {
    let l = links(text);
    if l.is_empty() {
        bail!("I didn't find a link to a TikTok video in that.");
    }
    let n = l.len().min(50);
    for (id, url) in l.into_iter().take(50) {
        let who = url.split("/@").nth(1).and_then(|r| r.split('/').next()).map(|w| format!("@{w} on TikTok")).unwrap_or_else(|| "TikTok".into());
        let f = Found { url: url.clone(), name: "TikTok video".into(), from: who.clone(), page: url.clone(), thumb: String::new() };
        tiktok_one(app, format!("tiktok:{id}"), f, json!({ "key": format!("tiktok:{id}"), "name": "TikTok video", "from": who, "page": url }));
    }
    Ok(n)
}

fn tiktok_one(app: &Arc<App>, key: String, f: Found, meta: Value) {
    background(app, key.clone(), f.name.clone(), meta, move |app, d| {
        let mut c = tool(app, YTDLP);
        c.args(["--no-playlist", "--no-warnings", "--ignore-config", "--newline", "--no-mtime", "--max-filesize", "800M", "-f", "b[vcodec^=h264]/bv*[vcodec^=h264]+ba/b", "-o", "clip.%(ext)s", "-P"]).arg(d).arg("--ffmpeg-location").arg(app.root.join(setup::FFMPEG)).arg("--").arg(&f.url).stdout(Stdio::piped()).stderr(fs::File::create(d.join("log.txt"))?);
        let mut p = c.spawn().map_err(|e| anyhow!("The TikTok helper could not start: {e}"))?;
        // Read as bytes: a folder name with a letter like ü is not always UTF-8 here, and a closed pipe would stop the download.
        let (mut rd, mut raw) = (BufReader::new(p.stdout.take().unwrap()), vec![]);
        while rd.read_until(b'\n', &mut raw).unwrap_or(0) > 0 {
            let l = String::from_utf8_lossy(&raw).to_string();
            raw.clear();
            if let Some(v) = l.split_whitespace().find_map(|w| w.strip_suffix('%')?.parse::<f32>().ok()) {
                note(app, &key, |b| b.pct = v / 100.0 * 0.88);
            }
        }
        let ok = p.wait()?.success();
        let file = fs::read_dir(d)?.flatten().map(|e| e.path()).find(|p| p.file_stem().is_some_and(|s| s == "clip") && p.extension().is_some_and(|e| e != "part"));
        match file {
            Some(f) if ok => Ok(f),
            _ => {
                let why = fs::read_to_string(d.join("log.txt")).unwrap_or_default();
                bail!("TikTok didn't give this video. {}", why.lines().rev().find(|l| l.contains("ERROR")).unwrap_or("").chars().take(160).collect::<String>())
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_links_in_any_text() {
        let t = "https://www.tiktok.com/@some.one/video/7312345678901234567?is_copy=1\nhttps://vm.tiktok.com/ZGdVUqFLf/ [{\"url\":\"https://www.tiktok.com/@a/video/99\"}] https://evil.com/video/5 https://www.tiktok.com/@some.one/video/7312345678901234567 https://nottiktok.com/@a/video/3";
        let l = links(t);
        assert_eq!(l.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["7312345678901234567", "ZGdVUqFLf", "99"]);
        assert_eq!(l[0].1, "https://www.tiktok.com/@some.one/video/7312345678901234567");
    }
}
