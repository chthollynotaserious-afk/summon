use super::*;
use slint::platform::{
    Platform, WindowAdapter,
    software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
};
use std::rc::Rc;

struct Headless;
impl Platform for Headless {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer))
    }
}

#[test]
fn catalog_drafts_and_approval_are_isolated_from_chat() {
    slint::platform::set_platform(Box::new(Headless)).unwrap();
    let app = App::new().unwrap();
    app.set_group("demo".into());
    app.set_draft("keep my message".into());
    let mut display = Display::default();
    let (pipe, rx) = Pipe::capture();
    let frame = |stage| {
        serde_json::from_value(json!({
            "kind":"catalog","stage":stage,"items":[],"info":"","body":"",
            "id":"ticket","project":"test","folder":"/tmp","editable":true
        }))
        .unwrap()
    };
    display.action(&app, &pipe, "cli-open", "");
    assert_eq!(rx.try_recv().unwrap()["action"], "catalog");
    display.receive(&app, frame("list"));
    assert_eq!(app.get_modal(), "clients");
    let mut draft = app.get_client_form();
    draft.executable = "/example/tool".into();
    draft.work = true;
    draft.read_only = true;
    draft.subscription = true;
    app.set_client_form(draft);
    display.action(&app, &pipe, "cli-prepare", "");
    let msg = rx.try_recv().unwrap();
    assert_eq!(msg["form"]["roles"], "work");
    assert_eq!(msg["form"]["protocol"], "text");
    assert_eq!(msg["form"]["executable"], "/example/tool");
    display.receive(&app, frame("review"));
    display.action(&app, &pipe, "cli-approve", "ticket");
    assert_eq!(
        rx.try_recv().unwrap(),
        json!({"action":"catalog","group":"demo","op":"approve",
        "id":"ticket","readOnly":false,"noOverage":false})
    );
    display.receive(&app, frame("clear"));
    assert!(app.get_modal().is_empty());
    assert!(app.get_client_form().executable.is_empty());
    assert_eq!(app.get_draft(), "keep my message");
}

#[test]
fn quota_fractions_and_weekly_markers_do_not_invent_values() {
    for value in [None, Some(1.01), Some(-0.01), Some(f32::NAN)] {
        let m = meter(&wire::Quota {
            remaining: value,
            ..Default::default()
        });
        assert!(!m.known);
    }
    let value = serde_json::from_value(json!({
        "title":"Blue", "subtitle":"重置未知", "remaining":0.0,
        "weekly":true, "held":true, "fresh":false
    }))
    .unwrap();
    let m = meter(&value);
    assert!(m.known && m.weekly && m.held && !m.fresh);
    assert_eq!(m.fraction, 0.);
    assert_eq!(m.detail, "重置未知");
    let m = meter(&wire::Quota {
        remaining: Some(1.),
        fresh: true,
        ..Default::default()
    });
    assert!(m.known && m.fresh && !m.weekly && !m.held);
    assert_eq!(m.fraction, 1.);
}
