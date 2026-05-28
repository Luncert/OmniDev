mod api;
mod service_manager;

use std::sync::Arc;
use tauri::{
    AppHandle, LogicalPosition, Manager, WebviewUrl, WebviewWindowBuilder,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const POPOVER_W: f64 = 320.0;
const POPOVER_H: f64 = 480.0;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let icon = app.default_window_icon().unwrap().clone();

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
                        api.prevent_close();
                        let _ = window.hide();
                        #[cfg(target_os = "macos")]
                        window.app_handle().set_activation_policy(tauri::ActivationPolicy::Accessory).ok();
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![open_main_window, activate_tab, request_snapshot, set_zoom])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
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
            let _ = popover.show();
            let _ = popover.set_focus();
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
            let _ = w.show();
            let _ = w.set_focus();
            let _ = w.emit("omnidev://popover-will-show", ());
        }
    }
}

#[tauri::command]
fn open_main_window(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        #[cfg(target_os = "macos")]
        app.set_activation_policy(tauri::ActivationPolicy::Regular).ok();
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
fn request_snapshot(app: AppHandle) -> Vec<serde_json::Value> {
    let mgr = app.state::<Arc<service_manager::ServiceManager>>();
    mgr.get_snapshot()
}
