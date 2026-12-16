//! Tiến trình canh: exe chạy không có `--child` → tự mở lại chính nó với `--child` và chờ.
//! App con thoát bất thường (sập, bị tắt cưỡng bức...) → mở lại sau 2 giây. Thoát mã 0 (người dùng thoát,
//! hoặc lần mở thứ 2 khi app đã chạy) → tiến trình canh cũng thoát. Mã RESTART_CODE → mở lại ngay (đổi máy chủ).
//! Sập liên tục (≥ 5 lần / 2 phút) → chờ 1 phút rồi mới thử lại, tránh vòng lặp ngốn máy.

use std::process::Command;
use std::time::{Duration, Instant};

pub const CHILD_ARG: &str = "--child";
pub const RESTART_CODE: i32 = 75;

/// Trả true nếu tiến trình này là tiến trình canh (đã chạy xong vòng canh, main phải thoát)
pub fn run_as_watchdog() -> bool {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if cfg!(debug_assertions) || args.iter().any(|a| a == CHILD_ARG || a == "--no-watchdog") {
        return false;
    }
    let Ok(exe) = std::env::current_exe() else { return false };
    let mut crashes: Vec<Instant> = vec![];
    loop {
        let mut cmd = Command::new(&exe);
        cmd.arg(CHILD_ARG).args(&args);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let code = match cmd.status() {
            Ok(s) => s.code().unwrap_or(-1),
            Err(_) => -1,
        };
        if code == 0 {
            return true;
        }
        if code == RESTART_CODE {
            continue;
        }
        let now = Instant::now();
        crashes.retain(|t| now.duration_since(*t) < Duration::from_secs(120));
        crashes.push(now);
        std::thread::sleep(if crashes.len() >= 5 { Duration::from_secs(60) } else { Duration::from_secs(2) });
    }
}

pub fn is_supervised() -> bool {
    std::env::args().any(|a| a == CHILD_ARG)
}
