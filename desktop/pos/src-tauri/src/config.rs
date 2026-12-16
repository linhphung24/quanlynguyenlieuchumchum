//! Cấu hình máy POS — `config.json` trong thư mục cấu hình của app (%APPDATA%\com.chumchumbakery.pos).
//! Mỗi máy quầy 1 cấu hình riêng (máy in, màn hình phụ, chế độ kiosk...).

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const DEFAULT_SERVER: &str = "https://kho.chumchumbakery.com";
pub const DEFAULT_START_PATH: &str = "/?tab=pos-tables";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    /// Địa chỉ máy chủ web (không có dấu / cuối)
    pub server_url: String,
    /// Trang mở khi có mạng
    pub start_path: String,
    /// Mã máy (4 ký tự) — dùng trong số đơn offline OFF-YYYYMMDD-<mã máy><số thứ tự>
    pub device_id: String,
    /// Toàn màn hình, không viền cửa sổ
    pub kiosk: bool,
    /// Tự chạy khi đăng nhập Windows
    pub autostart: bool,
    /// Mã PIN để thoát app / đổi cài đặt (trống = không hỏi)
    pub exit_pin: String,

    // ── In bill ──
    /// Tên máy in bill (trống = máy in mặc định của Windows)
    pub receipt_printer: String,
    pub receipt_copies: u32,
    /// Mở két khi thu tiền mặt (lệnh ESC p gửi qua máy in bill)
    pub drawer_enabled: bool,
    /// Chân két: 0 (chân 2, phổ biến) hoặc 1 (chân 5)
    pub drawer_pin: u8,
    /// Máy in nối két (trống = máy in bill)
    pub drawer_printer: String,

    // ── In tem ──
    pub label_printer: String,
    /// "tspl" = gửi lệnh TSPL thẳng (RAW) · "driver" = in trang khổ tem qua driver Windows
    pub label_mode: String,
    pub label_gap_mm: f64,
    pub label_density: u8,
    pub label_speed: u8,
    pub label_invert: bool,
    pub label_direction: bool,

    // ── Màn hình phụ ──
    pub display_enabled: bool,
    /// Tên màn hình khách (trống = tự chọn màn không phải màn chính)
    pub display_monitor: String,

    // ── Bán offline ──
    /// In bill ngay sau khi thu tiền ở màn bán offline
    pub offline_auto_print: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            server_url: DEFAULT_SERVER.into(),
            start_path: DEFAULT_START_PATH.into(),
            device_id: String::new(),
            kiosk: true,
            autostart: true,
            exit_pin: String::new(),
            receipt_printer: String::new(),
            receipt_copies: 1,
            drawer_enabled: true,
            drawer_pin: 0,
            drawer_printer: String::new(),
            label_printer: String::new(),
            label_mode: "tspl".into(),
            label_gap_mm: 2.0,
            label_density: 8,
            label_speed: 4,
            label_invert: false,
            label_direction: false,
            display_enabled: true,
            display_monitor: String::new(),
            offline_auto_print: true,
        }
    }
}

impl Config {
    pub fn normalize(&mut self) {
        let s = self.server_url.trim().trim_end_matches('/').to_string();
        self.server_url = if s.is_empty() { DEFAULT_SERVER.into() } else { s };
        if !self.start_path.starts_with('/') {
            self.start_path = DEFAULT_START_PATH.into();
        }
        self.device_id = self
            .device_id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .take(4)
            .collect::<String>()
            .to_uppercase();
        if self.device_id.len() < 2 {
            self.device_id = random_id(4);
        }
        self.receipt_copies = self.receipt_copies.clamp(1, 5);
        self.drawer_pin = self.drawer_pin.min(1);
        if self.label_mode != "driver" {
            self.label_mode = "tspl".into();
        }
        self.label_gap_mm = self.label_gap_mm.clamp(0.0, 20.0);
        self.label_density = self.label_density.min(15);
        self.label_speed = self.label_speed.clamp(1, 6);
        self.exit_pin = self.exit_pin.trim().chars().take(12).collect();
    }

    /// Gốc máy chủ (scheme://host[:port]) để so khớp điều hướng
    pub fn server_origin(&self) -> Option<String> {
        url::Url::parse(&self.server_url).ok().map(|u| u.origin().ascii_serialization())
    }
}

/// Chuỗi ngẫu nhiên từ đồng hồ + địa chỉ ô nhớ (đủ cho mã máy / mã đơn offline, không dùng cho bảo mật)
pub fn random_id(len: usize) -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    const CH: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut out = String::new();
    while out.len() < len {
        let mut h = RandomState::new().build_hasher();
        h.write_u128(
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0),
        );
        let mut v = h.finish();
        while v > 0 && out.len() < len {
            out.push(CH[(v % CH.len() as u64) as usize] as char);
            v /= CH.len() as u64;
        }
    }
    out
}

pub fn config_path(dir: &Path) -> PathBuf {
    dir.join("config.json")
}

pub fn load(dir: &Path) -> Config {
    let mut cfg: Config = std::fs::read_to_string(config_path(dir))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    let had_id = cfg.device_id.len() >= 2;
    cfg.normalize();
    if !had_id {
        let _ = save(dir, &cfg);
    }
    cfg
}

pub fn save(dir: &Path, cfg: &Config) -> Result<(), String> {
    let s = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    crate::fsutil::write_atomic(&config_path(dir), s.as_bytes())
}
