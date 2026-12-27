# Summon 1.1.0-rc.8 · 试用版 / Trial

未签名。请解压到新目录，保留现有版本、配置和回退入口。请先用离线示例检查界面和权限，再用真实账号试用。此分支不会触发正式更新。

Unsigned trial. Extract to a new folder and keep the old installation and settings. Try the offline demo before connecting live accounts. This branch does not publish an update.

| 系统 / Platform | 文件 / Package | 运行环境 / Runtime |
| --- | --- | --- |
| Windows x64 | Summon-windows-x64-portable.zip.001 – .004 | 内置 / Bundled Node.js 24.22.3 |
| Windows x64 | [Summon-windows-x64.zip](Summon-windows-x64.zip) | Node.js 24 on PATH |
| Linux x64 | [Summon-linux-x64.zip](Summon-linux-x64.zip) | Node.js 24 on PATH, X11, Fontconfig, FreeType |

## Windows 便携版 / Portable Windows

下载 [001](Summon-windows-x64-portable.zip.001)、[002](Summon-windows-x64-portable.zip.002)、[003](Summon-windows-x64-portable.zip.003)、[004](Summon-windows-x64-portable.zip.004)，放在同一个新目录。在该目录的命令提示符 cmd.exe 中执行以下两行。对照 [SHA256SUMS](SHA256SUMS)，一致后再解压 ZIP 并运行 Summon.exe。

Save all four parts in one empty folder. Run these commands in cmd.exe there. Compare the hash with [SHA256SUMS](SHA256SUMS) before extracting the ZIP and starting Summon.exe.

```bat
copy /b Summon-windows-x64-portable.zip.001+Summon-windows-x64-portable.zip.002+Summon-windows-x64-portable.zip.003+Summon-windows-x64-portable.zip.004 Summon-windows-x64-portable.zip
certutil -hashfile Summon-windows-x64-portable.zip SHA256
```

[源码 / Build source](https://github.com/chthollynotaserious-afk/summon/commit/d9db8ff0e9ec47cb227f69aab53adc86e9aa93b3) · [草稿 / Draft PR #30](https://github.com/chthollynotaserious-afk/summon/pull/30)

后续提交 9fa129f 只更新 Rust 测试中的英文预期。Windows 真机和长时间试用仍需确认。

Commit 9fa129f only updates a Rust test expectation. Native Windows desktop and extended use still need testing.
