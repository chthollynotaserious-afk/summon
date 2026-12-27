//! Tray and compact windows. Never pass conversation data to these views.
use super::{App, restore};
use slint::winit_030::WinitWindowAccessor;
use slint::{ComponentHandle, Timer, TimerMode, Weak};
use std::time::Duration;

mod tray_view {
    slint::slint! {
        #[edition = "1.19"]
        export { Tray } from "ui/tray.slint";
    }
}
mod compact {
    slint::slint! {
        #[edition = "1.19"]
        export { Mini } from "ui/mini.slint";
    }
}
mod banner {
    slint::slint! {
        #[edition = "1.19"]
        export { Notice } from "ui/notice.slint";
    }
}
pub struct Shell {
    tray: tray_view::Tray,
    mini: compact::Mini,
    toast: banner::Notice,
    timer: Timer,
    summary: std::cell::Cell<&'static str>,
}
fn command(app: &Weak<App>, mini: &Weak<compact::Mini>, op: &str) {
    let (Some(main), Some(tiny)) = (app.upgrade(), mini.upgrade()) else {
        return;
    };
    match op {
        "show" => {
            let _ = tiny.hide();
            restore(&main);
        }
        "mini" => {
            if tiny.show().is_ok() {
                main.set_obscured(true);
                let _ = main.hide();
            }
        }
        "hide" => {
            let _ = tiny.hide();
        }
        "stop" => main.invoke_act("send".into(), "STOP".into()),
        "exit" => super::quit(),
        "shutdown" => {
            let _ = tiny.hide();
            restore(&main);
            if main.get_modal().is_empty() {
                main.set_modal("shutdown".into());
            }
        }
        _ => {}
    }
}
impl Shell {
    pub fn new(app: &App) -> Result<Self, slint::PlatformError> {
        let mini = compact::Mini::new()?;
        let toast = banner::Notice::new()?;
        let tray = tray_view::Tray::new()?;
        let (main, tiny) = (app.as_weak(), mini.as_weak());
        tray.on_command(move |op| command(&main, &tiny, &op));
        let (main, tiny) = (app.as_weak(), mini.as_weak());
        mini.on_command(move |op| command(&main, &tiny, &op));
        let (main, tiny, tip) = (app.as_weak(), mini.as_weak(), toast.as_weak());
        toast.on_open(move || {
            if let Some(t) = tip.upgrade() {
                let _ = t.hide();
            }
            command(&main, &tiny, "show");
        });
        let tip = toast.as_weak();
        toast.on_dismiss(move || {
            if let Some(t) = tip.upgrade() {
                let _ = t.hide();
            }
        });
        Ok(Self {
            tray,
            mini,
            toast,
            timer: Timer::default(),
            summary: std::cell::Cell::new(""),
        })
    }
    pub fn open_mini(&self, a: &App) {
        command(&a.as_weak(), &self.mini.as_weak(), "mini")
    }
    pub fn show(&self, a: &App) {
        let _ = self.toast.hide();
        command(&a.as_weak(), &self.mini.as_weak(), "show");
    }
    pub fn update(&self, app: &App) {
        let english = app.get_english();
        self.tray.set_english(english);
        self.mini.set_english(english);
        self.toast.set_english(english);
        self.toast
            .set_summary(super::labels::label(self.summary.get(), english).into());
        self.mini.set_count(app.get_running());
        self.mini.set_dark(app.get_dark());
        self.toast.set_dark(app.get_dark());
        let status = if app.get_paused() {
            "已暂停"
        } else if app.get_halted() {
            "低于停工线"
        } else if app.get_modal() == "confirm" {
            "待确认"
        } else if app.get_running() > 0 {
            "等待回执"
        } else if app.get_unresolved() > 0 {
            "待核实"
        } else {
            "就绪"
        };
        self.mini
            .set_status(super::labels::label(status, english).into());
    }
    pub fn notify(&self, app: &App, event: &str) {
        let summary = match event {
            "approval" => "有一项请求等待确认",
            "receipt" => "任务状态已更新，请查原单",
            "quota" => "额度状态已变化，请核对",
            _ => return,
        };
        // The main approval already owns the foreground. Only alert separately
        // for a hidden or inactive window; never put content in the alert.
        if event == "approval"
            && app.window().is_visible()
            && app
                .window()
                .with_winit_window(|w| w.has_focus())
                .unwrap_or(false)
        {
            return;
        }
        self.summary.set(summary);
        self.toast
            .set_summary(super::labels::label(summary, app.get_english()).into());
        if self.toast.show().is_err() {
            return;
        }
        let window = self.toast.window();
        window.with_winit_window(|w| {
            if let Some(screen) = w.current_monitor() {
                let start = screen.position();
                let size = screen.size();
                let bounds = w.outer_size();
                let margin = (24.0 * w.scale_factor()).round() as i32;
                window.set_position(slint::PhysicalPosition::new(
                    start.x + (size.width - bounds.width.min(size.width)) as i32 - margin,
                    start.y + (size.height - bounds.height.min(size.height)) as i32 - margin * 3,
                ));
            }
        });
        let tip = self.toast.as_weak();
        self.timer
            .start(TimerMode::SingleShot, Duration::from_secs(5), move || {
                if let Some(t) = tip.upgrade() {
                    let _ = t.hide();
                }
            });
    }
}
