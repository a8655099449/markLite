//! MarkLite Windows File Explorer Preview Handler (`marklite_preview.dll`)
//!
//! Implements `IPreviewHandler`, `IInitializeWithStream`, `IInitializeWithFile`,
//! `IObjectWithSite`, and `IOleWindow` inside Windows `prevhost.exe` (Low Integrity sandbox).
//!
//! - Images (`.png`, `.jpg`, `.jpeg`, `.gif`, `.bmp`, `.ico`, `.tif`, `.tiff`):
//!   Double-buffered GDI+ centered aspect-fit rendering with wheel zoom, drag pan, double-click
//!   reset, and a crisp MarkLite bottom metadata bar (size · W × H px · format · zoom).
//! - Markdown & Structured Text (`.md`, `.markdown`, `.json`, `.yaml`, `.yml`, `.toml`, `.ini`,
//!   `.log`, `.csv`, `.tsv`, `.txt`):
//!   Native RichEdit 4.1 (`RICHEDIT50W`) with safely escaped RTF rendering (zero script execution).

pub mod render_rtf;

#[cfg(windows)]
mod win_ffi;

#[cfg(windows)]
pub use com_handler::{DllCanUnloadNow, DllGetClassObject, DllMain};

#[cfg(windows)]
mod com_handler {
    use crate::render_rtf::{
        detect_preview_kind, format_byte_size, format_kind_badge, render_markdown_to_rtf,
        render_structured_text_to_rtf, PreviewContentKind,
    };
    use crate::win_ffi::*;
    use std::cell::UnsafeCell;
    use std::ffi::c_void;
    use std::fs::File;
    use std::io::Read;
    use std::mem::offset_of;
    use std::ptr::{null, null_mut};
    use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicU32, AtomicUsize, Ordering};

    const MAX_PREVIEW_TEXT_BYTES: usize = 512 * 1024; // 512 KB cap for text/Markdown
    const MAX_PREVIEW_IMAGE_BYTES: usize = 32 * 1024 * 1024; // 32 MB cap for images
    const BAR_HEIGHT: i32 = 30;
    const HOST_CLASS_NAME: &str = "MarkLiteExplorerPreviewHostClass";

    static MODULE_HANDLE: AtomicPtr<c_void> = AtomicPtr::new(null_mut());
    static LIVE_OBJECTS: AtomicU32 = AtomicU32::new(0);
    static SERVER_LOCKS: AtomicU32 = AtomicU32::new(0);
    static CLASS_REGISTERED: AtomicBool = AtomicBool::new(false);
    static GDIPLUS_TOKEN: AtomicUsize = AtomicUsize::new(0);
    static RICHEDIT_LOADED: AtomicBool = AtomicBool::new(false);

    struct HandlerState {
        parent_hwnd: HWND,
        host_hwnd: HWND,
        richedit_hwnd: HWND,
        rect: RECT,
        site: *mut IUnknownRaw,
        file_name: String,
        total_size: u64,
        truncated: bool,
        kind: PreviewContentKind,
        raw_bytes: Vec<u8>,
        gp_image: *mut GpImage,
        img_w: u32,
        img_h: u32,
        zoom: f64,
        pan_x: i32,
        pan_y: i32,
        dragging: bool,
        drag_last_x: i32,
        drag_last_y: i32,
    }

    impl HandlerState {
        fn new() -> Self {
            Self {
                parent_hwnd: null_mut(),
                host_hwnd: null_mut(),
                richedit_hwnd: null_mut(),
                rect: RECT::default(),
                site: null_mut(),
                file_name: String::new(),
                total_size: 0,
                truncated: false,
                kind: PreviewContentKind::PlainText,
                raw_bytes: Vec::new(),
                gp_image: null_mut(),
                img_w: 0,
                img_h: 0,
                zoom: 1.0,
                pan_x: 0,
                pan_y: 0,
                dragging: false,
                drag_last_x: 0,
                drag_last_y: 0,
            }
        }

        unsafe fn clear_preview_resources(&mut self) {
            if !self.richedit_hwnd.is_null() {
                DestroyWindow(self.richedit_hwnd);
                self.richedit_hwnd = null_mut();
            }
            if !self.host_hwnd.is_null() {
                SetWindowLongPtrW(self.host_hwnd, GWLP_USERDATA, 0);
                DestroyWindow(self.host_hwnd);
                self.host_hwnd = null_mut();
            }
            if !self.gp_image.is_null() {
                GdipDisposeImage(self.gp_image);
                self.gp_image = null_mut();
            }
            self.img_w = 0;
            self.img_h = 0;
            self.zoom = 1.0;
            self.pan_x = 0;
            self.pan_y = 0;
            self.dragging = false;
        }
    }

    impl Drop for HandlerState {
        fn drop(&mut self) {
            unsafe {
                self.clear_preview_resources();
                if !self.site.is_null() {
                    ((*(*self.site).vtbl).Release)(self.site as *mut c_void);
                    self.site = null_mut();
                }
            }
        }
    }

    #[repr(C)]
    struct PreviewHandlerCom {
        vtbl_preview: *const IPreviewHandlerVtbl,
        vtbl_init_stream: *const IInitializeWithStreamVtbl,
        vtbl_init_file: *const IInitializeWithFileVtbl,
        vtbl_site: *const IObjectWithSiteVtbl,
        vtbl_ole_window: *const IOleWindowVtbl,
        ref_count: AtomicU32,
        inner: UnsafeCell<HandlerState>,
    }

    unsafe fn from_preview(this: *mut c_void) -> *mut PreviewHandlerCom {
        this as *mut PreviewHandlerCom
    }
    unsafe fn from_init_stream(this: *mut c_void) -> *mut PreviewHandlerCom {
        (this as *mut u8).sub(offset_of!(PreviewHandlerCom, vtbl_init_stream))
            as *mut PreviewHandlerCom
    }
    unsafe fn from_init_file(this: *mut c_void) -> *mut PreviewHandlerCom {
        (this as *mut u8).sub(offset_of!(PreviewHandlerCom, vtbl_init_file))
            as *mut PreviewHandlerCom
    }
    unsafe fn from_site(this: *mut c_void) -> *mut PreviewHandlerCom {
        (this as *mut u8).sub(offset_of!(PreviewHandlerCom, vtbl_site)) as *mut PreviewHandlerCom
    }
    unsafe fn from_ole_window(this: *mut c_void) -> *mut PreviewHandlerCom {
        (this as *mut u8).sub(offset_of!(PreviewHandlerCom, vtbl_ole_window))
            as *mut PreviewHandlerCom
    }

    unsafe fn com_query_interface(
        obj: *mut PreviewHandlerCom,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT {
        if ppv.is_null() {
            return E_POINTER;
        }
        *ppv = null_mut();
        if riid.is_null() {
            return E_INVALIDARG;
        }
        let iid = *riid;
        let ptr: *mut c_void = if iid == IID_IUNKNOWN || iid == IID_IPREVIEWHANDLER {
            &mut (*obj).vtbl_preview as *mut _ as *mut c_void
        } else if iid == IID_IINITIALIZEWITHSTREAM {
            &mut (*obj).vtbl_init_stream as *mut _ as *mut c_void
        } else if iid == IID_IINITIALIZEWITHFILE {
            &mut (*obj).vtbl_init_file as *mut _ as *mut c_void
        } else if iid == IID_IOBJECTWITHSITE {
            &mut (*obj).vtbl_site as *mut _ as *mut c_void
        } else if iid == IID_IOLEWINDOW {
            &mut (*obj).vtbl_ole_window as *mut _ as *mut c_void
        } else {
            return E_NOINTERFACE;
        };

        (*obj).ref_count.fetch_add(1, Ordering::Relaxed);
        *ppv = ptr;
        S_OK
    }

    unsafe fn com_add_ref(obj: *mut PreviewHandlerCom) -> u32 {
        (*obj).ref_count.fetch_add(1, Ordering::Relaxed) + 1
    }

    unsafe fn com_release(obj: *mut PreviewHandlerCom) -> u32 {
        let prev = (*obj).ref_count.fetch_sub(1, Ordering::Release);
        if prev == 1 {
            std::sync::atomic::fence(Ordering::Acquire);
            drop(Box::from_raw(obj));
            LIVE_OBJECTS.fetch_sub(1, Ordering::AcqRel);
            0
        } else {
            prev - 1
        }
    }

    // --- IUnknown thunks per interface ---
    unsafe extern "system" fn qi_preview(
        this: *mut c_void,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT {
        com_query_interface(from_preview(this), riid, ppv)
    }
    unsafe extern "system" fn addref_preview(this: *mut c_void) -> u32 {
        com_add_ref(from_preview(this))
    }
    unsafe extern "system" fn release_preview(this: *mut c_void) -> u32 {
        com_release(from_preview(this))
    }

    unsafe extern "system" fn qi_stream(
        this: *mut c_void,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT {
        com_query_interface(from_init_stream(this), riid, ppv)
    }
    unsafe extern "system" fn addref_stream(this: *mut c_void) -> u32 {
        com_add_ref(from_init_stream(this))
    }
    unsafe extern "system" fn release_stream(this: *mut c_void) -> u32 {
        com_release(from_init_stream(this))
    }

    unsafe extern "system" fn qi_file(
        this: *mut c_void,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT {
        com_query_interface(from_init_file(this), riid, ppv)
    }
    unsafe extern "system" fn addref_file(this: *mut c_void) -> u32 {
        com_add_ref(from_init_file(this))
    }
    unsafe extern "system" fn release_file(this: *mut c_void) -> u32 {
        com_release(from_init_file(this))
    }

    unsafe extern "system" fn qi_site(
        this: *mut c_void,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT {
        com_query_interface(from_site(this), riid, ppv)
    }
    unsafe extern "system" fn addref_site(this: *mut c_void) -> u32 {
        com_add_ref(from_site(this))
    }
    unsafe extern "system" fn release_site(this: *mut c_void) -> u32 {
        com_release(from_site(this))
    }

    unsafe extern "system" fn qi_ole(
        this: *mut c_void,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT {
        com_query_interface(from_ole_window(this), riid, ppv)
    }
    unsafe extern "system" fn addref_ole(this: *mut c_void) -> u32 {
        com_add_ref(from_ole_window(this))
    }
    unsafe extern "system" fn release_ole(this: *mut c_void) -> u32 {
        com_release(from_ole_window(this))
    }

    // --- Helper: Ensure GDI+, RichEdit, and host window class ---
    unsafe fn ensure_gdiplus() {
        if GDIPLUS_TOKEN.load(Ordering::Acquire) != 0 {
            return;
        }
        let input = GdiplusStartupInput {
            GdiplusVersion: 1,
            DebugEventCallback: null_mut(),
            SuppressBackgroundThread: 0,
            SuppressExternalCodecs: 0,
        };
        let mut token: usize = 0;
        if GdiplusStartup(&mut token, &input, null_mut()) == 0 && token != 0 {
            let _ = GDIPLUS_TOKEN.compare_exchange(
                0,
                token,
                Ordering::AcqRel,
                Ordering::Acquire,
            );
        }
    }

    unsafe fn ensure_richedit_dll() {
        if RICHEDIT_LOADED.load(Ordering::Acquire) {
            return;
        }
        let dll = to_wide_null("Msftedit.dll");
        if !LoadLibraryW(dll.as_ptr()).is_null() {
            RICHEDIT_LOADED.store(true, Ordering::Release);
        }
    }

    unsafe fn ensure_host_window_class() {
        if CLASS_REGISTERED.load(Ordering::Acquire) {
            return;
        }
        let class_w = to_wide_null(HOST_CLASS_NAME);
        let hinst = MODULE_HANDLE.load(Ordering::Acquire);
        let wc = WNDCLASSEXW {
            cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
            style: CS_HREDRAW | CS_VREDRAW | CS_DBLCLKS,
            lpfnWndProc: Some(host_wnd_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hinst,
            hIcon: null_mut(),
            hCursor: LoadCursorW(null_mut(), IDC_ARROW),
            hbrBackground: null_mut(),
            lpszMenuName: null(),
            lpszClassName: class_w.as_ptr(),
            hIconSm: null_mut(),
        };
        let atom = RegisterClassExW(&wc);
        if atom != 0 {
            CLASS_REGISTERED.store(true, Ordering::Release);
        }
    }

    unsafe fn layout_children(state: &mut HandlerState) {
        if state.host_hwnd.is_null() {
            return;
        }
        let w = (state.rect.right - state.rect.left).max(1);
        let h = (state.rect.bottom - state.rect.top).max(1);
        SetWindowPos(
            state.host_hwnd,
            null_mut(),
            state.rect.left,
            state.rect.top,
            w,
            h,
            SWP_NOZORDER | SWP_NOACTIVATE,
        );
        if !state.richedit_hwnd.is_null() {
            let top_offset = BAR_HEIGHT;
            let edit_h = (h - top_offset).max(1);
            SetWindowPos(
                state.richedit_hwnd,
                null_mut(),
                0,
                top_offset,
                w,
                edit_h,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
        InvalidateRect(state.host_hwnd, null(), 0);
    }

    // --- RichEdit EM_STREAMIN callback ---
    struct RtfReadCursor<'a> {
        bytes: &'a [u8],
        pos: usize,
    }

    unsafe extern "system" fn rtf_stream_callback(
        cookie: usize,
        pb_buff: *mut u8,
        cb: i32,
        pcb: *mut i32,
    ) -> u32 {
        if cookie == 0 || pb_buff.is_null() || pcb.is_null() || cb <= 0 {
            return 1;
        }
        let cursor = &mut *(cookie as *mut RtfReadCursor<'_>);
        let remaining = cursor.bytes.len().saturating_sub(cursor.pos);
        let to_copy = remaining.min(cb as usize);
        if to_copy > 0 {
            std::ptr::copy_nonoverlapping(
                cursor.bytes.as_ptr().add(cursor.pos),
                pb_buff,
                to_copy,
            );
            cursor.pos += to_copy;
        }
        *pcb = to_copy as i32;
        0
    }

    // --- Host Window WndProc (double-buffered image + MarkLite header/footer bar) ---
    unsafe extern "system" fn host_wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        let state_ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut HandlerState;

        match msg {
            WM_ERASEBKGND => 1,
            WM_PAINT => {
                let mut ps: PAINTSTRUCT = std::mem::zeroed();
                let hdc = BeginPaint(hwnd, &mut ps);
                if !state_ptr.is_null() && !hdc.is_null() {
                    paint_host(hwnd, hdc, &*state_ptr);
                }
                EndPaint(hwnd, &ps);
                0
            }
            WM_SIZE => {
                if !state_ptr.is_null() {
                    let state = &mut *state_ptr;
                    let mut rc = RECT::default();
                    GetClientRect(hwnd, &mut rc);
                    if !state.richedit_hwnd.is_null() {
                        let w = (rc.right - rc.left).max(1);
                        let h = (rc.bottom - rc.top - BAR_HEIGHT).max(1);
                        SetWindowPos(
                            state.richedit_hwnd,
                            null_mut(),
                            0,
                            BAR_HEIGHT,
                            w,
                            h,
                            SWP_NOZORDER | SWP_NOACTIVATE,
                        );
                    }
                    InvalidateRect(hwnd, null(), 0);
                }
                0
            }
            WM_MOUSEWHEEL => {
                if !state_ptr.is_null() {
                    let state = &mut *state_ptr;
                    if state.kind == PreviewContentKind::Image && !state.gp_image.is_null() {
                        let delta = ((wparam >> 16) as u16) as i16;
                        if delta > 0 {
                            state.zoom = (state.zoom * 1.15).min(8.0);
                        } else if delta < 0 {
                            state.zoom = (state.zoom / 1.15).max(0.25);
                        }
                        if (state.zoom - 1.0).abs() < 0.05 {
                            state.zoom = 1.0;
                            state.pan_x = 0;
                            state.pan_y = 0;
                        }
                        InvalidateRect(hwnd, null(), 0);
                        return 0;
                    }
                }
                DefWindowProcW(hwnd, msg, wparam, lparam)
            }
            WM_LBUTTONDBLCLK => {
                if !state_ptr.is_null() {
                    let state = &mut *state_ptr;
                    if state.kind == PreviewContentKind::Image {
                        state.zoom = 1.0;
                        state.pan_x = 0;
                        state.pan_y = 0;
                        InvalidateRect(hwnd, null(), 0);
                        return 0;
                    }
                }
                DefWindowProcW(hwnd, msg, wparam, lparam)
            }
            WM_LBUTTONDOWN => {
                if !state_ptr.is_null() {
                    let state = &mut *state_ptr;
                    if state.kind == PreviewContentKind::Image && state.zoom > 1.01 {
                        state.dragging = true;
                        state.drag_last_x = (lparam & 0xFFFF) as i16 as i32;
                        state.drag_last_y = ((lparam >> 16) & 0xFFFF) as i16 as i32;
                        SetCapture(hwnd);
                        return 0;
                    }
                }
                DefWindowProcW(hwnd, msg, wparam, lparam)
            }
            WM_MOUSEMOVE => {
                if !state_ptr.is_null() {
                    let state = &mut *state_ptr;
                    if state.dragging {
                        let x = (lparam & 0xFFFF) as i16 as i32;
                        let y = ((lparam >> 16) & 0xFFFF) as i16 as i32;
                        state.pan_x += x - state.drag_last_x;
                        state.pan_y += y - state.drag_last_y;
                        state.drag_last_x = x;
                        state.drag_last_y = y;
                        InvalidateRect(hwnd, null(), 0);
                        return 0;
                    }
                }
                DefWindowProcW(hwnd, msg, wparam, lparam)
            }
            WM_LBUTTONUP => {
                if !state_ptr.is_null() {
                    let state = &mut *state_ptr;
                    if state.dragging {
                        state.dragging = false;
                        ReleaseCapture();
                        return 0;
                    }
                }
                DefWindowProcW(hwnd, msg, wparam, lparam)
            }
            _ => DefWindowProcW(hwnd, msg, wparam, lparam),
        }
    }

    unsafe fn paint_host(hwnd: HWND, hdc: HDC, state: &HandlerState) {
        let mut rc = RECT::default();
        GetClientRect(hwnd, &mut rc);
        let w = (rc.right - rc.left).max(1);
        let h = (rc.bottom - rc.top).max(1);

        let mem_dc = CreateCompatibleDC(hdc);
        let mem_bmp = CreateCompatibleBitmap(hdc, w, h);
        let old_bmp = SelectObject(mem_dc, mem_bmp);

        // Background canvas (#F8FAFC)
        let bg_brush = CreateSolidBrush(rgb(248, 250, 252));
        FillRect(mem_dc, &rc, bg_brush);
        DeleteObject(bg_brush);

        let bar_brush = CreateSolidBrush(rgb(255, 255, 255));
        let border_brush = CreateSolidBrush(rgb(226, 232, 240));
        let font_face = to_wide_null("Microsoft YaHei UI");
        let font = CreateFontW(
            -12,
            0,
            0,
            0,
            FW_NORMAL,
            0,
            0,
            0,
            DEFAULT_CHARSET,
            0,
            0,
            CLEARTYPE_QUALITY,
            0,
            font_face.as_ptr(),
        );
        let old_font = SelectObject(mem_dc, font);
        SetBkMode(mem_dc, TRANSPARENT);

        if state.kind == PreviewContentKind::Image {
            let stage_h = (h - BAR_HEIGHT).max(1);
            if !state.gp_image.is_null() && state.img_w > 0 && state.img_h > 0 {
                let pad = 20.0;
                let avail_w = ((w as f64) - pad * 2.0).max(24.0);
                let avail_h = ((stage_h as f64) - pad * 2.0).max(24.0);
                let fit_scale = (avail_w / (state.img_w as f64))
                    .min(avail_h / (state.img_h as f64))
                    .min(1.0);
                let eff_scale = (fit_scale * state.zoom).max(0.05);
                let draw_w = ((state.img_w as f64) * eff_scale).round().max(1.0) as i32;
                let draw_h = ((state.img_h as f64) * eff_scale).round().max(1.0) as i32;
                let draw_x = ((w - draw_w) / 2) + state.pan_x;
                let draw_y = ((stage_h - draw_h) / 2) + state.pan_y;

                // Subtle frame behind image
                let frame_rc = RECT {
                    left: draw_x - 1,
                    top: draw_y - 1,
                    right: draw_x + draw_w + 1,
                    bottom: draw_y + draw_h + 1,
                };
                FillRect(mem_dc, &frame_rc, bar_brush);

                let mut gp_gfx: *mut GpGraphics = null_mut();
                if GdipCreateFromHDC(mem_dc, &mut gp_gfx) == 0 && !gp_gfx.is_null() {
                    GdipSetInterpolationMode(gp_gfx, INTERPOLATION_MODE_HIGH_QUALITY_BICUBIC);
                    GdipSetSmoothingMode(gp_gfx, SMOOTHING_MODE_HIGH_QUALITY);
                    GdipDrawImageRectI(gp_gfx, state.gp_image, draw_x, draw_y, draw_w, draw_h);
                    GdipDeleteGraphics(gp_gfx);
                }

                FrameRect(mem_dc, &frame_rc, border_brush);
            } else {
                SetTextColor(mem_dc, rgb(100, 116, 139));
                let mut msg_rc = RECT {
                    left: 16,
                    top: 0,
                    right: w - 16,
                    bottom: stage_h,
                };
                let msg_w = to_wide_null("无法解码该图片格式，双击可使用 MarkLite 查看");
                DrawTextW(
                    mem_dc,
                    msg_w.as_ptr(),
                    -1,
                    &mut msg_rc,
                    DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS,
                );
            }

            // Bottom metadata status bar
            let bar_rc = RECT {
                left: 0,
                top: h - BAR_HEIGHT,
                right: w,
                bottom: h,
            };
            FillRect(mem_dc, &bar_rc, bar_brush);
            let sep_rc = RECT {
                left: 0,
                top: h - BAR_HEIGHT,
                right: w,
                bottom: h - BAR_HEIGHT + 1,
            };
            FillRect(mem_dc, &sep_rc, border_brush);

            let badge = format_kind_badge(state.kind, &state.file_name);
            let size_label = format_byte_size(state.total_size);
            let zoom_pct = (state.zoom * 100.0).round() as i32;
            let left_info = if state.img_w > 0 && state.img_h > 0 {
                format!(
                    "{size_label}  ·  {} × {} px  ·  {badge}  ·  {zoom_pct}%",
                    state.img_w, state.img_h
                )
            } else {
                format!("{size_label}  ·  {badge}")
            };

            SetTextColor(mem_dc, rgb(51, 65, 85));
            let mut left_rc = RECT {
                left: 12,
                top: h - BAR_HEIGHT,
                right: (w - 110).max(12),
                bottom: h,
            };
            let left_w = to_wide_null(&left_info);
            DrawTextW(
                mem_dc,
                left_w.as_ptr(),
                -1,
                &mut left_rc,
                DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS,
            );

            SetTextColor(mem_dc, rgb(100, 116, 139));
            let mut right_rc = RECT {
                left: (w - 108).max(12),
                top: h - BAR_HEIGHT,
                right: w - 12,
                bottom: h,
            };
            let right_w = to_wide_null("MarkLite 预览");
            DrawTextW(
                mem_dc,
                right_w.as_ptr(),
                -1,
                &mut right_rc,
                DT_RIGHT | DT_VCENTER | DT_SINGLELINE,
            );
        } else {
            // Top bar for Markdown / Structured text / Log previews
            let bar_rc = RECT {
                left: 0,
                top: 0,
                right: w,
                bottom: BAR_HEIGHT,
            };
            FillRect(mem_dc, &bar_rc, bar_brush);
            let sep_rc = RECT {
                left: 0,
                top: BAR_HEIGHT - 1,
                right: w,
                bottom: BAR_HEIGHT,
            };
            FillRect(mem_dc, &sep_rc, border_brush);

            let badge = format_kind_badge(state.kind, &state.file_name);
            let size_label = format_byte_size(state.total_size);
            let display_name = if state.file_name.is_empty() {
                "文稿预览".to_string()
            } else {
                state.file_name.clone()
            };
            let header_text = format!("{display_name}  ·  {badge}  ·  {size_label}");

            SetTextColor(mem_dc, rgb(30, 41, 59));
            let mut left_rc = RECT {
                left: 12,
                top: 0,
                right: (w - 110).max(12),
                bottom: BAR_HEIGHT,
            };
            let left_w = to_wide_null(&header_text);
            DrawTextW(
                mem_dc,
                left_w.as_ptr(),
                -1,
                &mut left_rc,
                DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS,
            );

            SetTextColor(mem_dc, rgb(100, 116, 139));
            let mut right_rc = RECT {
                left: (w - 108).max(12),
                top: 0,
                right: w - 12,
                bottom: BAR_HEIGHT,
            };
            let right_w = to_wide_null("MarkLite 预览");
            DrawTextW(
                mem_dc,
                right_w.as_ptr(),
                -1,
                &mut right_rc,
                DT_RIGHT | DT_VCENTER | DT_SINGLELINE,
            );
        }

        SelectObject(mem_dc, old_font);
        DeleteObject(font);
        DeleteObject(bar_brush);
        DeleteObject(border_brush);

        BitBlt(hdc, 0, 0, w, h, mem_dc, 0, 0, SRCCOPY);
        SelectObject(mem_dc, old_bmp);
        DeleteObject(mem_bmp);
        DeleteDC(mem_dc);
    }

    // --- IPreviewHandler methods ---
    unsafe extern "system" fn ph_set_window(
        this: *mut c_void,
        hwnd: HWND,
        prc: *const RECT,
    ) -> HRESULT {
        if hwnd.is_null() || prc.is_null() {
            return E_INVALIDARG;
        }
        let obj = from_preview(this);
        let state = &mut *(*obj).inner.get();
        state.parent_hwnd = hwnd;
        state.rect = *prc;
        layout_children(state);
        S_OK
    }

    unsafe extern "system" fn ph_set_rect(this: *mut c_void, prc: *const RECT) -> HRESULT {
        if prc.is_null() {
            return E_INVALIDARG;
        }
        let obj = from_preview(this);
        let state = &mut *(*obj).inner.get();
        state.rect = *prc;
        layout_children(state);
        S_OK
    }

    unsafe extern "system" fn ph_do_preview(this: *mut c_void) -> HRESULT {
        let obj = from_preview(this);
        let state = &mut *(*obj).inner.get();
        if state.parent_hwnd.is_null() {
            return E_FAIL;
        }

        state.clear_preview_resources();
        ensure_host_window_class();

        let w = (state.rect.right - state.rect.left).max(1);
        let h = (state.rect.bottom - state.rect.top).max(1);
        let class_w = to_wide_null(HOST_CLASS_NAME);
        let title_w = to_wide_null("MarkLitePreview");
        let hinst = MODULE_HANDLE.load(Ordering::Acquire);

        let host = CreateWindowExW(
            0,
            class_w.as_ptr(),
            title_w.as_ptr(),
            WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN,
            state.rect.left,
            state.rect.top,
            w,
            h,
            state.parent_hwnd,
            null_mut(),
            hinst,
            null_mut(),
        );
        if host.is_null() {
            return E_FAIL;
        }
        SetWindowLongPtrW(host, GWLP_USERDATA, state as *mut HandlerState as isize);
        state.host_hwnd = host;

        if state.kind == PreviewContentKind::Image {
            ensure_gdiplus();
            if !state.raw_bytes.is_empty() && state.raw_bytes.len() <= MAX_PREVIEW_IMAGE_BYTES {
                let mem_stream =
                    SHCreateMemStream(state.raw_bytes.as_ptr(), state.raw_bytes.len() as u32);
                if !mem_stream.is_null() {
                    let mut gp_img: *mut GpImage = null_mut();
                    if GdipLoadImageFromStream(mem_stream, &mut gp_img) == 0 && !gp_img.is_null() {
                        let mut iw = 0u32;
                        let mut ih = 0u32;
                        let _ = GdipGetImageWidth(gp_img, &mut iw);
                        let _ = GdipGetImageHeight(gp_img, &mut ih);
                        state.gp_image = gp_img;
                        state.img_w = iw;
                        state.img_h = ih;
                    }
                    ((*(*mem_stream).vtbl).base.Release)(mem_stream as *mut c_void);
                }
            }
            InvalidateRect(host, null(), 0);
            return S_OK;
        }

        // Markdown / Structured text / Log -> native RichEdit 4.1
        ensure_richedit_dll();
        let re_class = to_wide_null("RICHEDIT50W");
        let empty_w = to_wide_null("");
        let edit_h = (h - BAR_HEIGHT).max(1);
        let re_hwnd = CreateWindowExW(
            0,
            re_class.as_ptr(),
            empty_w.as_ptr(),
            WS_CHILD | WS_VISIBLE | WS_VSCROLL | ES_MULTILINE | ES_READONLY | ES_AUTOVSCROLL,
            0,
            BAR_HEIGHT,
            w,
            edit_h,
            host,
            null_mut(),
            hinst,
            null_mut(),
        );

        if !re_hwnd.is_null() {
            state.richedit_hwnd = re_hwnd;
            SendMessageW(re_hwnd, EM_SETBKGNDCOLOR, 0, rgb(255, 255, 255) as LPARAM);
            let margins: LPARAM = ((14usize) | (14usize << 16)) as LPARAM;
            SendMessageW(
                re_hwnd,
                EM_SETMARGINS,
                EC_LEFTMARGIN | EC_RIGHTMARGIN,
                margins,
            );

            let text_utf8 = String::from_utf8_lossy(&state.raw_bytes);
            let clean_text = text_utf8.strip_prefix('\u{FEFF}').unwrap_or(&text_utf8);
            let rtf = match state.kind {
                PreviewContentKind::Markdown => render_markdown_to_rtf(clean_text, state.truncated),
                _ => render_structured_text_to_rtf(clean_text, state.kind, state.truncated),
            };
            let mut cursor = RtfReadCursor {
                bytes: rtf.as_bytes(),
                pos: 0,
            };
            let mut es = EDITSTREAM {
                dwCookie: (&mut cursor as *mut RtfReadCursor<'_>) as usize,
                dwError: 0,
                pfnCallback: Some(rtf_stream_callback),
            };
            SendMessageW(
                re_hwnd,
                EM_STREAMIN,
                SF_RTF,
                (&mut es as *mut EDITSTREAM) as LPARAM,
            );
        }

        InvalidateRect(host, null(), 0);
        S_OK
    }

    unsafe extern "system" fn ph_unload(this: *mut c_void) -> HRESULT {
        let obj = from_preview(this);
        let state = &mut *(*obj).inner.get();
        state.clear_preview_resources();
        state.raw_bytes.clear();
        state.raw_bytes.shrink_to_fit();
        state.file_name.clear();
        state.total_size = 0;
        state.truncated = false;
        S_OK
    }

    unsafe extern "system" fn ph_set_focus(this: *mut c_void) -> HRESULT {
        let obj = from_preview(this);
        let state = &*(*obj).inner.get();
        if !state.richedit_hwnd.is_null() {
            SetFocus(state.richedit_hwnd);
        } else if !state.host_hwnd.is_null() {
            SetFocus(state.host_hwnd);
        }
        S_OK
    }

    unsafe extern "system" fn ph_query_focus(this: *mut c_void, phwnd: *mut HWND) -> HRESULT {
        let _ = this;
        if phwnd.is_null() {
            return E_POINTER;
        }
        *phwnd = GetFocus();
        S_OK
    }

    unsafe extern "system" fn ph_translate_accelerator(
        _this: *mut c_void,
        _pmsg: *const MSG,
    ) -> HRESULT {
        S_FALSE
    }

    // --- IInitializeWithStream ---
    unsafe extern "system" fn init_with_stream(
        this: *mut c_void,
        pstream: *mut IStreamRaw,
        _grf_mode: u32,
    ) -> HRESULT {
        if pstream.is_null() {
            return E_INVALIDARG;
        }
        let obj = from_init_stream(this);
        let state = &mut *(*obj).inner.get();
        state.clear_preview_resources();
        state.raw_bytes.clear();

        // Retrieve file name & size from STATSTG if available
        let mut stat: STATSTG = std::mem::zeroed();
        let mut name = String::new();
        let mut total_size = 0u64;
        if ((*(*pstream).vtbl).Stat)(pstream, &mut stat, STATFLAG_DEFAULT) == S_OK {
            total_size = stat.cbSize;
            if !stat.pwcsName.is_null() {
                name = wide_ptr_to_string(stat.pwcsName);
                CoTaskMemFree(stat.pwcsName as *mut c_void);
            }
        }

        // Rewind to beginning
        let _ = ((*(*pstream).vtbl).Seek)(pstream, 0, STREAM_SEEK_SET, null_mut());

        // Read initial sniff chunk (16 bytes) to distinguish image vs text cap
        let mut head = [0u8; 16];
        let mut head_read = 0u32;
        let hr = ((*(*pstream).vtbl).Read)(
            pstream,
            head.as_mut_ptr() as *mut c_void,
            head.len() as u32,
            &mut head_read,
        );
        if hr < 0 {
            return E_FAIL;
        }

        let sniff_slice = &head[..head_read as usize];
        let kind = detect_preview_kind(&name, sniff_slice);
        let cap = if kind == PreviewContentKind::Image {
            MAX_PREVIEW_IMAGE_BYTES
        } else {
            MAX_PREVIEW_TEXT_BYTES
        };

        let mut buf = Vec::with_capacity(sniff_slice.len().max(total_size.min(cap as u64) as usize));
        buf.extend_from_slice(sniff_slice);

        let mut chunk = [0u8; 64 * 1024];
        let mut truncated = false;
        while buf.len() < cap {
            let remaining = (cap - buf.len()).min(chunk.len()) as u32;
            let mut got = 0u32;
            let rhr = ((*(*pstream).vtbl).Read)(
                pstream,
                chunk.as_mut_ptr() as *mut c_void,
                remaining,
                &mut got,
            );
            if rhr < 0 || got == 0 {
                break;
            }
            buf.extend_from_slice(&chunk[..got as usize]);
        }
        if buf.len() >= cap && (total_size == 0 || total_size > cap as u64) {
            truncated = true;
        }

        state.file_name = name;
        state.total_size = if total_size > 0 {
            total_size
        } else {
            buf.len() as u64
        };
        state.kind = detect_preview_kind(&state.file_name, &buf);
        state.truncated = truncated;
        state.raw_bytes = buf;
        S_OK
    }

    // --- IInitializeWithFile ---
    unsafe extern "system" fn init_with_file(
        this: *mut c_void,
        psz_file_path: *const u16,
        _grf_mode: u32,
    ) -> HRESULT {
        if psz_file_path.is_null() {
            return E_INVALIDARG;
        }
        let path_str = wide_ptr_to_string(psz_file_path);
        if path_str.is_empty() {
            return E_INVALIDARG;
        }
        let path = std::path::Path::new(&path_str);
        let file_name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();

        let Ok(mut file) = File::open(path) else {
            return E_FAIL;
        };
        let total_size = file.metadata().map(|m| m.len()).unwrap_or(0);

        let mut head = [0u8; 16];
        let head_n = file.read(&mut head).unwrap_or(0);
        let kind = detect_preview_kind(&file_name, &head[..head_n]);
        let cap = if kind == PreviewContentKind::Image {
            MAX_PREVIEW_IMAGE_BYTES
        } else {
            MAX_PREVIEW_TEXT_BYTES
        };

        let mut buf = Vec::with_capacity(total_size.min(cap as u64) as usize);
        buf.extend_from_slice(&head[..head_n]);
        let mut take_reader = file.take(cap.saturating_sub(head_n) as u64);
        let _ = take_reader.read_to_end(&mut buf);

        let obj = from_init_file(this);
        let state = &mut *(*obj).inner.get();
        state.clear_preview_resources();
        state.file_name = file_name;
        state.total_size = if total_size > 0 {
            total_size
        } else {
            buf.len() as u64
        };
        state.kind = detect_preview_kind(&state.file_name, &buf);
        state.truncated = total_size > cap as u64;
        state.raw_bytes = buf;
        S_OK
    }

    // --- IObjectWithSite ---
    unsafe extern "system" fn site_set_site(
        this: *mut c_void,
        punk_site: *mut IUnknownRaw,
    ) -> HRESULT {
        let obj = from_site(this);
        let state = &mut *(*obj).inner.get();
        if !state.site.is_null() {
            ((*(*state.site).vtbl).Release)(state.site as *mut c_void);
            state.site = null_mut();
        }
        if !punk_site.is_null() {
            ((*(*punk_site).vtbl).AddRef)(punk_site as *mut c_void);
            state.site = punk_site;
        }
        S_OK
    }

    unsafe extern "system" fn site_get_site(
        this: *mut c_void,
        riid: *const GUID,
        ppv_site: *mut *mut c_void,
    ) -> HRESULT {
        if ppv_site.is_null() {
            return E_POINTER;
        }
        *ppv_site = null_mut();
        let obj = from_site(this);
        let state = &*(*obj).inner.get();
        if state.site.is_null() {
            return E_FAIL;
        }
        ((*(*state.site).vtbl).QueryInterface)(state.site as *mut c_void, riid, ppv_site)
    }

    // --- IOleWindow ---
    unsafe extern "system" fn ole_get_window(this: *mut c_void, phwnd: *mut HWND) -> HRESULT {
        if phwnd.is_null() {
            return E_POINTER;
        }
        let obj = from_ole_window(this);
        let state = &*(*obj).inner.get();
        *phwnd = state.parent_hwnd;
        S_OK
    }

    unsafe extern "system" fn ole_context_sensitive_help(
        _this: *mut c_void,
        _f_enter_mode: BOOL,
    ) -> HRESULT {
        S_OK
    }

    static PREVIEW_VTBL: IPreviewHandlerVtbl = IPreviewHandlerVtbl {
        base: IUnknownVtbl {
            QueryInterface: qi_preview,
            AddRef: addref_preview,
            Release: release_preview,
        },
        SetWindow: ph_set_window,
        SetRect: ph_set_rect,
        DoPreview: ph_do_preview,
        Unload: ph_unload,
        SetFocus: ph_set_focus,
        QueryFocus: ph_query_focus,
        TranslateAccelerator: ph_translate_accelerator,
    };

    static INIT_STREAM_VTBL: IInitializeWithStreamVtbl = IInitializeWithStreamVtbl {
        base: IUnknownVtbl {
            QueryInterface: qi_stream,
            AddRef: addref_stream,
            Release: release_stream,
        },
        Initialize: init_with_stream,
    };

    static INIT_FILE_VTBL: IInitializeWithFileVtbl = IInitializeWithFileVtbl {
        base: IUnknownVtbl {
            QueryInterface: qi_file,
            AddRef: addref_file,
            Release: release_file,
        },
        Initialize: init_with_file,
    };

    static SITE_VTBL: IObjectWithSiteVtbl = IObjectWithSiteVtbl {
        base: IUnknownVtbl {
            QueryInterface: qi_site,
            AddRef: addref_site,
            Release: release_site,
        },
        SetSite: site_set_site,
        GetSite: site_get_site,
    };

    static OLE_WINDOW_VTBL: IOleWindowVtbl = IOleWindowVtbl {
        base: IUnknownVtbl {
            QueryInterface: qi_ole,
            AddRef: addref_ole,
            Release: release_ole,
        },
        GetWindow: ole_get_window,
        ContextSensitiveHelp: ole_context_sensitive_help,
    };

    // --- IClassFactory ---
    #[repr(C)]
    struct ClassFactoryCom {
        vtbl: *const IClassFactoryVtbl,
        ref_count: AtomicU32,
    }

    unsafe extern "system" fn cf_query_interface(
        this: *mut c_void,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT {
        if ppv.is_null() {
            return E_POINTER;
        }
        *ppv = null_mut();
        if riid.is_null() {
            return E_INVALIDARG;
        }
        let iid = *riid;
        if iid == IID_IUNKNOWN || iid == IID_ICLASSFACTORY {
            let cf = this as *mut ClassFactoryCom;
            (*cf).ref_count.fetch_add(1, Ordering::Relaxed);
            *ppv = this;
            S_OK
        } else {
            E_NOINTERFACE
        }
    }

    unsafe extern "system" fn cf_add_ref(this: *mut c_void) -> u32 {
        let cf = this as *mut ClassFactoryCom;
        (*cf).ref_count.fetch_add(1, Ordering::Relaxed) + 1
    }

    unsafe extern "system" fn cf_release(this: *mut c_void) -> u32 {
        let cf = this as *mut ClassFactoryCom;
        let prev = (*cf).ref_count.fetch_sub(1, Ordering::Release);
        if prev == 1 {
            std::sync::atomic::fence(Ordering::Acquire);
            drop(Box::from_raw(cf));
            LIVE_OBJECTS.fetch_sub(1, Ordering::AcqRel);
            0
        } else {
            prev - 1
        }
    }

    unsafe extern "system" fn cf_create_instance(
        _this: *mut c_void,
        punk_outer: *mut c_void,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT {
        if ppv.is_null() {
            return E_POINTER;
        }
        *ppv = null_mut();
        if !punk_outer.is_null() {
            return CLASS_E_NOAGGREGATION;
        }
        let obj = Box::into_raw(Box::new(PreviewHandlerCom {
            vtbl_preview: &PREVIEW_VTBL,
            vtbl_init_stream: &INIT_STREAM_VTBL,
            vtbl_init_file: &INIT_FILE_VTBL,
            vtbl_site: &SITE_VTBL,
            vtbl_ole_window: &OLE_WINDOW_VTBL,
            ref_count: AtomicU32::new(1),
            inner: UnsafeCell::new(HandlerState::new()),
        }));
        LIVE_OBJECTS.fetch_add(1, Ordering::AcqRel);
        let hr = com_query_interface(obj, riid, ppv);
        com_release(obj);
        hr
    }

    unsafe extern "system" fn cf_lock_server(_this: *mut c_void, f_lock: BOOL) -> HRESULT {
        if f_lock != 0 {
            SERVER_LOCKS.fetch_add(1, Ordering::AcqRel);
        } else {
            SERVER_LOCKS.fetch_sub(1, Ordering::AcqRel);
        }
        S_OK
    }

    static CLASS_FACTORY_VTBL: IClassFactoryVtbl = IClassFactoryVtbl {
        base: IUnknownVtbl {
            QueryInterface: cf_query_interface,
            AddRef: cf_add_ref,
            Release: cf_release,
        },
        CreateInstance: cf_create_instance,
        LockServer: cf_lock_server,
    };

    // --- Exported DLL Entry Points ---
    #[no_mangle]
    pub unsafe extern "system" fn DllMain(
        hinst: HMODULE,
        reason: u32,
        _reserved: *mut c_void,
    ) -> BOOL {
        if reason == DLL_PROCESS_ATTACH {
            MODULE_HANDLE.store(hinst, Ordering::Release);
            DisableThreadLibraryCalls(hinst);
        }
        1
    }

    #[no_mangle]
    pub unsafe extern "system" fn DllGetClassObject(
        rclsid: *const GUID,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT {
        if ppv.is_null() {
            return E_POINTER;
        }
        *ppv = null_mut();
        if rclsid.is_null() || *rclsid != CLSID_MARKLITE_PREVIEW {
            return CLASS_E_CLASSNOTAVAILABLE;
        }
        let cf = Box::into_raw(Box::new(ClassFactoryCom {
            vtbl: &CLASS_FACTORY_VTBL,
            ref_count: AtomicU32::new(1),
        }));
        LIVE_OBJECTS.fetch_add(1, Ordering::AcqRel);
        let hr = cf_query_interface(cf as *mut c_void, riid, ppv);
        cf_release(cf as *mut c_void);
        hr
    }

    #[no_mangle]
    pub unsafe extern "system" fn DllCanUnloadNow() -> HRESULT {
        if LIVE_OBJECTS.load(Ordering::Acquire) == 0 && SERVER_LOCKS.load(Ordering::Acquire) == 0 {
            S_OK
        } else {
            S_FALSE
        }
    }
}
