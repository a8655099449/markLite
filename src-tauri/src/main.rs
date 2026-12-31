// Prevents an additional console window on Windows in release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod launch_manager;
use launch_manager::{
    checkout_git_branch, fetch_git_remotes, list_git_branches, open_directory_in_editor,
    open_directory_in_terminal, pull_git_branch, query_git_branches, scan_project_directory,
    LaunchActionResult, LaunchActionSpec, LaunchGitBranchInfo, LaunchGitBranchList,
    LaunchGitPullResult, LaunchLogLine, LaunchManagerState, LaunchScannedProject,
    LaunchServiceRuntimeState, LaunchSnapshotQuery, LaunchStartSpec,
};

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
#[cfg(windows)]
use std::io::{BufRead, BufReader};
#[cfg(not(windows))]
use std::io::Write;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::{Component, Path, PathBuf};
#[cfg(windows)]
use std::process::Child;
use std::process::{Command, Stdio};
#[cfg(windows)]
use std::sync::atomic::{AtomicIsize, AtomicU32};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::{Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;
const UPDATE_STATE_EVENT: &str = "marklite-update:state";
const OPEN_FILES_EVENT: &str = "marklite-open-files";
const OPEN_FOLDERS_EVENT: &str = "marklite-open-folders";
const IMAGE_VIEWER_OPEN_EVENT: &str = "marklite-image-viewer-open";
const IMAGE_VIEWER_RESET_EVENT: &str = "marklite-image-viewer-reset";
const WARM_IMAGE_VIEWER_LABEL: &str = "img-viewer-1";
const WARM_QUICK_LAUNCHER_LABEL: &str = "quick-launcher";
const WARM_WINDOW_IDLE_TTL_SECS: u64 = 180;
const QUICK_LAUNCHER_IDLE_TTL_SECS: u64 = 1800;
static WARM_IMAGE_HIDE_GEN: AtomicU64 = AtomicU64::new(0);
static QUICK_LAUNCHER_HIDE_GEN: AtomicU64 = AtomicU64::new(0);
static QUICK_LAUNCHER_LAST_SHOW_MS: AtomicU64 = AtomicU64::new(0);
// 0 = apps, 1 = clipboard
static QUICK_LAUNCHER_LAST_MODE: AtomicU8 = AtomicU8::new(0);
#[cfg(windows)]
static PREVIOUS_FOREGROUND_HWND: AtomicIsize = AtomicIsize::new(0);
const QUICK_LAUNCHER_SHOW_EVENT: &str = "marklite-quick-launcher-show";
const QUICK_LAUNCHER_HIDE_EVENT: &str = "marklite-quick-launcher-hide";
const QUICK_APPEND_TODO_EVENT: &str = "marklite-quick-append-todo";
const NATIVE_DRAG_DROP_EVENT: &str = "marklite-native-drag-drop";
const OPEN_SETTINGS_EVENT: &str = "marklite-open-settings";
const CLIPBOARD_CHANGED_EVENT: &str = "marklite-clipboard-changed";

fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn schedule_idle_warm_window_reclaim(
    app: tauri::AppHandle,
    label: &'static str,
    gen_counter: &'static AtomicU64,
) {
    let seq = gen_counter.fetch_add(1, Ordering::SeqCst) + 1;
    let ttl_secs = if label == WARM_QUICK_LAUNCHER_LABEL {
        QUICK_LAUNCHER_IDLE_TTL_SECS
    } else {
        WARM_WINDOW_IDLE_TTL_SECS
    };
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(ttl_secs));
        if gen_counter.load(Ordering::SeqCst) != seq {
            return;
        }
        let life = app.state::<AppLifecycleState>();
        if life.is_quitting.load(Ordering::Relaxed) {
            return;
        }
        if let Some(win) = app.get_webview_window(label) {
            if !win.is_visible().unwrap_or(false) {
                if label == WARM_IMAGE_VIEWER_LABEL {
                    if let Ok(mut guard) = app.state::<Mutex<StandaloneImageWindows>>().lock() {
                        guard.by_label.remove(label);
                    }
                }
                let _ = win.destroy();
            }
        }
    });
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeDragDropPayload {
    phase: String,
    paths: Vec<String>,
    dirs: Vec<String>,
    x: f64,
    y: f64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GlobalHotkeyStatus {
    shortcut: String,
    registered: bool,
    supported: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalFilePayload {
    path: String,
    name: String,
    content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    doc_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    encoding: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    base64_data: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceTreeItem {
    name: String,
    relative_path: String,
    is_dir: bool,
    full_path: Option<String>,
    children: Option<Vec<WorkspaceTreeItem>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceDirResult {
    folder_name: String,
    root_path: String,
    entries: Vec<WorkspaceTreeItem>,
}

fn clean_display_path(path: &Path) -> String {
    let raw = path.to_string_lossy().into_owned();
    raw.strip_prefix(r"\\?\")
        .map(|s| s.to_string())
        .unwrap_or(raw)
}

const MAX_WORKSPACE_DEPTH: usize = 8;
const MAX_WORKSPACE_FILES: usize = 8000;
const MAX_TEXT_STREAM_BYTES: u64 = 2 * 1024 * 1024;

fn read_bytes_for_doc(path: &Path) -> std::io::Result<Vec<u8>> {
    let doc_kind = infer_doc_kind_from_path(path);
    // Mobile app packages (.apk / .ipa) can be 200MB-1GB+; never read the whole
    // archive into memory or Base64-encode it over IPC. Verify readability and
    // let the viewer stream ZIP directory + required entries via range reads.
    if doc_kind == "app" {
        let meta = fs::metadata(path)?;
        if !meta.is_file() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "目标不是有效文件",
            ));
        }
        return Ok(Vec::new());
    }
    if doc_kind == "image" {
        let meta = fs::metadata(path)?;
        if !meta.is_file() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "目标不是有效文件",
            ));
        }
        let is_svgz = path
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.eq_ignore_ascii_case("svgz"))
            .unwrap_or(false);
        // Large images (> 4MB) and all .svgz files bypass Base64 IPC encoding so
        // ImageViewer streams them directly from disk via Tauri asset:// protocol.
        const MAX_INLINE_IMAGE_IPC_BYTES: u64 = 4 * 1024 * 1024;
        if is_svgz || meta.len() > MAX_INLINE_IMAGE_IPC_BYTES {
            return Ok(Vec::new());
        }
        return fs::read(path);
    }
    if matches!(doc_kind, "docx" | "pdf" | "epub" | "sheet" | "zip" | "har") {
        return fs::read(path);
    }
    let file = fs::File::open(path)?;
    let mut buf = Vec::new();
    file.take(MAX_TEXT_STREAM_BYTES + 1).read_to_end(&mut buf)?;
    Ok(buf)
}

fn scan_workspace_dir(
    dir: &Path,
    prefix: &str,
    depth: usize,
    file_count: &mut usize,
) -> Vec<WorkspaceTreeItem> {
    if depth > MAX_WORKSPACE_DEPTH || *file_count >= MAX_WORKSPACE_FILES {
        return Vec::new();
    }
    let Ok(read_dir) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut dirs: Vec<WorkspaceTreeItem> = Vec::new();
    let mut files: Vec<WorkspaceTreeItem> = Vec::new();

    for entry in read_dir.flatten() {
        if *file_count >= MAX_WORKSPACE_FILES {
            break;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let rel = if prefix.is_empty() {
            name.clone()
        } else {
            format!("{prefix}/{name}")
        };
        if path.is_dir() {
            if matches!(
                name.as_str(),
                "node_modules" | "dist" | "build" | "target"
            ) {
                continue;
            }
            let children = scan_workspace_dir(&path, &rel, depth + 1, file_count);
            if !children.is_empty() || depth <= 2 {
                dirs.push(WorkspaceTreeItem {
                    name,
                    relative_path: rel,
                    is_dir: true,
                    full_path: Some(clean_display_path(&path)),
                    children: Some(children),
                });
            }
        } else if is_supported_markdown_path(&path) {
            *file_count += 1;
            files.push(WorkspaceTreeItem {
                name,
                relative_path: rel,
                is_dir: false,
                full_path: Some(clean_display_path(&path)),
                children: None,
            });
        }
    }

    dirs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    files.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    dirs.extend(files);
    dirs
}

struct PendingOpenFiles(Mutex<Vec<LocalFilePayload>>);
struct PendingOpenFolders(Mutex<Vec<String>>);
struct PendingOpenSettings(AtomicBool);

struct AppLifecycleState {
    close_to_tray: AtomicBool,
    is_quitting: AtomicBool,
}

impl Default for AppLifecycleState {
    fn default() -> Self {
        Self {
            close_to_tray: AtomicBool::new(true),
            is_quitting: AtomicBool::new(false),
        }
    }
}

#[tauri::command]
fn set_close_to_tray(enabled: bool, state: tauri::State<'_, AppLifecycleState>) {
    state.close_to_tray.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.state::<AppLifecycleState>()
        .is_quitting
        .store(true, Ordering::Relaxed);
    app.state::<GlobalHotkeyState>().shutdown();
    app.state::<LaunchManagerState>().shutdown_all();
    app.exit(0);
}

#[derive(Default)]
struct StandaloneImageWindows {
    next_id: u64,
    by_label: HashMap<String, String>,
}

fn is_supported_image_path(path: &Path) -> bool {
    path.is_file() && infer_doc_kind_from_path(path) == "image"
}

fn normalize_path_key(path: &str) -> String {
    #[cfg(windows)]
    {
        path.replace('\\', "/").to_ascii_lowercase()
    }
    #[cfg(not(windows))]
    {
        path.to_string()
    }
}

fn ensure_main_window(app: &tauri::AppHandle) -> (Option<tauri::WebviewWindow>, bool) {
    ensure_main_window_with_visibility(app, true)
}

fn ensure_main_window_with_visibility(
    app: &tauri::AppHandle,
    visible: bool,
) -> (Option<tauri::WebviewWindow>, bool) {
    if let Some(window) = app.get_webview_window("main") {
        if visible {
            let _ = window.show();
            if let Ok(true) = window.is_minimized() {
                let _ = window.unminimize();
            }
            let _ = window.set_focus();
        }
        return (Some(window), false);
    }

    let built = tauri::WebviewWindowBuilder::new(
        app,
        "main",
        tauri::WebviewUrl::App("index.html".into()),
    )
    .title("MarkLite")
    .inner_size(1220.0, 800.0)
    .min_inner_size(420.0, 480.0)
    .resizable(true)
    .decorations(false)
    .visible(visible)
    .build()
    .ok();

    if let Some(ref win) = built {
        let app_handle = app.clone();
        win.on_window_event(move |event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                let life = app_handle.state::<AppLifecycleState>();
                if !life.is_quitting.load(Ordering::Relaxed)
                    && life.close_to_tray.load(Ordering::Relaxed)
                {
                    api.prevent_close();
                    if let Some(w) = app_handle.get_webview_window("main") {
                        let _ = w.hide();
                    }
                } else {
                    if let Some(warm) = app_handle.get_webview_window(WARM_IMAGE_VIEWER_LABEL) {
                        if !warm.is_visible().unwrap_or(false) {
                            let _ = warm.destroy();
                        }
                    }
                    if let Some(ql) = app_handle.get_webview_window(WARM_QUICK_LAUNCHER_LABEL) {
                        let _ = ql.destroy();
                    }
                }
            }
            tauri::WindowEvent::DragDrop(drag_event) => {
                let scale = app_handle
                    .get_webview_window("main")
                    .and_then(|w| w.scale_factor().ok())
                    .filter(|s| *s > 0.0)
                    .unwrap_or(1.0);
                match drag_event {
                    tauri::DragDropEvent::Enter { position, .. }
                    | tauri::DragDropEvent::Over { position } => {
                        let _ = app_handle.emit(
                            NATIVE_DRAG_DROP_EVENT,
                            NativeDragDropPayload {
                                phase: "over".to_string(),
                                paths: Vec::new(),
                                dirs: Vec::new(),
                                x: position.x / scale,
                                y: position.y / scale,
                            },
                        );
                    }
                    tauri::DragDropEvent::Leave => {
                        let _ = app_handle.emit(
                            NATIVE_DRAG_DROP_EVENT,
                            NativeDragDropPayload {
                                phase: "leave".to_string(),
                                paths: Vec::new(),
                                dirs: Vec::new(),
                                x: 0.0,
                                y: 0.0,
                            },
                        );
                    }
                    tauri::DragDropEvent::Drop { paths, position } => {
                        let mut files = Vec::new();
                        let mut dirs = Vec::new();
                        for p in paths {
                            let canonical = fs::canonicalize(p).unwrap_or_else(|_| p.clone());
                            let display = clean_display_path(&canonical);
                            if canonical.is_dir() {
                                dirs.push(display);
                            } else if canonical.is_file() {
                                files.push(display);
                            }
                        }
                        let _ = app_handle.emit(
                            NATIVE_DRAG_DROP_EVENT,
                            NativeDragDropPayload {
                                phase: "drop".to_string(),
                                paths: files,
                                dirs,
                                x: position.x / scale,
                                y: position.y / scale,
                            },
                        );
                    }
                    _ => {}
                }
            }
            _ => {}
        });
    }

    (built, true)
}

fn open_standalone_image_window(app: &tauri::AppHandle, raw_path: &str) {
    let target = PathBuf::from(raw_path.trim());
    if !is_supported_image_path(&target) {
        return;
    }
    let canonical = fs::canonicalize(&target).unwrap_or(target);
    let display_path = clean_display_path(&canonical);
    let target_key = normalize_path_key(&display_path);
    let file_name = canonical
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("图片");
    let win_title = format!("{file_name} - MarkLite 图片查看器");

    enum Action {
        Focus(String),
        ReuseWarm,
        Create(String),
    }

    let action = {
        let state = app.state::<Mutex<StandaloneImageWindows>>();
        let Ok(mut guard) = state.lock() else {
            return;
        };
        let mut stale_labels = Vec::new();
        let mut found = None;
        for (lbl, opened_path) in &guard.by_label {
            if app.get_webview_window(lbl).is_none() {
                stale_labels.push(lbl.clone());
                continue;
            }
            if !opened_path.is_empty() && normalize_path_key(opened_path) == target_key {
                found = Some(lbl.clone());
                break;
            }
        }
        for lbl in stale_labels {
            guard.by_label.remove(&lbl);
        }
        if let Some(lbl) = found {
            Action::Focus(lbl)
        } else if let Some(warm_win) = app.get_webview_window(WARM_IMAGE_VIEWER_LABEL) {
            let warm_is_idle = guard
                .by_label
                .get(WARM_IMAGE_VIEWER_LABEL)
                .map(|p| p.is_empty())
                .unwrap_or(true)
                || !warm_win.is_visible().unwrap_or(false);
            if warm_is_idle {
                guard
                    .by_label
                    .insert(WARM_IMAGE_VIEWER_LABEL.to_string(), display_path.clone());
                Action::ReuseWarm
            } else {
                guard.next_id = guard.next_id.max(1) + 1;
                let lbl = format!("img-viewer-{}", guard.next_id);
                guard.by_label.insert(lbl.clone(), display_path.clone());
                Action::Create(lbl)
            }
        } else {
            guard.next_id = guard.next_id.max(1);
            let lbl = WARM_IMAGE_VIEWER_LABEL.to_string();
            guard.by_label.insert(lbl.clone(), display_path.clone());
            Action::Create(lbl)
        }
    };

    match action {
        Action::Focus(lbl) => {
            if lbl == WARM_IMAGE_VIEWER_LABEL {
                WARM_IMAGE_HIDE_GEN.fetch_add(1, Ordering::SeqCst);
            }
            if let Some(win) = app.get_webview_window(&lbl) {
                let _ = win.show();
                if let Ok(true) = win.is_minimized() {
                    let _ = win.unminimize();
                }
                let _ = win.set_focus();
            }
        }
        Action::ReuseWarm => {
            WARM_IMAGE_HIDE_GEN.fetch_add(1, Ordering::SeqCst);
            if let Some(win) = app.get_webview_window(WARM_IMAGE_VIEWER_LABEL) {
                let _ = win.set_title(&win_title);
                let _ = win.emit(IMAGE_VIEWER_OPEN_EVENT, display_path);
                let _ = win.show();
                if let Ok(true) = win.is_minimized() {
                    let _ = win.unminimize();
                }
                let _ = win.set_focus();
            }
        }
        Action::Create(label) => {
            if label == WARM_IMAGE_VIEWER_LABEL {
                WARM_IMAGE_HIDE_GEN.fetch_add(1, Ordering::SeqCst);
            }
            match tauri::WebviewWindowBuilder::new(
                app,
                label.clone(),
                tauri::WebviewUrl::App("index.html".into()),
            )
            .initialization_script("window.__MARKLITE_WINDOW_MODE__ = 'image-viewer';")
            .title(win_title)
            .inner_size(1040.0, 720.0)
            .min_inner_size(480.0, 360.0)
            .resizable(true)
            .decorations(false)
            .center()
            .build()
            {
                Ok(win) => {
                    let app_handle = app.clone();
                    let cleanup_label = label;
                    let is_warm = cleanup_label == WARM_IMAGE_VIEWER_LABEL;
                    win.on_window_event(move |event| match event {
                        tauri::WindowEvent::CloseRequested { api, .. } if is_warm => {
                            let life = app_handle.state::<AppLifecycleState>();
                            if !life.is_quitting.load(Ordering::Relaxed)
                                && life.close_to_tray.load(Ordering::Relaxed)
                            {
                                api.prevent_close();
                                {
                                    let state = app_handle.state::<Mutex<StandaloneImageWindows>>();
                                    if let Ok(mut guard) = state.lock() {
                                        guard.by_label.remove(&cleanup_label);
                                    };
                                }
                                if let Some(w) = app_handle.get_webview_window(&cleanup_label) {
                                    let _ = w.emit(IMAGE_VIEWER_RESET_EVENT, ());
                                    let _ = w.hide();
                                }
                                schedule_idle_warm_window_reclaim(
                                    app_handle.clone(),
                                    WARM_IMAGE_VIEWER_LABEL,
                                    &WARM_IMAGE_HIDE_GEN,
                                );
                            }
                        }
                        tauri::WindowEvent::Destroyed => {
                            let state = app_handle.state::<Mutex<StandaloneImageWindows>>();
                            if let Ok(mut guard) = state.lock() {
                                guard.by_label.remove(&cleanup_label);
                            };
                        }
                        _ => {}
                    });
                }
                Err(_) => {
                    let state = app.state::<Mutex<StandaloneImageWindows>>();
                    if let Ok(mut guard) = state.lock() {
                        guard.by_label.remove(&label);
                    };
                }
            }
        }
    }
}

#[tauri::command]
fn get_standalone_image_path(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, Mutex<StandaloneImageWindows>>,
) -> Option<String> {
    let label = window.label();
    state
        .lock()
        .ok()
        .and_then(|guard| guard.by_label.get(label).cloned())
}

#[tauri::command]
fn set_standalone_image_path(
    window: tauri::WebviewWindow,
    file_path: String,
    state: tauri::State<'_, Mutex<StandaloneImageWindows>>,
) -> bool {
    let target = PathBuf::from(file_path.trim());
    if !is_supported_image_path(&target) {
        return false;
    }
    let canonical = fs::canonicalize(&target).unwrap_or(target);
    let display_path = clean_display_path(&canonical);
    let label = window.label().to_string();
    if let Ok(mut guard) = state.lock() {
        guard.by_label.insert(label, display_path);
        return true;
    }
    false
}

#[tauri::command]
async fn open_in_main_editor(app: tauri::AppHandle, file_path: String) -> Result<(), String> {
    let target = PathBuf::from(file_path.trim());
    if !is_supported_markdown_path(&target) {
        return Err("不支持的文件类型或文件不存在".to_string());
    }
    let payload = read_markdown_payload(&target).ok_or_else(|| "无法读取该文件".to_string())?;
    let already_exists = app.get_webview_window("main").is_some();
    if !already_exists {
        if let Ok(mut guard) = app.state::<PendingOpenFiles>().0.lock() {
            guard.push(payload.clone());
        }
    }
    let (_win, created) = ensure_main_window(&app);
    if !created {
        let _ = app.emit(OPEN_FILES_EVENT, vec![payload]);
    }
    Ok(())
}

// ============================================================================
// Super Launcher Warm Window + Installed Apps + Port Manager + LAN IP Info
// ============================================================================

#[cfg(windows)]
fn allow_foreground_activation() {
    #[link(name = "user32")]
    extern "system" {
        fn AllowSetForegroundWindow(dw_process_id: u32) -> i32;
    }
    const ASFW_ANY: u32 = 0xFFFF_FFFF;
    unsafe {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }
}

#[cfg(not(windows))]
fn allow_foreground_activation() {}

#[cfg(windows)]
fn capture_previous_foreground_window() {
    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> isize;
    }
    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd != 0 {
        PREVIOUS_FOREGROUND_HWND.store(hwnd, Ordering::SeqCst);
    }
}

#[cfg(not(windows))]
fn capture_previous_foreground_window() {}

#[cfg(windows)]
fn restore_previous_window_and_paste(target_hwnd: isize) {
    #[link(name = "user32")]
    extern "system" {
        fn AllowSetForegroundWindow(dw_process_id: u32) -> i32;
        fn IsWindow(hwnd: isize) -> i32;
        fn SetForegroundWindow(hwnd: isize) -> i32;
        fn GetAsyncKeyState(v_key: i32) -> i16;
        fn keybd_event(b_vk: u8, b_scan: u8, dw_flags: u32, dw_extra_info: usize);
    }
    const ASFW_ANY: u32 = 0xFFFF_FFFF;
    const KEYEVENTF_KEYUP: u32 = 0x0002;
    const VK_CONTROL: u8 = 0x11;
    const VK_V: u8 = 0x56;
    const RELEASE_MODIFIERS: [u8; 8] = [
        0x12, // VK_MENU (Alt)
        0xA4, // VK_LMENU
        0xA5, // VK_RMENU
        0x10, // VK_SHIFT
        0xA0, // VK_LSHIFT
        0xA1, // VK_RSHIFT
        0x5B, // VK_LWIN
        0x5C, // VK_RWIN
    ];

    std::thread::spawn(move || {
        // Wait briefly for the quick-launcher window to finish hiding
        std::thread::sleep(std::time::Duration::from_millis(65));
        unsafe {
            if target_hwnd != 0 && IsWindow(target_hwnd) != 0 {
                let _ = AllowSetForegroundWindow(ASFW_ANY);
                let _ = SetForegroundWindow(target_hwnd);
            }
        }
        // Let the previous foreground window regain keyboard focus
        std::thread::sleep(std::time::Duration::from_millis(55));
        unsafe {
            // Release any lingering Alt/Shift/Win modifiers so Ctrl+V isn't altered
            for vk in RELEASE_MODIFIERS {
                if (GetAsyncKeyState(vk as i32) as u16 & 0x8000) != 0 {
                    keybd_event(vk, 0, KEYEVENTF_KEYUP, 0);
                }
            }
            keybd_event(VK_CONTROL, 0, 0, 0);
            keybd_event(VK_V, 0, 0, 0);
            std::thread::sleep(std::time::Duration::from_millis(15));
            keybd_event(VK_V, 0, KEYEVENTF_KEYUP, 0);
            keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, 0);
        }
    });
}

#[cfg(not(windows))]
fn restore_previous_window_and_paste(_target_hwnd: isize) {}

#[cfg(windows)]
fn force_foreground_quick_launcher_hwnd() {
    #[link(name = "user32")]
    extern "system" {
        fn FindWindowW(lp_class_name: *const u16, lp_window_name: *const u16) -> isize;
        fn GetForegroundWindow() -> isize;
        fn GetWindowThreadProcessId(hwnd: isize, lpdw_process_id: *mut u32) -> u32;
        fn AttachThreadInput(id_attach: u32, id_attach_to: u32, f_attach: i32) -> i32;
        fn BringWindowToTop(hwnd: isize) -> i32;
        fn SetForegroundWindow(hwnd: isize) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThreadId() -> u32;
    }
    let title: Vec<u16> = "MarkLite 超级面板\0".encode_utf16().collect();
    unsafe {
        let target = FindWindowW(std::ptr::null(), title.as_ptr());
        if target == 0 {
            return;
        }
        let fg = GetForegroundWindow();
        let cur_tid = GetCurrentThreadId();
        let fg_tid = if fg != 0 {
            GetWindowThreadProcessId(fg, std::ptr::null_mut())
        } else {
            0
        };
        let attached = fg_tid != 0 && fg_tid != cur_tid && AttachThreadInput(fg_tid, cur_tid, 1) != 0;
        let _ = BringWindowToTop(target);
        let _ = SetForegroundWindow(target);
        if attached {
            let _ = AttachThreadInput(fg_tid, cur_tid, 0);
        }
    }
}

#[cfg(not(windows))]
fn force_foreground_quick_launcher_hwnd() {}

fn focus_quick_launcher_webview(win: &tauri::WebviewWindow) {
    QUICK_LAUNCHER_LAST_SHOW_MS.store(current_epoch_ms(), Ordering::SeqCst);
    allow_foreground_activation();
    let _ = win.show();
    if let Ok(true) = win.is_minimized() {
        let _ = win.unminimize();
    }
    force_foreground_quick_launcher_hwnd();
    let _ = win.set_focus();
}

fn hide_quick_launcher_webview(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window(WARM_QUICK_LAUNCHER_LABEL) {
        let _ = w.hide();
        let _ = w.emit(QUICK_LAUNCHER_HIDE_EVENT, ());
        schedule_idle_warm_window_reclaim(
            app.clone(),
            WARM_QUICK_LAUNCHER_LABEL,
            &QUICK_LAUNCHER_HIDE_GEN,
        );
    }
}

fn attach_quick_launcher_window_events(app: &tauri::AppHandle, win: &tauri::WebviewWindow) {
    let app_handle = app.clone();
    win.on_window_event(move |event| match event {
        tauri::WindowEvent::CloseRequested { api, .. } => {
            let life = app_handle.state::<AppLifecycleState>();
            if !life.is_quitting.load(Ordering::Relaxed) {
                api.prevent_close();
                hide_quick_launcher_webview(&app_handle);
            }
        }
        tauri::WindowEvent::Focused(false) => {
            let elapsed = current_epoch_ms()
                .saturating_sub(QUICK_LAUNCHER_LAST_SHOW_MS.load(Ordering::SeqCst));
            if elapsed < 450 {
                return;
            }
            if let Some(w) = app_handle.get_webview_window(WARM_QUICK_LAUNCHER_LABEL) {
                if w.is_visible().unwrap_or(false) {
                    hide_quick_launcher_webview(&app_handle);
                }
            }
        }
        _ => {}
    });
}

fn prewarm_quick_launcher_window_silently(app: &tauri::AppHandle) {
    if app.get_webview_window(WARM_QUICK_LAUNCHER_LABEL).is_some() {
        return;
    }
    // Strictly hidden & unfocused pre-warm: frontend checks `__MARKLITE_PREWARMED__`
    // and `focus_quick_launcher_window` refuses to show invisible windows, guaranteeing
    // the Super Panel NEVER pops up during app startup while making the very first
    // hotkey summon (< 20ms) instantaneous.
    if let Ok(win) = tauri::WebviewWindowBuilder::new(
        app,
        WARM_QUICK_LAUNCHER_LABEL,
        tauri::WebviewUrl::App("index.html".into()),
    )
    .initialization_script(
        "window.__MARKLITE_WINDOW_MODE__ = 'quick-launcher'; window.__MARKLITE_INITIAL_PANEL_MODE__ = 'apps'; window.__MARKLITE_PREWARMED__ = true;",
    )
    .title("MarkLite 超级面板")
    .inner_size(700.0, 520.0)
    .min_inner_size(520.0, 360.0)
    .resizable(false)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .visible(false)
    .focused(false)
    .center()
    .build()
    {
        attach_quick_launcher_window_events(app, &win);
    }
}

fn ensure_or_toggle_quick_launcher_window(
    app: &tauri::AppHandle,
    force_show: bool,
    target_mode: Option<&str>,
) {
    let requested_mode = match target_mode {
        Some("clipboard") => "clipboard",
        _ => "apps",
    };
    let requested_code: u8 = if requested_mode == "clipboard" { 1 } else { 0 };

    if let Some(win) = app.get_webview_window(WARM_QUICK_LAUNCHER_LABEL) {
        let currently_visible = win.is_visible().unwrap_or(false);
        let last_mode = QUICK_LAUNCHER_LAST_MODE.load(Ordering::SeqCst);
        if currently_visible && !force_show && (target_mode.is_none() || last_mode == requested_code)
        {
            hide_quick_launcher_webview(app);
            return;
        }
        if !currently_visible {
            capture_previous_foreground_window();
        }
        QUICK_LAUNCHER_LAST_MODE.store(requested_code, Ordering::SeqCst);
        QUICK_LAUNCHER_HIDE_GEN.fetch_add(1, Ordering::SeqCst);
        // Emit mode update before showing so the WebView paints the right tab on the very first frame;
        // skip redundant win.center() on warm re-shows to avoid DWM reposition jitter.
        let _ = win.emit(QUICK_LAUNCHER_SHOW_EVENT, requested_mode);
        focus_quick_launcher_webview(&win);
        return;
    }

    capture_previous_foreground_window();
    QUICK_LAUNCHER_LAST_MODE.store(requested_code, Ordering::SeqCst);
    QUICK_LAUNCHER_HIDE_GEN.fetch_add(1, Ordering::SeqCst);
    QUICK_LAUNCHER_LAST_SHOW_MS.store(current_epoch_ms(), Ordering::SeqCst);
    allow_foreground_activation();
    let init_script = format!(
        "window.__MARKLITE_WINDOW_MODE__ = 'quick-launcher'; window.__MARKLITE_INITIAL_PANEL_MODE__ = '{}';",
        requested_mode
    );
    if let Ok(win) = tauri::WebviewWindowBuilder::new(
        app,
        WARM_QUICK_LAUNCHER_LABEL,
        tauri::WebviewUrl::App("index.html".into()),
    )
    .initialization_script(&init_script)
    .title("MarkLite 超级面板")
    .inner_size(700.0, 520.0)
    .min_inner_size(520.0, 360.0)
    .resizable(false)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(true)
    .center()
    .build()
    {
        attach_quick_launcher_window_events(app, &win);
        focus_quick_launcher_webview(&win);
    }
}

#[tauri::command]
fn toggle_quick_launcher(app: tauri::AppHandle, mode: Option<String>) {
    ensure_or_toggle_quick_launcher_window(&app, false, mode.as_deref());
}

#[tauri::command]
fn focus_quick_launcher_window(app: tauri::AppHandle) {
    if let Some(win) = app.get_webview_window(WARM_QUICK_LAUNCHER_LABEL) {
        if win.is_visible().unwrap_or(false) {
            focus_quick_launcher_webview(&win);
        }
    }
}

#[tauri::command]
fn hide_quick_launcher(app: tauri::AppHandle) {
    hide_quick_launcher_webview(&app);
}

const DEFAULT_QUICK_LAUNCHER_HOTKEY: &str = "Alt+Space";
const HOTKEY_CONFIG_FILE: &str = "quick-launcher-hotkey.json";
const DEFAULT_CLIPBOARD_HOTKEY: &str = "Alt+Shift+V";
const CLIPBOARD_HOTKEY_CONFIG_FILE: &str = "clipboard-hotkey.json";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedHotkeyConfig {
    enabled: bool,
    shortcut: String,
}

impl Default for PersistedHotkeyConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            shortcut: DEFAULT_QUICK_LAUNCHER_HOTKEY.to_string(),
        }
    }
}

fn default_clipboard_hotkey_config() -> PersistedHotkeyConfig {
    PersistedHotkeyConfig {
        enabled: true,
        shortcut: DEFAULT_CLIPBOARD_HOTKEY.to_string(),
    }
}

fn load_persisted_hotkey_config_file(
    data_dir: &Path,
    filename: &str,
    default_shortcut: &str,
) -> PersistedHotkeyConfig {
    let fallback = PersistedHotkeyConfig {
        enabled: true,
        shortcut: default_shortcut.to_string(),
    };
    let path = data_dir.join(filename);
    let Ok(raw) = fs::read_to_string(&path) else {
        return fallback;
    };
    let Ok(mut cfg) = serde_json::from_str::<PersistedHotkeyConfig>(&raw) else {
        return fallback;
    };
    cfg.shortcut = cfg.shortcut.trim().to_string();
    if cfg.enabled && cfg.shortcut.is_empty() {
        cfg.shortcut = default_shortcut.to_string();
    }
    cfg
}

fn save_persisted_hotkey_config_file(
    data_dir: &Path,
    filename: &str,
    shortcut: &str,
) -> PersistedHotkeyConfig {
    let trimmed = shortcut.trim();
    let cfg = if trimmed.is_empty() {
        PersistedHotkeyConfig {
            enabled: false,
            shortcut: String::new(),
        }
    } else {
        PersistedHotkeyConfig {
            enabled: true,
            shortcut: trimmed.to_string(),
        }
    };
    let _ = fs::create_dir_all(data_dir);
    let path = data_dir.join(filename);
    let tmp = data_dir.join(format!("{filename}.tmp"));
    if let Ok(json) = serde_json::to_string_pretty(&cfg) {
        if fs::write(&tmp, &json).is_ok() {
            if fs::rename(&tmp, &path).is_err() {
                let _ = fs::write(&path, &json);
                let _ = fs::remove_file(&tmp);
            }
        } else {
            let _ = fs::write(&path, &json);
        }
    }
    cfg
}

fn load_persisted_hotkey_config(data_dir: &Path) -> PersistedHotkeyConfig {
    load_persisted_hotkey_config_file(data_dir, HOTKEY_CONFIG_FILE, DEFAULT_QUICK_LAUNCHER_HOTKEY)
}

fn save_persisted_hotkey_config(data_dir: &Path, shortcut: &str) -> PersistedHotkeyConfig {
    save_persisted_hotkey_config_file(data_dir, HOTKEY_CONFIG_FILE, shortcut)
}

fn load_persisted_clipboard_hotkey_config(data_dir: &Path) -> PersistedHotkeyConfig {
    load_persisted_hotkey_config_file(
        data_dir,
        CLIPBOARD_HOTKEY_CONFIG_FILE,
        DEFAULT_CLIPBOARD_HOTKEY,
    )
}

fn save_persisted_clipboard_hotkey_config(data_dir: &Path, shortcut: &str) -> PersistedHotkeyConfig {
    save_persisted_hotkey_config_file(data_dir, CLIPBOARD_HOTKEY_CONFIG_FILE, shortcut)
}

#[cfg(windows)]
mod win_global_hotkey {
    use super::{
        default_clipboard_hotkey_config, ensure_or_toggle_quick_launcher_window,
        load_persisted_clipboard_hotkey_config, load_persisted_hotkey_config,
        save_persisted_clipboard_hotkey_config, save_persisted_hotkey_config, GlobalHotkeyStatus,
        PersistedHotkeyConfig,
    };
    use std::collections::VecDeque;
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::path::{Path, PathBuf};
    use std::sync::{mpsc, Arc, Mutex};
    use std::thread;

    const MOD_ALT: u32 = 0x0001;
    const MOD_CONTROL: u32 = 0x0002;
    const MOD_SHIFT: u32 = 0x0004;
    const MOD_WIN: u32 = 0x0008;
    const MOD_NOREPEAT: u32 = 0x4000;
    const WM_HOTKEY: u32 = 0x0312;
    const WM_TIMER: u32 = 0x0113;
    const WM_APP_UPDATE_HOTKEY: u32 = 0x8001;
    const WM_APP_SHUTDOWN: u32 = 0x8002;
    const PM_NOREMOVE: u32 = 0x0000;
    const HWND_MESSAGE: isize = -3;
    const HOTKEY_ID: i32 = 0x4D4C;
    const RETRY_TIMER_ID: usize = 0x4D4D;
    const CLIPBOARD_HOTKEY_ID: i32 = 0x4D4E;
    const CLIPBOARD_RETRY_TIMER_ID: usize = 0x4D4F;
    const RETRY_INTERVAL_MS: u32 = 350;
    const MAX_RETRY_ATTEMPTS: u32 = 10;
    const ERROR_HOTKEY_ALREADY_REGISTERED: u32 = 1409;

    #[repr(C)]
    #[derive(Default)]
    struct WinPoint {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct WinMsg {
        hwnd: isize,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        pt: WinPoint,
        lprivate: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn RegisterHotKey(hwnd: isize, id: i32, fs_modifiers: u32, vk: u32) -> i32;
        fn UnregisterHotKey(hwnd: isize, id: i32) -> i32;
        fn CreateWindowExW(
            dw_ex_style: u32,
            lp_class_name: *const u16,
            lp_window_name: *const u16,
            dw_style: u32,
            x: i32,
            y: i32,
            n_width: i32,
            n_height: i32,
            hwnd_parent: isize,
            h_menu: isize,
            h_instance: isize,
            lp_param: *const std::ffi::c_void,
        ) -> isize;
        fn DestroyWindow(hwnd: isize) -> i32;
        fn SetTimer(hwnd: isize, n_id_event: usize, u_elapse: u32, lp_timer_func: usize) -> usize;
        fn KillTimer(hwnd: isize, u_id_event: usize) -> i32;
        fn PostMessageW(hwnd: isize, msg: u32, wparam: usize, lparam: isize) -> i32;
        fn PeekMessageW(
            lp_msg: *mut WinMsg,
            hwnd: isize,
            msg_min: u32,
            msg_max: u32,
            remove_msg: u32,
        ) -> i32;
        fn GetMessageW(lp_msg: *mut WinMsg, hwnd: isize, msg_min: u32, msg_max: u32) -> i32;
        fn TranslateMessage(lp_msg: *const WinMsg) -> i32;
        fn DispatchMessageW(lp_msg: *const WinMsg) -> isize;
        fn PostThreadMessageW(
            thread_id: u32,
            msg: u32,
            wparam: usize,
            lparam: isize,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThreadId() -> u32;
        fn GetLastError() -> u32;
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum HotkeySlot {
        Launcher,
        Clipboard,
    }

    enum HotkeyCommand {
        Set {
            slot: HotkeySlot,
            shortcut: String,
            persist: bool,
            allow_retry: bool,
            reply: Option<mpsc::Sender<GlobalHotkeyStatus>>,
        },
        Shutdown(mpsc::Sender<()>),
    }

    struct RetrySpec {
        mods: u32,
        vk: u32,
        canonical: String,
        attempts: u32,
    }

    struct SlotRuntime {
        slot: HotkeySlot,
        hotkey_id: i32,
        retry_timer_id: usize,
        is_registered: bool,
        active_spec: Option<(u32, u32)>,
        active_timer_id: usize,
        pending_retry: Option<RetrySpec>,
        status: Arc<Mutex<GlobalHotkeyStatus>>,
        config: Arc<Mutex<PersistedHotkeyConfig>>,
    }

    impl SlotRuntime {
        fn cancel_retry(&mut self, hwnd: isize) {
            if self.active_timer_id != 0 {
                unsafe {
                    KillTimer(hwnd, self.active_timer_id);
                }
                self.active_timer_id = 0;
            }
            self.pending_retry = None;
        }

        fn unregister(&mut self, hwnd: isize) {
            if self.is_registered {
                unsafe {
                    UnregisterHotKey(hwnd, self.hotkey_id);
                }
                self.is_registered = false;
                self.active_spec = None;
            }
        }

        fn handle_retry_timer(&mut self, hwnd: isize) {
            if let Some(mut spec) = self.pending_retry.take() {
                spec.attempts += 1;
                let ok = unsafe {
                    RegisterHotKey(hwnd, self.hotkey_id, spec.mods | MOD_NOREPEAT, spec.vk) != 0
                };
                if ok {
                    unsafe {
                        KillTimer(hwnd, self.active_timer_id);
                    }
                    self.active_timer_id = 0;
                    self.is_registered = true;
                    self.active_spec = Some((spec.mods, spec.vk));
                    if let Ok(mut guard) = self.status.lock() {
                        *guard = GlobalHotkeyStatus {
                            shortcut: spec.canonical,
                            registered: true,
                            supported: true,
                            error: None,
                        };
                    }
                } else if spec.attempts < MAX_RETRY_ATTEMPTS {
                    self.pending_retry = Some(spec);
                } else {
                    unsafe {
                        KillTimer(hwnd, self.active_timer_id);
                    }
                    self.active_timer_id = 0;
                }
            } else if self.active_timer_id != 0 {
                unsafe {
                    KillTimer(hwnd, self.active_timer_id);
                }
                self.active_timer_id = 0;
            }
        }

        fn apply_shortcut(
            &mut self,
            hwnd: isize,
            data_dir: &Path,
            shortcut: &str,
            persist: bool,
            allow_retry: bool,
            other_active_spec: Option<(u32, u32)>,
        ) -> GlobalHotkeyStatus {
            if persist {
                let saved = match self.slot {
                    HotkeySlot::Launcher => save_persisted_hotkey_config(data_dir, shortcut),
                    HotkeySlot::Clipboard => {
                        save_persisted_clipboard_hotkey_config(data_dir, shortcut)
                    }
                };
                if let Ok(mut cfg_guard) = self.config.lock() {
                    *cfg_guard = saved;
                }
            }

            self.cancel_retry(hwnd);

            let trimmed = shortcut.trim();
            let next_status = if trimmed.is_empty() {
                self.unregister(hwnd);
                GlobalHotkeyStatus {
                    shortcut: String::new(),
                    registered: false,
                    supported: true,
                    error: None,
                }
            } else {
                match parse_hotkey_spec(trimmed) {
                    Ok((mods, vk, canonical)) => {
                        if other_active_spec == Some((mods, vk)) {
                            self.unregister(hwnd);
                            GlobalHotkeyStatus {
                                shortcut: canonical.clone(),
                                registered: false,
                                supported: true,
                                error: Some(format!(
                                    "热键「{canonical}」与另一项全局热键冲突，请换一个组合键"
                                )),
                            }
                        } else if self.is_registered && self.active_spec == Some((mods, vk)) {
                            GlobalHotkeyStatus {
                                shortcut: canonical,
                                registered: true,
                                supported: true,
                                error: None,
                            }
                        } else {
                            self.unregister(hwnd);
                            let ok = unsafe {
                                RegisterHotKey(hwnd, self.hotkey_id, mods | MOD_NOREPEAT, vk) != 0
                            };
                            if ok {
                                self.is_registered = true;
                                self.active_spec = Some((mods, vk));
                                GlobalHotkeyStatus {
                                    shortcut: canonical,
                                    registered: true,
                                    supported: true,
                                    error: None,
                                }
                            } else {
                                let err_code = unsafe { GetLastError() };
                                if allow_retry && err_code == ERROR_HOTKEY_ALREADY_REGISTERED {
                                    self.pending_retry = Some(RetrySpec {
                                        mods,
                                        vk,
                                        canonical: canonical.clone(),
                                        attempts: 0,
                                    });
                                    let timer_req = if hwnd != 0 { self.retry_timer_id } else { 0 };
                                    self.active_timer_id = unsafe {
                                        SetTimer(hwnd, timer_req, RETRY_INTERVAL_MS, 0)
                                    };
                                }
                                GlobalHotkeyStatus {
                                    shortcut: canonical.clone(),
                                    registered: false,
                                    supported: true,
                                    error: Some(format!(
                                        "热键「{canonical}」已被系统或其他软件占用，请换一个组合键"
                                    )),
                                }
                            }
                        }
                    }
                    Err(err_msg) => {
                        self.unregister(hwnd);
                        GlobalHotkeyStatus {
                            shortcut: trimmed.to_string(),
                            registered: false,
                            supported: true,
                            error: Some(err_msg),
                        }
                    }
                }
            };

            if let Ok(mut guard) = self.status.lock() {
                *guard = next_status.clone();
            }
            next_status
        }
    }

    pub struct GlobalHotkeyState {
        thread_id: u32,
        hwnd: isize,
        pending: Arc<Mutex<VecDeque<HotkeyCommand>>>,
        status: Arc<Mutex<GlobalHotkeyStatus>>,
        config: Arc<Mutex<PersistedHotkeyConfig>>,
        clipboard_status: Arc<Mutex<GlobalHotkeyStatus>>,
        clipboard_config: Arc<Mutex<PersistedHotkeyConfig>>,
    }

    fn to_wide_null(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    fn parse_hotkey_spec(raw: &str) -> Result<(u32, u32, String), String> {
        let trimmed = raw.trim();
        let mut mods: u32 = 0;
        let mut mod_labels: Vec<&'static str> = Vec::new();
        let mut vk: Option<u32> = None;
        let mut key_label: Option<String> = None;

        for part in trimmed.split('+').map(|s| s.trim()).filter(|s| !s.is_empty()) {
            let lower = part.to_ascii_lowercase();
            match lower.as_str() {
                "ctrl" | "control" | "cmdorctrl" => {
                    if (mods & MOD_CONTROL) == 0 {
                        mods |= MOD_CONTROL;
                        mod_labels.push("Ctrl");
                    }
                }
                "alt" | "option" => {
                    if (mods & MOD_ALT) == 0 {
                        mods |= MOD_ALT;
                        mod_labels.push("Alt");
                    }
                }
                "shift" => {
                    if (mods & MOD_SHIFT) == 0 {
                        mods |= MOD_SHIFT;
                        mod_labels.push("Shift");
                    }
                }
                "win" | "meta" | "super" | "cmd" => {
                    if (mods & MOD_WIN) == 0 {
                        mods |= MOD_WIN;
                        mod_labels.push("Win");
                    }
                }
                "space" | "spacebar" => {
                    vk = Some(0x20);
                    key_label = Some("Space".to_string());
                }
                "tab" => {
                    vk = Some(0x09);
                    key_label = Some("Tab".to_string());
                }
                "enter" | "return" => {
                    vk = Some(0x0D);
                    key_label = Some("Enter".to_string());
                }
                "backquote" | "`" | "~" => {
                    vk = Some(0xC0);
                    key_label = Some("`".to_string());
                }
                "slash" | "/" => {
                    vk = Some(0xBF);
                    key_label = Some("/".to_string());
                }
                "backslash" | "\\" => {
                    vk = Some(0xDC);
                    key_label = Some("\\".to_string());
                }
                "minus" | "-" => {
                    vk = Some(0xBD);
                    key_label = Some("-".to_string());
                }
                "equal" | "=" => {
                    vk = Some(0xBB);
                    key_label = Some("=".to_string());
                }
                other => {
                    if other.len() == 1 {
                        let b = other.as_bytes()[0];
                        if b.is_ascii_alphabetic() {
                            let up = b.to_ascii_uppercase();
                            vk = Some(up as u32);
                            key_label = Some((up as char).to_string());
                        } else if b.is_ascii_digit() {
                            vk = Some(b as u32);
                            key_label = Some((b as char).to_string());
                        } else {
                            return Err(format!("不支持的按键：{part}"));
                        }
                    } else if let Some(rest) = other.strip_prefix('f') {
                        if let Ok(num) = rest.parse::<u32>() {
                            if (1..=12).contains(&num) {
                                vk = Some(0x6F + num);
                                key_label = Some(format!("F{num}"));
                            } else {
                                return Err(format!("不支持的功能键：{part}"));
                            }
                        } else {
                            return Err(format!("不支持的按键：{part}"));
                        }
                    } else {
                        return Err(format!("不支持的按键：{part}"));
                    }
                }
            }
        }

        if mods == 0 {
            return Err("全局热键至少需要包含 Ctrl、Alt、Shift 或 Win 修饰键".to_string());
        }
        let (final_vk, final_key) = match (vk, key_label) {
            (Some(v), Some(k)) => (v, k),
            _ => return Err("请按下一个主键（例如 Space、V、Q、K、F1~F12）".to_string()),
        };

        let mut canonical = mod_labels.join("+");
        canonical.push('+');
        canonical.push_str(&final_key);
        Ok((mods, final_vk, canonical))
    }

    impl GlobalHotkeyState {
        pub fn new(app: tauri::AppHandle, data_dir: PathBuf) -> Self {
            let initial_cfg = load_persisted_hotkey_config(&data_dir);
            let initial_clip_cfg = load_persisted_clipboard_hotkey_config(&data_dir);
            let pending: Arc<Mutex<VecDeque<HotkeyCommand>>> =
                Arc::new(Mutex::new(VecDeque::new()));
            let status = Arc::new(Mutex::new(GlobalHotkeyStatus {
                shortcut: if initial_cfg.enabled {
                    initial_cfg.shortcut.clone()
                } else {
                    String::new()
                },
                registered: false,
                supported: true,
                error: None,
            }));
            let config = Arc::new(Mutex::new(initial_cfg.clone()));

            let clipboard_status = Arc::new(Mutex::new(GlobalHotkeyStatus {
                shortcut: if initial_clip_cfg.enabled {
                    initial_clip_cfg.shortcut.clone()
                } else {
                    String::new()
                },
                registered: false,
                supported: true,
                error: None,
            }));
            let clipboard_config = Arc::new(Mutex::new(initial_clip_cfg.clone()));

            let (ready_tx, ready_rx) = mpsc::channel::<(u32, isize)>();
            let pending_bg = Arc::clone(&pending);
            let status_bg = Arc::clone(&status);
            let config_bg = Arc::clone(&config);
            let clip_status_bg = Arc::clone(&clipboard_status);
            let clip_config_bg = Arc::clone(&clipboard_config);
            let data_dir_bg = data_dir;

            thread::spawn(move || {
                let mut msg = WinMsg::default();
                let class_name = to_wide_null("STATIC");
                let win_title = to_wide_null("MarkLiteHotkey");
                let hwnd = unsafe {
                    PeekMessageW(&mut msg, 0, 0, 0, PM_NOREMOVE);
                    let created_hwnd = CreateWindowExW(
                        0,
                        class_name.as_ptr(),
                        win_title.as_ptr(),
                        0,
                        0,
                        0,
                        0,
                        0,
                        HWND_MESSAGE,
                        0,
                        0,
                        std::ptr::null(),
                    );
                    let tid = GetCurrentThreadId();
                    let _ = ready_tx.send((tid, created_hwnd));
                    created_hwnd
                };

                let mut launcher_rt = SlotRuntime {
                    slot: HotkeySlot::Launcher,
                    hotkey_id: HOTKEY_ID,
                    retry_timer_id: RETRY_TIMER_ID,
                    is_registered: false,
                    active_spec: None,
                    active_timer_id: 0,
                    pending_retry: None,
                    status: status_bg,
                    config: config_bg,
                };
                let mut clipboard_rt = SlotRuntime {
                    slot: HotkeySlot::Clipboard,
                    hotkey_id: CLIPBOARD_HOTKEY_ID,
                    retry_timer_id: CLIPBOARD_RETRY_TIMER_ID,
                    is_registered: false,
                    active_spec: None,
                    active_timer_id: 0,
                    pending_retry: None,
                    status: clip_status_bg,
                    config: clip_config_bg,
                };

                loop {
                    let ret = unsafe { GetMessageW(&mut msg, 0, 0, 0) };
                    if ret <= 0 {
                        break;
                    }
                    if msg.message == WM_HOTKEY && msg.wparam == (HOTKEY_ID as usize) {
                        let app_for_ui = app.clone();
                        let _ = app.run_on_main_thread(move || {
                            ensure_or_toggle_quick_launcher_window(&app_for_ui, false, Some("apps"));
                        });
                    } else if msg.message == WM_HOTKEY
                        && msg.wparam == (CLIPBOARD_HOTKEY_ID as usize)
                    {
                        let app_for_ui = app.clone();
                        let _ = app.run_on_main_thread(move || {
                            ensure_or_toggle_quick_launcher_window(
                                &app_for_ui,
                                false,
                                Some("clipboard"),
                            );
                        });
                    } else if msg.message == WM_TIMER
                        && launcher_rt.active_timer_id != 0
                        && msg.wparam == launcher_rt.active_timer_id
                    {
                        launcher_rt.handle_retry_timer(hwnd);
                    } else if msg.message == WM_TIMER
                        && clipboard_rt.active_timer_id != 0
                        && msg.wparam == clipboard_rt.active_timer_id
                    {
                        clipboard_rt.handle_retry_timer(hwnd);
                    } else if msg.message == WM_APP_UPDATE_HOTKEY
                        || msg.message == WM_APP_SHUTDOWN
                    {
                        let mut should_exit = false;
                        loop {
                            let cmd_opt = pending_bg
                                .lock()
                                .ok()
                                .and_then(|mut g| g.pop_front());
                            let Some(cmd) = cmd_opt else {
                                break;
                            };
                            match cmd {
                                HotkeyCommand::Shutdown(done_tx) => {
                                    launcher_rt.cancel_retry(hwnd);
                                    launcher_rt.unregister(hwnd);
                                    clipboard_rt.cancel_retry(hwnd);
                                    clipboard_rt.unregister(hwnd);
                                    let _ = done_tx.send(());
                                    should_exit = true;
                                    break;
                                }
                                HotkeyCommand::Set {
                                    slot,
                                    shortcut,
                                    persist,
                                    allow_retry,
                                    reply,
                                } => {
                                    let next_status = match slot {
                                        HotkeySlot::Launcher => {
                                            let other_spec = if clipboard_rt.is_registered {
                                                clipboard_rt.active_spec
                                            } else {
                                                None
                                            };
                                            launcher_rt.apply_shortcut(
                                                hwnd,
                                                &data_dir_bg,
                                                &shortcut,
                                                persist,
                                                allow_retry,
                                                other_spec,
                                            )
                                        }
                                        HotkeySlot::Clipboard => {
                                            let other_spec = if launcher_rt.is_registered {
                                                launcher_rt.active_spec
                                            } else {
                                                None
                                            };
                                            clipboard_rt.apply_shortcut(
                                                hwnd,
                                                &data_dir_bg,
                                                &shortcut,
                                                persist,
                                                allow_retry,
                                                other_spec,
                                            )
                                        }
                                    };
                                    if let Some(tx) = reply {
                                        let _ = tx.send(next_status);
                                    }
                                }
                            }
                        }
                        if should_exit {
                            break;
                        }
                    } else {
                        unsafe {
                            TranslateMessage(&msg);
                            DispatchMessageW(&msg);
                        }
                    }
                }

                launcher_rt.cancel_retry(hwnd);
                launcher_rt.unregister(hwnd);
                clipboard_rt.cancel_retry(hwnd);
                clipboard_rt.unregister(hwnd);
                if hwnd != 0 {
                    unsafe {
                        DestroyWindow(hwnd);
                    }
                }
            });

            let (thread_id, hwnd) = ready_rx.recv().unwrap_or((0, 0));
            let state = Self {
                thread_id,
                hwnd,
                pending,
                status,
                config,
                clipboard_status,
                clipboard_config,
            };

            let mut queued_any = false;
            if state.thread_id != 0 {
                if initial_cfg.enabled && !initial_cfg.shortcut.trim().is_empty() {
                    if let Ok(mut guard) = state.pending.lock() {
                        guard.push_back(HotkeyCommand::Set {
                            slot: HotkeySlot::Launcher,
                            shortcut: initial_cfg.shortcut,
                            persist: false,
                            allow_retry: true,
                            reply: None,
                        });
                        queued_any = true;
                    }
                }
                if initial_clip_cfg.enabled && !initial_clip_cfg.shortcut.trim().is_empty() {
                    if let Ok(mut guard) = state.pending.lock() {
                        guard.push_back(HotkeyCommand::Set {
                            slot: HotkeySlot::Clipboard,
                            shortcut: initial_clip_cfg.shortcut,
                            persist: false,
                            allow_retry: true,
                            reply: None,
                        });
                        queued_any = true;
                    }
                }
                if queued_any {
                    state.wake_thread(WM_APP_UPDATE_HOTKEY);
                }
            }

            state
        }

        fn wake_thread(&self, msg: u32) {
            unsafe {
                if self.hwnd != 0 && PostMessageW(self.hwnd, msg, 0, 0) != 0 {
                    return;
                }
                if self.thread_id != 0 {
                    PostThreadMessageW(self.thread_id, msg, 0, 0);
                }
            }
        }

        fn set_slot_shortcut(
            &self,
            slot: HotkeySlot,
            shortcut: String,
            persist: bool,
        ) -> GlobalHotkeyStatus {
            if self.thread_id == 0 {
                return GlobalHotkeyStatus {
                    shortcut,
                    registered: false,
                    supported: false,
                    error: Some("全局热键线程未就绪".to_string()),
                };
            }
            let (tx, rx) = mpsc::channel();
            if let Ok(mut guard) = self.pending.lock() {
                guard.push_back(HotkeyCommand::Set {
                    slot,
                    shortcut: shortcut.clone(),
                    persist,
                    allow_retry: true,
                    reply: Some(tx),
                });
            }
            self.wake_thread(WM_APP_UPDATE_HOTKEY);
            rx.recv_timeout(std::time::Duration::from_secs(2))
                .unwrap_or_else(|_| match slot {
                    HotkeySlot::Launcher => self.get_status(),
                    HotkeySlot::Clipboard => self.get_clipboard_status(),
                })
        }

        pub fn set_shortcut(&self, shortcut: String, persist: bool) -> GlobalHotkeyStatus {
            self.set_slot_shortcut(HotkeySlot::Launcher, shortcut, persist)
        }

        pub fn get_status(&self) -> GlobalHotkeyStatus {
            self.status
                .lock()
                .map(|g| g.clone())
                .unwrap_or(GlobalHotkeyStatus {
                    shortcut: String::new(),
                    registered: false,
                    supported: true,
                    error: None,
                })
        }

        pub fn get_config(&self) -> PersistedHotkeyConfig {
            self.config
                .lock()
                .map(|g| g.clone())
                .unwrap_or_default()
        }

        pub fn set_clipboard_shortcut(
            &self,
            shortcut: String,
            persist: bool,
        ) -> GlobalHotkeyStatus {
            self.set_slot_shortcut(HotkeySlot::Clipboard, shortcut, persist)
        }

        pub fn get_clipboard_status(&self) -> GlobalHotkeyStatus {
            self.clipboard_status
                .lock()
                .map(|g| g.clone())
                .unwrap_or(GlobalHotkeyStatus {
                    shortcut: String::new(),
                    registered: false,
                    supported: true,
                    error: None,
                })
        }

        pub fn get_clipboard_config(&self) -> PersistedHotkeyConfig {
            self.clipboard_config
                .lock()
                .map(|g| g.clone())
                .unwrap_or_else(|_| default_clipboard_hotkey_config())
        }

        pub fn shutdown(&self) {
            if self.thread_id == 0 {
                return;
            }
            let (tx, rx) = mpsc::channel();
            if let Ok(mut guard) = self.pending.lock() {
                guard.push_back(HotkeyCommand::Shutdown(tx));
            }
            self.wake_thread(WM_APP_SHUTDOWN);
            let _ = rx.recv_timeout(std::time::Duration::from_millis(500));
        }
    }
}

#[cfg(not(windows))]
mod win_global_hotkey {
    use super::{
        default_clipboard_hotkey_config, load_persisted_clipboard_hotkey_config,
        load_persisted_hotkey_config, save_persisted_clipboard_hotkey_config,
        save_persisted_hotkey_config, GlobalHotkeyStatus, PersistedHotkeyConfig,
    };
    use std::path::PathBuf;
    use std::sync::Mutex;

    pub struct GlobalHotkeyState {
        data_dir: PathBuf,
        status: Mutex<GlobalHotkeyStatus>,
        config: Mutex<PersistedHotkeyConfig>,
        clipboard_status: Mutex<GlobalHotkeyStatus>,
        clipboard_config: Mutex<PersistedHotkeyConfig>,
    }

    impl GlobalHotkeyState {
        pub fn new(_app: tauri::AppHandle, data_dir: PathBuf) -> Self {
            let initial_cfg = load_persisted_hotkey_config(&data_dir);
            let initial_clip_cfg = load_persisted_clipboard_hotkey_config(&data_dir);
            Self {
                data_dir,
                status: Mutex::new(GlobalHotkeyStatus {
                    shortcut: if initial_cfg.enabled {
                        initial_cfg.shortcut.clone()
                    } else {
                        String::new()
                    },
                    registered: false,
                    supported: false,
                    error: None,
                }),
                config: Mutex::new(initial_cfg),
                clipboard_status: Mutex::new(GlobalHotkeyStatus {
                    shortcut: if initial_clip_cfg.enabled {
                        initial_clip_cfg.shortcut.clone()
                    } else {
                        String::new()
                    },
                    registered: false,
                    supported: false,
                    error: None,
                }),
                clipboard_config: Mutex::new(initial_clip_cfg),
            }
        }

        pub fn set_shortcut(&self, shortcut: String, persist: bool) -> GlobalHotkeyStatus {
            if persist {
                let saved = save_persisted_hotkey_config(&self.data_dir, &shortcut);
                if let Ok(mut g) = self.config.lock() {
                    *g = saved;
                }
            }
            let next = GlobalHotkeyStatus {
                shortcut,
                registered: false,
                supported: false,
                error: Some("当前系统暂未启用系统级全局热键，可使用托盘菜单或窗口内快捷键".to_string()),
            };
            if let Ok(mut g) = self.status.lock() {
                *g = next.clone();
            }
            next
        }

        pub fn get_status(&self) -> GlobalHotkeyStatus {
            self.status
                .lock()
                .map(|g| g.clone())
                .unwrap_or(GlobalHotkeyStatus {
                    shortcut: String::new(),
                    registered: false,
                    supported: false,
                    error: None,
                })
        }

        pub fn get_config(&self) -> PersistedHotkeyConfig {
            self.config
                .lock()
                .map(|g| g.clone())
                .unwrap_or_default()
        }

        pub fn set_clipboard_shortcut(
            &self,
            shortcut: String,
            persist: bool,
        ) -> GlobalHotkeyStatus {
            if persist {
                let saved = save_persisted_clipboard_hotkey_config(&self.data_dir, &shortcut);
                if let Ok(mut g) = self.clipboard_config.lock() {
                    *g = saved;
                }
            }
            let next = GlobalHotkeyStatus {
                shortcut,
                registered: false,
                supported: false,
                error: Some("当前系统暂未启用系统级全局热键，可使用托盘菜单或窗口内快捷键".to_string()),
            };
            if let Ok(mut g) = self.clipboard_status.lock() {
                *g = next.clone();
            }
            next
        }

        pub fn get_clipboard_status(&self) -> GlobalHotkeyStatus {
            self.clipboard_status
                .lock()
                .map(|g| g.clone())
                .unwrap_or(GlobalHotkeyStatus {
                    shortcut: String::new(),
                    registered: false,
                    supported: false,
                    error: None,
                })
        }

        pub fn get_clipboard_config(&self) -> PersistedHotkeyConfig {
            self.clipboard_config
                .lock()
                .map(|g| g.clone())
                .unwrap_or_else(|_| default_clipboard_hotkey_config())
        }

        pub fn shutdown(&self) {}
    }
}

use win_global_hotkey::GlobalHotkeyState;

#[tauri::command]
fn set_quick_launcher_hotkey(
    shortcut: String,
    persist: Option<bool>,
    state: tauri::State<'_, GlobalHotkeyState>,
) -> GlobalHotkeyStatus {
    state.set_shortcut(shortcut, persist.unwrap_or(true))
}

#[tauri::command]
fn get_quick_launcher_hotkey_status(
    state: tauri::State<'_, GlobalHotkeyState>,
) -> GlobalHotkeyStatus {
    state.get_status()
}

#[tauri::command]
fn get_quick_launcher_hotkey_config(
    state: tauri::State<'_, GlobalHotkeyState>,
) -> PersistedHotkeyConfig {
    state.get_config()
}

#[tauri::command]
fn set_clipboard_hotkey(
    shortcut: String,
    persist: Option<bool>,
    state: tauri::State<'_, GlobalHotkeyState>,
) -> GlobalHotkeyStatus {
    state.set_clipboard_shortcut(shortcut, persist.unwrap_or(true))
}

#[tauri::command]
fn get_clipboard_hotkey_status(
    state: tauri::State<'_, GlobalHotkeyState>,
) -> GlobalHotkeyStatus {
    state.get_clipboard_status()
}

#[tauri::command]
fn get_clipboard_hotkey_config(
    state: tauri::State<'_, GlobalHotkeyState>,
) -> PersistedHotkeyConfig {
    state.get_clipboard_config()
}

#[tauri::command]
async fn quick_launcher_open_file(app: tauri::AppHandle, file_path: String) -> Result<(), String> {
    hide_quick_launcher_webview(&app);
    let target = PathBuf::from(file_path.trim());
    if !target.exists() {
        return Err("目标文件或路径不存在".to_string());
    }
    if is_supported_image_path(&target) {
        let canonical = fs::canonicalize(&target).unwrap_or(target);
        open_standalone_image_window(&app, &clean_display_path(&canonical));
        return Ok(());
    }
    if is_supported_markdown_path(&target) {
        return open_in_main_editor(app, file_path).await;
    }
    // Fallback to OS default launcher for external file types (.pptx, .mp4, .psd, folders, etc.)
    launch_path_with_os(&target)
}

#[tauri::command]
fn quick_launcher_append_todo(app: tauri::AppHandle, task_text: String) -> Result<(), String> {
    let trimmed = task_text.trim().to_string();
    if trimmed.is_empty() {
        return Err("待办内容不能为空".to_string());
    }
    hide_quick_launcher_webview(&app);
    let _ = ensure_main_window(&app);
    let _ = app.emit(QUICK_APPEND_TODO_EVENT, trimmed);
    Ok(())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InstalledAppEntry {
    name: String,
    path: String,
    source: String,
}

fn collect_installed_apps_in_dir(
    dir: &Path,
    depth: usize,
    max_depth: usize,
    source_label: &str,
    seen: &mut HashMap<String, InstalledAppEntry>,
) {
    if depth > max_depth || seen.len() >= 450 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let file_name = entry.file_name().to_string_lossy().into_owned();
        if file_name.starts_with('.') {
            continue;
        }
        #[cfg(target_os = "macos")]
        if path.is_dir() && file_name.to_ascii_lowercase().ends_with(".app") {
            let stem = file_name.trim_end_matches(".app").trim_end_matches(".APP").trim();
            if !stem.is_empty() {
                let key = stem.to_lowercase();
                seen.entry(key).or_insert_with(|| InstalledAppEntry {
                    name: stem.to_string(),
                    path: clean_display_path(&path),
                    source: source_label.to_string(),
                });
            }
            continue;
        }

        if path.is_dir() {
            collect_installed_apps_in_dir(&path, depth + 1, max_depth, source_label, seen);
            continue;
        }

        #[cfg(any(windows, target_os = "linux"))]
        {
            let ext = path
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();

            #[cfg(windows)]
            if ext == "lnk" || ext == "exe" {
            let lower_name = file_name.to_lowercase();
            if lower_name.contains("uninstall")
                || lower_name.contains("卸载")
                || lower_name.contains("readme")
                || lower_name.contains("help")
            {
                continue;
            }
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .trim();
            if !stem.is_empty() {
                let key = stem.to_lowercase();
                seen.entry(key).or_insert_with(|| InstalledAppEntry {
                    name: stem.to_string(),
                    path: clean_display_path(&path),
                    source: source_label.to_string(),
                });
            }
        }

        #[cfg(target_os = "linux")]
        if ext == "desktop" {
            if let Ok(content) = fs::read_to_string(&path) {
                if content.contains("NoDisplay=true") || content.contains("Hidden=true") {
                    continue;
                }
                let mut display_name = None;
                for line in content.lines() {
                    if display_name.is_none() && line.starts_with("Name=") {
                        display_name = Some(line.trim_start_matches("Name=").trim().to_string());
                        break;
                    }
                }
                if let Some(name) = display_name {
                    if !name.is_empty() {
                        let key = name.to_lowercase();
                        seen.entry(key).or_insert_with(|| InstalledAppEntry {
                            name,
                            path: clean_display_path(&path),
                            source: source_label.to_string(),
                        });
                    }
                }
            }
        }
        }
    }
}

#[derive(Default)]
struct AppIconCache(Mutex<HashMap<String, Option<String>>>);

#[derive(Default)]
struct InstalledAppsCache(Mutex<Option<Vec<InstalledAppEntry>>>);

#[cfg(windows)]
mod raw_png_codec {
    fn crc32_ieee(data: &[u8]) -> u32 {
        let mut crc: u32 = 0xFFFF_FFFF;
        for &b in data {
            crc ^= b as u32;
            for _ in 0..8 {
                if (crc & 1) != 0 {
                    crc = (crc >> 1) ^ 0xEDB8_8320;
                } else {
                    crc >>= 1;
                }
            }
        }
        !crc
    }

    fn adler32(data: &[u8]) -> u32 {
        const MOD_ADLER: u32 = 65521;
        let mut a: u32 = 1;
        let mut b: u32 = 0;
        for &byte in data {
            a = (a + byte as u32) % MOD_ADLER;
            b = (b + a) % MOD_ADLER;
        }
        (b << 16) | a
    }

    fn push_png_chunk(out: &mut Vec<u8>, chunk_type: &[u8; 4], payload: &[u8]) {
        out.extend_from_slice(&(payload.len() as u32).to_be_bytes());
        let crc_start = out.len();
        out.extend_from_slice(chunk_type);
        out.extend_from_slice(payload);
        let crc = crc32_ieee(&out[crc_start..]);
        out.extend_from_slice(&crc.to_be_bytes());
    }

    pub fn encode_rgba_to_png(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
        let row_bytes = (width as usize) * 4;
        let mut raw = Vec::with_capacity((row_bytes + 1) * (height as usize));
        for y in 0..(height as usize) {
            raw.push(0u8); // Filter type 0 (None)
            let start = y * row_bytes;
            raw.extend_from_slice(&rgba[start..start + row_bytes]);
        }

        // Uncompressed zlib stored blocks (fast & zero-dependency)
        let mut zlib = Vec::with_capacity(raw.len() + 32);
        zlib.push(0x78);
        zlib.push(0x01);
        let mut offset = 0usize;
        while offset < raw.len() {
            let chunk_len = (raw.len() - offset).min(65535);
            let is_final = offset + chunk_len >= raw.len();
            zlib.push(if is_final { 0x01 } else { 0x00 });
            let len_u16 = chunk_len as u16;
            zlib.extend_from_slice(&len_u16.to_le_bytes());
            zlib.extend_from_slice(&(!len_u16).to_le_bytes());
            zlib.extend_from_slice(&raw[offset..offset + chunk_len]);
            offset += chunk_len;
        }
        zlib.extend_from_slice(&adler32(&raw).to_be_bytes());

        let mut png = Vec::with_capacity(zlib.len() + 64);
        png.extend_from_slice(&[137, 80, 78, 71, 13, 10, 26, 10]);

        let mut ihdr = [0u8; 13];
        ihdr[0..4].copy_from_slice(&width.to_be_bytes());
        ihdr[4..8].copy_from_slice(&height.to_be_bytes());
        ihdr[8] = 8; // bit depth
        ihdr[9] = 6; // RGBA
        push_png_chunk(&mut png, b"IHDR", &ihdr);
        push_png_chunk(&mut png, b"IDAT", &zlib);
        push_png_chunk(&mut png, b"IEND", &[]);
        png
    }

    pub fn decode_stored_png_to_rgba(png: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
        if png.len() < 33 || png[0..8] != [137, 80, 78, 71, 13, 10, 26, 10] {
            return None;
        }
        let mut pos = 8usize;
        let mut width: u32 = 0;
        let mut height: u32 = 0;
        let mut zlib = Vec::new();
        while pos + 12 <= png.len() {
            let len = u32::from_be_bytes([png[pos], png[pos + 1], png[pos + 2], png[pos + 3]]) as usize;
            let ctype = &png[pos + 4..pos + 8];
            let data_start = pos + 8;
            let data_end = data_start.checked_add(len)?;
            if data_end + 4 > png.len() {
                return None;
            }
            let payload = &png[data_start..data_end];
            if ctype == b"IHDR" {
                if payload.len() != 13 {
                    return None;
                }
                width = u32::from_be_bytes([payload[0], payload[1], payload[2], payload[3]]);
                height = u32::from_be_bytes([payload[4], payload[5], payload[6], payload[7]]);
                if payload[8] != 8 || payload[9] != 6 || width == 0 || height == 0 || width > 8192 || height > 8192 {
                    return None;
                }
            } else if ctype == b"IDAT" {
                zlib.extend_from_slice(payload);
            } else if ctype == b"IEND" {
                break;
            }
            pos = data_end + 4;
        }
        if width == 0 || height == 0 || zlib.len() < 7 {
            return None;
        }
        let row_bytes = (width as usize).checked_mul(4)?;
        let expected_raw = (row_bytes + 1).checked_mul(height as usize)?;
        let mut raw = Vec::with_capacity(expected_raw);
        let mut zpos = 2usize; // skip zlib header
        loop {
            if zpos + 5 > zlib.len() {
                return None;
            }
            let hdr = zlib[zpos];
            zpos += 1;
            let bfinal = (hdr & 1) != 0;
            let btype = (hdr >> 1) & 0x03;
            if btype != 0 {
                return None;
            }
            let blen = u16::from_le_bytes([zlib[zpos], zlib[zpos + 1]]) as usize;
            let bnlen = u16::from_le_bytes([zlib[zpos + 2], zlib[zpos + 3]]);
            zpos += 4;
            if (blen as u16) != !bnlen || zpos + blen > zlib.len() {
                return None;
            }
            raw.extend_from_slice(&zlib[zpos..zpos + blen]);
            zpos += blen;
            if bfinal {
                break;
            }
        }
        if raw.len() != expected_raw {
            return None;
        }
        let mut rgba = Vec::with_capacity(row_bytes * (height as usize));
        for y in 0..(height as usize) {
            let row_start = y * (row_bytes + 1);
            if raw[row_start] != 0 {
                return None;
            }
            rgba.extend_from_slice(&raw[row_start + 1..row_start + 1 + row_bytes]);
        }
        Some((width, height, rgba))
    }

    pub fn downscale_rgba_thumbnail(width: u32, height: u32, rgba: &[u8], max_dim: u32) -> (u32, u32, Vec<u8>) {
        if width <= max_dim && height <= max_dim {
            return (width, height, rgba.to_vec());
        }
        let (tw, th) = if width >= height {
            let tw = max_dim.max(1);
            let th = (((height as u64) * (tw as u64) + (width as u64 / 2)) / (width as u64)).max(1) as u32;
            (tw, th)
        } else {
            let th = max_dim.max(1);
            let tw = (((width as u64) * (th as u64) + (height as u64 / 2)) / (height as u64)).max(1) as u32;
            (tw, th)
        };
        let mut out = vec![0u8; (tw as usize) * (th as usize) * 4];
        let w = width as usize;
        let h = height as usize;
        let tw_u = tw as usize;
        let th_u = th as usize;
        for ty in 0..th_u {
            let sy0 = (ty * h) / th_u;
            let sy1 = (((ty + 1) * h) / th_u).max(sy0 + 1).min(h);
            let sy_step = ((sy1 - sy0) / 4).max(1);
            for tx in 0..tw_u {
                let sx0 = (tx * w) / tw_u;
                let sx1 = (((tx + 1) * w) / tw_u).max(sx0 + 1).min(w);
                let sx_step = ((sx1 - sx0) / 4).max(1);
                let mut r_sum: u32 = 0;
                let mut g_sum: u32 = 0;
                let mut b_sum: u32 = 0;
                let mut a_sum: u32 = 0;
                let mut count: u32 = 0;
                let mut sy = sy0;
                while sy < sy1 {
                    let row_off = sy * w * 4;
                    let mut sx = sx0;
                    while sx < sx1 {
                        let idx = row_off + sx * 4;
                        r_sum += rgba[idx] as u32;
                        g_sum += rgba[idx + 1] as u32;
                        b_sum += rgba[idx + 2] as u32;
                        a_sum += rgba[idx + 3] as u32;
                        count += 1;
                        sx += sx_step;
                    }
                    sy += sy_step;
                }
                let dst = (ty * tw_u + tx) * 4;
                if count > 0 {
                    out[dst] = (r_sum / count) as u8;
                    out[dst + 1] = (g_sum / count) as u8;
                    out[dst + 2] = (b_sum / count) as u8;
                    out[dst + 3] = (a_sum / count) as u8;
                }
            }
        }
        (tw, th, out)
    }
}

#[cfg(windows)]
mod win_app_icon {
    use super::encode_base64;
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    const SHGFI_ICON: u32 = 0x0000_0100;
    const SHGFI_LARGEICON: u32 = 0x0000_0000;
    const SHGFI_SYSICONINDEX: u32 = 0x0000_4000;
    const ILD_TRANSPARENT: u32 = 0x0000_0001;
    const COINIT_APARTMENTTHREADED: u32 = 0x2;
    const DIB_RGB_COLORS: u32 = 0;
    const BI_RGB: u32 = 0;

    #[repr(C)]
    struct ShFileInfoW {
        h_icon: isize,
        i_icon: i32,
        dw_attributes: u32,
        sz_display_name: [u16; 260],
        sz_type_name: [u16; 80],
    }

    #[repr(C)]
    #[derive(Default)]
    struct IconInfo {
        f_icon: i32,
        x_hotspot: u32,
        y_hotspot: u32,
        hbm_mask: isize,
        hbm_color: isize,
    }

    #[repr(C)]
    #[derive(Default)]
    struct WinBitmap {
        bm_type: i32,
        bm_width: i32,
        bm_height: i32,
        bm_width_bytes: i32,
        bm_planes: u16,
        bm_bits_pixel: u16,
        bm_bits: isize,
    }

    #[repr(C)]
    #[derive(Default)]
    struct BitmapInfoHeader {
        bi_size: u32,
        bi_width: i32,
        bi_height: i32,
        bi_planes: u16,
        bi_bit_count: u16,
        bi_compression: u32,
        bi_size_image: u32,
        bi_x_pels_per_meter: i32,
        bi_y_pels_per_meter: i32,
        bi_clr_used: u32,
        bi_clr_important: u32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct BitmapInfo {
        header: BitmapInfoHeader,
        colors: [u32; 3],
    }

    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(pv_reserved: isize, dw_co_init: u32) -> i32;
        fn CoUninitialize();
    }

    #[link(name = "shell32")]
    extern "system" {
        fn SHGetFileInfoW(
            psz_path: *const u16,
            dw_file_attributes: u32,
            psfi: *mut ShFileInfoW,
            cb_file_info: u32,
            u_flags: u32,
        ) -> isize;
    }

    #[link(name = "comctl32")]
    extern "system" {
        fn ImageList_GetIcon(himl: isize, i: i32, flags: u32) -> isize;
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetIconInfo(hicon: isize, piconinfo: *mut IconInfo) -> i32;
        fn DestroyIcon(hicon: isize) -> i32;
        fn GetDC(hwnd: isize) -> isize;
        fn ReleaseDC(hwnd: isize, hdc: isize) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn GetObjectW(h: isize, c: i32, pv: *mut WinBitmap) -> i32;
        fn GetDIBits(
            hdc: isize,
            hbm: isize,
            start: u32,
            c_lines: u32,
            lpv_bits: *mut u8,
            lpbmi: *mut BitmapInfo,
            usage: u32,
        ) -> i32;
        fn DeleteObject(ho: isize) -> i32;
    }

    pub fn extract_icon_data_url(path: &str) -> Option<String> {
        if !Path::new(path).exists() {
            return None;
        }
        let wide: Vec<u16> = OsStr::new(path).encode_wide().chain(Some(0)).collect();
        unsafe {
            let hr = CoInitializeEx(0, COINIT_APARTMENTTHREADED);
            let should_uninit = hr == 0 || hr == 1;

            let mut sfi = ShFileInfoW {
                h_icon: 0,
                i_icon: 0,
                dw_attributes: 0,
                sz_display_name: [0u16; 260],
                sz_type_name: [0u16; 80],
            };
            // Query the system image list via SHGFI_SYSICONINDEX so Windows does NOT
            // bake the blue shortcut arrow overlay onto .lnk icons.
            let himl = SHGetFileInfoW(
                wide.as_ptr(),
                0,
                &mut sfi,
                std::mem::size_of::<ShFileInfoW>() as u32,
                SHGFI_SYSICONINDEX | SHGFI_LARGEICON,
            );
            let mut h_icon = if himl != 0 {
                ImageList_GetIcon(himl, sfi.i_icon, ILD_TRANSPARENT)
            } else {
                0
            };

            if h_icon == 0 {
                let ok = SHGetFileInfoW(
                    wide.as_ptr(),
                    0,
                    &mut sfi,
                    std::mem::size_of::<ShFileInfoW>() as u32,
                    SHGFI_ICON | SHGFI_LARGEICON,
                );
                if ok != 0 {
                    h_icon = sfi.h_icon;
                }
            }

            if h_icon == 0 {
                if should_uninit {
                    CoUninitialize();
                }
                return None;
            }

            let result = (|| -> Option<String> {
                let mut info = IconInfo::default();
                if GetIconInfo(h_icon, &mut info) == 0 {
                    return None;
                }
                let out = (|| -> Option<String> {
                    if info.hbm_color == 0 {
                        return None;
                    }
                    let mut bmp = WinBitmap::default();
                    if GetObjectW(
                        info.hbm_color,
                        std::mem::size_of::<WinBitmap>() as i32,
                        &mut bmp,
                    ) == 0
                    {
                        return None;
                    }
                    let w = bmp.bm_width;
                    let h = bmp.bm_height.abs();
                    if w <= 0 || h <= 0 || w > 256 || h > 256 {
                        return None;
                    }

                    let hdc = GetDC(0);
                    if hdc == 0 {
                        return None;
                    }
                    let mut bmi = BitmapInfo {
                        header: BitmapInfoHeader {
                            bi_size: std::mem::size_of::<BitmapInfoHeader>() as u32,
                            bi_width: w,
                            bi_height: -h, // top-down DIB
                            bi_planes: 1,
                            bi_bit_count: 32,
                            bi_compression: BI_RGB,
                            ..BitmapInfoHeader::default()
                        },
                        colors: [0u32; 3],
                    };
                    let byte_len = (w as usize) * (h as usize) * 4;
                    let mut bgra = vec![0u8; byte_len];
                    let lines = GetDIBits(
                        hdc,
                        info.hbm_color,
                        0,
                        h as u32,
                        bgra.as_mut_ptr(),
                        &mut bmi,
                        DIB_RGB_COLORS,
                    );
                    if lines == 0 {
                        ReleaseDC(0, hdc);
                        return None;
                    }

                    let has_alpha = bgra.chunks_exact(4).any(|px| px[3] != 0);
                    if !has_alpha && info.hbm_mask != 0 {
                        let mut mask_bgra = vec![0u8; byte_len];
                        let mut mask_bmi = BitmapInfo {
                            header: BitmapInfoHeader {
                                bi_size: std::mem::size_of::<BitmapInfoHeader>() as u32,
                                bi_width: w,
                                bi_height: -h,
                                bi_planes: 1,
                                bi_bit_count: 32,
                                bi_compression: BI_RGB,
                                ..BitmapInfoHeader::default()
                            },
                            colors: [0u32; 3],
                        };
                        let m_lines = GetDIBits(
                            hdc,
                            info.hbm_mask,
                            0,
                            h as u32,
                            mask_bgra.as_mut_ptr(),
                            &mut mask_bmi,
                            DIB_RGB_COLORS,
                        );
                        if m_lines > 0 {
                            for (px, mpx) in bgra.chunks_exact_mut(4).zip(mask_bgra.chunks_exact(4)) {
                                px[3] = if mpx[0] > 127 { 0 } else { 255 };
                            }
                        } else {
                            for px in bgra.chunks_exact_mut(4) {
                                px[3] = 255;
                            }
                        }
                    } else if !has_alpha {
                        for px in bgra.chunks_exact_mut(4) {
                            px[3] = 255;
                        }
                    }

                    ReleaseDC(0, hdc);

                    // Swizzle BGRA -> RGBA
                    for px in bgra.chunks_exact_mut(4) {
                        px.swap(0, 2);
                    }
                    let png = super::raw_png_codec::encode_rgba_to_png(w as u32, h as u32, &bgra);
                    Some(format!("data:image/png;base64,{}", encode_base64(&png)))
                })();

                if info.hbm_color != 0 {
                    DeleteObject(info.hbm_color);
                }
                if info.hbm_mask != 0 {
                    DeleteObject(info.hbm_mask);
                }
                out
            })();

            DestroyIcon(h_icon);
            if should_uninit {
                CoUninitialize();
            }
            result
        }
    }
}

// ============================================================================
// System-Level Clipboard History (Text + Full-HD Images, Background Watcher)
// ============================================================================

const MAX_NATIVE_CLIPBOARD_ENTRIES: usize = 80;
const MAX_NATIVE_UNPINNED_IMAGES: usize = 20;
const MAX_NATIVE_TEXT_CHARS: usize = 16_000;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeClipboardEntry {
    id: String,
    kind: String, // "text" | "image"
    text: String,
    preview: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    image_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    thumbnail_data_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    byte_size: Option<u64>,
    char_count: usize,
    category: String,
    pinned: bool,
    created_at: u64,
    updated_at: u64,
    #[serde(default)]
    content_hash: String,
}

fn now_millis_u64() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn fnv1a_64_hex(prefix: &[u8], parts: &[&[u8]]) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in prefix {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    for part in parts {
        for &b in *part {
            hash ^= b as u64;
            hash = hash.wrapping_mul(0x100000001b3);
        }
    }
    format!("{:016x}", hash)
}

fn detect_native_clipboard_category(text: &str, kind: &str) -> String {
    if kind == "image" {
        return "image".to_string();
    }
    let s = text.trim();
    if (s.starts_with("http://") || s.starts_with("https://"))
        && !s.chars().any(char::is_whitespace)
    {
        return "url".to_string();
    }
    if s.starts_with('#') {
        let hex = &s[1..];
        if (hex.len() == 3 || hex.len() == 6 || hex.len() == 8)
            && hex.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return "color".to_string();
        }
    }
    let lower = s.to_ascii_lowercase();
    if lower.starts_with("rgb(")
        || lower.starts_with("rgba(")
        || lower.starts_with("hsl(")
        || lower.starts_with("hsla(")
    {
        return "color".to_string();
    }
    if (s.len() == 10 || s.len() == 13) && s.bytes().all(|b| b.is_ascii_digit()) {
        return "timestamp".to_string();
    }
    if (s.starts_with('{') && s.ends_with('}')) || (s.starts_with('[') && s.ends_with(']')) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(s) {
            if val.is_object() || val.is_array() {
                return "json".to_string();
            }
        }
    }
    let has_code_punct =
        s.contains('{') || s.contains('}') || s.contains(';') || s.contains("=>");
    let has_code_kw = s.contains("const ")
        || s.contains("let ")
        || s.contains("var ")
        || s.contains("function ")
        || s.contains("import ")
        || s.contains("export ")
        || s.contains("return ")
        || s.contains("class ")
        || s.contains("interface ")
        || s.contains("SELECT ")
        || s.contains("INSERT ")
        || s.contains("def ")
        || s.contains("fn ")
        || s.contains("pub ");
    if has_code_punct && (has_code_kw || s.contains('\n')) {
        return "code".to_string();
    }
    "text".to_string()
}

fn build_native_text_preview(text: &str) -> String {
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed.chars().take(140).collect()
}

#[cfg(windows)]
mod win_clipboard {
    const CF_DIB: u32 = 8;
    const CF_UNICODETEXT: u32 = 13;
    const GMEM_MOVEABLE: u32 = 0x0002;
    const BI_RGB: u32 = 0;
    const BI_BITFIELDS: u32 = 3;
    const MAX_DIM: u32 = 8192;
    const MAX_PIXELS: u64 = 25_000_000;

    #[link(name = "user32")]
    extern "system" {
        fn GetClipboardSequenceNumber() -> u32;
        fn IsClipboardFormatAvailable(format: u32) -> i32;
        fn OpenClipboard(hwnd_new_owner: isize) -> i32;
        fn CloseClipboard() -> i32;
        fn EmptyClipboard() -> i32;
        fn GetClipboardData(u_format: u32) -> isize;
        fn SetClipboardData(u_format: u32, h_mem: isize) -> isize;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalAlloc(u_flags: u32, dw_bytes: usize) -> isize;
        fn GlobalFree(h_mem: isize) -> isize;
        fn GlobalLock(h_mem: isize) -> *mut u8;
        fn GlobalUnlock(h_mem: isize) -> i32;
        fn GlobalSize(h_mem: isize) -> usize;
    }

    pub enum CapturedClipboard {
        Text(String),
        Image {
            width: u32,
            height: u32,
            rgba: Vec<u8>,
        },
    }

    pub fn current_sequence_number() -> u32 {
        unsafe { GetClipboardSequenceNumber() }
    }

    fn open_clipboard_with_retry() -> bool {
        for attempt in 0..5 {
            if unsafe { OpenClipboard(0) } != 0 {
                return true;
            }
            if attempt < 4 {
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
        }
        false
    }

    fn extract_masked_channel(pixel: u32, mask: u32) -> u8 {
        if mask == 0 {
            return 0;
        }
        let shift = mask.trailing_zeros();
        let max_val = mask >> shift;
        if max_val == 0 {
            return 0;
        }
        let v = (pixel & mask) >> shift;
        ((v.saturating_mul(255) + max_val / 2) / max_val) as u8
    }

    fn parse_dib_to_rgba(dib: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
        if dib.len() < 40 {
            return None;
        }
        let bi_size = u32::from_le_bytes([dib[0], dib[1], dib[2], dib[3]]) as usize;
        if bi_size < 40 || bi_size > dib.len() {
            return None;
        }
        let bi_width = i32::from_le_bytes([dib[4], dib[5], dib[6], dib[7]]);
        let bi_height = i32::from_le_bytes([dib[8], dib[9], dib[10], dib[11]]);
        let bi_bit_count = u16::from_le_bytes([dib[14], dib[15]]);
        let bi_compression = u32::from_le_bytes([dib[16], dib[17], dib[18], dib[19]]);
        let bi_clr_used = u32::from_le_bytes([dib[32], dib[33], dib[34], dib[35]]) as usize;

        if bi_width <= 0 || bi_height == 0 {
            return None;
        }
        let width = bi_width as u32;
        let top_down = bi_height < 0;
        let height = bi_height.unsigned_abs();
        if width > MAX_DIM || height > MAX_DIM || (width as u64) * (height as u64) > MAX_PIXELS {
            return None;
        }
        if (bi_bit_count != 32 && bi_bit_count != 24)
            || (bi_compression != BI_RGB && bi_compression != BI_BITFIELDS)
        {
            return None;
        }

        let mut data_offset = bi_size;
        let mut masks: Option<(u32, u32, u32, u32)> = None;
        if bi_compression == BI_BITFIELDS {
            if bi_size == 40 {
                if dib.len() < 52 {
                    return None;
                }
                let rm = u32::from_le_bytes([dib[40], dib[41], dib[42], dib[43]]);
                let gm = u32::from_le_bytes([dib[44], dib[45], dib[46], dib[47]]);
                let bm = u32::from_le_bytes([dib[48], dib[49], dib[50], dib[51]]);
                masks = Some((rm, gm, bm, 0));
                data_offset = 52;
            } else if bi_size >= 56 {
                let rm = u32::from_le_bytes([dib[40], dib[41], dib[42], dib[43]]);
                let gm = u32::from_le_bytes([dib[44], dib[45], dib[46], dib[47]]);
                let bm = u32::from_le_bytes([dib[48], dib[49], dib[50], dib[51]]);
                let am = u32::from_le_bytes([dib[52], dib[53], dib[54], dib[55]]);
                masks = Some((rm, gm, bm, am));
            }
        } else if bi_clr_used > 0 {
            data_offset = data_offset.checked_add(bi_clr_used.checked_mul(4)?)?;
        }

        let row_stride = (((width as usize) * (bi_bit_count as usize) + 31) / 32) * 4;
        let pixel_bytes = row_stride.checked_mul(height as usize)?;
        if data_offset.checked_add(pixel_bytes)? > dib.len() {
            return None;
        }

        let w = width as usize;
        let h = height as usize;
        let mut rgba = vec![0u8; w * h * 4];
        let mut any_nonzero_alpha = false;

        if bi_bit_count == 32 {
            let standard_bgra = match masks {
                None => true,
                Some((r, g, b, _)) => r == 0x00FF_0000 && g == 0x0000_FF00 && b == 0x0000_00FF,
            };
            for y in 0..h {
                let src_y = if top_down { y } else { h - 1 - y };
                let src_row = &dib[data_offset + src_y * row_stride..data_offset + src_y * row_stride + w * 4];
                let dst_row = &mut rgba[y * w * 4..(y + 1) * w * 4];
                if standard_bgra {
                    for x in 0..w {
                        let si = x * 4;
                        let a = src_row[si + 3];
                        if a != 0 {
                            any_nonzero_alpha = true;
                        }
                        dst_row[si] = src_row[si + 2]; // R
                        dst_row[si + 1] = src_row[si + 1]; // G
                        dst_row[si + 2] = src_row[si]; // B
                        dst_row[si + 3] = a; // A
                    }
                } else if let Some((rm, gm, bm, am)) = masks {
                    for x in 0..w {
                        let si = x * 4;
                        let px = u32::from_le_bytes([
                            src_row[si],
                            src_row[si + 1],
                            src_row[si + 2],
                            src_row[si + 3],
                        ]);
                        let a = if am != 0 {
                            extract_masked_channel(px, am)
                        } else {
                            255
                        };
                        if a != 0 {
                            any_nonzero_alpha = true;
                        }
                        dst_row[si] = extract_masked_channel(px, rm);
                        dst_row[si + 1] = extract_masked_channel(px, gm);
                        dst_row[si + 2] = extract_masked_channel(px, bm);
                        dst_row[si + 3] = a;
                    }
                }
            }
            if !any_nonzero_alpha {
                for px in rgba.chunks_exact_mut(4) {
                    px[3] = 255;
                }
            }
        } else {
            // 24-bit BI_RGB (BGR)
            for y in 0..h {
                let src_y = if top_down { y } else { h - 1 - y };
                let src_row = &dib[data_offset + src_y * row_stride..data_offset + src_y * row_stride + w * 3];
                let dst_row = &mut rgba[y * w * 4..(y + 1) * w * 4];
                for x in 0..w {
                    let si = x * 3;
                    let di = x * 4;
                    dst_row[di] = src_row[si + 2];
                    dst_row[di + 1] = src_row[si + 1];
                    dst_row[di + 2] = src_row[si];
                    dst_row[di + 3] = 255;
                }
            }
        }

        Some((width, height, rgba))
    }

    pub fn capture_os_clipboard() -> Option<CapturedClipboard> {
        let has_text = unsafe { IsClipboardFormatAvailable(CF_UNICODETEXT) } != 0;
        let has_dib = unsafe { IsClipboardFormatAvailable(CF_DIB) } != 0;
        if !has_text && !has_dib {
            return None;
        }
        if !open_clipboard_with_retry() {
            return None;
        }

        let mut captured_text: Option<String> = None;
        let mut raw_dib: Option<Vec<u8>> = None;

        unsafe {
            if has_text {
                let hmem = GetClipboardData(CF_UNICODETEXT);
                if hmem != 0 {
                    let byte_size = GlobalSize(hmem);
                    let ptr = GlobalLock(hmem) as *const u16;
                    if !ptr.is_null() && byte_size >= 2 {
                        let max_units = (byte_size / 2).min(256 * 1024);
                        let slice = std::slice::from_raw_parts(ptr, max_units);
                        let nul_pos = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
                        let s = String::from_utf16_lossy(&slice[..nul_pos]);
                        if !s.trim().is_empty() {
                            captured_text = Some(s);
                        }
                    }
                    if !ptr.is_null() {
                        GlobalUnlock(hmem);
                    }
                }
            }

            if captured_text.is_none() && has_dib {
                let hmem = GetClipboardData(CF_DIB);
                if hmem != 0 {
                    let byte_size = GlobalSize(hmem);
                    // Cap raw DIB copy at 110 MB to protect memory
                    if byte_size >= 40 && byte_size <= 110 * 1024 * 1024 {
                        let ptr = GlobalLock(hmem);
                        if !ptr.is_null() {
                            let slice = std::slice::from_raw_parts(ptr, byte_size);
                            raw_dib = Some(slice.to_vec());
                            GlobalUnlock(hmem);
                        }
                    }
                }
            }

            CloseClipboard();
        }

        if let Some(txt) = captured_text {
            return Some(CapturedClipboard::Text(txt));
        }
        if let Some(dib_bytes) = raw_dib {
            if let Some((width, height, rgba)) = parse_dib_to_rgba(&dib_bytes) {
                return Some(CapturedClipboard::Image {
                    width,
                    height,
                    rgba,
                });
            }
        }
        None
    }

    pub fn write_text_to_os_clipboard(text: &str) -> Result<u32, String> {
        let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        let byte_len = wide.len().checked_mul(2).ok_or("文本过长")?;
        unsafe {
            let hmem = GlobalAlloc(GMEM_MOVEABLE, byte_len);
            if hmem == 0 {
                return Err("分配系统剪贴板内存失败".to_string());
            }
            let ptr = GlobalLock(hmem) as *mut u16;
            if ptr.is_null() {
                GlobalFree(hmem);
                return Err("锁定系统剪贴板内存失败".to_string());
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
            GlobalUnlock(hmem);

            if !open_clipboard_with_retry() {
                GlobalFree(hmem);
                return Err("系统剪贴板正被其他程序占用，请稍后重试".to_string());
            }
            EmptyClipboard();
            let res = SetClipboardData(CF_UNICODETEXT, hmem);
            CloseClipboard();
            if res == 0 {
                GlobalFree(hmem);
                return Err("写入系统剪贴板文本失败".to_string());
            }
            Ok(GetClipboardSequenceNumber())
        }
    }

    pub fn write_rgba_to_os_clipboard(width: u32, height: u32, rgba: &[u8]) -> Result<u32, String> {
        let w = width as usize;
        let h = height as usize;
        let pixel_bytes = w.checked_mul(h).and_then(|v| v.checked_mul(4)).ok_or("图片尺寸溢出")?;
        if rgba.len() != pixel_bytes {
            return Err("图片像素数据长度不匹配".to_string());
        }
        let total_len = 40usize.checked_add(pixel_bytes).ok_or("图片体积过大")?;
        unsafe {
            let hmem = GlobalAlloc(GMEM_MOVEABLE, total_len);
            if hmem == 0 {
                return Err("分配系统剪贴板图片内存失败".to_string());
            }
            let ptr = GlobalLock(hmem);
            if ptr.is_null() {
                GlobalFree(hmem);
                return Err("锁定系统剪贴板图片内存失败".to_string());
            }
            let dst = std::slice::from_raw_parts_mut(ptr, total_len);
            dst[0..40].fill(0);
            dst[0..4].copy_from_slice(&40u32.to_le_bytes()); // biSize
            dst[4..8].copy_from_slice(&(width as i32).to_le_bytes()); // biWidth
            dst[8..12].copy_from_slice(&(height as i32).to_le_bytes()); // biHeight (bottom-up)
            dst[12..14].copy_from_slice(&1u16.to_le_bytes()); // biPlanes
            dst[14..16].copy_from_slice(&32u16.to_le_bytes()); // biBitCount
            dst[16..20].copy_from_slice(&BI_RGB.to_le_bytes()); // biCompression
            dst[20..24].copy_from_slice(&(pixel_bytes as u32).to_le_bytes()); // biSizeImage

            let row_bytes = w * 4;
            for dst_y in 0..h {
                let src_y = h - 1 - dst_y;
                let src_row = &rgba[src_y * row_bytes..(src_y + 1) * row_bytes];
                let dst_row = &mut dst[40 + dst_y * row_bytes..40 + (dst_y + 1) * row_bytes];
                for x in 0..w {
                    let i = x * 4;
                    dst_row[i] = src_row[i + 2]; // B
                    dst_row[i + 1] = src_row[i + 1]; // G
                    dst_row[i + 2] = src_row[i]; // R
                    dst_row[i + 3] = src_row[i + 3]; // A
                }
            }
            GlobalUnlock(hmem);

            if !open_clipboard_with_retry() {
                GlobalFree(hmem);
                return Err("系统剪贴板正被其他程序占用，请稍后重试".to_string());
            }
            EmptyClipboard();
            let res = SetClipboardData(CF_DIB, hmem);
            CloseClipboard();
            if res == 0 {
                GlobalFree(hmem);
                return Err("写入系统剪贴板图片失败".to_string());
            }
            Ok(GetClipboardSequenceNumber())
        }
    }
}

struct SystemClipboardState {
    data_dir: PathBuf,
    entries: Mutex<Vec<NativeClipboardEntry>>,
    #[cfg(windows)]
    last_written_seq: AtomicU32,
    #[cfg(windows)]
    is_writing_self: AtomicBool,
}

impl SystemClipboardState {
    fn new(app_data_dir: PathBuf) -> Arc<Self> {
        let data_dir = app_data_dir.join("clipboard-history");
        let _ = fs::create_dir_all(&data_dir);
        let index_path = data_dir.join("index.json");
        let mut loaded: Vec<NativeClipboardEntry> = fs::read_to_string(&index_path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default();

        // Filter out image entries whose cached PNG file was manually deleted
        loaded.retain(|e| {
            if e.kind == "image" {
                e.image_path
                    .as_deref()
                    .map(|p| Path::new(p).exists())
                    .unwrap_or(false)
            } else {
                !e.text.trim().is_empty()
            }
        });
        Self::sort_entries(&mut loaded);

        // Clean up any orphan clip-*.png files not referenced by index.json
        if let Ok(read_dir) = fs::read_dir(&data_dir) {
            let referenced: std::collections::HashSet<String> = loaded
                .iter()
                .filter_map(|e| e.image_path.clone())
                .map(|p| p.to_lowercase())
                .collect();
            for item in read_dir.flatten() {
                let p = item.path();
                if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                    if name.starts_with("clip-") && name.ends_with(".png") {
                        let key = p.to_string_lossy().to_lowercase();
                        if !referenced.contains(&key) {
                            let _ = fs::remove_file(&p);
                        }
                    }
                }
            }
        }

        Arc::new(Self {
            data_dir,
            entries: Mutex::new(loaded),
            #[cfg(windows)]
            last_written_seq: AtomicU32::new(0),
            #[cfg(windows)]
            is_writing_self: AtomicBool::new(false),
        })
    }

    fn sort_entries(entries: &mut Vec<NativeClipboardEntry>) {
        entries.sort_by(|a, b| {
            b.pinned
                .cmp(&a.pinned)
                .then_with(|| b.updated_at.cmp(&a.updated_at))
        });
    }

    fn enforce_limits_and_collect_evicted(entries: &mut Vec<NativeClipboardEntry>) -> Vec<String> {
        Self::sort_entries(entries);
        let mut pinned = Vec::new();
        let mut unpinned = Vec::new();
        for item in entries.drain(..) {
            if item.pinned {
                pinned.push(item);
            } else {
                unpinned.push(item);
            }
        }

        let max_unpinned_total = MAX_NATIVE_CLIPBOARD_ENTRIES.saturating_sub(pinned.len()).max(8);
        let mut kept_unpinned = Vec::new();
        let mut evicted_paths = Vec::new();
        let mut unpinned_images = 0usize;

        for item in unpinned {
            let keep = if kept_unpinned.len() >= max_unpinned_total {
                false
            } else if item.kind == "image" {
                if unpinned_images < MAX_NATIVE_UNPINNED_IMAGES {
                    unpinned_images += 1;
                    true
                } else {
                    false
                }
            } else {
                true
            };

            if keep {
                kept_unpinned.push(item);
            } else if let Some(path) = item.image_path {
                evicted_paths.push(path);
            }
        }

        entries.extend(pinned);
        entries.extend(kept_unpinned);

        let still_referenced: std::collections::HashSet<String> = entries
            .iter()
            .filter_map(|e| e.image_path.clone())
            .collect();
        evicted_paths
            .into_iter()
            .filter(|p| !still_referenced.contains(p))
            .collect()
    }

    fn persist_entries(&self, snapshot: &[NativeClipboardEntry]) {
        let _ = fs::create_dir_all(&self.data_dir);
        let index_path = self.data_dir.join("index.json");
        if let Ok(json) = serde_json::to_string(snapshot) {
            let tmp_path = self.data_dir.join("index.json.tmp");
            if fs::write(&tmp_path, &json).is_ok() {
                if fs::rename(&tmp_path, &index_path).is_err() {
                    let _ = fs::write(&index_path, &json);
                    let _ = fs::remove_file(&tmp_path);
                }
            } else {
                let _ = fs::write(&index_path, &json);
            }
        }
    }

    fn list(&self) -> Vec<NativeClipboardEntry> {
        self.entries
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    fn upsert_text(&self, raw_text: String) -> Option<Vec<NativeClipboardEntry>> {
        if raw_text.trim().is_empty() {
            return None;
        }
        let char_count = raw_text.chars().count();
        let capped: String = if char_count > MAX_NATIVE_TEXT_CHARS {
            raw_text.chars().take(MAX_NATIVE_TEXT_CHARS).collect()
        } else {
            raw_text
        };
        let hash = fnv1a_64_hex(b"t:", &[capped.as_bytes()]);
        let now = now_millis_u64();

        let (snapshot, evicted) = {
            let mut guard = self.entries.lock().ok()?;
            if let Some(existing) = guard
                .iter_mut()
                .find(|e| e.kind == "text" && (e.content_hash == hash || e.text == capped))
            {
                existing.updated_at = now;
                existing.content_hash = hash;
            } else {
                let category = detect_native_clipboard_category(&capped, "text");
                let preview = build_native_text_preview(&capped);
                guard.insert(
                    0,
                    NativeClipboardEntry {
                        id: format!("nclip-{}-{}", now, &hash[..6]),
                        kind: "text".to_string(),
                        text: capped,
                        preview,
                        image_path: None,
                        thumbnail_data_url: None,
                        width: None,
                        height: None,
                        byte_size: None,
                        char_count,
                        category,
                        pinned: false,
                        created_at: now,
                        updated_at: now,
                        content_hash: hash,
                    },
                );
            }
            let evicted = Self::enforce_limits_and_collect_evicted(&mut guard);
            (guard.clone(), evicted)
        };

        for p in evicted {
            let _ = fs::remove_file(p);
        }
        self.persist_entries(&snapshot);
        Some(snapshot)
    }

    #[cfg(windows)]
    fn upsert_image(&self, width: u32, height: u32, rgba: Vec<u8>) -> Option<Vec<NativeClipboardEntry>> {
        let w_bytes = width.to_le_bytes();
        let h_bytes = height.to_le_bytes();
        let hash = fnv1a_64_hex(b"i:", &[&w_bytes, &h_bytes, &rgba]);
        let now = now_millis_u64();

        // Fast-path dedup check before encoding PNG
        let already_exists = self
            .entries
            .lock()
            .ok()
            .map(|g| {
                g.iter().any(|e| {
                    e.kind == "image"
                        && e.content_hash == hash
                        && e.image_path
                            .as_deref()
                            .map(|p| Path::new(p).exists())
                            .unwrap_or(false)
                })
            })
            .unwrap_or(false);

        if already_exists {
            let snapshot = {
                let mut guard = self.entries.lock().ok()?;
                if let Some(existing) = guard
                    .iter_mut()
                    .find(|e| e.kind == "image" && e.content_hash == hash)
                {
                    existing.updated_at = now;
                }
                Self::sort_entries(&mut guard);
                guard.clone()
            };
            self.persist_entries(&snapshot);
            return Some(snapshot);
        }

        let _ = fs::create_dir_all(&self.data_dir);
        let img_path = self.data_dir.join(format!("clip-{}.png", hash));
        let full_png = raw_png_codec::encode_rgba_to_png(width, height, &rgba);
        let byte_size = full_png.len() as u64;
        if fs::write(&img_path, &full_png).is_err() {
            return None;
        }
        let (tw, th, thumb_rgba) = raw_png_codec::downscale_rgba_thumbnail(width, height, &rgba, 180);
        let thumb_png = raw_png_codec::encode_rgba_to_png(tw, th, &thumb_rgba);
        let thumbnail_data_url = format!("data:image/png;base64,{}", encode_base64(&thumb_png));
        let img_path_str = clean_display_path(&img_path);
        let label = format!("图片 {}×{}", width, height);

        let (snapshot, evicted) = {
            let mut guard = self.entries.lock().ok()?;
            guard.insert(
                0,
                NativeClipboardEntry {
                    id: format!("nclip-{}-{}", now, &hash[..6]),
                    kind: "image".to_string(),
                    text: label.clone(),
                    preview: label,
                    image_path: Some(img_path_str),
                    thumbnail_data_url: Some(thumbnail_data_url),
                    width: Some(width),
                    height: Some(height),
                    byte_size: Some(byte_size),
                    char_count: 0,
                    category: "image".to_string(),
                    pinned: false,
                    created_at: now,
                    updated_at: now,
                    content_hash: hash,
                },
            );
            let evicted = Self::enforce_limits_and_collect_evicted(&mut guard);
            (guard.clone(), evicted)
        };

        for p in evicted {
            let _ = fs::remove_file(p);
        }
        self.persist_entries(&snapshot);
        Some(snapshot)
    }

    fn toggle_pin(&self, id: &str) -> Vec<NativeClipboardEntry> {
        let snapshot = {
            let mut guard = match self.entries.lock() {
                Ok(g) => g,
                Err(_) => return Vec::new(),
            };
            if let Some(item) = guard.iter_mut().find(|e| e.id == id) {
                item.pinned = !item.pinned;
            }
            Self::sort_entries(&mut guard);
            guard.clone()
        };
        self.persist_entries(&snapshot);
        snapshot
    }

    fn delete_item(&self, id: &str) -> Vec<NativeClipboardEntry> {
        let (snapshot, remove_path) = {
            let mut guard = match self.entries.lock() {
                Ok(g) => g,
                Err(_) => return Vec::new(),
            };
            let mut removed_path: Option<String> = None;
            if let Some(idx) = guard.iter().position(|e| e.id == id) {
                removed_path = guard.remove(idx).image_path;
            }
            let still_used = removed_path
                .as_deref()
                .map(|p| guard.iter().any(|e| e.image_path.as_deref() == Some(p)))
                .unwrap_or(false);
            (
                guard.clone(),
                if still_used { None } else { removed_path },
            )
        };
        if let Some(path) = remove_path {
            let _ = fs::remove_file(path);
        }
        self.persist_entries(&snapshot);
        snapshot
    }

    fn clear_unpinned(&self) -> Vec<NativeClipboardEntry> {
        let (snapshot, remove_paths) = {
            let mut guard = match self.entries.lock() {
                Ok(g) => g,
                Err(_) => return Vec::new(),
            };
            let mut removed = Vec::new();
            guard.retain(|e| {
                if e.pinned {
                    true
                } else {
                    if let Some(p) = &e.image_path {
                        removed.push(p.clone());
                    }
                    false
                }
            });
            let kept_paths: std::collections::HashSet<String> = guard
                .iter()
                .filter_map(|e| e.image_path.clone())
                .collect();
            let to_delete: Vec<String> = removed
                .into_iter()
                .filter(|p| !kept_paths.contains(p))
                .collect();
            (guard.clone(), to_delete)
        };
        for p in remove_paths {
            let _ = fs::remove_file(p);
        }
        self.persist_entries(&snapshot);
        snapshot
    }

    fn start_background_watcher(self: &Arc<Self>, app_handle: tauri::AppHandle) {
        #[cfg(windows)]
        {
            let state = Arc::clone(self);
            let _ = std::thread::Builder::new()
                .name("marklite-clipboard-watcher".to_string())
                .spawn(move || {
                    let mut last_seq: u32 = 0;
                    loop {
                        if !state.is_writing_self.load(Ordering::Acquire) {
                            let seq = win_clipboard::current_sequence_number();
                            if seq != 0 && seq != last_seq {
                                last_seq = seq;
                                if seq != state.last_written_seq.load(Ordering::Acquire) {
                                    if let Some(captured) = win_clipboard::capture_os_clipboard() {
                                        let updated = match captured {
                                            win_clipboard::CapturedClipboard::Text(txt) => {
                                                state.upsert_text(txt)
                                            }
                                            win_clipboard::CapturedClipboard::Image {
                                                width,
                                                height,
                                                rgba,
                                            } => state.upsert_image(width, height, rgba),
                                        };
                                        if updated.is_some() {
                                            let _ = app_handle.emit(CLIPBOARD_CHANGED_EVENT, ());
                                        }
                                    }
                                }
                            }
                        }
                        std::thread::sleep(std::time::Duration::from_millis(350));
                    }
                });
        }
        #[cfg(not(windows))]
        {
            let _ = app_handle;
        }
    }
}

#[tauri::command]
fn list_native_clipboard_history(
    state: tauri::State<'_, Arc<SystemClipboardState>>,
) -> Vec<NativeClipboardEntry> {
    state.list()
}

#[tauri::command]
fn record_native_clipboard_text(
    text: String,
    state: tauri::State<'_, Arc<SystemClipboardState>>,
    app: tauri::AppHandle,
) -> Vec<NativeClipboardEntry> {
    if let Some(snapshot) = state.upsert_text(text) {
        let _ = app.emit(CLIPBOARD_CHANGED_EVENT, ());
        snapshot
    } else {
        state.list()
    }
}

#[tauri::command]
fn toggle_pin_native_clipboard_item(
    id: String,
    state: tauri::State<'_, Arc<SystemClipboardState>>,
    app: tauri::AppHandle,
) -> Vec<NativeClipboardEntry> {
    let snapshot = state.toggle_pin(&id);
    let _ = app.emit(CLIPBOARD_CHANGED_EVENT, ());
    snapshot
}

#[tauri::command]
fn delete_native_clipboard_item(
    id: String,
    state: tauri::State<'_, Arc<SystemClipboardState>>,
    app: tauri::AppHandle,
) -> Vec<NativeClipboardEntry> {
    let snapshot = state.delete_item(&id);
    let _ = app.emit(CLIPBOARD_CHANGED_EVENT, ());
    snapshot
}

#[tauri::command]
fn clear_unpinned_native_clipboard_items(
    state: tauri::State<'_, Arc<SystemClipboardState>>,
    app: tauri::AppHandle,
) -> Vec<NativeClipboardEntry> {
    let snapshot = state.clear_unpinned();
    let _ = app.emit(CLIPBOARD_CHANGED_EVENT, ());
    snapshot
}

#[tauri::command]
async fn read_native_clipboard_image_data_url(
    id: String,
    state: tauri::State<'_, Arc<SystemClipboardState>>,
) -> Result<String, String> {
    let img_path = state
        .entries
        .lock()
        .map_err(|_| "剪贴板状态锁异常".to_string())?
        .iter()
        .find(|e| e.id == id && e.kind == "image")
        .and_then(|e| e.image_path.clone())
        .ok_or_else(|| "未找到对应的剪贴板图片记录".to_string())?;

    tauri::async_runtime::spawn_blocking(move || {
        let bytes = fs::read(&img_path).map_err(|e| format!("读取剪贴板原图失败: {}", e))?;
        Ok(format!("data:image/png;base64,{}", encode_base64(&bytes)))
    })
    .await
    .map_err(|e| e.to_string())?
}

async fn write_clipboard_entry_to_os(
    id: &str,
    state: &Arc<SystemClipboardState>,
) -> Result<bool, String> {
    let target = state
        .entries
        .lock()
        .map_err(|_| "剪贴板状态锁异常".to_string())?
        .iter()
        .find(|e| e.id == id)
        .cloned()
        .ok_or_else(|| "未找到该剪贴板条目".to_string())?;

    #[cfg(windows)]
    {
        let state_arc = Arc::clone(state);
        tauri::async_runtime::spawn_blocking(move || {
            state_arc.is_writing_self.store(true, Ordering::Release);
            let write_res: Result<u32, String> = (|| {
                if target.kind == "image" {
                    let img_path = target
                        .image_path
                        .as_deref()
                        .ok_or_else(|| "剪贴板图片路径缺失".to_string())?;
                    let bytes =
                        fs::read(img_path).map_err(|e| format!("读取剪贴板图片失败: {}", e))?;
                    let (w, h, rgba) = raw_png_codec::decode_stored_png_to_rgba(&bytes)
                        .ok_or_else(|| "解码剪贴板图片失败".to_string())?;
                    win_clipboard::write_rgba_to_os_clipboard(w, h, &rgba)
                } else {
                    win_clipboard::write_text_to_os_clipboard(&target.text)
                }
            })();
            match write_res {
                Ok(new_seq) => {
                    state_arc.last_written_seq.store(new_seq, Ordering::Release);
                    state_arc.is_writing_self.store(false, Ordering::Release);
                    Ok(true)
                }
                Err(err) => {
                    state_arc.is_writing_self.store(false, Ordering::Release);
                    Err(err)
                }
            }
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = target;
        Ok(false)
    }
}

#[tauri::command]
async fn write_native_clipboard_item(
    id: String,
    state: tauri::State<'_, Arc<SystemClipboardState>>,
) -> Result<bool, String> {
    write_clipboard_entry_to_os(&id, &state).await
}

#[tauri::command]
async fn paste_native_clipboard_item(
    id: String,
    auto_paste: Option<bool>,
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<SystemClipboardState>>,
) -> Result<bool, String> {
    let wrote = write_clipboard_entry_to_os(&id, &state).await?;
    hide_quick_launcher_webview(&app);
    if wrote && auto_paste.unwrap_or(true) {
        #[cfg(windows)]
        {
            let prev_hwnd = PREVIOUS_FOREGROUND_HWND.load(Ordering::SeqCst);
            restore_previous_window_and_paste(prev_hwnd);
        }
        #[cfg(not(windows))]
        {
            restore_previous_window_and_paste(0);
        }
    }
    Ok(wrote)
}

#[tauri::command]
async fn get_app_icons_batch(
    paths: Vec<String>,
    cache: tauri::State<'_, Arc<AppIconCache>>,
) -> Result<HashMap<String, String>, String> {
    let cache_arc = Arc::clone(&cache);
    tauri::async_runtime::spawn_blocking(move || {
        let mut result = HashMap::new();
        for raw_path in paths.into_iter().take(64) {
            let trimmed = raw_path.trim().to_string();
            if trimmed.is_empty() {
                continue;
            }
            let cached_opt = cache_arc
                .0
                .lock()
                .ok()
                .and_then(|g| g.get(&trimmed).cloned());
            if let Some(hit) = cached_opt {
                if let Some(url) = hit {
                    result.insert(trimmed, url);
                }
                continue;
            }

            #[cfg(windows)]
            let extracted = if trimmed.to_ascii_lowercase().starts_with("shell:appsfolder\\") {
                extract_uwp_icon_data_url(&trimmed)
            } else {
                win_app_icon::extract_icon_data_url(&trimmed)
            };
            #[cfg(not(windows))]
            let extracted: Option<String> = None;

            if let Ok(mut g) = cache_arc.0.lock() {
                g.insert(trimmed.clone(), extracted.clone());
            }
            if let Some(url) = extracted {
                result.insert(trimmed, url);
            }
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(windows)]
fn uwp_app_meta_map() -> &'static Mutex<HashMap<String, (String, String)>> {
    static MAP: std::sync::OnceLock<Mutex<HashMap<String, (String, String)>>> =
        std::sync::OnceLock::new();
    MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

#[cfg(windows)]
fn extract_xml_attr_value(haystack: &str, attr_name: &str) -> Option<String> {
    let lower_hay = haystack.to_ascii_lowercase();
    let needle_dq = format!("{}=\"", attr_name.to_ascii_lowercase());
    if let Some(pos) = lower_hay.find(&needle_dq) {
        let start = pos + needle_dq.len();
        if let Some(end_rel) = haystack[start..].find('"') {
            let val = haystack[start..start + end_rel].trim();
            if !val.is_empty() {
                return Some(val.to_string());
            }
        }
    }
    let needle_sq = format!("{}='", attr_name.to_ascii_lowercase());
    if let Some(pos) = lower_hay.find(&needle_sq) {
        let start = pos + needle_sq.len();
        if let Some(end_rel) = haystack[start..].find('\'') {
            let val = haystack[start..start + end_rel].trim();
            if !val.is_empty() {
                return Some(val.to_string());
            }
        }
    }
    None
}

#[cfg(windows)]
fn extract_xml_tag_text(haystack: &str, tag_name: &str) -> Option<String> {
    let lower_hay = haystack.to_ascii_lowercase();
    let open_needle = format!("<{}", tag_name.to_ascii_lowercase());
    let open_idx = lower_hay.find(&open_needle)?;
    let gt_rel = haystack[open_idx..].find('>')?;
    let body_start = open_idx + gt_rel + 1;
    let close_needle = format!("</{}>", tag_name.to_ascii_lowercase());
    let close_rel = lower_hay[body_start..].find(&close_needle)?;
    let text = haystack[body_start..body_start + close_rel].trim();
    if text.is_empty() {
        None
    } else {
        Some(text.to_string())
    }
}

#[cfg(windows)]
fn resolve_uwp_logo_file(install_dir: &Path, rel_logo: &str) -> Option<PathBuf> {
    let clean_rel = rel_logo.trim().replace('/', "\\");
    if clean_rel.is_empty() || clean_rel.contains("..") {
        return None;
    }
    let direct = install_dir.join(&clean_rel);
    if direct.is_file() {
        return Some(direct);
    }
    let parent = direct.parent()?;
    let stem = direct.file_stem()?.to_string_lossy().to_ascii_lowercase();
    let ext = direct
        .extension()
        .map(|s| s.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_else(|| "png".to_string());
    if !parent.is_dir() || stem.is_empty() {
        return None;
    }

    let entries = fs::read_dir(parent).ok()?;
    let mut best: Option<(u8, u64, PathBuf)> = None;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let fname = entry.file_name().to_string_lossy().to_string();
        let lower = fname.to_ascii_lowercase();
        if !lower.starts_with(&stem) || !lower.ends_with(&format!(".{ext}")) {
            continue;
        }
        if lower.contains("contrast-black")
            || lower.contains("contrast-white")
            || lower.contains("altform-lightunplated")
        {
            continue;
        }
        let rank: u8 = if lower.contains("targetsize-48")
            || lower.contains("scale-200")
            || lower.contains("targetsize-64")
        {
            0
        } else if lower.contains("scale-150")
            || lower.contains("scale-125")
            || lower.contains("targetsize-32")
        {
            1
        } else if lower.contains("scale-100") || lower.contains("targetsize-24") {
            2
        } else {
            3
        };
        let size = entry.metadata().map(|m| m.len()).unwrap_or(u64::MAX);
        let is_better = match &best {
            None => true,
            Some((best_rank, best_size, _)) => {
                rank < *best_rank || (rank == *best_rank && size < *best_size)
            }
        };
        if is_better {
            best = Some((rank, size, path));
        }
    }
    best.map(|(_, _, p)| p)
}

#[cfg(windows)]
fn extract_uwp_icon_data_url(shell_path: &str) -> Option<String> {
    let key = shell_path.trim().to_ascii_lowercase();
    let (install_dir_str, app_key) = uwp_app_meta_map()
        .lock()
        .ok()
        .and_then(|m| m.get(&key).cloned())?;
    if install_dir_str.is_empty() {
        return None;
    }
    let install_dir = PathBuf::from(&install_dir_str);
    let manifest_path = install_dir.join("AppxManifest.xml");
    let manifest = fs::read_to_string(&manifest_path).ok()?;

    // Narrow to the matching <Application ... Id="..."> section when possible.
    let mut section = manifest.as_str();
    if !app_key.is_empty() {
        let lower_manifest = manifest.to_ascii_lowercase();
        let id_dq = format!("id=\"{}\"", app_key.to_ascii_lowercase());
        let id_sq = format!("id='{}'", app_key.to_ascii_lowercase());
        if let Some(pos) = lower_manifest.find(&id_dq).or_else(|| lower_manifest.find(&id_sq)) {
            let end = lower_manifest[pos..]
                .find("</application>")
                .map(|rel| pos + rel)
                .unwrap_or(manifest.len());
            section = &manifest[pos..end];
        }
    }

    let mut logo_candidates: Vec<String> = Vec::new();
    for attr in [
        "Square44x44Logo",
        "Square150x150Logo",
        "Square30x30Logo",
        "Square310x310Logo",
    ] {
        if let Some(val) = extract_xml_attr_value(section, attr) {
            logo_candidates.push(val);
        }
    }
    if let Some(prop_logo) = extract_xml_tag_text(&manifest, "Logo") {
        logo_candidates.push(prop_logo);
    }

    for rel in logo_candidates {
        let Some(icon_file) = resolve_uwp_logo_file(&install_dir, &rel) else {
            continue;
        };
        let Ok(bytes) = fs::read(&icon_file) else {
            continue;
        };
        if bytes.is_empty() || bytes.len() > 512 * 1024 {
            continue;
        }
        let mime = match icon_file
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref()
        {
            Some("jpg") | Some("jpeg") => "image/jpeg",
            Some("webp") => "image/webp",
            _ => "image/png",
        };
        return Some(format!("data:{mime};base64,{}", encode_base64(&bytes)));
    }
    None
}

#[cfg(windows)]
fn collect_windows_store_apps(seen: &mut HashMap<String, InstalledAppEntry>) {
    let ps_script = r#"
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8
$m=@{}
Get-ChildItem 'HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages' -ErrorAction SilentlyContinue | ForEach-Object {
  $p=Get-ItemProperty -LiteralPath $_.PSPath -Name 'PackageID','PackageRootFolder' -ErrorAction SilentlyContinue
  if($p.PackageID -and $p.PackageRootFolder){
    $id=[string]$p.PackageID
    $a=$id.IndexOf('_')
    $b=$id.LastIndexOf('_')
    if($a -gt 0 -and $b -gt $a){
      $m[($id.Substring(0,$a)+'_'+$id.Substring($b+1)).ToLowerInvariant()]=[string]$p.PackageRootFolder
    }
  }
}
Get-StartApps | ForEach-Object {
  if($_.Name -and $_.AppID -and $_.AppID -like '*!*'){
    $pfn=($_.AppID -split '!',2)[0].ToLowerInvariant()
    $loc=if($m.ContainsKey($pfn)){$m[$pfn]}else{''}
    Write-Output ($_.Name + [char]9 + $_.AppID + [char]9 + $loc)
  }
}
"#;
    let mut cmd = Command::new("powershell");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        ps_script,
    ])
    .stdout(Stdio::piped())
    .stderr(Stdio::null())
    .creation_flags(CREATE_NO_WINDOW);

    let Ok(out) = cmd.output() else {
        return;
    };
    if !out.status.success() {
        return;
    }

    let text = String::from_utf8_lossy(&out.stdout);
    let mut meta_updates: Vec<(String, (String, String))> = Vec::new();

    for line in text.lines() {
        let mut parts = line.split('\t');
        let name = parts.next().unwrap_or("").trim();
        let app_id = parts.next().unwrap_or("").trim();
        let install_dir = parts.next().unwrap_or("").trim();
        if name.is_empty() || app_id.is_empty() || !app_id.contains('!') {
            continue;
        }
        let lower_name = name.to_lowercase();
        if lower_name.contains("uninstall") || lower_name.contains("卸载") {
            continue;
        }
        let shell_path = format!("shell:AppsFolder\\{app_id}");
        if !install_dir.is_empty() {
            let app_key = app_id.split_once('!').map(|(_, k)| k).unwrap_or("");
            meta_updates.push((
                shell_path.to_ascii_lowercase(),
                (install_dir.to_string(), app_key.to_string()),
            ));
        }
        seen.entry(lower_name).or_insert_with(|| InstalledAppEntry {
            name: name.to_string(),
            path: shell_path,
            source: "商店应用".to_string(),
        });
    }

    if !meta_updates.is_empty() {
        if let Ok(mut guard) = uwp_app_meta_map().lock() {
            for (k, v) in meta_updates {
                guard.insert(k, v);
            }
        }
    }
}

fn scan_installed_apps_blocking() -> Vec<InstalledAppEntry> {
    let mut seen: HashMap<String, InstalledAppEntry> = HashMap::new();

    #[cfg(windows)]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let user_start = Path::new(&appdata).join(r"Microsoft\Windows\Start Menu\Programs");
            collect_installed_apps_in_dir(&user_start, 0, 3, "开始菜单", &mut seen);
        }
        if let Ok(progdata) = std::env::var("ProgramData") {
            let common_start = Path::new(&progdata).join(r"Microsoft\Windows\Start Menu\Programs");
            collect_installed_apps_in_dir(&common_start, 0, 3, "系统应用", &mut seen);
        }
        if let Ok(userprofile) = std::env::var("USERPROFILE") {
            let desktop = Path::new(&userprofile).join("Desktop");
            collect_installed_apps_in_dir(&desktop, 0, 1, "桌面快捷方式", &mut seen);
        }
        if let Ok(public_dir) = std::env::var("PUBLIC") {
            let public_desktop = Path::new(&public_dir).join("Desktop");
            collect_installed_apps_in_dir(&public_desktop, 0, 1, "公共桌面", &mut seen);
        }
        collect_windows_store_apps(&mut seen);
    }

    #[cfg(target_os = "macos")]
    {
        collect_installed_apps_in_dir(Path::new("/Applications"), 0, 2, "Applications", &mut seen);
        collect_installed_apps_in_dir(
            Path::new("/System/Applications"),
            0,
            2,
            "System",
            &mut seen,
        );
        if let Ok(home) = std::env::var("HOME") {
            let user_apps = Path::new(&home).join("Applications");
            collect_installed_apps_in_dir(&user_apps, 0, 2, "~/Applications", &mut seen);
        }
    }

    #[cfg(target_os = "linux")]
    {
        collect_installed_apps_in_dir(
            Path::new("/usr/share/applications"),
            0,
            1,
            "Applications",
            &mut seen,
        );
        if let Ok(home) = std::env::var("HOME") {
            let local_apps = Path::new(&home).join(".local/share/applications");
            collect_installed_apps_in_dir(&local_apps, 0, 1, "User Apps", &mut seen);
        }
    }

    let mut out: Vec<InstalledAppEntry> = seen.into_values().collect();
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

#[tauri::command]
async fn list_installed_apps(
    force_refresh: Option<bool>,
    cache: tauri::State<'_, Arc<InstalledAppsCache>>,
) -> Result<Vec<InstalledAppEntry>, String> {
    let force = force_refresh.unwrap_or(false);
    if !force {
        if let Ok(guard) = cache.0.lock() {
            if let Some(cached) = guard.as_ref() {
                return Ok(cached.clone());
            }
        }
    }
    let cache_arc = Arc::clone(&cache);
    tauri::async_runtime::spawn_blocking(move || {
        let out = scan_installed_apps_blocking();
        if let Ok(mut guard) = cache_arc.0.lock() {
            *guard = Some(out.clone());
        }
        out
    })
    .await
    .map_err(|e| e.to_string())
}

fn launch_path_with_os(target: &Path) -> Result<(), String> {
    if !target.exists() {
        return Err("应用或文件路径不存在".to_string());
    }
    #[cfg(windows)]
    {
        let mut cmd = Command::new("explorer");
        cmd.arg(target.as_os_str());
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.spawn().map_err(|e| format!("启动失败: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(target.as_os_str())
            .spawn()
            .map_err(|e| format!("启动失败: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        let is_desktop = target
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.eq_ignore_ascii_case("desktop"))
            .unwrap_or(false);
        if is_desktop {
            if let Some(file_name) = target.file_name().and_then(|s| s.to_str()) {
                if Command::new("gtk-launch").arg(file_name).spawn().is_ok() {
                    return Ok(());
                }
            }
        }
        Command::new("xdg-open")
            .arg(target.as_os_str())
            .spawn()
            .map_err(|e| format!("启动失败: {e}"))?;
        return Ok(());
    }
    #[allow(unreachable_code)]
    Err("当前系统暂不支持直接启动".to_string())
}

#[tauri::command]
fn launch_installed_app(app: tauri::AppHandle, app_path: String) -> Result<bool, String> {
    let trimmed = app_path.trim();
    #[cfg(windows)]
    if trimmed.to_ascii_lowercase().starts_with("shell:appsfolder\\") {
        if trimmed.len() > 260
            || trimmed.contains("..")
            || trimmed.chars().any(|c| c.is_control())
        {
            return Err("应用启动标识格式不合法".to_string());
        }
        let mut cmd = Command::new("explorer");
        cmd.arg(trimmed);
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.spawn().map_err(|e| format!("启动商店应用失败: {e}"))?;
        hide_quick_launcher_webview(&app);
        return Ok(true);
    }
    let target = PathBuf::from(trimmed);
    launch_path_with_os(&target)?;
    hide_quick_launcher_webview(&app);
    Ok(true)
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ListeningPortEntry {
    port: u16,
    protocol: String,
    local_address: String,
    pid: u32,
    process_name: String,
}

fn parse_host_port_pair(addr: &str) -> Option<(String, u16)> {
    let trimmed = addr.trim();
    let colon_idx = trimmed.rfind(':')?;
    let port_str = &trimmed[colon_idx + 1..];
    let port = port_str.parse::<u16>().ok()?;
    let host = &trimmed[..colon_idx];
    Some((host.to_string(), port))
}

#[tauri::command]
fn query_listening_ports(port_filter: Option<u16>) -> Vec<ListeningPortEntry> {
    let mut results: Vec<ListeningPortEntry> = Vec::new();
    let mut seen_key: HashMap<(u16, u32), usize> = HashMap::new();

    #[cfg(windows)]
    {
        let mut pid_names: HashMap<u32, String> = HashMap::new();
        let mut tl_cmd = Command::new("tasklist");
        tl_cmd.args(["/FO", "CSV", "/NH"]).creation_flags(CREATE_NO_WINDOW);
        if let Ok(out) = tl_cmd.output() {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let cols: Vec<&str> = line.split("\",\"").collect();
                if cols.len() >= 2 {
                    let name = cols[0].trim_matches('"').trim().to_string();
                    let pid_s = cols[1].trim_matches('"').trim();
                    if let Ok(pid) = pid_s.parse::<u32>() {
                        pid_names.insert(pid, name);
                    }
                }
            }
        }

        let mut ns_cmd = Command::new("netstat");
        ns_cmd.args(["-ano", "-p", "tcp"]).creation_flags(CREATE_NO_WINDOW);
        if let Ok(out) = ns_cmd.output() {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let parts: Vec<&str> = line.split_whitespace().collect();
                if parts.len() >= 5 && parts[0].eq_ignore_ascii_case("TCP") {
                    if !parts[3].eq_ignore_ascii_case("LISTENING") {
                        continue;
                    }
                    let Some((host, port)) = parse_host_port_pair(parts[1]) else {
                        continue;
                    };
                    if let Some(target_p) = port_filter {
                        if port != target_p {
                            continue;
                        }
                    }
                    let pid = parts[4].parse::<u32>().unwrap_or(0);
                    if seen_key.contains_key(&(port, pid)) {
                        continue;
                    }
                    let proc_name = pid_names
                        .get(&pid)
                        .cloned()
                        .unwrap_or_else(|| format!("PID {pid}"));
                    seen_key.insert((port, pid), results.len());
                    results.push(ListeningPortEntry {
                        port,
                        protocol: "TCP".to_string(),
                        local_address: format!("{host}:{port}"),
                        pid,
                        process_name: proc_name,
                    });
                }
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = Command::new("lsof")
            .args(["-iTCP", "-sTCP:LISTEN", "-P", "-n"])
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines().skip(1) {
                let parts: Vec<&str> = line.split_whitespace().collect();
                if parts.len() < 9 {
                    continue;
                }
                let proc_name = parts[0].to_string();
                let pid = parts[1].parse::<u32>().unwrap_or(0);
                // Address token is right before "(LISTEN)" or at parts.len() - 2
                let addr_token = parts
                    .iter()
                    .rev()
                    .find(|tok| tok.contains(':') && !tok.starts_with("0x"))
                    .copied()
                    .unwrap_or("");
                let Some((host, port)) = parse_host_port_pair(addr_token) else {
                    continue;
                };
                if let Some(target_p) = port_filter {
                    if port != target_p {
                        continue;
                    }
                }
                if seen_key.contains_key(&(port, pid)) {
                    continue;
                }
                seen_key.insert((port, pid), results.len());
                results.push(ListeningPortEntry {
                    port,
                    protocol: "TCP".to_string(),
                    local_address: format!("{host}:{port}"),
                    pid,
                    process_name: proc_name,
                });
            }
        }
    }

    #[cfg(target_os = "linux")]
    {
        if let Ok(out) = Command::new("ss").args(["-tlnp"]).output() {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines().skip(1) {
                let parts: Vec<&str> = line.split_whitespace().collect();
                if parts.len() < 4 {
                    continue;
                }
                let Some((host, port)) = parse_host_port_pair(parts[3]) else {
                    continue;
                };
                if let Some(target_p) = port_filter {
                    if port != target_p {
                        continue;
                    }
                }
                let mut pid: u32 = 0;
                let mut proc_name = String::from("process");
                if parts.len() >= 6 {
                    let proc_col = parts[5..].join(" ");
                    if let Some(q1) = proc_col.find("((\"") {
                        let rest = &proc_col[q1 + 3..];
                        if let Some(q2) = rest.find('"') {
                            proc_name = rest[..q2].to_string();
                        }
                    }
                    if let Some(p_idx) = proc_col.find("pid=") {
                        let rest = &proc_col[p_idx + 4..];
                        let digits: String =
                            rest.chars().take_while(|c| c.is_ascii_digit()).collect();
                        pid = digits.parse::<u32>().unwrap_or(0);
                    }
                }
                if seen_key.contains_key(&(port, pid)) {
                    continue;
                }
                seen_key.insert((port, pid), results.len());
                results.push(ListeningPortEntry {
                    port,
                    protocol: "TCP".to_string(),
                    local_address: format!("{host}:{port}"),
                    pid,
                    process_name: proc_name,
                });
            }
        }
    }

    results.sort_by_key(|e| e.port);
    results
}

#[tauri::command]
fn kill_process_by_pid(pid: u32) -> Result<bool, String> {
    if pid <= 4 {
        return Err("禁止操作系统核心进程".to_string());
    }
    if pid == std::process::id() {
        return Err("不能结束 MarkLite 自身进程".to_string());
    }

    #[cfg(windows)]
    {
        let mut cmd = Command::new("taskkill");
        cmd.args(["/PID", &pid.to_string(), "/F"])
            .creation_flags(CREATE_NO_WINDOW);
        let out = cmd.output().map_err(|e| format!("调用 taskkill 失败: {e}"))?;
        if out.status.success() {
            return Ok(true);
        }
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }

    #[cfg(not(windows))]
    {
        let out = Command::new("kill")
            .args(["-9", &pid.to_string()])
            .output()
            .map_err(|e| format!("调用 kill 失败: {e}"))?;
        if out.status.success() {
            return Ok(true);
        }
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct AppMemoryStatsPayload {
    main_process_bytes: u64,
    webview_process_bytes: u64,
    total_working_set_bytes: u64,
    private_working_set_bytes: u64,
    private_bytes: u64,
    webview_process_count: u32,
    system_total_bytes: u64,
    system_available_bytes: u64,
}

#[cfg(windows)]
fn is_marklite_or_webview_exe_name(sz_exe_file: &[u16]) -> bool {
    let len = sz_exe_file
        .iter()
        .position(|&c| c == 0)
        .unwrap_or(sz_exe_file.len());
    if len == 0 {
        return false;
    }
    let name = String::from_utf16_lossy(&sz_exe_file[..len]).to_ascii_lowercase();
    name.contains("webview") || name.contains("marklite")
}

#[cfg(windows)]
fn trim_windows_process_tree_working_set(only_self: bool) {
    use std::collections::{HashMap, HashSet};
    use std::mem::{size_of, zeroed};

    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const INVALID_HANDLE_VALUE: isize = -1;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const PROCESS_SET_QUOTA: u32 = 0x0100;

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn GetCurrentProcessId() -> u32;
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> isize;
        fn Process32FirstW(h_snapshot: isize, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: isize, lppe: *mut ProcessEntry32W) -> i32;
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> isize;
        fn K32EmptyWorkingSet(h_process: isize) -> i32;
        fn CloseHandle(h_object: isize) -> i32;
    }

    unsafe {
        let _ = K32EmptyWorkingSet(GetCurrentProcess());
        if only_self {
            return;
        }
        let root_pid = GetCurrentProcessId();
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == 0 || snap == INVALID_HANDLE_VALUE {
            return;
        }
        let mut children_map: HashMap<u32, Vec<u32>> = HashMap::new();
        let mut allowed_pids: HashSet<u32> = HashSet::new();
        let mut entry: ProcessEntry32W = zeroed();
        entry.dw_size = size_of::<ProcessEntry32W>() as u32;
        if Process32FirstW(snap, &mut entry) != 0 {
            loop {
                if entry.th32_process_id != 0
                    && entry.th32_process_id != entry.th32_parent_process_id
                    && is_marklite_or_webview_exe_name(&entry.sz_exe_file)
                {
                    allowed_pids.insert(entry.th32_process_id);
                    children_map
                        .entry(entry.th32_parent_process_id)
                        .or_default()
                        .push(entry.th32_process_id);
                }
                if Process32NextW(snap, &mut entry) == 0 {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);

        let mut visited: HashSet<u32> = HashSet::new();
        visited.insert(root_pid);
        let mut queue: Vec<u32> = vec![root_pid];
        while let Some(parent) = queue.pop() {
            if let Some(kids) = children_map.get(&parent) {
                for &kid in kids {
                    if allowed_pids.contains(&kid) && visited.insert(kid) {
                        queue.push(kid);
                        let handle = OpenProcess(
                            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA,
                            0,
                            kid,
                        );
                        if handle != 0 {
                            let _ = K32EmptyWorkingSet(handle);
                            let _ = CloseHandle(handle);
                        }
                    }
                }
            }
        }
    }
}

#[cfg(windows)]
fn collect_platform_app_memory_stats() -> AppMemoryStatsPayload {
    use std::collections::{HashMap, HashSet};
    use std::mem::{size_of, zeroed};

    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const INVALID_HANDLE_VALUE: isize = -1;
    const PROCESS_QUERY_INFORMATION: u32 = 0x0400;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const PROCESS_VM_READ: u32 = 0x0010;
    const WIN_PAGE_SIZE: u64 = 4096;
    const MAX_WORKING_SET_ENTRIES: usize = 524_288;

    #[repr(C)]
    struct MemoryStatusEx {
        dw_length: u32,
        dw_memory_load: u32,
        ull_total_phys: u64,
        ull_avail_phys: u64,
        ull_total_page_file: u64,
        ull_avail_page_file: u64,
        ull_total_virtual: u64,
        ull_avail_virtual: u64,
        ull_avail_extended_virtual: u64,
    }

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }

    #[repr(C)]
    struct ProcessMemoryCountersEx {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
        private_usage: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> i32;
        fn GetCurrentProcess() -> isize;
        fn GetCurrentProcessId() -> u32;
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> isize;
        fn Process32FirstW(h_snapshot: isize, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: isize, lppe: *mut ProcessEntry32W) -> i32;
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> isize;
        fn K32GetProcessMemoryInfo(
            process: isize,
            ppsmem_counters: *mut ProcessMemoryCountersEx,
            cb: u32,
        ) -> i32;
        fn K32QueryWorkingSet(h_process: isize, pv: *mut usize, cb: u32) -> i32;
        fn CloseHandle(h_object: isize) -> i32;
    }

    unsafe fn query_handle_private_working_set(handle: isize) -> Option<u64> {
        // PSAPI_WORKING_SET_INFORMATION: buf[0] = NumberOfEntries, buf[1..=count] = PSAPI_WORKING_SET_BLOCK.
        // Bit 8 (0x100) is `Shared`: pages with `(block & 0x100) == 0` are private physical RAM pages,
        // matching Windows Task Manager's "Memory (Active Private Working Set)" without counting shared msedge.dll 6-7x.
        let initial_entries: usize = 16_384;
        let mut buf: Vec<usize> = vec![0usize; initial_entries + 1];
        let mut ok = K32QueryWorkingSet(
            handle,
            buf.as_mut_ptr(),
            (buf.len() * size_of::<usize>()) as u32,
        );
        if ok == 0 {
            let needed = buf[0];
            if needed > initial_entries && needed <= MAX_WORKING_SET_ENTRIES {
                buf.resize(needed + 512, 0);
                ok = K32QueryWorkingSet(
                    handle,
                    buf.as_mut_ptr(),
                    (buf.len() * size_of::<usize>()) as u32,
                );
            }
        }
        if ok == 0 {
            return None;
        }
        let count = buf[0].min(buf.len().saturating_sub(1));
        let mut private_pages: u64 = 0;
        for &block in &buf[1..=count] {
            if (block & 0x100) == 0 {
                private_pages += 1;
            }
        }
        Some(private_pages.saturating_mul(WIN_PAGE_SIZE))
    }

    unsafe fn query_handle_memory(handle: isize) -> Option<(u64, u64, u64)> {
        let mut counters: ProcessMemoryCountersEx = zeroed();
        counters.cb = size_of::<ProcessMemoryCountersEx>() as u32;
        if K32GetProcessMemoryInfo(handle, &mut counters, counters.cb) != 0 {
            let ws = counters.working_set_size as u64;
            let priv_bytes = if counters.private_usage > 0 {
                counters.private_usage as u64
            } else {
                counters.pagefile_usage as u64
            };
            let priv_ws = query_handle_private_working_set(handle)
                .unwrap_or_else(|| ws.min(priv_bytes));
            Some((ws, priv_bytes, priv_ws))
        } else {
            None
        }
    }

    unsafe fn query_pid_memory(pid: u32, root_pid: u32) -> Option<(u64, u64, u64)> {
        if pid == root_pid {
            if let Some(res) = query_handle_memory(GetCurrentProcess()) {
                return Some(res);
            }
        }
        let mut handle = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, 0, pid);
        if handle == 0 {
            handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
        }
        if handle == 0 {
            handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        }
        if handle != 0 {
            let res = query_handle_memory(handle);
            let _ = CloseHandle(handle);
            if res.is_some() {
                return res;
            }
        }
        None
    }

    let mut payload = AppMemoryStatsPayload::default();

    unsafe {
        let mut mem_status: MemoryStatusEx = zeroed();
        mem_status.dw_length = size_of::<MemoryStatusEx>() as u32;
        if GlobalMemoryStatusEx(&mut mem_status) != 0 {
            payload.system_total_bytes = mem_status.ull_total_phys;
            payload.system_available_bytes = mem_status.ull_avail_phys;
        }

        let root_pid = GetCurrentProcessId();
        if let Some((ws, priv_b, priv_ws)) = query_pid_memory(root_pid, root_pid) {
            payload.main_process_bytes = ws;
            payload.private_bytes = priv_b;
            payload.private_working_set_bytes = priv_ws;
        }

        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap != 0 && snap != INVALID_HANDLE_VALUE {
            let mut children_map: HashMap<u32, Vec<u32>> = HashMap::new();
            let mut allowed_pids: HashSet<u32> = HashSet::new();
            let mut entry: ProcessEntry32W = zeroed();
            entry.dw_size = size_of::<ProcessEntry32W>() as u32;
            if Process32FirstW(snap, &mut entry) != 0 {
                loop {
                    if entry.th32_process_id != 0
                        && entry.th32_process_id != entry.th32_parent_process_id
                        && is_marklite_or_webview_exe_name(&entry.sz_exe_file)
                    {
                        allowed_pids.insert(entry.th32_process_id);
                        children_map
                            .entry(entry.th32_parent_process_id)
                            .or_default()
                            .push(entry.th32_process_id);
                    }
                    if Process32NextW(snap, &mut entry) == 0 {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);

            let mut visited: HashSet<u32> = HashSet::new();
            visited.insert(root_pid);
            let mut queue: Vec<u32> = vec![root_pid];
            while let Some(parent) = queue.pop() {
                if let Some(kids) = children_map.get(&parent) {
                    for &kid in kids {
                        if allowed_pids.contains(&kid) && visited.insert(kid) {
                            queue.push(kid);
                            if let Some((ws, priv_b, priv_ws)) = query_pid_memory(kid, root_pid) {
                                payload.webview_process_count =
                                    payload.webview_process_count.saturating_add(1);
                                payload.webview_process_bytes =
                                    payload.webview_process_bytes.saturating_add(ws);
                                payload.private_bytes =
                                    payload.private_bytes.saturating_add(priv_b);
                                payload.private_working_set_bytes =
                                    payload.private_working_set_bytes.saturating_add(priv_ws);
                            }
                        }
                    }
                }
            }
        }
    }

    payload.total_working_set_bytes = payload
        .main_process_bytes
        .saturating_add(payload.webview_process_bytes);
    if payload.private_working_set_bytes == 0 {
        payload.private_working_set_bytes = payload
            .total_working_set_bytes
            .min(payload.private_bytes.max(payload.main_process_bytes));
    }
    payload
}

#[cfg(target_os = "macos")]
fn collect_platform_app_memory_stats() -> AppMemoryStatsPayload {
    use std::collections::{HashMap, HashSet};

    let mut payload = AppMemoryStatsPayload::default();
    let root_pid = std::process::id();

    if let Ok(out) = Command::new("ps")
        .args(["-axo", "pid=,ppid=,rss=,comm="])
        .output()
    {
        let text = String::from_utf8_lossy(&out.stdout);
        let mut rss_by_pid: HashMap<u32, u64> = HashMap::new();
        let mut children_map: HashMap<u32, Vec<u32>> = HashMap::new();
        let mut allowed_pids: HashSet<u32> = HashSet::new();
        for line in text.lines() {
            let mut parts = line.split_whitespace();
            let (Some(pid_s), Some(ppid_s), Some(rss_s)) =
                (parts.next(), parts.next(), parts.next())
            else {
                continue;
            };
            let comm_lower = parts.collect::<Vec<&str>>().join(" ").to_ascii_lowercase();
            if let (Ok(pid), Ok(ppid), Ok(rss_kb)) = (
                pid_s.parse::<u32>(),
                ppid_s.parse::<u32>(),
                rss_s.parse::<u64>(),
            ) {
                rss_by_pid.insert(pid, rss_kb.saturating_mul(1024));
                let is_engine_child = pid == root_pid
                    || comm_lower.contains("webkit")
                    || comm_lower.contains("marklite");
                if pid != ppid && is_engine_child {
                    allowed_pids.insert(pid);
                    children_map.entry(ppid).or_default().push(pid);
                }
            }
        }

        payload.main_process_bytes = rss_by_pid.get(&root_pid).copied().unwrap_or(0);
        let mut visited: HashSet<u32> = HashSet::new();
        visited.insert(root_pid);
        let mut queue: Vec<u32> = vec![root_pid];
        while let Some(parent) = queue.pop() {
            if let Some(kids) = children_map.get(&parent) {
                for &kid in kids {
                    if allowed_pids.contains(&kid) && visited.insert(kid) {
                        queue.push(kid);
                        if let Some(&kid_bytes) = rss_by_pid.get(&kid) {
                            payload.webview_process_count =
                                payload.webview_process_count.saturating_add(1);
                            payload.webview_process_bytes =
                                payload.webview_process_bytes.saturating_add(kid_bytes);
                        }
                    }
                }
            }
        }
    }

    if let Ok(out) = Command::new("sysctl").args(["-n", "hw.memsize"]).output() {
        if let Ok(total) = String::from_utf8_lossy(&out.stdout).trim().parse::<u64>() {
            payload.system_total_bytes = total;
        }
    }

    if let Ok(out) = Command::new("vm_stat").output() {
        let text = String::from_utf8_lossy(&out.stdout);
        let mut page_size: u64 = 4096;
        let mut avail_pages: u64 = 0;
        for line in text.lines() {
            if line.contains("page size of") {
                for tok in line.split_whitespace() {
                    if let Ok(sz) = tok.parse::<u64>() {
                        if sz >= 4096 {
                            page_size = sz;
                            break;
                        }
                    }
                }
            } else if line.starts_with("Pages free:")
                || line.starts_with("Pages inactive:")
                || line.starts_with("Pages speculative:")
            {
                if let Some(val_part) = line.split(':').nth(1) {
                    let digits = val_part.trim().trim_end_matches('.');
                    if let Ok(pages) = digits.parse::<u64>() {
                        avail_pages = avail_pages.saturating_add(pages);
                    }
                }
            }
        }
        if avail_pages > 0 {
            payload.system_available_bytes = avail_pages.saturating_mul(page_size);
        }
    }

    payload.total_working_set_bytes = payload
        .main_process_bytes
        .saturating_add(payload.webview_process_bytes);
    payload.private_working_set_bytes = payload.total_working_set_bytes;
    payload.private_bytes = payload.total_working_set_bytes;
    payload
}

#[cfg(all(not(windows), not(target_os = "macos")))]
fn collect_platform_app_memory_stats() -> AppMemoryStatsPayload {
    let mut payload = AppMemoryStatsPayload::default();

    if let Ok(status_text) = fs::read_to_string("/proc/self/status") {
        for line in status_text.lines() {
            if let Some(rest) = line.strip_prefix("VmRSS:") {
                if let Some(kb_str) = rest.split_whitespace().next() {
                    if let Ok(kb) = kb_str.parse::<u64>() {
                        payload.main_process_bytes = kb.saturating_mul(1024);
                    }
                }
            } else if let Some(rest) = line.strip_prefix("RssAnon:") {
                if let Some(kb_str) = rest.split_whitespace().next() {
                    if let Ok(kb) = kb_str.parse::<u64>() {
                        payload.private_bytes = kb.saturating_mul(1024);
                    }
                }
            }
        }
    }

    if let Ok(rollup_text) = fs::read_to_string("/proc/self/smaps_rollup") {
        for line in rollup_text.lines() {
            if let Some(rest) = line.strip_prefix("Pss:") {
                if let Some(kb_str) = rest.split_whitespace().next() {
                    if let Ok(kb) = kb_str.parse::<u64>() {
                        payload.private_working_set_bytes = kb.saturating_mul(1024);
                    }
                }
            }
        }
    }

    if let Ok(meminfo_text) = fs::read_to_string("/proc/meminfo") {
        for line in meminfo_text.lines() {
            if let Some(rest) = line.strip_prefix("MemTotal:") {
                if let Some(kb_str) = rest.split_whitespace().next() {
                    if let Ok(kb) = kb_str.parse::<u64>() {
                        payload.system_total_bytes = kb.saturating_mul(1024);
                    }
                }
            } else if let Some(rest) = line.strip_prefix("MemAvailable:") {
                if let Some(kb_str) = rest.split_whitespace().next() {
                    if let Ok(kb) = kb_str.parse::<u64>() {
                        payload.system_available_bytes = kb.saturating_mul(1024);
                    }
                }
            }
        }
    }

    payload.total_working_set_bytes = payload
        .main_process_bytes
        .saturating_add(payload.webview_process_bytes);
    if payload.private_bytes == 0 {
        payload.private_bytes = payload.total_working_set_bytes;
    }
    if payload.private_working_set_bytes == 0 {
        payload.private_working_set_bytes = payload.private_bytes;
    }
    payload
}

#[tauri::command]
fn get_app_memory_stats() -> AppMemoryStatsPayload {
    collect_platform_app_memory_stats()
}

#[tauri::command]
fn trim_app_working_set(app: tauri::AppHandle) -> AppMemoryStatsPayload {
    if let Some(ql) = app.get_webview_window(WARM_QUICK_LAUNCHER_LABEL) {
        if !ql.is_visible().unwrap_or(false) {
            let _ = ql.destroy();
        }
    }
    if let Some(warm) = app.get_webview_window(WARM_IMAGE_VIEWER_LABEL) {
        if !warm.is_visible().unwrap_or(false) {
            if let Ok(mut guard) = app.state::<Mutex<StandaloneImageWindows>>().lock() {
                guard.by_label.remove(WARM_IMAGE_VIEWER_LABEL);
            }
            let _ = warm.destroy();
        }
    }
    if let Ok(mut icon_cache) = app.state::<Arc<AppIconCache>>().0.lock() {
        icon_cache.clear();
        icon_cache.shrink_to_fit();
    }
    if let Ok(mut clips) = app.state::<Arc<SystemClipboardState>>().entries.lock() {
        clips.shrink_to_fit();
    }

    #[cfg(windows)]
    {
        trim_windows_process_tree_working_set(false);
        std::thread::sleep(std::time::Duration::from_millis(30));
    }

    collect_platform_app_memory_stats()
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemNetworkInfo {
    hostname: String,
    primary_ipv4: Option<String>,
    addresses: Vec<String>,
    os: String,
    arch: String,
}

#[tauri::command]
fn get_system_network_info() -> SystemNetworkInfo {
    let hostname = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            Command::new("hostname")
                .output()
                .ok()
                .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "localhost".to_string())
        });

    let primary_ipv4 = std::net::UdpSocket::bind("0.0.0.0:0")
        .and_then(|sock| {
            sock.connect("8.8.8.8:80")?;
            sock.local_addr()
        })
        .ok()
        .map(|addr| addr.ip().to_string())
        .filter(|ip| ip != "0.0.0.0" && ip != "127.0.0.1");

    let mut addresses: Vec<String> = Vec::new();
    if let Some(ref primary) = primary_ipv4 {
        addresses.push(primary.clone());
    }

    #[cfg(windows)]
    {
        let mut cmd = Command::new("ipconfig");
        cmd.creation_flags(CREATE_NO_WINDOW);
        if let Ok(out) = cmd.output() {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                if (line.contains("IPv4") || line.contains("IP Address")) && line.contains(':') {
                    if let Some(val) = line.split(':').nth(1) {
                        let ip = val.split('(').next().unwrap_or("").trim().to_string();
                        if !ip.is_empty() && ip != "127.0.0.1" && !addresses.contains(&ip) {
                            addresses.push(ip);
                        }
                    }
                }
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = Command::new("ifconfig").output() {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let t = line.trim();
                if t.starts_with("inet ") {
                    if let Some(ip) = t.split_whitespace().nth(1) {
                        if ip != "127.0.0.1" && !addresses.contains(&ip.to_string()) {
                            addresses.push(ip.to_string());
                        }
                    }
                }
            }
        }
    }

    #[cfg(target_os = "linux")]
    {
        if let Ok(out) = Command::new("ip").args(["-o", "-4", "addr", "show"]).output() {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let parts: Vec<&str> = line.split_whitespace().collect();
                if let Some(inet_pos) = parts.iter().position(|&p| p == "inet") {
                    if let Some(cidr) = parts.get(inet_pos + 1) {
                        let ip = cidr.split('/').next().unwrap_or("").trim();
                        if !ip.is_empty() && ip != "127.0.0.1" && !addresses.contains(&ip.to_string()) {
                            addresses.push(ip.to_string());
                        }
                    }
                }
            }
        }
    }

    if addresses.is_empty() {
        addresses.push("127.0.0.1".to_string());
    }

    SystemNetworkInfo {
        hostname,
        primary_ipv4,
        addresses,
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    }
}

fn is_supported_markdown_path(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    matches!(
        path.extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some(
            "md" | "markdown"
                | "txt"
                | "json"
                | "todo"
                | "diary"
                | "daily"
                | "launch"
                | "yaml"
                | "yml"
                | "toml"
                | "ini"
                | "log"
                | "docx"
                | "xlsx"
                | "csv"
                | "tsv"
                | "epub"
                | "ipa"
                | "apk"
                | "dxf"
                | "har"
                | "pdf"
                | "png"
                | "jpg"
                | "jpeg"
                | "webp"
                | "gif"
                | "bmp"
                | "svg"
                | "svgz"
                | "ico"
                | "avif"
        )
    )
}

fn infer_doc_kind_from_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("docx") => "docx",
        Some("xlsx" | "csv" | "tsv") => "sheet",
        Some("epub") => "epub",
        Some("ipa" | "apk") => "app",
        Some("dxf") => "dxf",
        Some("har") => "har",
        Some("todo") => "todo",
        Some("diary") => "diary",
        Some("daily") => "daily",
        Some("launch") => "launch",
        Some("pdf") => "pdf",
        Some("zip") => "zip",
        Some("png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "svg" | "svgz" | "ico" | "avif") => "image",
        _ => "markdown",
    }
}

fn build_local_file_payload(display_path: String, path: &Path, bytes: Vec<u8>) -> LocalFilePayload {
    let doc_kind = infer_doc_kind_from_path(path);
    let name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("无标题")
        .to_string();
    if doc_kind == "app" {
        return LocalFilePayload {
            path: display_path,
            name,
            content: String::new(),
            doc_kind: Some(doc_kind.to_string()),
            encoding: None,
            base64_data: None,
        };
    }
    if doc_kind == "har" {
        const MAX_DIRECT_HAR_BYTES: usize = 4 * 1024 * 1024;
        if bytes.len() <= MAX_DIRECT_HAR_BYTES {
            let text = strip_utf8_bom(String::from_utf8_lossy(&bytes).into_owned());
            return LocalFilePayload {
                path: display_path,
                name,
                content: text,
                doc_kind: Some("har".to_string()),
                encoding: Some("UTF-8".to_string()),
                base64_data: None,
            };
        }
        return LocalFilePayload {
            path: display_path,
            name,
            content: String::new(),
            doc_kind: Some("har".to_string()),
            encoding: Some("RAW_BYTES".to_string()),
            base64_data: Some(encode_base64(&bytes)),
        };
    }
    if doc_kind == "image" && bytes.is_empty() {
        return LocalFilePayload {
            path: display_path,
            name,
            content: String::new(),
            doc_kind: Some("image".to_string()),
            encoding: None,
            base64_data: None,
        };
    }
    if matches!(doc_kind, "docx" | "pdf" | "image" | "epub" | "dxf" | "sheet" | "zip") {
        return LocalFilePayload {
            path: display_path,
            name,
            content: String::new(),
            doc_kind: Some(doc_kind.to_string()),
            encoding: None,
            base64_data: Some(encode_base64(&bytes)),
        };
    }

    // Text / Markdown / Structured Config / Log:
    // Decode clean UTF-8 / UTF-8 BOM directly when <= 1.5MB; otherwise pass RAW_BYTES
    // so the frontend encoding detector decodes GB18030 / UTF-16 and applies large-log truncation.
    const MAX_DIRECT_TEXT_BYTES: usize = 1_536_000;
    if bytes.len() <= MAX_DIRECT_TEXT_BYTES {
        if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
            if let Ok(s) = std::str::from_utf8(&bytes[3..]) {
                return LocalFilePayload {
                    path: display_path,
                    name,
                    content: s.to_string(),
                    doc_kind: Some("markdown".to_string()),
                    encoding: Some("UTF-8 BOM".to_string()),
                    base64_data: None,
                };
            }
        } else if !bytes.starts_with(&[0xFF, 0xFE]) && !bytes.starts_with(&[0xFE, 0xFF]) {
            if let Ok(s) = std::str::from_utf8(&bytes) {
                return LocalFilePayload {
                    path: display_path,
                    name,
                    content: s.to_string(),
                    doc_kind: Some("markdown".to_string()),
                    encoding: Some("UTF-8".to_string()),
                    base64_data: None,
                };
            }
        }
    }

    LocalFilePayload {
        path: display_path,
        name,
        content: String::new(),
        doc_kind: Some("markdown".to_string()),
        encoding: Some("RAW_BYTES".to_string()),
        base64_data: Some(encode_base64(&bytes)),
    }
}

fn read_markdown_payload(path: &Path) -> Option<LocalFilePayload> {
    let canonical = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    // Strip Windows UNC verbatim prefix `\\?\` for clean display paths
    let display_path = clean_display_path(&canonical);
    let bytes = read_bytes_for_doc(&canonical).ok()?;
    Some(build_local_file_payload(display_path, &canonical, bytes))
}

fn collect_paths_from_args(args: &[String], cwd: Option<&str>) -> (Vec<String>, Vec<LocalFilePayload>) {
    let mut image_paths = Vec::new();
    let mut seen_images = Vec::<String>::new();
    let mut other_files = Vec::new();
    for raw in args.iter().skip(1) {
        let trimmed = raw.trim().trim_matches('"');
        if trimmed.is_empty() || trimmed.starts_with('-') {
            continue;
        }
        let candidate = {
            let p = Path::new(trimmed);
            if p.is_absolute() {
                p.to_path_buf()
            } else if let Some(base) = cwd {
                Path::new(base).join(p)
            } else {
                p.to_path_buf()
            }
        };
        if !is_supported_markdown_path(&candidate) {
            continue;
        }
        if is_supported_image_path(&candidate) {
            let canonical = fs::canonicalize(&candidate).unwrap_or(candidate);
            let display = clean_display_path(&canonical);
            let key = normalize_path_key(&display);
            if !seen_images.contains(&key) {
                seen_images.push(key);
                image_paths.push(display);
            }
        } else if let Some(payload) = read_markdown_payload(&candidate) {
            other_files.push(payload);
        }
    }
    (image_paths, other_files)
}

fn collect_dirs_from_args(args: &[String], cwd: Option<&str>) -> Vec<String> {
    let mut dirs = Vec::new();
    let mut seen = Vec::<String>::new();
    for raw in args.iter().skip(1) {
        let trimmed = raw.trim().trim_matches('"');
        if trimmed.is_empty() || trimmed.starts_with('-') {
            continue;
        }
        let candidate = {
            let p = Path::new(trimmed);
            if p.is_absolute() {
                p.to_path_buf()
            } else if let Some(base) = cwd {
                Path::new(base).join(p)
            } else {
                p.to_path_buf()
            }
        };
        if !candidate.is_dir() {
            continue;
        }
        let canonical = fs::canonicalize(&candidate).unwrap_or(candidate);
        let display = clean_display_path(&canonical);
        let key = normalize_path_key(&display);
        if !seen.contains(&key) {
            seen.push(key);
            dirs.push(display);
        }
    }
    dirs
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedImageResult {
    file_path: String,
    markdown_src: String,
}

fn strip_utf8_bom(text: String) -> String {
    text.strip_prefix('\u{FEFF}')
        .map(|s| s.to_string())
        .unwrap_or(text)
}

fn sanitize_file_name(raw: &str, fallback: &str) -> String {
    let base = Path::new(raw)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(fallback)
        .trim();
    if base.is_empty() {
        fallback.to_string()
    } else {
        base.chars()
            .map(|c| match c {
                '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
                _ => c,
            })
            .collect()
    }
}

fn normalize_slashes(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/")
}

fn clean_lexical_path(path: &Path) -> PathBuf {
    let mut stack: Vec<Component<'_>> = Vec::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                if let Some(last) = stack.last() {
                    if matches!(last, Component::Normal(_)) {
                        stack.pop();
                        continue;
                    }
                }
                stack.push(comp);
            }
            _ => stack.push(comp),
        }
    }
    stack.iter().collect()
}

fn decode_percent_encoding(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let clean = input.trim();
    let b64 = match clean.find(";base64,") {
        Some(idx) => &clean[idx + 8..],
        None => clean,
    };

    let mut out = Vec::with_capacity(b64.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;

    for byte in b64.bytes() {
        if byte.is_ascii_whitespace() {
            continue;
        }
        if byte == b'=' {
            break;
        }
        let val = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            _ => return Err("无效的 Base64 图片数据".to_string()),
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Ok(out)
}

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;

        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((n >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(n & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn mime_for_image_ext(ext: &str) -> Option<&'static str> {
    match ext.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "bmp" => Some("image/bmp"),
        "ico" => Some("image/x-icon"),
        "avif" => Some("image/avif"),
        "svg" | "svgz" => Some("image/svg+xml"),
        _ => None,
    }
}

#[tauri::command]
async fn pick_open_markdown_file(
    app: tauri::AppHandle,
) -> Result<Option<LocalFilePayload>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app
            .dialog()
            .file()
            .set_title("打开文件（Markdown / 工作日报 / 项目启动台 / 待办卡片 / 日记本 / CAD 图纸 / Word / 表格 / EPUB / IPA / APK / PDF / 配置与日志 / 图片）")
            .add_filter(
                "全部支持文件",
                &[
                    "md", "markdown", "txt", "json", "har", "todo", "diary", "daily", "launch", "dxf", "yaml", "yml", "toml", "ini", "log",
                    "docx", "xlsx", "csv", "tsv", "epub", "ipa", "apk", "pdf", "zip", "png",
                    "jpg", "jpeg", "webp", "gif", "bmp", "svg", "svgz", "ico", "avif",
                ],
            )
            .add_filter("工作日报 (.daily)", &["daily"])
            .add_filter("项目启动台 (.launch)", &["launch"])
            .add_filter("HAR 网络抓包 (.har)", &["har"])
            .add_filter("CAD 工程图纸 (.dxf)", &["dxf"])
            .add_filter("待办卡片 (.todo)", &["todo"])
            .add_filter("日记本 (.diary)", &["diary"])
            .add_filter(
                "Markdown 与配置文本",
                &["md", "markdown", "txt", "json", "yaml", "yml", "toml", "ini", "log"],
            )
            .add_filter("移动安装包 (.ipa / .apk)", &["ipa", "apk"])
            .add_filter("轻量表格 (.xlsx / .csv / .tsv)", &["xlsx", "csv", "tsv"])
            .add_filter("EPUB 电子书 (.epub)", &["epub"])
            .add_filter("Word 文档 (.docx)", &["docx"])
            .add_filter("PDF 文档 (只读)", &["pdf"])
            .add_filter("知识库便携包 (.zip)", &["zip"])
            .add_filter(
                "图片文件",
                &["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "svgz", "ico", "avif"],
            );
        if let Ok(doc_dir) = app.path().document_dir() {
            if doc_dir.is_dir() {
                builder = builder.set_directory(doc_dir);
            }
        }
        let Some(picked) = builder.blocking_pick_file() else {
            return Ok(None);
        };
        let path = picked.into_path().map_err(|e| e.to_string())?;
        let bytes = read_bytes_for_doc(&path).map_err(|e| format!("读取文件失败: {e}"))?;
        let display_path = clean_display_path(&path);
        Ok(Some(build_local_file_payload(display_path, &path, bytes)))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_save_markdown_file(
    app: tauri::AppHandle,
    default_name: String,
    default_dir: Option<String>,
    content: String,
) -> Result<Option<LocalFilePayload>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut safe_name = sanitize_file_name(&default_name, "新文稿.md");
        let lower = safe_name.to_ascii_lowercase();
        let has_known_text_ext = [
            ".md", ".markdown", ".txt", ".json", ".yaml", ".yml", ".toml", ".ini", ".log",
        ]
        .iter()
        .any(|ext| lower.ends_with(ext));
        if !has_known_text_ext {
            safe_name.push_str(".md");
        }

        let mut builder = app
            .dialog()
            .file()
            .set_title("保存文稿文件")
            .set_file_name(&safe_name)
            .add_filter(
                "Markdown 与文本文件",
                &["md", "markdown", "txt", "json", "yaml", "yml", "toml", "ini", "log"],
            );

        let mut dir_applied = false;
        if let Some(ref dir_str) = default_dir {
            let trimmed = dir_str.trim();
            if !trimmed.is_empty() {
                let p = Path::new(trimmed);
                let target = if p.is_file() {
                    p.parent().unwrap_or(p)
                } else {
                    p
                };
                if target.is_dir() {
                    builder = builder.set_directory(target);
                    dir_applied = true;
                }
            }
        }
        if !dir_applied {
            if let Ok(doc_dir) = app.path().document_dir() {
                if doc_dir.is_dir() {
                    builder = builder.set_directory(doc_dir);
                }
            }
        }

        let Some(picked) = builder.blocking_save_file() else {
            return Ok(None);
        };
        let path = picked.into_path().map_err(|e| e.to_string())?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
        }
        fs::write(&path, content.as_bytes()).map_err(|e| format!("保存文件失败: {e}"))?;
        let name = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("无标题")
            .to_string();
        Ok(Some(LocalFilePayload {
            path: clean_display_path(&path),
            name,
            content,
            doc_kind: Some("markdown".to_string()),
            encoding: Some("UTF-8".to_string()),
            base64_data: None,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_save_docx_file(
    app: tauri::AppHandle,
    default_name: String,
    default_dir: Option<String>,
    base64_data: String,
) -> Result<Option<LocalFilePayload>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut safe_name = sanitize_file_name(&default_name, "新文档.docx");
        if !safe_name.to_ascii_lowercase().ends_with(".docx") {
            safe_name.push_str(".docx");
        }
        let bytes = decode_base64(&base64_data)?;

        let mut builder = app
            .dialog()
            .file()
            .set_title("保存 Word 文档 (.docx)")
            .set_file_name(&safe_name)
            .add_filter("Word 文档", &["docx"]);

        let mut dir_applied = false;
        if let Some(ref dir_str) = default_dir {
            let trimmed = dir_str.trim();
            if !trimmed.is_empty() {
                let p = Path::new(trimmed);
                let target = if p.is_file() { p.parent().unwrap_or(p) } else { p };
                if target.is_dir() {
                    builder = builder.set_directory(target);
                    dir_applied = true;
                }
            }
        }
        if !dir_applied {
            if let Ok(doc_dir) = app.path().document_dir() {
                if doc_dir.is_dir() {
                    builder = builder.set_directory(doc_dir);
                }
            }
        }

        let Some(picked) = builder.blocking_save_file() else {
            return Ok(None);
        };
        let path = picked.into_path().map_err(|e| e.to_string())?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
        }
        fs::write(&path, &bytes).map_err(|e| format!("保存 Word 文档失败: {e}"))?;
        let name = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("无标题")
            .to_string();
        Ok(Some(LocalFilePayload {
            path: clean_display_path(&path),
            name,
            content: String::new(),
            doc_kind: Some("docx".to_string()),
            encoding: None,
            base64_data: None,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_save_binary_file(
    app: tauri::AppHandle,
    default_name: String,
    default_dir: Option<String>,
    ext: String,
    description: String,
    base64_data: String,
) -> Result<Option<LocalFilePayload>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_ext = ext
            .trim()
            .trim_start_matches('.')
            .to_ascii_lowercase();
        let final_ext = if clean_ext.is_empty() {
            "bin".to_string()
        } else {
            clean_ext
        };
        let mut safe_name = sanitize_file_name(&default_name, &format!("新文件.{final_ext}"));
        let suffix = format!(".{final_ext}");
        if !safe_name.to_ascii_lowercase().ends_with(&suffix) {
            safe_name.push_str(&suffix);
        }
        let bytes = decode_base64(&base64_data)?;
        let filter_label = if description.trim().is_empty() {
            format!("{} 文件", final_ext.to_ascii_uppercase())
        } else {
            description.trim().to_string()
        };

        let mut builder = app
            .dialog()
            .file()
            .set_title(&format!("保存 {filter_label}"))
            .set_file_name(&safe_name)
            .add_filter(&filter_label, &[final_ext.as_str()]);

        let mut dir_applied = false;
        if let Some(ref dir_str) = default_dir {
            let trimmed = dir_str.trim();
            if !trimmed.is_empty() {
                let p = Path::new(trimmed);
                let target = if p.is_file() { p.parent().unwrap_or(p) } else { p };
                if target.is_dir() {
                    builder = builder.set_directory(target);
                    dir_applied = true;
                }
            }
        }
        if !dir_applied {
            if let Ok(doc_dir) = app.path().document_dir() {
                if doc_dir.is_dir() {
                    builder = builder.set_directory(doc_dir);
                }
            }
        }

        let Some(picked) = builder.blocking_save_file() else {
            return Ok(None);
        };
        let path = picked.into_path().map_err(|e| e.to_string())?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
        }
        fs::write(&path, &bytes).map_err(|e| format!("保存文件失败: {e}"))?;
        let name = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("无标题")
            .to_string();
        let doc_kind = infer_doc_kind_from_path(&path).to_string();
        Ok(Some(LocalFilePayload {
            path: clean_display_path(&path),
            name,
            content: String::new(),
            doc_kind: Some(doc_kind),
            encoding: None,
            base64_data: None,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn write_local_binary_file(path: String, base64_data: String) -> Result<(), String> {
    let bytes = decode_base64(&base64_data)?;
    let target = PathBuf::from(path.trim());
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
    }
    fs::write(&target, &bytes).map_err(|e| format!("写入文件失败: {e}"))
}

#[tauri::command]
fn read_local_binary_file(path: String) -> Result<String, String> {
    let bytes = fs::read(path.trim()).map_err(|e| format!("读取文件失败: {e}"))?;
    Ok(encode_base64(&bytes))
}

#[tauri::command]
async fn read_local_binary_raw(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = fs::read(path.trim()).map_err(|e| format!("读取文件失败: {e}"))?;
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_local_file_size(path: String) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let meta = fs::metadata(path.trim()).map_err(|e| format!("读取文件信息失败: {e}"))?;
        if !meta.is_file() {
            return Err("目标路径不是有效文件".to_string());
        }
        Ok(meta.len())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_local_file_range(
    path: String,
    offset: u64,
    length: u64,
) -> Result<tauri::ipc::Response, String> {
    const MAX_RANGE_READ_BYTES: u64 = 64 * 1024 * 1024;
    tauri::async_runtime::spawn_blocking(move || {
        let mut file = fs::File::open(path.trim()).map_err(|e| format!("打开文件失败: {e}"))?;
        let file_len = file
            .metadata()
            .map_err(|e| format!("读取文件信息失败: {e}"))?
            .len();
        if offset >= file_len || length == 0 {
            return Ok(tauri::ipc::Response::new(Vec::new()));
        }
        let capped = length.min(MAX_RANGE_READ_BYTES).min(file_len - offset);
        file.seek(SeekFrom::Start(offset))
            .map_err(|e| format!("定位文件偏移失败: {e}"))?;
        let mut buf = Vec::with_capacity(capped as usize);
        file.take(capped)
            .read_to_end(&mut buf)
            .map_err(|e| format!("读取文件区间失败: {e}"))?;
        Ok(tauri::ipc::Response::new(buf))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn write_local_text_file(path: String, content: String) -> Result<(), String> {
    let target = PathBuf::from(path.trim());
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
    }
    fs::write(&target, content.as_bytes()).map_err(|e| format!("写入文件失败: {e}"))
}

#[tauri::command]
fn read_local_text_file(path: String) -> Result<String, String> {
    let file = fs::File::open(path.trim()).map_err(|e| format!("读取文件失败: {e}"))?;
    let mut bytes = Vec::new();
    file.take(MAX_TEXT_STREAM_BYTES)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("读取文件失败: {e}"))?;
    Ok(strip_utf8_bom(String::from_utf8_lossy(&bytes).into_owned()))
}

#[tauri::command]
async fn pick_image_directory(
    app: tauri::AppHandle,
    default_dir: Option<String>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file().set_title("选择图片专用保存目录");
        if let Some(ref d) = default_dir {
            let p = Path::new(d.trim());
            if p.is_dir() {
                builder = builder.set_directory(p);
            }
        }
        let Some(folder) = builder.blocking_pick_folder() else {
            return Ok(None);
        };
        let path = folder.into_path().map_err(|e| e.to_string())?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_workspace_markdown_dir(
    app: tauri::AppHandle,
) -> Result<Option<WorkspaceDirResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file().set_title("打开 Markdown 文件夹工作区");
        if let Ok(doc_dir) = app.path().document_dir() {
            if doc_dir.is_dir() {
                builder = builder.set_directory(doc_dir);
            }
        }
        let Some(folder) = builder.blocking_pick_folder() else {
            return Ok(None);
        };
        let path = folder.into_path().map_err(|e| e.to_string())?;
        let folder_name = path
            .file_name()
            .and_then(|s| s.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("工作区")
            .to_string();
        let mut file_count = 0usize;
        let entries = scan_workspace_dir(&path, "", 0, &mut file_count);
        let root_path = clean_display_path(&path);
        Ok(Some(WorkspaceDirResult {
            folder_name,
            root_path,
            entries,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn refresh_workspace_markdown_dir(dir_path: String) -> Result<WorkspaceDirResult, String> {
    let path = PathBuf::from(dir_path.trim());
    if !path.is_dir() {
        return Err("文件夹不存在或已移动".to_string());
    }
    let folder_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("工作区")
        .to_string();
    let mut file_count = 0usize;
    let entries = scan_workspace_dir(&path, "", 0, &mut file_count);
    Ok(WorkspaceDirResult {
        folder_name,
        root_path: clean_display_path(&path),
        entries,
    })
}

fn accumulate_dir_fingerprint(
    dir: &Path,
    depth: usize,
    file_count: &mut u64,
    total_bytes: &mut u64,
    max_mtime_ms: &mut u128,
) {
    if depth > MAX_WORKSPACE_DEPTH || *file_count > MAX_WORKSPACE_FILES as u64 {
        return;
    }
    let Ok(read_dir) = fs::read_dir(dir) else {
        return;
    };
    for entry in read_dir.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            if matches!(name.as_str(), "node_modules" | "dist" | "build" | "target") {
                continue;
            }
            accumulate_dir_fingerprint(
                &path,
                depth + 1,
                file_count,
                total_bytes,
                max_mtime_ms,
            );
        } else if is_supported_markdown_path(&path) {
            *file_count += 1;
            if let Ok(meta) = entry.metadata() {
                *total_bytes = total_bytes.saturating_add(meta.len());
                if let Ok(modified) = meta.modified() {
                    if let Ok(dur) = modified.duration_since(UNIX_EPOCH) {
                        let ms = dur.as_millis();
                        if ms > *max_mtime_ms {
                            *max_mtime_ms = ms;
                        }
                    }
                }
            }
        }
    }
}

#[tauri::command]
fn get_workspace_dir_fingerprint(dir_path: String) -> Result<String, String> {
    let path = PathBuf::from(dir_path.trim());
    if !path.is_dir() {
        return Err("文件夹不存在或已移动".to_string());
    }
    let mut file_count = 0u64;
    let mut total_bytes = 0u64;
    let mut max_mtime_ms = 0u128;
    accumulate_dir_fingerprint(
        &path,
        0,
        &mut file_count,
        &mut total_bytes,
        &mut max_mtime_ms,
    );
    Ok(format!("{file_count}:{total_bytes}:{max_mtime_ms}"))
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceSearchHit {
    file_path: String,
    file_name: String,
    relative_path: String,
    line: usize,
    col_start: usize,
    col_end: usize,
    line_text: String,
}

fn is_searchable_text_path(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    matches!(
        path.extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase())
            .as_deref(),
        Some(
            "md" | "markdown"
                | "txt"
                | "todo"
                | "diary"
                | "daily"
                | "launch"
                | "json"
                | "yaml"
                | "yml"
                | "toml"
                | "ini"
                | "log"
                | "csv"
                | "tsv"
        )
    )
}

fn collect_workspace_search_hits(
    root: &Path,
    dir: &Path,
    query_cmp: &str,
    query_char_len: usize,
    case_sensitive: bool,
    depth: usize,
    scanned_files: &mut usize,
    hits: &mut Vec<WorkspaceSearchHit>,
) {
    if depth > 5 || *scanned_files >= 600 || hits.len() >= 120 {
        return;
    }
    let Ok(read_dir) = fs::read_dir(dir) else {
        return;
    };
    for entry in read_dir.flatten() {
        if *scanned_files >= 600 || hits.len() >= 120 {
            break;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            if matches!(
                name.as_str(),
                "node_modules" | "dist" | "build" | "target"
            ) {
                continue;
            }
            collect_workspace_search_hits(
                root,
                &path,
                query_cmp,
                query_char_len,
                case_sensitive,
                depth + 1,
                scanned_files,
                hits,
            );
        } else if is_searchable_text_path(&path) {
            if let Ok(meta) = fs::metadata(&path) {
                if meta.len() > 2 * 1024 * 1024 {
                    continue;
                }
            }
            *scanned_files += 1;
            let Ok(bytes) = fs::read(&path) else {
                continue;
            };
            let text = strip_utf8_bom(String::from_utf8_lossy(&bytes).into_owned());
            let rel = path
                .strip_prefix(root)
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|_| name.clone());
            let full = clean_display_path(&path);
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(&name)
                .to_string();

            let mut file_hits = 0usize;
            for (idx, raw_line) in text.lines().enumerate() {
                if file_hits >= 15 || hits.len() >= 120 {
                    break;
                }
                let cmp_line = if case_sensitive {
                    raw_line.to_string()
                } else {
                    raw_line.to_lowercase()
                };
                if let Some(byte_pos) = cmp_line.find(query_cmp) {
                    let col_start = cmp_line[..byte_pos].chars().count();
                    let col_end = col_start + query_char_len;
                    let preview: String = raw_line.chars().take(240).collect();
                    hits.push(WorkspaceSearchHit {
                        file_path: full.clone(),
                        file_name: stem.clone(),
                        relative_path: rel.clone(),
                        line: idx + 1,
                        col_start,
                        col_end,
                        line_text: preview,
                    });
                    file_hits += 1;
                }
            }
        }
    }
}

#[tauri::command]
fn search_workspace_files(
    root_dirs: Vec<String>,
    query: String,
    case_sensitive: bool,
) -> Result<Vec<WorkspaceSearchHit>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let query_cmp = if case_sensitive {
        trimmed.to_string()
    } else {
        trimmed.to_lowercase()
    };
    let query_char_len = trimmed.chars().count();
    let mut hits = Vec::new();
    let mut scanned_files = 0usize;

    for raw_dir in root_dirs {
        let dir = PathBuf::from(raw_dir.trim());
        if !dir.is_dir() {
            continue;
        }
        collect_workspace_search_hits(
            &dir,
            &dir,
            &query_cmp,
            query_char_len,
            case_sensitive,
            0,
            &mut scanned_files,
            &mut hits,
        );
        if hits.len() >= 120 {
            break;
        }
    }
    Ok(hits)
}

/* ============================================================================
 * Compact Low-Memory Full-Disk File Index & Content Search (Everything-style)
 * ============================================================================ */

const MAX_DISK_INDEX_FILES: usize = 350_000;
const MAX_DISK_INDEX_DEPTH: usize = 20;
const MAX_DISK_CONTENT_FILE_BYTES: u64 = 1024 * 1024;
const MAX_DISK_CONTENT_SCANNED_FILES: usize = 4_000;

struct DiskIndexEntry {
    dir_id: u32,
    name: Box<str>,
    name_lower: Box<str>,
    ext_lower: Box<str>,
    size: u64,
    modified: u64,
}

#[derive(Default)]
struct DiskIndexSnapshot {
    dirs: Vec<Box<str>>,
    dirs_lower: Vec<Box<str>>,
    entries: Vec<DiskIndexEntry>,
    approx_memory_bytes: usize,
    duration_ms: u64,
    roots: Vec<String>,
    include_all_files: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DiskIndexStatusPayload {
    state: String,
    indexed_files: usize,
    indexed_dirs: usize,
    approx_memory_bytes: usize,
    duration_ms: u64,
    roots: Vec<String>,
    include_all_files: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DiskFileSearchHitPayload {
    file_path: String,
    file_name: String,
    dir_path: String,
    ext: String,
    size: u64,
    modified: u64,
    score: i32,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DiskContentSearchHitPayload {
    file_path: String,
    file_name: String,
    dir_path: String,
    line: usize,
    col_start: usize,
    col_end: usize,
    line_text: String,
    source: String,
}

struct DiskFileIndexState {
    snapshot: RwLock<DiskIndexSnapshot>,
    state_label: Mutex<String>,
    last_error: Mutex<Option<String>>,
    scan_generation: AtomicU64,
    content_search_generation: AtomicU64,
    live_scanned_files: AtomicUsize,
    live_scanned_dirs: AtomicUsize,
}

impl DiskFileIndexState {
    fn new() -> Self {
        Self {
            snapshot: RwLock::new(DiskIndexSnapshot::default()),
            state_label: Mutex::new("idle".to_string()),
            last_error: Mutex::new(None),
            scan_generation: AtomicU64::new(0),
            content_search_generation: AtomicU64::new(0),
            live_scanned_files: AtomicUsize::new(0),
            live_scanned_dirs: AtomicUsize::new(0),
        }
    }
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn GetDriveTypeW(lp_root_path_name: *const u16) -> u32;
}

#[cfg(windows)]
fn discover_fixed_local_drives() -> Vec<PathBuf> {
    const DRIVE_FIXED: u32 = 3;
    let mut drives = Vec::new();
    for letter in b'A'..=b'Z' {
        let root_str = format!("{}:\\", letter as char);
        let wide: Vec<u16> = root_str.encode_utf16().chain(std::iter::once(0)).collect();
        let dtype = unsafe { GetDriveTypeW(wide.as_ptr()) };
        if dtype == DRIVE_FIXED {
            let p = PathBuf::from(&root_str);
            if p.is_dir() {
                drives.push(p);
            }
        }
    }
    drives
}

fn resolve_user_home_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        if let Ok(p) = std::env::var("USERPROFILE") {
            let pb = PathBuf::from(p);
            if pb.is_dir() {
                return Some(pb);
            }
        }
    }
    #[cfg(not(windows))]
    {
        if let Ok(p) = std::env::var("HOME") {
            let pb = PathBuf::from(p);
            if pb.is_dir() {
                return Some(pb);
            }
        }
    }
    None
}

fn resolve_disk_index_roots(scope: &str, custom_dirs: &[String]) -> Vec<PathBuf> {
    match scope {
        "custom" => custom_dirs
            .iter()
            .map(|d| PathBuf::from(d.trim()))
            .filter(|p| p.is_dir())
            .collect(),
        "user-home" => resolve_user_home_dir().into_iter().collect(),
        _ => {
            #[cfg(windows)]
            {
                let drives = discover_fixed_local_drives();
                if !drives.is_empty() {
                    return drives;
                }
                resolve_user_home_dir().into_iter().collect()
            }
            #[cfg(not(windows))]
            {
                let mut roots = Vec::new();
                if let Some(home) = resolve_user_home_dir() {
                    roots.push(home);
                }
                let root_slash = PathBuf::from("/");
                if roots.is_empty() && root_slash.is_dir() {
                    roots.push(root_slash);
                }
                roots
            }
        }
    }
}

fn should_skip_index_dir_name(name_lower: &str) -> bool {
    if name_lower.starts_with('.') {
        return true;
    }
    matches!(
        name_lower,
        "windows"
            | "program files"
            | "program files (x86)"
            | "programdata"
            | "$recycle.bin"
            | "system volume information"
            | "recovery"
            | "perflogs"
            | "msocache"
            | "appdata"
            | "config.msi"
            | "$windows.~bt"
            | "$windows.~ws"
            | "winsxs"
            | "node_modules"
            | "target"
            | "dist"
            | "build"
            | "__pycache__"
            | "venv"
            | "pods"
            | "deriveddata"
            | "library"
            | "system"
            | "applications"
            | "proc"
            | "sys"
            | "dev"
            | "run"
            | "tmp"
            | "var"
            | "usr"
            | "bin"
            | "sbin"
            | "lib"
            | "lib64"
            | "snap"
            | "boot"
            | "etc"
    )
}

fn is_disk_index_supported_ext(ext_lower: &str) -> bool {
    matches!(
        ext_lower,
        "md" | "markdown"
            | "txt"
            | "todo"
            | "diary"
            | "daily"
            | "launch"
            | "docx"
            | "xlsx"
            | "csv"
            | "tsv"
            | "epub"
            | "pdf"
            | "json"
            | "yaml"
            | "yml"
            | "toml"
            | "ini"
            | "log"
            | "apk"
            | "ipa"
            | "dxf"
            | "png"
            | "jpg"
            | "jpeg"
            | "webp"
            | "gif"
            | "svg"
            | "svgz"
            | "bmp"
            | "ico"
            | "avif"
    )
}

fn is_disk_content_searchable_ext(ext_lower: &str) -> bool {
    matches!(
        ext_lower,
        "md" | "markdown"
            | "txt"
            | "todo"
            | "diary"
            | "daily"
            | "launch"
            | "json"
            | "yaml"
            | "yml"
            | "toml"
            | "ini"
            | "log"
            | "csv"
            | "tsv"
    )
}

struct RootScanOutput {
    dirs: Vec<Box<str>>,
    dirs_lower: Vec<Box<str>>,
    entries: Vec<DiskIndexEntry>,
}

fn scan_single_root_into_chunk(
    root: &Path,
    include_all_files: bool,
    gen_id: u64,
    state: &DiskFileIndexState,
    file_budget: usize,
) -> RootScanOutput {
    let mut out = RootScanOutput {
        dirs: Vec::with_capacity(512),
        dirs_lower: Vec::with_capacity(512),
        entries: Vec::with_capacity(2048),
    };
    let mut stack: Vec<(PathBuf, usize)> = vec![(root.to_path_buf(), 0)];
    let mut local_files = 0usize;
    let mut local_dirs = 0usize;

    while let Some((dir, depth)) = stack.pop() {
        if state.scan_generation.load(Ordering::Relaxed) != gen_id {
            break;
        }
        if depth > MAX_DISK_INDEX_DEPTH || out.entries.len() >= file_budget {
            continue;
        }
        let Ok(read_dir) = fs::read_dir(&dir) else {
            continue;
        };

        let mut dir_id_opt: Option<u32> = None;
        let mut child_dirs: Vec<PathBuf> = Vec::new();

        for entry_res in read_dir {
            if out.entries.len() >= file_budget {
                break;
            }
            let Ok(entry) = entry_res else {
                continue;
            };
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_symlink() {
                continue;
            }
            let raw_name = entry.file_name();
            let name_str = raw_name.to_string_lossy();
            if name_str.is_empty() {
                continue;
            }
            let name_lower = name_str.to_lowercase();

            if ft.is_dir() {
                if depth < MAX_DISK_INDEX_DEPTH && !should_skip_index_dir_name(&name_lower) {
                    child_dirs.push(entry.path());
                }
                continue;
            }
            if !ft.is_file() {
                continue;
            }

            let ext_lower = name_lower
                .rsplit_once('.')
                .map(|(_, e)| e)
                .unwrap_or("");
            if !include_all_files && !is_disk_index_supported_ext(ext_lower) {
                continue;
            }

            let dir_id = match dir_id_opt {
                Some(id) => id,
                None => {
                    let clean_dir = clean_display_path(&dir);
                    let dir_lower = clean_dir.replace('\\', "/").to_lowercase();
                    let id = out.dirs.len() as u32;
                    out.dirs.push(clean_dir.into_boxed_str());
                    out.dirs_lower.push(dir_lower.into_boxed_str());
                    dir_id_opt = Some(id);
                    local_dirs += 1;
                    if local_dirs % 64 == 0 {
                        state.live_scanned_dirs.fetch_add(64, Ordering::Relaxed);
                    }
                    id
                }
            };

            let (size, modified) = match entry.metadata() {
                Ok(meta) => {
                    let m = meta
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_secs())
                        .unwrap_or(0);
                    (meta.len(), m)
                }
                Err(_) => (0, 0),
            };

            let ext_boxed = ext_lower.to_string().into_boxed_str();
            out.entries.push(DiskIndexEntry {
                dir_id,
                name: name_str.into_owned().into_boxed_str(),
                name_lower: name_lower.into_boxed_str(),
                ext_lower: ext_boxed,
                size,
                modified,
            });
            local_files += 1;
            if local_files % 128 == 0 {
                state.live_scanned_files.fetch_add(128, Ordering::Relaxed);
            }
        }

        for child in child_dirs {
            stack.push((child, depth + 1));
        }
    }

    let rem_f = local_files % 128;
    if rem_f > 0 {
        state.live_scanned_files.fetch_add(rem_f, Ordering::Relaxed);
    }
    let rem_d = local_dirs % 64;
    if rem_d > 0 {
        state.live_scanned_dirs.fetch_add(rem_d, Ordering::Relaxed);
    }

    out
}

fn estimate_snapshot_memory(snap: &DiskIndexSnapshot) -> usize {
    let mut bytes = std::mem::size_of::<DiskIndexSnapshot>();
    bytes += snap.dirs.capacity() * std::mem::size_of::<Box<str>>();
    bytes += snap.dirs_lower.capacity() * std::mem::size_of::<Box<str>>();
    bytes += snap.entries.capacity() * std::mem::size_of::<DiskIndexEntry>();
    for d in &snap.dirs {
        bytes += d.len();
    }
    for d in &snap.dirs_lower {
        bytes += d.len();
    }
    for e in &snap.entries {
        bytes += e.name.len() + e.name_lower.len() + e.ext_lower.len();
    }
    bytes
}

fn join_indexed_path(dir_path: &str, file_name: &str) -> String {
    if dir_path.ends_with('\\') || dir_path.ends_with('/') {
        format!("{dir_path}{file_name}")
    } else if dir_path.contains('\\') {
        format!("{dir_path}\\{file_name}")
    } else {
        format!("{dir_path}/{file_name}")
    }
}

#[tauri::command]
fn start_disk_index(
    state: tauri::State<'_, Arc<DiskFileIndexState>>,
    scope: String,
    custom_dirs: Vec<String>,
    include_all_files: bool,
) -> Result<DiskIndexStatusPayload, String> {
    let index_state = Arc::clone(state.inner());
    let gen_id = index_state.scan_generation.fetch_add(1, Ordering::SeqCst) + 1;
    let roots = resolve_disk_index_roots(scope.trim(), &custom_dirs);
    let root_labels: Vec<String> = roots.iter().map(|p| clean_display_path(p)).collect();

    index_state.live_scanned_files.store(0, Ordering::Relaxed);
    index_state.live_scanned_dirs.store(0, Ordering::Relaxed);
    if let Ok(mut lbl) = index_state.state_label.lock() {
        *lbl = "scanning".to_string();
    }
    if let Ok(mut err) = index_state.last_error.lock() {
        *err = None;
    }

    let bg_state = Arc::clone(&index_state);
    let bg_root_labels = root_labels.clone();
    std::thread::spawn(move || {
        let started = Instant::now();
        if roots.is_empty() {
            if let Ok(mut snap) = bg_state.snapshot.write() {
                *snap = DiskIndexSnapshot {
                    roots: bg_root_labels,
                    include_all_files,
                    duration_ms: started.elapsed().as_millis() as u64,
                    ..DiskIndexSnapshot::default()
                };
            }
            if let Ok(mut lbl) = bg_state.state_label.lock() {
                *lbl = "ready".to_string();
            }
            return;
        }

        let per_root_budget = (MAX_DISK_INDEX_FILES / roots.len().max(1)).max(25_000);
        let mut handles = Vec::with_capacity(roots.len());
        for root in roots {
            let worker_state = Arc::clone(&bg_state);
            handles.push(std::thread::spawn(move || {
                scan_single_root_into_chunk(
                    &root,
                    include_all_files,
                    gen_id,
                    &worker_state,
                    per_root_budget,
                )
            }));
        }

        let mut merged = DiskIndexSnapshot {
            dirs: Vec::new(),
            dirs_lower: Vec::new(),
            entries: Vec::new(),
            approx_memory_bytes: 0,
            duration_ms: 0,
            roots: bg_root_labels,
            include_all_files,
        };

        for handle in handles {
            if bg_state.scan_generation.load(Ordering::Relaxed) != gen_id {
                return;
            }
            if let Ok(chunk) = handle.join() {
                let dir_offset = merged.dirs.len() as u32;
                merged.dirs.extend(chunk.dirs);
                merged.dirs_lower.extend(chunk.dirs_lower);
                for mut e in chunk.entries {
                    if merged.entries.len() >= MAX_DISK_INDEX_FILES {
                        break;
                    }
                    e.dir_id += dir_offset;
                    merged.entries.push(e);
                }
            }
        }

        if bg_state.scan_generation.load(Ordering::Relaxed) != gen_id {
            return;
        }

        merged.dirs.shrink_to_fit();
        merged.dirs_lower.shrink_to_fit();
        merged.entries.shrink_to_fit();
        merged.duration_ms = started.elapsed().as_millis() as u64;
        merged.approx_memory_bytes = estimate_snapshot_memory(&merged);

        if let Ok(mut snap) = bg_state.snapshot.write() {
            *snap = merged;
        }
        if let Ok(mut lbl) = bg_state.state_label.lock() {
            *lbl = "ready".to_string();
        }
        #[cfg(windows)]
        trim_windows_process_tree_working_set(true);
    });

    Ok(DiskIndexStatusPayload {
        state: "scanning".to_string(),
        indexed_files: 0,
        indexed_dirs: 0,
        approx_memory_bytes: 0,
        duration_ms: 0,
        roots: root_labels,
        include_all_files,
        error: None,
    })
}

#[tauri::command]
fn get_disk_index_status(
    state: tauri::State<'_, Arc<DiskFileIndexState>>,
) -> Result<DiskIndexStatusPayload, String> {
    let label = state
        .state_label
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "idle".to_string());
    let err = state.last_error.lock().ok().and_then(|g| g.clone());
    let snap = state
        .snapshot
        .read()
        .map_err(|_| "无法读取磁盘索引状态".to_string())?;

    if label == "scanning" {
        let live_files = state.live_scanned_files.load(Ordering::Relaxed);
        let live_dirs = state.live_scanned_dirs.load(Ordering::Relaxed);
        return Ok(DiskIndexStatusPayload {
            state: label,
            indexed_files: live_files.max(snap.entries.len()),
            indexed_dirs: live_dirs.max(snap.dirs.len()),
            approx_memory_bytes: snap.approx_memory_bytes,
            duration_ms: snap.duration_ms,
            roots: snap.roots.clone(),
            include_all_files: snap.include_all_files,
            error: err,
        });
    }

    Ok(DiskIndexStatusPayload {
        state: label,
        indexed_files: snap.entries.len(),
        indexed_dirs: snap.dirs.len(),
        approx_memory_bytes: snap.approx_memory_bytes,
        duration_ms: snap.duration_ms,
        roots: snap.roots.clone(),
        include_all_files: snap.include_all_files,
        error: err,
    })
}

#[tauri::command]
fn search_disk_index_files(
    state: tauri::State<'_, Arc<DiskFileIndexState>>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<DiskFileSearchHitPayload>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let max_results = limit.unwrap_or(40).clamp(1, 150);

    let mut text_tokens: Vec<String> = Vec::new();
    let mut ext_filters: Vec<String> = Vec::new();
    for raw_part in trimmed.to_lowercase().split_whitespace() {
        if let Some(rest) = raw_part.strip_prefix("ext:") {
            for ext in rest.split(|c| c == ';' || c == ',') {
                let clean = ext.trim().trim_start_matches('.');
                if !clean.is_empty() {
                    ext_filters.push(clean.to_string());
                }
            }
        } else if !raw_part.is_empty() {
            text_tokens.push(raw_part.to_string());
        }
    }
    if text_tokens.is_empty() && ext_filters.is_empty() {
        return Ok(Vec::new());
    }

    let snap = state
        .snapshot
        .read()
        .map_err(|_| "无法访问磁盘索引".to_string())?;
    if snap.entries.is_empty() {
        return Ok(Vec::new());
    }

    let mut ranked: Vec<(i32, u64, usize)> = Vec::new();
    for (idx, entry) in snap.entries.iter().enumerate() {
        if !ext_filters.is_empty() && !ext_filters.iter().any(|e| e.as_str() == entry.ext_lower.as_ref()) {
            continue;
        }
        let dir_lower = snap
            .dirs_lower
            .get(entry.dir_id as usize)
            .map(|s| s.as_ref())
            .unwrap_or("");
        let name_lower = entry.name_lower.as_ref();

        let mut score: i32 = if text_tokens.is_empty() { 60 } else { 0 };
        let mut matched_all = true;
        for tok in &text_tokens {
            let t = tok.as_str();
            if name_lower == t {
                score += 180;
            } else if name_lower.starts_with(t) {
                score += 120;
            } else if let Some(pos) = name_lower.find(t) {
                score += (95 - pos.min(50) as i32).max(45);
            } else if dir_lower.contains(t) {
                score += 30;
            } else {
                matched_all = false;
                break;
            }
        }
        if !matched_all {
            continue;
        }
        score += 20 - (entry.name.len() / 4).min(20) as i32;
        ranked.push((score, entry.modified, idx));
    }

    ranked.sort_unstable_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    ranked.truncate(max_results);

    let mut results = Vec::with_capacity(ranked.len());
    for (score, _modified, idx) in ranked {
        let entry = &snap.entries[idx];
        let dir_path = snap
            .dirs
            .get(entry.dir_id as usize)
            .map(|s| s.as_ref())
            .unwrap_or("");
        let full_path = join_indexed_path(dir_path, &entry.name);
        results.push(DiskFileSearchHitPayload {
            file_path: full_path,
            file_name: entry.name.to_string(),
            dir_path: dir_path.to_string(),
            ext: entry.ext_lower.to_string(),
            size: entry.size,
            modified: entry.modified,
            score,
        });
    }

    Ok(results)
}

#[tauri::command]
async fn search_disk_index_content(
    state: tauri::State<'_, Arc<DiskFileIndexState>>,
    query: String,
    case_sensitive: bool,
    limit: Option<usize>,
    extra_roots: Option<Vec<String>>,
) -> Result<Vec<DiskContentSearchHitPayload>, String> {
    let index_state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Ok(Vec::new());
        }
        let max_hits = limit.unwrap_or(80).clamp(1, 200);
        let search_gen = index_state
            .content_search_generation
            .fetch_add(1, Ordering::SeqCst)
            + 1;

        let query_cmp = if case_sensitive {
            trimmed.to_string()
        } else {
            trimmed.to_lowercase()
        };
        let query_char_len = trimmed.chars().count();

        // Build a lightweight list of candidate searchable text file paths (most recently modified first)
        let candidates: Vec<(String, String, String)> = {
            let snap = index_state
                .snapshot
                .read()
                .map_err(|_| "无法访问磁盘索引".to_string())?;
            let mut refs: Vec<(u64, usize)> = Vec::new();
            for (idx, entry) in snap.entries.iter().enumerate() {
                if entry.size > 0
                    && entry.size <= MAX_DISK_CONTENT_FILE_BYTES
                    && is_disk_content_searchable_ext(&entry.ext_lower)
                {
                    refs.push((entry.modified, idx));
                }
            }
            refs.sort_unstable_by(|a, b| b.0.cmp(&a.0));
            refs.truncate(MAX_DISK_CONTENT_SCANNED_FILES);
            refs.into_iter()
                .map(|(_, idx)| {
                    let entry = &snap.entries[idx];
                    let dir_path = snap
                        .dirs
                        .get(entry.dir_id as usize)
                        .map(|s| s.as_ref())
                        .unwrap_or("");
                    let full_path = join_indexed_path(dir_path, &entry.name);
                    (full_path, entry.name.to_string(), dir_path.to_string())
                })
                .collect()
        };

        let mut hits: Vec<DiskContentSearchHitPayload> = Vec::new();
        let mut seen_paths = std::collections::HashSet::new();

        for (full_path, file_name, dir_path) in candidates {
            if index_state.content_search_generation.load(Ordering::Relaxed) != search_gen {
                break;
            }
            if hits.len() >= max_hits {
                break;
            }
            seen_paths.insert(normalize_path_key(&full_path));

            let Ok(bytes) = fs::read(&full_path) else {
                continue;
            };
            // Fast skip binary files containing NUL bytes in prefix
            if bytes.iter().take(512).any(|&b| b == 0) {
                continue;
            }
            let text = strip_utf8_bom(String::from_utf8_lossy(&bytes).into_owned());
            let mut file_hits = 0usize;
            for (line_idx, raw_line) in text.lines().enumerate() {
                if file_hits >= 5 || hits.len() >= max_hits {
                    break;
                }
                let cmp_line = if case_sensitive {
                    raw_line.to_string()
                } else {
                    raw_line.to_lowercase()
                };
                if let Some(byte_pos) = cmp_line.find(&query_cmp) {
                    let col_start = cmp_line[..byte_pos].chars().count();
                    let col_end = col_start + query_char_len;
                    let preview: String = raw_line.chars().take(240).collect();
                    hits.push(DiskContentSearchHitPayload {
                        file_path: full_path.clone(),
                        file_name: file_name.clone(),
                        dir_path: dir_path.clone(),
                        line: line_idx + 1,
                        col_start,
                        col_end,
                        line_text: preview,
                        source: "disk".to_string(),
                    });
                    file_hits += 1;
                }
            }
        }

        // Fallback/supplement with opened workspace folders if requested and hits still have room
        if hits.len() < max_hits {
            if let Some(roots) = extra_roots {
                let mut ws_hits = Vec::new();
                let mut scanned = 0usize;
                for raw_dir in roots {
                    if index_state.content_search_generation.load(Ordering::Relaxed) != search_gen {
                        break;
                    }
                    let dir = PathBuf::from(raw_dir.trim());
                    if !dir.is_dir() {
                        continue;
                    }
                    collect_workspace_search_hits(
                        &dir,
                        &dir,
                        &query_cmp,
                        query_char_len,
                        case_sensitive,
                        0,
                        &mut scanned,
                        &mut ws_hits,
                    );
                }
                for h in ws_hits {
                    if hits.len() >= max_hits {
                        break;
                    }
                    if seen_paths.contains(&normalize_path_key(&h.file_path)) {
                        continue;
                    }
                    let dir_path = Path::new(&h.file_path)
                        .parent()
                        .map(clean_display_path)
                        .unwrap_or_default();
                    let file_name = Path::new(&h.file_path)
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or(&h.file_name)
                        .to_string();
                    hits.push(DiskContentSearchHitPayload {
                        file_path: h.file_path,
                        file_name,
                        dir_path,
                        line: h.line,
                        col_start: h.col_start,
                        col_end: h.col_end,
                        line_text: h.line_text,
                        source: "workspace".to_string(),
                    });
                }
            }
        }

        Ok(hits)
    })
    .await
    .map_err(|e| format!("检索磁盘文件内容失败: {e}"))?
}

#[tauri::command]
fn create_local_directory(dir_path: String, folder_name: String) -> Result<String, String> {
    let parent = PathBuf::from(dir_path.trim());
    if !parent.is_dir() {
        return Err("父目录不存在".to_string());
    }
    let safe = sanitize_file_name(&folder_name, "新建文件夹");
    if safe.is_empty() || safe == "." || safe == ".." {
        return Err("文件夹名称无效".to_string());
    }
    let target = parent.join(&safe);
    if target.exists() {
        return Err(format!("目录「{safe}」已存在"));
    }
    fs::create_dir(&target).map_err(|e| format!("创建文件夹失败: {e}"))?;
    Ok(clean_display_path(&target))
}

#[tauri::command]
fn trash_local_file(path: String) -> Result<(), String> {
    let target = PathBuf::from(path.trim());
    if !target.exists() {
        return Err("文件或目录不存在".to_string());
    }

    #[cfg(windows)]
    {
        let escaped = target.to_string_lossy().replace('\'', "''");
        let is_dir = target.is_dir();
        let method = if is_dir {
            "DeleteDirectory"
        } else {
            "DeleteFile"
        };
        let script = format!(
            "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::{method}('{escaped}', 'OnlyErrorDialogs', 'SendToRecycleBin')"
        );
        let status = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("无法调用回收站接口: {e}"))?;
        if status.success() {
            return Ok(());
        }
        return Err("移入系统回收站失败，请检查文件是否被占用".to_string());
    }

    #[cfg(target_os = "macos")]
    {
        let escaped = target
            .to_string_lossy()
            .replace('\\', "\\\\")
            .replace('"', "\\\"");
        let script = format!("tell application \"Finder\" to delete POSIX file \"{escaped}\"");
        let ok = Command::new("osascript")
            .args(["-e", &script])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if ok {
            return Ok(());
        }
        if let Ok(home) = std::env::var("HOME") {
            let trash_dir = PathBuf::from(home).join(".Trash");
            if let Some(name) = target.file_name() {
                let mut dest = trash_dir.join(name);
                if dest.exists() {
                    let ts = std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .map(|d| d.as_secs())
                        .unwrap_or(0);
                    dest = trash_dir.join(format!("{}-{ts}", name.to_string_lossy()));
                }
                if fs::rename(&target, &dest).is_ok() {
                    return Ok(());
                }
            }
        }
        return Err("移入废纸篓失败".to_string());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let ok = Command::new("gio")
            .args(["trash", target.to_string_lossy().as_ref()])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if ok {
            return Ok(());
        }
        if target.is_dir() {
            fs::remove_dir_all(&target).map_err(|e| format!("删除目录失败: {e}"))
        } else {
            fs::remove_file(&target).map_err(|e| format!("删除文件失败: {e}"))
        }
    }
}

#[tauri::command]
fn move_local_file(source_path: String, target_dir: String) -> Result<String, String> {
    let src = PathBuf::from(source_path.trim());
    let dst_dir = PathBuf::from(target_dir.trim());
    if !src.exists() {
        return Err("源文件不存在".to_string());
    }
    if !dst_dir.is_dir() {
        return Err("目标目录不存在".to_string());
    }
    let file_name = src
        .file_name()
        .ok_or_else(|| "无法识别源文件名".to_string())?;
    let dest = dst_dir.join(file_name);
    if dest == src {
        return Ok(clean_display_path(&dest));
    }
    if dest.exists() {
        return Err(format!(
            "目标目录已存在「{}」",
            file_name.to_string_lossy()
        ));
    }
    fs::rename(&src, &dest).map_err(|e| format!("移动文件失败: {e}"))?;
    Ok(clean_display_path(&dest))
}

#[tauri::command]
fn create_local_markdown_file(
    dir_path: String,
    file_name: String,
    content: String,
    base64_data: Option<String>,
) -> Result<LocalFilePayload, String> {
    let dir = PathBuf::from(dir_path.trim());
    if !dir.is_dir() {
        return Err("目标文件夹不存在".to_string());
    }
    let mut safe_name = sanitize_file_name(&file_name, "新文稿.md");
    let lower = safe_name.to_ascii_lowercase();
    let has_allowed_ext = [
        ".md", ".markdown", ".txt", ".todo", ".diary", ".daily", ".launch", ".json", ".yaml", ".yml", ".toml", ".ini", ".csv",
        ".tsv", ".docx", ".xlsx",
    ]
    .iter()
    .any(|ext| lower.ends_with(ext));
    if !has_allowed_ext {
        safe_name.push_str(".md");
    }
    let target = dir.join(&safe_name);
    if target.exists() {
        return Err(format!("文件「{safe_name}」已存在"));
    }
    if let Some(ref b64) = base64_data {
        let bytes = decode_base64(b64).map_err(|e| format!("解析文件内容失败: {e}"))?;
        fs::write(&target, &bytes).map_err(|e| format!("创建文件失败: {e}"))?;
    } else {
        fs::write(&target, content.as_bytes()).map_err(|e| format!("创建文件失败: {e}"))?;
    }
    let name = target
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("无标题")
        .to_string();
    let doc_kind = infer_doc_kind_from_path(&target).to_string();
    Ok(LocalFilePayload {
        path: clean_display_path(&target),
        name,
        content,
        doc_kind: Some(doc_kind),
        encoding: if base64_data.is_some() {
            None
        } else {
            Some("UTF-8".to_string())
        },
        base64_data,
    })
}

#[tauri::command]
async fn pick_save_html_file(
    app: tauri::AppHandle,
    default_name: String,
    content: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut safe_name = sanitize_file_name(&default_name, "新文稿.html");
        let lower = safe_name.to_ascii_lowercase();
        if !lower.ends_with(".html") && !lower.ends_with(".htm") {
            safe_name.push_str(".html");
        }
        let mut builder = app
            .dialog()
            .file()
            .set_title("导出独立 HTML 网页文档")
            .set_file_name(&safe_name)
            .add_filter("HTML 网页文档", &["html", "htm"]);
        if let Ok(doc_dir) = app.path().document_dir() {
            if doc_dir.is_dir() {
                builder = builder.set_directory(doc_dir);
            }
        }
        let Some(picked) = builder.blocking_save_file() else {
            return Ok(None);
        };
        let path = picked.into_path().map_err(|e| e.to_string())?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
        }
        fs::write(&path, content.as_bytes()).map_err(|e| format!("导出 HTML 失败: {e}"))?;
        Ok(Some(clean_display_path(&path)))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn save_local_image(
    app: tauri::AppHandle,
    doc_file_path: Option<String>,
    custom_image_dir: Option<String>,
    file_name: String,
    base64_data: String,
    prefer_relative_path: Option<bool>,
) -> Result<SavedImageResult, String> {
    let bytes = decode_base64(&base64_data)?;
    let safe_name = sanitize_file_name(&file_name, "image.png");

    let custom_dir = custom_image_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);

    let doc_dir = doc_file_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|p| Path::new(p).parent().map(Path::to_path_buf));

    let target_dir = if let Some(ref custom) = custom_dir {
        custom.clone()
    } else if let Some(ref dd) = doc_dir {
        dd.join("images")
    } else {
        app.path()
            .document_dir()
            .map_err(|e| e.to_string())?
            .join("MarkLite")
            .join("images")
    };

    fs::create_dir_all(&target_dir).map_err(|e| format!("创建图片目录失败: {e}"))?;

    let mut dest_path = target_dir.join(&safe_name);
    if dest_path.exists() {
        let stem = Path::new(&safe_name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("image");
        let ext = Path::new(&safe_name)
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("png");
        let mut idx = 1u32;
        loop {
            let candidate = target_dir.join(format!("{stem}-{idx}.{ext}"));
            if !candidate.exists() {
                dest_path = candidate;
                break;
            }
            idx += 1;
        }
    }

    fs::write(&dest_path, &bytes).map_err(|e| format!("保存图片失败: {e}"))?;

    let prefer_relative = prefer_relative_path.unwrap_or(false);
    let markdown_src = if prefer_relative {
        if let Some(ref dd) = doc_dir {
            if let Ok(rel) = dest_path.strip_prefix(dd) {
                let norm_rel = normalize_slashes(rel);
                if norm_rel.starts_with("./") || norm_rel.starts_with("../") {
                    norm_rel
                } else {
                    format!("./{norm_rel}")
                }
            } else {
                normalize_slashes(&dest_path)
            }
        } else {
            normalize_slashes(&dest_path)
        }
    } else {
        normalize_slashes(&dest_path)
    };

    Ok(SavedImageResult {
        file_path: dest_path.to_string_lossy().into_owned(),
        markdown_src,
    })
}

#[tauri::command]
fn read_local_image(
    doc_file_path: Option<String>,
    image_src: String,
) -> Result<Option<String>, String> {
    let raw_trimmed = image_src.trim();
    let trimmed = if raw_trimmed.starts_with('<')
        && raw_trimmed.ends_with('>')
        && raw_trimmed.len() >= 2
    {
        raw_trimmed[1..raw_trimmed.len() - 1].trim()
    } else {
        raw_trimmed
    };
    if trimmed.is_empty() {
        return Ok(None);
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("data:")
        || lower.starts_with("blob:")
        || lower.starts_with("asset://")
    {
        return Ok(None);
    }

    let without_query = trimmed.split(['?', '#']).next().unwrap_or(trimmed);
    let decoded = decode_percent_encoding(without_query);

    let candidate = if decoded.to_ascii_lowercase().starts_with("file:///") {
        let rest = &decoded[8..];
        #[cfg(windows)]
        {
            PathBuf::from(rest.replace('/', "\\"))
        }
        #[cfg(not(windows))]
        {
            PathBuf::from(format!("/{rest}"))
        }
    } else {
        let raw_path = Path::new(&decoded);
        if raw_path.is_absolute() {
            raw_path.to_path_buf()
        } else if let Some(doc_p) = doc_file_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let base_dir = Path::new(doc_p).parent().unwrap_or_else(|| Path::new("."));
            clean_lexical_path(&base_dir.join(raw_path))
        } else {
            return Ok(None);
        }
    };

    if !candidate.is_file() {
        return Ok(None);
    }

    let ext = candidate
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let Some(mime) = mime_for_image_ext(ext) else {
        return Ok(None);
    };

    let meta = fs::metadata(&candidate).map_err(|e| e.to_string())?;
    if meta.len() > 25 * 1024 * 1024 {
        return Ok(None);
    }

    let bytes = fs::read(&candidate).map_err(|e| e.to_string())?;
    Ok(Some(format!("data:{mime};base64,{}", encode_base64(&bytes))))
}

#[derive(Clone, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
enum InstallerStatePayload {
    Idle,
    Downloading {
        version: String,
        received: u64,
        total: u64,
        #[serde(rename = "bytesPerSecond")]
        bytes_per_second: u64,
    },
    Verifying {
        version: String,
    },
    Ready {
        version: String,
        signed: bool,
    },
    Installing {
        version: String,
    },
    Error {
        message: String,
    },
}

#[derive(Clone)]
struct UpdateCandidate {
    version: String,
    file_path: PathBuf,
    temp_dir: PathBuf,
    sha256: String,
}

#[cfg(windows)]
struct ActiveDownloadHandle {
    child: Arc<Mutex<Option<Child>>>,
    cancelled: Arc<AtomicBool>,
}

struct DesktopUpdaterState {
    data_dir: PathBuf,
    state: Mutex<InstallerStatePayload>,
    #[cfg(windows)]
    candidate: Mutex<Option<UpdateCandidate>>,
    #[cfg(windows)]
    active: Mutex<Option<ActiveDownloadHandle>>,
}

impl DesktopUpdaterState {
    fn new(data_dir: PathBuf) -> Self {
        let error_file = data_dir.join("update-install-error");
        let failed = fs::read_to_string(&error_file)
            .map(|s| s.trim() == "failed")
            .unwrap_or(false);
        if failed {
            let _ = fs::remove_file(&error_file);
        }
        let initial_state = if failed {
            InstallerStatePayload::Error {
                message: "上次安装未完成，已重新打开客户端。请重试更新。".to_string(),
            }
        } else {
            InstallerStatePayload::Idle
        };
        Self {
            data_dir,
            state: Mutex::new(initial_state),
            #[cfg(windows)]
            candidate: Mutex::new(None),
            #[cfg(windows)]
            active: Mutex::new(None),
        }
    }

    fn emit_state(&self, app: &tauri::AppHandle, next: InstallerStatePayload) {
        if let Ok(mut guard) = self.state.lock() {
            *guard = next.clone();
        }
        let _ = app.emit(UPDATE_STATE_EVENT, next);
    }

    #[cfg(windows)]
    fn clear_candidate(&self) {
        if let Ok(mut guard) = self.candidate.lock() {
            if let Some(prev) = guard.take() {
                let _ = fs::remove_file(&prev.file_path);
                let _ = fs::remove_dir_all(&prev.temp_dir);
            }
        }
    }
}

fn is_valid_semver_label(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return false;
    }
    trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '+')
}

fn is_valid_sha256_hex(raw: &str) -> bool {
    raw.len() == 64 && raw.chars().all(|c| c.is_ascii_hexdigit())
}

#[cfg(windows)]
fn encode_powershell_script(script: &str) -> String {
    let utf16_bytes: Vec<u8> = script
        .encode_utf16()
        .flat_map(|unit| unit.to_le_bytes())
        .collect();
    encode_base64(&utf16_bytes)
}

#[tauri::command]
fn get_desktop_update_state(
    updater: tauri::State<'_, DesktopUpdaterState>,
) -> InstallerStatePayload {
    updater
        .state
        .lock()
        .map(|g| g.clone())
        .unwrap_or(InstallerStatePayload::Idle)
}

#[tauri::command]
fn get_skipped_update_versions(
    updater: tauri::State<'_, DesktopUpdaterState>,
) -> Vec<String> {
    let dir = updater.data_dir.join("skipped-updates");
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|entry| {
            if entry.path().is_file() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if is_valid_semver_label(&name) {
                    return Some(name);
                }
            }
            None
        })
        .collect()
}

#[tauri::command]
fn skip_update_version(
    updater: tauri::State<'_, DesktopUpdaterState>,
    version: String,
) -> Result<(), String> {
    let clean = version.trim().trim_start_matches(['v', 'V']);
    if !is_valid_semver_label(clean) {
        return Err("无效的更新版本号".to_string());
    }
    let dir = updater.data_dir.join("skipped-updates");
    fs::create_dir_all(&dir).map_err(|e| format!("保存跳过版本失败: {e}"))?;
    fs::write(dir.join(clean), b"").map_err(|e| format!("保存跳过版本失败: {e}"))
}

#[tauri::command]
fn cancel_update_download(
    app: tauri::AppHandle,
    updater: tauri::State<'_, DesktopUpdaterState>,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        let active_handle = updater
            .active
            .lock()
            .ok()
            .and_then(|mut g| g.take());
        if let Some(handle) = active_handle {
            handle.cancelled.store(true, Ordering::SeqCst);
            if let Ok(mut child_guard) = handle.child.lock() {
                if let Some(mut child) = child_guard.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
            updater.emit_state(&app, InstallerStatePayload::Idle);
        }
    }
    #[cfg(not(windows))]
    let _ = (app, updater);
    Ok(())
}

#[tauri::command]
fn start_update_download(
    app: tauri::AppHandle,
    updater: tauri::State<'_, DesktopUpdaterState>,
    version: String,
    download_url: String,
    file_name: String,
    expected_sha256: Option<String>,
    expected_size: Option<u64>,
) -> Result<(), String> {
    #[cfg(not(windows))]
    {
        let _ = (app, updater, version, download_url, file_name, expected_sha256, expected_size);
        return Err("当前平台请前往 GitHub Release 页面下载安装包。".to_string());
    }

    #[cfg(windows)]
    {
        let clean_ver = version.trim().trim_start_matches(['v', 'V']).to_string();
        if !is_valid_semver_label(&clean_ver) {
            return Err("无效的更新版本号。".to_string());
        }
        let clean_url = download_url.trim().to_string();
        if !clean_url.starts_with("https://github.com/")
            && !clean_url.starts_with("https://releases.kkjss.top/")
        {
            return Err("更新下载地址必须指向官方发布源（releases.kkjss.top 或 GitHub Releases）。".to_string());
        }
        let sha_clean = expected_sha256
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_ascii_lowercase());
        if let Some(ref s) = sha_clean {
            if !is_valid_sha256_hex(s) {
                return Err("无效的 SHA-256 校验值。".to_string());
            }
        }

        if let Ok(guard) = updater.active.lock() {
            if guard.is_some() {
                return Ok(());
            }
        }
        if let Ok(guard) = updater.state.lock() {
            if matches!(*guard, InstallerStatePayload::Installing { .. }) {
                return Ok(());
            }
        }
        if let Ok(guard) = updater.candidate.lock() {
            if let Some(ref existing) = *guard {
                if existing.version == clean_ver && existing.file_path.is_file() {
                    return Ok(());
                }
            }
        }

        updater.clear_candidate();

        let safe_name = sanitize_file_name(&file_name, "MarkLite-setup.exe");
        let updates_root = updater.data_dir.join("updates");
        fs::create_dir_all(&updates_root).map_err(|e| format!("创建更新目录失败: {e}"))?;
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let temp_dir = updates_root.join(format!("download-{ts}"));
        fs::create_dir_all(&temp_dir).map_err(|e| format!("创建临时目录失败: {e}"))?;
        let dest_path = temp_dir.join(&safe_name);
        let total_expected = expected_size.unwrap_or(0);

        let ps_script = r#"
$ErrorActionPreference = 'Stop'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]'Tls12,Tls13'
} catch {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}
Add-Type -AssemblyName System.Net.Http
$handler = New-Object System.Net.Http.HttpClientHandler
$handler.AllowAutoRedirect = $false
$client = New-Object System.Net.Http.HttpClient($handler)
$client.Timeout = [TimeSpan]::FromSeconds(120)
$client.DefaultRequestHeaders.UserAgent.ParseAdd('MarkLite-Updater/1.0')
$target = [Uri]$env:MARKLITE_UPDATE_URL
$allowedHosts = @('releases.kkjss.top', 'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com')
if ($target.Scheme -ne 'https' -or ($allowedHosts -notcontains $target.Host.ToLowerInvariant())) {
  throw 'Invalid update URL'
}
$resp = $null
for ($i = 0; $i -lt 6; $i++) {
  $req = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, $target)
  $resp = $client.SendAsync($req, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult()
  $code = [int]$resp.StatusCode
  if ($code -eq 200) { break }
  if ($code -in @(301, 302, 303, 307, 308) -and $resp.Headers.Location) {
    $next = if ($resp.Headers.Location.IsAbsoluteUri) { $resp.Headers.Location } else { [Uri]::new($target, $resp.Headers.Location) }
    $resp.Dispose()
    $resp = $null
    if ($next.Scheme -ne 'https' -or ($allowedHosts -notcontains $next.Host.ToLowerInvariant())) {
      throw 'Invalid redirect host'
    }
    $target = $next
    continue
  }
  throw "HTTP $code"
}
if ($null -eq $resp) { throw 'Too many redirects' }
$expectedSize = [int64]$env:MARKLITE_UPDATE_SIZE
$total = if ($resp.Content.Headers.ContentLength) { [int64]$resp.Content.Headers.ContentLength } else { $expectedSize }
$stream = $resp.Content.ReadAsStreamAsync().GetAwaiter().GetResult()
$fs = [IO.File]::Create($env:MARKLITE_UPDATE_FILE)
$buffer = New-Object byte[] 65536
$received = 0L
$sw = [Diagnostics.Stopwatch]::StartNew()
$lastEmit = -1000L
try {
  while (($read = $stream.Read($buffer, 0, $buffer.Length)) -gt 0) {
    $fs.Write($buffer, 0, $read)
    $received += $read
    if ($expectedSize -gt 0 -and $received -gt $expectedSize) {
      throw 'Downloaded size exceeds expected'
    }
    if ($sw.ElapsedMilliseconds - $lastEmit -ge 250) {
      $lastEmit = $sw.ElapsedMilliseconds
      [Console]::WriteLine("PROGRESS $received $total")
    }
  }
} finally {
  $fs.Dispose()
  $stream.Dispose()
  $resp.Dispose()
  $client.Dispose()
}
[Console]::WriteLine("PROGRESS $received $total")
[Console]::WriteLine("VERIFYING")
if ($expectedSize -gt 0 -and $received -ne $expectedSize) {
  throw 'Downloaded size mismatch'
}
$actualHash = (Get-FileHash -LiteralPath $env:MARKLITE_UPDATE_FILE -Algorithm SHA256).Hash.ToLowerInvariant()
if ($env:MARKLITE_UPDATE_SHA256 -and ($actualHash -cne $env:MARKLITE_UPDATE_SHA256.ToLowerInvariant())) {
  throw 'SHA256 mismatch'
}
$nextSig = Get-AuthenticodeSignature -LiteralPath $env:MARKLITE_UPDATE_FILE
$currSig = Get-AuthenticodeSignature -LiteralPath $env:MARKLITE_UPDATE_APP
$trust = 'invalid'
if ($nextSig.Status -eq 'NotSigned' -and $currSig.Status -eq 'NotSigned') {
  $trust = 'unsigned'
} elseif ($nextSig.Status -eq 'Valid' -and $nextSig.SignatureType -eq 'Authenticode' -and $nextSig.SignerCertificate -and $nextSig.TimeStamperCertificate) {
  if ($currSig.Status -eq 'NotSigned' -or ($currSig.SignerCertificate -and $currSig.SignerCertificate.Subject -ceq $nextSig.SignerCertificate.Subject)) {
    $trust = 'signed'
  }
}
if ($trust -eq 'invalid') {
  throw 'Signature trust check failed'
}
[Console]::WriteLine("READY $actualHash $trust")
"#;

        let current_exe = std::env::current_exe()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();

        let mut cmd = Command::new("powershell.exe");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-EncodedCommand",
            &encode_powershell_script(ps_script),
        ])
        .env("MARKLITE_UPDATE_URL", &clean_url)
        .env("MARKLITE_UPDATE_FILE", dest_path.to_string_lossy().as_ref())
        .env("MARKLITE_UPDATE_SHA256", sha_clean.as_deref().unwrap_or(""))
        .env("MARKLITE_UPDATE_SIZE", total_expected.to_string())
        .env("MARKLITE_UPDATE_APP", &current_exe)
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("无法启动下载进程: {e}"))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "无法读取下载进度输出".to_string())?;

        let child_arc = Arc::new(Mutex::new(Some(child)));
        let cancelled_arc = Arc::new(AtomicBool::new(false));
        if let Ok(mut guard) = updater.active.lock() {
            *guard = Some(ActiveDownloadHandle {
                child: Arc::clone(&child_arc),
                cancelled: Arc::clone(&cancelled_arc),
            });
        }

        updater.emit_state(
            &app,
            InstallerStatePayload::Downloading {
                version: clean_ver.clone(),
                received: 0,
                total: total_expected,
                bytes_per_second: 0,
            },
        );

        let app_handle = app.clone();
        std::thread::spawn(move || {
            let updater_state = app_handle.state::<DesktopUpdaterState>();
            let reader = BufReader::new(stdout);
            let mut last_sample = Instant::now();
            let mut prev_bytes: u64 = 0;
            let mut current_bps: u64 = 0;
            let mut ready_result: Option<(String, bool)> = None;

            for line in reader.lines().map_while(Result::ok) {
                if cancelled_arc.load(Ordering::SeqCst) {
                    break;
                }
                let trimmed = line.trim();
                if let Some(rest) = trimmed.strip_prefix("PROGRESS ") {
                    let mut parts = rest.split_whitespace();
                    let rec = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
                    let tot = parts
                        .next()
                        .and_then(|s| s.parse::<u64>().ok())
                        .unwrap_or(total_expected);
                    let elapsed_ms = last_sample.elapsed().as_millis() as u64;
                    if elapsed_ms >= 500 {
                        let delta = rec.saturating_sub(prev_bytes);
                        current_bps = delta.saturating_mul(1000) / elapsed_ms.max(1);
                        prev_bytes = rec;
                        last_sample = Instant::now();
                    }
                    updater_state.emit_state(
                        &app_handle,
                        InstallerStatePayload::Downloading {
                            version: clean_ver.clone(),
                            received: rec,
                            total: tot,
                            bytes_per_second: current_bps,
                        },
                    );
                } else if trimmed == "VERIFYING" {
                    updater_state.emit_state(
                        &app_handle,
                        InstallerStatePayload::Verifying {
                            version: clean_ver.clone(),
                        },
                    );
                } else if let Some(rest) = trimmed.strip_prefix("READY ") {
                    let mut parts = rest.split_whitespace();
                    let hash = parts.next().unwrap_or("").to_string();
                    let trust = parts.next().unwrap_or("unsigned");
                    if is_valid_sha256_hex(&hash) {
                        ready_result = Some((hash, trust == "signed"));
                    }
                }
            }

            let exit_success = if let Ok(mut guard) = child_arc.lock() {
                if let Some(mut c) = guard.take() {
                    c.wait().map(|s| s.success()).unwrap_or(false)
                } else {
                    false
                }
            } else {
                false
            };

            if let Ok(mut active_guard) = updater_state.active.lock() {
                *active_guard = None;
            }

            if cancelled_arc.load(Ordering::SeqCst) {
                let _ = fs::remove_file(&dest_path);
                let _ = fs::remove_dir_all(&temp_dir);
                updater_state.emit_state(&app_handle, InstallerStatePayload::Idle);
                return;
            }

            if exit_success {
                if let Some((actual_hash, signed)) = ready_result {
                    if let Ok(mut cand_guard) = updater_state.candidate.lock() {
                        *cand_guard = Some(UpdateCandidate {
                            version: clean_ver.clone(),
                            file_path: dest_path,
                            temp_dir,
                            sha256: actual_hash,
                        });
                    }
                    updater_state.emit_state(
                        &app_handle,
                        InstallerStatePayload::Ready {
                            version: clean_ver,
                            signed,
                        },
                    );
                    return;
                }
            }

            let _ = fs::remove_file(&dest_path);
            let _ = fs::remove_dir_all(&temp_dir);
            updater_state.emit_state(
                &app_handle,
                InstallerStatePayload::Error {
                    message: "更新下载或 SHA-256 校验失败，请重试或手动下载安装包。".to_string(),
                },
            );
        });

        Ok(())
    }
}

#[tauri::command]
fn install_downloaded_update(
    app: tauri::AppHandle,
    updater: tauri::State<'_, DesktopUpdaterState>,
    version: String,
) -> Result<(), String> {
    #[cfg(not(windows))]
    {
        let _ = (app, updater, version);
        return Err("当前平台请手动运行下载的安装包。".to_string());
    }

    #[cfg(windows)]
    {
        let clean_ver = version.trim().trim_start_matches(['v', 'V']);
        let candidate = {
            let guard = updater
                .candidate
                .lock()
                .map_err(|_| "更新状态锁异常".to_string())?;
            guard.clone()
        };

        let Some(cand) = candidate else {
            return Err("未找到已校验的安装包，请重新下载。".to_string());
        };
        if cand.version != clean_ver || !cand.file_path.is_file() {
            return Err("更新安装包状态已失效，请重新下载。".to_string());
        }

        updater.emit_state(
            &app,
            InstallerStatePayload::Installing {
                version: cand.version.clone(),
            },
        );

        let worker_script = r#"
$ErrorActionPreference = 'Stop'
try {
  Wait-Process -Id ([int]$env:MARKLITE_UPDATE_PID) -ErrorAction SilentlyContinue
  $actual = (Get-FileHash -LiteralPath $env:MARKLITE_UPDATE_FILE -Algorithm SHA256).Hash
  if ($actual -ine $env:MARKLITE_UPDATE_SHA256) {
    throw 'Installer changed after validation'
  }
  $setup = Start-Process -FilePath $env:MARKLITE_UPDATE_FILE -ArgumentList '/S','/UPDATE','/R' -PassThru -Wait -WindowStyle Hidden
  if ($setup.ExitCode -ne 0) {
    throw "Installer exit code $($setup.ExitCode)"
  }
} catch {
  [IO.File]::WriteAllText($env:MARKLITE_UPDATE_ERROR_FILE, 'failed')
  if ($env:MARKLITE_UPDATE_APP -and (Test-Path -LiteralPath $env:MARKLITE_UPDATE_APP)) {
    Start-Process -FilePath $env:MARKLITE_UPDATE_APP
  }
} finally {
  Remove-Item -LiteralPath $env:MARKLITE_UPDATE_FILE -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $env:MARKLITE_UPDATE_TEMP_DIR -Recurse -Force -ErrorAction SilentlyContinue
}
"#;

        let launcher_script = r#"
$ErrorActionPreference = 'Stop'
Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList @(
  '-NoProfile','-NonInteractive','-EncodedCommand',$env:MARKLITE_UPDATE_SCRIPT
) -WindowStyle Hidden
"#;

        let current_exe = std::env::current_exe()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();
        let error_file = updater.data_dir.join("update-install-error");

        let mut cmd = Command::new("powershell.exe");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-EncodedCommand",
            &encode_powershell_script(launcher_script),
        ])
        .env("MARKLITE_UPDATE_SCRIPT", encode_powershell_script(worker_script))
        .env("MARKLITE_UPDATE_PID", std::process::id().to_string())
        .env("MARKLITE_UPDATE_FILE", cand.file_path.to_string_lossy().as_ref())
        .env("MARKLITE_UPDATE_TEMP_DIR", cand.temp_dir.to_string_lossy().as_ref())
        .env("MARKLITE_UPDATE_SHA256", &cand.sha256)
        .env("MARKLITE_UPDATE_ERROR_FILE", error_file.to_string_lossy().as_ref())
        .env("MARKLITE_UPDATE_APP", &current_exe)
        .stdout(Stdio::null())
        .stderr(Stdio::null());
        cmd.creation_flags(CREATE_NO_WINDOW);

        if let Err(err) = cmd.spawn() {
            updater.clear_candidate();
            updater.emit_state(
                &app,
                InstallerStatePayload::Error {
                    message: format!("无法启动安装程序: {err}"),
                },
            );
            return Err("无法启动安装程序，请重试。".to_string());
        }

        let exit_app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(80));
            exit_app.state::<GlobalHotkeyState>().shutdown();
            exit_app.exit(0);
        });
        Ok(())
    }
}

#[tauri::command]
fn take_pending_open_files(pending: tauri::State<'_, PendingOpenFiles>) -> Vec<LocalFilePayload> {
    if let Ok(mut guard) = pending.0.lock() {
        std::mem::take(&mut *guard)
    } else {
        Vec::new()
    }
}

#[tauri::command]
fn take_pending_open_folders(pending: tauri::State<'_, PendingOpenFolders>) -> Vec<String> {
    if let Ok(mut guard) = pending.0.lock() {
        std::mem::take(&mut *guard)
    } else {
        Vec::new()
    }
}

#[tauri::command]
fn take_pending_open_settings(pending: tauri::State<'_, PendingOpenSettings>) -> bool {
    pending.0.swap(false, Ordering::Relaxed)
}

#[tauri::command]
fn rename_local_file(old_path: String, new_name: String) -> Result<LocalFilePayload, String> {
    let old = PathBuf::from(old_path.trim());
    if !old.is_file() {
        return Err("原本地文件不存在，无法重命名。".to_string());
    }
    let parent = old
        .parent()
        .ok_or_else(|| "无法识别文件所在目录。".to_string())?;
    let old_ext = old.extension().and_then(|s| s.to_str()).unwrap_or("md");

    let mut clean_name = sanitize_file_name(new_name.trim(), "");
    if clean_name.is_empty() {
        return Err("文件名不能为空。".to_string());
    }
    let lower = clean_name.to_ascii_lowercase();
    let has_supported_ext = [
        ".md", ".markdown", ".txt", ".json", ".har", ".todo", ".diary", ".daily", ".launch", ".dxf", ".yaml", ".yml", ".toml", ".ini", ".log",
        ".docx", ".xlsx", ".csv", ".tsv", ".epub", ".ipa", ".apk", ".pdf", ".png", ".jpg",
        ".jpeg", ".webp", ".gif", ".bmp", ".svg", ".svgz", ".ico", ".avif",
    ]
    .iter()
    .any(|ext| lower.ends_with(ext));
    if !has_supported_ext {
        clean_name.push('.');
        clean_name.push_str(old_ext);
    }

    let target = parent.join(&clean_name);
    let same_ci = old
        .to_string_lossy()
        .eq_ignore_ascii_case(&target.to_string_lossy());
    if target == old {
        let stem = old
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("无标题")
            .to_string();
        let doc_kind = infer_doc_kind_from_path(&old).to_string();
        return Ok(LocalFilePayload {
            path: clean_display_path(&old),
            name: stem,
            content: String::new(),
            doc_kind: Some(doc_kind),
            encoding: None,
            base64_data: None,
        });
    }
    if target.exists() && !same_ci {
        return Err(format!("同目录下已存在文件「{clean_name}」。"));
    }

    fs::rename(&old, &target).map_err(|e| format!("重命名文件失败: {e}"))?;
    let stem = target
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("无标题")
        .to_string();
    let doc_kind = infer_doc_kind_from_path(&target).to_string();
    Ok(LocalFilePayload {
        path: clean_display_path(&target),
        name: stem,
        content: String::new(),
        doc_kind: Some(doc_kind),
        encoding: None,
        base64_data: None,
    })
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.starts_with("https://")
        || lower.starts_with("http://")
        || lower.starts_with("mailto:"))
    {
        return Err("仅支持打开 http/https/mailto 外部链接。".to_string());
    }
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        #[link(name = "shell32")]
        extern "system" {
            fn ShellExecuteW(
                hwnd: isize,
                lp_operation: *const u16,
                lp_file: *const u16,
                lp_parameters: *const u16,
                lp_directory: *const u16,
                n_show_cmd: i32,
            ) -> isize;
        }
        let op: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
        let file: Vec<u16> = OsStr::new(trimmed).encode_wide().chain(Some(0)).collect();
        let ret = unsafe {
            ShellExecuteW(
                0,
                op.as_ptr(),
                file.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                1,
            )
        };
        if ret <= 32 {
            return Err(format!("无法使用系统浏览器打开链接 (code={ret})"));
        }
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("打开外部链接失败: {e}"))?;
        Ok(())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("打开外部链接失败: {e}"))?;
        Ok(())
    }
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    let target = PathBuf::from(path.trim());
    if !target.exists() {
        return Err("路径不存在。".to_string());
    }
    #[cfg(windows)]
    {
        let canonical = fs::canonicalize(&target).unwrap_or_else(|_| target.clone());
        let win_path = clean_display_path(&canonical)
            .replace('/', "\\")
            .replace('"', "");
        let mut cmd = Command::new("explorer.exe");
        if canonical.is_dir() && canonical.parent().is_none() {
            cmd.raw_arg(format!("\"{}\"", win_path));
        } else {
            cmd.raw_arg(format!("/select,\"{}\"", win_path));
        }
        cmd.spawn()
            .map_err(|e| format!("打开文件夹失败: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .args(["-R", &target.to_string_lossy()])
            .spawn()
            .map_err(|e| format!("打开文件夹失败: {e}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let open_dir = if target.is_dir() {
            Some(target.as_path())
        } else {
            target.parent()
        };
        if let Some(dir) = open_dir {
            Command::new("xdg-open")
                .arg(dir)
                .spawn()
                .map_err(|e| format!("打开文件夹失败: {e}"))?;
        }
    }
    Ok(())
}

#[cfg(windows)]
fn run_reg_hidden(args: &[&str]) -> Result<bool, String> {
    let mut cmd = Command::new("reg.exe");
    cmd.args(args)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW);
    let status = cmd.status().map_err(|e| format!("调用 reg.exe 失败: {e}"))?;
    Ok(status.success())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LosslessCompressResult {
    base64_data: String,
    original_bytes: usize,
    compressed_bytes: usize,
    engine: String,
}

/// Losslessly strips non-essential JPEG metadata segments (APP1 EXIF/XMP, APP12, APP13, COM)
/// while keeping JFIF (APP0), ICC color profiles (APP2), quantization/Huffman tables, and
/// entropy-coded image scan bytes bit-for-bit intact.
fn strip_jpeg_metadata_lossless(bytes: &[u8]) -> Option<Vec<u8>> {
    if bytes.len() < 4 || bytes[0] != 0xFF || bytes[1] != 0xD8 {
        return None;
    }
    let mut out = Vec::with_capacity(bytes.len());
    out.extend_from_slice(&bytes[0..2]);
    let mut i = 2usize;

    while i < bytes.len() {
        if bytes[i] != 0xFF {
            return None;
        }
        while i < bytes.len() && bytes[i] == 0xFF {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let marker = bytes[i];
        i += 1;

        // Start of Scan (SOS): copy marker + rest of file untouched
        if marker == 0xDA {
            out.push(0xFF);
            out.push(marker);
            out.extend_from_slice(&bytes[i..]);
            return Some(out);
        }
        // End of Image (EOI)
        if marker == 0xD9 {
            out.push(0xFF);
            out.push(marker);
            return Some(out);
        }
        // Standalone markers (RST0..RST7, TEM)
        if (0xD0..=0xD7).contains(&marker) || marker == 0x01 {
            out.push(0xFF);
            out.push(marker);
            continue;
        }
        if i + 2 > bytes.len() {
            return None;
        }
        let seg_len = u16::from_be_bytes([bytes[i], bytes[i + 1]]) as usize;
        if seg_len < 2 || i + seg_len > bytes.len() {
            return None;
        }
        // Strip APP1 (0xE1 EXIF/XMP), APP12 (0xEC), APP13 (0xED Photoshop), COM (0xFE)
        let should_strip = matches!(marker, 0xE1 | 0xEC | 0xED | 0xFE);
        if !should_strip {
            out.push(0xFF);
            out.push(marker);
            out.extend_from_slice(&bytes[i..i + seg_len]);
        }
        i += seg_len;
    }
    Some(out)
}

#[tauri::command]
async fn compress_image_lossless(
    base64_data: String,
    mime_type: String,
) -> Result<LosslessCompressResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = decode_base64(&base64_data)?;
        let original_bytes = bytes.len();
        let mime_lower = mime_type.trim().to_ascii_lowercase();

        let (optimized, engine) = if mime_lower.contains("png")
            || (bytes.len() >= 8 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n")
        {
            let mut opts = oxipng::Options::from_preset(2);
            opts.strip = oxipng::StripChunks::Safe;
            match oxipng::optimize_from_memory(&bytes, &opts) {
                Ok(out) if out.len() < bytes.len() => (out, "rust-oxipng".to_string()),
                Ok(_) => (bytes.clone(), "rust-oxipng".to_string()),
                Err(err) => return Err(format!("PNG 无损压缩失败: {err}")),
            }
        } else if mime_lower.contains("jpeg")
            || mime_lower.contains("jpg")
            || (bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xD8)
        {
            match strip_jpeg_metadata_lossless(&bytes) {
                Some(out) if out.len() < bytes.len() => (out, "rust-jpeg-lossless".to_string()),
                _ => (bytes.clone(), "rust-jpeg-lossless".to_string()),
            }
        } else {
            (bytes.clone(), "passthrough".to_string())
        };

        let compressed_bytes = optimized.len();
        Ok(LosslessCompressResult {
            base64_data: encode_base64(&optimized),
            original_bytes,
            compressed_bytes,
            engine,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_save_image_file(
    app: tauri::AppHandle,
    default_name: String,
    default_dir: Option<String>,
    base64_data: String,
    ext: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_ext = ext
            .trim()
            .trim_start_matches('.')
            .to_ascii_lowercase();
        let final_ext = if clean_ext.is_empty() {
            "png".to_string()
        } else {
            clean_ext
        };
        let mut safe_name = sanitize_file_name(&default_name, &format!("image.{final_ext}"));
        let suffix = format!(".{final_ext}");
        if !safe_name.to_ascii_lowercase().ends_with(&suffix) {
            safe_name.push_str(&suffix);
        }
        let bytes = decode_base64(&base64_data)?;

        let mut builder = app
            .dialog()
            .file()
            .set_title("另存图片文件")
            .set_file_name(&safe_name)
            .add_filter("图片文件", &[final_ext.as_str(), "png", "jpg", "jpeg", "webp"]);

        let mut dir_applied = false;
        if let Some(ref dir_str) = default_dir {
            let trimmed = dir_str.trim();
            if !trimmed.is_empty() {
                let p = Path::new(trimmed);
                let target = if p.is_file() { p.parent().unwrap_or(p) } else { p };
                if target.is_dir() {
                    builder = builder.set_directory(target);
                    dir_applied = true;
                }
            }
        }
        if !dir_applied {
            if let Ok(pic_dir) = app.path().picture_dir() {
                if pic_dir.is_dir() {
                    builder = builder.set_directory(pic_dir);
                }
            }
        }

        let Some(picked) = builder.blocking_save_file() else {
            return Ok(None);
        };
        let path = picked.into_path().map_err(|e| e.to_string())?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
        }
        fs::write(&path, &bytes).map_err(|e| format!("保存图片失败: {e}"))?;
        Ok(Some(clean_display_path(&path)))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn list_sibling_images(file_path: String) -> Result<Vec<String>, String> {
    let target = PathBuf::from(file_path.trim());
    let parent = target
        .parent()
        .ok_or_else(|| "无法识别文件所在目录".to_string())?;
    if !parent.is_dir() {
        return Ok(Vec::new());
    }
    let Ok(read_dir) = fs::read_dir(parent) else {
        return Ok(Vec::new());
    };
    let mut items: Vec<(String, String)> = Vec::new();
    for entry in read_dir.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        if infer_doc_kind_from_path(&p) == "image" {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            items.push((name, clean_display_path(&p)));
        }
    }
    items.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(items.into_iter().map(|(_, p)| p).collect())
}

#[tauri::command]
fn get_auto_launch_enabled() -> bool {
    #[cfg(windows)]
    {
        run_reg_hidden(&[
            "QUERY",
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
            "/v",
            "MarkLite",
        ])
        .unwrap_or(false)
    }
    #[cfg(target_os = "macos")]
    {
        std::env::var("HOME")
            .ok()
            .map(|h| {
                Path::new(&h)
                    .join("Library/LaunchAgents/app.marklite.editor.plist")
                    .exists()
            })
            .unwrap_or(false)
    }
    #[cfg(target_os = "linux")]
    {
        std::env::var("HOME")
            .ok()
            .map(|h| {
                Path::new(&h)
                    .join(".config/autostart/marklite.desktop")
                    .exists()
            })
            .unwrap_or(false)
    }
}

#[tauri::command]
fn set_auto_launch_enabled(enabled: bool) -> Result<bool, String> {
    #[cfg(windows)]
    {
        const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
        if enabled {
            let exe = std::env::current_exe()
                .map(|p| clean_display_path(&p))
                .map_err(|e| format!("无法获取程序路径: {e}"))?;
            let value = format!("\"{exe}\" --autostart");
            if !run_reg_hidden(&["ADD", RUN_KEY, "/v", "MarkLite", "/t", "REG_SZ", "/d", &value, "/f"])? {
                return Err("写入开机启动注册表失败".to_string());
            }
            return Ok(true);
        }
        let _ = run_reg_hidden(&["DELETE", RUN_KEY, "/v", "MarkLite", "/f"]);
        return Ok(false);
    }

    #[cfg(target_os = "macos")]
    {
        let home = std::env::var("HOME").map_err(|_| "无法定位用户主目录".to_string())?;
        let agents_dir = Path::new(&home).join("Library/LaunchAgents");
        let plist_path = agents_dir.join("app.marklite.editor.plist");
        if enabled {
            let exe = std::env::current_exe()
                .map(|p| p.to_string_lossy().into_owned())
                .map_err(|e| format!("无法获取程序路径: {e}"))?;
            fs::create_dir_all(&agents_dir).map_err(|e| format!("创建 LaunchAgents 目录失败: {e}"))?;
            let plist = format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
<plist version=\"1.0\">\n\
<dict>\n\
  <key>Label</key><string>app.marklite.editor</string>\n\
  <key>ProgramArguments</key>\n\
  <array>\n\
    <string>{exe}</string>\n\
    <string>--autostart</string>\n\
  </array>\n\
  <key>RunAtLoad</key><true/>\n\
</dict>\n\
</plist>\n"
            );
            fs::write(&plist_path, plist).map_err(|e| format!("写入开机启动项失败: {e}"))?;
            return Ok(true);
        }
        if plist_path.exists() {
            let _ = fs::remove_file(&plist_path);
        }
        return Ok(false);
    }

    #[cfg(target_os = "linux")]
    {
        let home = std::env::var("HOME").map_err(|_| "无法定位用户主目录".to_string())?;
        let dir = Path::new(&home).join(".config/autostart");
        let desktop_path = dir.join("marklite.desktop");
        if enabled {
            let exe = std::env::current_exe()
                .map(|p| p.to_string_lossy().into_owned())
                .map_err(|e| format!("无法获取程序路径: {e}"))?;
            fs::create_dir_all(&dir).map_err(|e| format!("创建 autostart 目录失败: {e}"))?;
            let content = format!(
                "[Desktop Entry]\nType=Application\nName=MarkLite\nExec=\"{exe}\" --autostart\nX-GNOME-Autostart-enabled=true\n"
            );
            fs::write(&desktop_path, content).map_err(|e| format!("写入开机启动项失败: {e}"))?;
            return Ok(true);
        }
        if desktop_path.exists() {
            let _ = fs::remove_file(&desktop_path);
        }
        return Ok(false);
    }
}

#[tauri::command]
fn is_markdown_context_menu_registered() -> bool {
    #[cfg(windows)]
    {
        [".md", ".docx", ".pdf"].iter().all(|ext| {
            let key = format!(r"HKCU\Software\Classes\SystemFileAssociations\{ext}\shell\MarkLite");
            run_reg_hidden(&["QUERY", &key]).unwrap_or(false)
        })
    }
    #[cfg(not(windows))]
    {
        false
    }
}

#[cfg(windows)]
const IMAGE_ASSOC_EXTS: [&str; 10] = [
    ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg", ".svgz", ".ico", ".avif",
];

#[cfg(windows)]
const DOC_ASSOC_EXTS: [&str; 21] = [
    ".md", ".markdown", ".txt", ".docx", ".xlsx", ".csv", ".tsv", ".epub", ".pdf",
    ".json", ".yaml", ".yml", ".toml", ".ini", ".log", ".todo", ".diary", ".dxf",
    ".har", ".apk", ".ipa",
];

#[cfg(windows)]
struct WindowsFileTypeSpec {
    prog_id: &'static str,
    friendly_name: &'static str,
    legacy_prog_ids: &'static [&'static str],
    icon_file: &'static str,
    icon_bytes: &'static [u8],
    extensions: &'static [&'static str],
}

#[cfg(windows)]
const WINDOWS_FILE_TYPE_SPECS: &[WindowsFileTypeSpec] = &[
    WindowsFileTypeSpec {
        prog_id: "MarkLite.Markdown",
        friendly_name: "MarkLite Markdown 文档",
        legacy_prog_ids: &["Markdown Document", "MarkLite.Document"],
        icon_file: "filetype-markdown.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-markdown.ico"),
        extensions: &[".md", ".markdown"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.Word",
        friendly_name: "MarkLite Word 文档",
        legacy_prog_ids: &["Word Document"],
        icon_file: "filetype-docx.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-docx.ico"),
        extensions: &[".docx"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.Spreadsheet",
        friendly_name: "MarkLite 表格文件",
        legacy_prog_ids: &["Spreadsheet Document"],
        icon_file: "filetype-sheet.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-sheet.ico"),
        extensions: &[".xlsx", ".csv", ".tsv"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.PDF",
        friendly_name: "MarkLite PDF 文档",
        legacy_prog_ids: &["PDF Document"],
        icon_file: "filetype-pdf.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-pdf.ico"),
        extensions: &[".pdf"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.EPUB",
        friendly_name: "MarkLite EPUB 电子书",
        legacy_prog_ids: &["EPUB E-Book"],
        icon_file: "filetype-epub.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-epub.ico"),
        extensions: &[".epub"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.Text",
        friendly_name: "MarkLite 纯文本文档",
        legacy_prog_ids: &["Plain Text Document", "Text & Config Document"],
        icon_file: "filetype-text.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-text.ico"),
        extensions: &[".txt", ".log"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.Config",
        friendly_name: "MarkLite 配置文件",
        legacy_prog_ids: &["Structured Config File"],
        icon_file: "filetype-config.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-config.ico"),
        extensions: &[".json", ".yaml", ".yml", ".toml", ".ini"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.Image",
        friendly_name: "MarkLite 图片",
        legacy_prog_ids: &["Image File"],
        icon_file: "filetype-image.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-image.ico"),
        extensions: &[".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg", ".svgz", ".avif"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.Todo",
        friendly_name: "MarkLite 待办清单",
        legacy_prog_ids: &["Todo Checklist"],
        icon_file: "filetype-todo.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-todo.ico"),
        extensions: &[".todo"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.Diary",
        friendly_name: "MarkLite 日记本",
        legacy_prog_ids: &["Diary Journal"],
        icon_file: "filetype-diary.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-diary.ico"),
        extensions: &[".diary"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.DXF",
        friendly_name: "MarkLite DXF 图纸",
        legacy_prog_ids: &["DXF CAD Drawing"],
        icon_file: "filetype-dxf.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-dxf.ico"),
        extensions: &[".dxf"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.HAR",
        friendly_name: "MarkLite HAR 网络归档",
        legacy_prog_ids: &["HTTP Archive File"],
        icon_file: "filetype-har.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-har.ico"),
        extensions: &[".har"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.APK",
        friendly_name: "MarkLite Android 安装包",
        legacy_prog_ids: &["Android Package"],
        icon_file: "filetype-apk.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-apk.ico"),
        extensions: &[".apk"],
    },
    WindowsFileTypeSpec {
        prog_id: "MarkLite.IPA",
        friendly_name: "MarkLite iOS 应用包",
        legacy_prog_ids: &["iOS App Package"],
        icon_file: "filetype-ipa.ico",
        icon_bytes: include_bytes!("../icons/filetypes/filetype-ipa.ico"),
        extensions: &[".ipa"],
    },
];

#[cfg(windows)]
const FILE_ICONS_STAMP_FILE: &str = "file-icons-v1.stamp";

#[cfg(windows)]
fn escape_reg_str(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 8);
    for ch in raw.chars() {
        match ch {
            '\\' => out.push_str(r"\\"),
            '"' => out.push_str(r#"\""#),
            _ => out.push(ch),
        }
    }
    out
}

#[cfg(windows)]
fn resolve_windows_filetype_icons_dir(exe: &str, data_dir: &Path) -> Option<PathBuf> {
    if let Some(installed_dir) = Path::new(exe)
        .parent()
        .map(|d| d.join("icons").join("filetypes"))
    {
        if WINDOWS_FILE_TYPE_SPECS
            .iter()
            .all(|spec| installed_dir.join(spec.icon_file).is_file())
        {
            return Some(installed_dir);
        }
    }

    let extracted_dir = data_dir.join("file-icons");
    if fs::create_dir_all(&extracted_dir).is_err() {
        return None;
    }
    for spec in WINDOWS_FILE_TYPE_SPECS {
        let dest = extracted_dir.join(spec.icon_file);
        let needs_write = match fs::metadata(&dest) {
            Ok(meta) => meta.len() != spec.icon_bytes.len() as u64,
            Err(_) => true,
        };
        if needs_write {
            let _ = fs::write(&dest, spec.icon_bytes);
        }
    }
    Some(extracted_dir)
}

#[cfg(windows)]
fn register_windows_default_app_capabilities(exe: &str, data_dir: &Path) -> usize {
    let icons_dir = resolve_windows_filetype_icons_dir(exe, data_dir);
    let exe_name = Path::new(exe)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("marklite.exe");
    let cmd_val = format!("\"{exe}\" \"%1\"");
    let cmd_esc = escape_reg_str(&cmd_val);
    let fallback_icon_esc = escape_reg_str(&format!("\"{exe}\",0"));

    let mut reg = String::with_capacity(16 * 1024);
    reg.push_str("Windows Registry Editor Version 5.00\r\n\r\n");

    let mut registered_ext_count: usize = 0;

    for spec in WINDOWS_FILE_TYPE_SPECS {
        let icon_esc = icons_dir
            .as_ref()
            .map(|dir| escape_reg_str(&format!("\"{}\",0", dir.join(spec.icon_file).to_string_lossy())))
            .unwrap_or_else(|| fallback_icon_esc.clone());

        reg.push_str(&format!(
            "[HKEY_CURRENT_USER\\Software\\Classes\\{}]\r\n@=\"{}\"\r\n\r\n",
            spec.prog_id,
            escape_reg_str(spec.friendly_name)
        ));
        reg.push_str(&format!(
            "[HKEY_CURRENT_USER\\Software\\Classes\\{}\\DefaultIcon]\r\n@=\"{}\"\r\n\r\n",
            spec.prog_id, icon_esc
        ));
        reg.push_str(&format!(
            "[HKEY_CURRENT_USER\\Software\\Classes\\{}\\shell\\open\\command]\r\n@=\"{}\"\r\n\r\n",
            spec.prog_id, cmd_esc
        ));

        for legacy in spec.legacy_prog_ids {
            let legacy_key = format!(r"HKCU\Software\Classes\{legacy}");
            if run_reg_hidden(&["QUERY", &legacy_key]).unwrap_or(false) {
                reg.push_str(&format!(
                    "[HKEY_CURRENT_USER\\Software\\Classes\\{legacy}\\DefaultIcon]\r\n@=\"{icon_esc}\"\r\n\r\n"
                ));
            }
        }
    }

    // Dedicated ProgID for .ico files so Windows preserves each icon file's own embedded graphic
    reg.push_str("[HKEY_CURRENT_USER\\Software\\Classes\\MarkLite.Icon]\r\n@=\"MarkLite 图标文件\"\r\n\r\n");
    reg.push_str("[HKEY_CURRENT_USER\\Software\\Classes\\MarkLite.Icon\\DefaultIcon]\r\n@=\"%1\"\r\n\r\n");
    reg.push_str(&format!(
        "[HKEY_CURRENT_USER\\Software\\Classes\\MarkLite.Icon\\shell\\open\\command]\r\n@=\"{cmd_esc}\"\r\n\r\n"
    ));

    // Capabilities & RegisteredApplications
    reg.push_str("[HKEY_CURRENT_USER\\Software\\MarkLite\\Capabilities]\r\n");
    reg.push_str("\"ApplicationName\"=\"MarkLite\"\r\n");
    reg.push_str("\"ApplicationDescription\"=\"极简轻量全能文档编辑器（支持 Markdown / Word / 表格 / EPUB / PDF / 配置与图片）\"\r\n\r\n");

    reg.push_str("[HKEY_CURRENT_USER\\Software\\MarkLite\\Capabilities\\FileAssociations]\r\n");
    for spec in WINDOWS_FILE_TYPE_SPECS {
        for ext in spec.extensions {
            reg.push_str(&format!("\"{ext}\"=\"{}\"\r\n", spec.prog_id));
            registered_ext_count += 1;
        }
    }
    reg.push_str("\".ico\"=\"MarkLite.Icon\"\r\n\r\n");
    registered_ext_count += 1;

    reg.push_str("[HKEY_CURRENT_USER\\Software\\RegisteredApplications]\r\n");
    reg.push_str("\"MarkLite\"=\"Software\\\\MarkLite\\\\Capabilities\"\r\n\r\n");

    // OpenWithProgids per extension (clean stale MarkLite.Document on non-Markdown extensions)
    for spec in WINDOWS_FILE_TYPE_SPECS {
        let is_markdown = spec.prog_id == "MarkLite.Markdown";
        for ext in spec.extensions {
            reg.push_str(&format!(
                "[HKEY_CURRENT_USER\\Software\\Classes\\{ext}\\OpenWithProgids]\r\n\"{}\"=hex(0):\r\n",
                spec.prog_id
            ));
            if !is_markdown {
                reg.push_str("\"MarkLite.Document\"=-\r\n");
            }
            reg.push_str("\r\n");
        }
    }
    reg.push_str(
        "[HKEY_CURRENT_USER\\Software\\Classes\\.ico\\OpenWithProgids]\r\n\"MarkLite.Icon\"=hex(0):\r\n\"MarkLite.Image\"=-\r\n\"MarkLite.Document\"=-\r\n\r\n",
    );

    // Applications\<exe_name>\SupportedTypes
    let app_key_esc = escape_reg_str(exe_name);
    reg.push_str(&format!(
        "[HKEY_CURRENT_USER\\Software\\Classes\\Applications\\{app_key_esc}]\r\n\"FriendlyAppName\"=\"MarkLite\"\r\n\r\n"
    ));
    reg.push_str(&format!(
        "[HKEY_CURRENT_USER\\Software\\Classes\\Applications\\{app_key_esc}\\shell\\open\\command]\r\n@=\"{cmd_esc}\"\r\n\r\n"
    ));
    reg.push_str(&format!(
        "[HKEY_CURRENT_USER\\Software\\Classes\\Applications\\{app_key_esc}\\SupportedTypes]\r\n"
    ));
    for spec in WINDOWS_FILE_TYPE_SPECS {
        for ext in spec.extensions {
            reg.push_str(&format!("\"{ext}\"=\"\"\r\n"));
        }
    }
    reg.push_str("\".ico\"=\"\"\r\n\r\n");

    let _ = fs::create_dir_all(data_dir);
    let reg_path = data_dir.join("marklite-file-types.reg");
    let mut utf16_bytes: Vec<u8> = Vec::with_capacity(2 + reg.len() * 2);
    utf16_bytes.extend_from_slice(&[0xFF, 0xFE]);
    for unit in reg.encode_utf16() {
        utf16_bytes.extend_from_slice(&unit.to_le_bytes());
    }
    if fs::write(&reg_path, &utf16_bytes).is_ok() {
        let reg_path_str = reg_path.to_string_lossy().into_owned();
        let _ = run_reg_hidden(&["IMPORT", &reg_path_str]);
        let _ = fs::remove_file(&reg_path);
    }

    let _ = fs::write(data_dir.join(FILE_ICONS_STAMP_FILE), exe);
    notify_windows_shell_assoc_changed();
    registered_ext_count
}

#[cfg(windows)]
fn sync_windows_file_type_icons_if_needed(data_dir: &Path) {
    let Ok(exe_path) = std::env::current_exe() else {
        return;
    };
    let exe = exe_path.to_string_lossy().into_owned();
    let stamp_path = data_dir.join(FILE_ICONS_STAMP_FILE);
    if let Ok(existing) = fs::read_to_string(&stamp_path) {
        if existing.trim() == exe.trim() {
            return;
        }
    }
    let _ = register_windows_default_app_capabilities(&exe, data_dir);
}

#[tauri::command]
fn refresh_windows_file_type_icons(app: tauri::AppHandle) -> Result<usize, String> {
    #[cfg(windows)]
    {
        let exe = std::env::current_exe()
            .map(|p| p.to_string_lossy().into_owned())
            .map_err(|e| format!("无法获取程序路径: {e}"))?;
        let data_dir = app
            .path()
            .app_local_data_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("MarkLite"));
        let count = register_windows_default_app_capabilities(&exe, &data_dir);
        Ok(count)
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        Err("仅 Windows 客户端支持手动刷新文件类型图标。".to_string())
    }
}

#[tauri::command]
fn is_image_context_menu_registered() -> bool {
    #[cfg(windows)]
    {
        [".png", ".jpg", ".jpeg", ".webp"].iter().all(|ext| {
            let key = format!(r"HKCU\Software\Classes\SystemFileAssociations\{ext}\shell\MarkLite");
            run_reg_hidden(&["QUERY", &key]).unwrap_or(false)
        })
    }
    #[cfg(not(windows))]
    {
        false
    }
}

#[tauri::command]
fn set_image_context_menu(app: tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    #[cfg(not(windows))]
    {
        let _ = (app, enabled);
        return Err("仅 Windows 客户端支持配置图片右键菜单。".to_string());
    }

    #[cfg(windows)]
    {
        let exe = std::env::current_exe()
            .map(|p| p.to_string_lossy().into_owned())
            .map_err(|e| format!("无法获取程序路径: {e}"))?;
        let data_dir = app
            .path()
            .app_local_data_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("MarkLite"));

        if enabled {
            let icon_val = format!("\"{exe}\",0");
            let cmd_val = format!("\"{exe}\" \"%1\"");
            for ext in IMAGE_ASSOC_EXTS {
                let base_key = format!(r"HKCU\Software\Classes\SystemFileAssociations\{ext}\shell\MarkLite");
                let cmd_key = format!(r"{base_key}\command");
                if !run_reg_hidden(&["ADD", &base_key, "/ve", "/d", "使用 MarkLite 查看图片", "/f"])? {
                    return Err("写入图片右键菜单注册表失败。".to_string());
                }
                let _ = run_reg_hidden(&["ADD", &base_key, "/v", "Icon", "/d", &icon_val, "/f"]);
                if !run_reg_hidden(&["ADD", &cmd_key, "/ve", "/d", &cmd_val, "/f"])? {
                    return Err("写入图片右键菜单命令失败。".to_string());
                }
            }
            let _ = register_windows_default_app_capabilities(&exe, &data_dir);
            Ok(true)
        } else {
            for ext in IMAGE_ASSOC_EXTS {
                let base_key = format!(r"HKCU\Software\Classes\SystemFileAssociations\{ext}\shell\MarkLite");
                let _ = run_reg_hidden(&["DELETE", &base_key, "/f"]);
            }
            Ok(false)
        }
    }
}

#[tauri::command]
fn set_markdown_context_menu(app: tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    #[cfg(not(windows))]
    {
        let _ = (app, enabled);
        return Err("仅 Windows 客户端支持配置资源管理器右键菜单。".to_string());
    }

    #[cfg(windows)]
    {
        let exe = std::env::current_exe()
            .map(|p| p.to_string_lossy().into_owned())
            .map_err(|e| format!("无法获取程序路径: {e}"))?;
        let data_dir = app
            .path()
            .app_local_data_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("MarkLite"));

        let exts = DOC_ASSOC_EXTS;
        if enabled {
            let icon_val = format!("\"{exe}\",0");
            let cmd_val = format!("\"{exe}\" \"%1\"");
            for ext in exts {
                let base_key = format!(r"HKCU\Software\Classes\SystemFileAssociations\{ext}\shell\MarkLite");
                let cmd_key = format!(r"{base_key}\command");
                if !run_reg_hidden(&["ADD", &base_key, "/ve", "/d", "使用 MarkLite 打开", "/f"])? {
                    return Err("写入右键菜单注册表失败。".to_string());
                }
                let _ = run_reg_hidden(&["ADD", &base_key, "/v", "Icon", "/d", &icon_val, "/f"]);
                if !run_reg_hidden(&["ADD", &cmd_key, "/ve", "/d", &cmd_val, "/f"])? {
                    return Err("写入右键菜单命令失败。".to_string());
                }
            }

            let dir_cmd_val = format!("\"{exe}\" \"%1\"");
            let bg_cmd_val = format!("\"{exe}\" \"%V\"");
            for (dir_key, dir_cmd) in [
                (r"HKCU\Software\Classes\Directory\shell\MarkLite", dir_cmd_val.as_str()),
                (r"HKCU\Software\Classes\Directory\Background\shell\MarkLite", bg_cmd_val.as_str()),
            ] {
                let cmd_key = format!(r"{dir_key}\command");
                let _ = run_reg_hidden(&["ADD", dir_key, "/ve", "/d", "在 MarkLite 中打开", "/f"]);
                let _ = run_reg_hidden(&["ADD", dir_key, "/v", "Icon", "/d", &icon_val, "/f"]);
                let _ = run_reg_hidden(&["ADD", &cmd_key, "/ve", "/d", dir_cmd, "/f"]);
            }

            let _ = register_windows_default_app_capabilities(&exe, &data_dir);
            Ok(true)
        } else {
            for ext in exts {
                let base_key = format!(r"HKCU\Software\Classes\SystemFileAssociations\{ext}\shell\MarkLite");
                let _ = run_reg_hidden(&["DELETE", &base_key, "/f"]);
            }
            let _ = run_reg_hidden(&["DELETE", r"HKCU\Software\Classes\Directory\shell\MarkLite", "/f"]);
            let _ = run_reg_hidden(&["DELETE", r"HKCU\Software\Classes\Directory\Background\shell\MarkLite", "/f"]);
            Ok(false)
        }
    }
}

#[tauri::command]
fn open_windows_default_apps(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    {
        let data_dir = app
            .path()
            .app_local_data_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("MarkLite"));
        if let Ok(exe_path) = std::env::current_exe() {
            let _ = register_windows_default_app_capabilities(&exe_path.to_string_lossy(), &data_dir);
        }

        Command::new("explorer.exe")
            .arg("ms-settings:defaultapps?registeredAppUser=MarkLite")
            .spawn()
            .map_err(|e| format!("无法打开系统默认应用设置: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        Err("仅 Windows 支持跳转系统默认应用设置。".to_string())
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowsPreviewEnabledGroups {
    markdown: bool,
    images: bool,
    structured: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowsPreviewHandlerStatus {
    supported: bool,
    dll_installed: bool,
    dll_path: Option<String>,
    enabled_groups: WindowsPreviewEnabledGroups,
}

#[cfg(windows)]
const PREVIEW_HANDLER_CLSID: &str = "{8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}";
#[cfg(windows)]
const PREVIEW_HANDLER_IID: &str = "{8895b1c6-b41f-4c1c-a562-0d564250836f}";
#[cfg(windows)]
const PREVHOST_APP_ID: &str = "{6d2b5079-2f0b-48dd-ab7f-97cec514d30b}";
#[cfg(windows)]
const PREVIEW_BACKUP_KEY: &str = r"HKCU\Software\MarkLite\PreviewHandlerBackup";
#[cfg(windows)]
const PREVIEW_MARKDOWN_EXTS: [&str; 2] = [".md", ".markdown"];
#[cfg(windows)]
const PREVIEW_IMAGE_EXTS: [&str; 6] = [".png", ".jpg", ".jpeg", ".gif", ".bmp", ".ico"];
#[cfg(windows)]
const PREVIEW_STRUCTURED_EXTS: [&str; 8] = [
    ".json", ".yaml", ".yml", ".toml", ".ini", ".log", ".csv", ".tsv",
];

#[cfg(windows)]
#[link(name = "shell32")]
extern "system" {
    fn SHChangeNotify(
        w_event_id: i32,
        u_flags: u32,
        dw_item1: *const std::ffi::c_void,
        dw_item2: *const std::ffi::c_void,
    );
}

#[cfg(windows)]
fn notify_windows_shell_assoc_changed() {
    const SHCNE_ASSOCCHANGED: i32 = 0x0800_0000;
    const SHCNF_IDLIST: u32 = 0x0000;
    unsafe {
        SHChangeNotify(
            SHCNE_ASSOCCHANGED,
            SHCNF_IDLIST,
            std::ptr::null(),
            std::ptr::null(),
        );
    }
}

#[cfg(windows)]
fn resolve_preview_handler_dll_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let candidate = dir.join("marklite_preview.dll");
    if candidate.is_file() {
        Some(candidate)
    } else {
        None
    }
}

#[cfg(windows)]
fn query_reg_sz_value(key: &str, value_arg: &str, value_name: Option<&str>) -> Option<String> {
    let mut cmd = Command::new("reg.exe");
    cmd.args(["QUERY", key, value_arg]);
    if let Some(name) = value_name {
        cmd.arg(name);
    }
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    for line in stdout.lines() {
        if let Some(idx) = line.find("REG_SZ") {
            let val = line[idx + "REG_SZ".len()..].trim();
            if !val.is_empty() {
                return Some(val.to_string());
            }
        }
    }
    None
}

#[cfg(windows)]
fn query_preview_handler_for_ext(ext: &str) -> Option<String> {
    let key = format!(r"HKCU\Software\Classes\{ext}\ShellEx\{PREVIEW_HANDLER_IID}");
    query_reg_sz_value(&key, "/ve", None)
}

#[cfg(windows)]
fn is_preview_group_registered(exts: &[&str]) -> bool {
    exts.iter().all(|ext| {
        query_preview_handler_for_ext(ext)
            .map(|v| v.eq_ignore_ascii_case(PREVIEW_HANDLER_CLSID))
            .unwrap_or(false)
    })
}

#[cfg(windows)]
fn ensure_preview_handler_com_registered(dll_path: &Path) -> Result<(), String> {
    let dll_str = clean_display_path(dll_path);
    let clsid_key = format!(r"HKCU\Software\Classes\CLSID\{PREVIEW_HANDLER_CLSID}");
    let inproc_key = format!(r"{clsid_key}\InprocServer32");

    if !run_reg_hidden(&["ADD", &clsid_key, "/ve", "/d", "MarkLite Preview Handler", "/f"])? {
        return Err("注册 MarkLite 预览组件 CLSID 失败。".to_string());
    }
    let _ = run_reg_hidden(&[
        "ADD",
        &clsid_key,
        "/v",
        "DisplayName",
        "/d",
        "MarkLite 极简预览",
        "/f",
    ]);
    let _ = run_reg_hidden(&[
        "ADD",
        &clsid_key,
        "/v",
        "AppID",
        "/d",
        PREVHOST_APP_ID,
        "/f",
    ]);
    let _ = run_reg_hidden(&[
        "ADD",
        &clsid_key,
        "/v",
        "DisableLowILProcessIsolation",
        "/t",
        "REG_DWORD",
        "/d",
        "0",
        "/f",
    ]);
    if !run_reg_hidden(&["ADD", &inproc_key, "/ve", "/d", &dll_str, "/f"])? {
        return Err("写入预览组件 InprocServer32 路径失败。".to_string());
    }
    let _ = run_reg_hidden(&[
        "ADD",
        &inproc_key,
        "/v",
        "ThreadingModel",
        "/d",
        "Apartment",
        "/f",
    ]);
    let _ = run_reg_hidden(&[
        "ADD",
        r"HKCU\Software\Microsoft\Windows\CurrentVersion\PreviewHandlers",
        "/v",
        PREVIEW_HANDLER_CLSID,
        "/d",
        "MarkLite Preview Handler",
        "/f",
    ]);
    Ok(())
}

#[cfg(windows)]
fn enable_preview_handler_for_ext(ext: &str) -> Result<(), String> {
    // Back up any pre-existing user-level preview handler so we can restore cleanly later
    if let Some(existing) = query_preview_handler_for_ext(ext) {
        if !existing.eq_ignore_ascii_case(PREVIEW_HANDLER_CLSID) {
            let _ = run_reg_hidden(&[
                "ADD",
                PREVIEW_BACKUP_KEY,
                "/v",
                ext,
                "/d",
                &existing,
                "/f",
            ]);
        }
    }
    let key = format!(r"HKCU\Software\Classes\{ext}\ShellEx\{PREVIEW_HANDLER_IID}");
    if !run_reg_hidden(&["ADD", &key, "/ve", "/d", PREVIEW_HANDLER_CLSID, "/f"])? {
        return Err(format!("写入 {ext} 预览窗格注册表失败。"));
    }
    Ok(())
}

#[cfg(windows)]
fn disable_preview_handler_for_ext(ext: &str) {
    let key = format!(r"HKCU\Software\Classes\{ext}\ShellEx\{PREVIEW_HANDLER_IID}");
    let current = query_preview_handler_for_ext(ext);
    let owned_by_marklite = current
        .as_deref()
        .map(|v| v.eq_ignore_ascii_case(PREVIEW_HANDLER_CLSID))
        .unwrap_or(false);
    if !owned_by_marklite {
        return;
    }

    if let Some(backup) = query_reg_sz_value(PREVIEW_BACKUP_KEY, "/v", Some(ext)) {
        if !backup.eq_ignore_ascii_case(PREVIEW_HANDLER_CLSID) {
            let _ = run_reg_hidden(&["ADD", &key, "/ve", "/d", &backup, "/f"]);
            let _ = run_reg_hidden(&["DELETE", PREVIEW_BACKUP_KEY, "/v", ext, "/f"]);
            return;
        }
    }
    let _ = run_reg_hidden(&["DELETE", &key, "/f"]);
}

#[cfg(windows)]
fn collect_windows_preview_status() -> WindowsPreviewHandlerStatus {
    let dll = resolve_preview_handler_dll_path();
    let dll_installed = dll.is_some();
    let dll_path = dll.as_deref().map(clean_display_path);
    WindowsPreviewHandlerStatus {
        supported: true,
        dll_installed,
        dll_path,
        enabled_groups: WindowsPreviewEnabledGroups {
            markdown: dll_installed && is_preview_group_registered(&PREVIEW_MARKDOWN_EXTS),
            images: dll_installed && is_preview_group_registered(&PREVIEW_IMAGE_EXTS),
            structured: dll_installed && is_preview_group_registered(&PREVIEW_STRUCTURED_EXTS),
        },
    }
}

#[tauri::command]
fn get_windows_preview_handler_status() -> WindowsPreviewHandlerStatus {
    #[cfg(windows)]
    {
        collect_windows_preview_status()
    }
    #[cfg(not(windows))]
    {
        WindowsPreviewHandlerStatus {
            supported: false,
            dll_installed: false,
            dll_path: None,
            enabled_groups: WindowsPreviewEnabledGroups {
                markdown: false,
                images: false,
                structured: false,
            },
        }
    }
}

#[tauri::command]
fn set_windows_preview_handler_group(
    group: String,
    enabled: bool,
) -> Result<WindowsPreviewHandlerStatus, String> {
    #[cfg(not(windows))]
    {
        let _ = (group, enabled);
        return Err("仅 Windows 客户端支持配置文件资源管理器预览窗格。".to_string());
    }

    #[cfg(windows)]
    {
        let exts: &[&str] = match group.as_str() {
            "markdown" => &PREVIEW_MARKDOWN_EXTS,
            "images" => &PREVIEW_IMAGE_EXTS,
            "structured" => &PREVIEW_STRUCTURED_EXTS,
            _ => return Err("不支持的预览格式分组。".to_string()),
        };

        if enabled {
            let Some(dll_path) = resolve_preview_handler_dll_path() else {
                return Err(
                    "未检测到 marklite_preview.dll，请使用 Windows 安装版（setup.exe）安装 MarkLite 后启用。".to_string()
                );
            };
            ensure_preview_handler_com_registered(&dll_path)?;
            for ext in exts {
                enable_preview_handler_for_ext(ext)?;
            }
        } else {
            for ext in exts {
                disable_preview_handler_for_ext(ext);
            }
        }

        notify_windows_shell_assoc_changed();
        Ok(collect_windows_preview_status())
    }
}

#[tauri::command]
fn restore_windows_default_previews() -> Result<WindowsPreviewHandlerStatus, String> {
    #[cfg(not(windows))]
    {
        return Err("仅 Windows 客户端支持还原系统默认预览。".to_string());
    }

    #[cfg(windows)]
    {
        for ext in PREVIEW_MARKDOWN_EXTS
            .iter()
            .chain(PREVIEW_IMAGE_EXTS.iter())
            .chain(PREVIEW_STRUCTURED_EXTS.iter())
        {
            disable_preview_handler_for_ext(ext);
        }
        let clsid_key = format!(r"HKCU\Software\Classes\CLSID\{PREVIEW_HANDLER_CLSID}");
        let _ = run_reg_hidden(&["DELETE", &clsid_key, "/f"]);
        let _ = run_reg_hidden(&[
            "DELETE",
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\PreviewHandlers",
            "/v",
            PREVIEW_HANDLER_CLSID,
            "/f",
        ]);
        let _ = run_reg_hidden(&["DELETE", PREVIEW_BACKUP_KEY, "/f"]);
        notify_windows_shell_assoc_changed();
        Ok(collect_windows_preview_status())
    }
}

const PDF_RUNTIME_VERSION: &str = "6.5.438";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PdfRuntimeStatus {
    installed: bool,
    version: String,
    dir_path: String,
    total_bytes: u64,
}

fn pdf_runtime_root_dir(app: &tauri::AppHandle) -> PathBuf {
    let data_dir = app
        .path()
        .app_local_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("MarkLite"));
    data_dir
        .join("extensions")
        .join("pdfjs")
        .join(PDF_RUNTIME_VERSION)
}

fn dir_total_bytes(dir: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    let mut sum: u64 = 0;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            sum = sum.saturating_add(dir_total_bytes(&p));
        } else if let Ok(meta) = entry.metadata() {
            sum = sum.saturating_add(meta.len());
        }
    }
    sum
}

fn copy_dir_filtered(src: &Path, dst: &Path, skip_nowasm_fallback: bool) -> Result<(), String> {
    if !src.is_dir() {
        return Ok(());
    }
    fs::create_dir_all(dst).map_err(|e| format!("创建目录失败: {e}"))?;
    let entries = fs::read_dir(src).map_err(|e| format!("读取目录失败: {e}"))?;
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.ends_with(".map") {
            continue;
        }
        if skip_nowasm_fallback && name.contains("_nowasm_fallback") {
            continue;
        }
        let target = dst.join(&name);
        if path.is_dir() {
            copy_dir_filtered(&path, &target, skip_nowasm_fallback)?;
        } else if path.is_file() {
            fs::copy(&path, &target).map_err(|e| format!("复制资源失败 ({name}): {e}"))?;
        }
    }
    Ok(())
}

fn is_valid_github_repo_slug(slug: &str) -> bool {
    let trimmed = slug.trim();
    let Some((owner, repo)) = trimmed.split_once('/') else {
        return false;
    };
    if owner.is_empty() || repo.is_empty() || owner.contains('/') || repo.contains('/') {
        return false;
    }
    let valid_part = |s: &str| {
        s != "."
            && s != ".."
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
    };
    valid_part(owner) && valid_part(repo)
}

fn download_and_extract_pdf_archive(
    url: &str,
    archive_path: &Path,
    stage_dir: &Path,
    is_tgz: bool,
) -> Result<(), String> {
    let _ = fs::remove_file(archive_path);
    let _ = fs::remove_dir_all(stage_dir);
    fs::create_dir_all(stage_dir).map_err(|e| format!("创建临时目录失败: {e}"))?;

    #[cfg(windows)]
    {
        let script = if is_tgz {
            r#"
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Invoke-WebRequest -UseBasicParsing -Uri $env:MARKLITE_PDF_URL -OutFile $env:MARKLITE_PDF_ARCHIVE -TimeoutSec 120
& tar.exe -xzf $env:MARKLITE_PDF_ARCHIVE -C $env:MARKLITE_PDF_STAGE
if ($LASTEXITCODE -ne 0) { throw "tar extract failed ($LASTEXITCODE)" }
"#
        } else {
            r#"
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Invoke-WebRequest -UseBasicParsing -Uri $env:MARKLITE_PDF_URL -OutFile $env:MARKLITE_PDF_ARCHIVE -TimeoutSec 120
Expand-Archive -Path $env:MARKLITE_PDF_ARCHIVE -DestinationPath $env:MARKLITE_PDF_STAGE -Force
"#
        };
        let mut cmd = Command::new("powershell.exe");
        cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
            .env("MARKLITE_PDF_URL", url)
            .env("MARKLITE_PDF_ARCHIVE", archive_path)
            .env("MARKLITE_PDF_STAGE", stage_dir)
            .creation_flags(CREATE_NO_WINDOW);
        let output = cmd.output().map_err(|e| format!("调用 PowerShell 下载失败: {e}"))?;
        if !output.status.success() {
            let err_txt = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if err_txt.is_empty() {
                "下载或解压扩展包失败".to_string()
            } else {
                err_txt
            });
        }
    }

    #[cfg(not(windows))]
    {
        let dl = Command::new("curl")
            .args(["-fsSL", "--connect-timeout", "20", "--max-time", "150", "-o"])
            .arg(archive_path)
            .arg(url)
            .output()
            .map_err(|e| format!("调用 curl 下载失败: {e}"))?;
        if !dl.status.success() {
            return Err(String::from_utf8_lossy(&dl.stderr).trim().to_string());
        }
        let ex = if is_tgz {
            Command::new("tar")
                .arg("-xzf")
                .arg(archive_path)
                .arg("-C")
                .arg(stage_dir)
                .output()
        } else {
            Command::new("unzip")
                .args(["-oq"])
                .arg(archive_path)
                .arg("-d")
                .arg(stage_dir)
                .output()
        }
        .map_err(|e| format!("解压 PDF 扩展失败: {e}"))?;
        if !ex.status.success() {
            return Err(String::from_utf8_lossy(&ex.stderr).trim().to_string());
        }
    }

    Ok(())
}

#[tauri::command]
fn get_pdf_runtime_status(app: tauri::AppHandle) -> PdfRuntimeStatus {
    let root = pdf_runtime_root_dir(&app);
    let installed = root.join("build").join("pdf.min.mjs").is_file()
        && root.join("build").join("pdf.worker.min.mjs").is_file();
    let total_bytes = if installed { dir_total_bytes(&root) } else { 0 };
    PdfRuntimeStatus {
        installed,
        version: PDF_RUNTIME_VERSION.to_string(),
        dir_path: clean_display_path(&root),
        total_bytes,
    }
}

#[tauri::command]
async fn install_pdf_runtime(
    app: tauri::AppHandle,
    github_repo: Option<String>,
    download_url: Option<String>,
) -> Result<PdfRuntimeStatus, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let root = pdf_runtime_root_dir(&app_clone);
        if root.join("build").join("pdf.min.mjs").is_file()
            && root.join("build").join("pdf.worker.min.mjs").is_file()
        {
            return Ok(PdfRuntimeStatus {
                installed: true,
                version: PDF_RUNTIME_VERSION.to_string(),
                dir_path: clean_display_path(&root),
                total_bytes: dir_total_bytes(&root),
            });
        }

        let parent = root
            .parent()
            .ok_or_else(|| "无法定位本地扩展目录。".to_string())?;
        fs::create_dir_all(parent).map_err(|e| format!("创建扩展目录失败: {e}"))?;

        let mut candidates: Vec<(String, bool)> = Vec::new();
        if let Some(custom_url) = download_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            if custom_url.starts_with("https://github.com/") {
                candidates.push((
                    custom_url.to_string(),
                    custom_url.ends_with(".tgz") || custom_url.ends_with(".tar.gz"),
                ));
            }
        }
        let repo_slug = github_repo
            .as_deref()
            .map(str::trim)
            .filter(|s| is_valid_github_repo_slug(s))
            .unwrap_or("a8655099449/markLite");
        candidates.push((
            format!("https://github.com/{repo_slug}/releases/latest/download/MarkLite_pdf_runtime.zip"),
            false,
        ));
        candidates.push((
            format!("https://registry.npmmirror.com/pdfjs-dist/-/pdfjs-dist-{PDF_RUNTIME_VERSION}.tgz"),
            true,
        ));
        candidates.push((
            format!("https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-{PDF_RUNTIME_VERSION}.tgz"),
            true,
        ));

        let stage_dir = parent.join(".pdfjs_stage");
        let clean_tmp = parent.join(".pdfjs_clean_tmp");
        let archive_zip = parent.join(".pdfjs_download.zip");
        let archive_tgz = parent.join(".pdfjs_download.tgz");

        let mut last_err = String::new();
        let mut succeeded = false;

        for (url, is_tgz) in candidates {
            let archive_path = if is_tgz { &archive_tgz } else { &archive_zip };
            if let Err(err) = download_and_extract_pdf_archive(&url, archive_path, &stage_dir, is_tgz) {
                last_err = err;
                continue;
            }
            let src_root = if stage_dir.join("package").is_dir() {
                stage_dir.join("package")
            } else {
                stage_dir.clone()
            };
            let main_mjs = src_root.join("build").join("pdf.min.mjs");
            let worker_mjs = src_root.join("build").join("pdf.worker.min.mjs");
            if !main_mjs.is_file() || !worker_mjs.is_file() {
                last_err = "扩展包缺少核心脚本文件 (pdf.min.mjs / pdf.worker.min.mjs)".to_string();
                continue;
            }

            let _ = fs::remove_dir_all(&clean_tmp);
            let clean_build = clean_tmp.join("build");
            fs::create_dir_all(&clean_build).map_err(|e| format!("准备扩展目录失败: {e}"))?;
            fs::copy(&main_mjs, clean_build.join("pdf.min.mjs"))
                .map_err(|e| format!("写入 pdf.min.mjs 失败: {e}"))?;
            fs::copy(&worker_mjs, clean_build.join("pdf.worker.min.mjs"))
                .map_err(|e| format!("写入 pdf.worker.min.mjs 失败: {e}"))?;

            copy_dir_filtered(&src_root.join("wasm"), &clean_tmp.join("wasm"), true)?;
            copy_dir_filtered(&src_root.join("cmaps"), &clean_tmp.join("cmaps"), false)?;
            copy_dir_filtered(&src_root.join("standard_fonts"), &clean_tmp.join("standard_fonts"), false)?;

            let _ = fs::remove_dir_all(&root);
            fs::rename(&clean_tmp, &root).map_err(|e| format!("保存 PDF 扩展失败: {e}"))?;
            succeeded = true;
            break;
        }

        let _ = fs::remove_dir_all(&stage_dir);
        let _ = fs::remove_dir_all(&clean_tmp);
        let _ = fs::remove_file(&archive_zip);
        let _ = fs::remove_file(&archive_tgz);

        if !succeeded {
            return Err(if last_err.is_empty() {
                "下载 PDF 阅读引擎失败，请检查网络连接后重试。".to_string()
            } else {
                format!("下载 PDF 阅读引擎失败：{last_err}")
            });
        }

        Ok(PdfRuntimeStatus {
            installed: true,
            version: PDF_RUNTIME_VERSION.to_string(),
            dir_path: clean_display_path(&root),
            total_bytes: dir_total_bytes(&root),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn read_pdf_runtime_asset(app: tauri::AppHandle, rel_path: String) -> Result<String, String> {
    let root = pdf_runtime_root_dir(&app);
    let cleaned = rel_path.trim().replace('\\', "/");
    let trimmed = cleaned.trim_start_matches('/');
    if trimmed.is_empty() {
        return Err("资源路径不能为空。".to_string());
    }
    let mut target = root.clone();
    for seg in trimmed.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err("非法的扩展资源路径。".to_string());
        }
        target.push(seg);
    }
    if !target.is_file() {
        return Err(format!("扩展资源不存在: {trimmed}"));
    }
    let bytes = fs::read(&target).map_err(|e| format!("读取扩展资源失败: {e}"))?;
    Ok(encode_base64(&bytes))
}

#[tauri::command]
fn remove_pdf_runtime(app: tauri::AppHandle) -> Result<PdfRuntimeStatus, String> {
    let root = pdf_runtime_root_dir(&app);
    if root.exists() {
        fs::remove_dir_all(&root).map_err(|e| format!("清理 PDF 扩展缓存失败: {e}"))?;
    }
    Ok(PdfRuntimeStatus {
        installed: false,
        version: PDF_RUNTIME_VERSION.to_string(),
        dir_path: clean_display_path(&root),
        total_bytes: 0,
    })
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GitRepoStatusPayload {
    available: bool,
    is_repo: bool,
    branch: String,
    changed_count: usize,
    has_remote: bool,
    remote_url: String,
    summary: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GitQuickSyncPayload {
    ok: bool,
    committed: bool,
    pushed: bool,
    pulled: bool,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    backup_path: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    conflict_files: Vec<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GitClonePayload {
    ok: bool,
    local_path: String,
    branch: String,
    message: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GitInitLinkPayload {
    ok: bool,
    initialized: bool,
    committed: bool,
    pushed: bool,
    branch: String,
    remote_url: String,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    backup_path: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    conflict_files: Vec<String>,
}

fn validate_git_remote_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("远程仓库地址不能为空".to_string());
    }
    if trimmed.starts_with('-') {
        return Err("远程仓库地址格式不合法".to_string());
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("远程仓库地址不能包含空白或控制字符".to_string());
    }
    let is_http = trimmed.starts_with("https://") || trimmed.starts_with("http://");
    let is_ssh = trimmed.starts_with("ssh://");
    let is_scp_git = trimmed.starts_with("git@") && trimmed.contains(':') && !trimmed.contains("://");
    if !is_http && !is_ssh && !is_scp_git {
        return Err("仅支持 https://、http://、ssh:// 或 git@host:owner/repo.git 格式的仓库地址".to_string());
    }
    Ok(trimmed.to_string())
}

fn validate_git_branch_name(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 120 {
        return Err("分支名称长度不合法".to_string());
    }
    if trimmed.starts_with('-')
        || trimmed.starts_with('/')
        || trimmed.ends_with('/')
        || trimmed.starts_with('.')
        || trimmed.ends_with('.')
        || trimmed.contains("..")
        || trimmed.contains("@{")
        || trimmed.contains("//")
    {
        return Err("分支名称格式不合法".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '/'))
    {
        return Err("分支名称包含不支持的字符".to_string());
    }
    Ok(trimmed.to_string())
}

fn validate_safe_folder_segment(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || trimmed.starts_with('-')
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains(':')
        || trimmed.chars().any(|c| c.is_control())
    {
        return Err("本地目录名称不合法".to_string());
    }
    Ok(trimmed.to_string())
}

fn sanitize_remote_url_for_display(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(scheme_idx) = trimmed.find("://") {
        let after_scheme = &trimmed[scheme_idx + 3..];
        if let Some(at_idx) = after_scheme.find('@') {
            let slash_idx = after_scheme.find('/').unwrap_or(after_scheme.len());
            if at_idx < slash_idx {
                return format!("{}{}", &trimmed[..scheme_idx + 3], &after_scheme[at_idx + 1..]);
            }
        }
    }
    trimmed.to_string()
}

fn redact_git_secret(text: &str, token: Option<&str>) -> String {
    let mut cleaned = text.to_string();
    if let Some(tok) = token.map(str::trim).filter(|s| !s.is_empty()) {
        cleaned = cleaned.replace(tok, "***");
        let basic = encode_base64(format!("x-access-token:{tok}").as_bytes());
        if !basic.is_empty() {
            cleaned = cleaned.replace(&basic, "***");
        }
    }
    cleaned
}

fn run_git_cmd_with_token(
    repo_dir: &Path,
    args: &[&str],
    token: Option<&str>,
) -> Result<std::process::Output, String> {
    let mut cmd = Command::new("git");
    cmd.current_dir(repo_dir);
    if let Some(tok) = token.map(str::trim).filter(|s| !s.is_empty()) {
        let encoded = encode_base64(format!("x-access-token:{tok}").as_bytes());
        cmd.arg("-c")
            .arg(format!("http.extraheader=AUTHORIZATION: basic {encoded}"));
    }
    cmd.args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.output().map_err(|e| format!("未检测到系统 Git 命令: {e}"))
}

fn run_git_cmd(repo_dir: &Path, args: &[&str]) -> Result<std::process::Output, String> {
    run_git_cmd_with_token(repo_dir, args, None)
}

fn format_sync_timestamp_tag() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{year:04}{m:02}{d:02}-{hour:02}{minute:02}{second:02}")
}

fn git_output_err_text(out: &std::process::Output, token: Option<&str>) -> String {
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let raw = if stderr.is_empty() { stdout } else { stderr };
    redact_git_secret(&raw, token)
}

fn ensure_local_git_identity(dir: &Path) {
    let has_name = run_git_cmd(dir, &["config", "user.name"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| !String::from_utf8_lossy(&o.stdout).trim().is_empty())
        .unwrap_or(false);
    if !has_name {
        let _ = run_git_cmd(dir, &["config", "--local", "user.name", "MarkLite"]);
    }
    let has_email = run_git_cmd(dir, &["config", "user.email"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| !String::from_utf8_lossy(&o.stdout).trim().is_empty())
        .unwrap_or(false);
    if !has_email {
        let _ = run_git_cmd(dir, &["config", "--local", "user.email", "marklite@local"]);
    }
}

fn cleanup_incomplete_git_ops(dir: &Path) {
    let git_dir = dir.join(".git");
    if git_dir.join("rebase-merge").exists() || git_dir.join("rebase-apply").exists() {
        let _ = run_git_cmd(dir, &["rebase", "--abort"]);
    }
    if git_dir.join("MERGE_HEAD").exists() {
        let _ = run_git_cmd(dir, &["merge", "--abort"]);
    }
}

fn ensure_gitignore_has_backup_dir(dir: &Path) {
    let gitignore_path = dir.join(".gitignore");
    let existing = fs::read_to_string(&gitignore_path).unwrap_or_default();
    if existing.lines().any(|l| l.trim() == ".marklite-remote-backup/") {
        return;
    }
    let mut updated = existing;
    if !updated.is_empty() && !updated.ends_with('\n') {
        updated.push('\n');
    }
    updated.push_str(".marklite-remote-backup/\n");
    let _ = fs::write(&gitignore_path, updated);
}

fn ensure_repo_initialized_and_remote(
    dir: &Path,
    remote_url: Option<&str>,
    preferred_branch: Option<&str>,
    auto_init_if_missing: bool,
    token: Option<&str>,
) -> Result<(bool, String), String> {
    let target_branch = match preferred_branch.map(str::trim).filter(|s| !s.is_empty()) {
        Some(b) => Some(validate_git_branch_name(b)?),
        None => None,
    };
    let valid_remote = match remote_url.map(str::trim).filter(|s| !s.is_empty()) {
        Some(u) => Some(validate_git_remote_url(u)?),
        None => None,
    };

    let inside = run_git_cmd(dir, &["rev-parse", "--is-inside-work-tree"])?;
    let mut initialized = false;
    if !inside.status.success() {
        if !auto_init_if_missing && valid_remote.is_none() {
            return Err("当前工作区尚未初始化 Git 仓库。".to_string());
        }
        let init_out = run_git_cmd(dir, &["init"])?;
        if !init_out.status.success() {
            return Err(format!(
                "Git 初始化失败: {}",
                git_output_err_text(&init_out, token)
            ));
        }
        initialized = true;
        let init_branch = target_branch.as_deref().unwrap_or("main");
        let _ = run_git_cmd(dir, &["checkout", "-B", init_branch]);

        let gitignore_path = dir.join(".gitignore");
        if !gitignore_path.exists() {
            let _ = fs::write(
                &gitignore_path,
                ".DS_Store\nThumbs.db\n*.tmp\nnode_modules/\n.marklite-remote-backup/\n",
            );
        }
    }

    if let Some(ref url) = valid_remote {
        let current_origin = run_git_cmd(dir, &["remote", "get-url", "origin"])
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
        let remote_out = match current_origin {
            Some(ref existing) if existing == url => None,
            Some(_) => Some(run_git_cmd(dir, &["remote", "set-url", "origin", "--", url])?),
            None => Some(run_git_cmd(dir, &["remote", "add", "origin", "--", url])?),
        };
        if let Some(out) = remote_out {
            if !out.status.success() {
                return Err(format!(
                    "配置 Git 远程仓库失败: {}",
                    git_output_err_text(&out, token)
                ));
            }
        }
    }

    let current_branch = run_git_cmd(dir, &["rev-parse", "--abbrev-ref", "HEAD"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty() && s != "HEAD");

    let resolved_branch = target_branch
        .or(current_branch)
        .unwrap_or_else(|| "main".to_string());
    Ok((initialized, resolved_branch))
}

fn stage_and_commit_local_changes(
    dir: &Path,
    message: &str,
    token: Option<&str>,
) -> Result<bool, String> {
    let status_out = run_git_cmd(dir, &["status", "--porcelain"])?;
    let has_changes = String::from_utf8_lossy(&status_out.stdout)
        .lines()
        .any(|l| !l.trim().is_empty());
    if !has_changes {
        return Ok(false);
    }

    ensure_local_git_identity(dir);
    let add_out = run_git_cmd(dir, &["add", "-A"])?;
    if !add_out.status.success() {
        return Err(format!(
            "Git 暂存文件失败: {}",
            git_output_err_text(&add_out, token)
        ));
    }
    let commit_out = run_git_cmd(dir, &["commit", "-m", message])?;
    if commit_out.status.success() {
        return Ok(true);
    }
    let err = String::from_utf8_lossy(&commit_out.stderr).trim().to_string();
    let out = String::from_utf8_lossy(&commit_out.stdout).trim().to_string();
    if out.contains("nothing to commit") || err.contains("nothing to commit") {
        return Ok(false);
    }
    let detail = if err.is_empty() { out } else { err };
    Err(format!(
        "Git 提交失败: {}",
        redact_git_secret(&detail, token)
    ))
}

fn remote_branch_has_commits(
    dir: &Path,
    branch: &str,
    token: Option<&str>,
) -> Result<bool, String> {
    let ref_pattern = format!("refs/heads/{branch}");
    let out = run_git_cmd_with_token(dir, &["ls-remote", "--heads", "origin", &ref_pattern], token)?;
    if !out.status.success() {
        return Err(format!(
            "连接远程仓库失败，请检查仓库地址或 Token 权限: {}",
            git_output_err_text(&out, token)
        ));
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    Ok(!stdout.trim().is_empty())
}

fn backup_fetch_head_to_local(dir: &Path, ts: &str) -> Result<String, String> {
    // Also preserve a local Git recovery branch pointing to the previous remote commit.
    let backup_branch = format!("backup/remote-{ts}");
    let _ = run_git_cmd(dir, &["branch", "-f", &backup_branch, "FETCH_HEAD"]);

    let folder_name = dir
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "workspace".to_string());

    let mut chosen_dir: Option<PathBuf> = None;
    if let Some(parent) = dir.parent() {
        for idx in 0..20usize {
            let candidate_name = if idx == 0 {
                format!("{folder_name}_远程备份_{ts}")
            } else {
                format!("{folder_name}_远程备份_{ts}-{idx}")
            };
            let candidate = parent.join(candidate_name);
            if !candidate.exists() && fs::create_dir_all(&candidate).is_ok() {
                chosen_dir = Some(candidate);
                break;
            }
        }
    }

    let backup_dir = match chosen_dir {
        Some(p) => p,
        None => {
            ensure_gitignore_has_backup_dir(dir);
            let fallback = dir.join(".marklite-remote-backup").join(ts);
            fs::create_dir_all(&fallback)
                .map_err(|e| format!("创建远程备份目录失败: {e}"))?;
            fallback
        }
    };

    let tmp_index = std::env::temp_dir().join(format!(
        "marklite_git_backup_idx_{}_{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));

    let read_out = {
        let mut cmd = Command::new("git");
        cmd.current_dir(dir)
            .env("GIT_INDEX_FILE", &tmp_index)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GCM_INTERACTIVE", "never")
            .args(["read-tree", "FETCH_HEAD"])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.output().map_err(|e| format!("读取远程快照失败: {e}"))?
    };
    if !read_out.status.success() {
        let _ = fs::remove_file(&tmp_index);
        return Err(format!(
            "备份远程文件失败（read-tree）: {}",
            git_output_err_text(&read_out, None)
        ));
    }

    let mut prefix = clean_display_path(&backup_dir).replace('\\', "/");
    if !prefix.ends_with('/') {
        prefix.push('/');
    }
    let checkout_out = {
        let mut cmd = Command::new("git");
        cmd.current_dir(dir)
            .env("GIT_INDEX_FILE", &tmp_index)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GCM_INTERACTIVE", "never")
            .args(["checkout-index", "-a", "-f", &format!("--prefix={prefix}")])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.output().map_err(|e| format!("导出远程备份文件失败: {e}"))?
    };
    let _ = fs::remove_file(&tmp_index);
    if !checkout_out.status.success() {
        return Err(format!(
            "备份远程文件失败（checkout-index）: {}",
            git_output_err_text(&checkout_out, None)
        ));
    }

    Ok(clean_display_path(&backup_dir))
}

fn make_conflict_copy_rel_path(dir: &Path, rel_path: &str, ts: &str) -> String {
    let normalized = rel_path.replace('\\', "/");
    let (parent_prefix, file_name) = match normalized.rsplit_once('/') {
        Some((p, f)) => (format!("{p}/"), f),
        None => (String::new(), normalized.as_str()),
    };
    let (stem, ext) = match file_name.rfind('.') {
        Some(dot_idx) if dot_idx > 0 => (&file_name[..dot_idx], &file_name[dot_idx..]),
        _ => (file_name, ""),
    };
    for idx in 0..100usize {
        let suffix = if idx == 0 {
            format!(".remote-conflict-{ts}")
        } else {
            format!(".remote-conflict-{ts}-{idx}")
        };
        let candidate_rel = format!("{parent_prefix}{stem}{suffix}{ext}");
        let candidate_abs = dir.join(candidate_rel.replace('/', std::path::MAIN_SEPARATOR_STR));
        if !candidate_abs.exists() {
            return candidate_rel;
        }
    }
    format!("{parent_prefix}{stem}.remote-conflict-{ts}-copy{ext}")
}

fn resolve_merge_conflicts_keep_both(
    dir: &Path,
    ts: &str,
    token: Option<&str>,
) -> Result<Vec<String>, String> {
    let list_out = run_git_cmd(
        dir,
        &["-c", "core.quotepath=false", "diff", "--name-only", "--diff-filter=U", "-z"],
    )?;
    if !list_out.status.success() {
        let _ = run_git_cmd(dir, &["merge", "--abort"]);
        return Err(format!(
            "读取冲突文件列表失败: {}",
            git_output_err_text(&list_out, token)
        ));
    }

    let conflict_paths: Vec<String> = list_out
        .stdout
        .split(|&b| b == 0)
        .filter(|slice| !slice.is_empty())
        .map(|slice| String::from_utf8_lossy(slice).into_owned())
        .collect();

    let mut preserved_copies: Vec<String> = Vec::new();
    for rel_path in &conflict_paths {
        let stage2_spec = format!(":2:{rel_path}");
        let stage3_spec = format!(":3:{rel_path}");
        let ours = run_git_cmd(dir, &["show", &stage2_spec])
            .ok()
            .filter(|o| o.status.success())
            .map(|o| o.stdout);
        let theirs = run_git_cmd(dir, &["show", &stage3_spec])
            .ok()
            .filter(|o| o.status.success())
            .map(|o| o.stdout);

        let target_abs = dir.join(rel_path.replace('/', std::path::MAIN_SEPARATOR_STR));
        match (ours, theirs) {
            (Some(ours_bytes), Some(theirs_bytes)) => {
                if let Some(parent) = target_abs.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                fs::write(&target_abs, &ours_bytes)
                    .map_err(|e| format!("保留本地冲突文件失败 ({rel_path}): {e}"))?;

                let copy_rel = make_conflict_copy_rel_path(dir, rel_path, ts);
                let copy_abs = dir.join(copy_rel.replace('/', std::path::MAIN_SEPARATOR_STR));
                if let Some(parent) = copy_abs.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                fs::write(&copy_abs, &theirs_bytes)
                    .map_err(|e| format!("保存远程冲突副本失败 ({copy_rel}): {e}"))?;

                let add_out = run_git_cmd(dir, &["add", "--", rel_path.as_str(), copy_rel.as_str()])?;
                if !add_out.status.success() {
                    let _ = run_git_cmd(dir, &["merge", "--abort"]);
                    return Err(format!(
                        "暂存双份冲突文件失败: {}",
                        git_output_err_text(&add_out, token)
                    ));
                }
                preserved_copies.push(copy_rel);
            }
            (Some(ours_bytes), None) => {
                if let Some(parent) = target_abs.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                fs::write(&target_abs, &ours_bytes)
                    .map_err(|e| format!("保留本地文件失败 ({rel_path}): {e}"))?;
                let _ = run_git_cmd(dir, &["add", "--", rel_path.as_str()]);
            }
            (None, Some(theirs_bytes)) => {
                if let Some(parent) = target_abs.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                fs::write(&target_abs, &theirs_bytes)
                    .map_err(|e| format!("保留远程文件失败 ({rel_path}): {e}"))?;
                let _ = run_git_cmd(dir, &["add", "--", rel_path.as_str()]);
            }
            (None, None) => {
                let _ = run_git_cmd(dir, &["rm", "-f", "--ignore-unmatch", "--", rel_path.as_str()]);
            }
        }
    }

    let remaining_unmerged = run_git_cmd(dir, &["ls-files", "-u"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| !String::from_utf8_lossy(&o.stdout).trim().is_empty())
        .unwrap_or(false);
    if remaining_unmerged {
        let _ = run_git_cmd(dir, &["add", "-A"]);
    }

    ensure_local_git_identity(dir);
    let commit_out = run_git_cmd(
        dir,
        &[
            "commit",
            "--no-edit",
            "-m",
            "chore(marklite): auto-merge remote changes (keep both conflicting files)",
        ],
    )?;
    if !commit_out.status.success() {
        let err = git_output_err_text(&commit_out, token);
        let _ = run_git_cmd(dir, &["merge", "--abort"]);
        return Err(format!("自动合并冲突提交失败: {err}"));
    }

    Ok(preserved_copies)
}

struct SmartPushOutcome {
    initialized: bool,
    committed: bool,
    pulled: bool,
    pushed: bool,
    branch: String,
    remote_url: String,
    backup_path: Option<String>,
    conflict_files: Vec<String>,
    message: String,
}

fn smart_sync_push_to_remote(
    dir: &Path,
    remote_url: Option<&str>,
    preferred_branch: Option<&str>,
    commit_message: &str,
    auto_init_if_missing: bool,
    push_now: bool,
    token: Option<&str>,
) -> Result<SmartPushOutcome, String> {
    cleanup_incomplete_git_ops(dir);

    let (initialized, target_branch) = ensure_repo_initialized_and_remote(
        dir,
        remote_url,
        preferred_branch,
        auto_init_if_missing,
        token,
    )?;

    let committed = stage_and_commit_local_changes(dir, commit_message, token)?;

    let resolved_remote = run_git_cmd(dir, &["remote", "get-url", "origin"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| sanitize_remote_url_for_display(&String::from_utf8_lossy(&o.stdout)))
        .unwrap_or_default();

    let has_origin = !resolved_remote.is_empty();
    let has_head = run_git_cmd(dir, &["rev-parse", "--verify", "HEAD"])
        .map(|o| o.status.success())
        .unwrap_or(false);

    if !push_now || !has_origin {
        let message = if !has_origin {
            if committed {
                "已完成本地 Git 提交（当前仓库尚未配置远程 origin）".to_string()
            } else if initialized {
                format!("已完成本地 Git 仓库初始化（分支 {target_branch}）")
            } else {
                "工作区无新增变更，已是最新状态".to_string()
            }
        } else {
            format!("已完成本地 Git 初始化并关联远程 origin（分支 {target_branch}）")
        };
        return Ok(SmartPushOutcome {
            initialized,
            committed,
            pulled: false,
            pushed: false,
            branch: target_branch,
            remote_url: resolved_remote,
            backup_path: None,
            conflict_files: Vec::new(),
            message,
        });
    }

    if !has_head {
        return Ok(SmartPushOutcome {
            initialized,
            committed,
            pulled: false,
            pushed: false,
            branch: target_branch,
            remote_url: resolved_remote,
            backup_path: None,
            conflict_files: Vec::new(),
            message: "当前目录暂无可提交推送的文件，请先新建或放入文档后再同步".to_string(),
        });
    }

    let push_refspec = format!("HEAD:{target_branch}");
    let remote_has_commits = remote_branch_has_commits(dir, &target_branch, token)?;
    if !remote_has_commits {
        let push_out = run_git_cmd_with_token(
            dir,
            &["push", "-u", "origin", &push_refspec],
            token,
        )?;
        if !push_out.status.success() {
            return Err(format!(
                "Git 推送远程失败: {}",
                git_output_err_text(&push_out, token)
            ));
        }
        return Ok(SmartPushOutcome {
            initialized,
            committed,
            pulled: false,
            pushed: true,
            branch: target_branch.clone(),
            remote_url: resolved_remote,
            backup_path: None,
            conflict_files: Vec::new(),
            message: format!("已将本地文件推送到远程仓库 {target_branch} 分支"),
        });
    }

    // Remote branch exists: fetch FETCH_HEAD first to compare history safely.
    let fetch_out = run_git_cmd_with_token(dir, &["fetch", "origin", &target_branch], token)?;
    if !fetch_out.status.success() {
        return Err(format!(
            "拉取远程分支信息失败: {}",
            git_output_err_text(&fetch_out, token)
        ));
    }

    let local_oid = run_git_cmd(dir, &["rev-parse", "HEAD"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default();
    let remote_oid = run_git_cmd(dir, &["rev-parse", "FETCH_HEAD"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default();

    if !local_oid.is_empty() && local_oid == remote_oid {
        let upstream = format!("origin/{target_branch}");
        let _ = run_git_cmd(dir, &["branch", "--set-upstream-to", &upstream]);
        return Ok(SmartPushOutcome {
            initialized,
            committed,
            pulled: true,
            pushed: false,
            branch: target_branch,
            remote_url: resolved_remote,
            backup_path: None,
            conflict_files: Vec::new(),
            message: "本地与远程仓库内容已完全一致，无需重复推送".to_string(),
        });
    }

    // Fast path: remote commit is already an ancestor of local HEAD -> normal push.
    let is_fast_forward = run_git_cmd(dir, &["merge-base", "--is-ancestor", "FETCH_HEAD", "HEAD"])
        .map(|o| o.status.success())
        .unwrap_or(false);
    if is_fast_forward {
        let push_out = run_git_cmd_with_token(
            dir,
            &["push", "-u", "origin", &push_refspec],
            token,
        )?;
        if !push_out.status.success() {
            return Err(format!(
                "Git 推送远程失败: {}",
                git_output_err_text(&push_out, token)
            ));
        }
        return Ok(SmartPushOutcome {
            initialized,
            committed,
            pulled: false,
            pushed: true,
            branch: target_branch.clone(),
            remote_url: resolved_remote,
            backup_path: None,
            conflict_files: Vec::new(),
            message: format!("已完成提交并推送至远程 {target_branch} 分支"),
        });
    }

    // Check whether local and remote share any common history.
    let has_common_ancestor = run_git_cmd(dir, &["merge-base", "HEAD", "FETCH_HEAD"])
        .map(|o| o.status.success())
        .unwrap_or(false);

    let ts = format_sync_timestamp_tag();
    if !has_common_ancestor {
        // Completely unrelated histories:
        // 1) Export remote FETCH_HEAD snapshot to a local backup folder (and local backup branch)
        // 2) Only after backup succeeds, force-push local HEAD to remote.
        let backup_dir = backup_fetch_head_to_local(dir, &ts)?;
        let force_push_out = run_git_cmd_with_token(
            dir,
            &["push", "--force", "-u", "origin", &push_refspec],
            token,
        )?;
        if !force_push_out.status.success() {
            return Err(format!(
                "已将远程旧内容备份至 {backup_dir}，但强制推送失败: {}",
                git_output_err_text(&force_push_out, token)
            ));
        }
        return Ok(SmartPushOutcome {
            initialized,
            committed,
            pulled: true,
            pushed: true,
            branch: target_branch.clone(),
            remote_url: resolved_remote,
            backup_path: Some(backup_dir.clone()),
            conflict_files: Vec::new(),
            message: format!(
                "本地与远程历史完全不匹配：已将远程原内容完整备份至 {backup_dir}，并将本地内容强制推送到 {target_branch} 分支"
            ),
        });
    }

    // Related histories with divergence: merge remote changes; on any file conflict, keep both versions!
    ensure_local_git_identity(dir);
    let merge_out = run_git_cmd(dir, &["merge", "--no-edit", "FETCH_HEAD"])?;
    let mut conflict_files: Vec<String> = Vec::new();
    if !merge_out.status.success() {
        if dir.join(".git").join("MERGE_HEAD").exists() {
            conflict_files = resolve_merge_conflicts_keep_both(dir, &ts, token)?;
        } else {
            return Err(format!(
                "合并远程更新失败: {}",
                git_output_err_text(&merge_out, token)
            ));
        }
    }

    let push_out = run_git_cmd_with_token(dir, &["push", "-u", "origin", &push_refspec], token)?;
    if !push_out.status.success() {
        return Err(format!(
            "Git 推送远程失败: {}",
            git_output_err_text(&push_out, token)
        ));
    }

    let message = if !conflict_files.is_empty() {
        let preview = conflict_files
            .iter()
            .take(3)
            .cloned()
            .collect::<Vec<_>>()
            .join("、");
        let more = if conflict_files.len() > 3 {
            format!(" 等 {} 个文件", conflict_files.len())
        } else {
            String::new()
        };
        format!(
            "检测到部分文件冲突，已自动保留本地与远程双份文件（远程副本：{preview}{more}）并推送至 {target_branch}"
        )
    } else {
        format!("已自动合并远程更新并推送至 {target_branch} 分支")
    };

    Ok(SmartPushOutcome {
        initialized,
        committed,
        pulled: true,
        pushed: true,
        branch: target_branch,
        remote_url: resolved_remote,
        backup_path: None,
        conflict_files,
        message,
    })
}

#[tauri::command]
fn git_repo_status(repo_dir: String) -> Result<GitRepoStatusPayload, String> {
    let dir = PathBuf::from(repo_dir.trim());
    if !dir.is_dir() {
        return Ok(GitRepoStatusPayload {
            available: false,
            is_repo: false,
            branch: String::new(),
            changed_count: 0,
            has_remote: false,
            remote_url: String::new(),
            summary: "工作区目录不存在".to_string(),
        });
    }
    let Ok(ver_out) = run_git_cmd(&dir, &["--version"]) else {
        return Ok(GitRepoStatusPayload {
            available: false,
            is_repo: false,
            branch: String::new(),
            changed_count: 0,
            has_remote: false,
            remote_url: String::new(),
            summary: "系统未安装 Git".to_string(),
        });
    };
    if !ver_out.status.success() {
        return Ok(GitRepoStatusPayload {
            available: false,
            is_repo: false,
            branch: String::new(),
            changed_count: 0,
            has_remote: false,
            remote_url: String::new(),
            summary: "系统 Git 不可用".to_string(),
        });
    }
    let inside_out = run_git_cmd(&dir, &["rev-parse", "--is-inside-work-tree"])?;
    if !inside_out.status.success() {
        return Ok(GitRepoStatusPayload {
            available: true,
            is_repo: false,
            branch: String::new(),
            changed_count: 0,
            has_remote: false,
            remote_url: String::new(),
            summary: "当前工作区尚未初始化 Git 仓库".to_string(),
        });
    }

    let branch = run_git_cmd(&dir, &["rev-parse", "--abbrev-ref", "HEAD"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "main".to_string());

    let changed_count = run_git_cmd(&dir, &["status", "--porcelain"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .filter(|l| !l.trim().is_empty())
                .count()
        })
        .unwrap_or(0);

    let remote_url = run_git_cmd(&dir, &["remote", "get-url", "origin"])
        .ok()
        .filter(|o| o.status.success())
        .map(|o| sanitize_remote_url_for_display(&String::from_utf8_lossy(&o.stdout)))
        .unwrap_or_default();

    let has_remote = !remote_url.is_empty()
        || run_git_cmd(&dir, &["remote"])
            .ok()
            .filter(|o| o.status.success())
            .map(|o| !String::from_utf8_lossy(&o.stdout).trim().is_empty())
            .unwrap_or(false);

    let remote_note = if has_remote {
        "已关联远程"
    } else {
        "仅本地仓库"
    };
    let summary = if changed_count == 0 {
        format!("分支 {branch} · 工作区干净（{remote_note}）")
    } else {
        format!("分支 {branch} · {changed_count} 项变更待同步（{remote_note}）")
    };

    Ok(GitRepoStatusPayload {
        available: true,
        is_repo: true,
        branch,
        changed_count,
        has_remote,
        remote_url,
        summary,
    })
}

#[tauri::command]
async fn git_quick_sync(
    repo_dir: String,
    commit_message: Option<String>,
    token: Option<String>,
    remote_url: Option<String>,
    branch: Option<String>,
) -> Result<GitQuickSyncPayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = PathBuf::from(repo_dir.trim());
        let token_ref = token.as_deref().map(str::trim).filter(|s| !s.is_empty());
        let remote_ref = remote_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let branch_ref = branch.as_deref().map(str::trim).filter(|s| !s.is_empty());
        if !dir.is_dir() {
            return Err("工作区目录不存在。".to_string());
        }
        let msg = commit_message
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("chore(marklite): quick sync notes");

        let outcome = smart_sync_push_to_remote(
            &dir,
            remote_ref,
            branch_ref,
            msg,
            remote_ref.is_some(),
            true,
            token_ref,
        )?;

        Ok(GitQuickSyncPayload {
            ok: true,
            committed: outcome.committed,
            pushed: outcome.pushed,
            pulled: outcome.pulled,
            message: outcome.message,
            backup_path: outcome.backup_path,
            conflict_files: outcome.conflict_files,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn git_pull_repo(
    repo_dir: String,
    branch: Option<String>,
    token: Option<String>,
    remote_url: Option<String>,
) -> Result<GitQuickSyncPayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = PathBuf::from(repo_dir.trim());
        let token_ref = token.as_deref().map(str::trim).filter(|s| !s.is_empty());
        let remote_ref = remote_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let branch_ref = branch.as_deref().map(str::trim).filter(|s| !s.is_empty());
        if !dir.is_dir() {
            return Err("工作区目录不存在。".to_string());
        }

        cleanup_incomplete_git_ops(&dir);
        let (_initialized, target_branch) = ensure_repo_initialized_and_remote(
            &dir,
            remote_ref,
            branch_ref,
            remote_ref.is_some(),
            token_ref,
        )?;

        let has_origin = run_git_cmd(&dir, &["remote", "get-url", "origin"])
            .map(|o| o.status.success())
            .unwrap_or(false);
        if !has_origin {
            return Err("当前工作区尚未关联远程仓库，请先填写 GitHub 仓库地址。".to_string());
        }

        let remote_has_commits = remote_branch_has_commits(&dir, &target_branch, token_ref)?;
        if !remote_has_commits {
            return Ok(GitQuickSyncPayload {
                ok: true,
                committed: false,
                pushed: false,
                pulled: false,
                message: format!(
                    "远程仓库 {target_branch} 分支目前为空，暂无可拉取内容；可直接点击「推送到远程」上传本地文件"
                ),
                backup_path: None,
                conflict_files: Vec::new(),
            });
        }

        let fetch_out = run_git_cmd_with_token(&dir, &["fetch", "origin", &target_branch], token_ref)?;
        if !fetch_out.status.success() {
            return Err(format!(
                "Git 拉取远程失败: {}",
                git_output_err_text(&fetch_out, token_ref)
            ));
        }

        let committed = stage_and_commit_local_changes(
            &dir,
            "chore(marklite): save local changes before pull",
            token_ref,
        )?;

        let has_head = run_git_cmd(&dir, &["rev-parse", "--verify", "HEAD"])
            .map(|o| o.status.success())
            .unwrap_or(false);
        if !has_head {
            let co_out = run_git_cmd(&dir, &["checkout", "-B", &target_branch, "FETCH_HEAD"])?;
            if !co_out.status.success() {
                return Err(format!(
                    "检出远程文件失败: {}",
                    git_output_err_text(&co_out, token_ref)
                ));
            }
            let upstream = format!("origin/{target_branch}");
            let _ = run_git_cmd(&dir, &["branch", "--set-upstream-to", &upstream]);
            return Ok(GitQuickSyncPayload {
                ok: true,
                committed,
                pushed: false,
                pulled: true,
                message: format!("已从远程 {target_branch} 分支拉取全部文件"),
                backup_path: None,
                conflict_files: Vec::new(),
            });
        }

        let local_oid = run_git_cmd(&dir, &["rev-parse", "HEAD"])
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .unwrap_or_default();
        let remote_oid = run_git_cmd(&dir, &["rev-parse", "FETCH_HEAD"])
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .unwrap_or_default();
        if !local_oid.is_empty() && local_oid == remote_oid {
            return Ok(GitQuickSyncPayload {
                ok: true,
                committed,
                pushed: false,
                pulled: true,
                message: "本地已是远程最新内容".to_string(),
                backup_path: None,
                conflict_files: Vec::new(),
            });
        }

        let has_common_ancestor = run_git_cmd(&dir, &["merge-base", "HEAD", "FETCH_HEAD"])
            .map(|o| o.status.success())
            .unwrap_or(false);

        ensure_local_git_identity(&dir);
        let merge_out = if has_common_ancestor {
            run_git_cmd(&dir, &["merge", "--no-edit", "FETCH_HEAD"])?
        } else {
            run_git_cmd(
                &dir,
                &["merge", "--allow-unrelated-histories", "--no-edit", "FETCH_HEAD"],
            )?
        };

        let mut conflict_files: Vec<String> = Vec::new();
        if !merge_out.status.success() {
            if dir.join(".git").join("MERGE_HEAD").exists() {
                let ts = format_sync_timestamp_tag();
                conflict_files = resolve_merge_conflicts_keep_both(&dir, &ts, token_ref)?;
            } else {
                return Err(format!(
                    "合并远程内容失败: {}",
                    git_output_err_text(&merge_out, token_ref)
                ));
            }
        }

        let message = if !conflict_files.is_empty() {
            let preview = conflict_files
                .iter()
                .take(3)
                .cloned()
                .collect::<Vec<_>>()
                .join("、");
            let more = if conflict_files.len() > 3 {
                format!(" 等 {} 个文件", conflict_files.len())
            } else {
                String::new()
            };
            format!(
                "已拉取远程更新；检测到冲突文件，已自动保留双份（远程副本：{preview}{more}）"
            )
        } else {
            format!("已通过本地 Git 拉取并合并远程 {target_branch} 最新内容")
        };

        Ok(GitQuickSyncPayload {
            ok: true,
            committed,
            pushed: false,
            pulled: true,
            message,
            backup_path: None,
            conflict_files,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn git_clone_repo(
    remote_url: String,
    parent_dir: String,
    folder_name: Option<String>,
    branch: Option<String>,
    token: Option<String>,
) -> Result<GitClonePayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let valid_url = validate_git_remote_url(&remote_url)?;
        let parent = PathBuf::from(parent_dir.trim());
        let token_ref = token.as_deref().map(str::trim).filter(|s| !s.is_empty());
        if !parent.is_dir() {
            return Err("请选择有效的本地保存目录。".to_string());
        }

        let derived_name = valid_url
            .trim_end_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or("repository")
            .trim_end_matches(".git");
        let target_segment = match folder_name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(name) => validate_safe_folder_segment(name)?,
            None => validate_safe_folder_segment(derived_name)?,
        };
        let target_path = parent.join(&target_segment);
        if target_path.exists() {
            return Err(format!(
                "目标目录已存在: {}，请换一个目录名或直接打开该目录。",
                clean_display_path(&target_path)
            ));
        }

        let clean_branch = match branch.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(b) => Some(validate_git_branch_name(b)?),
            None => None,
        };

        let mut args: Vec<String> = vec!["clone".to_string()];
        if let Some(ref b) = clean_branch {
            args.push("--branch".to_string());
            args.push(b.clone());
        }
        args.push("--".to_string());
        args.push(valid_url);
        args.push(target_segment);

        let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
        let out = run_git_cmd_with_token(&parent, &arg_refs, token_ref)?;
        if !out.status.success() {
            let err = redact_git_secret(&String::from_utf8_lossy(&out.stderr), token_ref);
            return Err(format!("Git 克隆仓库失败: {}", err.trim()));
        }

        let detected_branch = run_git_cmd(&target_path, &["rev-parse", "--abbrev-ref", "HEAD"])
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .filter(|s| !s.is_empty())
            .or(clean_branch)
            .unwrap_or_else(|| "main".to_string());

        Ok(GitClonePayload {
            ok: true,
            local_path: clean_display_path(&target_path),
            branch: detected_branch,
            message: "已成功通过本地 Git 克隆仓库并挂载到工作区".to_string(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn git_init_and_link_remote(
    repo_dir: String,
    remote_url: Option<String>,
    branch: Option<String>,
    commit_message: Option<String>,
    token: Option<String>,
    push_now: Option<bool>,
) -> Result<GitInitLinkPayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = PathBuf::from(repo_dir.trim());
        let token_ref = token.as_deref().map(str::trim).filter(|s| !s.is_empty());
        let remote_ref = remote_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let branch_ref = branch.as_deref().map(str::trim).filter(|s| !s.is_empty());
        if !dir.is_dir() {
            return Err("工作区目录不存在。".to_string());
        }
        let msg = commit_message
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("chore(marklite): initial sync");

        let outcome = smart_sync_push_to_remote(
            &dir,
            remote_ref,
            branch_ref,
            msg,
            true,
            push_now.unwrap_or(true) && remote_ref.is_some(),
            token_ref,
        )?;

        Ok(GitInitLinkPayload {
            ok: true,
            initialized: outcome.initialized,
            committed: outcome.committed,
            pushed: outcome.pushed,
            branch: outcome.branch,
            remote_url: outcome.remote_url,
            message: outcome.message,
            backup_path: outcome.backup_path,
            conflict_files: outcome.conflict_files,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_sync_parent_directory(
    app: tauri::AppHandle,
    default_dir: Option<String>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file().set_title("选择克隆保存目录");
        if let Some(ref d) = default_dir {
            let p = Path::new(d.trim());
            if p.is_dir() {
                builder = builder.set_directory(p);
            }
        } else if let Ok(doc_dir) = app.path().document_dir() {
            if doc_dir.is_dir() {
                builder = builder.set_directory(doc_dir);
            }
        }
        let Some(folder) = builder.blocking_pick_folder() else {
            return Ok(None);
        };
        let path = folder.into_path().map_err(|e| e.to_string())?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_launch_directory(
    app: tauri::AppHandle,
    title: Option<String>,
    default_dir: Option<String>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dialog_title = title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("选择项目或服务工作目录")
            .to_string();
        let mut builder = app.dialog().file().set_title(&dialog_title);
        if let Some(ref d) = default_dir {
            let p = Path::new(d.trim());
            if p.is_dir() {
                builder = builder.set_directory(p);
            }
        } else if let Ok(doc_dir) = app.path().document_dir() {
            if doc_dir.is_dir() {
                builder = builder.set_directory(doc_dir);
            }
        }
        let Some(folder) = builder.blocking_pick_folder() else {
            return Ok(None);
        };
        let path = folder.into_path().map_err(|e| e.to_string())?;
        Ok(Some(clean_display_path(&path)))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn launch_start_service(
    app: tauri::AppHandle,
    spec: LaunchStartSpec,
) -> Result<LaunchServiceRuntimeState, String> {
    let mgr = app.state::<LaunchManagerState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || mgr.start_service(&app, spec))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn launch_stop_service(
    app: tauri::AppHandle,
    service_key: String,
    port: Option<u16>,
) -> Result<LaunchServiceRuntimeState, String> {
    let mgr = app.state::<LaunchManagerState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || mgr.stop_service(&app, &service_key, port))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn launch_restart_service(
    app: tauri::AppHandle,
    spec: LaunchStartSpec,
) -> Result<LaunchServiceRuntimeState, String> {
    let mgr = app.state::<LaunchManagerState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _ = mgr.stop_service(&app, &spec.service_key, spec.port);
        std::thread::sleep(std::time::Duration::from_millis(220));
        mgr.start_service(&app, spec)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn launch_get_snapshot(
    app: tauri::AppHandle,
    queries: Vec<LaunchSnapshotQuery>,
) -> Result<Vec<LaunchServiceRuntimeState>, String> {
    let mgr = app.state::<LaunchManagerState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || mgr.get_snapshot(queries))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn launch_get_logs(
    state: tauri::State<'_, LaunchManagerState>,
    service_key: String,
    since_seq: Option<u64>,
) -> Vec<LaunchLogLine> {
    state.get_logs(&service_key, since_seq.unwrap_or(0))
}

#[tauri::command]
fn launch_clear_logs(state: tauri::State<'_, LaunchManagerState>, service_key: String) {
    state.clear_logs(&service_key);
}

#[tauri::command]
async fn launch_run_action(
    app: tauri::AppHandle,
    spec: LaunchActionSpec,
) -> Result<LaunchActionResult, String> {
    let mgr = app.state::<LaunchManagerState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || mgr.run_action(&app, spec))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn launch_scan_project_dir(root_dir: String) -> Result<LaunchScannedProject, String> {
    tauri::async_runtime::spawn_blocking(move || scan_project_directory(&root_dir))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn launch_open_in_terminal(cwd: String) -> Result<bool, String> {
    open_directory_in_terminal(&cwd)
}

#[tauri::command]
fn launch_open_in_editor(cwd: String) -> Result<bool, String> {
    open_directory_in_editor(&cwd)
}

#[tauri::command]
fn launch_list_running(
    state: tauri::State<'_, LaunchManagerState>,
) -> Vec<LaunchServiceRuntimeState> {
    state.list_active_managed()
}

#[tauri::command]
async fn launch_stop_all(app: tauri::AppHandle) -> Result<usize, String> {
    let mgr = app.state::<LaunchManagerState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || mgr.shutdown_all_with_notify(&app))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn launch_get_git_branches(dirs: Vec<String>) -> Vec<LaunchGitBranchInfo> {
    query_git_branches(dirs)
}

#[tauri::command]
async fn launch_list_git_branches(dir: String) -> Result<LaunchGitBranchList, String> {
    tauri::async_runtime::spawn_blocking(move || list_git_branches(&dir))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn launch_fetch_git_remotes(dir: String) -> Result<LaunchGitBranchList, String> {
    tauri::async_runtime::spawn_blocking(move || fetch_git_remotes(&dir))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn launch_checkout_git_branch(
    dir: String,
    branch: String,
    is_remote: Option<bool>,
) -> Result<LaunchGitBranchInfo, String> {
    let remote = is_remote.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || checkout_git_branch(&dir, &branch, remote))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn launch_pull_git_branch(dir: String) -> Result<LaunchGitPullResult, String> {
    tauri::async_runtime::spawn_blocking(move || pull_git_branch(&dir))
        .await
        .map_err(|e| e.to_string())?
}

fn validate_webdav_http_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if !trimmed.starts_with("https://") && !trimmed.starts_with("http://") {
        return Err("WebDAV 地址必须以 https:// 或 http:// 开头".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c == '"') {
        return Err("WebDAV 地址包含非法字符".to_string());
    }
    Ok(trimmed.to_string())
}

#[cfg(not(windows))]
fn escape_curl_cfg_str(raw: &str) -> String {
    raw.replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\r', "")
        .replace('\n', "")
}

#[tauri::command]
async fn webdav_put_binary(
    target_url: String,
    collection_url: Option<String>,
    username: Option<String>,
    password: Option<String>,
    base64_data: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_target = validate_webdav_http_url(&target_url)?;
        let clean_col = match collection_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(u) => Some(validate_webdav_http_url(u)?),
            None => None,
        };
        let bytes = decode_base64(&base64_data)?;
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let temp_file = std::env::temp_dir().join(format!(
            "marklite_webdav_put_{}_{}.zip",
            std::process::id(),
            ts
        ));
        fs::write(&temp_file, &bytes).map_err(|e| format!("写入临时备份文件失败: {e}"))?;

        let user = username.unwrap_or_default();
        let pass = password.unwrap_or_default();

        let res: Result<(), String> = (|| {
            #[cfg(windows)]
            {
                let script = r#"
$ErrorActionPreference = 'Stop'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]'Tls12,Tls13'
} catch {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}
$headers = @{}
if ($env:MARKLITE_WEBDAV_USER) {
  $pair = "$($env:MARKLITE_WEBDAV_USER):$($env:MARKLITE_WEBDAV_PASS)"
  $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($pair))
  $headers['Authorization'] = "Basic $b64"
}
if ($env:MARKLITE_WEBDAV_COL) {
  try {
    Invoke-WebRequest -UseBasicParsing -Uri $env:MARKLITE_WEBDAV_COL -Method 'MKCOL' -Headers $headers -TimeoutSec 30 | Out-Null
  } catch {}
}
Invoke-WebRequest -UseBasicParsing -Uri $env:MARKLITE_WEBDAV_URL -Method Put -InFile $env:MARKLITE_WEBDAV_FILE -ContentType 'application/zip' -Headers $headers -TimeoutSec 120 | Out-Null
"#;
                let mut cmd = Command::new("powershell.exe");
                cmd.args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    script,
                ])
                .env("MARKLITE_WEBDAV_URL", &clean_target)
                .env("MARKLITE_WEBDAV_COL", clean_col.as_deref().unwrap_or(""))
                .env("MARKLITE_WEBDAV_USER", &user)
                .env("MARKLITE_WEBDAV_PASS", &pass)
                .env("MARKLITE_WEBDAV_FILE", &temp_file)
                .creation_flags(CREATE_NO_WINDOW);
                let out = cmd
                    .output()
                    .map_err(|e| format!("调用系统 HTTP 上传失败: {e}"))?;
                if !out.status.success() {
                    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    return Err(if err.is_empty() {
                        "WebDAV 上传失败，请检查服务地址与应用密码".to_string()
                    } else {
                        format!("WebDAV 上传失败: {err}")
                    });
                }
                Ok(())
            }

            #[cfg(not(windows))]
            {
                if let Some(ref col) = clean_col {
                    let mut mk = Command::new("curl");
                    mk.args([
                        "-sS",
                        "--connect-timeout",
                        "15",
                        "--max-time",
                        "30",
                        "-X",
                        "MKCOL",
                        "--config",
                        "-",
                    ])
                    .stdin(Stdio::piped())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null());
                    if let Ok(mut child) = mk.spawn() {
                        if let Some(mut stdin) = child.stdin.take() {
                            let mut cfg = format!("url = \"{}\"\n", escape_curl_cfg_str(col));
                            if !user.is_empty() {
                                cfg.push_str(&format!(
                                    "user = \"{}:{}\"\n",
                                    escape_curl_cfg_str(&user),
                                    escape_curl_cfg_str(&pass)
                                ));
                            }
                            let _ = stdin.write_all(cfg.as_bytes());
                        }
                        let _ = child.wait();
                    }
                }

                let mut put_cmd = Command::new("curl");
                put_cmd
                    .args([
                        "-fsSL",
                        "--connect-timeout",
                        "20",
                        "--max-time",
                        "120",
                        "-H",
                        "Content-Type: application/zip",
                        "-T",
                    ])
                    .arg(&temp_file)
                    .args(["--config", "-"])
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::piped());

                let mut child = put_cmd
                    .spawn()
                    .map_err(|e| format!("调用 curl 上传 WebDAV 失败: {e}"))?;
                if let Some(mut stdin) = child.stdin.take() {
                    let mut cfg = format!("url = \"{}\"\n", escape_curl_cfg_str(&clean_target));
                    if !user.is_empty() {
                        cfg.push_str(&format!(
                            "user = \"{}:{}\"\n",
                            escape_curl_cfg_str(&user),
                            escape_curl_cfg_str(&pass)
                        ));
                    }
                    let _ = stdin.write_all(cfg.as_bytes());
                }
                let out = child
                    .wait_with_output()
                    .map_err(|e| format!("等待 WebDAV 上传完成失败: {e}"))?;
                if !out.status.success() {
                    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    return Err(if err.is_empty() {
                        "WebDAV 上传失败，请检查服务地址与应用密码".to_string()
                    } else {
                        format!("WebDAV 上传失败: {err}")
                    });
                }
                Ok(())
            }
        })();

        let _ = fs::remove_file(&temp_file);
        res
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn webdav_get_binary(
    target_url: String,
    username: Option<String>,
    password: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_target = validate_webdav_http_url(&target_url)?;
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let temp_file = std::env::temp_dir().join(format!(
            "marklite_webdav_get_{}_{}.zip",
            std::process::id(),
            ts
        ));
        let user = username.unwrap_or_default();
        let pass = password.unwrap_or_default();

        let res: Result<String, String> = (|| {
            #[cfg(windows)]
            {
                let script = r#"
$ErrorActionPreference = 'Stop'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]'Tls12,Tls13'
} catch {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}
$headers = @{}
if ($env:MARKLITE_WEBDAV_USER) {
  $pair = "$($env:MARKLITE_WEBDAV_USER):$($env:MARKLITE_WEBDAV_PASS)"
  $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($pair))
  $headers['Authorization'] = "Basic $b64"
}
Invoke-WebRequest -UseBasicParsing -Uri $env:MARKLITE_WEBDAV_URL -Method Get -OutFile $env:MARKLITE_WEBDAV_FILE -Headers $headers -TimeoutSec 120 | Out-Null
"#;
                let mut cmd = Command::new("powershell.exe");
                cmd.args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    script,
                ])
                .env("MARKLITE_WEBDAV_URL", &clean_target)
                .env("MARKLITE_WEBDAV_USER", &user)
                .env("MARKLITE_WEBDAV_PASS", &pass)
                .env("MARKLITE_WEBDAV_FILE", &temp_file)
                .creation_flags(CREATE_NO_WINDOW);
                let out = cmd
                    .output()
                    .map_err(|e| format!("调用系统 HTTP 拉取失败: {e}"))?;
                if !out.status.success() {
                    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    return Err(if err.is_empty() {
                        "WebDAV 拉取失败，请确认云端已存在备份包".to_string()
                    } else {
                        format!("WebDAV 拉取失败: {err}")
                    });
                }
            }

            #[cfg(not(windows))]
            {
                let mut get_cmd = Command::new("curl");
                get_cmd
                    .args([
                        "-fsSL",
                        "--connect-timeout",
                        "20",
                        "--max-time",
                        "120",
                        "-o",
                    ])
                    .arg(&temp_file)
                    .args(["--config", "-"])
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::piped());

                let mut child = get_cmd
                    .spawn()
                    .map_err(|e| format!("调用 curl 拉取 WebDAV 失败: {e}"))?;
                if let Some(mut stdin) = child.stdin.take() {
                    let mut cfg = format!("url = \"{}\"\n", escape_curl_cfg_str(&clean_target));
                    if !user.is_empty() {
                        cfg.push_str(&format!(
                            "user = \"{}:{}\"\n",
                            escape_curl_cfg_str(&user),
                            escape_curl_cfg_str(&pass)
                        ));
                    }
                    let _ = stdin.write_all(cfg.as_bytes());
                }
                let out = child
                    .wait_with_output()
                    .map_err(|e| format!("等待 WebDAV 拉取完成失败: {e}"))?;
                if !out.status.success() {
                    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    return Err(if err.is_empty() {
                        "WebDAV 拉取失败，请确认云端已存在备份包".to_string()
                    } else {
                        format!("WebDAV 拉取失败: {err}")
                    });
                }
            }

            let bytes = fs::read(&temp_file).map_err(|e| format!("读取下载备份包失败: {e}"))?;
            Ok(encode_base64(&bytes))
        })();

        let _ = fs::remove_file(&temp_file);
        res
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(target_os = "macos")]
fn cleanup_mounted_installers_if_installed() {
    std::thread::sleep(std::time::Duration::from_millis(800));

    let exe_path = match std::env::current_exe() {
        Ok(p) => p,
        Err(_) => return,
    };
    let exe_str = exe_path.to_string_lossy();
    if exe_str.starts_with("/Volumes/") {
        return;
    }

    let is_installed_app = exe_str.starts_with("/Applications/MarkLite.app/")
        || std::env::var("HOME")
            .ok()
            .map(|h| exe_str.starts_with(&format!("{h}/Applications/MarkLite.app/")))
            .unwrap_or(false);
    if !is_installed_app {
        return;
    }

    if let Ok(output) = std::process::Command::new("hdiutil").arg("info").output() {
        if output.status.success() {
            let stdout = String::from_utf8_lossy(&output.stdout);
            let mut entries: Vec<(String, Vec<String>)> = Vec::new();
            let mut current_image: Option<String> = None;
            let mut current_mounts: Vec<String> = Vec::new();

            for line in stdout.lines() {
                let trimmed = line.trim();
                if let Some(rest) = trimmed.strip_prefix("image-path") {
                    if let Some(prev_img) = current_image.take() {
                        entries.push((prev_img, std::mem::take(&mut current_mounts)));
                    }
                    if let Some((_, raw_path)) = rest.split_once(':') {
                        let dmg_p = raw_path.trim();
                        if !dmg_p.is_empty() {
                            current_image = Some(dmg_p.to_string());
                        }
                    }
                } else if let Some(idx) = line.find("/Volumes/") {
                    let mp = line[idx..].trim();
                    if !mp.is_empty() {
                        current_mounts.push(mp.to_string());
                    }
                }
            }
            if let Some(prev_img) = current_image.take() {
                entries.push((prev_img, current_mounts));
            }

            for (dmg_path, mounts) in entries {
                let file_name_lower = Path::new(&dmg_path)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                let is_marklite_dmg =
                    file_name_lower.contains("marklite") && file_name_lower.ends_with(".dmg");
                let has_marklite_mount =
                    mounts.iter().any(|mp| mp.starts_with("/Volumes/MarkLite"));

                if !is_marklite_dmg || !has_marklite_mount {
                    continue;
                }

                for mp in &mounts {
                    if mp.starts_with("/Volumes/MarkLite") {
                        let quiet_ok = std::process::Command::new("hdiutil")
                            .args(["detach", mp.as_str(), "-quiet"])
                            .status()
                            .map(|s| s.success())
                            .unwrap_or(false);
                        if !quiet_ok {
                            let _ = std::process::Command::new("hdiutil")
                                .args(["detach", mp.as_str(), "-force"])
                                .status();
                        }
                    }
                }
                std::thread::sleep(std::time::Duration::from_millis(150));
                let dmg_p = Path::new(&dmg_path);
                if dmg_p.is_file() {
                    let _ = std::fs::remove_file(dmg_p);
                }
            }
        }
    }

    // Clean up any leftover MarkLite_*.dmg installers in ~/Downloads after installation
    if let Ok(home) = std::env::var("HOME") {
        let downloads_dir = Path::new(&home).join("Downloads");
        if let Ok(entries) = std::fs::read_dir(&downloads_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let name_lower = path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                if name_lower.starts_with("marklite_") && name_lower.ends_with(".dmg") {
                    let _ = std::fs::remove_file(&path);
                }
            }
        }
    }
}

fn main() {
    #[cfg(windows)]
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--disable-features=SpareRendererForSitePerProcess,BackForwardCache,Translate,MediaRouter,OptimizationHints,DialMediaRouteProvider",
        );
    }

    let builder = tauri::Builder::default();

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
        let (image_paths, other_files) = collect_paths_from_args(&args, Some(cwd.as_str()));
        let folder_paths = collect_dirs_from_args(&args, Some(cwd.as_str()));
        for img_path in &image_paths {
            open_standalone_image_window(app, img_path);
        }
        if !other_files.is_empty() || !folder_paths.is_empty() || image_paths.is_empty() {
            let already_exists = app.get_webview_window("main").is_some();
            if !already_exists && !other_files.is_empty() {
                if let Ok(mut guard) = app.state::<PendingOpenFiles>().0.lock() {
                    guard.extend(other_files.clone());
                }
            }
            if !already_exists && !folder_paths.is_empty() {
                if let Ok(mut guard) = app.state::<PendingOpenFolders>().0.lock() {
                    guard.extend(folder_paths.clone());
                }
            }
            let (_win, created) = ensure_main_window(app);
            if !created && !other_files.is_empty() {
                let _ = app.emit(OPEN_FILES_EVENT, other_files);
            }
            if !created && !folder_paths.is_empty() {
                let _ = app.emit(OPEN_FOLDERS_EVENT, folder_paths);
            }
        }
    }));

    builder
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_local_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("MarkLite"));
            app.manage(DesktopUpdaterState::new(data_dir.clone()));
            let sys_clipboard = SystemClipboardState::new(data_dir.clone());
            sys_clipboard.start_background_watcher(app.handle().clone());
            app.manage(sys_clipboard);
            app.manage(AppLifecycleState::default());
            app.manage(LaunchManagerState::new());
            app.manage(Mutex::new(StandaloneImageWindows::default()));
            app.manage(Arc::new(DiskFileIndexState::new()));
            app.manage(Arc::new(AppIconCache::default()));
            app.manage(Arc::new(InstalledAppsCache::default()));
            app.manage(PendingOpenSettings(AtomicBool::new(false)));
            let hotkey_state = GlobalHotkeyState::new(app.handle().clone(), data_dir.clone());
            app.manage(hotkey_state);

            #[cfg(windows)]
            {
                let icon_sync_dir = data_dir.clone();
                std::thread::spawn(move || {
                    sync_windows_file_type_icons_if_needed(&icon_sync_dir);
                });
            }

            #[cfg(desktop)]
            {
                use tauri::menu::{Menu, MenuItem};
                use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
                if let (
                    Ok(quick_item),
                    Ok(clip_item),
                    Ok(show_item),
                    Ok(settings_item),
                    Ok(stop_services_item),
                    Ok(quit_item),
                ) = (
                    MenuItem::with_id(app, "quick_launcher", "打开超级面板", true, None::<&str>),
                    MenuItem::with_id(app, "clipboard_history", "剪贴板历史", true, None::<&str>),
                    MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>),
                    MenuItem::with_id(app, "settings", "设置", true, None::<&str>),
                    MenuItem::with_id(app, "stop_all_launch", "停止全部托管服务", true, None::<&str>),
                    MenuItem::with_id(app, "quit", "退出 MarkLite", true, None::<&str>),
                ) {
                    if let Ok(menu) = Menu::with_items(
                        app,
                        &[
                            &quick_item,
                            &clip_item,
                            &show_item,
                            &settings_item,
                            &stop_services_item,
                            &quit_item,
                        ],
                    ) {
                        let mut builder = TrayIconBuilder::with_id("marklite-tray")
                            .tooltip("MarkLite")
                            .menu(&menu)
                            .show_menu_on_left_click(false)
                            .on_menu_event(|app_handle, event| match event.id().as_ref() {
                                "quick_launcher" => {
                                    ensure_or_toggle_quick_launcher_window(
                                        app_handle,
                                        true,
                                        Some("apps"),
                                    );
                                }
                                "clipboard_history" => {
                                    ensure_or_toggle_quick_launcher_window(
                                        app_handle,
                                        true,
                                        Some("clipboard"),
                                    );
                                }
                                "show" => {
                                    let _ = ensure_main_window(app_handle);
                                }
                                "settings" => {
                                    let already_exists = app_handle.get_webview_window("main").is_some();
                                    if !already_exists {
                                        app_handle
                                            .state::<PendingOpenSettings>()
                                            .0
                                            .store(true, Ordering::Relaxed);
                                    }
                                    let (_win, created) = ensure_main_window(app_handle);
                                    if !created {
                                        let _ = app_handle.emit(OPEN_SETTINGS_EVENT, ());
                                    }
                                }
                                "stop_all_launch" => {
                                    let h = app_handle.clone();
                                    std::thread::spawn(move || {
                                        let mgr = h.state::<LaunchManagerState>().inner().clone();
                                        let _ = mgr.shutdown_all_with_notify(&h);
                                    });
                                }
                                "quit" => {
                                    app_handle
                                        .state::<AppLifecycleState>()
                                        .is_quitting
                                        .store(true, Ordering::Relaxed);
                                    app_handle.state::<GlobalHotkeyState>().shutdown();
                                    app_handle.state::<LaunchManagerState>().shutdown_all();
                                    app_handle.exit(0);
                                }
                                _ => {}
                            })
                            .on_tray_icon_event(|tray, event| {
                                if let TrayIconEvent::Click {
                                    button: MouseButton::Left,
                                    button_state: MouseButtonState::Up,
                                    ..
                                } = event
                                {
                                    let _ = ensure_main_window(tray.app_handle());
                                }
                            });
                        if let Some(icon) = app.default_window_icon() {
                            builder = builder.icon(icon.clone());
                        }
                        let _ = builder.build(app);
                    }
                }
            }

            let startup_args: Vec<String> = std::env::args().collect();
            let is_autostart = startup_args
                .iter()
                .skip(1)
                .any(|a| a.eq_ignore_ascii_case("--autostart"));
            let startup_cwd = std::env::current_dir()
                .ok()
                .map(|p| p.to_string_lossy().into_owned());
            let (image_paths, other_files) =
                collect_paths_from_args(&startup_args, startup_cwd.as_deref());
            let folder_paths = collect_dirs_from_args(&startup_args, startup_cwd.as_deref());
            app.manage(PendingOpenFiles(Mutex::new(other_files.clone())));
            app.manage(PendingOpenFolders(Mutex::new(folder_paths.clone())));

            if !image_paths.is_empty() && other_files.is_empty() && folder_paths.is_empty() {
                // Image-only launch: open standalone viewer window(s) without creating the main editor
                for img_path in &image_paths {
                    open_standalone_image_window(app.handle(), img_path);
                }
            } else if is_autostart
                && image_paths.is_empty()
                && other_files.is_empty()
                && folder_paths.is_empty()
            {
                // Autostart silently into system tray while booting main webview so global hotkey & index initialize
                ensure_main_window_with_visibility(app.handle(), false);
            } else {
                ensure_main_window(app.handle());
                for img_path in &image_paths {
                    open_standalone_image_window(app.handle(), img_path);
                }
            }

            // Quietly warm the installed-app cache & hidden Super Panel window after main startup settles
            // (strictly visible(false) + __MARKLITE_PREWARMED__ so it NEVER pops up on startup).
            if image_paths.is_empty() || !other_files.is_empty() || !folder_paths.is_empty() {
                let prewarm_handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(1800));
                    let life = prewarm_handle.state::<AppLifecycleState>();
                    if life.is_quitting.load(Ordering::Relaxed) {
                        return;
                    }
                    let scanned = scan_installed_apps_blocking();
                    if let Ok(mut guard) = prewarm_handle.state::<Arc<InstalledAppsCache>>().0.lock() {
                        *guard = Some(scanned);
                    }
                    if life.is_quitting.load(Ordering::Relaxed) {
                        return;
                    }
                    let h = prewarm_handle.clone();
                    let _ = prewarm_handle.run_on_main_thread(move || {
                        prewarm_quick_launcher_window_silently(&h);
                    });
                });
            }

            #[cfg(target_os = "macos")]
            std::thread::spawn(cleanup_mounted_installers_if_installed);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pick_open_markdown_file,
            pick_save_markdown_file,
            pick_save_docx_file,
            pick_save_binary_file,
            pick_workspace_markdown_dir,
            refresh_workspace_markdown_dir,
            get_workspace_dir_fingerprint,
            search_workspace_files,
            start_disk_index,
            get_disk_index_status,
            search_disk_index_files,
            search_disk_index_content,
            create_local_directory,
            trash_local_file,
            move_local_file,
            create_local_markdown_file,
            pick_save_html_file,
            write_local_text_file,
            read_local_text_file,
            write_local_binary_file,
            read_local_binary_file,
            read_local_binary_raw,
            get_local_file_size,
            read_local_file_range,
            pick_image_directory,
            save_local_image,
            read_local_image,
            get_desktop_update_state,
            get_skipped_update_versions,
            skip_update_version,
            start_update_download,
            cancel_update_download,
            install_downloaded_update,
            take_pending_open_files,
            take_pending_open_folders,
            take_pending_open_settings,
            rename_local_file,
            reveal_in_explorer,
            open_external_url,
            is_markdown_context_menu_registered,
            set_markdown_context_menu,
            get_auto_launch_enabled,
            set_auto_launch_enabled,
            is_image_context_menu_registered,
            set_image_context_menu,
            open_windows_default_apps,
            refresh_windows_file_type_icons,
            get_windows_preview_handler_status,
            set_windows_preview_handler_group,
            restore_windows_default_previews,
            compress_image_lossless,
            pick_save_image_file,
            list_sibling_images,
            get_standalone_image_path,
            set_standalone_image_path,
            open_in_main_editor,
            set_close_to_tray,
            quit_app,
            get_pdf_runtime_status,
            install_pdf_runtime,
            read_pdf_runtime_asset,
            remove_pdf_runtime,
            git_repo_status,
            git_quick_sync,
            git_pull_repo,
            git_clone_repo,
            git_init_and_link_remote,
            pick_sync_parent_directory,
            webdav_put_binary,
            webdav_get_binary,
            toggle_quick_launcher,
            focus_quick_launcher_window,
            hide_quick_launcher,
            set_quick_launcher_hotkey,
            get_quick_launcher_hotkey_status,
            get_quick_launcher_hotkey_config,
            set_clipboard_hotkey,
            get_clipboard_hotkey_status,
            get_clipboard_hotkey_config,
            quick_launcher_open_file,
            quick_launcher_append_todo,
            list_installed_apps,
            get_app_icons_batch,
            launch_installed_app,
            query_listening_ports,
            kill_process_by_pid,
            pick_launch_directory,
            launch_start_service,
            launch_stop_service,
            launch_restart_service,
            launch_get_snapshot,
            launch_get_logs,
            launch_clear_logs,
            launch_run_action,
            launch_scan_project_dir,
            launch_open_in_terminal,
            launch_open_in_editor,
            launch_list_running,
            launch_stop_all,
            launch_get_git_branches,
            launch_list_git_branches,
            launch_fetch_git_remotes,
            launch_checkout_git_branch,
            launch_pull_git_branch,
            get_system_network_info,
            get_app_memory_stats,
            trim_app_working_set,
            list_native_clipboard_history,
            record_native_clipboard_text,
            write_native_clipboard_item,
            paste_native_clipboard_item,
            toggle_pin_native_clipboard_item,
            delete_native_clipboard_item,
            clear_unpinned_native_clipboard_items,
            read_native_clipboard_image_data_url,
        ])
        .build(tauri::generate_context!())
        .expect("error while building MarkLite Lite Engine")
        .run(|app_handle, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                app_handle.state::<GlobalHotkeyState>().shutdown();
                app_handle.state::<LaunchManagerState>().shutdown_all();
            }
            #[cfg(target_os = "macos")]
            match event {
                tauri::RunEvent::Reopen { .. } => {
                    let _ = ensure_main_window(app_handle);
                }
                tauri::RunEvent::Opened { urls } => {
                    let mut image_paths = Vec::new();
                    let mut other_files = Vec::new();
                    for url in urls {
                        let Ok(p) = url.to_file_path() else {
                            continue;
                        };
                        if !is_supported_markdown_path(&p) {
                            continue;
                        }
                        if is_supported_image_path(&p) {
                            let canonical = fs::canonicalize(&p).unwrap_or(p);
                            image_paths.push(clean_display_path(&canonical));
                        } else if let Some(payload) = read_markdown_payload(&p) {
                            other_files.push(payload);
                        }
                    }
                    for img_path in &image_paths {
                        open_standalone_image_window(app_handle, img_path);
                    }
                    if !other_files.is_empty() {
                        let already_exists = app_handle.get_webview_window("main").is_some();
                        if !already_exists {
                            if let Ok(mut guard) = app_handle.state::<PendingOpenFiles>().0.lock() {
                                guard.extend(other_files.clone());
                            }
                        }
                        let (_win, created) = ensure_main_window(app_handle);
                        if !created {
                            let _ = app_handle.emit(OPEN_FILES_EVENT, other_files);
                        }
                    }
                }
                _ => {}
            }
        });
}
