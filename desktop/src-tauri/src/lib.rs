//! Desktop shell for the store system. One installer, two modes chosen on first start:
//!
//! - **server**: this computer is the store server. The app runs the Node server (bundled as a
//!   sidecar, with the server code and built web app as resources) on its own data folder, and opens
//!   it. Registers and other PCs on the network connect to it.
//! - **client**: a register or back-office PC. The app opens the store server's address.
//!
//! The window only ever shows the setup page or the store server's own pages. Receipts and shift
//! reports print without a dialog on Windows (WebView2 `PrintAsync` to the default printer); other
//! documents, and everything on macOS, open the print dialog. New versions are offered at start-up
//! and installed after the user agrees (signed updates from the store's download site).

use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::webview::DownloadEvent;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::UpdaterExt;

const DEFAULT_PORT: u16 = 3000;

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
}

#[derive(Default)]
struct AppState {
    server: Mutex<Option<Child>>,
    /// The only origin besides the setup page the window may show, e.g. http://127.0.0.1:3000
    origin: Mutex<Option<String>>,
    /// Print windows that print without a dialog (receipts), by window label.
    quiet_prints: Mutex<HashMap<String, bool>>,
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

fn downloads_handler(app: AppHandle) -> impl Fn(tauri::Webview, DownloadEvent<'_>) -> bool + Send + Sync + 'static {
    move |_webview, event| {
        if let DownloadEvent::Requested { destination, .. } = event {
            if let Ok(dir) = app.path().download_dir() {
                let name = destination.file_name().map(|n| n.to_owned()).unwrap_or_else(|| "download".into());
                *destination = dir.join(name);
            }
        }
        true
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
        .build()?;
    let _ = window.maximize();
    Ok(window)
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

fn start_server(app: &AppHandle, config: &DesktopConfig) {
    stop_server(app);
    let port = config.port.unwrap_or(DEFAULT_PORT);
    let Some((log_path, log)) = log_file(app) else {
        return show_setup(app, Some("پوشه گزارش برنامه ساخته نشد"));
    };
    let resources = app.path().resource_dir().expect("resource dir").join("app");
    let data = app.path().app_data_dir().expect("data dir");
    let mut cmd = Command::new(node_path());
    cmd.arg("--disable-warning=ExperimentalWarning")
        .arg(resources.join("src").join("server").join("main.ts"))
        .current_dir(&resources)
        .env("PORT", port.to_string())
        .env("HOST", "0.0.0.0")
        .env("DATA_DIR", data.join("db"))
        .env("BACKUP_DIR", data.join("backups"))
        .env("WEB_ROOT", resources.join("dist").join("web"))
        .env("SEED_DEMO", if config.seed_demo.unwrap_or(false) { "true" } else { "false" })
        .env("STOP_ON_STDIN_CLOSE", "1")
        .stdin(Stdio::piped())
        .stdout(log.try_clone().map(Stdio::from).unwrap_or(Stdio::null()))
        .stderr(Stdio::from(log));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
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

// ———————————————————————————————— Client mode

fn start_client(app: &AppHandle, config: &DesktopConfig) {
    let Some(server) = config.server_url.clone() else { return show_setup(app, None) };
    let url = Url::parse(&server).unwrap();
    *app.state::<AppState>().origin.lock().unwrap() = origin_of(&url);
    let reachable = url
        .socket_addrs(|| Some(DEFAULT_PORT))
        .ok()
        .and_then(|addrs| addrs.into_iter().next())
        .map(|a| healthy(&a))
        .unwrap_or(false);
    if reachable {
        show(app, url);
    } else {
        show_setup(
            app,
            Some(&format!("سرور فروشگاه در {server} پاسخ نمی‌دهد. روشن بودن رایانه سرور و اتصال شبکه را بررسی کنید.")),
        );
    }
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
    let config = match mode.as_str() {
        "server" => DesktopConfig { mode: Some(mode), port: Some(port.unwrap_or(DEFAULT_PORT)), seed_demo, server_url: None },
        "client" => DesktopConfig {
            mode: Some(mode),
            server_url: Some(normalize_server(server_url.as_deref().unwrap_or(""))?),
            port: None,
            seed_demo: None,
        },
        _ => return Err("حالت نامعتبر است".into()),
    };
    save_config(&app, &config)?;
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
    std::thread::spawn(move || {
        stop_server(&app);
        *app.state::<AppState>().origin.lock().unwrap() = None;
        show_setup(&app, None);
    });
    Ok(())
}

/// Opens a print view of the store server in its own window; the page calls `print_ready` when its
/// data is on screen. `quiet` (receipts, shift reports): on Windows the window stays off screen and
/// prints to the default printer without a dialog, then closes.
#[tauri::command]
fn print_url(app: AppHandle, url: String, quiet: Option<bool>) -> Result<(), String> {
    let target = Url::parse(&url).map_err(|e| e.to_string())?;
    let allowed = app.state::<AppState>().origin.lock().unwrap().clone();
    if allowed.is_none() || origin_of(&target) != allowed {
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

/// Offers a newer version once it is published. The store server is stopped cleanly before the
/// installer replaces the app's files; data lives outside the app and is untouched.
async fn offer_update(app: AppHandle) {
    let Ok(updater) = app.updater() else { return };
    let Ok(Some(update)) = updater.check().await else { return };
    let server = load_config(&app).mode.as_deref() == Some("server");
    let message = format!(
        "نسخه {} برنامه آماده است (نسخه فعلی: {}).{}\n\nاکنون نصب شود؟",
        update.version,
        update.current_version,
        if server { "\n\nاین رایانه سرور فروشگاه است: صندوق‌ها تا راه‌اندازی دوباره (حدود یک دقیقه) به سرور دسترسی ندارند." } else { "" }
    );
    let yes = app
        .dialog()
        .message(message)
        .title("به‌روزرسانی سوپرمارکت")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom("نصب و راه‌اندازی دوباره".into(), "بعداً".into()))
        .blocking_show();
    if !yes {
        return;
    }
    stop_server(&app);
    match update.download_and_install(|_, _| {}, || {}).await {
        Ok(()) => app.restart(),
        Err(e) => {
            app.dialog()
                .message(format!("به‌روزرسانی انجام نشد: {e}"))
                .kind(MessageDialogKind::Error)
                .blocking_show();
            start(&app);
        }
    }
}

async fn tokio_sleep(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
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
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![desktop_info, choose_mode, retry, reset_mode, print_url, print_ready])
        .setup(|app| {
            build_main_window(app.handle())?;
            let handle = app.handle().clone();
            std::thread::spawn(move || start(&handle));
            // Look for a new version a little after start-up, then every six hours.
            let updates = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio_sleep(Duration::from_secs(20)).await;
                loop {
                    offer_update(updates.clone()).await;
                    tokio_sleep(Duration::from_secs(6 * 3600)).await;
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build the app")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_server(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn server_addresses_are_normalized() {
        assert_eq!(normalize_server("192.168.1.10").unwrap(), "http://192.168.1.10:3000");
        assert_eq!(normalize_server(" 192.168.1.10:8080/ ").unwrap(), "http://192.168.1.10:8080");
        assert_eq!(normalize_server("http://server.local").unwrap(), "http://server.local:3000");
        assert!(normalize_server("ftp://x").is_err());
        assert!(normalize_server("").is_err());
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
