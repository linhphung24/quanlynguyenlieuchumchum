//! ChumChum POS — app máy bán hàng tại quầy (Windows).
//! Cửa sổ chính mở trang POS web; khi mất mạng chuyển sang màn bán offline cục bộ (ui/offline.html).
//! Xem desktop/pos/README.md.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod display;
mod fsutil;
mod nav;
mod net;
mod offline;
mod printing;
mod state;
mod updater;
mod watchdog;
mod webprint;

use std::sync::atomic::Ordering;
use std::time::Instant;

use serde_json::{json, Value};

/// Lệnh trang web POS trên máy chủ được gọi (khớp capabilities/web-pos.json).
/// KHÔNG cho web gọi app_exit / save_config / restart.
const REMOTE_COMMANDS: &[&str] = &[
    "heartbeat", "open_settings", "net_status", "go_offline", "display_open", "display_close",
    "print_html", "drawer_open", "label_status", "label_print_raster", "offline_cache_save",
    "offline_queue_list", "offline_queue_ack", "window_minimize", "app_quit", "update_status", "update_install",
];
use tauri::ipc::CapabilityBuilder;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

use config::Config;
use nav::{MAIN_WINDOW, SETTINGS_WINDOW};
use state::AppState;

/// Gắn vào cửa sổ chính + cửa sổ khách mỗi lần tải trang (kể cả trang web trên máy chủ):
/// báo "còn sống" mỗi 15 giây (app tự tải lại trang treo) + phím tắt Ctrl+Alt+S mở Cài đặt máy POS.
const INIT_SCRIPT: &str = r#"
(function () {
  if (window.__ccPosInit) return;
  window.__ccPosInit = true;
  var inv = function (c, a) {
    try { var t = window.__TAURI__; if (t && t.core) return t.core.invoke(c, a).catch(function () {}); } catch (e) {}
  };
  setTimeout(function () { inv('heartbeat'); }, 1500);
  setInterval(function () { inv('heartbeat'); }, 15000);
  window.addEventListener('keydown', function (e) {
    if (e.ctrlKey && e.altKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); inv('open_settings'); }
  }, true);
})();
"#;

fn check_pin(state: &AppState, pin: &str) -> Result<(), String> {
    let want = state.cfg().exit_pin;
    if want.is_empty() || want == pin.trim() {
        Ok(())
    } else {
        Err("Sai mã PIN".into())
    }
}

fn open_settings_window(app: &AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(SETTINGS_WINDOW) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(app, SETTINGS_WINDOW, WebviewUrl::App("settings.html".into()))
        .title("Cài đặt máy POS — ChumChum")
        .inner_size(860.0, 720.0)
        .min_inner_size(640.0, 500.0)
        .center()
        .always_on_top(true)
        .initialization_script(INIT_SCRIPT)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Mở màn hình khách nếu đã bật + có ≥ 2 màn hình (gọi sau khi cửa sổ chính đã vào trang)
fn ensure_display(app: &AppHandle) {
    let state = app.state::<AppState>();
    if !state.cfg().display_enabled || app.get_webview_window(nav::CUSTOMER_WINDOW).is_some() {
        return;
    }
    if display::list(app).len() >= 2 {
        if let Err(e) = display::open(app) {
            eprintln!("[display] {e}");
        }
    }
}

fn apply_autostart(app: &AppHandle, on: bool) {
    // Chỉ bản cài đặt (release) mới đăng ký chạy cùng Windows — bản dev không ghi registry
    if cfg!(debug_assertions) {
        return;
    }
    let al = app.autolaunch();
    let cur = al.is_enabled().unwrap_or(false);
    let r = if on && !cur { al.enable() } else if !on && cur { al.disable() } else { Ok(()) };
    if let Err(e) = r {
        eprintln!("[autostart] {e}");
    }
}

fn restart_app(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.supervised {
        app.exit(watchdog::RESTART_CODE);
    } else {
        app.restart();
    }
}

// ───────────────────────────── Lệnh: cấu hình / hệ thống ─────────────────────────────

#[tauri::command]
fn get_config(state: State<'_, AppState>) -> Value {
    let mut v = serde_json::to_value(state.cfg()).unwrap_or(json!({}));
    // Không trả mã PIN ra trang — chỉ báo có đặt hay chưa
    let has = v.get("exitPin").and_then(|p| p.as_str()).map(|s| !s.is_empty()).unwrap_or(false);
    v["exitPin"] = json!("");
    v["hasPin"] = json!(has);
    v
}

// Lệnh có tạo / đóng cửa sổ hoặc chờ I/O PHẢI là async: lệnh đồng bộ chạy trên luồng giao diện,
// tạo cửa sổ trong đó bị deadlock trên Windows (wry#583) → cả app "Not Responding".
#[tauri::command]
async fn save_config(app: AppHandle, cfg: Config, pin: String, new_pin: Option<String>) -> Result<Value, String> {
    let state = app.state::<AppState>();
    check_pin(&state, &pin)?;
    let old = state.cfg();
    let mut next = cfg;
    next.exit_pin = match new_pin {
        Some(p) => p,
        None => old.exit_pin.clone(),
    };
    next.device_id = if next.device_id.trim().is_empty() { old.device_id.clone() } else { next.device_id };
    next.normalize();
    config::save(&state.config_dir, &next)?;
    *state.cfg.lock().unwrap() = next.clone();
    apply_autostart(&app, next.autostart);

    if let Some(main) = app.get_webview_window(MAIN_WINDOW) {
        if old.kiosk != next.kiosk {
            let _ = main.set_fullscreen(next.kiosk);
            let _ = main.set_decorations(!next.kiosk);
            if !next.kiosk {
                let _ = main.maximize();
            }
        }
    }
    if !next.display_enabled {
        display::close(&app);
    } else if old.display_monitor != next.display_monitor || !old.display_enabled {
        display::close(&app);
        ensure_display(&app);
    }
    let restart = old.server_url != next.server_url;
    Ok(json!({ "restart": restart }))
}

#[tauri::command]
fn restart(app: AppHandle) {
    restart_app(&app);
}

#[tauri::command]
fn check_pin_cmd(state: State<'_, AppState>, pin: String) -> Result<(), String> {
    check_pin(&state, &pin)
}

#[tauri::command]
fn app_exit(app: AppHandle, state: State<'_, AppState>, pin: String) -> Result<(), String> {
    check_pin(&state, &pin)?;
    quit(&app);
    Ok(())
}

/// Thoát app; có bản cập nhật đã tải sẵn thì cài luôn (trình cài mở lại app sau khi xong)
fn quit(app: &AppHandle) {
    if !updater::install_pending(app) {
        app.exit(0);
    }
}

/// Nút ✕ trên trang bán hàng. Máy có đặt PIN: lần gọi không kèm PIN trả "PIN_REQUIRED" để trang hỏi PIN.
#[tauri::command]
async fn app_quit(app: AppHandle, pin: Option<String>) -> Result<(), String> {
    {
        let state = app.state::<AppState>();
        if !state.cfg().exit_pin.is_empty() {
            match pin {
                None => return Err("PIN_REQUIRED".into()),
                Some(p) => check_pin(&state, &p)?,
            }
        }
    }
    quit(&app);
    Ok(())
}

/// Nút – trên trang bán hàng: thu nhỏ cửa sổ (mở lại bằng thanh tác vụ / biểu tượng khay)
#[tauri::command]
async fn window_minimize(window: WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_check(app: AppHandle) -> Result<Value, String> {
    updater::check_now(&app).await
}

#[tauri::command]
async fn update_status(app: AppHandle) -> Result<Value, String> {
    Ok(updater::status(&app))
}

#[tauri::command]
async fn update_install(app: AppHandle) -> Result<(), String> {
    updater::install_now(&app).await
}

#[tauri::command]
fn app_info(app: AppHandle, state: State<'_, AppState>) -> Value {
    json!({
        "version": app.package_info().version.to_string(),
        "deviceId": state.cfg().device_id,
        "dataDir": state.data_dir.display().to_string(),
        "configDir": state.config_dir.display().to_string(),
        "supervised": state.supervised,
        "mode": format!("{:?}", state.mode()).to_lowercase(),
        "online": state.online.load(Ordering::SeqCst),
    })
}

#[tauri::command]
fn heartbeat(window: WebviewWindow, state: State<'_, AppState>) {
    if window.label() == MAIN_WINDOW {
        *state.last_heartbeat.lock().unwrap() = Instant::now();
    }
    #[cfg(debug_assertions)]
    eprintln!("[heartbeat] {} {}", window.label(), window.url().map(|u| u.to_string()).unwrap_or_default());
}

#[tauri::command]
async fn open_settings(app: AppHandle) -> Result<(), String> {
    open_settings_window(&app)
}

#[tauri::command]
fn close_window(window: WebviewWindow) {
    let _ = window.destroy();
}

#[tauri::command]
async fn list_printers() -> Result<Vec<printing::PrinterInfo>, String> {
    // EnumPrinters gồm máy in mạng có thể chờ rất lâu khi máy in chia sẻ không phản hồi
    tauri::async_runtime::spawn_blocking(printing::list_printers)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_monitors(app: AppHandle) -> Result<Vec<display::MonitorInfo>, String> {
    Ok(display::list(&app))
}

// ───────────────────────────── Lệnh: mạng / điều hướng ─────────────────────────────

#[tauri::command]
fn net_status(state: State<'_, AppState>) -> Value {
    json!({ "online": state.online.load(Ordering::SeqCst), "mode": format!("{:?}", state.mode()).to_lowercase() })
}

/// Dò máy chủ ngay (màn khởi động, nút "Thử kết nối lại")
#[tauri::command]
async fn net_check(app: AppHandle) -> Result<bool, String> {
    let server = app.state::<AppState>().cfg().server_url;
    let ok = tauri::async_runtime::spawn_blocking(move || net::probe(&server))
        .await
        .map_err(|e| e.to_string())?;
    net::set_online(&app, ok);
    #[cfg(debug_assertions)]
    eprintln!("[net_check] online={ok}");
    Ok(ok)
}

#[tauri::command]
async fn go_online(app: AppHandle) -> Result<(), String> {
    #[cfg(debug_assertions)]
    eprintln!("[go_online]");
    nav::go_online(&app)?;
    ensure_display(&app);
    Ok(())
}

#[tauri::command]
async fn go_offline(app: AppHandle) -> Result<(), String> {
    nav::go_offline(&app)?;
    ensure_display(&app);
    Ok(())
}

#[tauri::command]
async fn reload_main(app: AppHandle) -> Result<(), String> {
    nav::reload_main(&app)
}

#[tauri::command]
async fn display_open(app: AppHandle) -> Result<(), String> {
    display::open(&app)
}

#[tauri::command]
async fn display_close(app: AppHandle) {
    display::close(&app);
}

// ───────────────────────────── Lệnh: in ─────────────────────────────

#[tauri::command]
async fn print_html(app: AppHandle, job: webprint::HtmlJob) -> Result<(), String> {
    let state = app.state::<AppState>();
    webprint::print_html(&app, &state, job).await
}

#[tauri::command]
fn print_ready(state: State<'_, AppState>) {
    state.print_ready.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn print_page(app: AppHandle, window: WebviewWindow, id: u64, width_mm: f64, height_mm: f64) -> Result<(), String> {
    let state = app.state::<AppState>();
    webprint::print_page(window, &state, id, width_mm, height_mm).await
}

#[tauri::command]
fn print_fail(state: State<'_, AppState>, id: u64, error: String) {
    webprint::print_fail(&state, id, error);
}

#[tauri::command]
async fn drawer_open(app: AppHandle, reason: Option<String>) -> Result<(), String> {
    let cfg = app.state::<AppState>().cfg();
    // Thu tiền mặt chỉ mở két khi đã bật; nút "Mở két" thủ công / thử thì luôn mở
    if reason.as_deref() == Some("cash") && !cfg.drawer_enabled {
        return Ok(());
    }
    tauri::async_runtime::spawn_blocking(move || printing::open_drawer(&cfg))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn label_status(app: AppHandle, state: State<'_, AppState>) -> Value {
    let cfg = state.cfg();
    let printer = if cfg.label_printer.trim().is_empty() { None } else { Some(cfg.label_printer.clone()) };
    json!({
        "ready": printer.is_some(),
        "printer": printer,
        "mode": cfg.label_mode,
        "version": app.package_info().version.to_string(),
    })
}

#[tauri::command]
async fn label_print_raster(app: AppHandle, job: printing::LabelJob) -> Result<Value, String> {
    let cfg = app.state::<AppState>().cfg();
    let n = tauri::async_runtime::spawn_blocking(move || printing::print_label_job(&job, &cfg))
        .await
        .map_err(|e| e.to_string())??;
    Ok(json!({ "printed": n }))
}

#[tauri::command]
async fn label_test(app: AppHandle, width_mm: f64, height_mm: f64, dpi: u32) -> Result<(), String> {
    let cfg = app.state::<AppState>().cfg();
    tauri::async_runtime::spawn_blocking(move || printing::print_label_test(width_mm, height_mm, dpi, &cfg))
        .await
        .map_err(|e| e.to_string())?
}

// ───────────────────────────── Lệnh: bán offline ─────────────────────────────

/// Đọc / ghi tệp offline (JSON có thể lớn) ngoài luồng giao diện
async fn offline_io<T: Send + 'static>(app: AppHandle, f: impl FnOnce(&AppState) -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || f(app.state::<AppState>().inner()))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn offline_cache_save(app: AppHandle, cache: Value) -> Result<(), String> {
    offline_io(app, move |s| offline::cache_save(s, cache)).await?
}

#[tauri::command]
async fn offline_cache_get(app: AppHandle) -> Result<Option<Value>, String> {
    offline_io(app, offline::cache_get).await
}

#[tauri::command]
async fn offline_order_save(app: AppHandle, order: Value) -> Result<Value, String> {
    offline_io(app, move |s| offline::order_save(s, order)).await?
}

#[tauri::command]
async fn offline_orders_list(app: AppHandle) -> Result<Value, String> {
    offline_io(app, offline::orders_list).await
}

#[tauri::command]
async fn offline_order_void(app: AppHandle, offline_id: String, reason: String) -> Result<Value, String> {
    offline_io(app, move |s| offline::order_void(s, &offline_id, &reason)).await?
}

#[tauri::command]
async fn offline_queue_list(app: AppHandle) -> Result<Value, String> {
    offline_io(app, offline::queue_list).await
}

#[tauri::command]
async fn offline_queue_ack(app: AppHandle, results: Vec<offline::AckResult>) -> Result<u32, String> {
    offline_io(app, move |s| offline::queue_ack(s, results)).await?
}

#[tauri::command]
async fn offline_stats(app: AppHandle) -> Result<Value, String> {
    offline_io(app, offline::stats).await
}

// ───────────────────────────── Khởi động ─────────────────────────────

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = MenuBuilder::new(app)
        .item(&MenuItemBuilder::with_id("open", "Mở màn bán hàng").build(app)?)
        .item(&MenuItemBuilder::with_id("settings", "Cài đặt máy POS (Ctrl+Alt+S)").build(app)?)
        .item(&MenuItemBuilder::with_id("reload", "Tải lại trang").build(app)?)
        .item(&MenuItemBuilder::with_id("offline", "Chuyển sang bán offline").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("quit", "Thoát…").build(app)?)
        .build()?;
    let mut tb = TrayIconBuilder::with_id("main-tray")
        .tooltip("ChumChum POS")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            "open" => show_main(app),
            "settings" | "quit" => spawn_settings(app),
            "reload" => {
                let _ = nav::reload_main(app);
            }
            "offline" => {
                let _ = nav::go_offline(app);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tb = tb.icon(icon.clone());
    }
    tb.build(app)?;
    Ok(())
}

/// Mở Cài đặt từ event handler (khay, nút đóng): KHÔNG tạo cửa sổ ngay trong handler (deadlock trên Windows)
fn spawn_settings(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = open_settings_window(&app) {
            eprintln!("[settings] {e}");
        }
    });
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle().clone();
    let config_dir = app.path().app_config_dir()?;
    let data_dir = app.path().app_local_data_dir()?;
    std::fs::create_dir_all(&config_dir)?;
    std::fs::create_dir_all(&data_dir)?;
    let cfg = config::load(&config_dir);
    let kiosk = cfg.kiosk;
    let autostart = cfg.autostart;

    // Cho trang web trên máy chủ đã cấu hình gọi lệnh của app (in, két, màn khách, bán offline)
    if let Some(origin) = cfg.server_origin() {
        let mut cap = CapabilityBuilder::new("server-remote")
            .remote(format!("{origin}/*"))
            .windows([MAIN_WINDOW, nav::CUSTOMER_WINDOW])
            .permission("core:default");
        for c in REMOTE_COMMANDS {
            cap = cap.permission(format!("allow-{}", c.replace('_', "-")));
        }
        if let Err(e) = app.add_capability(cap) {
            eprintln!("[setup] add capability: {e}");
        }
    }

    app.manage(updater::UpdateState::default());
    app.manage(AppState::new(cfg, config_dir, data_dir, watchdog::is_supervised()));
    offline::cleanup(&app.state::<AppState>());

    let nav_handle = handle.clone();
    let mut main = WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::App("index.html".into()))
        .title("ChumChum POS")
        .inner_size(1024.0, 768.0)
        .min_inner_size(800.0, 600.0)
        .initialization_script(INIT_SCRIPT)
        .on_navigation(move |url| nav::allow_navigation(&nav_handle, url));
    if kiosk {
        main = main.fullscreen(true).decorations(false);
    } else {
        main = main.maximized(true);
    }
    main.build()?;

    build_tray(&handle)?;
    apply_autostart(&handle, autostart);
    net::spawn_monitor(handle.clone());
    updater::spawn_loop(handle.clone());
    Ok(())
}

fn main() {
    if watchdog::run_as_watchdog() {
        return;
    }
    tauri::Builder::default()
        // Mở lần 2 (bấm lối tắt khi app đang chạy) → chỉ đưa cửa sổ chính lên
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(setup)
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Kiosk: Alt+F4 / nút đóng ở cửa sổ chính không thoát app — mở Cài đặt (thoát phải nhập PIN)
                if window.label() == MAIN_WINDOW {
                    api.prevent_close();
                    spawn_settings(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            save_config,
            restart,
            check_pin_cmd,
            app_exit,
            app_info,
            heartbeat,
            open_settings,
            close_window,
            list_printers,
            list_monitors,
            net_status,
            net_check,
            go_online,
            go_offline,
            reload_main,
            display_open,
            display_close,
            print_html,
            print_ready,
            print_page,
            print_fail,
            drawer_open,
            label_status,
            label_print_raster,
            label_test,
            offline_cache_save,
            offline_cache_get,
            offline_order_save,
            offline_orders_list,
            offline_order_void,
            offline_queue_list,
            offline_queue_ack,
            offline_stats,
            app_quit,
            window_minimize,
            update_check,
            update_status,
            update_install,
        ])
        .run(tauri::generate_context!())
        .expect("Không khởi động được ChumChum POS");
}
