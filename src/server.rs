//! The little web server behind the window. It only listens on this computer.
use crate::{app::{self, App, Pick}, audio, beat, export, fonts, lyrics, setup};
use axum::{
    body::Body,
    extract::{Path as P, Query, Request, State},
    http::{header, HeaderMap, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::{collections::HashMap, sync::{atomic::Ordering, Arc}};
use tokio::io::AsyncWriteExt;
use tower_http::services::ServeFile;

type S = State<Arc<App>>;
type Q = Query<HashMap<String, String>>;
struct Oops(anyhow::Error);
impl<E: Into<anyhow::Error>> From<E> for Oops {
    fn from(e: E) -> Self {
        Oops(e.into())
    }
}
impl IntoResponse for Oops {
    fn into_response(self) -> Response {
        (StatusCode::BAD_REQUEST, Json(json!({ "error": self.0.to_string() }))).into_response()
    }
}
type R<T> = Result<T, Oops>;

/// Other websites must not be able to talk to this program.
async fn guard(State(port): State<u16>, req: Request, next: Next) -> Response {
    let host = req.headers().get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or("");
    let ours = host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}");
    let changes = req.method() != "GET" && req.method() != "HEAD";
    if !ours || (changes && !req.headers().contains_key("x-lyric")) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut r = next.run(req).await;
    let h = r.headers_mut();
    h.insert("x-content-type-options", "nosniff".parse().unwrap());
    h.insert("cross-origin-resource-policy", "same-origin".parse().unwrap());
    h.insert("content-security-policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'".parse().unwrap());
    if !h.contains_key(header::CACHE_CONTROL) {
        h.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    }
    r
}

pub fn router(app: Arc<App>, port: u16, raise: Arc<dyn Fn() + Send + Sync>) -> Router {
    let text = |kind: &'static str, body: &'static [u8]| get(move || async move { ([(header::CONTENT_TYPE, kind)], body) });
    Router::new()
        .route("/", text("text/html; charset=utf-8", include_bytes!("../ui/index.html")))
        .route("/app.js", text("text/javascript; charset=utf-8", include_bytes!("../ui/app.js")))
        .route("/app.css", text("text/css; charset=utf-8", include_bytes!("../ui/app.css")))
        .route("/render.js", text("text/javascript; charset=utf-8", include_bytes!("../ui/render.js")))
        .route("/anton.woff2", text("font/woff2", include_bytes!("../ui/anton.woff2")))
        .route("/courier.woff2", text("font/woff2", include_bytes!("../ui/courier.woff2")))
        .route("/archivo.woff2", text("font/woff2", include_bytes!("../ui/archivo.woff2")))
        .route("/arimo.woff2", text("font/woff2", include_bytes!("../ui/arimo.woff2")))
        .route("/api/ping", get(|| async { "subtok" }))
        .route("/api/raise", post(move || { raise(); async { "ok" } }))
        .route("/api/get-runtime", post(|| async {
            #[cfg(windows)]
            crate::window::browse(setup::RUNTIME);
            Json(json!({ "link": setup::RUNTIME }))
        }))
        .route("/api/fonts", get(|| async { Json(json!(tokio::task::spawn_blocking(fonts::list).await.unwrap_or_else(|_| fonts::list()))) }))
        .route("/api/songs/{id}/export", post(export_start))
        .route("/api/export/frame", post(export_frame))
        .route("/api/export/done", post(export_done))
        .route("/api/export", axum::routing::delete(export_stop))
        .route("/api/show-video", post(show_video))
        .route("/api/state", get(state))
        .route("/api/settings", post(settings))
        .route("/api/setup", post(start_setup).delete(stop_setup))
        .route("/api/import", post(import))
        .route("/api/job", get(|State(a): S| async move { Json(json!(*a.job.lock().unwrap())) }).delete(stop_job))
        .route("/api/search", get(search))
        .route("/api/songs/{id}", get(song).post(patch).delete(remove))
        .route("/api/songs/{id}/copy", post(copy))
        .route("/api/songs/{id}/pick", post(pick))
        .route("/api/songs/{id}/redo", post(redo))
        .route("/api/songs/{id}/new-words", get(new_words))
        .route("/api/songs/{id}/peaks", get(peaks))
        .route("/api/songs/{id}/beat", get(beat_at))
        .route("/api/songs/{id}/audio", get(sound))
        .route("/api/songs/{id}/wav", get(wav))
        .layer(axum::middleware::from_fn_with_state(port, guard))
        .with_state(app)
}

async fn state(State(a): S) -> R<Json<Value>> {
    let b = a.clone();
    let v = tokio::task::spawn_blocking(move || {
        json!({
            "songs": b.songs(), "settings": *b.settings.lock().unwrap(), "ready": setup::ready(&b.root, &b.model()),
            "setup": *b.setup.lock().unwrap(), "sizes": setup::sizes(&b.root), "nvidia": setup::nvidia(), "runtime": setup::runtime(), "saver": b.root.join(setup::FFMPEG).exists(), "videos": export::folder().display().to_string(), "folder": b.root.display().to_string(),
            "have": { "quick": setup::ready(&b.root, "quick"), "accurate": setup::ready(&b.root, "accurate") },
            "version": env!("CARGO_PKG_VERSION"), "job": *b.job.lock().unwrap(),
        })
    })
    .await?;
    Ok(Json(v))
}
async fn settings(State(a): S, Json(v): Json<Value>) -> R<Json<Value>> {
    a.change_settings(|s| {
        for k in ["tint", "gpu", "volume", "lang", "model", "styles", "save"] {
            if let Some(x) = v.get(k) {
                s[k] = x.clone();
            }
        }
    });
    Ok(Json(json!({})))
}
async fn start_setup(State(a): S, Json(v): Json<Value>) -> R<Json<Value>> {
    setup::start(a, v["model"].as_str().unwrap_or("accurate").into());
    Ok(Json(json!({})))
}
async fn stop_setup(State(a): S) -> Json<Value> {
    a.stop_setup.store(true, Ordering::Relaxed);
    Json(json!({}))
}
async fn stop_job(State(a): S) -> Json<Value> {
    a.stop_job.store(true, Ordering::Relaxed);
    let mut j = a.job.lock().unwrap();
    if !j.running {
        *j = Default::default();
    }
    Json(json!({}))
}

async fn import(State(a): S, Query(q): Q, body: Body) -> R<Json<Value>> {
    if a.job.lock().unwrap().running {
        return Err(anyhow::anyhow!("I'm still busy with another song. Wait until it's done.").into());
    }
    let name = q.get("name").cloned().unwrap_or_else(|| "song.mp3".into());
    let ext: String = name.rsplit_once('.').map(|(_, e)| e.to_lowercase()).unwrap_or_default().chars().filter(|c| c.is_ascii_alphanumeric()).take(5).collect();
    let lang: String = q.get("lang").cloned().unwrap_or_else(|| "auto".into()).chars().filter(|c| c.is_ascii_lowercase()).take(5).collect();
    let id = format!("s{}", app::now());
    let dir = a.dir(&id)?;
    std::fs::create_dir_all(&dir)?;
    let file = format!("song.{}", if ext.is_empty() { "mp3" } else { &ext });
    let r = async {
        let mut f = tokio::fs::File::create(dir.join(&file)).await?;
        let mut s = body.into_data_stream();
        while let Some(c) = s.next().await {
            f.write_all(&c?).await?;
        }
        f.flush().await?;
        drop(f);
        let (b, i) = (a.clone(), id.clone());
        tokio::task::spawn_blocking(move || b.import(i, file, name, lang)).await?
    }
    .await;
    if r.is_err() {
        let _ = std::fs::remove_dir_all(&dir);
    }
    Ok(Json(r?))
}
async fn search(State(_): S, Query(q): Q) -> R<Json<Value>> {
    let g = |k: &str| q.get(k).cloned().unwrap_or_default();
    let (t, r, d) = (g("title"), g("artist"), g("duration").parse().unwrap_or(0.0));
    if t.trim().is_empty() && r.trim().is_empty() {
        return Ok(Json(json!([])));
    }
    Ok(Json(json!(tokio::task::spawn_blocking(move || lyrics::search(&t, &r, d)).await??)))
}
fn read_pick(v: &Value) -> Pick {
    match v["text"].as_str() {
        Some(t) if !t.trim().is_empty() => Pick::Text { text: t.into(), duration: v["duration"].as_f64().unwrap_or(0.0), name: v["name"].as_str().unwrap_or("your text").into() },
        _ => Pick::Listen,
    }
}
async fn pick(State(a): S, P(id): P<String>, Json(v): Json<Value>) -> Json<Value> {
    a.picks.lock().unwrap().insert(id, read_pick(&v));
    a.picked.notify_all();
    Json(json!({}))
}
async fn redo(State(a): S, P(id): P<String>, Json(v): Json<Value>) -> R<Json<Value>> {
    a.redo(&id, read_pick(&v), v["listen"].as_str().map(|l| l.chars().filter(|c| c.is_ascii_lowercase()).take(5).collect()))?;
    Ok(Json(json!({})))
}
async fn new_words(State(a): S, P(id): P<String>) -> R<Json<Value>> {
    let f = a.dir(&id)?.join("new-words.json");
    let v = app::load(&f)?;
    let _ = std::fs::remove_file(f);
    Ok(Json(v))
}
async fn song(State(a): S, P(id): P<String>) -> R<Json<Value>> {
    Ok(Json(a.song(&id)?))
}
async fn patch(State(a): S, P(id): P<String>, Json(v): Json<Value>) -> R<Json<Value>> {
    a.patch(&id, &v)?;
    Ok(Json(json!({})))
}
async fn remove(State(a): S, P(id): P<String>) -> R<Json<Value>> {
    if a.job.lock().unwrap().running && a.job.lock().unwrap().song == id {
        return Err(anyhow::anyhow!("I'm still working on this song.").into());
    }
    std::fs::remove_dir_all(a.dir(&id)?)?;
    Ok(Json(json!({})))
}
async fn copy(State(a): S, P(id): P<String>) -> R<Json<Value>> {
    let v = tokio::task::spawn_blocking(move || -> anyhow::Result<Value> {
        let mut s = a.song(&id)?;
        let new = format!("s{}", app::now());
        let (from, to) = (a.dir(&id)?, a.dir(&new)?);
        std::fs::create_dir_all(&to)?;
        for f in std::fs::read_dir(from)?.flatten() {
            if f.file_name() != "song.json" {
                std::fs::copy(f.path(), to.join(f.file_name()))?;
            }
        }
        s["id"] = json!(new);
        s["name"] = json!(format!("{} (copy)", s["name"].as_str().unwrap_or("song")));
        s["edited"] = json!(app::now());
        app::save(&to.join("song.json"), &s)?;
        Ok(s)
    })
    .await??;
    Ok(Json(v))
}
async fn peaks(State(a): S, P(id): P<String>) -> R<Json<Value>> {
    Ok(Json(app::load(&a.dir(&id)?.join("peaks.json"))?))
}
async fn export_start(State(a): S, P(id): P<String>, Json(v): Json<Value>) -> R<Json<Value>> {
    export::start(&a, &id, &v)?;
    Ok(Json(json!({})))
}
/// One or more pictures, as plain RGBA, straight on to ffmpeg.
async fn export_frame(State(a): S, body: Body) -> R<Json<Value>> {
    let b = axum::body::to_bytes(body, 256 << 20).await?;
    tokio::task::spawn_blocking(move || export::feed(&a, &b)).await??;
    Ok(Json(json!({})))
}
async fn export_done(State(a): S) -> R<Json<Value>> {
    let p = tokio::task::spawn_blocking(move || export::finish(&a)).await??;
    Ok(Json(json!({ "path": p.display().to_string(), "file": p.file_name().map(|f| f.to_string_lossy().to_string()) })))
}
async fn export_stop(State(a): S) -> Json<Value> {
    let _ = tokio::task::spawn_blocking(move || a.export.lock().unwrap().take()).await;
    Json(json!({}))
}
/// Opens the folder with the saved videos.
async fn show_video() -> Json<Value> {
    #[cfg(windows)]
    crate::window::browse(&export::folder().display().to_string());
    Json(json!({}))
}
/// Where the beats fall when the user types another BPM.
async fn beat_at(State(a): S, P(id): P<String>, Query(q): Q) -> R<Json<Value>> {
    let bpm: f64 = q.get("bpm").and_then(|b| b.parse().ok()).filter(|b| (20.0..=400.0).contains(b)).ok_or_else(|| anyhow::anyhow!("The BPM must be between 20 and 400."))?;
    let v = tokio::task::spawn_blocking(move || -> anyhow::Result<Value> {
        let s = a.song(&id)?;
        let (x, _) = audio::decode(&a.dir(&id)?.join(s["file"].as_str().unwrap_or("")))?;
        let (o, rate) = beat::onsets(&audio::resample(&x.mono(), x.sr, 22050), 22050);
        Ok(json!({ "bpm": bpm, "offset": beat::offset_for(&o, rate, bpm) }))
    })
    .await??;
    Ok(Json(v))
}
async fn serve(path: std::path::PathBuf, h: HeaderMap) -> R<Response> {
    let mut req = Request::builder().uri("/").body(Body::empty())?;
    *req.headers_mut() = h;
    Ok(ServeFile::new(path).try_call(req).await?.map(Body::new))
}
async fn sound(State(a): S, P(id): P<String>, h: HeaderMap) -> R<Response> {
    let s = a.song(&id)?;
    serve(a.dir(&id)?.join(s["file"].as_str().unwrap_or("")), h).await
}
/// For sound formats that the window can't play itself.
async fn wav(State(a): S, P(id): P<String>, h: HeaderMap) -> R<Response> {
    let s = a.song(&id)?;
    let dir = a.dir(&id)?;
    let out = dir.join("play.wav");
    if !out.exists() {
        let (o, f) = (out.clone(), dir.join(s["file"].as_str().unwrap_or("")));
        tokio::task::spawn_blocking(move || -> anyhow::Result<()> {
            let (x, _) = audio::decode(&f)?;
            let tmp = o.with_extension("tmp");
            audio::write_wav(&tmp, &x.mono(), x.sr)?;
            std::fs::rename(tmp, o)?;
            Ok(())
        })
        .await??;
    }
    serve(out, h).await
}
