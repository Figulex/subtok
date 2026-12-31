//! The Windows window around the program.
use crate::{app::App, clips::{self, TagAsk}};
use std::sync::Arc;
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoop, EventLoopBuilder, EventLoopProxy, EventLoopWindowTarget},
    window::{Icon, Window, WindowBuilder},
};
use wry::{NewWindowResponse, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows};

type Raise = Arc<dyn Fn() + Send + Sync>;
pub enum Ask {
    Raise,
    Tag(TagAsk),
}
pub fn prepare() -> (Raise, EventLoop<Ask>) {
    let el = EventLoopBuilder::<Ask>::with_user_event().build();
    let p = std::sync::Mutex::new(el.create_proxy());
    (Arc::new(move || { let _ = p.lock().unwrap().send_event(Ask::Raise); }), el)
}

fn icon() -> Option<Icon> {
    // An orange square with three lines of text on it.
    let n = 64usize;
    let mut px = vec![0u8; n * n * 4];
    for y in 0..n {
        for x in 0..n {
            let line = (y % 16 >= 6 && y % 16 < 11 && (10..54).contains(&y)) && x >= 12 && x < if y / 16 == 1 { 44 } else { 52 };
            let c = if line { [27, 20, 8, 255] } else { [242, 179, 91, 255] };
            px[(y * n + x) * 4..][..4].copy_from_slice(&c);
        }
    }
    Icon::from_rgba(px, n as u32, n as u32).ok()
}

/// The TikTok window. The user sees the real page there and can answer it if TikTok asks for something.
fn tag_window(at: &EventLoopWindowTarget<Ask>, ctx: &mut WebContext, args: &str, url: &str, app: &Arc<App>, raise: EventLoopProxy<Ask>) -> anyhow::Result<(WebView, Window)> {
    let window = WindowBuilder::new().with_title("TikTok, opened by Subtok").with_inner_size(LogicalSize::new(1000.0, 760.0)).with_window_icon(icon()).build(at)?;
    let a = app.clone();
    let view = WebViewBuilder::new_with_web_context(ctx)
        .with_additional_browser_args(args)
        .with_url(url)
        .with_initialization_script(include_str!("../ui/tiktok-list.js"))
        .with_ipc_handler(move |r| {
            // The list is ready, so the program comes to the front again.
            if clips::on_tiktok(&r.uri().to_string()) && clips::tag_found(&a, r.body()) {
                let _ = raise.send_event(Ask::Raise);
            }
        })
        .with_navigation_handler(|u| clips::on_tiktok(&u) || u == "about:blank")
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_download_started_handler(|_, _| false)
        .build(&window)?;
    Ok((view, window))
}

pub fn open(el: EventLoop<Ask>, url: &str, app: Arc<App>) -> anyhow::Result<()> {
    let window = WindowBuilder::new()
        .with_title("Subtok")
        .with_inner_size(LogicalSize::new(1440.0, 900.0))
        .with_min_inner_size(LogicalSize::new(980.0, 640.0))
        .with_background_color((38, 38, 38, 255))
        .with_window_icon(icon())
        .build(&el)?;
    let mut ctx = WebContext::new(Some(app.root.join("window")));
    let base = url.to_string();
    // The same settings that wry uses itself, a TikTok window that goes on loading behind this one, plus a port for tests/windows.py when it asks for one.
    let mut args = String::from("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --autoplay-policy=no-user-gesture-required");
    if let Some(p) = std::env::var("SUBTOK_DEBUG_PORT").ok().and_then(|p| p.parse::<u16>().ok()) {
        args += &format!(" --remote-debugging-port={p}");
    }
    let made = WebViewBuilder::new_with_web_context(&mut ctx)
        .with_additional_browser_args(args.clone())
        .with_url(url)
        .with_background_color((38, 38, 38, 255))
        .with_navigation_handler(move |u| u.starts_with(&base) || u == "about:blank")
        .build(&window);
    let view = match made {
        Ok(v) => Some(v),
        Err(e) => {
            // Without WebView2 the program still works in a normal browser tab.
            app.log(&format!("no WebView2 window: {e}"));
            window.set_visible(false);
            browse(url);
            alert("Windows is missing the WebView2 part that shows this program in its own window, so it opened in your browser.\n\nPress OK when you want to close the program.");
            return Ok(());
        }
    };
    let (p, p2) = (std::sync::Mutex::new(el.create_proxy()), el.create_proxy());
    *app.clips.tag_window.lock().unwrap() = Some(Box::new(move |a| { let _ = p.lock().unwrap().send_event(Ask::Tag(a)); }));
    // The view comes first, so it goes away before its window.
    let mut tag: Option<(WebView, Window)> = None;
    el.run(move |ev, at, flow| {
        let _keep = &view;
        *flow = ControlFlow::Wait;
        match ev {
            Event::UserEvent(Ask::Raise) => {
                window.set_minimized(false);
                window.set_focus();
            }
            Event::UserEvent(Ask::Tag(TagAsk::Open(name))) => {
                let url = format!("{}/tag/{}", clips::tiktok_site(), name.bytes().map(|b| if b.is_ascii_alphanumeric() || b == b'_' { (b as char).to_string() } else { format!("%{b:02X}") }).collect::<String>());
                let ok = match &tag {
                    Some((v, w)) => { w.set_minimized(false); w.set_focus(); v.load_url(&url).is_ok() }
                    None => match tag_window(at, &mut ctx, &args, &url, &app, p2.clone()) {
                        Ok(t) => { tag = Some(t); true }
                        Err(e) => { app.log(&format!("no TikTok window: {e:#}")); false }
                    },
                };
                app.clips.tag.lock().unwrap().open = ok;
            }
            Event::UserEvent(Ask::Tag(TagAsk::More)) => {
                if let Some((v, w)) = &tag {
                    // A minimised page loads nothing.
                    if w.is_minimized() { w.set_minimized(false); window.set_focus(); }
                    let _ = v.evaluate_script("window.scrollTo(0, document.documentElement.scrollHeight)");
                }
            }
            Event::UserEvent(Ask::Tag(TagAsk::Close)) => {
                tag = None;
                app.clips.tag.lock().unwrap().open = false;
            }
            Event::WindowEvent { event: WindowEvent::CloseRequested, window_id, .. } if window_id != window.id() => {
                tag = None;
                app.clips.tag.lock().unwrap().open = false;
            }
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                tag = None;
                app.stop_job.store(true, std::sync::atomic::Ordering::Relaxed);
                app.stop_setup.store(true, std::sync::atomic::Ordering::Relaxed);
                // A half-saved video is removed.
                app.export.lock().unwrap().take();
                // Give the listening program a moment to stop.
                window.set_visible(false);
                for _ in 0..30 {
                    if !app.job.lock().unwrap().running { break; }
                    std::thread::sleep(std::time::Duration::from_millis(100));
                }
                *flow = ControlFlow::Exit;
            }
            _ => {}
        }
    });
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}
#[link(name = "user32")]
extern "system" {
    fn MessageBoxW(h: isize, text: *const u16, title: *const u16, kind: u32) -> i32;
}
#[link(name = "shell32")]
extern "system" {
    fn ShellExecuteW(h: isize, op: *const u16, file: *const u16, args: *const u16, dir: *const u16, show: i32) -> isize;
}
pub fn alert(s: &str) {
    unsafe { MessageBoxW(0, wide(s).as_ptr(), wide("Subtok").as_ptr(), 0x40) };
}
pub fn browse(url: &str) {
    unsafe { ShellExecuteW(0, wide("open").as_ptr(), wide(url).as_ptr(), std::ptr::null(), std::ptr::null(), 1) };
}
