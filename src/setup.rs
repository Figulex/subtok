//! The one-time download of the models and helpers.
use crate::{app::App, lyrics::agent_with};
use anyhow::{anyhow, bail, Result};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Seek, Write},
    path::{Path, PathBuf},
    sync::{atomic::Ordering, Arc},
    time::Duration,
};

#[derive(Clone, Copy)]
enum Pack {
    File,
    /// Take the named files out of a zip.
    Zip(&'static [&'static str]),
    /// Every .dll and .exe that the listening program needs.
    Whisper,
    TarBz(&'static [&'static str]),
}
#[derive(Clone)]
pub struct Item {
    name: &'static str,
    url: String,
    size: u64,
    sha: &'static str,
    dest: &'static str,
    /// Exists when this item is ready.
    check: &'static str,
    pack: Pack,
}
#[derive(Clone, Serialize, Default)]
pub struct Row {
    pub name: String,
    pub size: u64,
    pub got: u64,
    pub note: String,
    pub done: bool,
}
#[derive(Clone, Serialize, Default)]
pub struct State {
    pub running: bool,
    pub rows: Vec<Row>,
    pub error: Option<String>,
}

pub const MODELS: [(&str, &str, u64, &str); 2] = [
    ("quick", "ggml-large-v3-turbo-q5_0.bin", 574_041_195, "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2"),
    ("accurate", "ggml-large-v3.bin", 3_095_033_483, "64d182b440b98d5203c4f9bd541544d84c605196c4f7b845dfa11fb23594d1e2"),
];
pub fn model_file(name: &str) -> &'static str {
    match name {
        "quick" => "engine/models/ggml-large-v3-turbo-q5_0.bin",
        _ => "engine/models/ggml-large-v3.bin",
    }
}
pub const LIB: &str = if cfg!(windows) { "engine/onnx/onnxruntime.dll" } else { "engine/onnx/libonnxruntime.so" };
pub const WHISPER: &str = if cfg!(windows) { "engine/whisper/whisper-cli.exe" } else { "engine/whisper/whisper-cli" };
pub const FFMPEG: &str = if cfg!(windows) { "engine/ffmpeg/ffmpeg.exe" } else { "engine/ffmpeg/ffmpeg" };
pub const SPLIT: &str = "engine/models/Kim_Vocal_2.onnx";
pub const ALIGN: &str = "engine/models/timing.onnx";
pub const TOKENS: &str = "engine/models/timing.txt";

/// Is there an NVIDIA card with a driver?
pub fn nvidia() -> bool {
    cfg!(windows) && std::env::var_os("SystemRoot").is_some_and(|r| Path::new(&r).join("System32/nvcuda.dll").exists())
}

pub const RUNTIME: &str = "https://aka.ms/vs/17/release/vc_redist.x64.exe";
/// The speech programs need a Microsoft part that most games install too.
pub fn runtime() -> bool {
    !cfg!(windows) || std::env::var_os("SystemRoot").is_none_or(|r| ["msvcp140.dll", "vcruntime140_1.dll", "vcomp140.dll"].iter().all(|f| Path::new(&r).join("System32").join(f).exists()))
}

pub fn items(model: &str) -> Vec<Item> {
    let m = MODELS.iter().find(|m| m.0 == model).unwrap_or(&MODELS[1]);
    let mut v = vec![Item {
        name: if m.0 == "quick" { "Speech model, quick" } else { "Speech model, accurate" },
        url: format!("https://huggingface.co/ggerganov/whisper.cpp/resolve/main/{}", m.1),
        size: m.2,
        sha: m.3,
        dest: model_file(m.0),
        check: model_file(m.0),
        pack: Pack::File,
    }];
    if cfg!(windows) {
        let gh = "https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.0";
        v.push(if nvidia() {
            Item { name: "Listening program for NVIDIA", url: format!("{gh}/whisper-cublas-12.4.0-bin-x64.zip"), size: 461_124_610, sha: "9c18e266aa428f643462485f2d45223320480b5fd09b320bb7fc5b9c7fda4e92", dest: "engine/whisper", check: WHISPER, pack: Pack::Whisper }
        } else {
            Item { name: "Listening program", url: format!("{gh}/whisper-bin-x64.zip"), size: 5_410_599, sha: "00c4304b6be363a224a4b69829df49009f74131df8c3ce6a5878b89a11cd26ef", dest: "engine/whisper", check: WHISPER, pack: Pack::Whisper }
        });
        v.push(Item {
            name: "Model runner",
            url: "https://files.pythonhosted.org/packages/88/ea/33814eb0ec96775eda4c1d30b0d86e91d7d2cd0d84c66d3915aef0e06fa3/onnxruntime_directml-1.24.4-cp312-cp312-win_amd64.whl".into(),
            size: 25_111_930,
            sha: "f2ecb68b7b7b259d2ef3112ae760149f9b5a1e7c0fbb73d539da6250a648a614",
            dest: "engine/onnx",
            check: LIB,
            pack: Pack::Zip(&["onnxruntime.dll", "DirectML.dll", "onnxruntime_providers_shared.dll"]),
        });
    }
    v.push(Item {
        name: "Vocal splitter",
        url: "https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/Kim_Vocal_2.onnx".into(),
        size: 66_759_214,
        sha: "ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b",
        dest: SPLIT,
        check: SPLIT,
        pack: Pack::File,
    });
    v.push(Item {
        name: "Word timing model",
        url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-omnilingual-asr-1600-languages-300M-ctc-v2-int8-2026-02-05.tar.bz2".into(),
        size: 292_313_120,
        sha: "951b32409aade32bd525310bb39e9666773ba3fc611a39e817f620936d76c631",
        dest: "engine/models",
        check: ALIGN,
        pack: Pack::TarBz(&["model.int8.onnx=timing.onnx", "tokens.txt=timing.txt"]),
    });
    v
}

/// What is needed to save videos. It comes along with the models, or alone when it's asked for by the name "video".
fn saver() -> Vec<Item> {
    if !cfg!(windows) {
        return vec![];
    }
    vec![Item {
        name: "Video saver",
        url: "https://github.com/GyanD/codexffmpeg/releases/download/8.1.1/ffmpeg-8.1.1-essentials_build.zip".into(),
        size: 109282242,
        sha: "6f58ce889f59c311410f7d2b18895b33c03456463486f3b1ebc93d97a0f54541",
        dest: "engine/ffmpeg",
        check: FFMPEG,
        pack: Pack::Zip(&["ffmpeg.exe", "LICENSE"]),
    }]
}

pub fn missing(root: &Path, model: &str) -> Vec<Item> {
    let mut all = if model == "video" { vec![] } else { items(model) };
    all.extend(saver());
    all.into_iter().filter(|i| !root.join(i.check).exists()).collect()
}
pub fn ready(root: &Path, model: &str) -> bool {
    [model_file(model), LIB, WHISPER, SPLIT, ALIGN, TOKENS].iter().all(|f| root.join(f).exists())
}
/// Bytes still to download per quality.
pub fn sizes(root: &Path) -> serde_json::Value {
    serde_json::json!({ "quick": missing(root, "quick").iter().map(|i| i.size).sum::<u64>(), "accurate": missing(root, "accurate").iter().map(|i| i.size).sum::<u64>(), "video": missing(root, "video").iter().map(|i| i.size).sum::<u64>() })
}

pub fn start(app: Arc<App>, model: String) {
    {
        let mut s = app.setup.lock().unwrap();
        if s.running {
            return;
        }
        *s = State { running: true, rows: missing(&app.root, &model).iter().map(|i| Row { name: i.name.into(), size: i.size, note: "Waiting".into(), ..Default::default() }).collect(), error: None };
    }
    app.stop_setup.store(false, Ordering::Relaxed);
    std::thread::spawn(move || {
        let r = (|| -> Result<()> {
            for (n, i) in missing(&app.root, &model).iter().enumerate() {
                fetch(&app, n, i).map_err(|e| anyhow!("{}: {e}", i.name))?;
                let mut s = app.setup.lock().unwrap();
                s.rows[n].done = true;
                s.rows[n].got = s.rows[n].size;
                s.rows[n].note = "Done".into();
            }
            Ok(())
        })();
        let mut s = app.setup.lock().unwrap();
        s.running = false;
        match r {
            Ok(()) if model == "video" => {}
            Ok(()) => app.change_settings(|v| v["model"] = model.clone().into()),
            Err(e) => s.error = if app.stop_setup.load(Ordering::Relaxed) { None } else { Some(e.to_string()) },
        }
    });
}

fn fetch(app: &App, n: usize, i: &Item) -> Result<()> {
    let row = |f: &dyn Fn(&mut Row)| f(&mut app.setup.lock().unwrap().rows[n]);
    let dir = app.root.join("engine/downloads");
    fs::create_dir_all(&dir)?;
    let part = dir.join(format!("{}.part", &i.sha[..16]));
    let mut tries = 0;
    loop {
        match pull(app, i, &part, tries % 2 == 0, &|got| row(&|r| { r.got = got; r.note = String::new(); })) {
            Ok(()) => break,
            Err(e) if app.stop_setup.load(Ordering::Relaxed) => return Err(e),
            Err(e) => {
                tries += 1;
                if tries > 4 {
                    return Err(e);
                }
                row(&|r| r.note = "Trying again".into());
                std::thread::sleep(Duration::from_secs(2 * tries));
            }
        }
    }
    row(&|r| { r.got = r.size; r.note = "Checking".into(); });
    let mut f = fs::File::open(&part)?;
    let (mut h, mut buf) = (Sha256::new(), vec![0u8; 1 << 20]);
    loop {
        let k = f.read(&mut buf)?;
        if k == 0 { break; }
        h.update(&buf[..k]);
    }
    let sum: String = h.finalize().iter().map(|b| format!("{b:02x}")).collect();
    drop(f);
    if sum != i.sha {
        let _ = fs::remove_file(&part);
        bail!("the download was damaged. Press Download to try again.");
    }
    row(&|r| r.note = "Unpacking".into());
    let dest = app.root.join(i.dest);
    match i.pack {
        Pack::File => {
            fs::create_dir_all(dest.parent().unwrap())?;
            fs::rename(&part, &dest)?;
            return Ok(());
        }
        Pack::Zip(names) => unzip(&part, &dest, &|f| names.contains(&f))?,
        Pack::Whisper => unzip(&part, &dest, &|f| f == "whisper-cli.exe" || (f.ends_with(".dll") && f != "SDL2.dll" && f != "parakeet.dll"))?,
        Pack::TarBz(names) => {
            fs::create_dir_all(&dest)?;
            let mut t = tar::Archive::new(bzip2::read::BzDecoder::new(std::io::BufReader::new(fs::File::open(&part)?)));
            // Files get their real name last, so a stopped download never looks finished.
            for e in t.entries()? {
                let mut e = e?;
                let name = e.path()?.file_name().map(|f| f.to_string_lossy().to_string()).unwrap_or_default();
                if let Some((_, to)) = names.iter().filter_map(|n| n.split_once('=')).find(|(a, _)| *a == name) {
                    let tmp = dest.join(format!("{to}.new"));
                    std::io::copy(&mut e, &mut fs::File::create(&tmp)?)?;
                }
            }
            for (_, to) in names.iter().filter_map(|n| n.split_once('=')).rev() {
                fs::rename(dest.join(format!("{to}.new")), dest.join(to))?;
            }
        }
    }
    let _ = fs::remove_file(&part);
    Ok(())
}

fn unzip(file: &Path, dest: &Path, want: &dyn Fn(&str) -> bool) -> Result<()> {
    let new: PathBuf = dest.with_extension("new");
    let _ = fs::remove_dir_all(&new);
    fs::create_dir_all(&new)?;
    let mut z = zip::ZipArchive::new(std::io::BufReader::new(fs::File::open(file)?))?;
    for k in 0..z.len() {
        let mut e = z.by_index(k)?;
        let name = e.name().map(|n| n.to_string()).unwrap_or_default().rsplit(['/', '\\']).next().unwrap_or("").to_string();
        if want(&name) {
            std::io::copy(&mut e, &mut fs::File::create(new.join(&name))?)?;
        }
    }
    let _ = fs::remove_dir_all(dest);
    fs::rename(&new, dest)?;
    Ok(())
}

/// Downloads, and carries on where an earlier try stopped.
fn pull(app: &App, i: &Item, part: &Path, system: bool, on: &dyn Fn(u64)) -> Result<()> {
    let mut f = fs::OpenOptions::new().create(true).append(true).open(part)?;
    let mut got = f.seek(std::io::SeekFrom::End(0))?;
    if got > i.size {
        f.set_len(0)?;
        got = 0;
    }
    if got == i.size {
        return Ok(());
    }
    // For tests: another place with the same files. What comes in is still checked.
    let url = match std::env::var("SUBTOK_MIRROR") {
        Ok(m) => format!("{m}/{}", i.url.rsplit('/').next().unwrap_or("")),
        Err(_) => i.url.clone(),
    };
    let mut q = agent_with(60, system).get(&url);
    if got > 0 {
        q = q.header("Range", format!("bytes={got}-"));
    }
    let mut r = q.call()?;
    if got > 0 && r.status() != 206 {
        f.set_len(0)?;
        got = 0;
    }
    let mut body = r.body_mut().as_reader();
    let mut buf = vec![0u8; 1 << 17];
    loop {
        if app.stop_setup.load(Ordering::Relaxed) {
            bail!("stopped");
        }
        let k = body.read(&mut buf)?;
        if k == 0 { break; }
        f.write_all(&buf[..k])?;
        got += k as u64;
        on(got.min(i.size));
    }
    f.flush()?;
    if got != i.size {
        bail!("the connection stopped. Check your internet, then press Download again. It carries on where it stopped.");
    }
    Ok(())
}
