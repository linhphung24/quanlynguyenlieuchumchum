// Khai báo các lệnh của app trong ACL manifest: Tauri 2 chặn trang web từ
// xa (server POS) gọi lệnh tuỳ chỉnh nếu không có quyền cấp qua capability.
const COMMANDS: &[&str] = &[
    "get_config",
    "save_config",
    "restart",
    "check_pin_cmd",
    "app_exit",
    "app_info",
    "heartbeat",
    "open_settings",
    "close_window",
    "list_printers",
    "list_monitors",
    "net_status",
    "net_check",
    "go_online",
    "go_offline",
    "reload_main",
    "display_open",
    "display_close",
    "print_html",
    "print_ready",
    "print_page",
    "print_fail",
    "drawer_open",
    "label_status",
    "label_print_raster",
    "label_test",
    "offline_cache_save",
    "offline_cache_get",
    "offline_order_save",
    "offline_orders_list",
    "offline_order_void",
    "offline_queue_list",
    "offline_queue_ack",
    "offline_stats",
    "app_quit",
    "window_minimize",
    "update_check",
    "update_status",
    "update_install",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("tauri build");
}
