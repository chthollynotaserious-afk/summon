// The first-run flag belongs to this OS user across projects and versions.
// It contains no task, sample, installation path or user-entered text.
use std::{env, fs, io, path::PathBuf};

fn location() -> Option<PathBuf> {
    let home = env::home_dir()?;
    home.is_absolute()
        .then(|| home.join(".summon").join("desktop-intro-v1"))
}

pub fn first() -> bool {
    location().is_some_and(|file| !file.exists())
}

pub fn remember() -> io::Result<()> {
    let file = location().ok_or(io::ErrorKind::NotFound)?;
    let parent = file.parent().ok_or(io::ErrorKind::InvalidInput)?;
    fs::create_dir_all(parent)?;
    if !fs::symlink_metadata(parent)?.is_dir() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    match fs::File::create_new(file) {
        Ok(_) => Ok(()),
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => Ok(()),
        Err(e) => Err(e),
    }
}
