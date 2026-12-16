//! Lưu trữ bán offline — tệp JSON trong thư mục dữ liệu của app (%LOCALAPPDATA%\com.chumchumbakery.pos\offline):
//!   cache.json      dữ liệu máy chủ gửi khi có mạng (menu, tồn, mẫu bill, ca đang mở)
//!   queue/<id>.json đơn bán offline CHƯA lên máy chủ (mỗi đơn 1 tệp, ghi kiểu tệp tạm → đổi tên)
//!   sent/<id>.json  đơn đã lên máy chủ (giữ SENT_KEEP_DAYS ngày để in lại / tra cứu)
//!   seq.json        số thứ tự đơn trong ngày của máy
//! Mọi thao tác ghi đi qua `AppState.offline_lock` (1 luồng).

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use serde_json::{json, Map, Value};

use crate::config::random_id;
use crate::fsutil::write_atomic;
use crate::state::AppState;

const SENT_KEEP_DAYS: u64 = 30;

fn root(state: &AppState) -> PathBuf {
    state.data_dir.join("offline")
}

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

fn safe_id(id: &str) -> Result<String, String> {
    if id.len() >= 8 && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        Ok(id.to_string())
    } else {
        Err("Mã đơn offline không hợp lệ".into())
    }
}

fn read_json(p: &Path) -> Option<Value> {
    std::fs::read_to_string(p).ok().and_then(|s| serde_json::from_str(&s).ok())
}

fn write_json(p: &Path, v: &Value) -> Result<(), String> {
    write_atomic(p, serde_json::to_string(v).map_err(|e| e.to_string())?.as_bytes())
}

fn list_dir(dir: &Path) -> Vec<Value> {
    let mut out = vec![];
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let p = e.path();
            if p.extension().and_then(|x| x.to_str()) == Some("json") {
                if let Some(v) = read_json(&p) {
                    out.push(v);
                }
            }
        }
    }
    out.sort_by(|a, b| {
        let ka = a.get("paidAt").and_then(|x| x.as_str()).unwrap_or("");
        let kb = b.get("paidAt").and_then(|x| x.as_str()).unwrap_or("");
        kb.cmp(ka)
    });
    out
}

// ───────────────────────── Dữ liệu lưu sẵn ─────────────────────────

pub fn cache_save(state: &AppState, mut cache: Value) -> Result<(), String> {
    if !cache.is_object() || cache.get("menu").and_then(|m| m.as_array()).is_none() {
        return Err("Dữ liệu offline không hợp lệ".into());
    }
    cache["savedAt"] = json!(now_ms() as u64);
    let _g = state.offline_lock.lock().unwrap();
    write_json(&root(state).join("cache.json"), &cache)
}

pub fn cache_get(state: &AppState) -> Option<Value> {
    read_json(&root(state).join("cache.json"))
}

// ───────────────────────── Đơn offline ─────────────────────────

/// Số thứ tự đơn trong ngày của máy (ngày theo giờ bán của đơn)
fn next_seq(state: &AppState, day: &str) -> u32 {
    let p = root(state).join("seq.json");
    let cur = read_json(&p).unwrap_or(json!({}));
    let n = if cur.get("day").and_then(|d| d.as_str()) == Some(day) {
        cur.get("n").and_then(|n| n.as_u64()).unwrap_or(0) as u32 + 1
    } else {
        1
    };
    let _ = write_json(&p, &json!({ "day": day, "n": n }));
    n
}

/// Lưu đơn vừa thu tiền ở màn offline. App gán mã đơn offline (chống trùng khi đồng bộ) + số đơn in trên bill.
pub fn order_save(state: &AppState, mut order: Value) -> Result<Value, String> {
    let obj = order.as_object_mut().ok_or("Dữ liệu đơn không hợp lệ")?;
    let paid_at = obj.get("paidAt").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if paid_at.len() != 19 {
        return Err("Thiếu giờ bán".into());
    }
    let items_ok = obj.get("items").and_then(|v| v.as_array()).map(|a| !a.is_empty()).unwrap_or(false);
    if !items_ok {
        return Err("Đơn chưa có món".into());
    }
    let dev = state.cfg().device_id;
    let _g = state.offline_lock.lock().unwrap();
    let day = paid_at[..10].replace('-', "");
    let seq = next_seq(state, &day);
    let offline_id = format!("{}-{}-{}", dev, now_ms(), random_id(4));
    obj.insert("offlineId".into(), json!(offline_id));
    obj.insert("code".into(), json!(format!("OFF-{}-{}{:03}", day, dev, seq)));
    obj.insert("deviceId".into(), json!(dev));
    obj.insert("savedAt".into(), json!(now_ms() as u64));
    write_json(&root(state).join("queue").join(format!("{offline_id}.json")), &order)?;
    Ok(order)
}

/// Đơn offline gần đây (chờ đồng bộ + đã đồng bộ), mới nhất trước
pub fn orders_list(state: &AppState) -> Value {
    let mut out = vec![];
    for mut v in list_dir(&root(state).join("queue")) {
        let st = if v.get("lastError").map(|e| !e.is_null()).unwrap_or(false) { "error" } else { "pending" };
        v["syncStatus"] = json!(st);
        out.push(v);
    }
    for mut v in list_dir(&root(state).join("sent")) {
        v["syncStatus"] = json!("synced");
        out.push(v);
    }
    out.sort_by(|a, b| {
        let ka = a.get("paidAt").and_then(|x| x.as_str()).unwrap_or("");
        let kb = b.get("paidAt").and_then(|x| x.as_str()).unwrap_or("");
        kb.cmp(ka)
    });
    Value::Array(out)
}

/// Huỷ đơn offline CHƯA đồng bộ (trả tiền lại khách). Đơn vẫn được gửi lên máy chủ dưới dạng đơn huỷ để đối soát.
pub fn order_void(state: &AppState, offline_id: &str, reason: &str) -> Result<Value, String> {
    let id = safe_id(offline_id)?;
    let reason = reason.trim();
    if reason.is_empty() {
        return Err("Nhập lý do huỷ đơn".into());
    }
    let _g = state.offline_lock.lock().unwrap();
    let p = root(state).join("queue").join(format!("{id}.json"));
    let mut v = read_json(&p).ok_or("Đơn đã đồng bộ lên máy chủ — huỷ / sửa ở trang web")?;
    v["voided"] = json!(true);
    v["voidReason"] = json!(reason.chars().take(300).collect::<String>());
    write_json(&p, &v)?;
    Ok(v)
}

/// Đơn chờ gửi lên máy chủ (cũ nhất trước)
pub fn queue_list(state: &AppState) -> Value {
    let mut v = list_dir(&root(state).join("queue"));
    v.reverse();
    Value::Array(v)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AckResult {
    pub offline_id: String,
    pub status: String,
    #[serde(default)]
    pub order_id: Option<i64>,
    #[serde(default)]
    pub order_code: Option<String>,
    #[serde(default)]
    pub error: Option<String>,
}

/// Kết quả máy chủ trả về: created / duplicate → chuyển sang sent/; error → ghi lỗi, giữ lại để thử lần sau
pub fn queue_ack(state: &AppState, results: Vec<AckResult>) -> Result<u32, String> {
    let _g = state.offline_lock.lock().unwrap();
    let q = root(state).join("queue");
    let s = root(state).join("sent");
    let mut moved = 0;
    for r in results {
        let Ok(id) = safe_id(&r.offline_id) else { continue };
        let p = q.join(format!("{id}.json"));
        let Some(mut v) = read_json(&p) else { continue };
        if r.status == "created" || r.status == "duplicate" {
            v["serverOrderId"] = json!(r.order_id);
            v["serverOrderCode"] = json!(r.order_code);
            v["syncedAt"] = json!(now_ms() as u64);
            if let Some(m) = v.as_object_mut() {
                m.remove("lastError");
            }
            write_json(&s.join(format!("{id}.json")), &v)?;
            let _ = std::fs::remove_file(&p);
            moved += 1;
        } else {
            let n = v.get("errorCount").and_then(|x| x.as_u64()).unwrap_or(0) + 1;
            v["errorCount"] = json!(n);
            v["lastError"] = json!(r.error.unwrap_or_else(|| "Lỗi".into()));
            write_json(&p, &v)?;
        }
    }
    let _ = std::fs::write(root(state).join("last-sync.txt"), now_ms().to_string());
    Ok(moved)
}

pub fn stats(state: &AppState) -> Value {
    let queue = list_dir(&root(state).join("queue"));
    let errors = queue.iter().filter(|v| v.get("lastError").map(|e| !e.is_null()).unwrap_or(false)).count();
    let last_sync = std::fs::read_to_string(root(state).join("last-sync.txt")).ok().and_then(|s| s.trim().parse::<u64>().ok());
    let cache = cache_get(state);
    let mut m = Map::new();
    m.insert("pending".into(), json!(queue.len()));
    m.insert("errors".into(), json!(errors));
    m.insert("lastSync".into(), json!(last_sync));
    m.insert("cacheSavedAt".into(), json!(cache.as_ref().and_then(|c| c.get("savedAt")).cloned()));
    m.insert("cacheStore".into(), json!(cache.as_ref().and_then(|c| c.get("storeName")).cloned()));
    m.insert(
        "errorList".into(),
        Value::Array(
            queue
                .iter()
                .filter(|v| v.get("lastError").map(|e| !e.is_null()).unwrap_or(false))
                .map(|v| json!({ "code": v.get("code"), "paidAt": v.get("paidAt"), "error": v.get("lastError") }))
                .collect(),
        ),
    );
    Value::Object(m)
}

/// Xoá đơn đã đồng bộ quá SENT_KEEP_DAYS ngày
pub fn cleanup(state: &AppState) {
    let dir = root(state).join("sent");
    let keep = Duration::from_secs(SENT_KEEP_DAYS * 86_400);
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for e in rd.flatten() {
            let old = e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).map(|d| d > keep);
            if old == Some(true) {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
}
