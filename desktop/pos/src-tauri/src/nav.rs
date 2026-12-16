//! Điều hướng cửa sổ chính + cửa sổ khách giữa trang web POS (online) và màn bán offline cục bộ.

use std::time::Instant;

use tauri::{AppHandle, Emitter, Manager};
use url::Url;

use crate::state::{AppState, Mode};

pub const MAIN_WINDOW: &str = "main";
pub const CUSTOMER_WINDOW: &str = "customer";
pub const SETTINGS_WINDOW: &str = "settings";

/// Địa chỉ trang cục bộ của app (thư mục ui/). Windows: http://tauri.localhost/
pub fn local_url(path: &str) -> Url {
    let base = if cfg!(windows) { "http://tauri.localhost/" } else { "tauri://localhost/" };
    Url::parse(base).unwrap().join(path.trim_start_matches('/')).unwrap()
}

pub fn is_local(url: &Url) -> bool {
    matches!(url.host_str(), Some("tauri.localhost") | Some("localhost")) && (url.scheme() == "http" || url.scheme() == "https" || url.scheme() == "tauri")
        && url.port().is_none()
}

pub fn server_url(state: &AppState, path: &str) -> Result<Url, String> {
    let cfg = state.cfg();
    let base = Url::parse(&format!("{}/", cfg.server_url)).map_err(|_| format!("Địa chỉ máy chủ không hợp lệ: {}", cfg.server_url))?;
    base.join(path.trim_start_matches('/')).map_err(|e| e.to_string())
}

pub fn customer_url(state: &AppState) -> Result<Url, String> {
    match state.mode() {
        Mode::Online => server_url(state, "/customer-display?autoFullscreen=1&desktop=1"),
        Mode::Offline => Ok(local_url("customer.html")),
    }
}

fn mark_navigate(state: &AppState) {
    *state.last_navigate.lock().unwrap() = Instant::now();
    *state.last_heartbeat.lock().unwrap() = Instant::now();
}

pub fn go_online(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let start = state.cfg().start_path;
    let url = server_url(&state, &start)?;
    *state.mode.lock().unwrap() = Mode::Online;
    mark_navigate(&state);
    if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        w.navigate(url).map_err(|e| e.to_string())?;
    }
    if let Some(c) = app.get_webview_window(CUSTOMER_WINDOW) {
        if let Ok(u) = customer_url(&state) {
            let _ = c.navigate(u);
        }
    }
    let _ = app.emit("cc-mode", "online");
    Ok(())
}

pub fn go_offline(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    *state.mode.lock().unwrap() = Mode::Offline;
    mark_navigate(&state);
    if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        w.navigate(local_url("offline.html")).map_err(|e| e.to_string())?;
    }
    if let Some(c) = app.get_webview_window(CUSTOMER_WINDOW) {
        let _ = c.navigate(local_url("customer.html"));
    }
    let _ = app.emit("cc-mode", "offline");
    Ok(())
}

/// Tải lại trang đang mở của cửa sổ chính (online → về trang POS; offline → màn offline)
pub fn reload_main(app: &AppHandle) -> Result<(), String> {
    match app.state::<AppState>().mode() {
        Mode::Online => go_online(app),
        Mode::Offline => go_offline(app),
    }
}

/// Cửa sổ chính chỉ được mở máy chủ đã cấu hình + trang cục bộ (kiosk: không đi lạc sang trang khác)
pub fn allow_navigation(app: &AppHandle, url: &Url) -> bool {
    if is_local(url) || url.scheme() == "about" || url.scheme() == "data" || url.scheme() == "blob" {
        return true;
    }
    let state = app.state::<AppState>();
    let origin = url.origin().ascii_serialization();
    state.cfg().server_origin().map(|o| o == origin).unwrap_or(false)
}
