//! On Windows the tray application owns the pipe, including when its window closes.
//! Closing our end asks only our own Runtime to finish transactions and shut down.
use crate::{
    runtime_client::{self, ClientError},
    service::{InputSettings, Status, existing, external},
};
use std::{path::PathBuf, process::Stdio, time::Duration};
use tokio::{process::Child, sync::Mutex};

pub struct ManagedService {
    discovery: PathBuf,
    runtime: PathBuf,
    mock: bool,
    owned: Mutex<Option<Child>>,
}
fn failure(_: std::io::Error) -> ClientError {
    ClientError::new(
        "SERVICE_ERROR",
        "无法管理后台进程，请检查安装目录和运行权限。",
    )
}
impl ManagedService {
    pub(crate) fn for_app(
        _app: &tauri::AppHandle,
        discovery: PathBuf,
        runtime: PathBuf,
        mock: bool,
    ) -> tauri::Result<Self> {
        Ok(Self::new(discovery, runtime, mock))
    }

    pub fn new(discovery: PathBuf, runtime: PathBuf, mock: bool) -> Self {
        Self {
            discovery,
            runtime,
            mock,
            owned: Mutex::new(None),
        }
    }
    pub async fn input_settings(&self) -> Result<InputSettings, ClientError> {
        Ok(InputSettings::unavailable(self.mock))
    }
    pub async fn set_input_monitor(&self, _enabled: bool) -> Result<InputSettings, ClientError> {
        Err(ClientError::new(
            "UNSUPPORTED_PLATFORM",
            "Windows 随后台启动 Voice 键监听。",
        ))
    }
    pub async fn status(&self) -> Result<Status, ClientError> {
        let mut owned = self.owned.lock().await;
        if let Some(child) = owned.as_mut() {
            if child.try_wait().map_err(failure)?.is_none() {
                let stopping = child.stdin.is_none();
                return Ok(Status::new(
                    if stopping { "stopping" } else { "running" },
                    0,
                    child.id(),
                    if stopping {
                        "正在结束 Runtime 事务。"
                    } else {
                        "后台运行中。"
                    },
                ));
            }
            if runtime_client::inspect_path(&self.discovery).await.is_ok() {
                return Ok(external());
            }
            return Ok(Status::new(
                "faulted",
                0,
                None,
                "Runtime 已退出，可以手动恢复。",
            ));
        }
        if runtime_client::inspect_path(&self.discovery).await.is_ok() {
            return Ok(external());
        }
        Ok(Status::new("stopped", 0, None, "Runtime 尚未启动。"))
    }
    pub async fn start(&self, _recover: bool) -> Result<Status, ClientError> {
        let mut owned = self.owned.lock().await;
        if let Some(child) = owned.as_mut()
            && child.try_wait().map_err(failure)?.is_none()
        {
            drop(owned);
            return self.status().await;
        }
        if let Some(status) = existing(&self.discovery).await? {
            return Ok(status);
        }
        if !self.runtime.is_file() {
            return Err(ClientError::new(
                "RUNTIME_NOT_PACKAGED",
                "找不到内置 Runtime，请重新安装 Studio。",
            ));
        }
        let mut command = super::background_command(&self.runtime);
        command
            .arg("--discovery")
            .arg(&self.discovery)
            .arg("--parent-stdin")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .env_remove("AHAKEY_RUNTIME_DISCOVERY");
        if self.mock {
            command.arg("--mock");
        } else {
            command.arg("--input-monitor");
        }
        let child = command.spawn().map_err(failure)?;
        let pid = child.id();
        *owned = Some(child);
        Ok(Status::new("starting", 0, pid, "正在启动 Runtime。"))
    }
    pub async fn stop(&self) -> Result<Status, ClientError> {
        let mut owned = self.owned.lock().await;
        let child = owned
            .as_mut()
            .ok_or_else(|| ClientError::new("NOT_MANAGED", "请从启动来源关闭独立 Runtime。"))?;
        drop(child.stdin.take());
        tokio::time::timeout(Duration::from_secs(40), child.wait())
            .await
            .map_err(|_| ClientError::new("TIMEOUT", "Runtime 正在结束事务，请稍后核对。"))?
            .map_err(failure)?;
        *owned = None;
        Ok(Status::new("stopped", 0, None, "Runtime 已关闭。"))
    }
}
