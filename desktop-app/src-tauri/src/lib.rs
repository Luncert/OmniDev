use axum::{body::Body, extract::State, http::StatusCode, response::Response, routing::post, Router};
use bytes::Bytes;
use futures_util::StreamExt;
use std::sync::Arc;
use tauri::{
    AppHandle, Emitter, Manager,
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder,
};
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            build_tray(app.handle())?;
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(start_log_channel_server(handle));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![update_tray])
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

async fn start_log_channel_server(app: AppHandle) {
    let state = Arc::new(app);
    let router = Router::new()
        .route("/events", post(events_handler))
        .with_state(state);

    let listener = tokio::net::TcpListener::bind("127.0.0.1:7002")
        .await
        .expect("failed to bind Log Channel port 7002");

    axum::serve(listener, router)
        .await
        .expect("Log Channel server error");
}

async fn events_handler(
    State(app): State<Arc<AppHandle>>,
    body: Body,
) -> Response {
    let (tx, rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(1);
    let _ = tx.send(Ok(Bytes::from_static(b" "))).await;

    tokio::spawn(async move {
        let mut stream = body.into_data_stream();
        let mut buf = Vec::new();

        while let Some(chunk) = stream.next().await {
            match chunk {
                Ok(bytes) => buf.extend_from_slice(&bytes),
                Err(_) => break,
            }

            loop {
                if let Some(pos) = find_double_newline(&buf) {
                    let frame = buf.drain(..pos + 2).collect::<Vec<u8>>();
                    if let Some(json) = extract_sse_data(&frame) {
                        let _ = app.emit("omnidev://event", json);
                    }
                } else {
                    break;
                }
            }
        }
        drop(tx);
    });

    Response::builder()
        .status(StatusCode::OK)
        .header("Content-Type", "application/octet-stream")
        .body(Body::from_stream(ReceiverStream::new(rx)))
        .unwrap()
}

fn find_double_newline(buf: &[u8]) -> Option<usize> {
    buf.windows(2).position(|w| w == b"\n\n")
}

fn extract_sse_data(frame: &[u8]) -> Option<String> {
    let text = std::str::from_utf8(frame).ok()?;
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("data: ") {
            return Some(rest.to_string());
        }
    }
    None
}
