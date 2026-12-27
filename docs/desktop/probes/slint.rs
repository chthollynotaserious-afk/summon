slint::slint! {
    import { LineEdit, Button, AboutSlint } from "std-widgets.slint";
    export component TestWindow inherits Window {
        title: "Summon Slint Test";
        width: 500px;
        height: 220px;
        VerticalLayout {
            padding: 20px;
            Text { text: "召唤 · 输入与回执测试"; font-size: 22px; }
            LineEdit { placeholder-text: "在此输入中文"; }
            Button { text: "发送"; }
        }
    }
}
fn main() -> Result<(), slint::PlatformError> {
    let win = TestWindow::new()?;
    win.run()
}
