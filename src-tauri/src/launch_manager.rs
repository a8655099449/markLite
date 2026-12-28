use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader};
#[cfg(unix)]
use std::os::unix::process::CommandExt;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};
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

    fn emit_state(app: &tauri::AppHandle, state: &LaunchServiceRuntimeState) {
        let _ = app.emit(LAUNCH_STATE_EVENT, state.clone());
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
                return Ok(LaunchServiceRuntimeState {
                    service_key: key,
                    status: "external-running".to_string(),
                    pid: None,
                    port: Some(port),
                    detected_url: Some(format!("http://localhost:{port}")),
                    started_at: None,
                    exit_code: None,
                    last_error: None,
                    log_count: 0,
                    external: true,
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

        Self::emit_state(app, &initial_snap);
        Self::emit_logs(app, &key, vec![sys_log]);

        // Spawn reader threads with 80ms / 50-line throttling so heavy dev logs never freeze UI
        for (stream_name, reader_opt) in [
            ("stdout", stdout.map(|s| Box::new(BufReader::new(s)) as Box<dyn BufRead + Send>)),
            ("stderr", stderr.map(|s| Box::new(BufReader::new(s)) as Box<dyn BufRead + Send>)),
        ] {
            let Some(mut reader) = reader_opt else {
                continue;
            };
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
            });
        }

        // Lightweight exit & port-readiness watcher thread
        let services_watch = Arc::clone(&self.services);
        let app_watch = app.clone();
        let key_watch = key.clone();
        let watch_port = spec.port;
        std::thread::spawn(move || {
            loop {
                std::thread::sleep(Duration::from_millis(350));
                let (finished_snap, finished_log, check_port_now, still_alive) = {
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
                        let code_msg = match fin.exit_code {
                            Some(c) => format!("[MarkLite] 进程已退出（退出码 {c}）"),
                            None => "[MarkLite] 进程已停止".to_string(),
                        };
                        let log_line = svc.push_log("system", code_msg);
                        (Some(fin), Some(log_line), None, false)
                    } else if svc.status == "starting" {
                        let target_port = svc.port.or(watch_port);
                        (None, None, Some(target_port), true)
                    } else {
                        (None, None, None, svc.child.is_some())
                    }
                };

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

                if let Some(log_line) = finished_log {
                    Self::emit_logs(&app_watch, &key_watch, vec![log_line]);
                }
                if let Some(snap) = ready_snap {
                    Self::emit_state(&app_watch, &snap);
                }
                if let Some(fin) = finished_snap {
                    Self::emit_state(&app_watch, &fin);
                    break;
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
                        },
                        None,
                    )
                }
            };
            if let Some(log_line) = stopped_log {
                Self::emit_logs(app, &key, vec![log_line]);
            }
            Self::emit_state(app, &final_snap);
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
        };
        Self::emit_state(app, &stopped);
        Ok(stopped)
    }

    pub fn get_snapshot(
        &self,
        queries: Vec<LaunchSnapshotQuery>,
    ) -> Vec<LaunchServiceRuntimeState> {
        let mut results = Vec::with_capacity(queries.len());
        let port_map: HashMap<u16, u32> = {
            let need_ports = queries.iter().any(|q| q.port.is_some());
            if need_ports {
                crate::query_listening_ports(None)
                    .into_iter()
                    .map(|e| (e.port, e.pid))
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
                    if let Some(&ext_pid) = port_map.get(&port) {
                        results.push(LaunchServiceRuntimeState {
                            service_key: q.service_key,
                            status: "external-running".to_string(),
                            pid: Some(ext_pid),
                            port: Some(port),
                            detected_url: Some(format!("http://localhost:{port}")),
                            started_at: None,
                            exit_code: None,
                            last_error: None,
                            log_count: svc.logs.len(),
                            external: true,
                        });
                        continue;
                    }
                }
                results.push(svc.snapshot());
            } else if let Some(port) = q.port {
                if let Some(&ext_pid) = port_map.get(&port) {
                    results.push(LaunchServiceRuntimeState {
                        service_key: q.service_key,
                        status: "external-running".to_string(),
                        pid: Some(ext_pid),
                        port: Some(port),
                        detected_url: Some(format!("http://localhost:{port}")),
                        started_at: None,
                        exit_code: None,
                        last_error: None,
                        log_count: 0,
                        external: true,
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
}
