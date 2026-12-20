//! The renderer can request a public Studio version, never a URL or a file to open.
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{Manager, State, ipc::Channel};
use tempfile::NamedTempFile;
use tokio::{process::Command, sync::Mutex};

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<Asset>,
}
#[derive(Clone, Debug, Deserialize)]
struct Asset {
    name: String,
    size: u64,
    digest: Option<String>,
}
#[derive(Debug)]
struct Installer {
    version: String,
    asset: Asset,
}
struct Saved {
    file: PathBuf,
    installer: Installer,
}
#[derive(Default)]
pub(crate) struct Downloads(Mutex<Option<Saved>>);

fn version(tag: &str) -> Option<[u32; 3]> {
    let mut parts = tag.split('.');
    let mut result = [0; 3];
    for part in &mut result {
        let value = parts.next()?;
        if value.is_empty() || value.len() > 10 || !value.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        *part = value.parse().ok()?;
    }
    parts.next().is_none().then_some(result)
}
fn newer(data: &[u8], local: &str, arch: &str) -> Result<Option<Installer>, ()> {
    let release: Release = serde_json::from_slice(data).map_err(|_| ())?;
    if release.draft || release.prerelease {
        return Err(());
    }
    let tag = release.tag_name.strip_prefix('v').ok_or(())?;
    if version(tag).ok_or(())? <= version(local).ok_or(())? {
        return Ok(None);
    }
    let expected = format!("AhaKey-Studio-v{tag}-macos-{arch}.dmg");
    let asset = release
        .assets
        .into_iter()
        .find(|a| a.name == expected && (1..=536_870_912).contains(&a.size))
        .ok_or(())?;
    Ok(Some(Installer {
        version: tag.to_owned(),
        asset,
    }))
}

fn curl() -> Command {
    let mut command = Command::new("/usr/bin/curl");
    command
        .args([
            "-q",
            "--silent",
            "--fail",
            "--proto",
            "=https",
            "--user-agent",
            "AhaKey-Studio",
        ])
        .kill_on_drop(true);
    command
}
async fn latest() -> Result<Option<Installer>, ()> {
    let output = curl()
        .args([
            "--max-time",
            "10",
            "--max-filesize",
            "1048576",
            "https://api.github.com/repos/AhakeyAI/ahakey-studio/releases/latest",
        ])
        .output()
        .await
        .map_err(|_| ())?;
    if !output.status.success() || output.stdout.len() > 1048576 {
        return Err(());
    }
    newer(
        &output.stdout,
        env!("CARGO_PKG_VERSION"),
        std::env::consts::ARCH,
    )
}
#[tauri::command]
pub(crate) async fn check_release() -> Result<Option<String>, ()> {
    Ok(latest().await?.map(|i| i.version))
}
fn digest(asset: &Asset) -> Result<&str, ()> {
    asset
        .digest
        .as_deref()
        .and_then(|v| v.strip_prefix("sha256:"))
        .filter(|d| d.len() == 64 && d.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or(())
}
fn verify(path: &Path, asset: &Asset) -> Result<(), ()> {
    let metadata = path.symlink_metadata().map_err(|_| ())?;
    if !metadata.is_file() || metadata.len() != asset.size {
        return Err(());
    }
    let mut file = std::fs::File::open(path).map_err(|_| ())?;
    let mut hash = Sha256::new();
    std::io::copy(&mut file, &mut hash).map_err(|_| ())?;
    if !digest(asset)?.eq_ignore_ascii_case(&format!("{:x}", hash.finalize())) {
        return Err(());
    }
    Ok(())
}
fn save(mut tmp: NamedTempFile, asset: &Asset) -> Result<PathBuf, ()> {
    verify(tmp.path(), asset)?;
    let directory = tmp.path().parent().ok_or(())?.to_owned();
    let base = asset.name.strip_suffix(".dmg").ok_or(())?;
    for number in 1..=100 {
        let name = if number == 1 {
            asset.name.clone()
        } else {
            format!("{base}-{number}.dmg")
        };
        let path = directory.join(name);
        match tmp.persist_noclobber(&path) {
            Ok(_) => return Ok(path),
            Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => tmp = e.file,
            Err(_) => return Err(()),
        }
    }
    Err(())
}

#[tauri::command]
pub(crate) async fn download_release(
    app: tauri::AppHandle,
    downloads: State<'_, Downloads>,
    requested: String,
    progress: Channel<u32>,
) -> Result<String, ()> {
    let mut slot = downloads.0.try_lock().map_err(|_| ())?;
    let installer = latest()
        .await?
        .filter(|i| i.version == requested)
        .ok_or(())?;
    let asset = &installer.asset;
    digest(asset)?;
    let dir = app.path().download_dir().map_err(|_| ())?;
    tokio::fs::create_dir_all(&dir).await.map_err(|_| ())?;
    let tmp = NamedTempFile::new_in(dir).map_err(|_| ())?;
    let url = format!(
        "https://github.com/AhakeyAI/ahakey-studio/releases/download/v{}/{}",
        installer.version, asset.name
    );
    let mut child = curl()
        .args([
            "--location",
            "--max-redirs",
            "4",
            "--proto-redir",
            "=https",
            "--max-time",
            "300",
            "--max-filesize",
            &asset.size.to_string(),
            "--output",
        ])
        .arg(tmp.path())
        .arg(url)
        .spawn()
        .map_err(|_| ())?;
    loop {
        tokio::select! {
            result=child.wait()=>{ if !result.map_err(|_|())?.success(){return Err(());} break; },
            _=tokio::time::sleep(Duration::from_millis(300))=>{
                let size=tmp.as_file().metadata().map_err(|_|())?.len();
                if size>asset.size{return Err(());}
                let _=progress.send((size*100/asset.size).min(99) as u32);
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        // Keep Gatekeeper's normal first-open checks for a downloaded disk image.
        let time = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|_| ())?
            .as_secs();
        if !Command::new("/usr/bin/xattr")
            .args([
                "-w",
                "com.apple.quarantine",
                &format!("0081;{time:x};AhaKey Studio;"),
            ])
            .arg(tmp.path())
            .status()
            .await
            .map_err(|_| ())?
            .success()
        {
            return Err(());
        }
    }
    let saved = tokio::task::spawn_blocking(move || {
        save(tmp, &installer.asset).map(|file| Saved { file, installer })
    })
    .await
    .map_err(|_| ())??;
    let name = saved
        .file
        .file_name()
        .ok_or(())?
        .to_string_lossy()
        .into_owned();
    *slot = Some(saved);
    Ok(name)
}
#[tauri::command]
pub(crate) async fn open_release(
    downloads: State<'_, Downloads>,
    requested: String,
    reveal: bool,
) -> Result<(), ()> {
    let slot = downloads.0.try_lock().map_err(|_| ())?;
    let saved = slot
        .as_ref()
        .filter(|s| s.installer.version == requested)
        .ok_or(())?;
    let path = saved.file.clone();
    let asset = saved.installer.asset.clone();
    tokio::task::spawn_blocking(move || verify(&path, &asset))
        .await
        .map_err(|_| ())??;
    let mut open = Command::new("/usr/bin/open");
    if reveal {
        open.arg("-R");
    }
    open.arg(&saved.file)
        .status()
        .await
        .map_err(|_| ())?
        .success()
        .then_some(())
        .ok_or(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_appropriate_stable_installers_are_offered() {
        let data=br#"{"tag_name":"v0.10.0","draft":false,"prerelease":false,"assets":[{"name":"AhaKey-Studio-v0.10.0-macos-aarch64.dmg","size":123}]}"#;
        let i = newer(data, "0.9.1", "aarch64").unwrap().unwrap();
        assert_eq!(i.version, "0.10.0");
        assert!(digest(&i.asset).is_err());
        assert!(newer(data, "0.11.0", "aarch64").unwrap().is_none());
        assert!(newer(data, "0.9.1", "x86_64").is_err());
        assert!(newer(b"{}", "0.9.1", "aarch64").is_err());
        assert!(version("1.0.1-beta").is_none());
        assert!(version("1.0.1/other").is_none());
    }
    #[test]
    fn only_verified_downloads_are_saved_and_existing_files_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        let file = || NamedTempFile::new_in(dir.path()).unwrap();
        let asset = Asset {
            name: "studio.dmg".into(),
            size: 3,
            digest: Some(format!("sha256:{:x}", Sha256::digest(b"abc"))),
        };
        let already = dir.path().join(&asset.name);
        std::fs::write(&already, b"old").unwrap();
        let tmp = file();
        std::fs::write(tmp.path(), b"bad").unwrap();
        assert!(save(tmp, &asset).is_err());
        let tmp = file();
        std::fs::write(tmp.path(), b"abc").unwrap();
        let saved = save(tmp, &asset).unwrap();
        assert_eq!(saved, dir.path().join("studio-2.dmg"));
        assert_eq!(std::fs::read(already).unwrap(), b"old");
        assert!(verify(&saved, &asset).is_ok());
        std::fs::write(&saved, b"edited").unwrap();
        assert!(verify(&saved, &asset).is_err());
    }
}
