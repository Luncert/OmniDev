mod api;
mod service_manager;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const POPOVER_W: f64 = 320.0;
const POPOVER_H: f64 = 480.0;

// ── Window state persistence ──────────────────────────────────────────────────

#[derive(serde::Serialize, serde::Deserialize)]
struct WindowState {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    fullscreen: bool,
}

fn window_state_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join("window-state.json"))
}

fn save_window_state(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else { return };
    let Some(path) = window_state_path(app) else { return };

    let fullscreen = win.is_fullscreen().unwrap_or(false);
    // Don't save size/position when fullscreen — we want the restored size.
    // We still record the fullscreen flag so we can re-enter it on next launch.
    let (x, y, width, height) = if fullscreen {
        // Read whatever was saved previously so we don't overwrite the last
        // windowed geometry.
        if let Ok(prev) = load_window_state_raw(&path) {
            (prev.x, prev.y, prev.width, prev.height)
        } else {
            (0.0, 0.0, 1200.0, 800.0)
        }
    } else {
        let pos = win.outer_position().ok().map(|p| (p.x as f64, p.y as f64)).unwrap_or((0.0, 0.0));
        let size = win.inner_size().ok().map(|s| (s.width as f64, s.height as f64)).unwrap_or((1200.0, 800.0));
        let scale = win.scale_factor().unwrap_or(1.0);
        (pos.0 / scale, pos.1 / scale, size.0 / scale, size.1 / scale)
    };

    let state = WindowState { x, y, width, height, fullscreen };
    if let Ok(json) = serde_json::to_string(&state) {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(path, json);
    }
}

fn load_window_state_raw(path: &std::path::Path) -> Result<WindowState, ()> {
    let data = std::fs::read_to_string(path).map_err(|_| ())?;
    serde_json::from_str(&data).map_err(|_| ())
}

fn restore_window_state(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else { return };
    let Some(path) = window_state_path(app) else { return };
    let Ok(state) = load_window_state_raw(&path) else { return };

    let _ = win.set_size(LogicalSize::new(state.width, state.height));
    let _ = win.set_position(LogicalPosition::new(state.x, state.y));
    if state.fullscreen {
        let _ = win.set_fullscreen(true);
    }
}

// ── App entry point ───────────────────────────────────────────────────────────

static WINDOW_RESTORED: AtomicBool = AtomicBool::new(false);

fn restore_once(app: &AppHandle) {
    if WINDOW_RESTORED.swap(true, Ordering::SeqCst) {
        return; // already restored this session
    }
    restore_window_state(app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let icon = tauri::image::Image::from_bytes(
                include_bytes!("../icons/tray-icon.png")
            ).expect("tray-icon.png failed to load");

            let quit_item = MenuItem::with_id(app, "quit", "Quit OmniDev", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&quit_item])?;

            TrayIconBuilder::with_id("main-tray")
                .icon(icon)
                .icon_as_template(true)
                .tooltip("OmniDev")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| {
                    if event.id() == "quit" {
                        let mgr = app.state::<Arc<service_manager::ServiceManager>>();
                        mgr.stop_all();
                        app.exit(0);
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        rect,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        let pos = rect.position.to_physical::<f64>(1.0);
                        let size = rect.size.to_physical::<f64>(1.0);
                        let icon_center_x = pos.x + size.width / 2.0;
                        let icon_bottom_y = pos.y + size.height;

                        let monitor = app
                            .monitor_from_point(icon_center_x, icon_bottom_y)
                            .ok()
                            .flatten()
                            .or_else(|| app.primary_monitor().ok().flatten());
                        let scale = monitor.as_ref().map(|m| m.scale_factor()).unwrap_or(2.0);
                        let screen_w_phys =
                            monitor.as_ref().map(|m| m.size().width as f64).unwrap_or(2880.0);
                        let mon_origin_x =
                            monitor.as_ref().map(|m| m.position().x as f64).unwrap_or(0.0);
                        let mon_origin_y =
                            monitor.as_ref().map(|m| m.position().y as f64).unwrap_or(0.0);

                        let icon_rel_x = icon_center_x - mon_origin_x;
                        let icon_rel_bottom_y = icon_bottom_y - mon_origin_y;
                        let mon_log_x = mon_origin_x / scale;
                        let screen_w_log = screen_w_phys / scale;

                        let lx = (mon_log_x + icon_rel_x / scale - POPOVER_W / 2.0)
                            .max(mon_log_x + 8.0)
                            .min(mon_log_x + screen_w_log - POPOVER_W - 8.0);
                        let ly = mon_origin_y / scale + icon_rel_bottom_y / scale - 4.0;

                        toggle_popover(app, lx, ly);
                    }
                })
                .build(app)?;

            let mgr = Arc::new(service_manager::ServiceManager::new(app.handle().clone()));
            app.manage(mgr.clone());
            let router = api::build_router(mgr);

            tauri::async_runtime::spawn(async move {
                let listener = tokio::net::TcpListener::bind("127.0.0.1:7001")
                    .await
                    .expect("failed to bind CLI API port 7001");
                axum::serve(listener, router)
                    .await
                    .expect("CLI API server error");
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            match window.label() {
                "popover" => {
                    if let tauri::WindowEvent::Focused(false) = event {
                        let _ = window.hide();
                    }
                }
                "main" => {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        save_window_state(window.app_handle());
                        api.prevent_close();
                        let _ = window.hide();
                        #[cfg(target_os = "macos")]
                        window.app_handle().set_activation_policy(tauri::ActivationPolicy::Accessory).ok();
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![open_main_window, activate_tab, request_snapshot, set_zoom, resize_popover, show_popover])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                save_window_state(app);
                let mgr = app.state::<Arc<service_manager::ServiceManager>>();
                mgr.stop_all();
            }
        });
}

fn toggle_popover(app: &AppHandle, x: f64, y: f64) {
    use tauri::Emitter;
    if let Some(popover) = app.get_webview_window("popover") {
        if popover.is_visible().unwrap_or(false) {
            let _ = popover.hide();
        } else {
            let _ = popover.set_position(LogicalPosition::new(x, y));
            // Don't show yet — front-end will call show_popover after syncHeight
            let _ = popover.emit("omnidev://popover-will-show", ());
        }
    } else {
        let win = WebviewWindowBuilder::new(app, "popover", WebviewUrl::App("popover.html".into()))
            .title("")
            .inner_size(POPOVER_W, POPOVER_H)
            .resizable(false)
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .build();
        if let Ok(w) = win {
            let _ = w.set_position(LogicalPosition::new(x, y));
            // Don't show yet — front-end will call show_popover after syncHeight
            let _ = w.emit("omnidev://popover-will-show", ());
        }
    }
}

#[tauri::command]
fn open_main_window(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        #[cfg(target_os = "macos")]
        app.set_activation_policy(tauri::ActivationPolicy::Regular).ok();
        restore_once(&app);
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn activate_tab(app: AppHandle, tab_id: String) {
    use tauri::Emitter;
    let _ = app.emit("omnidev://activate-tab", tab_id);
    if let Some(win) = app.get_webview_window("main") {
        #[cfg(target_os = "macos")]
        app.set_activation_policy(tauri::ActivationPolicy::Regular).ok();
        restore_once(&app);
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn set_zoom(app: AppHandle, factor: f64) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_zoom(factor);
    }
}

#[tauri::command]
fn resize_popover(app: AppHandle, height: f64) {
    const MAX_H: f64 = 560.0;
    let h = height.clamp(60.0, MAX_H);
    if let Some(win) = app.get_webview_window("popover") {
        let _ = win.set_size(LogicalSize::new(POPOVER_W, h));
    }
}

#[tauri::command]
fn show_popover(app: AppHandle) {
    if let Some(win) = app.get_webview_window("popover") {
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn request_snapshot(app: AppHandle) -> Vec<serde_json::Value> {
    let mgr = app.state::<Arc<service_manager::ServiceManager>>();
    mgr.get_snapshot()
}
