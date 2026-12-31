//! The little web server behind the window. It only listens on this computer.
use crate::{app::{self, App, Pick}, audio, beat, clips, export, fonts, lyrics, setup, web};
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
type Door = Option<Arc<web::Door>>;
async fn guard(State((port, door)): State<(u16, Door)>, req: Request, next: Next) -> Response {
    let host = req.headers().get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or("");
    let ours = host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}");
    let changes = req.method() != "GET" && req.method() != "HEAD";
    let ours = match &door {
        None => ours,
        // On the homelab the address can be anything, so a key decides. The key only works on the address where it was given.
        Some(d) => {
            let p = req.uri().path();
            let free = ["/app.css", "/archivo.woff2", "/icon.png", "/manifest.json", "/inside", "/api/connect"].contains(&p);
            if p == "/" && !d.open(req.headers()) {
                return ([(header::CACHE_CONTROL, "no-store"), (header::CONTENT_SECURITY_POLICY, "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")], axum::response::Html(include_str!("../ui/connect.html"))).into_response();
            }
            free || p == "/connect.js" || d.open(req.headers())
        }
    };
    if !ours || (changes && !req.headers().contains_key("x-lyric")) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut r = next.run(req).await;
    let h = r.headers_mut();
    h.insert("x-content-type-options", "nosniff".parse().unwrap());
    h.insert("cross-origin-resource-policy", "same-origin".parse().unwrap());
    h.insert("content-security-policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'".parse().unwrap());
    if !h.contains_key(header::CACHE_CONTROL) {
        h.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    }
    r
}

pub fn router(app: Arc<App>, port: u16, raise: Arc<dyn Fn() + Send + Sync>, door: Door) -> Router {
    let (knock, inside) = (door.clone(), door.clone().map(|d| d.inside.clone()).unwrap_or_default());
    let own = inside.clone();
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
        .route("/connect.js", text("text/javascript; charset=utf-8", include_bytes!("../ui/connect.js")))
        .route("/icon.png", text("image/png", include_bytes!("../ui/icon.png")))
        .route("/manifest.json", text("application/manifest+json", include_bytes!("../ui/manifest.json")))
        .route("/api/connect", post(move |State(a): S, h: HeaderMap, Json(v): Json<Value>| async move {
            let d = knock.ok_or_else(|| anyhow::anyhow!("not here"))?;
            let key = d.knock(&a, v["code"].as_str().unwrap_or(""))?;
            R::Ok(([(header::SET_COOKIE, web::cookie(&key, &h))], Json(json!({}))))
        }))
        .route("/inside", get(move |Query(q): Q, h: HeaderMap| async move {
            if own.is_empty() || q.get("key") != Some(&own) {
                return StatusCode::FORBIDDEN.into_response();
            }
            let g = |k: &str| percent_encoding::utf8_percent_encode(q.get(k).map(|s| s.as_str()).unwrap_or(""), percent_encoding::NON_ALPHANUMERIC).to_string();
            ([(header::SET_COOKIE, web::cookie(&own, &h)), (header::LOCATION, format!("/?make={}&o={}&id={}", g("make"), g("o"), g("id")))], StatusCode::SEE_OTHER).into_response()
        }))
        .route("/api/songs/{id}/make", post(move |State(a): S, P(id): P<String>, Json(v): Json<Value>| async move {
            if !web::on() {
                return Err(anyhow::anyhow!("not here").into());
            }
            web::make(&a, &inside, port, &id, &v)?;
            R::Ok(Json(json!({})))
        }))
        .route("/api/make", get(|State(a): S| async move { Json(json!(*a.making.now.lock().unwrap())) }).post(|State(a): S, Json(v): Json<Value>| async move { web::news(&a, &v); Json(json!({})) }).delete(|State(a): S| async move { let _ = tokio::task::spawn_blocking(move || web::stop(&a)).await; Json(json!({})) }))
        .route("/api/videos", get(|| async { Json(json!(web::videos())) }))
        .route("/api/videos/{name}", get(video).delete(|P(n): P<String>| async move { std::fs::remove_file(web::video(&n)?)?; R::Ok(Json(json!({}))) }))
        .route("/api/ping", get(|| async { "subtok" }))
        .route("/api/raise", post(move || { raise(); async { "ok" } }))
        .route("/api/get-runtime", post(|| async {
            #[cfg(windows)]
            crate::window::browse(setup::RUNTIME);
            Json(json!({ "link": setup::RUNTIME }))
        }))
        .route("/api/clips", get(clip_list))
        .route("/api/clips/file", post(clip_file))
        .route("/api/clips/take", post(|State(a): S, Json(v): Json<Value>| async move { let k: Vec<String> = serde_json::from_value(v["keys"].clone()).unwrap_or_default(); clips::take(&a, &k); Json(json!({})) }))
        .route("/api/clips/links", post(clip_links))
        .route("/api/clips/search", get(clip_search))
        .route("/api/clips/tiktok", get(clip_tiktok).post(clip_tool))
        .route("/api/clips/hashtag", get(|State(a): S| async move { Json(json!(*a.clips.tag.lock().unwrap())) }).post(clip_tag))
        .route("/api/clips/picture", get(clip_picture))
        .route("/api/clips/item/{id}", axum::routing::delete(clip_delete).post(clip_rename))
        .route("/api/clips/item/{id}/preview", get(|State(a): S, P(id): P<String>, h: HeaderMap| async move { serve(clips::path(&a, &id)?.join("preview.webm"), h).await }))
        .route("/api/clips/item/{id}/thumb", get(|State(a): S, P(id): P<String>, h: HeaderMap| async move { serve(clips::path(&a, &id)?.join("thumb.jpg"), h).await }))
        .route("/api/clips/item/{id}/frames", get(clip_frames))
        .route("/api/fonts", get(|| async { Json(json!(if web::on() { vec!["Anton".to_string(), "Archivo".into(), "Arimo".into(), "Courier Prime".into()] } else { tokio::task::spawn_blocking(fonts::list).await.unwrap_or_else(|_| fonts::list()).clone() })) }))
        .route("/api/songs/{id}/export", post(export_start))
        .route("/api/export/frame", post(export_frame))
        .route("/api/export/done", post(export_done))
        .route("/api/export", axum::routing::delete(export_stop))
        .route("/api/show-video", post(show_video))
        .route("/api/open", post(open_page))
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
        .layer(axum::middleware::from_fn_with_state((port, door), guard))
        .with_state(app)
}

async fn state(State(a): S) -> R<Json<Value>> {
    let b = a.clone();
    let v = tokio::task::spawn_blocking(move || {
        json!({
            "songs": b.songs(), "settings": *b.settings.lock().unwrap(), "ready": setup::ready(&b.root, &b.model()),
            "setup": *b.setup.lock().unwrap(), "sizes": setup::sizes(&b.root), "nvidia": setup::nvidia(), "runtime": setup::runtime(), "saver": b.root.join(setup::FFMPEG).exists(), "videos": export::folder().display().to_string(), "folder": b.root.display().to_string(),
            "tiktok": b.root.join(clips::YTDLP).exists(), "have": { "quick": setup::ready(&b.root, "quick"), "accurate": setup::ready(&b.root, "accurate") },
            "web": web::on(), "version": env!("CARGO_PKG_VERSION"), "job": *b.job.lock().unwrap(),
        })
    })
    .await?;
    Ok(Json(v))
}
async fn settings(State(a): S, Json(v): Json<Value>) -> R<Json<Value>> {
    a.change_settings(|s| {
        for k in ["tint", "gpu", "volume", "lang", "model", "styles", "save", "keys"] {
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
    if let Some(f) = v["copy"].as_str() {
        return Pick::Copy { from: f.into(), at: v["at"].as_f64().unwrap_or(0.0) };
    }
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
async fn clip_list(State(a): S) -> R<Json<Value>> {
    Ok(Json(tokio::task::spawn_blocking(move || json!({ "items": clips::list(&a), "busy": *a.clips.busy.lock().unwrap() })).await?))
}
async fn clip_file(State(a): S, Query(q): Q, body: Body) -> R<Json<Value>> {
    let name = q.get("name").cloned().unwrap_or_else(|| "video.mp4".into());
    let dir = a.root.join("incoming");
    std::fs::create_dir_all(&dir)?;
    let tmp = dir.join(format!("{}-{:x}", app::now(), name.len() * 7919 + name.bytes().map(|b| b as usize).sum::<usize>()));
    let mut f = tokio::fs::File::create(&tmp).await?;
    let mut s = body.into_data_stream();
    while let Some(c) = s.next().await {
        f.write_all(&c?).await?;
    }
    f.flush().await?;
    drop(f);
    let t = tmp.clone();
    let r = tokio::task::spawn_blocking(move || clips::add_file(&a, &t, &name)).await?;
    let _ = std::fs::remove_file(tmp);
    Ok(Json(r?))
}
async fn clip_links(State(a): S, Json(v): Json<Value>) -> R<Json<Value>> {
    Ok(Json(json!({ "count": clips::take_links(&a, v["text"].as_str().unwrap_or(""))? })))
}
async fn clip_search(State(a): S, Query(q): Q) -> R<Json<Value>> {
    let g = |k: &str| q.get(k).cloned().unwrap_or_default();
    let (site, text, page) = (if g("site") == "coverr" { "coverr" } else { "pixabay" }, g("q"), g("page").parse().unwrap_or(0));
    Ok(Json(tokio::task::spawn_blocking(move || clips::search(&a, site, &text, page)).await??))
}
async fn clip_tiktok(State(a): S, Query(q): Q) -> R<Json<Value>> {
    let who = q.get("who").cloned().unwrap_or_default();
    Ok(Json(tokio::task::spawn_blocking(move || clips::tiktok(&a, &who)).await??))
}
async fn clip_tag(State(a): S, Json(v): Json<Value>) -> R<Json<Value>> {
    let name = match v["do"].as_str() {
        Some("more") => { clips::tag_ask(&a, clips::TagAsk::More); String::new() }
        Some("close") => { clips::tag_ask(&a, clips::TagAsk::Close); String::new() }
        _ => clips::hashtag(&a, v["tag"].as_str().unwrap_or(""))?,
    };
    Ok(Json(json!({ "name": name })))
}
async fn clip_tool(State(a): S) -> R<Json<Value>> {
    tokio::task::spawn_blocking(move || clips::get_ytdlp(&a)).await??;
    Ok(Json(json!({})))
}
async fn clip_picture(State(a): S, Query(q): Q) -> R<Response> {
    let k = q.get("key").cloned().unwrap_or_default();
    let d = tokio::task::spawn_blocking(move || clips::picture(&a, &k)).await??;
    let kind = if d.starts_with(b"\x89PNG") { "image/png" } else if d.starts_with(b"RIFF") { "image/webp" } else { "image/jpeg" };
    Ok(([(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, "max-age=86400")], d).into_response())
}
async fn clip_delete(State(a): S, P(id): P<String>) -> R<Json<Value>> {
    std::fs::remove_dir_all(clips::path(&a, &id)?)?;
    Ok(Json(json!({})))
}
async fn clip_rename(State(a): S, P(id): P<String>, Json(v): Json<Value>) -> R<Json<Value>> {
    let mut c = clips::info(&a, &id)?;
    if let Some(n) = v["name"].as_str().map(str::trim).filter(|n| !n.is_empty()) {
        c["name"] = json!(n);
        app::save(&clips::path(&a, &id)?.join("clip.json"), &c)?;
    }
    Ok(Json(c))
}
/// Pictures of a video for the export, one JPEG after the other, cut to the size of the new video.
async fn clip_frames(State(a): S, P(id): P<String>, Query(q): Q) -> R<Response> {
    let c = clips::info(&a, &id)?;
    let g = |k: &str| q.get(k).and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0);
    let (w, h, fps, n, dur) = (g("w") as u32, g("h") as u32, g("fps") as u32, g("n") as u32, c["dur"].as_f64().unwrap_or(1.0).max(0.1));
    if !(16..=4096).contains(&w) || !(16..=4096).contains(&h) || !(1..=60).contains(&fps) || n == 0 || n > 60 * 60 * 20 {
        return Err(anyhow::anyhow!("bad frames").into());
    }
    let mut cmd = tokio::process::Command::from(clips::tool(&a, setup::FFMPEG));
    // A short video starts again from its beginning.
    cmd.args(["-loglevel", "error", "-stream_loop", "-1", "-ss", &format!("{:.4}", g("start").rem_euclid(dur)), "-i"]).arg(clips::path(&a, &id)?.join(c["file"].as_str().unwrap_or("")));
    cmd.args(["-map", "0:v:0", "-an", "-vf", &format!("fps={fps},scale={w}:{h}:force_original_aspect_ratio=increase:out_color_matrix=bt601:out_range=pc,crop={w}:{h}"), "-frames:v", &n.to_string(), "-c:v", "mjpeg", "-pix_fmt", "yuvj420p", "-q:v", "2", "-f", "image2pipe", "pipe:1"]);
    let mut p = cmd.stdout(std::process::Stdio::piped()).kill_on_drop(true).spawn()?;
    let out = p.stdout.take().ok_or_else(|| anyhow::anyhow!("no pictures"))?;
    let s = tokio_util::io::ReaderStream::with_capacity(out, 1 << 18).map(move |x| { let _keep = &p; x });
    Ok(([(header::CONTENT_TYPE, "application/octet-stream")], Body::from_stream(s)).into_response())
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
/// Opens one of a few known pages in the user's browser, or the page a clip came from.
async fn open_page(State(a): S, Json(v): Json<Value>) -> R<Json<Value>> {
    let url = match v["what"].as_str().unwrap_or("") {
        "pixabay" => "https://pixabay.com/api/docs/".to_string(),
        "coverr" => "https://coverr.co/developers".into(),
        "coverr-home" => "https://coverr.co/?utm_source=subtok&utm_medium=referral".into(),
        id => clips::info(&a, id)?["page"].as_str().filter(|p| ["https://pixabay.com/", "https://coverr.co/", "https://www.tiktok.com/", "https://vm.tiktok.com/"].iter().any(|s| p.starts_with(s)) && !p.contains(['"', ' '])).unwrap_or("").into(),
    };
    #[cfg(windows)]
    if !url.is_empty() {
        crate::window::browse(&url);
    }
    Ok(Json(json!({ "url": url })))
}
/// A saved video, to watch or to keep.
async fn video(P(name): P<String>, Query(q): Q, h: HeaderMap) -> R<Response> {
    let mut r = serve(web::video(&name)?, h).await?;
    if q.contains_key("keep") {
        let n = percent_encoding::utf8_percent_encode(&name, percent_encoding::NON_ALPHANUMERIC).to_string();
        r.headers_mut().insert(header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{n}").parse()?);
    }
    Ok(r)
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
