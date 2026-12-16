//! Tự cập nhật app (tauri-plugin-updater) từ máy chủ đang cấu hình: GET {server}/api/pos-desktop/update.
//! Bản cài được ký bằng khoá riêng (khoá công khai trong tauri.conf.json) → máy chủ bị giả cũng không cài được.
//!
//! - Lúc mở app (trang khởi động): có bản mới → cài ngay trước khi vào bán hàng.
//! - Đang chạy: kiểm tra mỗi 3 giờ, tải sẵn bản mới vào bộ nhớ, báo `cc-update-ready` cho trang POS
//!   (hiện nút "Cập nhật"). Cài khi thu ngân bấm nút đó, hoặc khi thoát app (nút ✕ / Cài đặt → Thoát).
//! - Cài trên Windows: trình cài NSIS chạy chế độ passive, app tự thoát (mã 0 → tiến trình canh cũng thoát)
//!   rồi trình cài mở lại app.

use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};
use url::Url;

use crate::state::AppState;

const FIRST_CHECK_AFTER: Duration = Duration::from_secs(120);
const CHECK_EVERY: Duration = Duration::from_secs(3 * 3600);

#[derive(Default)]
pub struct UpdateState {
    /// Bản mới đã tải xong (chờ cài)
    pending: Mutex<Option<(Update, Vec<u8>)>>,
    /// Đang kiểm tra / tải — không chạy chồng
    busy: tokio::sync::Mutex<()>,
}

fn endpoint(app: &AppHandle) -> Result<Url, String> {
    let base = app.state::<AppState>().cfg().server_url;
    let s = format!(
        "{}/api/pos-desktop/update?target={{{{target}}}}&arch={{{{arch}}}}&current_version={{{{current_version}}}}",
        base.trim_end_matches('/')
    );
    Url::parse(&s).map_err(|e| format!("Địa chỉ cập nhật không hợp lệ: {e}"))
}

async fn check(app: &AppHandle) -> Result<Option<Update>, String> {
    let updater = app
        .updater_builder()
        .endpoints(vec![endpoint(app)?])
        .map_err(|e| e.to_string())?
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    updater.check().await.map_err(|e| format!("Không kiểm tra được bản cập nhật: {e}"))
}

fn info(app: &AppHandle, u: Option<&Update>) -> Value {
    json!({
        "current": app.package_info().version.to_string(),
        "available": u.is_some(),
        "version": u.map(|u| u.version.clone()),
        "notes": u.and_then(|u| u.body.clone()),
    })
}

/// Kiểm tra ngay (trang khởi động / Cài đặt)
pub async fn check_now(app: &AppHandle) -> Result<Value, String> {
    let st = app.state::<UpdateState>();
    let _g = st.busy.lock().await;
    let u = check(app).await?;
    Ok(info(app, u.as_ref()))
}

/// Bản đã tải sẵn (nếu có)
pub fn status(app: &AppHandle) -> Value {
    let st = app.state::<UpdateState>();
    let pending = st.pending.lock().unwrap().as_ref().map(|(u, _)| u.version.clone());
    json!({ "current": app.package_info().version.to_string(), "pending": pending })
}

async fn download(app: &AppHandle, u: &Update) -> Result<Vec<u8>, String> {
    let mut got: usize = 0;
    let mut last_pct: i64 = -1;
    let app2 = app.clone();
    u.download(
        move |chunk, total| {
            got += chunk;
            let pct = total.map(|t| (got as f64 * 100.0 / t.max(1) as f64) as i64).unwrap_or(-1);
            if pct != last_pct {
                last_pct = pct;
                let _ = app2.emit("cc-update-progress", json!({ "downloaded": got, "total": total, "percent": pct }));
            }
        },
        || {},
    )
    .await
    .map_err(|e| format!("Tải bản cập nhật lỗi: {e}"))
}

/// Tải (nếu chưa có) rồi cài. Thành công thì tiến trình thoát luôn, không trả về.
pub async fn install_now(app: &AppHandle) -> Result<(), String> {
    let st = app.state::<UpdateState>();
    let _g = st.busy.lock().await;
    let ready = st.pending.lock().unwrap().take();
    let (u, bytes) = match ready {
        Some(x) => x,
        None => {
            let Some(u) = check(app).await? else { return Err("Đang dùng bản mới nhất".into()) };
            let bytes = download(app, &u).await?;
            (u, bytes)
        }
    };
    let _ = app.emit("cc-update-installing", json!({ "version": u.version }));
    u.install(&bytes).map_err(|e| format!("Cài bản cập nhật lỗi: {e}"))
}

/// Có bản đã tải sẵn → cài (app thoát). Trả false nếu không có / cài lỗi (để thoát bình thường).
pub fn install_pending(app: &AppHandle) -> bool {
    let ready = app.state::<UpdateState>().pending.lock().unwrap().take();
    match ready {
        Some((u, bytes)) => match u.install(&bytes) {
            Ok(()) => true,
            Err(e) => {
                eprintln!("[updater] cài lỗi: {e}");
                false
            }
        },
        None => false,
    }
}

async fn background_once(app: &AppHandle) -> Result<(), String> {
    let st = app.state::<UpdateState>();
    let _g = st.busy.lock().await;
    let Some(u) = check(app).await? else { return Ok(()) };
    let have = st.pending.lock().unwrap().as_ref().map(|(p, _)| p.version.clone());
    if have.as_deref() == Some(u.version.as_str()) {
        return Ok(());
    }
    let bytes = download(app, &u).await?;
    let version = u.version.clone();
    *st.pending.lock().unwrap() = Some((u, bytes));
    let _ = app.emit("cc-update-ready", json!({ "version": version }));
    Ok(())
}

pub fn spawn_loop(app: AppHandle) {
    if cfg!(debug_assertions) {
        return; // bản dev không tự cập nhật
    }
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK_AFTER).await;
        loop {
            if let Err(e) = background_once(&app).await {
                eprintln!("[updater] {e}");
            }
            tokio::time::sleep(CHECK_EVERY).await;
        }
    });
}
