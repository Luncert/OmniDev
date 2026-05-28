use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{Method, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tokio::sync::broadcast;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt;
use tower_http::cors::{Any, CorsLayer};

use crate::service_manager::ServiceManager;

pub type SharedManager = Arc<ServiceManager>;

#[derive(Deserialize)]
pub struct RunBody {
    pub id: String,
    pub command: String,
    pub tab: Option<String>,
}

#[derive(Deserialize)]
pub struct RestartBody {
    pub command: Option<String>,
}

#[derive(Deserialize)]
pub struct OutputQuery {
    pub lines: Option<usize>,
}

#[derive(Deserialize)]
pub struct CreateTabBody {
    pub name: String,
}

#[derive(Deserialize)]
pub struct SplitPaneBody {
    pub direction: String,
}

#[derive(Deserialize)]
pub struct BindPaneBody {
    pub process_id: String,
}

#[derive(Serialize)]
struct ApiError {
    error: String,
}

fn err(msg: impl ToString) -> Response {
    (
        StatusCode::BAD_REQUEST,
        Json(ApiError { error: msg.to_string() }),
    )
        .into_response()
}

pub async fn run_service(
    State(mgr): State<SharedManager>,
    Json(body): Json<RunBody>,
) -> Response {
    let (tx, rx) = broadcast::channel::<String>(512);

    if let Some(tab) = &body.tab {
        mgr.emit_ui_event(serde_json::json!({
            "type": "ensure_tab",
            "name": tab,
            "serviceId": body.id,
        }));
    }

    match mgr.spawn_service(body.id.clone(), body.command, Some(tx)) {
        Err(e) => return err(e),
        Ok(()) => {}
    }

    if let Some(tab) = &body.tab {
        mgr.set_service_tab(&body.id, tab);
    }

    let stream = BroadcastStream::new(rx)
        .take_while(|item| {
            // stop stream after exit event (sender dropped)
            item.is_ok()
        })
        .map(|item| {
            item.map(bytes::Bytes::from)
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::BrokenPipe, e.to_string()))
        });

    Response::builder()
        .status(StatusCode::OK)
        .header("Content-Type", "text/event-stream")
        .header("Cache-Control", "no-cache")
        .body(Body::from_stream(stream))
        .unwrap()
}

pub async fn stop_service(
    State(mgr): State<SharedManager>,
    Path(id): Path<String>,
) -> Response {
    match mgr.stop(&id) {
        Ok(()) => Json(serde_json::json!({"ok": true})).into_response(),
        Err(e) => err(e),
    }
}

pub async fn restart_service(
    State(mgr): State<SharedManager>,
    Path(id): Path<String>,
    Json(body): Json<RestartBody>,
) -> Response {
    match mgr.restart(&id, body.command) {
        Ok(()) => Json(serde_json::json!({"ok": true})).into_response(),
        Err(e) => err(e),
    }
}

pub async fn list_services(State(mgr): State<SharedManager>) -> impl IntoResponse {
    Json(mgr.list())
}

pub async fn get_output(
    State(mgr): State<SharedManager>,
    Path(id): Path<String>,
    Query(q): Query<OutputQuery>,
) -> Response {
    let lines = q.lines.unwrap_or(50);
    match mgr.get_output(&id, lines) {
        Ok(lines) => Json(serde_json::json!({"lines": lines})).into_response(),
        Err(e) => err(e),
    }
}

pub async fn create_tab(
    State(mgr): State<SharedManager>,
    Json(body): Json<CreateTabBody>,
) -> impl IntoResponse {
    mgr.emit_ui_event(serde_json::json!({
        "type": "create_tab",
        "name": body.name,
    }));
    Json(serde_json::json!({"ok": true}))
}

pub async fn split_pane(
    State(mgr): State<SharedManager>,
    Path(pane_id): Path<String>,
    Json(body): Json<SplitPaneBody>,
) -> impl IntoResponse {
    mgr.emit_ui_event(serde_json::json!({
        "type": "split_pane",
        "paneId": pane_id,
        "direction": body.direction,
    }));
    Json(serde_json::json!({"ok": true}))
}

pub async fn bind_pane(
    State(mgr): State<SharedManager>,
    Path(pane_id): Path<String>,
    Json(body): Json<BindPaneBody>,
) -> impl IntoResponse {
    mgr.emit_ui_event(serde_json::json!({
        "type": "bind_pane",
        "paneId": pane_id,
        "processId": body.process_id,
    }));
    Json(serde_json::json!({"ok": true}))
}

pub fn build_router(mgr: SharedManager) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers(Any);

    Router::new()
        .route("/services/run", post(run_service))
        .route("/services", get(list_services))
        .route("/services/{id}/stop", post(stop_service))
        .route("/services/{id}/restart", post(restart_service))
        .route("/services/{id}/output", get(get_output))
        .route("/tabs", post(create_tab))
        .route("/panes/{id}/split", post(split_pane))
        .route("/panes/{id}/bind", post(bind_pane))
        .layer(cors)
        .with_state(mgr)
}
