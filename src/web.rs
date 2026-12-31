//! Subtok as a website for the homelab: a code to get in, and saving videos without a window.
//! It is on when SUBTOK_WEB is set. The Windows program never uses this.
use crate::{app::App, export};
use anyhow::{anyhow, bail, Result};
use axum::http::{header, HeaderMap};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Read,
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};

pub fn on() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| std::env::var_os("SUBTOK_WEB").is_some_and(|v| !v.is_empty() && v != "0"))
}

fn random(n: usize) -> Vec<u8> {
    let mut b = vec![0u8; n];
    fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut b)).expect("no random numbers");
    b
}
fn hex(b: &[u8]) -> String {
    b.iter().map(|b| format!("{b:02x}")).collect()
}
fn hash(s: &str) -> String {
    hex(&Sha256::digest(s.as_bytes()))
}

/// Who may come in.
pub struct Door {
    code: String,
    /// Hashes of the keys of connected devices.
    keys: Mutex<Vec<String>>,
    /// The hidden browser that saves videos gets its own key. It is new at every start.
    pub inside: String,
    wrong: Mutex<(u32, Option<Instant>)>,
}
impl Door {
    pub fn new(app: &App) -> Result<Door> {
        let file = app.root.join("code.txt");
        let given = std::env::var("SUBTOK_CODE").ok().map(|c| c.trim().to_string()).filter(|c| !c.is_empty());
        let code = match given {
            Some(c) if c.chars().count() < 6 => bail!("SUBTOK_CODE is too short. Use at least 6 letters or numbers."),
            Some(c) => c,
            None => match fs::read_to_string(&file).ok().map(|c| c.trim().to_string()).filter(|c| c.len() >= 6) {
                Some(c) => c,
                None => {
                    let c: String = random(8).iter().map(|b| (b'0' + b % 10) as char).collect();
                    fs::write(&file, &c)?;
                    c
                }
            },
        };
        println!("\n  Subtok is running. Your code to connect a device: {code}\n");
        let keys = crate::app::load(&app.root.join("devices.json")).ok().and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default();
        Ok(Door { code, keys: Mutex::new(keys), inside: hex(&random(32)), wrong: Default::default() })
    }
    pub fn open(&self, h: &HeaderMap) -> bool {
        let Some(k) = h.get_all(header::COOKIE).iter().filter_map(|c| c.to_str().ok()).flat_map(|c| c.split(';')).find_map(|c| c.trim().strip_prefix("subtok=")) else { return false };
        let k = hash(k);
        k == hash(&self.inside) || self.keys.lock().unwrap().contains(&k)
    }
    /// Gives a new key for the right code.
    pub fn knock(&self, app: &App, code: &str) -> Result<String> {
        let mut w = self.wrong.lock().unwrap();
        if w.1.is_some_and(|t| t.elapsed() < Duration::from_secs(60)) {
            bail!("Too many wrong codes. Wait a minute.");
        }
        if hash(code.trim()) != hash(&self.code) {
            w.0 += 1;
            if w.0 >= 5 {
                *w = (0, Some(Instant::now()));
            }
            bail!("That is not the code.");
        }
        *w = (0, None);
        let key = hex(&random(32));
        let mut k = self.keys.lock().unwrap();
        k.push(hash(&key));
        let n = k.len().saturating_sub(50);
        k.drain(..n);
        crate::app::save(&app.root.join("devices.json"), &json!(*k))?;
        Ok(key)
    }
}
pub fn cookie(key: &str, h: &HeaderMap) -> String {
    let safe = h.get("x-forwarded-proto").is_some_and(|p| p == "https");
    format!("subtok={key}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax{}", if safe { "; Secure" } else { "" })
}

/// A video that the hidden browser is making.
#[derive(Default)]
pub struct Making {
    pub now: Mutex<Now>,
    child: Mutex<Option<Child>>,
}
#[derive(Default, Clone, Serialize)]
pub struct Now {
    pub id: u64,
    pub running: bool,
    pub song: String,
    pub name: String,
    pub pct: f64,
    pub note: String,
    pub file: Option<String>,
    pub error: Option<String>,
}

pub fn make(app: &Arc<App>, inside: &str, port: u16, song: &str, o: &Value) -> Result<()> {
    let name = app.song(song)?["name"].as_str().unwrap_or("").to_string();
    let id = {
        let mut n = app.making.now.lock().unwrap();
        if n.running {
            bail!("I'm already making a video. Wait until it's done.");
        }
        *n = Now { id: crate::app::now(), running: true, song: song.into(), name, note: "Starting".into(), ..Default::default() };
        n.id
    };
    let fail = move |app: &App, e: String| {
        let mut n = app.making.now.lock().unwrap();
        if n.id == id && n.running {
            n.running = false;
            n.error = Some(e);
        }
    };
    let dir = std::env::temp_dir().join(format!("subtok-browser-{id}"));
    let enc = |s: &str| percent_encoding::utf8_percent_encode(s, percent_encoding::NON_ALPHANUMERIC).to_string();
    let url = format!("http://127.0.0.1:{port}/inside?key={inside}&make={}&o={}&id={id}", enc(song), enc(&o.to_string()));
    let mut c = Command::new(std::env::var("SUBTOK_CHROME").unwrap_or_else(|_| "chromium".into()));
    c.args(["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--mute-audio", "--no-first-run", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--remote-debugging-port=0", "--window-size=1200,900"]);
    c.arg(format!("--user-data-dir={}", dir.display())).arg(url).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    match c.spawn() {
        Ok(p) => *app.making.child.lock().unwrap() = Some(p),
        Err(e) => {
            fail(app, "The part that draws the video could not start.".into());
            return Err(anyhow!("The part that draws the video could not start: {e}"));
        }
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let (mut last, mut seen) = (Instant::now(), -1.0);
        loop {
            std::thread::sleep(Duration::from_millis(500));
            let n = app.making.now.lock().unwrap().clone();
            if n.id != id || !n.running {
                break;
            }
            if n.pct != seen {
                (last, seen) = (Instant::now(), n.pct);
            }
            let gone = app.making.child.lock().unwrap().as_mut().is_none_or(|c| c.try_wait().map_or(true, |s| s.is_some()));
            if gone || last.elapsed() > Duration::from_secs(300) {
                app.log("the hidden browser stopped");
                fail(&app, "Making the video stopped early. Try again, maybe with a lower resolution.".into());
                break;
            }
        }
        if app.making.now.lock().unwrap().id == id {
            if let Some(mut c) = app.making.child.lock().unwrap().take() {
                let _ = c.kill();
                let _ = c.wait();
            }
            app.export.lock().unwrap().take();
        }
        let _ = fs::remove_dir_all(dir);
    });
    Ok(())
}
/// News from the hidden browser.
pub fn news(app: &App, v: &Value) {
    let mut n = app.making.now.lock().unwrap();
    if !n.running || v["id"].as_u64() != Some(n.id) {
        return;
    }
    if let Some(p) = v["pct"].as_f64() {
        n.pct = p;
    }
    if let Some(t) = v["note"].as_str() {
        n.note = t.into();
    }
    if let Some(e) = v["error"].as_str() {
        (n.error, n.running) = (Some(e.into()), false);
    }
    if let Some(f) = v["file"].as_str() {
        (n.file, n.pct, n.running) = (Some(f.into()), 1.0, false);
    }
}
pub fn stop(app: &App) {
    let mut n = app.making.now.lock().unwrap();
    *n = Now::default();
    drop(n);
    if let Some(mut c) = app.making.child.lock().unwrap().take() {
        let _ = c.kill();
        let _ = c.wait();
    }
    app.export.lock().unwrap().take();
}

/// The saved videos, newest first.
pub fn videos() -> Vec<Value> {
    let mut v: Vec<(u64, Value)> = fs::read_dir(export::folder())
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|f| {
            let (name, m) = (f.file_name().to_string_lossy().to_string(), f.metadata().ok()?);
            let when = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs();
            (m.is_file() && !name.starts_with("subtok-saving-") && (name.ends_with(".mp4") || name.ends_with(".mov"))).then(|| (when, json!({ "name": name, "size": m.len(), "when": when })))
        })
        .collect();
    v.sort_by_key(|x| std::cmp::Reverse(x.0));
    v.into_iter().map(|x| x.1).collect()
}
/// The path of a saved video. Only names from the list work, so nobody can ask for another file.
pub fn video(name: &str) -> Result<std::path::PathBuf> {
    if !videos().iter().any(|v| v["name"] == name) {
        bail!("This video is gone.");
    }
    Ok(export::folder().join(name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn lets_in_only_with_the_code() {
        let root = std::env::temp_dir().join(format!("subtok-door-{}", std::process::id()));
        let app = App::new(root.clone()).unwrap();
        let d = Door::new(&app).unwrap();
        assert_eq!(d.code.len(), 8);
        let with = |c: &str| { let mut h = HeaderMap::new(); h.insert(header::COOKIE, format!("a=b; subtok={c}").parse().unwrap()); h };
        assert!(!d.open(&HeaderMap::new()) && !d.open(&with("nope")) && d.open(&with(&d.inside)));
        let key = d.knock(&app, &format!(" {} ", d.code)).unwrap();
        assert!(d.open(&with(&key)));
        // The same code and devices after a restart, but a new key for the inside.
        let e = Door::new(&app).unwrap();
        assert!(e.code == d.code && e.open(&with(&key)) && !e.open(&with(&d.inside)));
        for _ in 0..5 { assert!(e.knock(&app, "wrong!").is_err()); }
        assert!(e.knock(&app, &e.code).unwrap_err().to_string().contains("Wait"));
        let _ = fs::remove_dir_all(root);
    }
    #[test]
    fn gives_only_saved_videos() {
        assert!(video("../code.txt").is_err() && video("/etc/passwd").is_err());
    }
}
