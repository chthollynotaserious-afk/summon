//! In-memory rendering checks for the actual Slint layout. They do not
//! substitute for testing Windows snap, native menus or OS hit testing.
use super::App;
use slint::{
    ComponentHandle, Image, PhysicalSize, Rgb8Pixel, Rgba8Pixel, SharedPixelBuffer,
    platform::{
        Platform, WindowAdapter, WindowEvent,
        software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
    },
};
use std::rc::Rc;

slint::slint! {
    #[edition = "1.19"]
    import { Avatar, Portrait } from "ui/kit.slint"; export { Portrait }
    export component SampleAvatar inherits Window {
        in property <image> art;
        background: #273848;
        Avatar { icon: root.art; height: 33px; }
    }
}

struct Headless(Rc<MinimalSoftwareWindow>);
impl Platform for Headless {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(self.0.clone())
    }
}
fn prepare() -> Rc<MinimalSoftwareWindow> {
    let window = MinimalSoftwareWindow::new(RepaintBufferType::NewBuffer);
    slint::platform::set_platform(Box::new(Headless(window.clone()))).unwrap();
    window
}

fn render(window: &MinimalSoftwareWindow, width: u32, height: u32) -> Vec<Rgb8Pixel> {
    window.set_size(PhysicalSize::new(width, height));
    window.request_redraw();
    let mut pixels = vec![Rgb8Pixel::default(); (width * height) as usize];
    assert!(window.draw_if_needed(|r| {
        r.render(&mut pixels, width as usize);
    }));
    pixels
}

#[test]
fn avatar_alpha_composites_over_the_current_surface() {
    let window = prepare();
    let sample = SampleAvatar::new().unwrap();
    sample.global::<Portrait>().on_render(super::portrait::render);
    let mut mark = SharedPixelBuffer::<Rgba8Pixel>::new(26, 26);
    for pixel in mark.make_mut_slice().iter_mut().skip(26 * 9).take(26 * 8) {
        *pixel = Rgba8Pixel::new(64, 200, 255, 255);
    }
    sample.set_art(Image::from_rgba8(mark));
    sample.show().unwrap();
    let pixels = render(&window, 33, 33);
    assert_eq!(pixels[6 * 33 + 16], Rgb8Pixel::new(39, 56, 72));
    assert_eq!(pixels[16 * 33 + 16], Rgb8Pixel::new(64, 200, 255));
}

#[test]
fn windows_title_strip_keeps_stop_clear_of_the_caption_controls() {
    let window = prepare();
    let app = App::new().unwrap();
    app.set_windows_frame(true);
    app.set_demo(true);
    app.set_project("Long project name · 测试项目".into());
    app.set_paused(true);
    app.show().unwrap();
    for scale in [1., 1.25, 1.5] {
        window.dispatch_event(WindowEvent::ScaleFactorChanged {
            scale_factor: scale,
        });
        for english in [false, true] {
            app.set_english(english);
            app.set_dark(!english);
            for width in [820, 930, 1136, 1920, 2560] {
                let px = |n: usize| (n as f32 * scale).round() as usize;
                let stride = px(width);
                let pixels = render(&window, stride as u32, px(432) as u32);
                assert!(app.get_drag_end() > 60.);
                let red = |x| {
                    let p = pixels[stride * px(21) + px(x)];
                    p.r > 140 && p.g < 100 && p.b < 100
                };
                assert!(
                    red(width - 174),
                    "Stop missing on {width} x {scale}, {english}"
                );
                // The close dot is red by design. STOP must stay clear of the rest.
                assert!(!(width - 126..width - 42).any(red));
            }
        }
    }
}

#[test]
fn portrait_preserves_color_and_removes_only_the_outer_matte() {
    let _window = prepare();
    let sample = SampleAvatar::new().unwrap();
    sample.global::<Portrait>().on_render(super::portrait::render);
    let mut art = SharedPixelBuffer::<Rgba8Pixel>::new(256, 256);
    for (i, pixel) in art.make_mut_slice().iter_mut().enumerate() {
        let x = i % 256;
        let y = i / 256;
        let inside = (40..216).contains(&x) && (40..216).contains(&y);
        let highlight = (104..152).contains(&x) && (104..152).contains(&y);
        *pixel = if inside && !highlight {
            Rgba8Pixel::new(64, 200, 255, 255)
        } else {
            Rgba8Pixel::new(252, 252, 252, 255)
        };
    }
    sample.set_art(Image::from_rgba8(art));
    sample.show().unwrap();
    let pixels = render(&_window, 33, 33);
    assert_eq!(pixels[2 * 33 + 16], Rgb8Pixel::new(39, 56, 72));
    assert_eq!(pixels[9 * 33 + 16], Rgb8Pixel::new(64, 200, 255));
    assert_eq!(pixels[16 * 33 + 16], Rgb8Pixel::new(252, 252, 252));
}

#[test]
fn right_click_on_selectable_message_text_opens_context_menu() {
    let window = prepare();
    let app = App::new().unwrap();
    app.set_group("g1".into());
    app.set_messages(slint::ModelRc::new(slint::VecModel::from(vec![super::Row {
        key: "42".into(),
        title: "Lead".into(),
        body: "Selectable reply body for context menu verification".into(),
        quotable: true,
        ..Default::default()
    }])));
    app.show().unwrap();
    let _ = render(&window, 1136, 780);
    // Click inside the reply TextInput bubble (below the 68px header and avatar row).
    let pos = slint::LogicalPosition::new(420., 135.);
    window.dispatch_event(WindowEvent::PointerMoved { position: pos });
    window.dispatch_event(WindowEvent::PointerPressed {
        position: pos,
        button: slint::platform::PointerEventButton::Right,
    });
    window.dispatch_event(WindowEvent::PointerReleased {
        position: pos,
        button: slint::platform::PointerEventButton::Right,
    });
    assert_eq!(app.get_modal(), "message");
    assert_eq!(app.get_picked().key, "42");
    assert_eq!(app.get_picked().part, "body");
}

#[test]
fn stop_requests_confirmation_before_dispatching_once() {
    let window = prepare();
    let app = App::new().unwrap();
    app.set_windows_frame(true);
    app.set_demo(true);
    app.set_english(true);
    let hits = std::rc::Rc::new(std::cell::Cell::new(0));
    let calls = hits.clone();
    app.on_act(move |action, arg| {
        if action == "send" && arg == "STOP" { calls.set(calls.get()+1); }
    });
    app.show().unwrap();
    let click = |x,y| {
        let position = slint::LogicalPosition::new(x,y);
        let button = slint::platform::PointerEventButton::Left;
        window.dispatch_event(WindowEvent::PointerMoved {position});
        window.dispatch_event(WindowEvent::PointerPressed {position,button});
        window.dispatch_event(WindowEvent::PointerReleased {position,button});
    };
    let before = render(&window,1136,780);
    window.dispatch_event(WindowEvent::PointerMoved {position:slint::LogicalPosition::new(962.,25.)});
    let hover = render(&window,1136,780);
    assert!(hover[1136*70..1136*125] != before[1136*70..1136*125]);
    click(962.,25.);
    assert!(app.get_stop_confirm());
    assert_eq!(hits.get(),0);
    let _ = render(&window,1136,780);
    click(120.,320.);
    assert!(!app.get_stop_confirm());
    assert_eq!(hits.get(),0);
    let _ = render(&window,1136,780);
    click(962.,25.);
    let panel = render(&window,1136,780);
    let red = |p: Rgb8Pixel| p.r>140 && p.g<100 && p.b<100;
    let (x,y) = (390..620).find_map(|y| (540..790).find(|&x| red(panel[y*1136+x])).map(|x|(x,y))).expect("confirmation action");
    click(x as f32+12.,y as f32+12.);
    assert!(!app.get_stop_confirm());
    assert_eq!(hits.get(),1);
}


#[test]
fn member_picker_columns_match_without_changing_model_ids() {
    let window = prepare();
    let app = App::new().unwrap();
    app.set_windows_frame(true);
    let member = |name: &str, model: &str| super::row(&super::Item {
        key: name.into(), title: name.into(), cli: "Local Client".into(),
        model: model.into(), effort: "medium".into(), ..Default::default()
    });
    let seat = member("Desk", "local-client/alpha");
    assert_eq!(seat.model, "local-client/alpha");
    assert_eq!(seat.model_caption, "alpha");
    let second = member("Work", "upstream/alpha");
    assert_eq!(second.model_caption, "upstream/alpha");
    app.set_present(slint::ModelRc::new(slint::VecModel::from(vec![seat])));
    app.set_callable(slint::ModelRc::new(slint::VecModel::from(vec![second])));
    app.show().unwrap();
    for w in [820usize, 1136, 1440, 2560] {
        let _ = render(&window, w as u32, 620);
        let pixels = render(&window, w as u32, 620);
        // Two white selector strips against the member panel. Skip the
        // header and avatar area. Compare the actual left edges in each row.
        let start = w - if w > 1240 { 320 } else { 284 } + 55;
        let mut groups: Vec<Vec<usize>> = Vec::new();
        let mut last = 0;
        for y in 90..380 {
            let white: Vec<_> = (start..w).filter(|&x|
                pixels[y*w+x] == Rgb8Pixel::new(255, 255, 255)
            ).collect();
            if white.len() < 80 { continue; }
            if y > last + 3 { groups.push(Vec::new()); }
            groups.last_mut().unwrap().push(white[0]);
            last = y;
        }
        assert_eq!(groups.len(), 2, "member selector strips at {w}");
        assert_eq!(groups[0].iter().min(), groups[1].iter().min(), "picker alignment at {w}");
    }
}

#[test]
fn meeting_compacts_duplicate_names_only_in_valid_setup_rows() {
    use slint::Model;
    let _window = prepare();
    let app = App::new().unwrap();
    let item = super::MeetItem {
        key: "work".into(), title: "Seat".into(), title_en: "Member".into(),
        detail: "Seat · model".into(), detail_en: "Member · model".into(),
        checked: true, ok: true, ..Default::default()
    };
    let mut problem = item.clone();
    problem.ok = false;
    let panel = super::Meet {
        setup: true, on: true, members: vec![item.clone()], checks: vec![item, problem],
        ..Default::default()
    };
    for (en, full) in [(false,"Seat · model"),(true,"Member · model")] {
        super::present_meet(&app, Some(&panel), en);
        assert_eq!(app.get_meet_checks().row_data(0).unwrap().detail, "model");
        assert_eq!(app.get_meet_checks().row_data(1).unwrap().detail, full);
        assert_eq!(app.get_meet_members().row_data(0).unwrap().detail, full);
    }
}

#[test]
fn a_long_unbroken_word_never_pushes_the_record_page_aside() {
    use slint::{LogicalPosition, platform::PointerEventButton};
    let window = prepare();
    let app = App::new().unwrap();
    #[cfg(windows)]
    super::launcher::set_ui_fonts(&app);
    app.set_windows_frame(true);
    app.set_reduced_motion(true);
    app.set_english(false);
    let long = "0123456789abcdef".repeat(16);
    let row = |title: &str, body: &str, key: &str| serde_json::json!({"key":key,"title":title,"origin":title,"body":body,"subtitle":body});
    let note = serde_json::json!({"kind":"note","title":"Order","panel":true,"body":"Done",
        "fields":[row("Result","Done","section")],
        "technical":[row("Source","1","fact"),row("Round",&format!("First line\n{long}"),"record")]});
    let mut display = super::Display::default();
    display.receive(&app, serde_json::from_value(note).unwrap());
    let _ = render(&window, 1136, 780);
    // Setting the property does not show the fault. A real click on the tab does.
    let tab = LogicalPosition::new(335., 188.);
    window.dispatch_event(WindowEvent::PointerMoved { position: tab });
    window.dispatch_event(WindowEvent::PointerPressed { position: tab, button: PointerEventButton::Left });
    window.dispatch_event(WindowEvent::PointerReleased { position: tab, button: PointerEventButton::Left });
    std::thread::sleep(std::time::Duration::from_millis(80));
    slint::platform::update_timers_and_animations();
    let _ = render(&window, 1136, 780);
    let pixels = render(&window, 1136, 780);
    assert!(app.get_expanded_report());
    let card = |x: usize| pixels[300 * 1136 + x] == Rgb8Pixel::new(255, 255, 255);
    let left = (205..930).find(|x| card(*x)).unwrap();
    assert!(left <= 226, "card starts at {left}");
}
