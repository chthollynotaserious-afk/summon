//! Optional double-click entry. The launcher exits after the standalone Node
//! controller has started the real window, which inherits only its private pipes.
use slint::ComponentHandle;
use std::{
    env,
    path::{Path, PathBuf},
    process::Command,
};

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
    let usage = "请直接双击试用离线演示，或在设置好项目环境变量后通过 --live 打开自己的项目。";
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
        eprintln!("{message}");
        let popup = LaunchError::new()?;
        popup.set_message(message.into());
        popup.run()?;
    }
    Ok(())
}
