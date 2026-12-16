//! Cửa sổ màn hình khách: toàn màn hình trên màn thứ 2, không viền, không lấy focus của thu ngân.

use serde::Serialize;
use tauri::{AppHandle, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

use crate::nav::{customer_url, CUSTOMER_WINDOW, MAIN_WINDOW};
use crate::state::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub primary: bool,
}

fn monitor_name(m: &Monitor, i: usize) -> String {
    m.name().cloned().unwrap_or_else(|| format!("Màn hình {}", i + 1))
}

pub fn list(app: &AppHandle) -> Vec<MonitorInfo> {
    let primary = app.primary_monitor().ok().flatten().map(|m| *m.position());
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .enumerate()
        .map(|(i, m)| MonitorInfo {
            name: monitor_name(m, i),
            width: m.size().width,
            height: m.size().height,
            x: m.position().x,
            y: m.position().y,
            primary: Some(*m.position()) == primary,
        })
        .collect()
}

/// Màn hình dành cho khách: theo tên đã cấu hình, không thì màn đầu tiên KHÔNG phải màn chính
fn customer_monitor(app: &AppHandle) -> Result<Monitor, String> {
    let wanted = app.state::<AppState>().cfg().display_monitor;
    let monitors = app.available_monitors().map_err(|e| e.to_string())?;
    if !wanted.is_empty() {
        if let Some((_, m)) = monitors.iter().enumerate().find(|(i, m)| monitor_name(m, *i) == wanted) {
            return Ok(m.clone());
        }
    }
    let primary = app.primary_monitor().ok().flatten().map(|m| *m.position());
    monitors
        .into_iter()
        .find(|m| Some(*m.position()) != primary)
        .ok_or_else(|| "Máy đang có 1 màn hình — cắm màn hình khách rồi thử lại".to_string())
}

pub fn open(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let m = customer_monitor(app)?;
    let url = customer_url(&state)?;
    let w = match app.get_webview_window(CUSTOMER_WINDOW) {
        Some(w) => w,
        None => WebviewWindowBuilder::new(app, CUSTOMER_WINDOW, WebviewUrl::External(url))
            .title("Màn hình khách — ChumChum")
            .decorations(false)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .build()
            .map_err(|e| format!("Không mở được cửa sổ màn hình khách: {e}"))?,
    };
    let _ = w.set_fullscreen(false);
    let _ = w.set_position(PhysicalPosition::new(m.position().x, m.position().y));
    let _ = w.set_size(PhysicalSize::new(m.size().width, m.size().height));
    let _ = w.show();
    let _ = w.set_fullscreen(true);
    // Trả focus cho thu ngân
    if let Some(main) = app.get_webview_window(MAIN_WINDOW) {
        let _ = main.set_focus();
    }
    Ok(())
}

pub fn close(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(CUSTOMER_WINDOW) {
        let _ = w.destroy();
    }
}
