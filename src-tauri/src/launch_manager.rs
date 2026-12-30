use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{BufRead, BufReader};
#[cfg(unix)]
use std::os::unix::process::CommandExt;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::Emitter;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const MAX_LOG_LINES_PER_SERVICE: usize = 1500;
const LOG_FLUSH_INTERVAL_MS: u64 = 80;
const LOG_FLUSH_BATCH_SIZE: usize = 50;

pub const LAUNCH_LOG_EVENT: &str = "marklite-launch-log";
pub const LAUNCH_STATE_EVENT: &str = "marklite-launch-state";

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn strip_ansi_escape(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut chars = raw.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '\x1b' {
            match chars.peek().copied() {
                Some('[') => {
                    chars.next();
                    while let Some(c) = chars.next() {
                        if ('@'..='~').contains(&c) {
                            break;
                        }
                    }
                }
                Some(']') => {
                    chars.next();
                    while let Some(c) = chars.next() {
                        if c == '\x07' {
                            break;
                        }
                        if c == '\x1b' && chars.peek() == Some(&'\\') {
                            chars.next();
                            break;
                        }
                    }
                }
                _ => {}
            }
        } else {
            out.push(ch);
        }
    }
    out
}

fn sniff_local_url(line: &str) -> Option<String> {
    let clean = strip_ansi_escape(line);
    for scheme in ["http://", "https://"] {
        let mut start_idx = 0;
        while let Some(rel) = clean[start_idx..].find(scheme) {
            let abs = start_idx + rel;
            let rest = &clean[abs..];
            let end = rest
                .find(|c: char| {
                    c.is_whitespace()
                        || matches!(c, '"' | '\'' | '<' | '>' | ')' | ']' | ',' | ';')
                })
                .unwrap_or(rest.len());
            let candidate = &rest[..end];
            let after_scheme = &candidate[scheme.len()..];
            let host_matches = after_scheme.starts_with("localhost:")
                || after_scheme.starts_with("127.0.0.1:")
                || after_scheme.starts_with("0.0.0.0:")
                || after_scheme.starts_with("[::1]:");
            if host_matches {
                let normalized = candidate
                    .replace("0.0.0.0:", "localhost:")
                    .replace("[::1]:", "localhost:");
                return Some(normalized);
            }
            start_idx = abs + scheme.len();
        }
    }
    None
}

fn extract_port_from_url(url: &str) -> Option<u16> {
    let after_scheme = url
        .strip_prefix("http://")
        .or_else(|| url.strip_prefix("https://"))?;
    let host_port = after_scheme.split('/').next()?;
    let port_str = host_port.rsplit(':').next()?;
    port_str.parse::<u16>().ok()
}

fn is_tcp_port_open(port: u16) -> bool {
    use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream};
    let timeout = Duration::from_millis(85);
    let v4 = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port);
    if TcpStream::connect_timeout(&v4, timeout).is_ok() {
        return true;
    }
    let v6 = SocketAddr::new(IpAddr::V6(Ipv6Addr::LOCALHOST), port);
    TcpStream::connect_timeout(&v6, timeout).is_ok()
}

fn kill_process_tree(pid: u32) {
    if pid <= 4 || pid == std::process::id() {
        return;
    }
    #[cfg(windows)]
    {
        let mut cmd = Command::new("taskkill");
        cmd.args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.output();
    }
    #[cfg(unix)]
    {
        let pgid = format!("-{pid}");
        let _ = Command::new("kill").args(["-TERM", &pgid]).output();
        std::thread::sleep(Duration::from_millis(160));
        let _ = Command::new("kill").args(["-KILL", &pgid]).output();
        // Fallback if process wasn't a group leader
        let _ = Command::new("kill").args(["-KILL", &pid.to_string()]).output();
    }
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchStartSpec {
    pub service_key: String,
    pub cwd: String,
    pub command: String,
    pub port: Option<u16>,
    pub env: Option<HashMap<String, String>>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchSnapshotQuery {
    pub service_key: String,
    pub port: Option<u16>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchActionSpec {
    pub service_key: String,
    pub action_label: String,
    pub cwd: String,
    pub command: String,
    pub env: Option<HashMap<String, String>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchActionResult {
    pub ok: bool,
    pub exit_code: Option<i32>,
    pub output: String,
    pub timed_out: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchLogLine {
    pub seq: u64,
    pub timestamp: u64,
    pub stream: String,
    pub text: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchServiceRuntimeState {
    pub service_key: String,
    pub status: String,
    pub pid: Option<u32>,
    pub port: Option<u16>,
    pub detected_url: Option<String>,
    pub started_at: Option<u64>,
    pub exit_code: Option<i32>,
    pub last_error: Option<String>,
    pub log_count: usize,
    pub external: bool,
    pub process_name: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchScannedProfile {
    pub id: String,
    pub label: String,
    pub command: String,
    pub port: Option<u16>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchScannedService {
    pub name: String,
    pub cwd: String,
    pub abs_cwd: String,
    pub command: String,
    pub port: Option<u16>,
    pub url: Option<String>,
    pub auto_open: bool,
    pub kind: String,
    pub profiles: Vec<LaunchScannedProfile>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchScannedProject {
    pub name: String,
    pub root_dir: String,
    pub services: Vec<LaunchScannedService>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchGitBranchInfo {
    pub dir: String,
    pub branch: Option<String>,
    pub repo_root: Option<String>,
    pub detached: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchGitBranchList {
    pub repo_root: String,
    pub current_branch: Option<String>,
    pub detached: bool,
    pub dirty_count: usize,
    pub branches: Vec<String>,
    pub remote_branches: Vec<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchGitPullResult {
    pub info: LaunchGitBranchInfo,
    pub message: String,
    pub updated: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LaunchLogBatchPayload {
    service_key: String,
    lines: Vec<LaunchLogLine>,
}

struct ManagedService {
    service_key: String,
    status: String,
    pid: Option<u32>,
    port: Option<u16>,
    detected_url: Option<String>,
    started_at: Option<u64>,
    exit_code: Option<i32>,
    last_error: Option<String>,
    next_seq: u64,
    logs: VecDeque<LaunchLogLine>,
    child: Option<Child>,
    generation: u64,
}

impl ManagedService {
    fn new(service_key: String, port: Option<u16>) -> Self {
        Self {
            service_key,
            status: "stopped".to_string(),
            pid: None,
            port,
            detected_url: None,
            started_at: None,
            exit_code: None,
            last_error: None,
            next_seq: 1,
            logs: VecDeque::with_capacity(256),
            child: None,
            generation: 0,
        }
    }

    fn push_log(&mut self, stream: &str, text: String) -> LaunchLogLine {
        let line = LaunchLogLine {
            seq: self.next_seq,
            timestamp: now_epoch_ms(),
            stream: stream.to_string(),
            text,
        };
        self.next_seq += 1;
        if self.logs.len() >= MAX_LOG_LINES_PER_SERVICE {
            self.logs.pop_front();
        }
        self.logs.push_back(line.clone());
        line
    }

    fn snapshot(&self) -> LaunchServiceRuntimeState {
        LaunchServiceRuntimeState {
            service_key: self.service_key.clone(),
            status: self.status.clone(),
            pid: self.pid,
            port: self.port,
            detected_url: self.detected_url.clone(),
            started_at: self.started_at,
            exit_code: self.exit_code,
            last_error: self.last_error.clone(),
            log_count: self.logs.len(),
            external: false,
            process_name: None,
        }
    }
}

#[derive(Clone, Default)]
pub struct LaunchManagerState {
    services: Arc<Mutex<HashMap<String, ManagedService>>>,
}

impl LaunchManagerState {
    pub fn new() -> Self {
        Self {
            services: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    fn sync_tray_tooltip(app: &tauri::AppHandle, active_count: usize) {
        #[cfg(desktop)]
        {
            if let Some(tray) = app.tray_by_id("marklite-tray") {
                let tip = if active_count > 0 {
                    format!("MarkLite · {active_count} 个本地服务运行中")
                } else {
                    "MarkLite".to_string()
                };
                let _ = tray.set_tooltip(Some(tip));
            }
        }
    }

    fn emit_state(app: &tauri::AppHandle, state: &LaunchServiceRuntimeState) {
        let _ = app.emit(LAUNCH_STATE_EVENT, state.clone());
    }

    fn emit_state_with_count(
        app: &tauri::AppHandle,
        services: &Arc<Mutex<HashMap<String, ManagedService>>>,
        state: &LaunchServiceRuntimeState,
    ) {
        let _ = app.emit(LAUNCH_STATE_EVENT, state.clone());
        let active_count = services
            .lock()
            .map(|g| {
                g.values()
                    .filter(|s| matches!(s.status.as_str(), "running" | "starting"))
                    .count()
            })
            .unwrap_or(0);
        Self::sync_tray_tooltip(app, active_count);
    }

    pub fn list_active_managed(&self) -> Vec<LaunchServiceRuntimeState> {
        let Ok(mut guard) = self.services.lock() else {
            return Vec::new();
        };
        let mut out = Vec::new();
        for svc in guard.values_mut() {
            let _ = Self::reap_finished_locked(svc);
            if matches!(svc.status.as_str(), "running" | "starting" | "stopping") {
                out.push(svc.snapshot());
            }
        }
        out
    }

    pub fn shutdown_all_with_notify(&self, app: &tauri::AppHandle) -> usize {
        let (pids, stopped_snaps): (Vec<u32>, Vec<LaunchServiceRuntimeState>) = {
            let Ok(mut guard) = self.services.lock() else {
                return 0;
            };
            let mut list = Vec::new();
            let mut snaps = Vec::new();
            for svc in guard.values_mut() {
                if let Some(child) = svc.child.as_mut() {
                    if let Ok(None) = child.try_wait() {
                        list.push(child.id());
                    }
                }
                if matches!(svc.status.as_str(), "running" | "starting" | "stopping") {
                    svc.generation = svc.generation.wrapping_add(1);
                    svc.status = "stopped".to_string();
                    svc.pid = None;
                    svc.child = None;
                    svc.last_error = None;
                    snaps.push(svc.snapshot());
                } else {
                    svc.child = None;
                    svc.pid = None;
                }
            }
            (list, snaps)
        };
        let stopped_count = pids.len().max(stopped_snaps.len());
        if !pids.is_empty() {
            let mut handles = Vec::with_capacity(pids.len());
            for pid in pids {
                handles.push(std::thread::spawn(move || {
                    kill_process_tree(pid);
                }));
            }
            for h in handles {
                let _ = h.join();
            }
        }
        for snap in &stopped_snaps {
            Self::emit_state(app, snap);
        }
        Self::sync_tray_tooltip(app, 0);
        stopped_count
    }

    fn emit_logs(app: &tauri::AppHandle, service_key: &str, lines: Vec<LaunchLogLine>) {
        if lines.is_empty() {
            return;
        }
        let _ = app.emit(
            LAUNCH_LOG_EVENT,
            LaunchLogBatchPayload {
                service_key: service_key.to_string(),
                lines,
            },
        );
    }

    fn reap_finished_locked(svc: &mut ManagedService) -> Option<LaunchServiceRuntimeState> {
        let Some(child) = svc.child.as_mut() else {
            return None;
        };
        match child.try_wait() {
            Ok(Some(exit_status)) => {
                let code = exit_status.code();
                let was_stopping = svc.status == "stopping";
                svc.child = None;
                svc.pid = None;
                svc.exit_code = code;
                if was_stopping || exit_status.success() {
                    svc.status = "stopped".to_string();
                    svc.last_error = None;
                } else {
                    svc.status = "failed".to_string();
                    svc.last_error = Some(match code {
                        Some(c) => format!("进程已退出（退出码 {c}）"),
                        None => "进程被终止".to_string(),
                    });
                }
                Some(svc.snapshot())
            }
            _ => None,
        }
    }

    pub fn shutdown_all(&self) {
        let pids: Vec<u32> = {
            let Ok(mut guard) = self.services.lock() else {
                return;
            };
            let mut list = Vec::new();
            for svc in guard.values_mut() {
                if let Some(child) = svc.child.as_mut() {
                    if let Ok(None) = child.try_wait() {
                        list.push(child.id());
                    }
                }
                svc.status = "stopped".to_string();
                svc.pid = None;
                svc.child = None;
            }
            list
        };
        if pids.is_empty() {
            return;
        }
        let mut handles = Vec::with_capacity(pids.len());
        for pid in pids {
            handles.push(std::thread::spawn(move || {
                kill_process_tree(pid);
            }));
        }
        for h in handles {
            let _ = h.join();
        }
    }

    pub fn start_service(
        &self,
        app: &tauri::AppHandle,
        spec: LaunchStartSpec,
    ) -> Result<LaunchServiceRuntimeState, String> {
        let key = spec.service_key.trim().to_string();
        let command = spec.command.trim().to_string();
        let cwd = spec.cwd.trim().to_string();
        if key.is_empty() || command.is_empty() {
            return Err("服务标识或启动命令不能为空".to_string());
        }
        if !cwd.is_empty() && !Path::new(&cwd).is_dir() {
            return Err(format!("工作目录不存在：{cwd}"));
        }

        // Prevent duplicate launch if already managed & alive
        {
            let mut guard = self
                .services
                .lock()
                .map_err(|_| "服务状态锁异常".to_string())?;
            if let Some(svc) = guard.get_mut(&key) {
                let _ = Self::reap_finished_locked(svc);
                if matches!(svc.status.as_str(), "running" | "starting" | "stopping") {
                    return Ok(svc.snapshot());
                }
            }
        }

        // Prevent duplicate launch if the configured port is already occupied externally
        if let Some(port) = spec.port {
            if port > 0 && is_tcp_port_open(port) {
                let ext = crate::query_listening_ports(Some(port)).into_iter().next();
                return Ok(LaunchServiceRuntimeState {
                    service_key: key,
                    status: "external-running".to_string(),
                    pid: ext.as_ref().map(|e| e.pid),
                    port: Some(port),
                    detected_url: Some(format!("http://localhost:{port}")),
                    started_at: None,
                    exit_code: None,
                    last_error: None,
                    log_count: 0,
                    external: true,
                    process_name: ext
                        .map(|e| e.process_name)
                        .filter(|n| !n.trim().is_empty()),
                });
            }
        }

        let mut cmd = {
            #[cfg(windows)]
            {
                let mut c = Command::new("cmd.exe");
                c.args(["/C", &command]).creation_flags(CREATE_NO_WINDOW);
                c
            }
            #[cfg(unix)]
            {
                let mut c = Command::new("sh");
                c.args(["-lc", &command]).process_group(0);
                c
            }
        };

        if !cwd.is_empty() {
            cmd.current_dir(&cwd);
        }
        cmd.stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("FORCE_COLOR", "0")
            .env("NO_COLOR", "1")
            .env("PYTHONUTF8", "1");

        if let Some(extra_env) = spec.env.as_ref() {
            for (k, v) in extra_env {
                let tk = k.trim();
                if !tk.is_empty() {
                    cmd.env(tk, v);
                }
            }
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("启动命令失败 ({command}): {e}"))?;
        let pid = child.id();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let (run_gen, initial_snap, sys_log) = {
            let mut guard = self
                .services
                .lock()
                .map_err(|_| "服务状态锁异常".to_string())?;
            let entry = guard
                .entry(key.clone())
                .or_insert_with(|| ManagedService::new(key.clone(), spec.port));
            entry.generation = entry.generation.wrapping_add(1);
            let run_gen = entry.generation;
            entry.status = if spec.port.is_some() {
                "starting".to_string()
            } else {
                "running".to_string()
            };
            entry.pid = Some(pid);
            entry.port = spec.port;
            entry.detected_url = None;
            entry.started_at = Some(now_epoch_ms());
            entry.exit_code = None;
            entry.last_error = None;
            entry.child = Some(child);
            let sys_line = entry.push_log(
                "system",
                format!(
                    "[MarkLite] 启动服务 (PID {pid}) · {} $ {command}",
                    if cwd.is_empty() { "." } else { &cwd }
                ),
            );
            (run_gen, entry.snapshot(), sys_line)
        };

        Self::emit_state_with_count(app, &self.services, &initial_snap);
        Self::emit_logs(app, &key, vec![sys_log]);

        // Spawn reader threads with 80ms / 50-line throttling so heavy dev logs never freeze UI
        let active_readers = Arc::new(AtomicUsize::new(0));
        for (stream_name, reader_opt) in [
            ("stdout", stdout.map(|s| Box::new(BufReader::new(s)) as Box<dyn BufRead + Send>)),
            ("stderr", stderr.map(|s| Box::new(BufReader::new(s)) as Box<dyn BufRead + Send>)),
        ] {
            let Some(mut reader) = reader_opt else {
                continue;
            };
            active_readers.fetch_add(1, Ordering::AcqRel);
            let readers_counter = Arc::clone(&active_readers);
            let services_arc = Arc::clone(&self.services);
            let app_handle = app.clone();
            let key_clone = key.clone();
            std::thread::spawn(move || {
                let mut buf = Vec::with_capacity(512);
                let mut pending_batch: Vec<LaunchLogLine> = Vec::with_capacity(LOG_FLUSH_BATCH_SIZE);
                let mut last_flush = Instant::now();

                loop {
                    buf.clear();
                    match reader.read_until(b'\n', &mut buf) {
                        Ok(0) => break,
                        Ok(_) => {
                            let raw_line = String::from_utf8_lossy(&buf);
                            let clean_line = strip_ansi_escape(
                                raw_line.trim_end_matches(['\r', '\n']),
                            );
                            let sniffed = sniff_local_url(&clean_line);
                            let mut state_to_emit = None;

                            if let Ok(mut guard) = services_arc.lock() {
                                if let Some(svc) = guard.get_mut(&key_clone) {
                                    if svc.generation != run_gen {
                                        break;
                                    }
                                    let log_line = svc.push_log(stream_name, clean_line);
                                    pending_batch.push(log_line);

                                    let mut state_changed = false;
                                    if let Some(url) = sniffed {
                                        if svc.detected_url.as_deref() != Some(url.as_str()) {
                                            svc.detected_url = Some(url.clone());
                                            if let Some(p) = extract_port_from_url(&url) {
                                                if svc.port.is_none() || p != svc.port.unwrap_or(0) {
                                                    svc.port = Some(p);
                                                }
                                            }
                                            if svc.status == "starting" {
                                                svc.status = "running".to_string();
                                            }
                                            state_changed = true;
                                        }
                                    }
                                    if state_changed {
                                        state_to_emit = Some(svc.snapshot());
                                    }
                                } else {
                                    break;
                                }
                            }

                            if pending_batch.len() >= LOG_FLUSH_BATCH_SIZE
                                || last_flush.elapsed() >= Duration::from_millis(LOG_FLUSH_INTERVAL_MS)
                            {
                                let batch = std::mem::take(&mut pending_batch);
                                Self::emit_logs(&app_handle, &key_clone, batch);
                                last_flush = Instant::now();
                            }
                            if let Some(snap) = state_to_emit {
                                Self::emit_state(&app_handle, &snap);
                            }
                        }
                        Err(_) => break,
                    }
                }

                if !pending_batch.is_empty() {
                    Self::emit_logs(&app_handle, &key_clone, pending_batch);
                }
                readers_counter.fetch_sub(1, Ordering::AcqRel);
            });
        }

        // Lightweight exit & port-readiness watcher thread
        let services_watch = Arc::clone(&self.services);
        let app_watch = app.clone();
        let key_watch = key.clone();
        let watch_port = spec.port;
        let readers_watch = Arc::clone(&active_readers);
        std::thread::spawn(move || {
            loop {
                std::thread::sleep(Duration::from_millis(350));
                let (finished_snap, check_port_now, still_alive) = {
                    let Ok(mut guard) = services_watch.lock() else {
                        break;
                    };
                    let Some(svc) = guard.get_mut(&key_watch) else {
                        break;
                    };
                    if svc.generation != run_gen {
                        break;
                    }
                    if let Some(fin) = Self::reap_finished_locked(svc) {
                        (Some(fin), None, false)
                    } else if svc.status == "starting" {
                        let target_port = svc.port.or(watch_port);
                        (None, Some(target_port), true)
                    } else {
                        (None, None, svc.child.is_some())
                    }
                };

                if let Some(mut fin) = finished_snap {
                    // Briefly wait for stdout/stderr reader threads to drain trailing error stack traces
                    let drain_deadline = Instant::now() + Duration::from_millis(250);
                    while readers_watch.load(Ordering::Acquire) > 0
                        && Instant::now() < drain_deadline
                    {
                        std::thread::sleep(Duration::from_millis(20));
                    }

                    let finished_log = {
                        let Ok(mut guard) = services_watch.lock() else {
                            break;
                        };
                        guard.get_mut(&key_watch).and_then(|svc| {
                            if svc.generation != run_gen {
                                return None;
                            }
                            let code_msg = match fin.exit_code {
                                Some(c) => format!("[MarkLite] 进程已退出（退出码 {c}）"),
                                None => "[MarkLite] 进程已停止".to_string(),
                            };
                            let log_line = svc.push_log("system", code_msg);
                            fin = svc.snapshot();
                            Some(log_line)
                        })
                    };

                    if let Some(log_line) = finished_log {
                        Self::emit_logs(&app_watch, &key_watch, vec![log_line]);
                        Self::emit_state_with_count(&app_watch, &services_watch, &fin);
                    }
                    break;
                }

                let ready_snap = match check_port_now {
                    Some(maybe_port) => {
                        let ready = maybe_port.map(is_tcp_port_open).unwrap_or(true);
                        if ready {
                            let Ok(mut guard) = services_watch.lock() else {
                                break;
                            };
                            guard.get_mut(&key_watch).and_then(|svc| {
                                if svc.generation == run_gen && svc.status == "starting" {
                                    svc.status = "running".to_string();
                                    Some(svc.snapshot())
                                } else {
                                    None
                                }
                            })
                        } else {
                            None
                        }
                    }
                    None => None,
                };

                if let Some(snap) = ready_snap {
                    Self::emit_state_with_count(&app_watch, &services_watch, &snap);
                }
                if !still_alive {
                    break;
                }
            }
        });

        Ok(initial_snap)
    }

    pub fn stop_service(
        &self,
        app: &tauri::AppHandle,
        service_key: &str,
        fallback_port: Option<u16>,
    ) -> Result<LaunchServiceRuntimeState, String> {
        let key = service_key.trim().to_string();
        let (managed_pid, stopping_pair) = {
            let mut guard = self
                .services
                .lock()
                .map_err(|_| "服务状态锁异常".to_string())?;
            if let Some(svc) = guard.get_mut(&key) {
                let _ = Self::reap_finished_locked(svc);
                if let Some(pid) = svc.pid {
                    svc.status = "stopping".to_string();
                    let stopping_snap = svc.snapshot();
                    let log_line = svc.push_log("system", format!("[MarkLite] 正在停止进程树 (PID {pid})…"));
                    (Some(pid), Some((stopping_snap, log_line)))
                } else {
                    (None, None)
                }
            } else {
                (None, None)
            }
        };

        if let Some((stopping_snap, log_line)) = stopping_pair {
            Self::emit_state(app, &stopping_snap);
            Self::emit_logs(app, &key, vec![log_line]);
        }

        if let Some(pid) = managed_pid {
            kill_process_tree(pid);
            let (final_snap, stopped_log) = {
                let mut guard = self
                    .services
                    .lock()
                    .map_err(|_| "服务状态锁异常".to_string())?;
                if let Some(svc) = guard.get_mut(&key) {
                    if let Some(mut child) = svc.child.take() {
                        let _ = child.try_wait();
                    }
                    svc.generation = svc.generation.wrapping_add(1);
                    svc.pid = None;
                    svc.status = "stopped".to_string();
                    svc.last_error = None;
                    svc.exit_code = Some(0);
                    let log_line = svc.push_log("system", "[MarkLite] 服务已安全停止".to_string());
                    (svc.snapshot(), Some(log_line))
                } else {
                    (
                        LaunchServiceRuntimeState {
                            service_key: key.clone(),
                            status: "stopped".to_string(),
                            pid: None,
                            port: fallback_port,
                            detected_url: None,
                            started_at: None,
                            exit_code: Some(0),
                            last_error: None,
                            log_count: 0,
                            external: false,
                            process_name: None,
                        },
                        None,
                    )
                }
            };
            if let Some(log_line) = stopped_log {
                Self::emit_logs(app, &key, vec![log_line]);
            }
            Self::emit_state_with_count(app, &self.services, &final_snap);
            return Ok(final_snap);
        }

        // Fallback: stop external process occupying the configured port when explicitly requested
        if let Some(port) = fallback_port {
            let ports = crate::query_listening_ports(Some(port));
            for entry in ports {
                if entry.pid > 4 && entry.pid != std::process::id() {
                    kill_process_tree(entry.pid);
                }
            }
        }

        let stopped = LaunchServiceRuntimeState {
            service_key: key.clone(),
            status: "stopped".to_string(),
            pid: None,
            port: fallback_port,
            detected_url: None,
            started_at: None,
            exit_code: None,
            last_error: None,
            log_count: 0,
            external: false,
            process_name: None,
        };
        Self::emit_state_with_count(app, &self.services, &stopped);
        Ok(stopped)
    }

    pub fn get_snapshot(
        &self,
        queries: Vec<LaunchSnapshotQuery>,
    ) -> Vec<LaunchServiceRuntimeState> {
        let mut results = Vec::with_capacity(queries.len());
        let port_map: HashMap<u16, (u32, String)> = {
            let need_ports = queries.iter().any(|q| q.port.is_some());
            if need_ports {
                crate::query_listening_ports(None)
                    .into_iter()
                    .map(|e| (e.port, (e.pid, e.process_name)))
                    .collect()
            } else {
                HashMap::new()
            }
        };

        let mut guard = match self.services.lock() {
            Ok(g) => g,
            Err(_) => return results,
        };

        for q in queries {
            if let Some(svc) = guard.get_mut(&q.service_key) {
                let _ = Self::reap_finished_locked(svc);
                if matches!(svc.status.as_str(), "starting" | "running" | "stopping") {
                    results.push(svc.snapshot());
                    continue;
                }
                // Managed process is not active — check if something external owns the port
                if let Some(port) = q.port {
                    if let Some((ext_pid, ext_name)) = port_map.get(&port) {
                        results.push(LaunchServiceRuntimeState {
                            service_key: q.service_key,
                            status: "external-running".to_string(),
                            pid: Some(*ext_pid),
                            port: Some(port),
                            detected_url: Some(format!("http://localhost:{port}")),
                            started_at: None,
                            exit_code: None,
                            last_error: None,
                            log_count: svc.logs.len(),
                            external: true,
                            process_name: if ext_name.trim().is_empty() {
                                None
                            } else {
                                Some(ext_name.clone())
                            },
                        });
                        continue;
                    }
                }
                results.push(svc.snapshot());
            } else if let Some(port) = q.port {
                if let Some((ext_pid, ext_name)) = port_map.get(&port) {
                    results.push(LaunchServiceRuntimeState {
                        service_key: q.service_key,
                        status: "external-running".to_string(),
                        pid: Some(*ext_pid),
                        port: Some(port),
                        detected_url: Some(format!("http://localhost:{port}")),
                        started_at: None,
                        exit_code: None,
                        last_error: None,
                        log_count: 0,
                        external: true,
                        process_name: if ext_name.trim().is_empty() {
                            None
                        } else {
                            Some(ext_name.clone())
                        },
                    });
                } else {
                    results.push(LaunchServiceRuntimeState {
                        service_key: q.service_key,
                        status: "stopped".to_string(),
                        pid: None,
                        port: Some(port),
                        detected_url: None,
                        started_at: None,
                        exit_code: None,
                        last_error: None,
                        log_count: 0,
                        external: false,
                        process_name: None,
                    });
                }
            } else {
                results.push(LaunchServiceRuntimeState {
                    service_key: q.service_key,
                    status: "stopped".to_string(),
                    pid: None,
                    port: None,
                    detected_url: None,
                    started_at: None,
                    exit_code: None,
                    last_error: None,
                    log_count: 0,
                    external: false,
                    process_name: None,
                });
            }
        }

        results
    }

    pub fn get_logs(&self, service_key: &str, since_seq: u64) -> Vec<LaunchLogLine> {
        let Ok(guard) = self.services.lock() else {
            return Vec::new();
        };
        let Some(svc) = guard.get(service_key) else {
            return Vec::new();
        };
        svc.logs
            .iter()
            .filter(|l| l.seq > since_seq)
            .cloned()
            .collect()
    }

    pub fn clear_logs(&self, service_key: &str) {
        if let Ok(mut guard) = self.services.lock() {
            if let Some(svc) = guard.get_mut(service_key) {
                svc.logs.clear();
            }
        }
    }

    pub fn run_action(
        &self,
        app: &tauri::AppHandle,
        spec: LaunchActionSpec,
    ) -> Result<LaunchActionResult, String> {
        let key = spec.service_key.trim().to_string();
        let command = spec.command.trim().to_string();
        let cwd = spec.cwd.trim().to_string();
        let label = if spec.action_label.trim().is_empty() {
            "快捷动作".to_string()
        } else {
            spec.action_label.trim().to_string()
        };
        if command.is_empty() {
            return Err("动作命令不能为空".to_string());
        }
        if !cwd.is_empty() && !Path::new(&cwd).is_dir() {
            return Err(format!("工作目录不存在：{cwd}"));
        }

        let mut cmd = {
            #[cfg(windows)]
            {
                let mut c = Command::new("cmd.exe");
                c.args(["/C", &command]).creation_flags(CREATE_NO_WINDOW);
                c
            }
            #[cfg(unix)]
            {
                let mut c = Command::new("sh");
                c.args(["-lc", &command]).process_group(0);
                c
            }
        };

        if !cwd.is_empty() {
            cmd.current_dir(&cwd);
        }
        cmd.stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("FORCE_COLOR", "0")
            .env("NO_COLOR", "1")
            .env("PYTHONUTF8", "1");

        if let Some(extra_env) = spec.env.as_ref() {
            for (k, v) in extra_env {
                let tk = k.trim();
                if !tk.is_empty() {
                    cmd.env(tk, v);
                }
            }
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("执行动作「{label}」失败: {e}"))?;
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        // Append system start line into the parent service's log stream
        if !key.is_empty() {
            let sys_line = {
                if let Ok(mut guard) = self.services.lock() {
                    let entry = guard
                        .entry(key.clone())
                        .or_insert_with(|| ManagedService::new(key.clone(), None));
                    Some(entry.push_log("system", format!("[MarkLite] 执行动作「{label}」· $ {command}")))
                } else {
                    None
                }
            };
            if let Some(line) = sys_line {
                Self::emit_logs(app, &key, vec![line]);
            }
        }

        let collected = Arc::new(Mutex::new(Vec::<String>::new()));

        for (stream_name, reader_opt) in [
            ("stdout", stdout.map(|s| Box::new(BufReader::new(s)) as Box<dyn BufRead + Send>)),
            ("stderr", stderr.map(|s| Box::new(BufReader::new(s)) as Box<dyn BufRead + Send>)),
        ] {
            let Some(mut reader) = reader_opt else {
                continue;
            };
            let services_arc = Arc::clone(&self.services);
            let collected_arc = Arc::clone(&collected);
            let app_handle = app.clone();
            let key_clone = key.clone();
            std::thread::spawn(move || {
                let mut buf = Vec::with_capacity(256);
                loop {
                    buf.clear();
                    match reader.read_until(b'\n', &mut buf) {
                        Ok(0) => break,
                        Ok(_) => {
                            let raw = String::from_utf8_lossy(&buf);
                            let clean = strip_ansi_escape(raw.trim_end_matches(['\r', '\n']));
                            if let Ok(mut out_vec) = collected_arc.lock() {
                                if out_vec.len() < 120 {
                                    out_vec.push(clean.clone());
                                }
                            }
                            if !key_clone.is_empty() {
                                let pushed = if let Ok(mut guard) = services_arc.lock() {
                                    guard
                                        .get_mut(&key_clone)
                                        .map(|svc| svc.push_log(stream_name, clean))
                                } else {
                                    None
                                };
                                if let Some(line) = pushed {
                                    Self::emit_logs(&app_handle, &key_clone, vec![line]);
                                }
                            }
                        }
                        Err(_) => break,
                    }
                }
            });
        }

        // Poll direct child exit instead of blocking on pipe EOF (avoids hanging when GUI apps like WeChat DevTools inherit pipes)
        let deadline = Instant::now() + Duration::from_secs(35);
        let mut exit_code: Option<i32> = None;
        let mut finished = false;
        while Instant::now() < deadline {
            match child.try_wait() {
                Ok(Some(status)) => {
                    exit_code = status.code();
                    finished = true;
                    break;
                }
                Ok(None) => std::thread::sleep(Duration::from_millis(45)),
                Err(_) => break,
            }
        }

        if finished {
            // Brief grace window for reader threads to drain buffered output
            std::thread::sleep(Duration::from_millis(120));
        }

        let output = collected
            .lock()
            .map(|v| v.join("\n"))
            .unwrap_or_default();
        let ok = if finished {
            exit_code.map(|c| c == 0).unwrap_or(true)
        } else {
            true
        };

        if !key.is_empty() {
            let done_msg = if !finished {
                format!("[MarkLite] 动作「{label}」已触发（仍在后台继续运行）")
            } else if ok {
                format!("[MarkLite] 动作「{label}」执行完成")
            } else {
                format!(
                    "[MarkLite] 动作「{label}」执行失败（退出码 {}）",
                    exit_code.unwrap_or(-1)
                )
            };
            let done_line = if let Ok(mut guard) = self.services.lock() {
                guard
                    .get_mut(&key)
                    .map(|svc| svc.push_log("system", done_msg))
            } else {
                None
            };
            if let Some(line) = done_line {
                Self::emit_logs(app, &key, vec![line]);
            }
        }

        Ok(LaunchActionResult {
            ok,
            exit_code,
            output,
            timed_out: !finished,
        })
    }
}

fn should_skip_scan_dir(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.starts_with('.')
        || matches!(
            lower.as_str(),
            "node_modules"
                | "dist"
                | "build"
                | "target"
                | "out"
                | "output"
                | "outputs"
                | "tmp"
                | "temp"
                | "docs"
                | "doc"
                | "test"
                | "tests"
                | "coverage"
                | "vendor"
                | "__pycache__"
                | ".git"
                | "skills"
                | "docker"
                | "tools"
                | "work"
        )
}

fn detect_package_manager(dir: &Path, root: &Path) -> &'static str {
    for d in [dir, root] {
        if d.join("pnpm-lock.yaml").is_file() || d.join("pnpm-workspace.yaml").is_file() {
            return "pnpm";
        }
        if d.join("yarn.lock").is_file() {
            return "yarn";
        }
        if d.join("bun.lockb").is_file() || d.join("bun.lock").is_file() {
            return "bun";
        }
    }
    "npm"
}

fn format_pkg_script_cmd(pm: &str, script: &str) -> String {
    match pm {
        "pnpm" => {
            if script == "dev" || script == "start" {
                format!("pnpm {script}")
            } else {
                format!("pnpm run {script}")
            }
        }
        "yarn" => format!("yarn {script}"),
        "bun" => format!("bun run {script}"),
        _ => format!("npm run {script}"),
    }
}

fn parse_port_from_text(content: &str) -> Option<u16> {
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with("//") {
            continue;
        }
        let upper = trimmed.to_ascii_uppercase();
        if upper.contains("VITE_SERVER_PROT=")
            || upper.contains("VITE_PORT=")
            || upper.starts_with("PORT=")
            || upper.contains("SERVER_PORT=")
        {
            if let Some((_, rhs)) = trimmed.split_once('=') {
                let digits: String = rhs.trim().chars().take_while(|c| c.is_ascii_digit()).collect();
                if let Ok(p) = digits.parse::<u16>() {
                    if p >= 1024 {
                        return Some(p);
                    }
                }
            }
        }
        if trimmed.contains("port:") || trimmed.contains("$Port") || trimmed.contains("$port") {
            let mut num_buf = String::new();
            let mut found_digits = false;
            for ch in trimmed.chars() {
                if ch.is_ascii_digit() {
                    num_buf.push(ch);
                    found_digits = true;
                } else if found_digits {
                    if let Ok(p) = num_buf.parse::<u16>() {
                        if p >= 1024 {
                            return Some(p);
                        }
                    }
                    num_buf.clear();
                    found_digits = false;
                }
            }
            if found_digits {
                if let Ok(p) = num_buf.parse::<u16>() {
                    if p >= 1024 {
                        return Some(p);
                    }
                }
            }
        }
    }
    None
}

fn sniff_frontend_port(dir: &Path) -> Option<u16> {
    for fname in [".env.default", ".env.development", ".env.local", ".env"] {
        let p = dir.join(fname);
        if let Ok(txt) = fs::read_to_string(&p) {
            if let Some(port) = parse_port_from_text(&txt) {
                return Some(port);
            }
        }
    }
    for fname in ["vite.config.ts", "vite.config.js", "vite.config.mjs"] {
        let p = dir.join(fname);
        if let Ok(txt) = fs::read_to_string(&p) {
            if let Some(port) = parse_port_from_text(&txt) {
                return Some(port);
            }
        }
    }
    None
}

fn sniff_backend_port(dir: &Path) -> Option<u16> {
    let scripts_dir = dir.join("scripts");
    if scripts_dir.is_dir() {
        if let Ok(rd) = fs::read_dir(&scripts_dir) {
            for entry in rd.flatten() {
                let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
                if name.ends_with(".ps1") && name.contains("backend") {
                    if let Ok(txt) = fs::read_to_string(entry.path()) {
                        if let Some(p) = parse_port_from_text(&txt) {
                            return Some(p);
                        }
                    }
                }
            }
        }
    }
    for rel in [
        "src/main/resources/application.yml",
        "src/main/resources/application-dev.yml",
        "src/main/resources/application.properties",
    ] {
        let p = dir.join(rel);
        if let Ok(txt) = fs::read_to_string(&p) {
            if let Some(port) = parse_port_from_text(&txt) {
                return Some(port);
            }
        }
    }
    None
}

fn rel_cwd_string(root: &Path, dir: &Path) -> String {
    if dir == root {
        return ".".to_string();
    }
    dir.strip_prefix(root)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| crate::clean_display_path(dir))
}

fn scan_single_service_dir(root: &Path, dir: &Path) -> Option<LaunchScannedService> {
    let dir_name = dir
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("service")
        .to_string();
    let abs_cwd = crate::clean_display_path(dir);
    let cwd = rel_cwd_string(root, dir);

    // 1. Check for dedicated local backend dev .cmd script
    let scripts_dir = dir.join("scripts");
    if scripts_dir.is_dir() {
        if let Ok(rd) = fs::read_dir(&scripts_dir) {
            for entry in rd.flatten() {
                let fname = entry.file_name().to_string_lossy().into_owned();
                let lower = fname.to_ascii_lowercase();
                if lower.ends_with(".cmd") && lower.contains("backend") && lower.contains("dev") {
                    let port = sniff_backend_port(dir).or(Some(8080));
                    let url = port.map(|p| format!("http://localhost:{p}"));
                    let display = if dir == root {
                        format!("{dir_name} Backend API")
                    } else {
                        dir_name.clone()
                    };
                    return Some(LaunchScannedService {
                        name: display,
                        cwd,
                        abs_cwd,
                        command: format!("scripts\\{fname}"),
                        port,
                        url,
                        auto_open: false,
                        kind: "backend".to_string(),
                        profiles: Vec::new(),
                    });
                }
            }
        }
    }

    // 2. Check package.json (Miniapp or Frontend / Node service)
    let pkg_path = dir.join("package.json");
    if pkg_path.is_file() {
        if let Ok(raw) = fs::read_to_string(&pkg_path) {
            if let Ok(val) = serde_json::from_str::<JsonValue>(&raw) {
                let scripts = val.get("scripts").and_then(|s| s.as_object());
                let is_miniapp = dir.join("project.config.json").is_file();
                if let Some(scripts_map) = scripts {
                    let pm = detect_package_manager(dir, root);
                    let mut profiles: Vec<LaunchScannedProfile> = Vec::new();
                    if is_miniapp {
                        for key in ["dev:weapp:dev", "dev:weapp:local", "dev:weapp:release", "dev:weapp"] {
                            if scripts_map.contains_key(key) {
                                let label = key
                                    .strip_prefix("dev:weapp:")
                                    .unwrap_or("default")
                                    .to_string();
                                profiles.push(LaunchScannedProfile {
                                    id: label.clone(),
                                    label,
                                    command: format_pkg_script_cmd(pm, key),
                                    port: None,
                                });
                            }
                        }
                    } else {
                        for key in ["dev", "dev:local", "dev:test", "dev:release"] {
                            if scripts_map.contains_key(key) {
                                let label = key.strip_prefix("dev:").unwrap_or("default").to_string();
                                profiles.push(LaunchScannedProfile {
                                    id: label.clone(),
                                    label,
                                    command: format_pkg_script_cmd(pm, key),
                                    port: None,
                                });
                            }
                        }
                    }
                    if profiles.len() <= 1 {
                        profiles.clear();
                    }

                    let chosen_script = if is_miniapp {
                        ["dev:weapp:dev", "dev:weapp", "dev"]
                            .into_iter()
                            .find(|k| scripts_map.contains_key(*k))
                    } else {
                        ["dev", "serve", "start"]
                            .into_iter()
                            .find(|k| scripts_map.contains_key(*k))
                    };

                    if let Some(script_name) = chosen_script {
                        let cmd_str = format_pkg_script_cmd(pm, script_name);
                        let port = if is_miniapp {
                            None
                        } else {
                            sniff_frontend_port(dir)
                        };
                        let url = port.map(|p| format!("http://localhost:{p}"));
                        return Some(LaunchScannedService {
                            name: if is_miniapp {
                                format!("{dir_name} (小程序)")
                            } else {
                                dir_name
                            },
                            cwd,
                            abs_cwd,
                            command: cmd_str,
                            port,
                            url,
                            auto_open: !is_miniapp && port.is_some(),
                            kind: if is_miniapp {
                                "miniapp".to_string()
                            } else {
                                "frontend".to_string()
                            },
                            profiles,
                        });
                    }
                }
            }
        }
    }

    // 3. Maven / Go fallback for subdirs (skip if already handled by root backend cmd)
    if dir.join("pom.xml").is_file() {
        let port = sniff_backend_port(dir).or(Some(8080));
        return Some(LaunchScannedService {
            name: format!("{dir_name} (Maven)"),
            cwd,
            abs_cwd,
            command: "mvn spring-boot:run".to_string(),
            port,
            url: port.map(|p| format!("http://localhost:{p}")),
            auto_open: false,
            kind: "backend".to_string(),
            profiles: Vec::new(),
        });
    }
    if dir.join("go.mod").is_file() {
        return Some(LaunchScannedService {
            name: format!("{dir_name} (Go)"),
            cwd,
            abs_cwd,
            command: "go run .".to_string(),
            port: Some(8080),
            url: Some("http://localhost:8080".to_string()),
            auto_open: false,
            kind: "backend".to_string(),
            profiles: Vec::new(),
        });
    }

    None
}

pub fn scan_project_directory(root_dir: &str) -> Result<LaunchScannedProject, String> {
    let root = PathBuf::from(root_dir.trim());
    if !root.is_dir() {
        return Err("所选目录不存在".to_string());
    }
    let clean_root = crate::clean_display_path(&root);
    let project_name = root
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("新项目")
        .to_string();

    let mut services: Vec<LaunchScannedService> = Vec::new();
    let mut root_has_backend_cmd = false;

    if let Some(root_svc) = scan_single_service_dir(&root, &root) {
        if root_svc.kind == "backend" {
            root_has_backend_cmd = true;
        }
        services.push(root_svc);
    }

    if let Ok(rd) = fs::read_dir(&root) {
        let mut subdirs: Vec<PathBuf> = rd
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.is_dir()
                    && p.file_name()
                        .and_then(|s| s.to_str())
                        .map(|n| !should_skip_scan_dir(n))
                        .unwrap_or(false)
            })
            .collect();
        subdirs.sort();

        for sub in subdirs {
            let sub_name_lower = sub
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            // Skip duplicate backend dir if root already exposes a backend dev script
            if root_has_backend_cmd && sub_name_lower == "backend" {
                continue;
            }
            if let Some(svc) = scan_single_service_dir(&root, &sub) {
                services.push(svc);
                continue;
            }
            // One level deeper for monorepo container folders (frontend/, apps/, packages/, services/)
            if matches!(
                sub_name_lower.as_str(),
                "frontend" | "apps" | "packages" | "services" | "clients" | "web"
            ) {
                if let Ok(rd2) = fs::read_dir(&sub) {
                    let mut nested: Vec<PathBuf> = rd2
                        .flatten()
                        .map(|e| e.path())
                        .filter(|p| {
                            p.is_dir()
                                && p.file_name()
                                    .and_then(|s| s.to_str())
                                    .map(|n| !should_skip_scan_dir(n))
                                    .unwrap_or(false)
                        })
                        .collect();
                    nested.sort();
                    for leaf in nested {
                        if let Some(svc) = scan_single_service_dir(&root, &leaf) {
                            services.push(svc);
                        }
                    }
                }
            }
        }
    }

    Ok(LaunchScannedProject {
        name: project_name,
        root_dir: clean_root,
        services,
    })
}

pub fn open_directory_in_terminal(cwd: &str) -> Result<bool, String> {
    let dir = PathBuf::from(cwd.trim());
    if !dir.is_dir() {
        return Err(format!("目录不存在：{cwd}"));
    }
    let dir_str = crate::clean_display_path(&dir);

    #[cfg(windows)]
    {
        // Prefer Windows Terminal if installed, fallback to PowerShell window
        if Command::new("wt.exe").args(["-d", &dir_str]).spawn().is_ok() {
            return Ok(true);
        }
        let mut cmd = Command::new("cmd.exe");
        cmd.args(["/C", "start", "", "/D", &dir_str, "powershell.exe", "-NoExit"])
            .creation_flags(CREATE_NO_WINDOW);
        cmd.spawn()
            .map_err(|e| format!("打开终端失败: {e}"))?;
        Ok(true)
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .args(["-a", "Terminal", &dir_str])
            .spawn()
            .map_err(|e| format!("打开终端失败: {e}"))?;
        Ok(true)
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for (term, args) in [
            ("x-terminal-emulator", vec!["--working-directory", &dir_str]),
            ("gnome-terminal", vec!["--working-directory", &dir_str]),
            ("konsole", vec!["--workdir", &dir_str]),
        ] {
            if Command::new(term).args(&args).spawn().is_ok() {
                return Ok(true);
            }
        }
        Err("未找到可用的系统终端".to_string())
    }
}

pub fn open_directory_in_editor(cwd: &str) -> Result<bool, String> {
    let dir = PathBuf::from(cwd.trim());
    if !dir.is_dir() {
        return Err(format!("目录不存在：{cwd}"));
    }
    let dir_str = crate::clean_display_path(&dir);

    #[cfg(windows)]
    {
        // Try Cursor / VS Code CLI silently
        for cli in ["cursor", "code"] {
            let mut probe = Command::new("cmd.exe");
            probe
                .args(["/C", "where", cli])
                .creation_flags(CREATE_NO_WINDOW);
            if let Ok(out) = probe.output() {
                if out.status.success() {
                    let mut open_cmd = Command::new("cmd.exe");
                    open_cmd
                        .args(["/C", cli, &dir_str])
                        .creation_flags(CREATE_NO_WINDOW);
                    if open_cmd.spawn().is_ok() {
                        return Ok(true);
                    }
                }
            }
        }
        // Fallback to opening folder in Explorer
        let _ = Command::new("explorer.exe").arg(&dir_str).spawn();
        Ok(true)
    }
    #[cfg(target_os = "macos")]
    {
        for app_name in ["Cursor", "Visual Studio Code"] {
            if Command::new("open")
                .args(["-a", app_name, &dir_str])
                .spawn()
                .is_ok()
            {
                return Ok(true);
            }
        }
        let _ = Command::new("open").arg(&dir_str).spawn();
        Ok(true)
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for cli in ["cursor", "code"] {
            if Command::new(cli).arg(&dir_str).spawn().is_ok() {
                return Ok(true);
            }
        }
        let _ = Command::new("xdg-open").arg(&dir_str).spawn();
        Ok(true)
    }
}

fn read_head_branch_from_git_dir(git_dir: &Path) -> Option<(String, bool)> {
    let head_path = git_dir.join("HEAD");
    let raw = fs::read_to_string(&head_path).ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix("ref:") {
        let ref_str = rest.trim();
        let branch = ref_str
            .strip_prefix("refs/heads/")
            .or_else(|| ref_str.strip_prefix("refs/tags/"))
            .or_else(|| ref_str.strip_prefix("refs/"))
            .unwrap_or(ref_str)
            .to_string();
        if branch.is_empty() {
            return None;
        }
        return Some((branch, false));
    }
    let short_sha: String = trimmed.chars().take(7).collect();
    if short_sha.is_empty() {
        None
    } else {
        Some((format!("@{short_sha}"), true))
    }
}

fn resolve_git_branch_for_dir(raw_dir: &str) -> LaunchGitBranchInfo {
    let trimmed = raw_dir.trim();
    if trimmed.is_empty() {
        return LaunchGitBranchInfo {
            dir: raw_dir.to_string(),
            branch: None,
            repo_root: None,
            detached: false,
        };
    }

    let start = PathBuf::from(trimmed);
    let mut current = if start.is_file() {
        start.parent().map(Path::to_path_buf).unwrap_or(start)
    } else {
        start
    };

    for _ in 0..12 {
        let dot_git = current.join(".git");
        if dot_git.is_dir() {
            if let Some((branch, detached)) = read_head_branch_from_git_dir(&dot_git) {
                return LaunchGitBranchInfo {
                    dir: raw_dir.to_string(),
                    branch: Some(branch),
                    repo_root: Some(crate::clean_display_path(&current)),
                    detached,
                };
            }
        } else if dot_git.is_file() {
            // Worktree or submodule: `.git` file contains `gitdir: <path>`
            if let Ok(content) = fs::read_to_string(&dot_git) {
                if let Some(rest) = content.trim().strip_prefix("gitdir:") {
                    let raw_target = rest.trim();
                    let target_path = PathBuf::from(raw_target);
                    let resolved_git_dir = if target_path.is_absolute() {
                        target_path
                    } else {
                        current.join(target_path)
                    };
                    if let Some((branch, detached)) =
                        read_head_branch_from_git_dir(&resolved_git_dir)
                    {
                        return LaunchGitBranchInfo {
                            dir: raw_dir.to_string(),
                            branch: Some(branch),
                            repo_root: Some(crate::clean_display_path(&current)),
                            detached,
                        };
                    }
                }
            }
        }
        let Some(parent) = current.parent() else {
            break;
        };
        if parent == current {
            break;
        }
        current = parent.to_path_buf();
    }

    LaunchGitBranchInfo {
        dir: raw_dir.to_string(),
        branch: None,
        repo_root: None,
        detached: false,
    }
}

pub fn query_git_branches(dirs: Vec<String>) -> Vec<LaunchGitBranchInfo> {
    let mut seen: HashMap<String, LaunchGitBranchInfo> = HashMap::new();
    let mut out = Vec::with_capacity(dirs.len());
    for d in dirs {
        let key = d.trim().to_string();
        if key.is_empty() {
            continue;
        }
        if let Some(cached) = seen.get(&key) {
            let mut copy = cached.clone();
            copy.dir = d;
            out.push(copy);
        } else {
            let info = resolve_git_branch_for_dir(&d);
            seen.insert(key, info.clone());
            out.push(info);
        }
    }
    out
}

fn new_silent_git_cmd(repo_root: &str) -> Command {
    let mut cmd = Command::new("git");
    cmd.args(["-C", repo_root]);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    cmd
}

fn is_valid_git_ref_input(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('-')
        && !name.contains("..")
        && !name.contains("@{")
        && !name.chars().any(|c| c.is_control() || c.is_whitespace())
}

fn extract_local_name_from_remote_branch(repo_root: &str, remote_branch: &str) -> Option<String> {
    if let Ok(out) = new_silent_git_cmd(repo_root).args(["remote"]).output() {
        if out.status.success() {
            let mut remotes: Vec<String> = String::from_utf8_lossy(&out.stdout)
                .lines()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string)
                .collect();
            remotes.sort_by(|a, b| b.len().cmp(&a.len()));
            for remote in remotes {
                let prefix = format!("{remote}/");
                if let Some(rest) = remote_branch.strip_prefix(&prefix) {
                    if !rest.is_empty() {
                        return Some(rest.to_string());
                    }
                }
            }
        }
    }
    remote_branch
        .split_once('/')
        .map(|(_, rest)| rest.to_string())
        .filter(|s| !s.is_empty())
}

pub fn list_git_branches(raw_dir: &str) -> Result<LaunchGitBranchList, String> {
    let info = resolve_git_branch_for_dir(raw_dir);
    let Some(repo_root) = info.repo_root.clone() else {
        return Err("当前目录不是 Git 仓库".to_string());
    };

    let branch_out = new_silent_git_cmd(&repo_root)
        .args([
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname:short)",
            "refs/heads",
        ])
        .output()
        .map_err(|e| format!("无法调用 git：{e}"))?;

    if !branch_out.status.success() {
        let err = String::from_utf8_lossy(&branch_out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "读取分支列表失败".to_string()
        } else {
            err
        });
    }

    let mut branches: Vec<String> = String::from_utf8_lossy(&branch_out.stdout)
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .collect();

    if let Some(ref cur) = info.branch {
        if !info.detached && !branches.iter().any(|b| b == cur) {
            branches.insert(0, cur.clone());
        }
    }

    let remote_branches: Vec<String> = new_silent_git_cmd(&repo_root)
        .args([
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname:short)\t%(symref)",
            "refs/remotes",
        ])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .filter_map(|line| {
                    let mut parts = line.splitn(2, '\t');
                    let name = parts.next()?.trim();
                    let symref = parts.next().unwrap_or("").trim();
                    if name.is_empty()
                        || !symref.is_empty()
                        || !name.contains('/')
                        || name.ends_with("/HEAD")
                    {
                        return None;
                    }
                    Some(name.to_string())
                })
                .collect()
        })
        .unwrap_or_default();

    let dirty_count = new_silent_git_cmd(&repo_root)
        .args(["status", "--porcelain", "--untracked-files=no"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .filter(|l| !l.trim().is_empty())
                .count()
        })
        .unwrap_or(0);

    Ok(LaunchGitBranchList {
        repo_root,
        current_branch: info.branch,
        detached: info.detached,
        dirty_count,
        branches,
        remote_branches,
    })
}

pub fn fetch_git_remotes(raw_dir: &str) -> Result<LaunchGitBranchList, String> {
    let info = resolve_git_branch_for_dir(raw_dir);
    let Some(repo_root) = info.repo_root else {
        return Err("当前目录不是 Git 仓库".to_string());
    };

    let out = new_silent_git_cmd(&repo_root)
        .args(["fetch", "--all", "--prune"])
        .output()
        .map_err(|e| format!("无法调用 git：{e}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if msg.is_empty() {
            "拉取远程分支失败".to_string()
        } else {
            msg
        });
    }

    list_git_branches(raw_dir)
}

pub fn checkout_git_branch(
    raw_dir: &str,
    branch: &str,
    is_remote: bool,
) -> Result<LaunchGitBranchInfo, String> {
    let clean_branch = branch.trim();
    if !is_valid_git_ref_input(clean_branch) {
        return Err("分支名不合法".to_string());
    }

    let info = resolve_git_branch_for_dir(raw_dir);
    let Some(repo_root) = info.repo_root else {
        return Err("当前目录不是 Git 仓库".to_string());
    };

    let out = if is_remote {
        let Some(local_name) = extract_local_name_from_remote_branch(&repo_root, clean_branch)
        else {
            return Err("远程分支名不合法".to_string());
        };
        if !is_valid_git_ref_input(&local_name) {
            return Err("远程分支对应的本地分支名不合法".to_string());
        }

        let local_ref = format!("refs/heads/{local_name}");
        let local_exists = new_silent_git_cmd(&repo_root)
            .args(["show-ref", "--verify", "--quiet", &local_ref])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);

        if local_exists {
            new_silent_git_cmd(&repo_root)
                .args(["checkout", &local_name])
                .output()
                .map_err(|e| format!("无法调用 git：{e}"))?
        } else {
            let remote_ref = format!("refs/remotes/{clean_branch}");
            new_silent_git_cmd(&repo_root)
                .args(["checkout", "--track", "-b", &local_name, &remote_ref])
                .output()
                .map_err(|e| format!("无法调用 git：{e}"))?
        }
    } else {
        new_silent_git_cmd(&repo_root)
            .args(["checkout", clean_branch])
            .output()
            .map_err(|e| format!("无法调用 git：{e}"))?
    };

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if msg.is_empty() {
            format!("切换分支「{clean_branch}」失败")
        } else {
            msg
        });
    }

    Ok(resolve_git_branch_for_dir(raw_dir))
}

pub fn pull_git_branch(raw_dir: &str) -> Result<LaunchGitPullResult, String> {
    let info = resolve_git_branch_for_dir(raw_dir);
    let Some(repo_root) = info.repo_root else {
        return Err("当前目录不是 Git 仓库".to_string());
    };
    if info.detached {
        return Err("当前处于游离 HEAD 状态，请先切换到具体分支后再拉取更新".to_string());
    }

    let out = new_silent_git_cmd(&repo_root)
        .args(["pull", "--ff-only"])
        .output()
        .map_err(|e| format!("无法调用 git：{e}"))?;

    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();

    if !out.status.success() {
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if msg.is_empty() {
            "拉取当前分支更新失败".to_string()
        } else {
            msg
        });
    }

    let lower = stdout.to_lowercase();
    let up_to_date = lower.contains("already up to date") || lower.contains("already up-to-date");
    let summary = if up_to_date {
        "当前分支已是最新".to_string()
    } else if !stdout.is_empty() {
        let lines: Vec<&str> = stdout.lines().take(3).collect();
        lines.join(" · ")
    } else {
        "已拉取最新代码".to_string()
    };

    Ok(LaunchGitPullResult {
        info: resolve_git_branch_for_dir(raw_dir),
        message: summary,
        updated: !up_to_date,
    })
}
