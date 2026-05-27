mod api;
mod service_manager;

use std::sync::Arc;
use tauri::{
    AppHandle, Manager,
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            build_tray(app.handle())?;

            let mgr = Arc::new(service_manager::ServiceManager::new(app.handle().clone()));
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
        .invoke_handler(tauri::generate_handler![update_tray, activate_tab])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show Window", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&show, &sep, &quit])?;

    TrayIconBuilder::new()
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| handle_menu_event(app, event.id.as_ref()))
        .build(app)?;

    Ok(())
}

fn handle_menu_event(app: &AppHandle, id: &str) {
    match id {
        "show" => {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.set_focus();
            }
        }
        "quit" => app.exit(0),
        other if other.starts_with("pane:") => {
            use tauri::Emitter;
            let tab_id = other.trim_start_matches("pane:");
            let _ = app.emit("omnidev://activate-tab", tab_id.to_string());
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.set_focus();
            }
        }
        _ => {}
    }
}

#[derive(serde::Deserialize)]
pub struct PaneInfo {
    pub service_id: String,
    pub state: String,
}

#[derive(serde::Deserialize)]
pub struct TabInfo {
    pub id: String,
    pub name: String,
    pub panes: Vec<PaneInfo>,
}

#[tauri::command]
fn update_tray(app: AppHandle, tabs: Vec<TabInfo>) -> Result<(), String> {
    let tray = match app.tray_by_id("") {
        Some(t) => t,
        None => return Err("tray not found".into()),
    };

    let mut top_items: Vec<Box<dyn tauri::menu::IsMenuItem<tauri::Wry>>> = Vec::new();

    for tab in &tabs {
        let bound_panes: Vec<&PaneInfo> = tab.panes.iter()
            .filter(|p| !p.service_id.is_empty())
            .collect();
        if bound_panes.is_empty() {
            continue;
        }

        let mut sub_items: Vec<Box<dyn tauri::menu::IsMenuItem<tauri::Wry>>> = Vec::new();
        for pane in &bound_panes {
            let label = format!("{} [{}]", pane.service_id, pane.state);
            let id = format!("pane:{}", tab.id);
            let item = MenuItem::with_id(&app, id, label, true, None::<&str>)
                .map_err(|e| e.to_string())?;
            sub_items.push(Box::new(item));
        }

        let refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> =
            sub_items.iter().map(|b| b.as_ref()).collect();
        let submenu = Submenu::with_items(&app, &tab.name, true, &refs)
            .map_err(|e| e.to_string())?;
        top_items.push(Box::new(submenu));
    }

    let sep = PredefinedMenuItem::separator(&app).map_err(|e| e.to_string())?;
    let show = MenuItem::with_id(&app, "show", "Show Window", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let quit = MenuItem::with_id(&app, "quit", "Quit", true, None::<&str>)
        .map_err(|e| e.to_string())?;

    top_items.push(Box::new(sep));
    top_items.push(Box::new(show));
    top_items.push(Box::new(quit));

    let refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> =
        top_items.iter().map(|b| b.as_ref()).collect();
    let menu = Menu::with_items(&app, &refs).map_err(|e| e.to_string())?;
    tray.set_menu(Some(menu)).map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
fn activate_tab(_app: AppHandle, _tab_id: String) {}
