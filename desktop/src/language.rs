//! Private renderer setting. No project, operation, permission or prompt is stored here.
use std::{
    env, fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
};

pub const SYSTEM: &str = "system";

pub fn valid(mode: &str) -> bool {
    matches!(mode, SYSTEM | "en" | "zh-CN")
}

#[cfg(any(not(windows), test))]
fn chinese(locale: &str) -> bool {
    matches!(
        locale.split(['-', '_', '.', '@', ':']).next(),
        Some(lang) if lang.eq_ignore_ascii_case("zh")
    )
}

fn system_english() -> bool {
    #[cfg(windows)]
    {
        // SAFETY: a parameterless, read-only query for the current user's UI
        // language. PRIMARYLANGID masks the region, including zh-Hans/Hant.
        (unsafe { windows_sys::Win32::Globalization::GetUserDefaultUILanguage() } & 0x03ff) != 4
    }
    #[cfg(not(windows))]
    {
        !["LC_ALL", "LC_MESSAGES", "LANGUAGE", "LANG"]
            .iter()
            .filter_map(|k| env::var(k).ok())
            .find(|v| !v.trim().is_empty())
            .is_some_and(|v| chinese(v.trim()))
    }
}
pub fn english(mode: &str) -> bool {
    match mode {
        "zh-CN" => false,
        "en" => true,
        _ => system_english(),
    }
}

fn directory() -> io::Result<PathBuf> {
    env::home_dir()
        .filter(|home| home.is_absolute())
        .map(|home| home.join(".summon"))
        .ok_or(io::ErrorKind::NotFound.into())
}

fn location(dir: &Path) -> io::Result<PathBuf> {
    let file = dir.join("desktop-language-v1");
    if !fs::symlink_metadata(dir)?.is_dir() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    match fs::symlink_metadata(&file) {
        Ok(m) if m.is_file() && m.len() <= 16 => Ok(file),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(file),
        _ => Err(io::ErrorKind::InvalidInput.into()),
    }
}
fn load(dir: &Path) -> io::Result<String> {
    let mut value = String::new();
    fs::File::open(location(dir)?)?
        .take(17)
        .read_to_string(&mut value)?;
    let mode = value.trim();
    Ok(if valid(mode) { mode } else { SYSTEM }.to_owned())
}
pub fn current() -> String {
    directory()
        .and_then(|p| load(&p))
        .unwrap_or_else(|_| SYSTEM.into())
}

fn store(dir: &Path, mode: &str) -> io::Result<()> {
    if !valid(mode) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    fs::create_dir_all(dir)?;
    let file = location(dir)?;
    let temp = dir.join(format!("desktop-language-{}.tmp", std::process::id()));
    let mut options = fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut writer = options.open(&temp)?;
    let write = writeln!(writer, "{mode}");
    drop(writer);
    write
        .and_then(|_| fs::rename(&temp, file))
        .inspect_err(|_| {
            let _ = fs::remove_file(temp);
        })
}

pub fn save(mode: &str) -> io::Result<()> {
    store(&directory()?, mode)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locale_detection_and_explicit_overrides() {
        for name in ["zh", "zh-CN", "zh_CN.UTF-8", "ZH_Hant_TW", "zh_CN:en_US"] {
            assert!(chinese(name));
        }
        for name in ["C", "C.UTF-8", "en-GB", "POSIX", "zhang", "en:zh"] {
            assert!(!chinese(name));
        }
        assert!(english("en"));
        assert!(!english("zh-CN"));
    }

    #[test]
    fn only_a_small_renderer_preference_is_persisted() {
        let id = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = env::temp_dir().join(format!("summon-language-{}-{id}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        for mode in ["en", "zh-CN", SYSTEM] {
            store(&dir, mode).unwrap();
            assert_eq!(load(&dir).unwrap(), mode);
        }
        assert!(store(&dir, "en\nSTOP").is_err());
        let file = location(&dir).unwrap();
        fs::write(&file, "unexpected").unwrap();
        assert_eq!(load(&dir).unwrap(), SYSTEM);
        fs::remove_file(&file).unwrap();
        #[cfg(unix)]
        {
            let other = dir.join("test-data");
            fs::write(&other, "en").unwrap();
            std::os::unix::fs::symlink(&other, &file).unwrap();
            assert!(load(&dir).is_err());
            assert!(store(&dir, "zh-CN").is_err());
            assert_eq!(fs::read_to_string(&other).unwrap(), "en");
            fs::remove_file(file).unwrap();
            fs::remove_file(other).unwrap();
        }
        fs::remove_dir(dir).unwrap();
    }
}
