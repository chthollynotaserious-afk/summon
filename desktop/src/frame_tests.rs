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
    import { Avatar } from "ui/kit.slint";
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
            for width in [820, 930, 1136] {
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
                assert!(!(width - 126..width).any(red));
            }
        }
    }
}
