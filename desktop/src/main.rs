#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

mod shell;
mod wire;
use serde_json::json;
use slint::winit_030::{EventResult, WinitWindowAccessor, winit};
use slint::{ComponentHandle, ModelRc, SharedString, VecModel};
use std::sync::{Arc, Mutex};
use wire::{Frame, Item, Pipe, View};

slint::slint! {
    #[edition = "1.19"]
    export { App, Row } from "ui/app.slint";
}

fn row(item: &Item) -> Row {
    Row {
        key: item.key.as_str().into(),
        title: item.title.as_str().into(),
        initial: item.title.chars().next().unwrap_or('?').to_string().into(),
        subtitle: item.subtitle.as_str().into(),
        body: item.body.as_str().into(),
        stamp: item.stamp.as_str().into(),
        tag: item.tag.as_str().into(),
        route: item.route.as_str().into(),
        enabled: item.enabled,
        busy: item.busy,
    }
}
fn rows<'a>(items: impl IntoIterator<Item = &'a Item>) -> ModelRc<Row> {
    ModelRc::new(VecModel::from(
        items.into_iter().map(row).collect::<Vec<_>>(),
    ))
}
fn restore(app: &App) {
    let _ = app.show();
    app.window().with_winit_window(|w| {
        w.set_minimized(false);
        w.focus_window()
    });
}
fn quit() {
    let _ = slint::quit_event_loop();
}
fn present(app: &App, s: &View) {
    if app.get_group() != s.group.as_str() {
        app.set_draft("".into());
        app.set_interject(false);
        app.set_modal("".into());
        app.set_notice("".into());
        app.set_ticket("".into());
        app.set_detail_text("".into());
    }
    app.set_group(s.group.as_str().into());
    let title = s
        .groups
        .iter()
        .find(|g| g.key == s.group)
        .map(|g| g.title.as_str())
        .unwrap_or("群聊");
    app.set_group_name(title.into());
    app.set_project(s.project.as_str().into());
    app.set_members(rows(&s.members));
    app.set_groups(rows(&s.groups));
    app.set_jobs(rows(&s.jobs));
    app.set_messages(rows(s.jobs.iter().take(24).rev()));
    app.set_quotas(rows(&s.quotas));
    app.set_paused(s.paused);
    app.set_halted(s.halted);
    app.set_demo(s.demo);
    app.set_dark(s.dark);
    app.set_desk(s.desk);
    app.set_cli_error(s.cli_error);
    app.set_floor(s.floor.to_string().into());
    app.set_running(s.running);
    if app.get_modal() == "member" {
        member(app, s, &app.get_seat());
    }
}
fn member(app: &App, s: &View, seat: &str) {
    let Some(pin) = s.members.iter().find(|m| m.key == seat) else {
        return;
    };
    if pin.busy {
        app.set_ticket("".into());
        app.set_detail_title(format!("{} · {}", pin.title, pin.tag).into());
        app.set_detail_text(
            "任务在途、结果未知或待验收期间无法换绑。请先查看原单，完成验收或结束任务。".into(),
        );
        app.set_modal("detail".into());
        return;
    }
    let role = seat.split('.').next().unwrap_or(seat);
    app.set_seat(seat.into());
    app.set_routes(rows(s.choices.get(role).into_iter().flatten()));
    app.set_modal("member".into());
}

#[derive(Default)]
struct Display {
    view: Option<Box<View>>,
    confirmation: Option<String>,
}
impl Display {
    fn receive(&mut self, app: &App, frame: Frame) {
        match frame {
            Frame::State(s) => {
                present(app, &s);
                self.view = Some(s)
            }
            Frame::Question {
                id,
                message,
                details,
            } => {
                self.confirmation = Some(id);
                app.set_question(message.into());
                app.set_preview(details.unwrap_or_default().into());
                app.set_modal("confirm".into());
                app.invoke_signal("approval".into());
            }
            Frame::Cancel => {
                self.confirmation = None;
                app.set_question("".into());
                app.set_preview("".into());
                if app.get_modal() == "confirm" {
                    app.set_modal("".into());
                }
            }
            Frame::Note { title, body, panel } => {
                let first = body.lines().next().unwrap_or_default();
                let hint = if first.is_empty() || first.starts_with('{') || first.starts_with('[') {
                    title.clone()
                } else {
                    format!("{title}   ·   {first}")
                };
                app.set_notice(hint.into());
                app.set_detail_title(title.into());
                app.set_detail_text(body.into());
                if panel && self.confirmation.is_none() {
                    app.set_modal("detail".into());
                }
            }
            Frame::Show => app.invoke_signal("show".into()),
            Frame::Notify { event } => app.invoke_signal(event.into()),
            Frame::Quit => quit(),
        }
        app.invoke_signal("update".into());
    }
    fn action(&mut self, app: &App, pipe: &Pipe, action: &str, arg: &str) {
        let group = app.get_group().to_string();
        match action {
            "exit" => quit(),
            "mini" => app.invoke_signal("mini".into()),
            "hide" => {
                let _ = app.hide();
            }
            "shutdown" => pipe.send(json!({"action":"shutdown","confirmed":true})),
            "approve" | "reject" => {
                if let Some(id) = self.confirmation.take() {
                    pipe.send(
                        json!({"action":"answer","yes":action=="approve","group":group,"id":id}),
                    );
                }
            }
            "send" | "interject" => {
                if arg == "STOP" {
                    app.set_modal("".into());
                }
                if !arg.starts_with("/summon show ") && !arg.starts_with("/summon check ") {
                    app.set_ticket("".into());
                }
                pipe.send(json!({"action":"send","line":arg,"group":group,"interject":action=="interject"}));
                if app.get_draft() == arg {
                    app.set_draft("".into());
                    app.set_interject(false);
                    app.invoke_focus_input();
                }
            }
            "create" => pipe.send(json!({"action":"create","name":arg})),
            "switch" => pipe.send(json!({"action":"switch","group":arg})),
            "refresh" | "theme" => pipe.send(json!({"action":action})),
            "member" => {
                if let Some(v) = &self.view {
                    member(app, v, arg)
                }
            }
            "mention" => {
                if let Some(m) = self
                    .view
                    .as_ref()
                    .and_then(|s| s.members.iter().find(|m| m.key == arg))
                {
                    app.set_draft(format!("{}@{} ", app.get_draft(), m.title).into());
                    app.invoke_focus_input();
                }
            }
            _ => {}
        }
    }
}

fn shortcuts(app: &App) {
    use winit::event::{ElementState, WindowEvent};
    use winit::keyboard::{Key, KeyCode, ModifiersState, NamedKey, PhysicalKey};
    let weak = app.as_weak();
    let mut mods = ModifiersState::empty();
    app.window().on_winit_window_event(move |_, event| {
        let Some(a) = weak.upgrade() else {
            return EventResult::Propagate;
        };
        match event {
            WindowEvent::ModifiersChanged(m) => mods = m.state(),
            WindowEvent::KeyboardInput { event: e, .. }
                if e.state == ElementState::Pressed && !e.repeat =>
            {
                if mods.control_key() && e.physical_key == PhysicalKey::Code(KeyCode::KeyQ) {
                    quit();
                } else if mods.control_key() && e.physical_key == PhysicalKey::Code(KeyCode::KeyM) {
                    a.invoke_signal("mini".into());
                } else if mods.control_key()
                    && mods.shift_key()
                    && e.physical_key == PhysicalKey::Code(KeyCode::KeyS)
                {
                    a.invoke_act("send".into(), "STOP".into());
                } else if e.logical_key == Key::Named(NamedKey::Escape) && !a.get_modal().is_empty()
                {
                    if a.get_modal() == "confirm" {
                        a.invoke_act("reject".into(), "".into());
                    }
                    a.set_modal("".into());
                    a.invoke_focus_input();
                } else {
                    return EventResult::Propagate;
                }
                return EventResult::PreventDefault;
            }
            _ => {}
        }
        EventResult::Propagate
    });
}
fn main() -> Result<(), slint::PlatformError> {
    if std::env::args().nth(1).as_deref() != Some("--attached") {
        eprintln!("Use the supplied launcher or node scripts/desktop.cjs --demo");
        std::process::exit(2)
    }
    slint::BackendSelector::new()
        .with_winit_window_attributes_hook(|attrs| {
            if attrs.title == "Summon Notice" {
                attrs.with_active(false)
            } else {
                attrs
            }
        })
        .select()?;
    let app = App::new()?;
    let shell = shell::Shell::new(&app)?;
    let owner = app.as_weak();
    app.on_signal(move |event| {
        let Some(main) = owner.upgrade() else { return };
        match event.as_str() {
            "show" => shell.show(&main),
            "mini" => shell.open_mini(&main),
            "update" => shell.update(&main),
            event => shell.notify(&main, event),
        }
    });
    let state = Arc::new(Mutex::new(Display::default()));
    let allow = state.clone();
    let view = app.as_weak();
    let pipe = Pipe::connect(move |event| {
        if let Some(a) = view.upgrade() {
            state.lock().unwrap().receive(&a, event)
        }
    });
    let actions = pipe.clone();
    let weak = app.as_weak();
    app.on_act(move |action: SharedString, arg: SharedString| {
        if let Some(a) = weak.upgrade() {
            allow.lock().unwrap().action(&a, &actions, &action, &arg);
        }
    });
    app.window()
        .on_close_requested(|| slint::CloseRequestResponse::HideWindow);
    app.show()?;
    shortcuts(&app);
    pipe.send(json!({"action":"ready"}));
    slint::run_event_loop_until_quit()
}
