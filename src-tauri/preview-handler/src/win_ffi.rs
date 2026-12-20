//! Minimal Win32, COM, GDI+, and RichEdit FFI declarations (zero external crate dependencies).
//! Targeted exclusively at Windows (`#[cfg(windows)]`).

#![allow(non_snake_case, non_camel_case_types, dead_code)]

use std::ffi::c_void;

pub type HRESULT = i32;
pub type BOOL = i32;
pub type HWND = *mut c_void;
pub type HDC = *mut c_void;
pub type HBITMAP = *mut c_void;
pub type HBRUSH = *mut c_void;
pub type HPEN = *mut c_void;
pub type HFONT = *mut c_void;
pub type HGDIOBJ = *mut c_void;
pub type HINSTANCE = *mut c_void;
pub type HMODULE = *mut c_void;
pub type HCURSOR = *mut c_void;
pub type LPARAM = isize;
pub type WPARAM = usize;
pub type LRESULT = isize;
pub type ATOM = u16;

pub const S_OK: HRESULT = 0;
pub const S_FALSE: HRESULT = 1;
pub const E_NOINTERFACE: HRESULT = -2147467262; // 0x80004002
pub const E_POINTER: HRESULT = -2147467261; // 0x80004003
pub const E_FAIL: HRESULT = -2147467259; // 0x80004005
pub const E_INVALIDARG: HRESULT = -2147024809; // 0x80070057
pub const CLASS_E_CLASSNOTAVAILABLE: HRESULT = -2147221231; // 0x80040111
pub const CLASS_E_NOAGGREGATION: HRESULT = -2147221232; // 0x80040110

pub const DLL_PROCESS_ATTACH: u32 = 1;
pub const DLL_PROCESS_DETACH: u32 = 0;

pub const WS_CHILD: u32 = 0x4000_0000;
pub const WS_VISIBLE: u32 = 0x1000_0000;
pub const WS_CLIPSIBLINGS: u32 = 0x0400_0000;
pub const WS_CLIPCHILDREN: u32 = 0x0200_0000;
pub const WS_VSCROLL: u32 = 0x0020_0000;

pub const ES_MULTILINE: u32 = 0x0004;
pub const ES_AUTOVSCROLL: u32 = 0x0040;
pub const ES_READONLY: u32 = 0x0800;

pub const CS_HREDRAW: u32 = 0x0002;
pub const CS_VREDRAW: u32 = 0x0001;
pub const CS_DBLCLKS: u32 = 0x0008;

pub const WM_PAINT: u32 = 0x000F;
pub const WM_ERASEBKGND: u32 = 0x0014;
pub const WM_SIZE: u32 = 0x0005;
pub const WM_MOUSEWHEEL: u32 = 0x020A;
pub const WM_LBUTTONDOWN: u32 = 0x0201;
pub const WM_LBUTTONUP: u32 = 0x0202;
pub const WM_MOUSEMOVE: u32 = 0x0200;
pub const WM_LBUTTONDBLCLK: u32 = 0x0203;
pub const WM_SETFONT: u32 = 0x0030;
pub const WM_USER: u32 = 0x0400;

pub const EM_STREAMIN: u32 = WM_USER + 73;
pub const EM_SETBKGNDCOLOR: u32 = WM_USER + 67;
pub const EM_SETMARGINS: u32 = 0x00D3;
pub const EC_LEFTMARGIN: usize = 0x0001;
pub const EC_RIGHTMARGIN: usize = 0x0002;
pub const SF_RTF: usize = 0x0002;

pub const SWP_NOZORDER: u32 = 0x0004;
pub const SWP_NOACTIVATE: u32 = 0x0010;
pub const GWLP_USERDATA: i32 = -21;

pub const IDC_ARROW: *const u16 = 32512 as *const u16;
pub const SRCCOPY: u32 = 0x00CC_0020;
pub const TRANSPARENT: i32 = 1;
pub const DT_LEFT: u32 = 0x0000;
pub const DT_RIGHT: u32 = 0x0002;
pub const DT_CENTER: u32 = 0x0001;
pub const DT_VCENTER: u32 = 0x0004;
pub const DT_SINGLELINE: u32 = 0x0020;
pub const DT_END_ELLIPSIS: u32 = 0x8000;
pub const FW_NORMAL: i32 = 400;
pub const FW_SEMIBOLD: i32 = 600;
pub const DEFAULT_CHARSET: u32 = 1;
pub const CLEARTYPE_QUALITY: u32 = 5;

pub const STREAM_SEEK_SET: u32 = 0;
pub const STATFLAG_DEFAULT: u32 = 0;

pub const INTERPOLATION_MODE_HIGH_QUALITY_BICUBIC: i32 = 7;
pub const SMOOTHING_MODE_HIGH_QUALITY: i32 = 2;

#[repr(C)]
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct GUID {
    pub data1: u32,
    pub data2: u16,
    pub data3: u16,
    pub data4: [u8; 8],
}

impl GUID {
    pub const fn new(data1: u32, data2: u16, data3: u16, data4: [u8; 8]) -> Self {
        Self {
            data1,
            data2,
            data3,
            data4,
        }
    }
}

pub const IID_IUNKNOWN: GUID =
    GUID::new(0x00000000, 0x0000, 0x0000, [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46]);
pub const IID_ICLASSFACTORY: GUID =
    GUID::new(0x00000001, 0x0000, 0x0000, [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46]);
pub const IID_IPREVIEWHANDLER: GUID =
    GUID::new(0x8895b1c6, 0xb41f, 0x4c1c, [0xa5, 0x62, 0x0d, 0x56, 0x42, 0x50, 0x83, 0x6f]);
pub const IID_IINITIALIZEWITHSTREAM: GUID =
    GUID::new(0xb824b49d, 0x22ac, 0x4161, [0xac, 0x8a, 0x99, 0x16, 0xe8, 0xfa, 0x3f, 0x7f]);
pub const IID_IINITIALIZEWITHFILE: GUID =
    GUID::new(0xb7d14566, 0x0509, 0x4cce, [0xa7, 0x1f, 0x0a, 0x55, 0x42, 0x33, 0xbd, 0x9b]);
pub const IID_IOBJECTWITHSITE: GUID =
    GUID::new(0xfc4801a3, 0x2ba9, 0x11cf, [0xa2, 0x29, 0x00, 0xaa, 0x00, 0x3d, 0x73, 0x52]);
pub const IID_IOLEWINDOW: GUID =
    GUID::new(0x00000114, 0x0000, 0x0000, [0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46]);

// MarkLite Preview Handler CLSID: {8F4B9A2C-6E31-4D7A-9C52-7B1E4F8A2D60}
pub const CLSID_MARKLITE_PREVIEW: GUID =
    GUID::new(0x8F4B9A2C, 0x6E31, 0x4D7A, [0x9C, 0x52, 0x7B, 0x1E, 0x4F, 0x8A, 0x2D, 0x60]);

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct RECT {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct POINT {
    pub x: i32,
    pub y: i32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct MSG {
    pub hwnd: HWND,
    pub message: u32,
    pub wParam: WPARAM,
    pub lParam: LPARAM,
    pub time: u32,
    pub pt: POINT,
}

#[repr(C)]
pub struct PAINTSTRUCT {
    pub hdc: HDC,
    pub fErase: BOOL,
    pub rcPaint: RECT,
    pub fRestore: BOOL,
    pub fIncUpdate: BOOL,
    pub rgbReserved: [u8; 32],
}

#[repr(C)]
pub struct WNDCLASSEXW {
    pub cbSize: u32,
    pub style: u32,
    pub lpfnWndProc: Option<unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT>,
    pub cbClsExtra: i32,
    pub cbWndExtra: i32,
    pub hInstance: HINSTANCE,
    pub hIcon: *mut c_void,
    pub hCursor: HCURSOR,
    pub hbrBackground: HBRUSH,
    pub lpszMenuName: *const u16,
    pub lpszClassName: *const u16,
    pub hIconSm: *mut c_void,
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct FILETIME {
    pub dwLowDateTime: u32,
    pub dwHighDateTime: u32,
}

#[repr(C)]
pub struct STATSTG {
    pub pwcsName: *mut u16,
    pub type_: u32,
    pub cbSize: u64,
    pub mtime: FILETIME,
    pub ctime: FILETIME,
    pub atime: FILETIME,
    pub grfMode: u32,
    pub grfLocksSupported: u32,
    pub clsid: GUID,
    pub grfStateBits: u32,
    pub reserved: u32,
}

#[repr(C)]
pub struct IUnknownRaw {
    pub vtbl: *const IUnknownVtbl,
}

#[repr(C)]
pub struct IUnknownVtbl {
    pub QueryInterface:
        unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
    pub AddRef: unsafe extern "system" fn(*mut c_void) -> u32,
    pub Release: unsafe extern "system" fn(*mut c_void) -> u32,
}

#[repr(C)]
pub struct IClassFactoryVtbl {
    pub base: IUnknownVtbl,
    pub CreateInstance: unsafe extern "system" fn(
        *mut c_void,
        *mut c_void,
        *const GUID,
        *mut *mut c_void,
    ) -> HRESULT,
    pub LockServer: unsafe extern "system" fn(*mut c_void, BOOL) -> HRESULT,
}

#[repr(C)]
pub struct IPreviewHandlerVtbl {
    pub base: IUnknownVtbl,
    pub SetWindow: unsafe extern "system" fn(*mut c_void, HWND, *const RECT) -> HRESULT,
    pub SetRect: unsafe extern "system" fn(*mut c_void, *const RECT) -> HRESULT,
    pub DoPreview: unsafe extern "system" fn(*mut c_void) -> HRESULT,
    pub Unload: unsafe extern "system" fn(*mut c_void) -> HRESULT,
    pub SetFocus: unsafe extern "system" fn(*mut c_void) -> HRESULT,
    pub QueryFocus: unsafe extern "system" fn(*mut c_void, *mut HWND) -> HRESULT,
    pub TranslateAccelerator: unsafe extern "system" fn(*mut c_void, *const MSG) -> HRESULT,
}

#[repr(C)]
pub struct IInitializeWithStreamVtbl {
    pub base: IUnknownVtbl,
    pub Initialize: unsafe extern "system" fn(*mut c_void, *mut IStreamRaw, u32) -> HRESULT,
}

#[repr(C)]
pub struct IInitializeWithFileVtbl {
    pub base: IUnknownVtbl,
    pub Initialize: unsafe extern "system" fn(*mut c_void, *const u16, u32) -> HRESULT,
}

#[repr(C)]
pub struct IObjectWithSiteVtbl {
    pub base: IUnknownVtbl,
    pub SetSite: unsafe extern "system" fn(*mut c_void, *mut IUnknownRaw) -> HRESULT,
    pub GetSite: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
}

#[repr(C)]
pub struct IOleWindowVtbl {
    pub base: IUnknownVtbl,
    pub GetWindow: unsafe extern "system" fn(*mut c_void, *mut HWND) -> HRESULT,
    pub ContextSensitiveHelp: unsafe extern "system" fn(*mut c_void, BOOL) -> HRESULT,
}

#[repr(C)]
pub struct IStreamRaw {
    pub vtbl: *const IStreamVtbl,
}

#[repr(C)]
pub struct IStreamVtbl {
    pub base: IUnknownVtbl,
    pub Read: unsafe extern "system" fn(*mut IStreamRaw, *mut c_void, u32, *mut u32) -> HRESULT,
    pub Write: unsafe extern "system" fn(*mut IStreamRaw, *const c_void, u32, *mut u32) -> HRESULT,
    pub Seek: unsafe extern "system" fn(*mut IStreamRaw, i64, u32, *mut u64) -> HRESULT,
    pub SetSize: unsafe extern "system" fn(*mut IStreamRaw, u64) -> HRESULT,
    pub CopyTo: unsafe extern "system" fn(
        *mut IStreamRaw,
        *mut IStreamRaw,
        u64,
        *mut u64,
        *mut u64,
    ) -> HRESULT,
    pub Commit: unsafe extern "system" fn(*mut IStreamRaw, u32) -> HRESULT,
    pub Revert: unsafe extern "system" fn(*mut IStreamRaw) -> HRESULT,
    pub LockRegion: unsafe extern "system" fn(*mut IStreamRaw, u64, u64, u32) -> HRESULT,
    pub UnlockRegion: unsafe extern "system" fn(*mut IStreamRaw, u64, u64, u32) -> HRESULT,
    pub Stat: unsafe extern "system" fn(*mut IStreamRaw, *mut STATSTG, u32) -> HRESULT,
    pub Clone: unsafe extern "system" fn(*mut IStreamRaw, *mut *mut IStreamRaw) -> HRESULT,
}

#[repr(C, packed(4))]
pub struct EDITSTREAM {
    pub dwCookie: usize,
    pub dwError: u32,
    pub pfnCallback: Option<unsafe extern "system" fn(usize, *mut u8, i32, *mut i32) -> u32>,
}

#[repr(C)]
pub struct GdiplusStartupInput {
    pub GdiplusVersion: u32,
    pub DebugEventCallback: *mut c_void,
    pub SuppressBackgroundThread: BOOL,
    pub SuppressExternalCodecs: BOOL,
}

pub type GpStatus = i32;
pub type GpGraphics = c_void;
pub type GpImage = c_void;

pub fn rgb(r: u8, g: u8, b: u8) -> u32 {
    (r as u32) | ((g as u32) << 8) | ((b as u32) << 16)
}

pub fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

pub unsafe fn wide_ptr_to_string(ptr: *const u16) -> String {
    if ptr.is_null() {
        return String::new();
    }
    let mut len = 0usize;
    while *ptr.add(len) != 0 {
        len += 1;
        if len > 32_768 {
            break;
        }
    }
    let slice = std::slice::from_raw_parts(ptr, len);
    String::from_utf16_lossy(slice)
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    pub fn DisableThreadLibraryCalls(hLibModule: HMODULE) -> BOOL;
    pub fn LoadLibraryW(lpLibFileName: *const u16) -> HMODULE;
}

#[cfg(windows)]
#[link(name = "ole32")]
extern "system" {
    pub fn CoTaskMemFree(pv: *mut c_void);
}

#[cfg(windows)]
#[link(name = "shlwapi")]
extern "system" {
    pub fn SHCreateMemStream(pInit: *const u8, cbInit: u32) -> *mut IStreamRaw;
}

#[cfg(windows)]
#[link(name = "user32")]
extern "system" {
    pub fn RegisterClassExW(lpwcx: *const WNDCLASSEXW) -> ATOM;
    pub fn CreateWindowExW(
        dwExStyle: u32,
        lpClassName: *const u16,
        lpWindowName: *const u16,
        dwStyle: u32,
        X: i32,
        Y: i32,
        nWidth: i32,
        nHeight: i32,
        hWndParent: HWND,
        hMenu: *mut c_void,
        hInstance: HINSTANCE,
        lpParam: *mut c_void,
    ) -> HWND;
    pub fn DestroyWindow(hWnd: HWND) -> BOOL;
    pub fn SetWindowPos(
        hWnd: HWND,
        hWndInsertAfter: HWND,
        X: i32,
        Y: i32,
        cx: i32,
        cy: i32,
        uFlags: u32,
    ) -> BOOL;
    pub fn GetClientRect(hWnd: HWND, lpRect: *mut RECT) -> BOOL;
    pub fn InvalidateRect(hWnd: HWND, lpRect: *const RECT, bErase: BOOL) -> BOOL;
    pub fn SetFocus(hWnd: HWND) -> HWND;
    pub fn GetFocus() -> HWND;
    pub fn SetCapture(hWnd: HWND) -> HWND;
    pub fn ReleaseCapture() -> BOOL;
    pub fn DefWindowProcW(hWnd: HWND, Msg: u32, wParam: WPARAM, lParam: LPARAM) -> LRESULT;
    pub fn SetWindowLongPtrW(hWnd: HWND, nIndex: i32, dwNewLong: isize) -> isize;
    pub fn GetWindowLongPtrW(hWnd: HWND, nIndex: i32) -> isize;
    pub fn SendMessageW(hWnd: HWND, Msg: u32, wParam: WPARAM, lParam: LPARAM) -> LRESULT;
    pub fn BeginPaint(hWnd: HWND, lpPaint: *mut PAINTSTRUCT) -> HDC;
    pub fn EndPaint(hWnd: HWND, lpPaint: *const PAINTSTRUCT) -> BOOL;
    pub fn FillRect(hDC: HDC, lprc: *const RECT, hbr: HBRUSH) -> i32;
    pub fn FrameRect(hDC: HDC, lprc: *const RECT, hbr: HBRUSH) -> i32;
    pub fn DrawTextW(
        hdc: HDC,
        lpchText: *const u16,
        cchText: i32,
        lprc: *mut RECT,
        format: u32,
    ) -> i32;
    pub fn LoadCursorW(hInstance: HINSTANCE, lpCursorName: *const u16) -> HCURSOR;
}

#[cfg(windows)]
#[link(name = "gdi32")]
extern "system" {
    pub fn CreateCompatibleDC(hdc: HDC) -> HDC;
    pub fn DeleteDC(hdc: HDC) -> BOOL;
    pub fn CreateCompatibleBitmap(hdc: HDC, cx: i32, cy: i32) -> HBITMAP;
    pub fn SelectObject(hdc: HDC, h: HGDIOBJ) -> HGDIOBJ;
    pub fn DeleteObject(ho: HGDIOBJ) -> BOOL;
    pub fn BitBlt(
        hdc: HDC,
        x: i32,
        y: i32,
        cx: i32,
        cy: i32,
        hdcSrc: HDC,
        x1: i32,
        y1: i32,
        rop: u32,
    ) -> BOOL;
    pub fn CreateSolidBrush(color: u32) -> HBRUSH;
    pub fn SetBkMode(hdc: HDC, mode: i32) -> i32;
    pub fn SetTextColor(hdc: HDC, color: u32) -> u32;
    pub fn CreateFontW(
        cHeight: i32,
        cWidth: i32,
        cEscapement: i32,
        cOrientation: i32,
        cWeight: i32,
        bItalic: u32,
        bUnderline: u32,
        bStrikeOut: u32,
        iCharSet: u32,
        iOutPrecision: u32,
        iClipPrecision: u32,
        iQuality: u32,
        iPitchAndFamily: u32,
        pszFaceName: *const u16,
    ) -> HFONT;
}

#[cfg(windows)]
#[link(name = "gdiplus")]
extern "system" {
    pub fn GdiplusStartup(
        token: *mut usize,
        input: *const GdiplusStartupInput,
        output: *mut c_void,
    ) -> GpStatus;
    pub fn GdiplusShutdown(token: usize);
    pub fn GdipCreateFromHDC(hdc: HDC, graphics: *mut *mut GpGraphics) -> GpStatus;
    pub fn GdipDeleteGraphics(graphics: *mut GpGraphics) -> GpStatus;
    pub fn GdipSetInterpolationMode(graphics: *mut GpGraphics, interpolationMode: i32) -> GpStatus;
    pub fn GdipSetSmoothingMode(graphics: *mut GpGraphics, smoothingMode: i32) -> GpStatus;
    pub fn GdipLoadImageFromStream(stream: *mut IStreamRaw, image: *mut *mut GpImage) -> GpStatus;
    pub fn GdipDisposeImage(image: *mut GpImage) -> GpStatus;
    pub fn GdipGetImageWidth(image: *mut GpImage, width: *mut u32) -> GpStatus;
    pub fn GdipGetImageHeight(image: *mut GpImage, height: *mut u32) -> GpStatus;
    pub fn GdipDrawImageRectI(
        graphics: *mut GpGraphics,
        image: *mut GpImage,
        x: i32,
        y: i32,
        width: i32,
        height: i32,
    ) -> GpStatus;
}
