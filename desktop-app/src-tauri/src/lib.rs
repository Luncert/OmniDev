use axum::{body::Body, extract::State, http::StatusCode, response::Response, routing::post, Router};
use bytes::Bytes;
use futures_util::StreamExt;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(start_log_channel_server(handle));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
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
    // Keep the response open for as long as the CLI tool holds the connection.
    // We stream a single acknowledgement byte back so Node's http.IncomingMessage
    // does not immediately fire 'end'.
    let (tx, rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(1);

    // Send one byte so the response body stream stays open on the client side.
    let _ = tx.send(Ok(Bytes::from_static(b" "))).await;

    tokio::spawn(async move {
        let mut stream = body.into_data_stream();
        let mut buf = Vec::new();

        while let Some(chunk) = stream.next().await {
            match chunk {
                Ok(bytes) => buf.extend_from_slice(&bytes),
                Err(_) => break,
            }

            // process complete SSE frames: "data: {...}\n\n"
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
        // body stream ended — drop tx so the response stream terminates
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
