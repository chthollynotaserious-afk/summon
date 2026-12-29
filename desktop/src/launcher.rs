//! Optional double-click entry. The launcher exits after the standalone Node
//! controller has started the real window, which inherits only its private pipes.
use slint::ComponentHandle;
use std::{
    env,
    path::{Path, PathBuf},
    process::Command,
};

// Fontique's Windows generic families are Arial and Segoe UI. On a stripped
// installation with neither family the software renderer can panic before
// the first frame, even if a suitable CJK font is installed.
#[cfg(windows)]
fn fonts_dir() -> Option<PathBuf> {
    use std::path::{Component, Prefix};
    let root = env::var_os("SystemRoot").map(PathBuf::from)?;
    // Only inspect known files in the local Windows fonts directory.
    if !root.is_absolute()
        || !matches!(root.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_)))
    {
        return None;
    }
    Some(root.join("Fonts"))
}

#[cfg(windows)]
pub fn set_ui_fonts(app: &super::App) {
    let Some(dir) = fonts_dir() else { return };
    // Slint takes ONE named family and then uses Fontique's system fallbacks.
    // Preserve explicit Slint overrides and the stripped-system fallback.
    if env::var_os("SLINT_DEFAULT_FONT").is_none() && env::var_os("SLINT_FONT_PATH").is_none() {
        let segoe = dir.join("segoeui.ttf").is_file();
        if segoe {
            app.set_latin_font("Segoe UI".into());
        }
        // YaHei has only regular and bold. Noto Sans SC, which ships with current
        // Windows 11, has the medium weight the interface asks for.
        if dir.join("NotoSansSC-VF.ttf").is_file() {
            app.set_chinese_font("Noto Sans SC".into());
        } else if dir.join("msyh.ttc").is_file() || dir.join("msyh.ttf").is_file() {
            // Segoe UI for letters and digits; Chinese falls back to YaHei.
            app.set_chinese_font(if segoe { "Segoe UI" } else { "Microsoft YaHei UI" }.into());
        }
    } else if env::var_os("SLINT_DEFAULT_FONT").map(PathBuf::from)
        == Some(dir.join("NotoSansCJK-Regular.ttc"))
    {
        app.set_chinese_font("Noto Sans CJK SC".into());
    }
    for (file, family) in [
        ("consola.ttf", "Consolas"),
        ("CascadiaMono.ttf", "Cascadia Mono"),
        ("lucon.ttf", "Lucida Console"),
        ("DejaVuSansMono.ttf", "DejaVu Sans Mono"),
        ("NotoSansCJK-Regular.ttc", "Noto Sans Mono CJK SC"),
        ("cour.ttf", "Courier New"),
    ] {
        if dir.join(file).is_file() {
            app.set_mono_font(family.into());
            break;
        }
    }
}

#[cfg(windows)]
pub fn ensure_default_font() {
    if env::var_os("SLINT_DEFAULT_FONT").is_some() {
        return;
    }
    let Some(dir) = fonts_dir() else { return };
    if dir.join("arial.ttf").is_file() && dir.join("segoeui.ttf").is_file() {
        return;
    }
    for name in [
        "msyh.ttc",
        "msyh.ttf",
        "NotoSansCJK-Regular.ttc",
        "NotoSansSC-Regular.ttf",
        "Deng.ttf",
        "simhei.ttf",
        "simsun.ttc",
        "segoeui.ttf",
        "arial.ttf",
        "LiberationSans-Regular.ttf",
        "DejaVuSans.ttf",
    ] {
        let file = dir.join(name);
        if file.is_file() {
            // SAFETY: Windows-only, before Slint initialization. This sets
            // the current process environment, not the user's login profile.
            unsafe { env::set_var("SLINT_DEFAULT_FONT", file) };
            return;
        }
    }
}

slint::slint! {
    #[edition = "1.19"]
    export component LaunchError inherits Window {
        title: "Summon";
        width: 466px;
        height: 195px;
        background: #fff;
        in property <string> message;
        VerticalLayout {
            padding: 26px;
            spacing: 10px;
            Text { text:"Summon"; color:#151515; font-size:23px; font-weight:700; }
            Text { text:root.message; color:#323232; font-size:15px; wrap:word-wrap; }
        }
    }
}

fn find_node(root: &Path) -> Option<PathBuf> {
    let name = if cfg!(windows) { "node.exe" } else { "node" };
    let bundled = root.join("runtime").join(name);
    if bundled.is_file() {
        return Some(bundled);
    }
    // Ignore "." and relative PATH components. Never take an interpreter
    // name, additional flag or environment override from task text or a project.
    env::split_paths(&env::var_os("PATH")?)
        .filter(|p| p.is_absolute() && !p.starts_with(root))
        .map(|p| p.join(name))
        .find(|p| p.is_file())
}

fn start() -> Result<(), &'static str> {
    let usage = "双击试用演示，用 --project 加项目绝对路径只读查看，或配置后通过 --live 打开项目。";
    let path = env::current_exe().map_err(|_| usage)?;
    let root = path.parent().ok_or(usage)?;
    let script = root.join("scripts").join("desktop.cjs");
    if !script.is_file() {
        return Err(
            "请先完整解压试用包。从源码构建后，请在仓库根目录运行 node scripts/desktop.cjs --demo。",
        );
    }
    let node = find_node(root).ok_or(
        "找不到 Node.js。请安装 Node.js 24 并加入 PATH，或使用随附 Node 的 Windows 便携包。",
    )?;
    let mut command = Command::new(node);
    command
        .arg(script)
        .current_dir(root)
        .env("SUMMON_DESKTOP_BIN", &path)
        .env_remove("NODE_PATH")
        .env_remove("NODE_OPTIONS");
    let args = env::args_os().skip(1).collect::<Vec<_>>();
    match args.as_slice() {
        [] => {
            command.arg("--demo");
        }
        [arg] if arg == "--demo" => {
            command.arg("--demo");
        }
        [arg] if arg == "--live" => {}
        [flag, folder] if flag == "--workspace" && Path::new(folder).is_absolute() => {
            command.arg("--workspace").arg(folder);
        }
        [flag, folder] if flag == "--project" && Path::new(folder).is_absolute() => {
            command.arg("--project").arg(folder);
        }
        [folder] if Path::new(folder).is_absolute() => {
            command.arg("--project").arg(folder);
        }
        _ => return Err(usage),
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    match command.output() {
        Ok(out) if out.status.success() => Ok(()),
        _ => Err(
            "桌面核心没有启动。请核对 Node.js 版本和配置。可在试用包目录运行 node scripts/desktop.cjs --demo 查看本机诊断。",
        ),
    }
}
pub fn run() -> Result<(), slint::PlatformError> {
    if let Err(message) = start() {
        #[cfg(windows)]
        {
            ensure_default_font();
            super::win_idle::configure(slint::BackendSelector::new()).select()?;
        }
        let message = super::labels::label(
            message,
            super::language::english(&super::language::current()),
        );
        eprintln!("{message}");
        let popup = LaunchError::new()?;
        popup.set_message(message.into());
        popup.run()?;
    }
    Ok(())
}
