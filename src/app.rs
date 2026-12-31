//! Songs on disk, and the work that is done on them.
use crate::{align, audio, beat, engine, lyrics, setup, split, whisper};
use anyhow::{anyhow, bail, Result};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{atomic::{AtomicBool, Ordering}, Arc, Condvar, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Clone, Serialize, Default)]
pub struct Step {
    pub name: String,
    pub note: String,
    pub pct: f32,
    /// wait, run, done or ask
    pub state: &'static str,
}
#[derive(Clone, Serialize, Default)]
pub struct Job {
    pub id: String,
    pub song: String,
    pub title: String,
    pub steps: Vec<Step>,
    pub running: bool,
    pub done: bool,
    pub error: Option<String>,
    pub say: Option<String>,
}
#[derive(Clone)]
pub enum Pick {
    Listen,
    Text { text: String, duration: f64, name: String },
}
pub struct App {
    pub root: PathBuf,
    pub settings: Mutex<Value>,
    pub setup: Mutex<setup::State>,
    pub stop_setup: AtomicBool,
    pub job: Mutex<Job>,
    pub stop_job: AtomicBool,
    pub picks: Mutex<HashMap<String, Pick>>,
    pub picked: Condvar,
    pub files: Mutex<()>,
    pub export: Mutex<Option<crate::export::Export>>,
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}
/// Writes to a second file first, so a crash never leaves half a song behind.
pub fn save(path: &Path, v: &Value) -> Result<()> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, serde_json::to_vec(v)?)?;
    fs::rename(&tmp, path)?;
    Ok(())
}
pub fn load(path: &Path) -> Result<Value> {
    Ok(serde_json::from_slice(&fs::read(path)?)?)
}

impl App {
    pub fn new(root: PathBuf) -> Result<Arc<App>> {
        fs::create_dir_all(root.join("songs"))?;
        let mut settings = json!({ "model": "accurate", "tint": "Grey", "gpu": true, "volume": 0.8 });
        if let Ok(Value::Object(o)) = load(&root.join("settings.json")) {
            for (k, v) in o {
                settings[k] = v;
            }
        }
        let app = App { root, settings: Mutex::new(settings), setup: Default::default(), stop_setup: Default::default(), job: Default::default(), stop_job: Default::default(), picks: Default::default(), picked: Condvar::new(), files: Mutex::new(()), export: Mutex::new(None) };
        app.tidy();
        Ok(Arc::new(app))
    }
    /// Removes imports that never finished, for example after the power went out.
    fn tidy(&self) {
        for d in fs::read_dir(self.root.join("songs")).into_iter().flatten().flatten() {
            if !d.path().join("song.json").exists() {
                let _ = fs::remove_dir_all(d.path());
            }
        }
    }
    pub fn change_settings(&self, f: impl FnOnce(&mut Value)) {
        let mut s = self.settings.lock().unwrap();
        f(&mut s);
        let _ = save(&self.root.join("settings.json"), &s);
    }
    pub fn model(&self) -> String {
        self.settings.lock().unwrap()["model"].as_str().unwrap_or("accurate").to_string()
    }
    fn gpu(&self) -> bool {
        cfg!(windows) && self.settings.lock().unwrap()["gpu"].as_bool().unwrap_or(true)
    }
    /// The folder of a song. Only accepts ids that this program makes.
    pub fn dir(&self, id: &str) -> Result<PathBuf> {
        if id.is_empty() || id.len() > 40 || !id.bytes().all(|b| b.is_ascii_alphanumeric()) {
            bail!("no such song");
        }
        Ok(self.root.join("songs").join(id))
    }
    pub fn song(&self, id: &str) -> Result<Value> {
        load(&self.dir(id)?.join("song.json")).map_err(|_| anyhow!("This song is gone."))
    }
    pub fn songs(&self) -> Vec<Value> {
        let mut v: Vec<Value> = fs::read_dir(self.root.join("songs")).into_iter().flatten().flatten()
            .filter_map(|d| load(&d.path().join("song.json")).ok())
            .map(|s| {
                let w = s["words"].as_array().cloned().unwrap_or_default();
                let bad = w.iter().filter(|w| w["bad"] == true).count();
                let first: Vec<&str> = w.iter().take(3).filter_map(|w| w["t"].as_str()).collect();
                json!({ "id": s["id"], "name": s["name"], "artist": s["artist"], "duration": s["duration"], "bpm": s["bpm"], "edited": s["edited"], "words": w.len(), "bad": bad, "first": first.join(" "), "ready": s["ready"] })
            })
            .collect();
        v.sort_by_key(|s| std::cmp::Reverse(s["edited"].as_u64().unwrap_or(0)));
        v
    }
    /// Changes the parts of a song that are given, and keeps the rest.
    pub fn patch(&self, id: &str, change: &Value) -> Result<()> {
        let _g = self.files.lock().unwrap();
        let mut s = self.song(id)?;
        for (k, v) in change.as_object().ok_or_else(|| anyhow!("bad change"))? {
            if !["id", "file", "duration", "created"].contains(&k.as_str()) {
                s[k] = v.clone();
            }
        }
        s["edited"] = now().into();
        save(&self.dir(id)?.join("song.json"), &s)
    }

    // ---- work

    fn step(&self, i: usize, state: &'static str, pct: f32, note: &str) -> Result<()> {
        if self.stop_job.load(Ordering::Relaxed) {
            bail!("stopped");
        }
        let mut j = self.job.lock().unwrap();
        let s = &mut j.steps[i];
        s.state = state;
        s.pct = pct;
        s.note = note.to_string();
        Ok(())
    }
    fn begin(self: &Arc<Self>, song: &str, title: &str, steps: &[&str], work: impl FnOnce(&App) -> Result<Option<String>> + Send + 'static, failed: impl FnOnce(&App) + Send + 'static) -> Result<()> {
        {
            let mut j = self.job.lock().unwrap();
            if j.running {
                bail!("I'm still busy with another song. Wait until it's done.");
            }
            *j = Job { id: now().to_string(), song: song.into(), title: title.into(), running: true, steps: steps.iter().map(|n| Step { name: n.to_string(), note: "Waiting".into(), pct: 0.0, state: "wait" }).collect(), ..Default::default() };
        }
        self.stop_job.store(false, Ordering::Relaxed);
        let app = self.clone();
        std::thread::spawn(move || {
            let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| work(&app))).unwrap_or_else(|_| Err(anyhow!("Something went wrong inside the program.")));
            if r.is_err() {
                failed(&app);
            }
            let mut j = app.job.lock().unwrap();
            j.running = false;
            match r {
                Ok(say) => (j.done, j.say) = (true, say),
                Err(_) if app.stop_job.load(Ordering::Relaxed) => *j = Job::default(),
                Err(e) => {
                    app.log(&format!("{e:#}"));
                    j.error = Some(e.to_string());
                }
            }
        });
        Ok(())
    }
    pub fn log(&self, s: &str) {
        use std::io::Write;
        if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(self.root.join("log.txt")) {
            let _ = writeln!(f, "{} {s}", now());
        }
    }

    /// A new song: `file` already lies in the folder of the song.
    pub fn import(self: &Arc<Self>, id: String, file: String, name: String, lang: String) -> Result<Value> {
        let dir = self.dir(&id)?;
        let (sound, tags) = audio::decode(&dir.join(&file))?;
        let dur = sound.secs();
        if dur < 2.0 {
            bail!("This file is shorter than 2 seconds.");
        }
        if dur > 900.0 {
            bail!("This file is longer than 15 minutes. Cut out the song first.");
        }
        let (title, artist) = guess(&name, &tags);
        let shown = if title.is_empty() { name.clone() } else { title.clone() };
        let song = json!({ "id": id, "name": shown, "title": title, "artist": artist, "file": file, "fileName": name, "duration": dur, "lang": lang, "created": now(), "edited": now(), "words": [] });
        let (id2, id3, info, shown2) = (id.clone(), id.clone(), song.clone(), shown.clone());
        let lang2 = lang.clone();
        self.begin(&id, &shown2, &["Finding the BPM", "Splitting vocals from the music", "Writing down the words", "Choosing the lyrics", "Timing every word"], move |app| {
            let dir = app.dir(&id2)?;
            app.step(0, "run", 0.1, "")?;
            let mono = sound.mono();
            save(&dir.join("peaks.json"), &json!(audio::peaks(&mono, sound.sr)))?;
            let b = beat::find(&audio::resample(&mono, sound.sr, 22050), 22050);
            app.step(0, "done", 1.0, &format!("{} BPM", b.bpm.round()))?;
            drop(mono);
            app.split(1, &dir, sound.resampled(44100))?;
            let heard = app.hear(2, &id2, &lang2)?;
            // The user picks lyrics while the work above is running.
            let pick = {
                let mut p = app.picks.lock().unwrap();
                loop {
                    if let Some(v) = p.remove(&id2) {
                        break v;
                    }
                    app.step(3, "ask", 0.0, "Your choice")?;
                    p = app.picked.wait_timeout(p, std::time::Duration::from_millis(400)).unwrap().0;
                }
            };
            let (words, from, say) = app.place(3, 4, &id2, &heard.0, dur, pick)?;
            let mut s = info;
            s["bpm"] = json!(b.bpm);
            s["offset"] = json!(b.offset);
            s["lang"] = json!(heard.1);
            s["words"] = json!(words);
            s["from"] = json!(from);
            s["ready"] = json!(true);
            s["edited"] = json!(now());
            save(&dir.join("song.json"), &s)?;
            Ok(say)
        }, move |app| {
            let _ = app.dir(&id3).map(fs::remove_dir_all);
        })?;
        Ok(song)
    }

    fn split(&self, i: usize, dir: &Path, sound: audio::Audio) -> Result<()> {
        engine::init(&self.root.join(setup::LIB))?;
        let model = self.root.join(setup::SPLIT);
        let mut on = |p: f32| self.step(i, "run", p, &format!("{}%", (p * 100.0) as u32));
        on(0.0)?;
        let gpu = self.gpu();
        let voice = match split::vocals(&model, gpu, &sound.ch, &mut on) {
            Err(e) if gpu && !self.stop_job.load(Ordering::Relaxed) => {
                self.log(&format!("graphics card failed for splitting, using the processor: {e:#}"));
                split::vocals(&model, false, &sound.ch, &mut on)?
            }
            r => r?,
        };
        audio::write_wav(&dir.join("voice.wav"), &audio::resample(&voice, 44100, 16000), 16000)?;
        self.step(i, "done", 1.0, "Done")
    }

    fn hear(&self, i: usize, id: &str, lang: &str) -> Result<(Vec<whisper::Heard>, String)> {
        self.step(i, "run", 0.0, "Loading the speech model")?;
        let (exe, model, dir) = (self.root.join(setup::WHISPER), setup::model_file(&self.model()), format!("songs/{id}"));
        let mut on = |p: f32| self.step(i, "run", p, &format!("{}%", (p * 100.0) as u32));
        let gpu = cfg!(windows) && setup::nvidia() && self.gpu();
        let mut r = whisper::listen(&exe, &self.root, model, &dir, lang, gpu, &mut on);
        if let (Err(e), true, false) = (&r, gpu, self.stop_job.load(Ordering::Relaxed)) {
            self.log(&format!("graphics card failed for listening, using the processor: {e:#}"));
            r = whisper::listen(&exe, &self.root, model, &dir, lang, false, &mut on);
        }
        let (mut heard, lang) = r?;
        // Words "heard" where nobody sings are made up.
        let loud = audio::loudness(&audio::read_wav(&self.root.join(&dir).join("voice.wav"))?, 16000);
        let top = loud.iter().cloned().fold(0.0, f32::max);
        heard.retain(|w| {
            let (a, b) = ((((w.s - 0.3).max(0.0)) * 100.0) as usize, (((w.e + 0.3) * 100.0) as usize).min(loud.len()));
            a < b && loud[a..b].iter().cloned().fold(0.0, f32::max) > (top * 0.05).max(0.002)
        });
        save(&self.root.join(&dir).join("heard.json"), &json!({ "words": heard, "lang": lang }))?;
        self.step(i, "done", 1.0, &format!("{} words", heard.len()))?;
        Ok((heard, lang))
    }

    /// Picks the words (from the lyrics or from listening) and times them.
    fn place(&self, a: usize, b: usize, id: &str, heard: &[whisper::Heard], dur: f64, pick: Pick) -> Result<(Vec<align::Word>, String, Option<String>)> {
        self.step(a, "run", 0.5, "")?;
        let (mut say, mut from) = (None, "listen".to_string());
        let mut plan = None;
        if let Pick::Text { text, duration, name } = &pick {
            let whole = *duration > 0.0 && (duration - dur).abs() < 6.0;
            plan = align::fit(&lyrics::lines(text), heard, dur, whole);
            if plan.is_some() {
                from = name.clone();
            } else if a == 0 {
                // Other lyrics for a song that already has words: leave it as it is.
                return Ok((vec![], "listen".into(), None));
            } else {
                say = Some(format!("The lyrics from {name} don't sound like this song, so I used the words I heard."));
            }
        }
        self.step(a, "done", 1.0, if plan.is_some() { "Found in the song" } else { "The words I heard" })?;
        let plan = plan.unwrap_or_else(|| align::from_heard(heard));
        self.step(b, "run", 0.0, "")?;
        let x = audio::read_wav(&self.dir(id)?.join("voice.wav"))?;
        engine::init(&self.root.join(setup::LIB))?;
        let mut words = if plan.is_empty() { vec![] } else {
            let mut m = align::Model::load(&self.root.join(setup::ALIGN), &self.root.join(setup::TOKENS))?;
            m.time(&x, &plan, &audio::loudness(&x, 16000), &mut |p| self.step(b, "run", p, &format!("{}%", (p * 100.0) as u32)))?
        };
        if from == "listen" {
            align::lines(&mut words);
        }
        if words.is_empty() {
            say = Some("I didn't hear any words in this song. You can paste the lyrics yourself.".into());
        }
        let bad = words.iter().filter(|w| w.bad).count();
        self.step(b, "done", 1.0, &format!("{} words, {bad} to check", words.len()))?;
        Ok((words, from, say))
    }

    /// Puts other lyrics on a song that is already there, or listens to it again.
    pub fn redo(self: &Arc<Self>, id: &str, pick: Pick, again: Option<String>) -> Result<()> {
        let s = self.song(id)?;
        let (id, dur) = (id.to_string(), s["duration"].as_f64().unwrap_or(0.0));
        let steps: &[&str] = if again.is_some() { &["Writing down the words", "Choosing the lyrics", "Timing every word"] } else { &["Matching the words to the song", "Timing every word"] };
        let title = s["name"].as_str().unwrap_or("").to_string();
        self.begin(&id.clone(), &title, steps, move |app| {
            let k = again.is_some() as usize;
            let heard: Vec<whisper::Heard> = match &again {
                Some(l) => app.hear(0, &id, l)?.0,
                None => serde_json::from_value(load(&app.dir(&id)?.join("heard.json"))?["words"].take())?,
            };
            let was = matches!(pick, Pick::Text { .. });
            let (words, from, say) = app.place(k, k + 1, &id, &heard, dur, pick)?;
            if was && from == "listen" {
                // Keep the user's words when the new lyrics don't fit.
                return Ok(Some("These lyrics don't sound like this song, so nothing was changed.".into()));
            }
            save(&app.dir(&id)?.join("new-words.json"), &json!({ "words": words, "from": from }))?;
            Ok(say)
        }, |_| {})
    }
}

/// Title and artist from the tags, or from a file name such as "Artist - Title (Official Video).mp3".
fn guess(name: &str, tags: &audio::Tags) -> (String, String) {
    if !tags.title.is_empty() {
        return (tidy_title(&tags.title), tags.artist.clone());
    }
    let stem = name.rsplit_once('.').map(|(a, _)| a).unwrap_or(name).replace('_', " ");
    match stem.split_once(" - ") {
        Some((a, t)) => (tidy_title(t), a.trim().to_string()),
        None => (tidy_title(&stem), String::new()),
    }
}
/// Leaves out "(Official Video)", "[slowed]" and the like, because a lyrics site doesn't know them.
fn tidy_title(t: &str) -> String {
    const OUT: [&str; 14] = ["official", "video", "audio", "lyric", "visuali", "slowed", "reverb", "sped", "nightcore", "hd", "4k", "hq", "remaster", "explicit"];
    let mut s = t.to_string();
    for (o, c) in [('(', ')'), ('[', ']')] {
        let mut from = 0;
        while let Some(a) = s[from..].find(o).map(|a| a + from) {
            let Some(b) = s[a..].find(c).map(|b| a + b) else { break };
            let low = s[a..b].to_lowercase();
            if OUT.iter().any(|w| low.contains(w)) { s.replace_range(a..=b, " "); } else { from = b + 1; }
        }
    }
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guesses_title_and_artist() {
        let g = |n: &str| guess(n, &audio::Tags::default());
        assert_eq!(g("Some One - Night Road (Official Video) [slowed].mp3"), ("Night Road".into(), "Some One".into()));
        assert_eq!(g("night_road (live).wav"), ("night road (live)".into(), String::new()));
    }
}
