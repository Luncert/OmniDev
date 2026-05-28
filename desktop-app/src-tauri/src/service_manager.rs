use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
#[cfg(unix)]
use std::os::unix::process::CommandExt;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::sync::broadcast;

const MAX_LINES: usize = 10_000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum ServiceState {
    Running,
    Stopped,
    Crashed,
}

#[derive(Debug, Clone, Serialize)]
pub struct ServiceInfo {
    pub id: String,
    pub command: String,
    pub state: ServiceState,
    pub started_at: u64,
}

struct ServiceEntry {
    command: String,
    state: ServiceState,
    started_at: u64,
    pid: Option<u32>,
    lines: Vec<String>,
    tab: Option<String>,
    stopping: bool,
    restart_command: Option<String>,
}

pub struct ServiceManager {
    services: Arc<Mutex<HashMap<String, ServiceEntry>>>,
    app: AppHandle,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

impl ServiceManager {
    pub fn new(app: AppHandle) -> Self {
        Self {
            services: Arc::new(Mutex::new(HashMap::new())),
            app,
        }
    }

    pub fn spawn_service(
        &self,
        id: String,
        command: String,
        sse_tx: Option<broadcast::Sender<String>>,
    ) -> Result<(), String> {
        let mut cmd = Command::new("sh");
        cmd.arg("-c").arg(&command).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(unix)]
        cmd.process_group(0);
        let mut child = cmd.spawn().map_err(|e| e.to_string())?;

        let pid = child.id();
        let stdout = child.stdout.take().unwrap();
        let stderr = child.stderr.take().unwrap();

        {
            let mut svcs = self.services.lock().unwrap();
            if let Some(existing) = svcs.get_mut(&id) {
                existing.lines.clear();
                existing.state = ServiceState::Running;
                existing.started_at = now_ms();
                existing.pid = Some(pid);
                existing.command = command.clone();
                existing.stopping = false;
            } else {
                svcs.insert(
                    id.clone(),
                    ServiceEntry {
                        command: command.clone(),
                        state: ServiceState::Running,
                        started_at: now_ms(),
                        pid: Some(pid),
                        lines: Vec::new(),
                        tab: None,
                        stopping: false,
                        restart_command: None,
                    },
                );
            }
        }

        self.emit_state(&id, &ServiceState::Running, &command, false);

        self.spawn_reader(id.clone(), stdout, sse_tx.clone());
        self.spawn_reader(id.clone(), stderr, sse_tx.clone());

        {
            let services = Arc::clone(&self.services);
            let app = self.app.clone();
            let id_exit = id.clone();
            let self_services = Arc::clone(&self.services);
            let self_app = self.app.clone();
            std::thread::spawn(move || {
                let exit_code = match child.wait() {
                    Ok(s) => s.code().unwrap_or(1),
                    Err(_) => 1,
                };
                let (new_state, cmd, restart_cmd) = {
                    let mut svcs = services.lock().unwrap();
                    if let Some(svc) = svcs.get_mut(&id_exit) {
                        let new_state = if svc.stopping || exit_code == 0 {
                            ServiceState::Stopped
                        } else {
                            ServiceState::Crashed
                        };
                        svc.state = new_state.clone();
                        svc.pid = None;
                        svc.stopping = false;
                        let restart_cmd = svc.restart_command.take();
                        (new_state, svc.command.clone(), restart_cmd)
                    } else {
                        (ServiceState::Stopped, String::new(), None)
                    }
                };

                // If restart was requested, re-spawn immediately without emitting Stopped
                if let Some(new_cmd) = restart_cmd {
                    let mgr = ServiceManager { services: self_services, app: self_app };
                    let _ = mgr.spawn_service(id_exit, new_cmd, None);
                    return;
                }

                let payload = serde_json::json!({
                    "type": "state",
                    "serviceId": id_exit,
                    "state": new_state,
                    "timestamp": now_ms(),
                    "command": cmd,
                    "snapshot": false,
                });
                let _ = app.emit("omnidev://event", payload.to_string());

                if let Some(tx) = sse_tx {
                    let _ = tx.send(format!(
                        "data: {{\"type\":\"exit\",\"exitCode\":{exit_code}}}\n\n"
                    ));
                }
            });
        }

        Ok(())
    }

    fn spawn_reader<R: std::io::Read + Send + 'static>(
        &self,
        id: String,
        reader: R,
        sse_tx: Option<broadcast::Sender<String>>,
    ) {
        let services = Arc::clone(&self.services);
        let app = self.app.clone();
        std::thread::spawn(move || {
            let buf = BufReader::new(reader);
            for raw in buf.lines().map_while(Result::ok) {
                let line = strip_ansi(&raw);
                {
                    let mut svcs = services.lock().unwrap();
                    if let Some(svc) = svcs.get_mut(&id) {
                        svc.lines.push(line.clone());
                        if svc.lines.len() > MAX_LINES {
                            svc.lines.remove(0);
                        }
                    }
                }
                let payload = serde_json::json!({
                    "type": "log",
                    "serviceId": id,
                    "line": line,
                });
                let _ = app.emit("omnidev://event", payload.to_string());

                if let Some(ref tx) = sse_tx {
                    let escaped = line.replace('\\', "\\\\").replace('"', "\\\"");
                    let _ = tx.send(format!("data: {{\"type\":\"log\",\"line\":\"{escaped}\"}}\n\n"));
                }
            }
        });
    }

    fn emit_state(&self, id: &str, state: &ServiceState, command: &str, snapshot: bool) {
        let payload = serde_json::json!({
            "type": "state",
            "serviceId": id,
            "state": state,
            "timestamp": now_ms(),
            "command": command,
            "snapshot": snapshot,
        });
        let _ = self.app.emit("omnidev://event", payload.to_string());
    }

    pub fn emit_ui_event(&self, payload: serde_json::Value) {
        let _ = self.app.emit("omnidev://event", payload.to_string());
    }

    pub fn set_service_tab(&self, service_id: &str, tab: &str) {
        let mut svcs = self.services.lock().unwrap();
        if let Some(svc) = svcs.get_mut(service_id) {
            svc.tab = Some(tab.to_string());
        }
    }

    pub fn get_snapshot(&self) -> Vec<serde_json::Value> {
        let svcs = self.services.lock().unwrap();
        let mut events = Vec::new();
        for (id, svc) in svcs.iter() {
            if let Some(tab) = &svc.tab {
                events.push(serde_json::json!({
                    "type": "ensure_tab",
                    "name": tab,
                    "serviceId": id,
                }));
            }
            events.push(serde_json::json!({
                "type": "state",
                "serviceId": id,
                "state": svc.state,
                "timestamp": svc.started_at,
                "command": svc.command,
                "snapshot": true,
            }));
        }
        events
    }

    pub fn stop_all(&self) {
        let pids: Vec<u32> = {
            let svcs = self.services.lock().unwrap();
            svcs.values()
                .filter(|s| s.state == ServiceState::Running)
                .filter_map(|s| s.pid)
                .collect()
        };
        for pid in pids {
            kill_process_group(pid);
        }
    }

    pub fn stop(&self, id: &str) -> Result<(), String> {
        let pid = {
            let mut svcs = self.services.lock().unwrap();
            let svc = svcs
                .get_mut(id)
                .ok_or_else(|| format!("service '{id}' not found"))?;
            svc.stopping = true;
            svc.pid
        };

        if let Some(p) = pid {
            kill_process_group(p);
        }

        Ok(())
    }

    pub fn restart(&self, id: &str, new_command: Option<String>) -> Result<(), String> {
        let pid = {
            let mut svcs = self.services.lock().unwrap();
            let svc = svcs
                .get_mut(id)
                .ok_or_else(|| format!("service '{id}' not found"))?;
            let cmd = new_command
                .unwrap_or_else(|| svc.command.clone());
            svc.stopping = true;
            svc.restart_command = Some(cmd);
            svc.pid
        };
        if let Some(p) = pid {
            kill_process_group(p);
        } else {
            // Process not running — spawn directly
            let cmd = {
                let svcs = self.services.lock().unwrap();
                let svc = svcs.get(id).ok_or_else(|| format!("service '{id}' not found"))?;
                svc.restart_command.clone().unwrap_or_else(|| svc.command.clone())
            };
            {
                let mut svcs = self.services.lock().unwrap();
                if let Some(svc) = svcs.get_mut(id) {
                    svc.restart_command = None;
                    svc.stopping = false;
                }
            }
            self.spawn_service(id.to_string(), cmd, None)?;
        }
        Ok(())
    }

    pub fn list(&self) -> Vec<ServiceInfo> {
        let svcs = self.services.lock().unwrap();
        let mut result: Vec<ServiceInfo> = svcs
            .iter()
            .map(|(id, s)| ServiceInfo {
                id: id.clone(),
                command: s.command.clone(),
                state: s.state.clone(),
                started_at: s.started_at,
            })
            .collect();
        result.sort_by_key(|s| s.started_at);
        result
    }

    pub fn get_output(&self, id: &str, lines: usize) -> Result<Vec<String>, String> {
        let svcs = self.services.lock().unwrap();
        let svc = svcs.get(id).ok_or_else(|| format!("service '{id}' not found"))?;
        let n = lines.min(svc.lines.len());
        Ok(svc.lines[svc.lines.len() - n..].to_vec())
    }
}

/// Send SIGTERM to the process group, wait 300 ms, then SIGKILL if still alive.
#[cfg(unix)]
fn kill_process_group(pid: u32) {
    let pgid = -(pid as libc::pid_t);
    unsafe {
        libc::kill(pgid, libc::SIGTERM);
    }
    std::thread::sleep(std::time::Duration::from_millis(300));
    unsafe {
        libc::kill(pgid, libc::SIGKILL);
    }
}

/// Strip ANSI/VT escape sequences from a line, keeping only printable text.
fn strip_ansi(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            // ESC sequences
            0x1b => {
                i += 1;
                match bytes.get(i) {
                    // CSI: ESC [ ... final-byte (0x40–0x7E)
                    Some(b'[') => {
                        i += 1;
                        while i < bytes.len() && !(0x40..=0x7e).contains(&bytes[i]) {
                            i += 1;
                        }
                        i += 1; // skip final byte
                    }
                    // OSC: ESC ] ... BEL or ESC backslash
                    Some(b']') => {
                        i += 1;
                        while i < bytes.len() {
                            if bytes[i] == 0x07 {
                                i += 1;
                                break;
                            }
                            if bytes[i] == 0x1b && bytes.get(i + 1) == Some(&b'\\') {
                                i += 2;
                                break;
                            }
                            i += 1;
                        }
                    }
                    // Any other ESC sequence: skip one more byte
                    Some(_) => { i += 1; }
                    None => {}
                }
            }
            // C1 CSI (0x9B): skip until final byte
            0x9b => {
                i += 1;
                while i < bytes.len() && !(0x40..=0x7e).contains(&bytes[i]) {
                    i += 1;
                }
                i += 1;
            }
            // CR — skip
            b'\r' => { i += 1; }
            // Other control chars (keep tab, keep printable)
            c if c < 0x20 && c != b'\t' => { i += 1; }
            // Normal byte — keep
            b => { out.push(b); i += 1; }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}
