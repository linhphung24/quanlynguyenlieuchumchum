//! In trang HTML (bill, tem qua driver) KHÔNG hộp thoại bằng WebView2 `ICoreWebView2_16::Print`.
//!
//! Có 1 cửa sổ ẩn "printer" mở trang cục bộ `print.html`. Trang POS gửi lệnh `print_html` (CSS + HTML bill) →
//! app chuyển cho cửa sổ ẩn (sự kiện `print-job`) → trang dựng bill, đợi ảnh / CSS tải, đo chiều cao →
//! gọi lại `print_page` → app in chính cửa sổ đó ra máy in đã chọn với khổ giấy = khổ bill, lề 0,
//! không đầu/chân trang. Kết quả trả về đúng lệnh `print_html` ban đầu.

use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::Deserialize;
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tokio::sync::oneshot;

use crate::state::{AppState, PendingPrint};

pub const PRINT_WINDOW: &str = "printer";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HtmlJob {
    /// receipt = bill (khổ 80/58, chiều cao theo nội dung) · label = các trang khổ tem cố định
    pub kind: String,
    pub styles: String,
    pub body: String,
    pub width_mm: f64,
    #[serde(default)]
    pub height_mm: Option<f64>,
    #[serde(default)]
    pub copies: Option<u32>,
}

async fn ensure_print_window(app: &AppHandle, state: &AppState) -> Result<(), String> {
    if app.get_webview_window(PRINT_WINDOW).is_none() {
        state.print_ready.store(false, Ordering::SeqCst);
        WebviewWindowBuilder::new(app, PRINT_WINDOW, WebviewUrl::App("print.html".into()))
            .title("In")
            .visible(false)
            .skip_taskbar(true)
            .focused(false)
            .inner_size(400.0, 600.0)
            .build()
            .map_err(|e| format!("Không mở được cửa sổ in: {e}"))?;
    }
    for _ in 0..150 {
        if state.print_ready.load(Ordering::SeqCst) {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    // Cửa sổ in treo → đóng để lần sau mở lại
    if let Some(w) = app.get_webview_window(PRINT_WINDOW) {
        let _ = w.destroy();
    }
    Err("Cửa sổ in không phản hồi — thử in lại".into())
}

pub async fn print_html(app: &AppHandle, state: &AppState, job: HtmlJob) -> Result<(), String> {
    if job.body.len() > 8 * 1024 * 1024 {
        return Err("Nội dung in quá lớn".into());
    }
    let _guard = state.print_lock.lock().await;
    ensure_print_window(app, state).await?;

    let cfg = state.cfg();
    let (printer, copies) = if job.kind == "label" {
        let p = crate::printing::resolve_printer(&cfg.label_printer)?;
        (Some(p), 1)
    } else {
        let p = cfg.receipt_printer.trim().to_string();
        (if p.is_empty() { None } else { Some(p) }, job.copies.unwrap_or(cfg.receipt_copies).clamp(1, 5))
    };

    let id = state.print_seq.fetch_add(1, Ordering::SeqCst);
    let (tx, rx) = oneshot::channel();
    state.print_jobs.lock().unwrap().insert(id, PendingPrint { tx, printer, copies });

    let sent = app.emit_to(
        PRINT_WINDOW,
        "print-job",
        json!({
            "id": id,
            "kind": job.kind,
            "styles": job.styles,
            "body": job.body,
            "widthMm": job.width_mm,
            "heightMm": job.height_mm,
        }),
    );
    if let Err(e) = sent {
        state.print_jobs.lock().unwrap().remove(&id);
        return Err(format!("Không gửi được lệnh in: {e}"));
    }

    match tokio::time::timeout(Duration::from_secs(60), rx).await {
        Ok(Ok(r)) => r,
        Ok(Err(_)) => Err("Lệnh in bị huỷ".into()),
        Err(_) => {
            state.print_jobs.lock().unwrap().remove(&id);
            if let Some(w) = app.get_webview_window(PRINT_WINDOW) {
                let _ = w.destroy();
            }
            Err("Quá thời gian chờ máy in (60 giây) — kiểm tra máy in đã bật, còn giấy".into())
        }
    }
}

/// Trang print.html đã dựng xong lệnh `id` → in chính cửa sổ này
pub async fn print_page(window: WebviewWindow, state: &AppState, id: u64, width_mm: f64, height_mm: f64) -> Result<(), String> {
    let pending = state.print_jobs.lock().unwrap().remove(&id);
    let Some(p) = pending else {
        return Err("Lệnh in đã hết hạn".into());
    };
    let w = width_mm.clamp(20.0, 300.0);
    let h = height_mm.clamp(10.0, 3000.0);
    let rx = silent_print(&window, p.printer.clone(), p.copies, w, h);
    let result = match tokio::time::timeout(Duration::from_secs(55), rx).await {
        Ok(Ok(r)) => r,
        Ok(Err(_)) => Err("Lệnh in bị huỷ".into()),
        Err(_) => Err("Máy in không phản hồi".into()),
    };
    let _ = p.tx.send(result.clone());
    result
}

/// Trang print.html dựng lỗi → báo lỗi cho lệnh đang chờ
pub fn print_fail(state: &AppState, id: u64, error: String) {
    if let Some(p) = state.print_jobs.lock().unwrap().remove(&id) {
        let _ = p.tx.send(Err(error));
    }
}

#[cfg(windows)]
fn silent_print(
    window: &WebviewWindow,
    printer: Option<String>,
    copies: u32,
    width_mm: f64,
    height_mm: f64,
) -> oneshot::Receiver<Result<(), String>> {
    use std::sync::{Arc, Mutex};
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::PrintCompletedHandler;
    use windows::core::{Interface, HSTRING};

    let (tx, rx) = oneshot::channel::<Result<(), String>>();
    let tx = Arc::new(Mutex::new(Some(tx)));
    let tx_outer = tx.clone();
    let res = window.with_webview(move |pw| {
        let send = |r: Result<(), String>| {
            if let Some(t) = tx.lock().unwrap().take() {
                let _ = t.send(r);
            }
        };
        let r: windows::core::Result<()> = unsafe {
            (|| {
                let core = pw.controller().CoreWebView2()?;
                let core16: ICoreWebView2_16 = core.cast()?;
                let env6: ICoreWebView2Environment6 = pw.environment().cast()?;
                let s = env6.CreatePrintSettings()?;
                s.SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT)?;
                s.SetPageWidth(width_mm / 25.4)?;
                s.SetPageHeight(height_mm / 25.4)?;
                s.SetMarginTop(0.0)?;
                s.SetMarginBottom(0.0)?;
                s.SetMarginLeft(0.0)?;
                s.SetMarginRight(0.0)?;
                s.SetScaleFactor(1.0)?;
                s.SetShouldPrintBackgrounds(true)?;
                s.SetShouldPrintHeaderAndFooter(false)?;
                s.SetShouldPrintSelectionOnly(false)?;
                let s2: ICoreWebView2PrintSettings2 = s.cast()?;
                s2.SetCopies(copies.clamp(1, 5) as i32)?;
                s2.SetMediaSize(COREWEBVIEW2_PRINT_MEDIA_SIZE_CUSTOM)?;
                if let Some(name) = &printer {
                    let h = HSTRING::from(name.as_str());
                    s2.SetPrinterName(&h)?;
                }
                let tx2 = tx.clone();
                let handler = PrintCompletedHandler::create(Box::new(move |hr, status| {
                    let r = match hr {
                        Err(e) => Err(format!("Lỗi in: {}", e.message())),
                        Ok(()) => match status {
                            COREWEBVIEW2_PRINT_STATUS_SUCCEEDED => Ok(()),
                            COREWEBVIEW2_PRINT_STATUS_PRINTER_UNAVAILABLE => {
                                Err("Máy in không sẵn sàng (chưa bật, sai tên máy in hoặc mất kết nối)".to_string())
                            }
                            _ => Err("Máy in báo lỗi khi in".to_string()),
                        },
                    };
                    if let Some(t) = tx2.lock().unwrap().take() {
                        let _ = t.send(r);
                    }
                    Ok(())
                }));
                core16.Print(&s, &handler)?;
                Ok(())
            })()
        };
        if let Err(e) = r {
            send(Err(format!("Không gửi được lệnh in: {}", e.message())));
        }
    });
    if let Err(e) = res {
        if let Some(t) = tx_outer.lock().unwrap().take() {
            let _ = t.send(Err(format!("Không truy cập được cửa sổ in: {e}")));
        }
    }
    rx
}

#[cfg(not(windows))]
fn silent_print(
    _w: &WebviewWindow,
    _p: Option<String>,
    _c: u32,
    _wm: f64,
    _hm: f64,
) -> oneshot::Receiver<Result<(), String>> {
    let (tx, rx) = oneshot::channel();
    let _ = tx.send(Err("Chỉ hỗ trợ Windows".into()));
    rx
}
