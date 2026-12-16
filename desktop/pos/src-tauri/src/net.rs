//! Dò kết nối máy chủ (TCP tới cổng HTTPS, mỗi 10 giây) + canh trang web POS bị treo.
//!
//! - Đổi trạng thái → phát sự kiện `cc-net {online}` cho mọi cửa sổ (trang POS hiện thanh "Mất kết nối",
//!   màn offline hiện "Có mạng lại").
//! - Cửa sổ chính đang ở trang web mà quá HEARTBEAT_TIMEOUT không báo "còn sống" (trang treo / trình duyệt con
//!   bị sập / lỗi tải trang) → có mạng thì tải lại, mất mạng thì chuyển sang màn bán offline.

use std::net::{TcpStream, ToSocketAddrs};
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};

use crate::nav;
use crate::state::{AppState, Mode};

const PROBE_EVERY: Duration = Duration::from_secs(10);
const PROBE_TIMEOUT: Duration = Duration::from_secs(4);
const HEARTBEAT_TIMEOUT: Duration = Duration::from_secs(60);
/// Mất kết nối ≥ 2 lần dò liên tiếp mới báo offline (tránh chập chờn)
const FAILS_FOR_OFFLINE: u32 = 2;

/// Dò 1 lần: phân giải tên miền + mở TCP tới cổng máy chủ
pub fn probe(server_url: &str) -> bool {
    let Ok(u) = url::Url::parse(server_url) else { return false };
    let Some(host) = u.host_str() else { return false };
    let port = u.port_or_known_default().unwrap_or(443);
    let Ok(addrs) = (host, port).to_socket_addrs() else { return false };
    addrs.take(3).any(|a| TcpStream::connect_timeout(&a, PROBE_TIMEOUT).is_ok())
}

pub fn set_online(app: &AppHandle, online: bool) {
    let state = app.state::<AppState>();
    let was = state.online.swap(online, Ordering::SeqCst);
    if was != online {
        let _ = app.emit("cc-net", json!({ "online": online }));
    }
}

pub fn spawn_monitor(app: AppHandle) {
    std::thread::spawn(move || {
        let mut fails: u32 = 0;
        loop {
            std::thread::sleep(PROBE_EVERY);
            let state = app.state::<AppState>();
            let server = state.cfg().server_url;
            if probe(&server) {
                fails = 0;
                set_online(&app, true);
            } else {
                fails += 1;
                if fails >= FAILS_FOR_OFFLINE {
                    set_online(&app, false);
                }
            }
            check_heartbeat(&app);
        }
    });
}

fn check_heartbeat(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.mode() != Mode::Online {
        return;
    }
    let since_nav = state.last_navigate.lock().unwrap().elapsed();
    let since_beat = state.last_heartbeat.lock().unwrap().elapsed();
    if since_nav < HEARTBEAT_TIMEOUT || since_beat < HEARTBEAT_TIMEOUT {
        return;
    }
    let online = state.online.load(Ordering::SeqCst);
    let app2 = app.clone();
    // Điều hướng phải chạy trên luồng giao diện
    let _ = app.run_on_main_thread(move || {
        let r = if online { nav::go_online(&app2) } else { nav::go_offline(&app2) };
        if let Err(e) = r {
            eprintln!("[net] tự hồi phục lỗi: {e}");
        }
    });
    *state.last_navigate.lock().unwrap() = Instant::now();
}
