use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::Mutex;
use std::time::Instant;

use tokio::sync::oneshot;

use crate::config::Config;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// Cửa sổ chính đang mở trang web POS trên máy chủ
    Online,
    /// Cửa sổ chính đang ở màn bán offline của app
    Offline,
}

pub struct PendingPrint {
    pub tx: oneshot::Sender<Result<(), String>>,
    /// None = máy in mặc định của Windows
    pub printer: Option<String>,
    pub copies: u32,
}

pub struct AppState {
    pub cfg: Mutex<Config>,
    pub config_dir: PathBuf,
    pub data_dir: PathBuf,
    /// Máy chủ đang kết nối được (theo lần dò gần nhất)
    pub online: AtomicBool,
    pub mode: Mutex<Mode>,
    /// Lần cuối trang web POS báo "còn sống" (script gắn vào cửa sổ chính)
    pub last_heartbeat: Mutex<Instant>,
    /// Lần cuối điều hướng cửa sổ chính (cho trang thời gian tải trước khi kiểm tra heartbeat)
    pub last_navigate: Mutex<Instant>,
    pub print_ready: AtomicBool,
    pub print_lock: tokio::sync::Mutex<()>,
    pub print_jobs: Mutex<HashMap<u64, PendingPrint>>,
    pub print_seq: AtomicU64,
    pub offline_lock: Mutex<()>,
    /// Đang chạy dưới tiến trình canh (watchdog) → thoát với mã RESTART_CODE để được mở lại
    pub supervised: bool,
}

impl AppState {
    pub fn new(cfg: Config, config_dir: PathBuf, data_dir: PathBuf, supervised: bool) -> Self {
        Self {
            cfg: Mutex::new(cfg),
            config_dir,
            data_dir,
            online: AtomicBool::new(false),
            mode: Mutex::new(Mode::Online),
            last_heartbeat: Mutex::new(Instant::now()),
            last_navigate: Mutex::new(Instant::now()),
            print_ready: AtomicBool::new(false),
            print_lock: tokio::sync::Mutex::new(()),
            print_jobs: Mutex::new(HashMap::new()),
            print_seq: AtomicU64::new(1),
            offline_lock: Mutex::new(()),
            supervised,
        }
    }

    pub fn cfg(&self) -> Config {
        self.cfg.lock().unwrap().clone()
    }

    pub fn mode(&self) -> Mode {
        *self.mode.lock().unwrap()
    }
}
