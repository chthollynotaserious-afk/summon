//! Wine can signal a stale QS_PAINT indefinitely while PeekMessageW is empty.
//! Let new input or the existing winit timer wake us on repeated empty wakes.
use slint::winit_030::{
    CustomApplicationHandler, EventResult,
    winit::{event::StartCause, event_loop::ActiveEventLoop},
};
use std::time::{Duration, Instant};
use windows_sys::Win32::{
    System::LibraryLoader::{GetModuleHandleW, GetProcAddress},
    UI::WindowsAndMessaging::{
        GetQueueStatus, MSG, MsgWaitForMultipleObjectsEx, PM_NOREMOVE, PeekMessageW, QS_ALLINPUT,
        QS_PAINT,
    },
};

pub fn configure(backend: slint::BackendSelector) -> slint::BackendSelector {
    // SAFETY: the names are terminated literals. No library is loaded or called.
    let wine = unsafe {
        let ntdll = GetModuleHandleW(windows_sys::core::w!("ntdll.dll"));
        !ntdll.is_null()
            && GetProcAddress(ntdll, windows_sys::core::s!("wine_get_version")).is_some()
    };
    if wine {
        backend.with_winit_custom_application_handler(Idle::default())
    } else {
        backend
    }
}

#[derive(Default)]
struct Idle {
    consecutive: u8,
}

impl CustomApplicationHandler for Idle {
    fn new_events(&mut self, event_loop: &ActiveEventLoop, cause: StartCause) -> EventResult {
        let previous = std::mem::take(&mut self.consecutive);
        if let StartCause::WaitCancelled { start, requested_resume } = cause
            && !event_loop.exiting()
            && start.elapsed() < Duration::from_millis(2)
            // SAFETY: only inspect this thread's queue. No fresh input in the low word.
            && unsafe { GetQueueStatus(QS_ALLINPUT) } == QS_PAINT << 16
        {
            if previous < 3 {
                self.consecutive = previous + 1;
                return EventResult::Propagate;
            }
            // SAFETY: inspect all windows with a writable MSG without removing events.
            // With zero handles, wait for *new* messages up to winit's own deadline.
            unsafe {
                let mut msg = MSG::default();
                if PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE) == 0
                    && !event_loop.exiting()
                {
                    let ms = requested_resume.map_or(u32::MAX, |at| {
                        at.saturating_duration_since(Instant::now())
                            .as_millis()
                            .min(u128::from(u32::MAX - 1)) as u32
                    });
                    if ms > 0 {
                        MsgWaitForMultipleObjectsEx(0, std::ptr::null(), ms, QS_ALLINPUT, 0);
                    }
                }
            }
        }
        EventResult::Propagate
    }
}
