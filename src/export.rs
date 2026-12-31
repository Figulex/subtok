//! Saves the video: the window draws every picture, ffmpeg turns them into a file.
use crate::{app::App, setup};
use anyhow::{anyhow, bail, Result};
use serde_json::Value;
use std::{
    fs,
    io::Write,
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
};

pub struct Export {
    child: Child,
    stdin: Option<ChildStdin>,
    part: PathBuf,
    done: PathBuf,
}
impl Drop for Export {
    fn drop(&mut self) {
        self.stdin = None;
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = fs::remove_file(&self.part);
    }
}

pub fn folder() -> PathBuf {
    std::env::var_os("SUBTOK_VIDEOS").map(PathBuf::from).unwrap_or_else(|| dirs::video_dir().or_else(dirs::home_dir).unwrap_or_else(|| ".".into()).join("Subtok"))
}

/// Leaves out what Windows doesn't allow in a file name.
fn file_name(s: &str) -> String {
    let t: String = s.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { ' ' } else { c }).collect();
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect::<String>();
    let t = t.trim_matches(['.', ' ']).to_string();
    let stem = t.split('.').next().unwrap_or("").trim().to_uppercase();
    let taken = ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str()) || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.ends_with(|c: char| c.is_ascii_digit()));
    if t.is_empty() || taken { format!("video {t}").trim().to_string() } else { t }
}

pub fn start(app: &App, id: &str, v: &Value) -> Result<()> {
    let mut slot = app.export.lock().unwrap();
    if slot.is_some() {
        bail!("I'm already saving a video.");
    }
    let tool = app.root.join(setup::FFMPEG);
    if !tool.exists() {
        bail!("The video saver isn't downloaded yet.");
    }
    let song = app.song(id)?;
    let n = |k: &str| v[k].as_f64().unwrap_or(0.0);
    let (w, h, fps, a, z) = (n("w") as u32, n("h") as u32, n("fps") as u32, n("start"), n("end"));
    if !(64..=4096).contains(&w) || !(64..=4096).contains(&h) || w % 2 + h % 2 > 0 || !(1..=60).contains(&fps) || a < 0.0 || z - a < 0.1 {
        bail!("These video settings don't work.");
    }
    let kind = v["kind"].as_str().unwrap_or("full");
    let dir = folder();
    fs::create_dir_all(&dir).map_err(|e| anyhow!("I can't make the folder {}: {e}", dir.display()))?;
    let ext = if kind == "alpha" { "mov" } else { "mp4" };
    let base = file_name(song["name"].as_str().unwrap_or("")) + match kind { "alpha" => " text", "green" => " text green", _ => "" };
    let done = (1..).map(|k| dir.join(if k == 1 { format!("{base}.{ext}") } else { format!("{base} ({k}).{ext}") })).find(|p| !p.exists()).unwrap();
    let part = dir.join(format!("subtok-saving-{}.{ext}", crate::app::now()));
    let mut c = Command::new(tool);
    c.args(["-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", &format!("{w}x{h}"), "-r", &fps.to_string(), "-i", "pipe:0"]);
    let len = format!("{:.3}", z - a);
    if kind == "full" {
        c.args(["-ss", &format!("{a:.3}"), "-t", &len, "-i"]).arg(app.dir(id)?.join(song["file"].as_str().unwrap_or("")));
        c.args(["-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "256k", "-ar", "48000"]);
    }
    // Grain and VHS noise would make huge files, so there is a limit that still looks clean.
    let limit = (f64::from(w * h) * if fps > 30 { 14.0 } else { 9.0 } / 1000.0) as u32 + 2000;
    if kind == "alpha" {
        // ProRes 4444 keeps the see-through part, and editing programs know it.
        c.args(["-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le", "-vendor", "apl0"]);
    } else {
        c.args(["-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-maxrate", &format!("{limit}k"), "-bufsize", &format!("{}k", limit * 2), "-pix_fmt", "yuv420p", "-movflags", "+faststart"]);
    }
    c.args(["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-t", &len]).arg(&part);
    c.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(fs::File::create(app.root.join("export-log.txt"))?);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    let mut child = c.spawn().map_err(|e| anyhow!("The video saver could not start: {e}"))?;
    let stdin = child.stdin.take();
    *slot = Some(Export { child, stdin, part, done });
    Ok(())
}

fn trouble(app: &App) -> anyhow::Error {
    let log = fs::read_to_string(app.root.join("export-log.txt")).unwrap_or_default();
    app.log(&format!("export failed: {log}"));
    if log.to_lowercase().contains("no space left") {
        return anyhow!("The disk is full, so the video wasn't saved.");
    }
    anyhow!("Saving stopped early. {}", log.lines().last().unwrap_or(""))
}

pub fn feed(app: &App, data: &[u8]) -> Result<()> {
    let mut slot = app.export.lock().unwrap();
    let e = slot.as_mut().ok_or_else(|| anyhow!("Saving was stopped."))?;
    if e.stdin.as_mut().is_none_or(|s| s.write_all(data).is_err()) {
        *slot = None;
        return Err(trouble(app));
    }
    Ok(())
}

/// Finishes the file and gives back where it is.
pub fn finish(app: &App) -> Result<PathBuf> {
    let mut e = app.export.lock().unwrap().take().ok_or_else(|| anyhow!("Saving was stopped."))?;
    e.stdin = None;
    if !e.child.wait()?.success() || !e.part.exists() {
        return Err(trouble(app));
    }
    fs::rename(&e.part, &e.done)?;
    Ok(e.done.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn makes_safe_file_names() {
        assert_eq!(file_name("a/b: \"c\"?  d."), "a b c d");
        assert_eq!(file_name("..."), "video");
        assert_eq!(file_name("con"), "video con");
        assert_eq!(file_name("été 夜"), "été 夜");
    }
}
