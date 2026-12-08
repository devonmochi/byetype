use std::sync::atomic::{AtomicU32, Ordering};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const BUBBLE_WIDTH: f64 = 140.0;
const BUBBLE_HEIGHT: f64 = 64.0;
const OFFSET_X: f64 = 10.0;
const OFFSET_Y: f64 = 10.0;
const MAX_BUBBLES: u32 = 3;

/// 取样区域：胶囊在气泡窗口里居中，取药丸所在的 130×34（逻辑点）。
#[cfg(target_os = "macos")]
const SAMPLE_WIDTH: f64 = 130.0;
#[cfg(target_os = "macos")]
const SAMPLE_HEIGHT: f64 = 34.0;
/// 取样区域的平均灰度低于这个值就算背景暗，用浅色胶囊。
#[cfg(target_os = "macos")]
const DARK_GRAY: u64 = 120;

/// Generation counter per bubble slot — prevents stale delayed hides
static SHOW_GEN: [AtomicU32; 3] = [
    AtomicU32::new(0),
    AtomicU32::new(0),
    AtomicU32::new(0),
];

fn gen_index(task_id: u32) -> usize {
    // 钳制到预创建池大小,避免 max_parallel 配置超过 MAX_BUBBLES 时
    // label 与索引错位导致 bubble 静默失败 / SHOW_GEN 代次互相干扰。
    let slot = task_id.min(MAX_BUBBLES);
    (slot as usize).saturating_sub(1)
}

fn cursor_position() -> (f64, f64) {
    #[cfg(target_os = "macos")]
    {
        use core_graphics::event::CGEvent;
        use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
        if let Ok(source) = CGEventSource::new(CGEventSourceStateID::HIDSystemState) {
            if let Ok(event) = CGEvent::new(source) {
                let point = event.location();
                return (point.x, point.y);
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::Foundation::POINT;
        use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut point = POINT { x: 0, y: 0 };
        if unsafe { GetCursorPos(&mut point) } != 0 {
            return (point.x as f64, point.y as f64);
        }
    }

    (100.0, 100.0)
}

fn label_for(task_id: u32) -> String {
    // 钳制到预创建池大小,与 gen_index 保持一致,
    // 避免 max_parallel 超过 MAX_BUBBLES 时 get_webview_window 返回 None。
    let slot = task_id.min(MAX_BUBBLES);
    format!("bubble-{}", slot)
}

/// Pre-create a pool of hidden bubble windows at startup.
pub fn init(app: &AppHandle) -> Result<(), String> {
    for i in 1..=MAX_BUBBLES {
        let label = label_for(i);
        create_window(app, &label)?;
    }
    Ok(())
}

fn create_window(app: &AppHandle, label: &str) -> Result<(), String> {
    let mut builder =
        WebviewWindowBuilder::new(app, label, WebviewUrl::App("bubble.html".into()))
        .title("")
        .inner_size(BUBBLE_WIDTH, BUBBLE_HEIGHT)
        .position(-200.0, -200.0)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(false);

    builder = builder.transparent(true).shadow(false);

    builder
        .build()
        .map(|_| ())
        .map_err(|error| format!("预创建气泡{label}失败：{error}"))
}

pub fn show(app: &AppHandle, task_id: u32) -> Result<(), String> {
    let label = label_for(task_id);

    // Bump generation so any pending hide for this slot is invalidated
    let idx = gen_index(task_id);
    SHOW_GEN[idx].fetch_add(1, Ordering::SeqCst);

    show_status(app, &label, task_id)
}

fn show_status(app: &AppHandle, label: &str, task_id: u32) -> Result<(), String> {
    let (cx, cy) = cursor_position();

    if let Some(win) = app.get_webview_window(label) {
        // Clear old content first to prevent flash of stale state
        let _ = app.emit_to(label, "clear-bubble", serde_json::json!({}));

        // 光标右下偏移,超出屏幕则反向贴边
        let top_left = position_near_cursor(&win, cx, cy);

        // 显示前读一次气泡下方的屏幕亮度：背景暗就用浅色胶囊，背景亮就用深色胶囊。
        // 读不到（没有屏幕录制权限、截图失败）时前端跟随系统外观。
        #[cfg(target_os = "macos")]
        let theme = top_left.and_then(|(x, y)| background_theme(x, y));
        #[cfg(not(target_os = "macos"))]
        let theme: Option<&str> = None;

        // Show window BEFORE emitting events — on Windows, WebView2 may not
        // process events while the window is hidden.
        // Windows: use SW_SHOWNOACTIVATE to avoid stealing focus from the
        // foreground application (e.g. chat input boxes).
        #[cfg(target_os = "windows")]
        {
            use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
            match win.hwnd() {
                Ok(h) => {
                    let hwnd = h.0 as *mut std::ffi::c_void;
                    unsafe { ShowWindow(hwnd, SW_SHOWNOACTIVATE); }
                }
                Err(e) => {
                    eprintln!("[Bubble] hwnd failed for {}: {}", label, e);
                    let _ = win.show();
                }
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = win.show();
        }
        let mut payload = serde_json::json!({ "taskNumber": task_id, "status": "preparing" });
        if let Some(theme) = theme {
            payload["theme"] = serde_json::Value::from(theme);
        }
        let _ = app.emit_to(
            label,
            "show-bubble",
            payload,
        );
    } else {
        eprintln!("[Bubble] Window {} not found in pool", label);
    }

    Ok(())
}

pub fn update(app: &AppHandle, task_id: u32, status: &str) -> Result<(), String> {
    let label = label_for(task_id);
    app.emit_to(
        &label,
        "update-bubble",
        serde_json::json!({ "taskNumber": task_id, "status": status }),
    )
    .map_err(|e| format!("Failed to update bubble: {}", e))
}

/// 把实时音量发给对应气泡窗口，驱动声纹条高度。气泡已隐藏时静默丢弃。
pub fn emit_level(app: &AppHandle, task_id: u32, level: f32) {
    let label = label_for(task_id);
    let _ = app.emit_to(
        &label,
        "audio-level",
        serde_json::json!({ "level": level }),
    );
}

/// 把 bubble 定位到光标右下偏移处,超出屏幕则反向贴边。
///
/// 坐标系约定:
/// - macOS: 光标 (CGEvent) 与 Monitor API 都用逻辑点 → LogicalPosition。
/// - Windows: 光标 (GetCursorPos) 与 Monitor API 都用物理像素 → PhysicalPosition。
///
/// 返回 macOS 上气泡左上角的逻辑坐标,供取样背景亮度用;其他平台返回 None。
fn position_near_cursor(win: &WebviewWindow, cx: f64, cy: f64) -> Option<(f64, f64)> {
    let monitors = match win.available_monitors() {
        Ok(m) if !m.is_empty() => m,
        _ => {
            // 兜底:沿用旧的纯偏移逻辑
            #[cfg(target_os = "windows")]
            { let _ = win.set_position(tauri::Position::Physical(
                tauri::PhysicalPosition::new((cx + OFFSET_X) as i32, (cy + OFFSET_Y) as i32))); }
            #[cfg(not(target_os = "windows"))]
            { let _ = win.set_position(tauri::Position::Logical(
                tauri::LogicalPosition::new(cx + OFFSET_X, cy + OFFSET_Y))); }
            return None;
        }
    };

    #[cfg(target_os = "macos")]
    {
        let monitor = monitors.iter().find(|m| {
            let s = m.scale_factor();
            let l = m.position().x as f64 / s;
            let t = m.position().y as f64 / s;
            let r = l + m.size().width as f64 / s;
            let b = t + m.size().height as f64 / s;
            cx >= l && cx < r && cy >= t && cy < b
        }).unwrap_or(&monitors[0]);
        let s = monitor.scale_factor();
        let l = monitor.position().x as f64 / s;
        let t = monitor.position().y as f64 / s;
        let r = l + monitor.size().width as f64 / s;
        let b = t + monitor.size().height as f64 / s;

        let (x, y) = pick_pos(cx, cy, BUBBLE_WIDTH, BUBBLE_HEIGHT, l, t, r, b, OFFSET_X, OFFSET_Y);
        let _ = win.set_position(tauri::Position::Logical(
            tauri::LogicalPosition::new(x, y),
        ));
        Some((x, y))
    }

    #[cfg(target_os = "windows")]
    {
        let monitor = monitors.iter().find(|m| {
            let pos = m.position();
            let size = m.size();
            cx >= pos.x as f64
                && cx < (pos.x + size.width as i32) as f64
                && cy >= pos.y as f64
                && cy < (pos.y + size.height as i32) as f64
        }).unwrap_or(&monitors[0]);
        let s = monitor.scale_factor();
        // bubble 尺寸是逻辑像素,Windows 比较时需转物理
        let pw = BUBBLE_WIDTH * s;
        let ph = BUBBLE_HEIGHT * s;
        let l = monitor.position().x as f64;
        let t = monitor.position().y as f64;
        let r = l + monitor.size().width as f64;
        let b = t + monitor.size().height as f64;
        let off_x = OFFSET_X * s;
        let off_y = OFFSET_Y * s;

        let (x, y) = pick_pos(cx, cy, pw, ph, l, t, r, b, off_x, off_y);
        let _ = win.set_position(tauri::Position::Physical(
            tauri::PhysicalPosition::new(x as i32, y as i32),
        ));
        None
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = win.set_position(tauri::Position::Logical(
            tauri::LogicalPosition::new(cx + OFFSET_X, cy + OFFSET_Y),
        ));
        None
    }
}

/// 读气泡下方一块屏幕的平均亮度,决定气泡用浅色还是深色。
///
/// 返回 "light"(背景暗,用浅色胶囊)或 "dark"(背景亮,用深色胶囊)。
/// 没有屏幕录制权限、找不到显示器或截图失败时返回 None,前端改用系统外观。
#[cfg(target_os = "macos")]
fn background_theme(x: f64, y: f64) -> Option<&'static str> {
    use core_graphics::access::ScreenCaptureAccess;
    use core_graphics::display::CGDisplay;
    use core_graphics::geometry::{CGPoint, CGRect, CGSize};

    // 没有权限时截图只有壁纸,亮度不可信。首次会弹一次系统授权框。
    let access = ScreenCaptureAccess::default();
    if !access.preflight() {
        access.request();
        return None;
    }

    let rect = CGRect::new(
        &CGPoint::new(
            x + (BUBBLE_WIDTH - SAMPLE_WIDTH) / 2.0,
            y + (BUBBLE_HEIGHT - SAMPLE_HEIGHT) / 2.0,
        ),
        &CGSize::new(SAMPLE_WIDTH, SAMPLE_HEIGHT),
    );
    let display = CGDisplay::active_displays()
        .ok()?
        .into_iter()
        .map(CGDisplay::new)
        .find(|d| {
            let b = d.bounds();
            rect.origin.x >= b.origin.x
                && rect.origin.x < b.origin.x + b.size.width
                && rect.origin.y >= b.origin.y
                && rect.origin.y < b.origin.y + b.size.height
        })?;
    let gray = average_gray(&display.image_for_rect(rect)?)?;
    Some(if gray < DARK_GRAY { "light" } else { "dark" })
}

/// 截图的平均灰度(0 到 255)。隔行隔列取样,只看颜色通道,不看透明度。
#[cfg(target_os = "macos")]
fn average_gray(image: &core_graphics::image::CGImage) -> Option<u64> {
    let bpp = (image.bits_per_pixel() / 8) as usize;
    let width = image.width() as usize;
    let height = image.height() as usize;
    let row = image.bytes_per_row() as usize;
    if bpp < 3 || width == 0 || height == 0 || row < width * bpp {
        return None;
    }
    let data = image.data();
    let bytes = data.bytes();
    if bytes.len() < row * height {
        return None;
    }

    let mut samples: Vec<&[u8]> = Vec::new();
    for yy in (0..height).step_by(2) {
        let line = &bytes[yy * row..yy * row + width * bpp];
        for px in line.chunks_exact(bpp).step_by(2) {
            samples.push(px);
        }
    }
    if samples.is_empty() {
        return None;
    }

    // 32 位像素里有一个字节是透明度。屏幕内容不透明,透明度恒为 255:
    // 每个像素首字节都是 255 时,首字节是透明度,颜色从第二个字节取。
    let skip_first = bpp == 4 && samples.iter().all(|p| p[0] == 255);
    let mut sum = 0u64;
    for px in &samples {
        let c = if skip_first { &px[1..4] } else { &px[0..3] };
        sum += (c[0] as u64 + c[1] as u64 + c[2] as u64) / 3;
    }
    Some(sum / samples.len() as u64)
}

/// 选位:光标右下放得下就右下,否则反向(左上),最后 clamp 到屏内兜底。
#[allow(clippy::too_many_arguments)]
fn pick_pos(
    cx: f64, cy: f64, w: f64, h: f64,
    l: f64, t: f64, r: f64, b: f64,
    off_x: f64, off_y: f64,
) -> (f64, f64) {
    let mut x = cx + off_x;
    let mut y = cy + off_y;
    if x + w > r { x = cx - off_x - w; }
    if y + h > b { y = cy - off_y - h; }
    if x < l { x = l; }
    if y < t { y = t; }
    if x + w > r { x = r - w; }
    if y + h > b { y = b - h; }
    (x, y)
}

pub fn hide(app: &AppHandle, task_id: u32, delay_ms: u64) -> Result<(), String> {
    let label = label_for(task_id);
    let app_handle = app.clone();

    // Capture current generation — if show() bumps it before we wake, skip hide
    let idx = gen_index(task_id);
    let gen_at_schedule = SHOW_GEN[idx].load(Ordering::SeqCst);

    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(delay_ms));

        // Abort if a new show() happened while we were sleeping
        if SHOW_GEN[idx].load(Ordering::SeqCst) != gen_at_schedule {
            return;
        }

        if let Some(win) = app_handle.get_webview_window(&label) {
            // Clear content so next show won't flash stale state
            let _ = app_handle.emit_to(&label, "clear-bubble", serde_json::json!({}));
            let _ = win.hide();
            let _ = win.set_position(tauri::Position::Logical(
                tauri::LogicalPosition::new(-200.0, -200.0),
            ));
        }
    });
    Ok(())
}
