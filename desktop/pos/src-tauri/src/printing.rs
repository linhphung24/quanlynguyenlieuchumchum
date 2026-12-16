//! Máy in Windows: liệt kê máy in, gửi lệnh RAW (TSPL cho tem, ESC/POS mở két) qua hàng đợi in (winspool).
//! Gửi RAW không qua driver vẽ trang → không lề, không đầu/chân trang, không hộp thoại.

use base64::Engine;
use serde::{Deserialize, Serialize};

use crate::config::Config;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterInfo {
    pub name: String,
    pub is_default: bool,
}

#[cfg(windows)]
mod win {
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Graphics::Printing::*;

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    unsafe fn from_pwstr(p: PWSTR) -> String {
        if p.is_null() {
            return String::new();
        }
        p.to_string().unwrap_or_default()
    }

    pub fn default_printer() -> Option<String> {
        unsafe {
            let mut len: u32 = 0;
            let _ = GetDefaultPrinterW(None, &mut len);
            if len == 0 {
                return None;
            }
            let mut buf = vec![0u16; len as usize];
            if GetDefaultPrinterW(Some(PWSTR(buf.as_mut_ptr())), &mut len).as_bool() {
                let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                Some(String::from_utf16_lossy(&buf[..end]))
            } else {
                None
            }
        }
    }

    pub fn list() -> Result<Vec<String>, String> {
        unsafe {
            let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
            let mut needed: u32 = 0;
            let mut count: u32 = 0;
            let _ = EnumPrintersW(flags, PCWSTR::null(), 4, None, &mut needed, &mut count);
            if needed == 0 {
                return Ok(vec![]);
            }
            let mut buf = vec![0u8; needed as usize];
            EnumPrintersW(flags, PCWSTR::null(), 4, Some(&mut buf), &mut needed, &mut count)
                .map_err(|e| format!("Không đọc được danh sách máy in: {e}"))?;
            let items = std::slice::from_raw_parts(buf.as_ptr() as *const PRINTER_INFO_4W, count as usize);
            Ok(items.iter().map(|i| from_pwstr(i.pPrinterName)).filter(|n| !n.is_empty()).collect())
        }
    }

    pub fn raw(printer: &str, data: &[u8], doc: &str) -> Result<(), String> {
        unsafe {
            let name = wide(printer);
            let mut h = PRINTER_HANDLE::default();
            OpenPrinterW(PCWSTR(name.as_ptr()), &mut h, None)
                .map_err(|e| format!("Không mở được máy in \"{printer}\": {e}"))?;
            let mut doc_name = wide(doc);
            let mut dtype = wide("RAW");
            let di = DOC_INFO_1W {
                pDocName: PWSTR(doc_name.as_mut_ptr()),
                pOutputFile: PWSTR::null(),
                pDatatype: PWSTR(dtype.as_mut_ptr()),
            };
            let result = (|| {
                if StartDocPrinterW(h, 1, &di) == 0 {
                    return Err(format!("Máy in \"{printer}\" từ chối lệnh in ({})", windows::core::Error::from_thread()));
                }
                let _ = StartPagePrinter(h);
                let mut written: u32 = 0;
                let ok = WritePrinter(h, data.as_ptr() as *const _, data.len() as u32, &mut written).as_bool();
                let _ = EndPagePrinter(h);
                let _ = EndDocPrinter(h);
                if !ok || written as usize != data.len() {
                    return Err(format!("Gửi dữ liệu tới máy in lỗi ({})", windows::core::Error::from_thread()));
                }
                Ok(())
            })();
            let _ = ClosePrinter(h);
            result
        }
    }
}

#[cfg(not(windows))]
mod win {
    pub fn default_printer() -> Option<String> {
        None
    }
    pub fn list() -> Result<Vec<String>, String> {
        Ok(vec![])
    }
    pub fn raw(_p: &str, _d: &[u8], _doc: &str) -> Result<(), String> {
        Err("Chỉ hỗ trợ Windows".into())
    }
}

pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
    let def = win::default_printer().unwrap_or_default();
    Ok(win::list()?
        .into_iter()
        .map(|name| PrinterInfo { is_default: name == def, name })
        .collect())
}

/// Tên máy in thật: cấu hình trống → máy in mặc định của Windows
pub fn resolve_printer(name: &str) -> Result<String, String> {
    let n = name.trim();
    if !n.is_empty() {
        return Ok(n.to_string());
    }
    win::default_printer().ok_or_else(|| "Chưa chọn máy in và Windows không có máy in mặc định".into())
}

pub fn print_raw(printer: &str, data: &[u8], doc: &str) -> Result<(), String> {
    win::raw(printer, data, doc)
}

/// Mở két: ESC p m t1 t2 (m = 0 chân 2 / 1 chân 5)
pub fn open_drawer(cfg: &Config) -> Result<(), String> {
    let p = if cfg.drawer_printer.trim().is_empty() { &cfg.receipt_printer } else { &cfg.drawer_printer };
    let printer = resolve_printer(p)?;
    print_raw(&printer, &[0x1B, 0x70, cfg.drawer_pin.min(1), 0x19, 0xFA], "Mo ket ChumChum")
}

// ───────────────────────────── Tem TSPL ─────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelImage {
    pub w: u32,
    pub h: u32,
    /// Ảnh 1-bit base64: bit 1 = chấm đen, MSB trước, mỗi dòng ceil(w/8) byte
    pub data: String,
    #[serde(default = "one")]
    pub copies: u32,
}

fn one() -> u32 {
    1
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelJob {
    pub width_mm: f64,
    pub height_mm: f64,
    /// Độ phân giải web dùng để vẽ ảnh (chỉ để ghi nhật ký — ảnh đã đúng số chấm)
    #[serde(default)]
    #[allow(dead_code)]
    pub dpi: u32,
    pub labels: Vec<LabelImage>,
}

struct Decoded {
    w: u32,
    h: u32,
    row_bytes: usize,
    data: Vec<u8>,
    copies: u32,
}

fn decode(l: &LabelImage) -> Result<Decoded, String> {
    if l.w < 8 || l.h < 8 || l.w > 2400 || l.h > 4800 {
        return Err("Kích thước ảnh tem không hợp lệ".into());
    }
    let data = base64::engine::general_purpose::STANDARD
        .decode(l.data.as_bytes())
        .map_err(|_| "Dữ liệu ảnh tem không hợp lệ".to_string())?;
    let row_bytes = ((l.w + 7) / 8) as usize;
    if data.len() != row_bytes * l.h as usize {
        return Err("Dữ liệu ảnh tem không khớp kích thước".into());
    }
    Ok(Decoded { w: l.w, h: l.h, row_bytes, data, copies: l.copies.clamp(1, 500) })
}

fn n2(v: f64) -> String {
    let s = format!("{v:.2}");
    let s = s.trim_end_matches('0').trim_end_matches('.');
    s.to_string()
}

/// Lệnh TSPL (Xprinter / iPOS / TSC / Gprinter...). BITMAP của TSPL: bit 0 = chấm đen → đảo bit ảnh (trừ khi cấu hình đảo).
fn build_tspl(width_mm: f64, height_mm: f64, labels: &[Decoded], cfg: &Config) -> Vec<u8> {
    let mut out = Vec::new();
    let head = [
        format!("SIZE {} mm,{} mm", n2(width_mm), n2(height_mm)),
        if cfg.label_gap_mm > 0.0 { format!("GAP {} mm,0 mm", n2(cfg.label_gap_mm)) } else { "GAP 0,0".into() },
        format!("DIRECTION {},0", if cfg.label_direction { 1 } else { 0 }),
        "REFERENCE 0,0".into(),
        "OFFSET 0 mm".into(),
        "SET TEAR ON".into(),
        format!("DENSITY {}", cfg.label_density.min(15)),
        format!("SPEED {}", cfg.label_speed.clamp(1, 6)),
        "CODEPAGE 1252".into(),
        String::new(),
    ]
    .join("\r\n");
    out.extend_from_slice(head.as_bytes());
    let flip = !cfg.label_invert;
    for l in labels {
        let mut bmp: Vec<u8> = l.data.iter().map(|b| if flip { !b } else { *b }).collect();
        // Bit thừa cuối dòng phải là "trắng"
        let pad = l.row_bytes * 8 - l.w as usize;
        if pad > 0 {
            let mask: u8 = ((1u16 << pad) - 1) as u8;
            for y in 0..l.h as usize {
                let i = y * l.row_bytes + l.row_bytes - 1;
                bmp[i] = if flip { bmp[i] | mask } else { bmp[i] & !mask };
            }
        }
        out.extend_from_slice(format!("CLS\r\nBITMAP 0,0,{},{},0,", l.row_bytes, l.h).as_bytes());
        out.extend_from_slice(&bmp);
        out.extend_from_slice(format!("\r\nPRINT 1,{}\r\n", l.copies).as_bytes());
    }
    out
}

pub fn print_label_job(job: &LabelJob, cfg: &Config) -> Result<u32, String> {
    if job.labels.is_empty() {
        return Ok(0);
    }
    if !(job.width_mm > 5.0 && job.width_mm < 200.0 && job.height_mm > 5.0 && job.height_mm < 300.0) {
        return Err("Khổ tem không hợp lệ".into());
    }
    let decoded = job.labels.iter().map(decode).collect::<Result<Vec<_>, _>>()?;
    let printer = resolve_printer(&cfg.label_printer)?;
    let data = build_tspl(job.width_mm, job.height_mm, &decoded, cfg);
    print_raw(&printer, &data, "Tem ChumChum")?;
    Ok(decoded.iter().map(|l| l.copies).sum())
}

/// Tem thử căn chỉnh: khung viền sát mép + chữ thập giữa + thước mm (in ra mất cạnh nào = lệch về phía đó)
pub fn print_label_test(width_mm: f64, height_mm: f64, dpi: u32, cfg: &Config) -> Result<(), String> {
    let dpm = (if dpi == 300 { 300.0 } else { 203.0 }) / 25.4;
    let w = (width_mm * dpm).round() as u32;
    let h = (height_mm * dpm).round() as u32;
    let row_bytes = ((w + 7) / 8) as usize;
    let mut data = vec![0u8; row_bytes * h as usize];
    let mut rect = |x0: i64, y0: i64, x1: i64, y1: i64| {
        for y in y0.max(0)..y1.min(h as i64) {
            for x in x0.max(0)..x1.min(w as i64) {
                data[y as usize * row_bytes + (x as usize >> 3)] |= 0x80 >> (x & 7);
            }
        }
    };
    let (wi, hi) = (w as i64, h as i64);
    let t = ((dpm * 0.4).round() as i64).max(2);
    rect(0, 0, wi, t);
    rect(0, hi - t, wi, hi);
    rect(0, 0, t, hi);
    rect(wi - t, 0, wi, hi);
    let (cx, cy, arm) = (wi / 2, hi / 2, (dpm * 4.0).round() as i64);
    rect(cx - arm, cy - 1, cx + arm, cy + 1);
    rect(cx - 1, cy - arm, cx + 1, cy + arm);
    let mut mm = 1;
    while (mm as f64) < width_mm {
        let x = (mm as f64 * dpm).round() as i64;
        rect(x, t, x + 1, t + (dpm * if mm % 5 == 0 { 2.5 } else { 1.2 }).round() as i64);
        mm += 1;
    }
    let mut mm = 1;
    while (mm as f64) < height_mm {
        let y = (mm as f64 * dpm).round() as i64;
        rect(t, y, t + (dpm * if mm % 5 == 0 { 2.5 } else { 1.2 }).round() as i64, y + 1);
        mm += 1;
    }
    let label = Decoded { w, h, row_bytes, data, copies: 1 };
    let printer = resolve_printer(&cfg.label_printer)?;
    print_raw(&printer, &build_tspl(width_mm, height_mm, &[label], cfg), "Tem thu ChumChum")
}
