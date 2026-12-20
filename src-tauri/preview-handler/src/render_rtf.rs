//! Pure Rust Markdown & structured-text to RTF renderer for native RichEdit 4.1 (`RICHEDIT50W`).
//!
//! Security: Strictly escapes all RTF control characters (`\`, `{`, `}`) and encodes non-ASCII
//! Unicode code points as `\uN?` so untrusted local files cannot inject RTF control sequences
//! or execute scripts inside `prevhost.exe`.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PreviewContentKind {
    Image,
    Markdown,
    Json,
    Yaml,
    Toml,
    Ini,
    Log,
    Csv,
    PlainText,
}

pub fn detect_preview_kind(file_name: &str, bytes: &[u8]) -> PreviewContentKind {
    // Magic-byte sniffing for images first (handles misnamed files safely)
    if is_image_magic(bytes) {
        return PreviewContentKind::Image;
    }

    let ext = file_name
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();

    match ext.as_str() {
        "png" | "jpg" | "jpeg" | "gif" | "bmp" | "ico" | "tif" | "tiff" => {
            PreviewContentKind::Image
        }
        "md" | "markdown" | "mdown" | "mkd" => PreviewContentKind::Markdown,
        "json" | "jsonc" => PreviewContentKind::Json,
        "yaml" | "yml" => PreviewContentKind::Yaml,
        "toml" => PreviewContentKind::Toml,
        "ini" | "cfg" | "conf" | "env" => PreviewContentKind::Ini,
        "log" => PreviewContentKind::Log,
        "csv" | "tsv" => PreviewContentKind::Csv,
        _ => PreviewContentKind::PlainText,
    }
}

pub fn is_image_magic(bytes: &[u8]) -> bool {
    if bytes.len() < 4 {
        return false;
    }
    // PNG
    if bytes.len() >= 8 && &bytes[..8] == b"\x89PNG\r\n\x1a\n" {
        return true;
    }
    // JPEG
    if bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return true;
    }
    // GIF
    if bytes.len() >= 6 && (&bytes[..6] == b"GIF87a" || &bytes[..6] == b"GIF89a") {
        return true;
    }
    // BMP
    if bytes[0] == b'B' && bytes[1] == b'M' {
        return true;
    }
    // ICO
    if bytes[0] == 0x00 && bytes[1] == 0x00 && bytes[2] == 0x01 && bytes[3] == 0x00 {
        return true;
    }
    // TIFF (II* or MM*)
    if (&bytes[..4] == b"II*\x00") || (&bytes[..4] == b"MM\x00*") {
        return true;
    }
    false
}

pub fn format_kind_badge(kind: PreviewContentKind, file_name: &str) -> String {
    let ext = file_name
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_uppercase();
    match kind {
        PreviewContentKind::Image => {
            if !ext.is_empty() && ext.len() <= 5 {
                ext
            } else {
                "IMAGE".to_string()
            }
        }
        PreviewContentKind::Markdown => "Markdown".to_string(),
        PreviewContentKind::Json => "JSON".to_string(),
        PreviewContentKind::Yaml => "YAML".to_string(),
        PreviewContentKind::Toml => "TOML".to_string(),
        PreviewContentKind::Ini => "INI".to_string(),
        PreviewContentKind::Log => "LOG".to_string(),
        PreviewContentKind::Csv => {
            if ext == "TSV" {
                "TSV".to_string()
            } else {
                "CSV".to_string()
            }
        }
        PreviewContentKind::PlainText => {
            if !ext.is_empty() && ext.len() <= 6 {
                ext
            } else {
                "TEXT".to_string()
            }
        }
    }
}

pub fn format_byte_size(bytes: u64) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{:.2} MB", bytes as f64 / (1024.0 * 1024.0))
    }
}

/// Appends plain text escaped safely for RTF 1.x with UTF-16 `\uN?` encoding for CJK/Unicode.
pub fn push_rtf_escaped(out: &mut String, text: &str) {
    let mut utf16_buf = [0u16; 2];
    for ch in text.chars() {
        match ch {
            '\\' => out.push_str(r"\\"),
            '{' => out.push_str(r"\{"),
            '}' => out.push_str(r"\}"),
            '\t' => out.push_str(r"\tab "),
            '\r' => {}
            '\n' => out.push_str(r"\line "),
            c if (c as u32) >= 0x20 && (c as u32) <= 0x7E => out.push(c),
            c if (c as u32) < 0x20 => {}
            c => {
                for &unit in c.encode_utf16(&mut utf16_buf).iter() {
                    let signed = unit as i16;
                    out.push_str(&format!(r"\u{signed}?"));
                }
            }
        }
    }
}

fn rtf_header() -> String {
    // Font table:
    //   \f0 Microsoft YaHei UI (clean UI/CJK sans)
    //   \f1 Consolas (crisp monospace for code/JSON/logs)
    // Color table:
    //   \cf1 #1E293B (primary ink)
    //   \cf2 #64748B (muted)
    //   \cf3 #2563EB (accent / links / JSON keys)
    //   \cf4 #059669 (green / strings / INFO)
    //   \cf5 #D97706 (amber / numbers / WARN)
    //   \cf6 #DC2626 (red / ERROR)
    //   \cf7 #7C3AED (purple / booleans / headings accent)
    //   \cb8 #F1F5F9 (code block background)
    let mut s = String::with_capacity(512);
    s.push_str(r"{\rtf1\ansi\ansicpg65001\deff0\nouicompat");
    s.push_str(r"{\fonttbl{\f0\fnil\fcharset134 Microsoft YaHei UI;}{\f1\fmodern\fcharset0 Consolas;}}");
    s.push_str(
        r"{\colortbl;\red30\green41\blue59;\red100\green116\blue139;\red37\green99\blue235;\red5\green150\blue105;\red217\green119\blue6;\red220\green38\blue38;\red124\green58\blue237;\red241\green245\blue249;}",
    );
    s.push_str(r"\viewkind4\uc1\f0\fs20\cf1 ");
    s
}

/// Renders inline Markdown formatting (`**bold**`, `*italic*`, `` `code` ``, `[label](url)`) to RTF.
fn push_markdown_inline_rtf(out: &mut String, line: &str) {
    let chars: Vec<char> = line.chars().collect();
    let len = chars.len();
    let mut i = 0;

    while i < len {
        // Inline code: `...`
        if chars[i] == '`' {
            if let Some(end) = (i + 1..len).find(|&j| chars[j] == '`') {
                let code: String = chars[i + 1..end].iter().collect();
                out.push_str(r"{\f1\fs18\cf3\highlight8 ");
                push_rtf_escaped(out, &code);
                out.push('}');
                i = end + 1;
                continue;
            }
        }

        // Bold: **...**
        if i + 1 < len && chars[i] == '*' && chars[i + 1] == '*' {
            if let Some(end) = (i + 2..len.saturating_sub(1))
                .find(|&j| chars[j] == '*' && chars[j + 1] == '*')
            {
                let inner: String = chars[i + 2..end].iter().collect();
                out.push_str(r"{\b ");
                push_rtf_escaped(out, &inner);
                out.push('}');
                i = end + 2;
                continue;
            }
        }

        // Italic: *...*
        if chars[i] == '*' {
            if let Some(end) = (i + 1..len).find(|&j| chars[j] == '*') {
                let inner: String = chars[i + 1..end].iter().collect();
                if !inner.trim().is_empty() {
                    out.push_str(r"{\i ");
                    push_rtf_escaped(out, &inner);
                    out.push('}');
                    i = end + 1;
                    continue;
                }
            }
        }

        // Link: [label](url) -> render clean styled label only (never executable link)
        if chars[i] == '[' {
            if let Some(mid) = (i + 1..len).find(|&j| chars[j] == ']') {
                if mid + 1 < len && chars[mid + 1] == '(' {
                    if let Some(end) = (mid + 2..len).find(|&j| chars[j] == ')') {
                        let label: String = chars[i + 1..mid].iter().collect();
                        out.push_str(r"{\cf3\ul ");
                        push_rtf_escaped(out, &label);
                        out.push('}');
                        i = end + 1;
                        continue;
                    }
                }
            }
        }

        let ch_str = chars[i].to_string();
        push_rtf_escaped(out, &ch_str);
        i += 1;
    }
}

pub fn render_markdown_to_rtf(text: &str, truncated: bool) -> String {
    let mut out = rtf_header();
    let lines: Vec<&str> = text.lines().collect();
    let mut i = 0;

    // Skip YAML frontmatter cleanly with a subtle metadata chip
    if lines.len() >= 3 && lines[0].trim() == "---" {
        if let Some(close_idx) = lines[1..].iter().position(|l| l.trim() == "---") {
            let fm_end = close_idx + 1;
            out.push_str(r"\pard\sa80\sl260\slmult1\f1\fs17\cf2 ");
            for fm_line in &lines[1..fm_end] {
                push_rtf_escaped(&mut out, fm_line);
                out.push_str(r"\line ");
            }
            out.push_str(r"\par\pard\sa120\cf2 ----------------------------------------\par ");
            i = fm_end + 1;
        }
    }

    let mut in_fence = false;
    while i < lines.len() {
        let line = lines[i];
        let trimmed = line.trim();

        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;
            if in_fence {
                let lang = trimmed.trim_start_matches('`').trim_start_matches('~').trim();
                if !lang.is_empty() {
                    out.push_str(r"\pard\sb100\sa20\li180\f1\fs16\cf2 ");
                    push_rtf_escaped(&mut out, &lang.to_ascii_uppercase());
                    out.push_str(r"\par ");
                }
            } else {
                out.push_str(r"\pard\sa100\par ");
            }
            i += 1;
            continue;
        }

        if in_fence {
            out.push_str(r"\pard\sa20\li180\f1\fs18\cf1\highlight8 ");
            push_rtf_escaped(&mut out, if line.is_empty() { " " } else { line });
            out.push_str(r"\highlight0\par ");
            i += 1;
            continue;
        }

        if trimmed.is_empty() {
            out.push_str(r"\pard\sa60\par ");
            i += 1;
            continue;
        }

        // Horizontal rule
        if trimmed == "---" || trimmed == "***" || trimmed == "___" {
            out.push_str(r"\pard\sb80\sa80\cf2\fs16 ────────────────────────────────────\par ");
            i += 1;
            continue;
        }

        // ATX Headings
        if let Some(rest) = trimmed.strip_prefix("# ") {
            out.push_str(r"\pard\sb160\sa100\f0\b\fs32\cf1 ");
            push_markdown_inline_rtf(&mut out, rest.trim());
            out.push_str(r"\b0\par ");
            i += 1;
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("## ") {
            out.push_str(r"\pard\sb140\sa80\f0\b\fs26\cf1 ");
            push_markdown_inline_rtf(&mut out, rest.trim());
            out.push_str(r"\b0\par ");
            i += 1;
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("### ") {
            out.push_str(r"\pard\sb120\sa60\f0\b\fs22\cf1 ");
            push_markdown_inline_rtf(&mut out, rest.trim());
            out.push_str(r"\b0\par ");
            i += 1;
            continue;
        }
        if trimmed.starts_with("#### ")
            || trimmed.starts_with("##### ")
            || trimmed.starts_with("###### ")
        {
            let rest = trimmed.trim_start_matches('#').trim();
            out.push_str(r"\pard\sb100\sa40\f0\b\fs20\cf2 ");
            push_markdown_inline_rtf(&mut out, rest);
            out.push_str(r"\b0\par ");
            i += 1;
            continue;
        }

        // Blockquote
        if let Some(rest) = trimmed.strip_prefix("> ") {
            out.push_str(r"\pard\sa60\li260\f0\fs19\cf2 │ ");
            push_markdown_inline_rtf(&mut out, rest);
            out.push_str(r"\par ");
            i += 1;
            continue;
        }

        // Task list items
        if let Some(rest) = trimmed
            .strip_prefix("- [x] ")
            .or_else(|| trimmed.strip_prefix("- [X] "))
            .or_else(|| trimmed.strip_prefix("* [x] "))
        {
            out.push_str(r"\pard\sa50\li220\f0\fs20\cf4 ☑ \cf2 ");
            push_markdown_inline_rtf(&mut out, rest);
            out.push_str(r"\par ");
            i += 1;
            continue;
        }
        if let Some(rest) = trimmed
            .strip_prefix("- [ ] ")
            .or_else(|| trimmed.strip_prefix("* [ ] "))
        {
            out.push_str(r"\pard\sa50\li220\f0\fs20\cf3 ☐ \cf1 ");
            push_markdown_inline_rtf(&mut out, rest);
            out.push_str(r"\par ");
            i += 1;
            continue;
        }

        // Unordered list items
        if let Some(rest) = trimmed
            .strip_prefix("- ")
            .or_else(|| trimmed.strip_prefix("* "))
            .or_else(|| trimmed.strip_prefix("+ "))
        {
            out.push_str(r"\pard\sa50\li220\f0\fs20\cf3 • \cf1 ");
            push_markdown_inline_rtf(&mut out, rest);
            out.push_str(r"\par ");
            i += 1;
            continue;
        }

        // GFM pipe table row (compact aligned monospace)
        if trimmed.starts_with('|') && trimmed.ends_with('|') {
            out.push_str(r"\pard\sa30\f1\fs17\cf1 ");
            push_rtf_escaped(&mut out, trimmed);
            out.push_str(r"\par ");
            i += 1;
            continue;
        }

        // Regular paragraph
        out.push_str(r"\pard\sa90\sl276\slmult1\f0\fs20\cf1 ");
        push_markdown_inline_rtf(&mut out, line);
        out.push_str(r"\par ");
        i += 1;
    }

    if truncated {
        out.push_str(r"\pard\sb160\sa80\f0\fs18\cf2 — 内容较长，仅预览前 512 KB，双击可使用 MarkLite 查看完整文稿 —\par ");
    }

    out.push('}');
    out
}

pub fn render_structured_text_to_rtf(
    text: &str,
    kind: PreviewContentKind,
    truncated: bool,
) -> String {
    let mut out = rtf_header();
    out.push_str(r"\f1\fs18 ");

    for (idx, line) in text.lines().enumerate() {
        if idx >= 2000 {
            out.push_str(r"\pard\sb120\sa80\f0\fs18\cf2 — 仅展示前 2000 行，双击可使用 MarkLite 打开完整文件 —\par ");
            break;
        }
        out.push_str(r"\pard\sa24\sl240\slmult1\f1\fs18 ");
        // Subtle line number
        out.push_str(&format!(r"{{\cf2 {:>4}  }}", idx + 1));

        match kind {
            PreviewContentKind::Log => {
                let upper = line.to_ascii_uppercase();
                if upper.contains("ERROR") || upper.contains("FATAL") || upper.contains("PANIC") {
                    out.push_str(r"\cf6 ");
                } else if upper.contains("WARN") {
                    out.push_str(r"\cf5 ");
                } else if upper.contains("INFO") {
                    out.push_str(r"\cf4 ");
                } else {
                    out.push_str(r"\cf1 ");
                }
                push_rtf_escaped(&mut out, line);
            }
            PreviewContentKind::Json => {
                push_json_line_rtf(&mut out, line);
            }
            PreviewContentKind::Yaml | PreviewContentKind::Toml | PreviewContentKind::Ini => {
                push_kv_line_rtf(&mut out, line);
            }
            _ => {
                out.push_str(r"\cf1 ");
                push_rtf_escaped(&mut out, line);
            }
        }
        out.push_str(r"\par ");
    }

    if truncated {
        out.push_str(r"\pard\sb140\sa80\f0\fs18\cf2 — 文件较大，已截取前 512 KB 预览 —\par ");
    }

    out.push('}');
    out
}

fn push_json_line_rtf(out: &mut String, line: &str) {
    let trimmed = line.trim_start();
    let indent_len = line.len() - trimmed.len();
    if indent_len > 0 {
        push_rtf_escaped(out, &line[..indent_len]);
    }
    if trimmed.starts_with('"') {
        if let Some(colon_pos) = trimmed.find("\":") {
            let key_part = &trimmed[..=colon_pos];
            let val_part = &trimmed[colon_pos + 1..];
            out.push_str(r"{\cf3 ");
            push_rtf_escaped(out, key_part);
            out.push('}');
            out.push_str(r"{\cf2 :}");
            let rest = val_part.trim_start_matches(':');
            let rt = rest.trim();
            if rt.starts_with('"') {
                out.push_str(r"{\cf4 ");
                push_rtf_escaped(out, rest);
                out.push('}');
            } else if rt.starts_with("true") || rt.starts_with("false") || rt.starts_with("null") {
                out.push_str(r"{\cf7 ");
                push_rtf_escaped(out, rest);
                out.push('}');
            } else if rt.chars().next().is_some_and(|c| c.is_ascii_digit() || c == '-') {
                out.push_str(r"{\cf5 ");
                push_rtf_escaped(out, rest);
                out.push('}');
            } else {
                out.push_str(r"{\cf1 ");
                push_rtf_escaped(out, rest);
                out.push('}');
            }
            return;
        }
    }
    out.push_str(r"\cf1 ");
    push_rtf_escaped(out, trimmed);
}

fn push_kv_line_rtf(out: &mut String, line: &str) {
    let trimmed = line.trim_start();
    let indent_len = line.len() - trimmed.len();
    if indent_len > 0 {
        push_rtf_escaped(out, &line[..indent_len]);
    }
    if trimmed.starts_with('#') || trimmed.starts_with(';') {
        out.push_str(r"\cf2 ");
        push_rtf_escaped(out, trimmed);
        return;
    }
    if trimmed.starts_with('[') && trimmed.ends_with(']') {
        out.push_str(r"\b\cf7 ");
        push_rtf_escaped(out, trimmed);
        out.push_str(r"\b0 ");
        return;
    }
    if let Some(sep_idx) = trimmed.find(':').or_else(|| trimmed.find('=')) {
        let key = &trimmed[..sep_idx];
        let sep = &trimmed[sep_idx..sep_idx + 1];
        let val = &trimmed[sep_idx + 1..];
        out.push_str(r"{\cf3 ");
        push_rtf_escaped(out, key);
        out.push('}');
        out.push_str(r"{\cf2 ");
        push_rtf_escaped(out, sep);
        out.push('}');
        out.push_str(r"{\cf4 ");
        push_rtf_escaped(out, val);
        out.push('}');
        return;
    }
    out.push_str(r"\cf1 ");
    push_rtf_escaped(out, trimmed);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rtf_escaping_blocks_control_injection() {
        let mut out = String::new();
        push_rtf_escaped(&mut out, r"{\object\objautlink} 中文");
        assert!(out.contains(r"\{\\object\\objautlink\}"));
        assert!(out.contains(r"\u20013?"));
    }

    #[test]
    fn markdown_rtf_renders_headings_and_code() {
        let rtf = render_markdown_to_rtf("# 标题\n\n- [x] 完成\n\n```rs\nlet x = 1;\n```", false);
        assert!(rtf.starts_with(r"{\rtf1"));
        assert!(rtf.ends_with('}'));
        assert!(rtf.contains(r"\fs32"));
        assert!(rtf.contains("let x = 1;"));
    }

    #[test]
    fn detects_image_magic_and_extensions() {
        assert_eq!(
            detect_preview_kind("a.bin", b"\x89PNG\r\n\x1a\n1234"),
            PreviewContentKind::Image
        );
        assert_eq!(detect_preview_kind("notes.md", b"# Hi"), PreviewContentKind::Markdown);
        assert_eq!(detect_preview_kind("app.json", b"{}"), PreviewContentKind::Json);
        assert_eq!(detect_preview_kind("run.log", b"ERROR"), PreviewContentKind::Log);
    }
}
