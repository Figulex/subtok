#![cfg_attr(windows, windows_subsystem = "windows")]
mod align;
mod app;
mod audio;
mod beat;
mod clips;
mod engine;
mod export;
mod fonts;
mod lyrics;
mod same;
mod server;
mod setup;
mod split;
mod web;
mod whisper;
#[cfg(windows)]
mod window;

use std::path::PathBuf;

const PORT: u16 = 47831;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let has = |f: &str| args.iter().any(|a| a == f);
    let root = std::env::var_os("SUBTOK_DATA").map(PathBuf::from).unwrap_or_else(|| dirs::data_local_dir().unwrap_or_else(|| ".".into()).join("Subtok"));
    if let Err(e) = run(root, has("--no-window")) {
        eprintln!("{e:#}");
        #[cfg(windows)]
        window::alert(&format!("Subtok could not start.\n\n{e:#}"));
        std::process::exit(1);
    }
}

/// The homelab version: open to other devices, but only with the code.
fn website(root: PathBuf) -> anyhow::Result<()> {
    let app = app::App::new(root)?;
    let door = std::sync::Arc::new(web::Door::new(&app)?);
    let router = server::router(app, PORT, std::sync::Arc::new(|| {}), Some(door));
    let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(3).enable_all().build()?;
    rt.block_on(async move { axum::serve(tokio::net::TcpListener::bind(("0.0.0.0", PORT)).await?, router).await })?;
    Ok(())
}

fn run(root: PathBuf, no_window: bool) -> anyhow::Result<()> {
    if web::on() {
        return website(root);
    }
    let listener = match std::net::TcpListener::bind(("127.0.0.1", PORT)) {
        Ok(l) => l,
        Err(_) => {
            // Already open? Then bring that window to the front.
            let url = format!("http://127.0.0.1:{PORT}/api");
            let a = lyrics::agent(2);
            if a.get(format!("{url}/ping")).call().ok().and_then(|mut r| r.body_mut().read_to_string().ok()).as_deref() == Some("subtok") {
                let _ = a.post(format!("{url}/raise")).header("x-lyric", "1").send_empty();
                return Ok(());
            }
            std::net::TcpListener::bind(("127.0.0.1", 0))?
        }
    };
    let port = listener.local_addr()?.port();
    let app = app::App::new(root)?;
    #[cfg(windows)]
    let (raise, win) = window::prepare();
    #[cfg(not(windows))]
    let raise: std::sync::Arc<dyn Fn() + Send + Sync> = std::sync::Arc::new(|| {});
    let router = server::router(app.clone(), port, raise, None);
    listener.set_nonblocking(true)?;
    let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(3).enable_all().build()?;
    let serve = async move { axum::serve(tokio::net::TcpListener::from_std(listener)?, router).await };
    let url = format!("http://127.0.0.1:{port}/");
    if no_window || cfg!(not(windows)) {
        println!("{url}");
        rt.block_on(serve)?;
        return Ok(());
    }
    #[cfg(windows)]
    {
        rt.spawn(serve);
        window::open(win, &url, app)?;
    }
    Ok(())
}
