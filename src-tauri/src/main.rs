// Prevents an additional console window on Windows in release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalFilePayload {
    path: String,
    name: String,
    content: String,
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
        "svg" => Some("image/svg+xml"),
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
            .set_title("打开 Markdown 文件")
            .add_filter("Markdown 文档", &["md", "markdown", "txt"]);
        if let Ok(doc_dir) = app.path().document_dir() {
            if doc_dir.is_dir() {
                builder = builder.set_directory(doc_dir);
            }
        }
        let Some(picked) = builder.blocking_pick_file() else {
            return Ok(None);
        };
        let path = picked.into_path().map_err(|e| e.to_string())?;
        let bytes = fs::read(&path).map_err(|e| format!("读取文件失败: {e}"))?;
        let content = strip_utf8_bom(String::from_utf8_lossy(&bytes).into_owned());
        let name = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("无标题")
            .to_string();
        Ok(Some(LocalFilePayload {
            path: path.to_string_lossy().into_owned(),
            name,
            content,
        }))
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
        if !lower.ends_with(".md") && !lower.ends_with(".markdown") && !lower.ends_with(".txt") {
            safe_name.push_str(".md");
        }

        let mut builder = app
            .dialog()
            .file()
            .set_title("保存 Markdown 文件")
            .set_file_name(&safe_name)
            .add_filter("Markdown 文档", &["md", "markdown", "txt"]);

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
            path: path.to_string_lossy().into_owned(),
            name,
            content,
        }))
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
    let bytes = fs::read(path.trim()).map_err(|e| format!("读取文件失败: {e}"))?;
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
fn save_local_image(
    app: tauri::AppHandle,
    doc_file_path: Option<String>,
    custom_image_dir: Option<String>,
    file_name: String,
    base64_data: String,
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

    let final_name = dest_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&safe_name);

    let markdown_src = if custom_dir.is_none() && doc_dir.is_some() {
        format!("images/{final_name}")
    } else if let Some(ref dd) = doc_dir {
        if let Ok(rel) = dest_path.strip_prefix(dd) {
            normalize_slashes(rel)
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
    let trimmed = image_src.trim();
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

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            pick_open_markdown_file,
            pick_save_markdown_file,
            write_local_text_file,
            read_local_text_file,
            pick_image_directory,
            save_local_image,
            read_local_image,
        ])
        .run(tauri::generate_context!())
        .expect("error while running MarkLite Lite Engine");
}
