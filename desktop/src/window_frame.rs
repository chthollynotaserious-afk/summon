//! Keep winit's native resizable top-level window and full-size client area.
//! Only the main window needs hit testing for its custom title bar. Returning
//! HTCAPTION leaves moving, double-click, system menu and snap to Windows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Hit {
    Client,
    Caption,
    Zoom,
    Left,
    Right,
    Top,
    Bottom,
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

// All lengths are logical pixels. The control strip is three 42 x 40 buttons,
// with the same anchors as CaptionButtons in header.slint.
fn hit(x: f32, y: f32, width: f32, height: f32, drag_end: f32, maximized: bool) -> Hit {
    if !maximized {
        let edge = match (x < 6., x >= width - 6., y < 6., y >= height - 6.) {
            (true, _, true, _) => Hit::TopLeft,
            (_, true, true, _) => Hit::TopRight,
            (true, _, _, true) => Hit::BottomLeft,
            (_, true, _, true) => Hit::BottomRight,
            (true, _, _, _) => Hit::Left,
            (_, true, _, _) => Hit::Right,
            (_, _, true, _) => Hit::Top,
            (_, _, _, true) => Hit::Bottom,
            _ => Hit::Client,
        };
        if edge != Hit::Client {
            return edge;
        }
    }
    if y < 40. && x >= width - 126. {
        return if (width - 84. ..width - 42.).contains(&x) {
            Hit::Zoom
        } else {
            Hit::Client
        };
    }
    if maximized {
        return if drag_end > 0. && y < 68. && x < drag_end {
            Hit::Caption
        } else {
            Hit::Client
        };
    }
    // Under a dialog, never turn its controls (or Stop) into a drag region.
    if y < 12. || (drag_end > 0. && y < 68. && (x < drag_end || y >= 52.)) {
        Hit::Caption
    } else {
        Hit::Client
    }
}

#[cfg(windows)]
pub use native::{hand_over, release, sync};
#[cfg(not(windows))]
pub fn release(_: &crate::App) {}
#[cfg(not(windows))]
pub fn hand_over() {}

#[cfg(windows)]
mod native {
    use super::{Hit, hit};
    use crate::App;
    use slint::ComponentHandle;
    use slint::winit_030::{
        WinitWindowAccessor,
        winit::raw_window_handle::{HasWindowHandle, RawWindowHandle},
    };
    use windows_sys::Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
        Graphics::Dwm::{
            DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DwmSetWindowAttribute,
        },
        Graphics::Gdi::{
            GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow,
            ScreenToClient,
        },
        UI::{
            Input::KeyboardAndMouse::EnableWindow,
            Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
            WindowsAndMessaging::*,
        },
    };

    const ID: usize = 1;

    thread_local! {
        static SYNCED: std::cell::Cell<(usize, usize)> = const { std::cell::Cell::new((0, usize::MAX)) };
    }

    // The system file dialog disables this window while it is open. If its
    // process dies, Windows leaves us disabled, so always take input back.
    pub fn release(app: &App) {
        app.window().with_winit_window(|w| {
            if let Ok(handle) = w.window_handle()
                && let RawWindowHandle::Win32(handle) = handle.as_raw()
            {
                // SAFETY: owned, live top-level HWND on its UI thread.
                unsafe { EnableWindow(handle.hwnd.get() as HWND, 1) };
            }
            w.focus_window();
        });
    }

    // The next project's window belongs to another process. Windows lets it
    // come forward only if the one the user just clicked in agrees.
    pub fn hand_over() {
        // SAFETY: no pointers; refusal only leaves the window behind others.
        unsafe { AllowSetForegroundWindow(ASFW_ANY) };
    }

    pub fn sync(app: &App) {
        if !app.get_windows_frame() {
            return;
        }
        // Keep only numbers in Win32. No raw pointer to Slint, callback into
        // the renderer during layout or borrowed state surviving a hide/show.
        let drag = if app.get_modal().is_empty() {
            app.get_drag_end().clamp(0., 65535.) as usize
        } else {
            0
        };
        let scale = (app.window().scale_factor() * 1024.)
            .round()
            .clamp(1., 65535.) as usize;
        let data = (scale << 16) | drag;
        let installed = app.window().with_winit_window(|w| {
            let Ok(handle) = w.window_handle() else {
                return false;
            };
            let RawWindowHandle::Win32(handle) = handle.as_raw() else {
                return false;
            };
            let hwnd = handle.hwnd.get() as HWND;
            let key = hwnd as usize;
            let (prev_hwnd, prev_data) = SYNCED.with(|c| c.get());
            if prev_hwnd == key && prev_data == data {
                return true;
            }
            // SAFETY: owned, live top-level HWND on its UI thread. The
            // identical callback and ID update data without stacking hooks.
            let ok = unsafe {
                if prev_hwnd != key {
                    // A window without the system frame is square unless it asks.
                    // Windows 10 refuses this harmlessly.
                    let round = DWMWCP_ROUND;
                    DwmSetWindowAttribute(
                        hwnd,
                        DWMWA_WINDOW_CORNER_PREFERENCE as u32,
                        (&raw const round).cast(),
                        size_of_val(&round) as u32,
                    );
                }
                SetWindowSubclass(hwnd, Some(caption), ID, data) != 0
            };
            if ok {
                SYNCED.with(|c| c.set((key, data)));
            }
            ok
        });
        if installed == Some(false) {
            // Never leave the user with an immovable window.
            app.set_windows_frame(false);
        }
    }

    unsafe extern "system" fn caption(
        hwnd: HWND,
        msg: u32,
        wp: WPARAM,
        lp: LPARAM,
        id: usize,
        data: usize,
    ) -> LRESULT {
        // SAFETY: comctl32 invokes this on the HWND's thread until NCDESTROY.
        // Only WM_GETMINMAXINFO carries a writable pointer that we use.
        // Screen coordinates are signed, including on negative-origin displays.
        unsafe {
            match msg {
                WM_GETMINMAXINFO if lp != 0 => {
                    // Keep winit's minimum size and resize limits. A decorated
                    // top-level HWND normally overhangs its monitor when zoomed.
                    // Our whole surface is a client area, so fit the work area
                    // exactly and leave the taskbar outside the content.
                    let result = DefSubclassProc(hwnd, msg, wp, lp);
                    let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
                    let mut info = MONITORINFO {
                        cbSize: size_of::<MONITORINFO>() as u32,
                        ..Default::default()
                    };
                    if GetMonitorInfoW(monitor, &mut info) != 0 {
                        let limits = &mut *(lp as *mut MINMAXINFO);
                        let work = info.rcWork;
                        limits.ptMaxPosition.x = work.left - info.rcMonitor.left;
                        limits.ptMaxPosition.y = work.top - info.rcMonitor.top;
                        limits.ptMaxSize.x = work.right - work.left;
                        limits.ptMaxSize.y = work.bottom - work.top;
                    }
                    return result;
                }
                WM_NCHITTEST => {
                    let mut point = POINT {
                        x: lp as i16 as i32,
                        y: (lp >> 16) as i16 as i32,
                    };
                    let mut rect = RECT::default();
                    if GetClientRect(hwnd, &mut rect) != 0 && ScreenToClient(hwnd, &mut point) != 0
                    {
                        let scale = (data >> 16) as f32 / 1024.;
                        let zone = hit(
                            point.x as f32 / scale,
                            point.y as f32 / scale,
                            rect.right as f32 / scale,
                            rect.bottom as f32 / scale,
                            (data & 65535) as f32,
                            IsZoomed(hwnd) != 0,
                        );
                        return match zone {
                            Hit::Client => HTCLIENT,
                            Hit::Caption => HTCAPTION,
                            Hit::Zoom => HTMAXBUTTON,
                            Hit::Left => HTLEFT,
                            Hit::Right => HTRIGHT,
                            Hit::Top => HTTOP,
                            Hit::Bottom => HTBOTTOM,
                            Hit::TopLeft => HTTOPLEFT,
                            Hit::TopRight => HTTOPRIGHT,
                            Hit::BottomLeft => HTBOTTOMLEFT,
                            Hit::BottomRight => HTBOTTOMRIGHT,
                        } as LRESULT;
                    }
                }
                // HTMAXBUTTON exposes the native snap affordance. The
                // visual control is ours, outside the default caption rect.
                WM_NCLBUTTONDOWN if wp == HTMAXBUTTON as usize => {
                    let op = if IsZoomed(hwnd) != 0 {
                        SC_RESTORE
                    } else {
                        SC_MAXIMIZE
                    };
                    PostMessageW(hwnd, WM_SYSCOMMAND, op as usize, 0);
                    return 0;
                }
                WM_NCDESTROY => {
                    RemoveWindowSubclass(hwnd, Some(caption), id);
                }
                _ => {}
            }
            DefSubclassProc(hwnd, msg, wp, lp)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn physical_edges_and_caption_exclude_interactive_controls() {
        for scale in [1_f32, 1.25, 1.5] {
            let width = 1136. * scale;
            let height = 780. * scale;
            let at = |x: f32, y: f32, zoomed, drag| {
                hit(
                    (x * scale).round() / scale,
                    (y * scale).round() / scale,
                    width / scale,
                    height / scale,
                    drag,
                    zoomed,
                )
            };
            for (x, y, expected) in [
                (1., 1., Hit::TopLeft),
                (1134., 2., Hit::TopRight),
                (1., 778., Hit::BottomLeft),
                (1134., 778., Hit::BottomRight),
                (2., 400., Hit::Left),
                (1134., 400., Hit::Right),
                (200., 1., Hit::Top),
                (200., 778., Hit::Bottom),
                (200., 34., Hit::Caption),
                (630., 56., Hit::Caption),
                (520., 34., Hit::Client),
                (953., 34., Hit::Client),
                (1031., 20., Hit::Client),
                (1073., 20., Hit::Zoom),
                (1115., 20., Hit::Client),
                (147., 71., Hit::Client),
            ] {
                assert_eq!(at(x, y, false, 420.), expected);
            }
            assert_eq!(at(3., 3., true, 420.), Hit::Caption);
            assert_eq!(at(1134., 778., true, 420.), Hit::Client);
            assert_eq!(at(1073., 20., true, 420.), Hit::Zoom);
            assert_eq!(at(520., 4., true, 420.), Hit::Client);
            assert_eq!(at(520., 34., true, 420.), Hit::Client);
            assert_eq!(at(630., 56., true, 420.), Hit::Client);
            assert_eq!(at(220., 51., false, 0.), Hit::Client);
        }
    }
}
