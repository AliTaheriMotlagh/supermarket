//! Desktop shell for the store system. One installer, two modes chosen on first start:
//!
//! - **server**: this computer is the store server. The app runs the Node server (bundled as a
//!   sidecar, with the server code and built web app as resources) on its own data folder, and opens
//!   it. Registers and other PCs on the network connect to it.
//! - **client**: a register or back-office PC. The app opens the store server's address.
//!
//! The window only ever shows the setup page or the store server's own pages. Receipts and shift
//! reports print without a dialog on Windows (WebView2 `PrintAsync` to the default printer); other
//! documents, and everything on macOS, open the print dialog. New versions are installed only when
//! someone asks for one («بررسی به‌روزرسانی»): signed updates from the store's download site, with a
//! progress bar, the store working on until the download is complete.
//!
//! Everything works without the internet, on the store's network alone. A register finds the store
//! server by itself (and again when the server's address changes); the app starts with the computer;
//! the server computer does not sleep while it serves; the server can restore a backup and copy its
//! daily backups to a second folder (another drive or a flash disk).
//!
//! Any computer can also open the **demo store**: a second server on this computer only, with its own
//! data folder full of sample data, in its own window. It never touches the real store's data and can
//! be reset to its first state at any time.

use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::webview::DownloadEvent;
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_autostart::{ManagerExt, MacosLauncher};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::UpdaterExt;

const DEFAULT_PORT: u16 = 3000;
/// The demo store listens on this computer only, on its own port.
const DEMO_PORT: u16 = 3099;

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(rename_all = "camelCase")]
struct DesktopConfig {
    /// "server" or "client"; none until chosen on the setup page.
    mode: Option<String>,
    /// Client mode: the store server, e.g. http://192.168.1.10:3000
    server_url: Option<String>,
    /// Server mode: the port registers connect to.
    port: Option<u16>,
    /// Server mode: load the demo store into an empty database.
    seed_demo: Option<bool>,
    /// Client mode: the store name the server reported, to find the same store again.
    server_store: Option<String>,
    /// Server mode: a second folder for copies of the daily backups.
    backup_copy_dir: Option<String>,
    /// Where the main window was when the app last closed.
    window: Option<WindowPlace>,
}

/// The main window's place on screen, in physical pixels; `maximized` keeps the size it returns to.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct WindowPlace {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
}

/// Whether a saved place still shows on one of the monitors connected now (a monitor may be
/// gone): enough of the window's top, where its title bar is, must lie on one of them.
fn fits(place: &WindowPlace, monitors: &[(i32, i32, u32, u32)]) -> bool {
    const GRIP: i32 = 120;
    place.width >= 400
        && place.height >= 300
        && monitors.iter().any(|&(x, y, w, h)| {
            let (right, bottom) = (x + w as i32, y + h as i32);
            place.x + GRIP <= right && place.x + place.width as i32 - GRIP >= x && place.y >= y && place.y + 40 <= bottom
        })
}

#[derive(Default)]
struct AppState {
    server: Mutex<Option<Child>>,
    /// The demo store's server, while it runs.
    demo: Mutex<Option<Child>>,
    /// The only origin besides the setup page the window may show, e.g. http://127.0.0.1:3000
    origin: Mutex<Option<String>>,
    /// Print windows that print without a dialog (receipts), by window label.
    quiet_prints: Mutex<HashMap<String, bool>>,
    /// The main window's place as it moves, saved when the app closes.
    place: Mutex<Option<WindowPlace>>,
    /// Files the pages saved in the Downloads folder: only these may be opened or shown from a page.
    saved: Mutex<Vec<PathBuf>>,
    /// A store server still shutting down after a change of mode: a new one waits for it, so the
    /// port is free again.
    stopping: Mutex<Option<std::thread::JoinHandle<()>>>,
}

static PRINT_JOBS: AtomicU64 = AtomicU64::new(0);

// ———————————————————————————————— Configuration

fn config_path(app: &AppHandle) -> PathBuf {
    app.path().app_config_dir().expect("config dir").join("desktop.json")
}

fn load_config(app: &AppHandle) -> DesktopConfig {
    fs::read_to_string(config_path(app))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_config(app: &AppHandle, config: &DesktopConfig) -> Result<(), String> {
    let path = config_path(app);
    fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    fs::write(&path, serde_json::to_string_pretty(config).unwrap()).map_err(|e| e.to_string())
}

/// "192.168.1.10", "192.168.1.10:3000" or a full URL → "http://192.168.1.10:3000".
fn normalize_server(input: &str) -> Result<String, String> {
    let raw = input.trim().trim_end_matches('/');
    let with_scheme = if raw.contains("://") { raw.to_string() } else { format!("http://{raw}") };
    let url = Url::parse(&with_scheme).map_err(|_| "نشانی سرور نامعتبر است".to_string())?;
    let host = url.host_str().ok_or("نشانی سرور نامعتبر است")?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("نشانی سرور باید با http شروع شود".into());
    }
    Ok(format!("{}://{}:{}", url.scheme(), host, url.port().unwrap_or(DEFAULT_PORT)))
}

fn origin_of(url: &Url) -> Option<String> {
    Some(format!("{}://{}:{}", url.scheme(), url.host_str()?, url.port_or_known_default()?))
}

// ———————————————————————————————— Windows and navigation

fn setup_url(error: Option<&str>) -> Url {
    let base = if cfg!(windows) { "http://tauri.localhost/index.html" } else { "tauri://localhost/index.html" };
    let mut url = Url::parse(base).unwrap();
    if let Some(e) = error {
        url.query_pairs_mut().append_pair("error", e);
    }
    url
}

fn is_setup_page(url: &Url) -> bool {
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost") || url.scheme() == "about"
}

/// The window may show the setup page and the store server, nothing else.
fn may_navigate(app: &AppHandle, url: &Url) -> bool {
    if is_setup_page(url) {
        return true;
    }
    let allowed = app.state::<AppState>().origin.lock().unwrap().clone();
    allowed.is_some() && origin_of(url) == allowed
}

/// The store's pages that may print, open windows and save files: the store server's, and the demo
/// store's (its own window, on this computer only).
fn is_store_page(app: &AppHandle, url: &Url) -> bool {
    let target = origin_of(url);
    if target.is_none() {
        return false;
    }
    let allowed = app.state::<AppState>().origin.lock().unwrap().clone();
    target == allowed || target == Some(format!("http://127.0.0.1:{DEMO_PORT}"))
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

fn show(app: &AppHandle, url: Url) {
    if let Some(w) = main_window(app) {
        let _ = w.navigate(url);
        let _ = w.set_focus();
    }
}

fn show_setup(app: &AppHandle, error: Option<&str>) {
    show(app, setup_url(error));
}

/// Saves every download in the Downloads folder, next to (never over) a file of the same name:
/// «کالاها.xlsx», then «کالاها (2).xlsx».
fn downloads_handler(app: AppHandle) -> impl Fn(tauri::Webview, DownloadEvent<'_>) -> bool + Send + Sync + 'static {
    move |_webview, event| {
        if let DownloadEvent::Requested { destination, .. } = event {
            if let Ok(dir) = app.path().download_dir() {
                let name = destination.file_name().map(|n| n.to_owned()).unwrap_or_else(|| "download".into());
                *destination = unique_path(&dir, &name.to_string_lossy());
            }
        }
        true
    }
}

/// A file name a page asked for, safe to use in the Downloads folder: no folders, no characters
/// Windows or macOS refuse, never empty or hidden.
fn safe_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || "/\\:*?\"<>|".contains(c) { '_' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_start_matches('.').trim_end_matches(['.', ' ']);
    let short: String = trimmed.chars().take(150).collect();
    if short.is_empty() { "download".into() } else { short }
}

/// %D8%A7… → the text it encodes (header values carry only ASCII).
fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(b) = u8::from_str_radix(&input[i + 1..i + 3], 16) {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn unique_path(dir: &std::path::Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    (2..10_000)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|p| !p.exists())
        .unwrap_or(first)
}

/// The webview's HTTP cache (files only: sign-ins, settings and local storage live elsewhere).
fn web_cache_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    #[cfg(target_os = "macos")]
    if let Ok(d) = app.path().app_cache_dir() {
        dirs.push(d.join("WebKit").join("NetworkCache"));
    }
    #[cfg(windows)]
    if let Ok(d) = app.path().app_local_data_dir() {
        let profile = d.join("EBWebView").join("Default");
        dirs.push(profile.join("Cache"));
        dirs.push(profile.join("Code Cache"));
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    let _ = app;
    dirs
}

/// Empties the webview's HTTP cache before the first window opens. After an update a cached page of
/// the previous version would load code files the new version no longer has («Unexpected Application
/// Error … not a valid JavaScript MIME type»); the server now forbids caching its pages, but copies
/// cached by earlier versions stay until they are removed here. Everything comes from the store's
/// own server, so starting with an empty cache costs nothing.
fn clear_web_cache(app: &AppHandle) {
    for dir in web_cache_dirs(app) {
        let _ = fs::remove_dir_all(&dir);
    }
}

fn build_main_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let nav = app.clone();
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("سوپرمارکت")
        .inner_size(1280.0, 800.0)
        .min_inner_size(1000.0, 640.0)
        .on_navigation(move |url| may_navigate(&nav, url))
        .on_download(downloads_handler(app.clone()))
        // Files dropped on the window go to the page (the file viewer, imports), not to Tauri.
        .disable_drag_drop_handler()
        .build()?;
    // Back where it was when the app closed, if that monitor is still there; maximized the first time.
    let monitors: Vec<(i32, i32, u32, u32)> = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| (m.position().x, m.position().y, m.size().width, m.size().height))
        .collect();
    match load_config(app).window.filter(|p| fits(p, &monitors)) {
        Some(p) => {
            let _ = window.set_size(PhysicalSize::new(p.width, p.height));
            let _ = window.set_position(PhysicalPosition::new(p.x, p.y));
            if p.maximized {
                let _ = window.maximize();
            }
            *app.state::<AppState>().place.lock().unwrap() = Some(p);
        }
        None => {
            let _ = window.maximize();
        }
    }
    let watcher = app.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => remember_place(&watcher),
        WindowEvent::CloseRequested { .. } => save_place(&watcher),
        _ => {}
    });
    Ok(window)
}

/// Notes the main window's place; a maximized or minimized window keeps the size it returns to.
fn remember_place(app: &AppHandle) {
    let Some(w) = main_window(app) else { return };
    if w.is_minimized().unwrap_or(false) {
        return;
    }
    let maximized = w.is_maximized().unwrap_or(false);
    let state = app.state::<AppState>();
    let mut place = state.place.lock().unwrap();
    if maximized {
        if let Some(p) = place.as_mut() {
            p.maximized = true;
        } else if let (Ok(pos), Ok(size)) = (w.outer_position(), w.inner_size()) {
            *place = Some(WindowPlace { x: pos.x, y: pos.y, width: size.width, height: size.height, maximized: true });
        }
        return;
    }
    if let (Ok(pos), Ok(size)) = (w.outer_position(), w.inner_size()) {
        *place = Some(WindowPlace { x: pos.x, y: pos.y, width: size.width, height: size.height, maximized: false });
    }
}

fn save_place(app: &AppHandle) {
    let place = *app.state::<AppState>().place.lock().unwrap();
    if let Some(p) = place {
        let mut config = load_config(app);
        if config.window != Some(p) {
            config.window = Some(p);
            let _ = save_config(app, &config);
        }
    }
}

// ———————————————————————————————— The store server (server mode)

fn log_file(app: &AppHandle) -> Option<(PathBuf, File)> {
    let dir = app.path().app_log_dir().ok()?;
    fs::create_dir_all(&dir).ok()?;
    let path = dir.join("server.log");
    let file = OpenOptions::new().create(true).append(true).open(&path).ok()?;
    Some((path, file))
}

fn log_tail(path: &PathBuf, lines: usize) -> String {
    let text = fs::read_to_string(path).unwrap_or_default();
    let all: Vec<&str> = text.lines().collect();
    all[all.len().saturating_sub(lines)..].join("\n")
}

/// The bundled Node runtime sits next to this executable.
fn node_path() -> PathBuf {
    let exe = std::env::current_exe().expect("current exe");
    exe.parent().unwrap().join(if cfg!(windows) { "node.exe" } else { "node" })
}

/// Stops the server cleanly: closing its stdin makes it shut the database down; killed after 10 s.
fn stop_server(app: &AppHandle) {
    let child = app.state::<AppState>().server.lock().unwrap().take();
    stop_child(child);
    let stopping = app.state::<AppState>().stopping.lock().unwrap().take();
    if let Some(handle) = stopping {
        let _ = handle.join();
    }
}

/// Closes a server's stdin (it then shuts its database down cleanly), and kills it after 10 seconds.
fn stop_child(child: Option<Child>) {
    if let Some(mut child) = child {
        drop(child.stdin.take());
        let until = Instant::now() + Duration::from_secs(10);
        while Instant::now() < until {
            if let Ok(Some(_)) = child.try_wait() {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn healthy(addr: &SocketAddr) -> bool {
    let Ok(mut stream) = TcpStream::connect_timeout(addr, Duration::from_secs(2)) else { return false };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    if stream.write_all(b"GET /api/health HTTP/1.0\r\nHost: localhost\r\n\r\n").is_err() {
        return false;
    }
    let mut head = [0u8; 16];
    matches!(stream.read(&mut head), Ok(n) if n >= 12 && head[9..12] == *b"200")
}

/// The bundled Node running one of the server's scripts (main.ts, cli.ts) on this computer's data.
fn server_command(app: &AppHandle, config: &DesktopConfig, script: &str) -> Command {
    let resources = app.path().resource_dir().expect("resource dir").join("app");
    let data = app.path().app_data_dir().expect("data dir");
    let mut cmd = Command::new(node_path());
    cmd.arg("--disable-warning=ExperimentalWarning")
        .arg(resources.join("src").join("server").join(script))
        .current_dir(&resources)
        .env("DATA_DIR", data.join("db"))
        .env("BACKUP_DIR", data.join("backups"))
        .env("WEB_ROOT", resources.join("dist").join("web"));
    if let Some(dir) = &config.backup_copy_dir {
        cmd.env("BACKUP_COPY_DIR", dir);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

/// The store server must not sleep while registers depend on it (the screen may still turn off).
fn keep_awake() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        #[cfg(windows)]
        std::thread::spawn(|| {
            use windows::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_SYSTEM_REQUIRED};
            // Holds while this thread lives, i.e. until the app exits.
            unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) };
            loop {
                std::thread::park();
            }
        });
        #[cfg(target_os = "macos")]
        {
            let _ = Command::new("/usr/bin/caffeinate").args(["-i", "-w", &std::process::id().to_string()]).spawn();
        }
    });
}

fn start_server(app: &AppHandle, config: &DesktopConfig) {
    stop_server(app);
    let port = config.port.unwrap_or(DEFAULT_PORT);
    let Some((log_path, log)) = log_file(app) else {
        return show_setup(app, Some("پوشه گزارش برنامه ساخته نشد"));
    };
    let mut cmd = server_command(app, config, "main.ts");
    cmd.env("PORT", port.to_string())
        .env("HOST", "0.0.0.0")
        .env("SEED_DEMO", if config.seed_demo.unwrap_or(false) { "true" } else { "false" })
        .env("STOP_ON_STDIN_CLOSE", "1")
        .stdin(Stdio::piped())
        .stdout(log.try_clone().map(Stdio::from).unwrap_or(Stdio::null()))
        .stderr(Stdio::from(log));
    keep_awake();
    let child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => return show_setup(app, Some(&format!("اجرای سرور ممکن نشد: {e}"))),
    };
    *app.state::<AppState>().server.lock().unwrap() = Some(child);
    let origin = format!("http://127.0.0.1:{port}");
    *app.state::<AppState>().origin.lock().unwrap() = Some(origin.clone());

    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    let until = Instant::now() + Duration::from_secs(90);
    while Instant::now() < until {
        if healthy(&addr) {
            return show(app, Url::parse(&format!("{origin}/")).unwrap());
        }
        let exited = app
            .state::<AppState>()
            .server
            .lock()
            .unwrap()
            .as_mut()
            .map(|c| matches!(c.try_wait(), Ok(Some(_))))
            .unwrap_or(true);
        if exited {
            break;
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    stop_server(app);
    let message = format!("سرور فروشگاه اجرا نشد.\n\n{}\n\n(گزارش کامل: {})", log_tail(&log_path, 12), log_path.display());
    show_setup(app, Some(&message));
}

// ———————————————————————————————— The demo store

fn demo_data_dir(app: &AppHandle) -> PathBuf {
    app.path().app_data_dir().expect("data dir").join("demo")
}

/// Our demo server answers on the demo port (another program on that port does not count).
fn demo_running(addr: &SocketAddr) -> bool {
    let Ok(mut stream) = TcpStream::connect_timeout(addr, Duration::from_secs(2)) else { return false };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    if stream.write_all(b"GET /api/health HTTP/1.0\r\nHost: localhost\r\n\r\n").is_err() {
        return false;
    }
    let mut response = String::new();
    let _ = stream.read_to_string(&mut response);
    is_demo_health(&response)
}

fn is_demo_health(response: &str) -> bool {
    let ok = response.lines().next().is_some_and(|status| status.split(' ').nth(1) == Some("200"));
    ok && response.contains("\"app\":\"supermarket\"") && response.contains("\"demo\":true")
}

fn stop_demo(app: &AppHandle) {
    let child = app.state::<AppState>().demo.lock().unwrap().take();
    stop_child(child);
}

/// Starts the demo store if it is not running (first start loads the sample data: about half a minute).
fn start_demo(app: &AppHandle) -> Result<(), String> {
    let addr: SocketAddr = ([127, 0, 0, 1], DEMO_PORT).into();
    if demo_running(&addr) {
        return Ok(());
    }
    stop_demo(app);
    if TcpStream::connect_timeout(&addr, Duration::from_millis(500)).is_ok() {
        return Err(format!("درگاه {DEMO_PORT} را برنامه دیگری گرفته است؛ فروشگاه نمونه باز نشد"));
    }
    let dir = demo_data_dir(app);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let log = OpenOptions::new().create(true).append(true).open(dir.join("server.log")).map_err(|e| e.to_string())?;
    let mut cmd = server_command(app, &DesktopConfig::default(), "main.ts");
    cmd.env("DATA_DIR", dir.join("db"))
        .env("BACKUP_DIR", dir.join("backups"))
        .env_remove("BACKUP_COPY_DIR")
        .env("PORT", DEMO_PORT.to_string())
        .env("HOST", "127.0.0.1")
        .env("HTTPS_PORT", "0")
        .env("SEED_DEMO", "true")
        .env("ADMIN_PASSWORD", "admin1234")
        .env("STOP_ON_STDIN_CLOSE", "1")
        .stdin(Stdio::piped())
        .stdout(log.try_clone().map(Stdio::from).unwrap_or(Stdio::null()))
        .stderr(Stdio::from(log));
    let child = cmd.spawn().map_err(|e| format!("اجرای فروشگاه نمونه ممکن نشد: {e}"))?;
    *app.state::<AppState>().demo.lock().unwrap() = Some(child);
    let until = Instant::now() + Duration::from_secs(180);
    while Instant::now() < until {
        if demo_running(&addr) {
            return Ok(());
        }
        let exited = app
            .state::<AppState>()
            .demo
            .lock()
            .unwrap()
            .as_mut()
            .map(|c| matches!(c.try_wait(), Ok(Some(_))))
            .unwrap_or(true);
        if exited {
            break;
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    stop_demo(app);
    Err(format!("فروشگاه نمونه اجرا نشد.\n\n{}", log_tail(&dir.join("server.log"), 12)))
}

fn show_demo_window(app: &AppHandle) -> Result<(), String> {
    let url = Url::parse(&format!("http://127.0.0.1:{DEMO_PORT}/")).unwrap();
    if let Some(w) = app.get_webview_window("demo") {
        let _ = w.navigate(url);
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    let origin = origin_of(&url);
    WebviewWindowBuilder::new(app, "demo", WebviewUrl::External(url))
        .title("فروشگاه نمونه (نسخه نمایشی)")
        .inner_size(1280.0, 800.0)
        .min_inner_size(360.0, 600.0)
        .on_navigation(move |u| origin_of(u) == origin)
        .on_download(downloads_handler(app.clone()))
        .disable_drag_drop_handler()
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Opens the demo store in its own window; `reset` first throws its data away for a fresh sample store.
#[tauri::command]
async fn open_demo_store(app: AppHandle, reset: Option<bool>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if reset.unwrap_or(false) {
            if let Some(w) = app.get_webview_window("demo") {
                let _ = w.close();
            }
            stop_demo(&app);
            let dir = demo_data_dir(&app);
            if dir.exists() {
                fs::remove_dir_all(&dir).map_err(|e| format!("پاک کردن فروشگاه نمونه ممکن نشد: {e}"))?;
            }
        }
        start_demo(&app)?;
        show_demo_window(&app)
    })
    .await
    .map_err(|e| e.to_string())?
}

// ———————————————————————————————— Client mode

fn connect(app: &AppHandle, server: &str) {
    let url = Url::parse(server).unwrap();
    *app.state::<AppState>().origin.lock().unwrap() = origin_of(&url);
    show(app, url);
}

/// Opens the saved store server; when it does not answer (the server computer got a new address from
/// the router), looks for the same store on the network and follows it.
fn start_client(app: &AppHandle, config: &DesktopConfig) {
    let Some(server) = config.server_url.clone() else { return show_setup(app, None) };
    let url = Url::parse(&server).unwrap();
    let addr = url.socket_addrs(|| Some(DEFAULT_PORT)).ok().and_then(|a| a.into_iter().next());
    if addr.is_some_and(|a| probe(&a, Duration::from_secs(2)).is_some()) {
        return connect(app, &server);
    }
    let port = url.port().unwrap_or(DEFAULT_PORT);
    let found = find_servers_on_lan(port);
    let same = found.iter().find(|f| config.server_store.is_some() && Some(&f.store) == config.server_store.as_ref());
    // One store, perhaps seen through several network adapters of the same computer.
    let one_store = !found.is_empty() && found.iter().all(|f| f.store == found[0].store);
    let pick = same.or(if one_store { found.first() } else { None });
    if let Some(f) = pick {
        let mut moved = config.clone();
        moved.server_url = Some(f.url.clone());
        moved.server_store = Some(f.store.clone());
        let _ = save_config(app, &moved);
        return connect(app, &f.url);
    }
    show_setup(
        app,
        Some(&format!(
            "سرور فروشگاه در {server} پاسخ نمی‌دهد و در شبکه هم پیدا نشد. روشن بودن رایانه سرور، باز بودن برنامه روی آن و اتصال شبکه را بررسی کنید."
        )),
    );
}

// ———————————————————————————————— Finding the store server on the network

#[derive(Serialize, Clone, Debug)]
struct FoundServer {
    url: String,
    store: String,
}

/// Asks `addr` for /api/health; the store's name when it is this app's server.
fn probe(addr: &SocketAddr, connect_timeout: Duration) -> Option<String> {
    let mut stream = TcpStream::connect_timeout(addr, connect_timeout).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(3))).ok()?;
    stream.write_all(format!("GET /api/health HTTP/1.0\r\nHost: {addr}\r\n\r\n").as_bytes()).ok()?;
    let mut buf = Vec::new();
    stream.take(64 * 1024).read_to_end(&mut buf).ok()?;
    parse_health(&String::from_utf8_lossy(&buf))
}

fn parse_health(response: &str) -> Option<String> {
    let (head, body) = response.split_once("\r\n\r\n")?;
    if !head.starts_with("HTTP/1.1 200") && !head.starts_with("HTTP/1.0 200") {
        return None;
    }
    let json: serde_json::Value = serde_json::from_str(body.trim()).ok()?;
    let ours = json.get("app").and_then(|a| a.as_str()) == Some("supermarket")
        // Version 0.1.0 servers answer without "app".
        || (json.get("ok") == Some(&serde_json::Value::Bool(true)) && json.get("db").is_some());
    ours.then(|| json.get("store").and_then(|s| s.as_str()).unwrap_or("").to_string())
}

/// Every address of this computer's private IPv4 networks (each /24 around its own address).
fn lan_candidates() -> Vec<Ipv4Addr> {
    let mut out = Vec::new();
    for iface in if_addrs::get_if_addrs().unwrap_or_default() {
        if iface.is_loopback() {
            continue;
        }
        if let IpAddr::V4(ip) = iface.ip() {
            if !ip.is_private() {
                continue;
            }
            let [a, b, c, _] = ip.octets();
            for d in 1..=254u8 {
                let candidate = Ipv4Addr::new(a, b, c, d);
                if !out.contains(&candidate) {
                    out.push(candidate);
                }
            }
        }
    }
    out
}

/// The store servers answering on `port` in this computer's networks (a few seconds).
fn find_servers_on_lan(port: u16) -> Vec<FoundServer> {
    let candidates = lan_candidates();
    let found = Mutex::new(Vec::new());
    std::thread::scope(|scope| {
        for chunk in candidates.chunks(8) {
            let found = &found;
            scope.spawn(move || {
                for ip in chunk {
                    if let Some(store) = probe(&SocketAddr::from((*ip, port)), Duration::from_millis(400)) {
                        found.lock().unwrap().push(FoundServer { url: format!("http://{ip}:{port}"), store });
                    }
                }
            });
        }
    });
    let mut servers = found.into_inner().unwrap();
    servers.sort_by(|a, b| a.url.cmp(&b.url));
    servers
}

fn start(app: &AppHandle) {
    let config = load_config(app);
    match config.mode.as_deref() {
        Some("server") => start_server(app, &config),
        Some("client") => start_client(app, &config),
        _ => show_setup(app, None),
    }
}

// ———————————————————————————————— Commands

#[tauri::command]
fn desktop_info(app: AppHandle) -> serde_json::Value {
    let config = load_config(&app);
    serde_json::json!({
        "config": config,
        "dataDir": app.path().app_data_dir().ok(),
        "logDir": app.path().app_log_dir().ok(),
        "version": app.package_info().version.to_string(),
        "platform": std::env::consts::OS,
    })
}

#[tauri::command]
fn choose_mode(
    app: AppHandle,
    mode: String,
    server_url: Option<String>,
    port: Option<u16>,
    seed_demo: Option<bool>,
) -> Result<(), String> {
    let mut config = load_config(&app);
    match mode.as_str() {
        "server" => {
            config.port = Some(port.unwrap_or(DEFAULT_PORT));
            config.seed_demo = seed_demo;
        }
        "client" => {
            let server = normalize_server(server_url.as_deref().unwrap_or(""))?;
            let url = Url::parse(&server).map_err(|e| e.to_string())?;
            let addr = url.socket_addrs(|| Some(DEFAULT_PORT)).ok().and_then(|a| a.into_iter().next());
            config.server_store = addr.and_then(|a| probe(&a, Duration::from_secs(3)));
            config.server_url = Some(server);
        }
        _ => return Err("حالت نامعتبر است".into()),
    }
    config.mode = Some(mode);
    save_config(&app, &config)?;
    // A register or the store server is ready as soon as the computer is turned on.
    let _ = app.autolaunch().enable();
    std::thread::spawn(move || start(&app));
    Ok(())
}

#[tauri::command]
fn retry(app: AppHandle) {
    std::thread::spawn(move || start(&app));
}

#[tauri::command]
fn reset_mode(app: AppHandle) -> Result<(), String> {
    let mut config = load_config(&app);
    config.mode = None;
    save_config(&app, &config)?;
    // The store server stops at once as far as the window is concerned (it may no longer show its
    // pages), and shuts down in the background; a server chosen again on the setup page waits for it.
    let state = app.state::<AppState>();
    let child = state.server.lock().unwrap().take();
    *state.origin.lock().unwrap() = None;
    *state.stopping.lock().unwrap() = Some(std::thread::spawn(move || stop_child(child)));
    std::thread::spawn(move || {
        // The choice of mode shows in the main window: bring it forward (it may sit behind the demo
        // store's window, or be minimized), and close windows of the store's pages it opened.
        for (label, w) in app.webview_windows() {
            if label.starts_with("page-") {
                let _ = w.close();
            }
        }
        if let Some(w) = main_window(&app) {
            let _ = w.unminimize();
            let _ = w.show();
        }
        show_setup(&app, None);
    });
    Ok(())
}

/// Looks for store servers on this computer's networks, for the setup page.
#[tauri::command]
async fn find_servers(port: Option<u16>) -> Vec<FoundServer> {
    let port = port.unwrap_or(DEFAULT_PORT);
    tauri::async_runtime::spawn_blocking(move || find_servers_on_lan(port)).await.unwrap_or_default()
}

fn require_server(app: &AppHandle) -> Result<DesktopConfig, String> {
    let config = load_config(app);
    if config.mode.as_deref() != Some("server") {
        return Err("این کار فقط روی رایانه سرور فروشگاه انجام می‌شود".into());
    }
    Ok(config)
}

/// Replaces the store's data with a backup file the user picks. The current data is kept aside (next
/// to the data folder), never deleted. Returns false when the user cancels.
#[tauri::command]
async fn restore_backup(app: AppHandle) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        // Also on a fresh install (a new or reinstalled server computer): the computer becomes the server.
        let mut config = load_config(&app);
        if config.mode.as_deref() == Some("client") {
            return Err("این کار فقط روی رایانه سرور فروشگاه انجام می‌شود".into());
        }
        let backups = app.path().app_data_dir().map_err(|e| e.to_string())?.join("backups");
        let Some(file) = app
            .dialog()
            .file()
            .set_title("انتخاب فایل پشتیبان")
            .add_filter("پشتیبان سوپرمارکت", &["gz"])
            .set_directory(backups)
            .blocking_pick_file()
        else {
            return Ok(false);
        };
        let path = file.into_path().map_err(|e| e.to_string())?;
        let sure = app
            .dialog()
            .message(format!(
                "داده‌های فعلی فروشگاه کنار گذاشته و داده‌های این پشتیبان جایگزین آن می‌شود:\n\n{}\n\nصندوق‌ها تا پایان کار (حدود یک دقیقه) به سرور دسترسی ندارند.",
                path.display()
            ))
            .title("بازگردانی از پشتیبان")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("بازگردانی".into(), "انصراف".into()))
            .blocking_show();
        if !sure {
            return Ok(false);
        }
        stop_server(&app);
        if config.mode.is_none() {
            config.mode = Some("server".into());
            config.port.get_or_insert(DEFAULT_PORT);
            config.seed_demo = Some(false);
        }
        let output = server_command(&app, &config, "cli.ts").arg("restore").arg(&path).arg("--force").output();
        let failure = match output {
            Ok(o) if o.status.success() => None,
            Ok(o) => Some(String::from_utf8_lossy(&o.stderr).lines().rev().take(6).collect::<Vec<_>>().join("\n")),
            Err(e) => Some(e.to_string()),
        };
        if let Some(reason) = &failure {
            app.dialog()
                .message(format!("بازگردانی انجام نشد؛ داده‌های قبلی دست نخورده است.\n\n{reason}"))
                .kind(MessageDialogKind::Error)
                .blocking_show();
        }
        if failure.is_none() {
            save_config(&app, &config)?;
            let _ = app.autolaunch().enable();
        }
        let handle = app.clone();
        std::thread::spawn(move || start(&handle));
        Ok(failure.is_none())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Picks (or, with `clear`, removes) the second folder for backup copies; the server restarts to use
/// it. Returns the folder now in use.
#[tauri::command]
async fn choose_backup_copy_dir(app: AppHandle, clear: Option<bool>) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut config = require_server(&app)?;
        if clear.unwrap_or(false) {
            config.backup_copy_dir = None;
        } else {
            let Some(dir) = app.dialog().file().set_title("پوشه دوم پشتیبان").blocking_pick_folder() else {
                return Ok(config.backup_copy_dir);
            };
            config.backup_copy_dir = Some(dir.into_path().map_err(|e| e.to_string())?.display().to_string());
        }
        save_config(&app, &config)?;
        let handle = app.clone();
        std::thread::spawn(move || start(&handle));
        Ok(config.backup_copy_dir)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Opens a print view of the store server in its own window; the page calls `print_ready` when its
/// data is on screen. `quiet` (receipts, shift reports): on Windows the window stays off screen and
/// prints to the default printer without a dialog, then closes.
#[tauri::command]
fn print_url(app: AppHandle, url: String, quiet: Option<bool>) -> Result<(), String> {
    let target = Url::parse(&url).map_err(|e| e.to_string())?;
    if !is_store_page(&app, &target) {
        return Err("only the store server's pages can be printed".into());
    }
    let quiet = quiet.unwrap_or(false) && cfg!(windows);
    let label = format!("print-{}", PRINT_JOBS.fetch_add(1, Ordering::Relaxed));
    app.state::<AppState>().quiet_prints.lock().unwrap().insert(label.clone(), quiet);
    let nav = app.clone();
    let mut builder = WebviewWindowBuilder::new(&app, label, WebviewUrl::External(target))
        .title("چاپ")
        .inner_size(520.0, 760.0)
        .on_navigation(move |u| may_navigate(&nav, u))
        .on_download(downloads_handler(app.clone()));
    if quiet {
        builder = builder.position(-32000.0, -32000.0).skip_taskbar(true).focused(false);
    }
    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

/// Opens a page of the store server in a window of its own (`label`: one window per purpose; opening
/// it again brings it forward). `second_screen`: full screen on a monitor other than the main
/// window's, for the customer display; on a single monitor it opens as an ordinary window.
#[tauri::command]
fn open_window(app: AppHandle, url: String, label: String, title: String, second_screen: Option<bool>) -> Result<(), String> {
    let target = Url::parse(&url).map_err(|e| e.to_string())?;
    if !is_store_page(&app, &target) {
        return Err("only the store server's pages can be opened".into());
    }
    if !label.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("bad window label".into());
    }
    let label = format!("page-{label}");
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.navigate(target);
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    let other = if second_screen.unwrap_or(false) {
        let here = main_window(&app).and_then(|w| w.current_monitor().ok().flatten());
        app.available_monitors()
            .unwrap_or_default()
            .into_iter()
            .find(|m| here.as_ref().map_or(true, |h| m.position() != h.position()))
    } else {
        None
    };
    let nav = app.clone();
    let mut builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(target))
        .title(title)
        .inner_size(1024.0, 700.0)
        .on_navigation(move |u| may_navigate(&nav, u))
        .on_download(downloads_handler(app.clone()));
    if let Some(m) = &other {
        let scale = m.scale_factor();
        let p = m.position().to_logical::<f64>(scale);
        builder = builder.position(p.x, p.y).fullscreen(true).focused(false);
    }
    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn print_ready(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let quiet = app.state::<AppState>().quiet_prints.lock().unwrap().remove(window.label()).unwrap_or(false);
    if quiet {
        silent_print(window)
    } else {
        window.print().map_err(|e| e.to_string())
    }
}

/// WebView2 Print (ICoreWebView2_16): the page goes to the default printer with no dialog; the window closes
/// when the job has been handed to the printer.
#[cfg(windows)]
fn silent_print(window: WebviewWindow) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_16};
    use webview2_com::PrintCompletedHandler;
    use windows_core::Interface;
    let closer = window.clone();
    window
        .with_webview(move |webview| unsafe {
            let print = || -> windows_core::Result<()> {
                let core = webview.controller().CoreWebView2()?;
                let settings = webview.environment().cast::<ICoreWebView2Environment6>()?.CreatePrintSettings()?;
                settings.SetShouldPrintBackgrounds(true)?;
                settings.SetShouldPrintHeaderAndFooter(false)?;
                settings.SetMarginTop(0.0)?;
                settings.SetMarginBottom(0.0)?;
                settings.SetMarginLeft(0.0)?;
                settings.SetMarginRight(0.0)?;
                let done = closer.clone();
                let handler = PrintCompletedHandler::create(Box::new(move |_result, _status| {
                    let _ = done.close();
                    Ok(())
                }));
                core.cast::<ICoreWebView2_16>()?.Print(&settings, &handler)
            };
            if print().is_err() {
                // An older WebView2 without PrintAsync: fall back to the print dialog.
                let _ = closer.print();
            }
        })
        .map_err(|e| e.to_string())
}

#[cfg(not(windows))]
fn silent_print(window: WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}

// ———————————————————————————————— Updates

/// Where an update started from the app stands, for the progress bar of the page that started it.
#[derive(Default)]
struct UpdateProgress {
    /// "idle", "downloading", "installing" or "failed".
    phase: Mutex<String>,
    downloaded: AtomicU64,
    /// 0 while the size is unknown.
    total: AtomicU64,
    error: Mutex<Option<String>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    current_version: String,
    /// The newer version, or none when this is the latest.
    version: Option<String>,
    notes: Option<String>,
    /// This computer is the store server: registers lose the server while it updates.
    server: bool,
    /// Why this copy of the app cannot replace itself, if it cannot (then it says what to do).
    blocked: Option<&'static str>,
}

fn update_failed(e: impl std::fmt::Display) -> String {
    let detail = e.to_string();
    format!("{}\n\n({detail})", update_advice(&detail))
}

/// What to do about an update that failed, in words the store's staff can act on.
fn update_advice(detail: &str) -> &'static str {
    let low = detail.to_lowercase();
    if low.contains("signature") || low.contains("minisign") || low.contains("public key") {
        "فایل دریافت‌شده امضای معتبر برنامه را ندارد و نصب نشد. چند دقیقه بعد دوباره تلاش کنید؛ اگر باز هم شد، نسخه تازه را از سایت برنامه دریافت و نصب کنید."
    } else if low.contains("read-only")
        || low.contains("permission denied")
        || low.contains("operation not permitted")
        || low.contains("access is denied")
        || low.contains("translocat")
    {
        if cfg!(target_os = "macos") {
            "برنامه اجازه نوشتن روی پوشه خودش را ندارد. برنامه را به پوشه Applications بکشید، از همان‌جا باز کنید و دوباره به‌روزرسانی کنید."
        } else {
            "برنامه اجازه نوشتن روی پوشه نصب را ندارد. برنامه را ببندید، با دسترسی مدیر سیستم باز کنید و دوباره تلاش کنید؛ یا نسخه تازه را از سایت برنامه نصب کنید."
        }
    } else if low.contains("404") || low.contains("not found") {
        "نسخه تازه هنوز روی سایت به‌روزرسانی آماده نشده است. کمی بعد دوباره تلاش کنید."
    } else if low.contains("space") || low.contains("disk full") {
        "فضای خالی دیسک برای دریافت نسخه تازه کافی نیست. کمی فضا آزاد کنید و دوباره تلاش کنید."
    } else {
        "ارتباط با سایت به‌روزرسانی برقرار نشد. اینترنت این رایانه را بررسی کنید و دوباره تلاش کنید؛ یا نسخه تازه را از سایت برنامه دریافت و نصب کنید."
    }
}

/// On macOS an app opened straight from the downloaded disk image, or from Downloads before it was
/// moved, runs from a read-only copy (App Translocation): an update could never replace it.
fn update_blocked_reason() -> Option<&'static str> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let exe = std::env::current_exe().ok()?;
    let path = exe.to_string_lossy();
    (path.contains("/AppTranslocation/") || path.starts_with("/Volumes/")).then_some(
        "برنامه از روی فایل دانلودشده یا پوشه موقت اجرا شده و نمی‌تواند خودش را به‌روز کند. برنامه را ببندید، به پوشه Applications بکشید، از همان‌جا باز کنید و دوباره به‌روزرسانی کنید.",
    )
}

/// Asks the download site whether a newer version exists. Nothing is downloaded or installed here,
/// and nothing runs by itself: updates happen only when someone asks for one.
#[tauri::command]
async fn update_check(app: AppHandle) -> Result<UpdateInfo, String> {
    let updater = app.updater_builder().timeout(Duration::from_secs(30)).build().map_err(update_failed)?;
    let update = updater.check().await.map_err(update_failed)?;
    Ok(UpdateInfo {
        current_version: app.package_info().version.to_string(),
        version: update.as_ref().map(|u| u.version.clone()),
        notes: update.and_then(|u| u.body),
        server: load_config(&app).mode.as_deref() == Some("server"),
        blocked: update_blocked_reason(),
    })
}

/// Downloads the newer version while the store keeps working (with progress for `update_progress`),
/// then stops the store server and the demo store cleanly, installs, and restarts the app. Data lives
/// outside the app and is untouched. On failure everything keeps running as it was.
#[tauri::command]
async fn update_install(app: AppHandle) -> Result<(), String> {
    let progress = app.state::<UpdateProgress>();
    {
        let mut phase = progress.phase.lock().unwrap();
        if *phase == "downloading" || *phase == "installing" {
            return Err("به‌روزرسانی در حال انجام است".into());
        }
        *phase = "downloading".into();
    }
    progress.downloaded.store(0, Ordering::Relaxed);
    progress.total.store(0, Ordering::Relaxed);
    *progress.error.lock().unwrap() = None;
    let result = download_and_restart(&app).await;
    if let Err(e) = &result {
        *progress.phase.lock().unwrap() = "failed".into();
        *progress.error.lock().unwrap() = Some(e.clone());
    }
    result
}

async fn download_and_restart(app: &AppHandle) -> Result<(), String> {
    if let Some(reason) = update_blocked_reason() {
        return Err(reason.into());
    }
    // No overall timeout: the installer is tens of megabytes and the line may be slow.
    let updater = app.updater().map_err(update_failed)?;
    let update = updater.check().await.map_err(update_failed)?.ok_or("این نسخه، تازه‌ترین نسخه است")?;
    let progress = app.state::<UpdateProgress>();
    let bytes = update
        .download(
            |chunk, total| {
                progress.downloaded.fetch_add(chunk as u64, Ordering::Relaxed);
                if let Some(t) = total {
                    progress.total.store(t, Ordering::Relaxed);
                }
            },
            || {},
        )
        .await
        .map_err(update_failed)?;
    *progress.phase.lock().unwrap() = "installing".into();
    // Nothing may hold the app's files while they are replaced (on Windows the installer takes over
    // from here and this process exits).
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        stop_demo(&handle);
        stop_server(&handle);
    })
    .await
    .map_err(|e| e.to_string())?;
    if let Err(e) = update.install(bytes) {
        let handle = app.clone();
        std::thread::spawn(move || start(&handle));
        return Err(format!("نصب نسخه تازه انجام نشد؛ برنامه با نسخه فعلی ادامه می‌دهد. {}\n\n({e})", update_advice(&e.to_string())));
    }
    app.restart();
}

#[derive(Serialize)]
struct UpdateProgressView {
    phase: String,
    downloaded: u64,
    total: u64,
    error: Option<String>,
}

#[tauri::command]
fn update_progress(app: AppHandle) -> UpdateProgressView {
    let p = app.state::<UpdateProgress>();
    let phase = p.phase.lock().unwrap().clone();
    let view = UpdateProgressView {
        phase: if phase.is_empty() { "idle".into() } else { phase },
        downloaded: p.downloaded.load(Ordering::Relaxed),
        total: p.total.load(Ordering::Relaxed),
        error: p.error.lock().unwrap().clone(),
    };
    view
}

/// Saves a file a page made (an Excel export, a backup) in the Downloads folder, next to (never over)
/// a file of the same name, and returns where. The page sends the bytes as the request body and the
/// name in the `x-file-name` header (percent-encoded). Webview downloads of in-page files are not
/// reliable everywhere (on macOS a file could arrive empty and not open), so pages save through here.
#[tauri::command]
fn save_download(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("فایل به برنامه نرسید".into());
    };
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .map(percent_decode)
        .unwrap_or_else(|| "download".into());
    let dir = app.path().download_dir().map_err(|e| format!("پوشه Downloads پیدا نشد: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("پوشه Downloads ساخته نشد: {e}"))?;
    let path = unique_path(&dir, &safe_file_name(&name));
    fs::write(&path, bytes).map_err(|e| format!("فایل ذخیره نشد: {e}"))?;
    app.state::<AppState>().saved.lock().unwrap().push(path.clone());
    Ok(path.to_string_lossy().into_owned())
}

/// Opens a file saved by `save_download` with its program (Excel for .xlsx), or shows it in its folder.
#[tauri::command]
fn open_download(app: AppHandle, path: String, reveal: Option<bool>) -> Result<(), String> {
    let path = PathBuf::from(path);
    if !app.state::<AppState>().saved.lock().unwrap().contains(&path) {
        return Err("only files this app saved can be opened".into());
    }
    let reveal = reveal.unwrap_or(false);
    let mut cmd;
    #[cfg(target_os = "macos")]
    {
        cmd = Command::new("/usr/bin/open");
        if reveal {
            cmd.arg("-R");
        }
        cmd.arg(&path);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        if reveal {
            cmd = Command::new("explorer.exe");
            cmd.raw_arg(format!("/select,\"{}\"", path.display()));
        } else {
            cmd = Command::new("cmd");
            cmd.args(["/C", "start", ""]).arg(&path);
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        cmd = Command::new("xdg-open");
        cmd.arg(if reveal { path.parent().map(|p| p.to_path_buf()).unwrap_or(path.clone()) } else { path.clone() });
    }
    cmd.spawn().map(|_| ()).map_err(|e| format!("فایل باز نشد: {e}"))
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = main_window(app) {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .manage(AppState::default())
        .manage(UpdateProgress::default())
        .invoke_handler(tauri::generate_handler![
            desktop_info,
            choose_mode,
            retry,
            reset_mode,
            find_servers,
            restore_backup,
            choose_backup_copy_dir,
            print_url,
            print_ready,
            open_window,
            open_demo_store,
            update_check,
            update_install,
            update_progress,
            save_download,
            open_download
        ])
        .setup(|app| {
            clear_web_cache(app.handle());
            build_main_window(app.handle())?;
            let handle = app.handle().clone();
            std::thread::spawn(move || start(&handle));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build the app")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                save_place(app);
                stop_demo(app);
                stop_server(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn downloads_never_overwrite_a_file() {
        let dir = std::env::temp_dir().join(format!("sm-dl-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        assert_eq!(unique_path(&dir, "کالاها.xlsx"), dir.join("کالاها.xlsx"));
        fs::write(dir.join("کالاها.xlsx"), b"").unwrap();
        assert_eq!(unique_path(&dir, "کالاها.xlsx"), dir.join("کالاها (2).xlsx"));
        fs::write(dir.join("کالاها (2).xlsx"), b"").unwrap();
        assert_eq!(unique_path(&dir, "کالاها.xlsx"), dir.join("کالاها (3).xlsx"));
        fs::write(dir.join("README"), b"").unwrap();
        assert_eq!(unique_path(&dir, "README"), dir.join("README (2)"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn update_failures_say_what_to_do() {
        assert!(update_advice("signature verification failed").contains("امضای معتبر"));
        assert!(update_advice("Read-only file system (os error 30)").contains("اجازه نوشتن"));
        assert!(update_advice("error sending request: dns error").contains("اینترنت"));
        assert!(update_failed("404 Not Found").contains("(404 Not Found)"));
    }

    #[test]
    fn saved_file_names_are_safe() {
        assert_eq!(safe_file_name("کالاها.xlsx"), "کالاها.xlsx");
        assert_eq!(safe_file_name("../a/b:c.csv"), "_a_b_c.csv");
        assert_eq!(safe_file_name("  .hidden "), "hidden");
        assert_eq!(safe_file_name("..."), "download");
        assert_eq!(percent_decode("%DA%A9%D8%A7%D9%84%D8%A7.xlsx"), "کالا.xlsx");
        assert_eq!(percent_decode("a%2"), "a%2");
    }

    #[test]
    fn server_addresses_are_normalized() {
        assert_eq!(normalize_server("192.168.1.10").unwrap(), "http://192.168.1.10:3000");
        assert_eq!(normalize_server(" 192.168.1.10:8080/ ").unwrap(), "http://192.168.1.10:8080");
        assert_eq!(normalize_server("http://server.local").unwrap(), "http://server.local:3000");
        assert!(normalize_server("ftp://x").is_err());
        assert!(normalize_server("").is_err());
    }

    #[test]
    fn a_saved_window_place_is_used_only_on_a_monitor_still_there() {
        let place = |x, y| WindowPlace { x, y, width: 1280, height: 800, maximized: false };
        let one = [(0, 0, 1920, 1080)];
        let two = [(0, 0, 1920, 1080), (1920, 0, 1920, 1080)];
        assert!(fits(&place(100, 50), &one));
        assert!(fits(&place(2100, 50), &two));
        // Its monitor was unplugged: the window would open off screen.
        assert!(!fits(&place(2100, 50), &one));
        // Title bar above the screen, or a window too small to use.
        assert!(!fits(&place(100, -500), &one));
        assert!(!fits(&WindowPlace { width: 200, ..place(100, 50) }, &one));
        // An old settings file without a place still reads.
        let old: DesktopConfig = serde_json::from_str(r#"{"mode":"client","serverUrl":"http://10.0.0.2:3000"}"#).unwrap();
        assert_eq!(old.window, None);
    }

    #[test]
    fn origins_compare_scheme_host_and_port() {
        let a = Url::parse("http://192.168.1.10:3000/pos").unwrap();
        assert_eq!(origin_of(&a).as_deref(), Some("http://192.168.1.10:3000"));
        assert!(is_setup_page(&Url::parse("tauri://localhost/index.html").unwrap()));
        assert!(is_setup_page(&Url::parse("http://tauri.localhost/index.html?error=x").unwrap()));
        assert!(!is_setup_page(&Url::parse("http://evil.example/").unwrap()));
    }
}

#[cfg(test)]
mod discovery_tests {
    use super::*;

    #[test]
    fn health_of_our_server_gives_the_store_name() {
        let ok = "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n\r\n{\"ok\":true,\"app\":\"supermarket\",\"store\":\"فروشگاه من\",\"db\":\"pglite\"}";
        assert_eq!(parse_health(ok).as_deref(), Some("فروشگاه من"));
        let old = "HTTP/1.1 200 OK\r\n\r\n{\"ok\":true,\"db\":\"pglite\"}";
        assert_eq!(parse_health(old).as_deref(), Some(""));
    }

    #[test]
    fn only_our_demo_store_counts_as_the_demo() {
        let demo = "HTTP/1.1 200 OK\r\n\r\n{\"ok\":true,\"app\":\"supermarket\",\"store\":\"x\",\"demo\":true,\"db\":\"pglite\"}";
        assert!(is_demo_health(demo));
        assert!(!is_demo_health(&demo.replace("\"demo\":true", "\"demo\":false")));
        assert!(!is_demo_health("HTTP/1.1 404 Not Found\r\n\r\n{\"app\":\"supermarket\",\"demo\":true}"));
        assert!(!is_demo_health("HTTP/1.1 200 OK\r\n\r\n<html>\"demo\":true</html>"));
    }

    #[test]
    fn other_devices_are_not_servers() {
        assert_eq!(parse_health("HTTP/1.1 404 Not Found\r\n\r\n{}"), None);
        assert_eq!(parse_health("HTTP/1.1 200 OK\r\n\r\n<html>router</html>"), None);
        assert_eq!(parse_health("HTTP/1.1 200 OK\r\n\r\n{\"ok\":true}"), None);
    }

    /// Against a real server: `SUPERMARKET_TEST_PORT=3196 cargo test -- --ignored` with one running.
    #[test]
    #[ignore]
    fn finds_a_running_server_on_the_network() {
        let port: u16 = std::env::var("SUPERMARKET_TEST_PORT").unwrap().parse().unwrap();
        let found = find_servers_on_lan(port);
        assert!(!found.is_empty(), "no server found on port {port}");
        println!("{found:?}");
    }
}
