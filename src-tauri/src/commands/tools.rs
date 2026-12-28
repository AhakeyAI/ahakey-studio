use crate::{
    RuntimeBridge, integrations,
    platform::{self, executable},
    runtime_client,
    runtime_client::ClientError,
};
use serde_json::Value;
use tauri::{Manager, State};

#[tauri::command]
pub(super) async fn runtime_hooks(
    generation: u64,
    method: String,
    params: Value,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.hooks(generation, &method, params).await
}

fn hook_binary(app: &tauri::AppHandle) -> Result<std::path::PathBuf, ClientError> {
    let name = executable("ahakey-hook");
    if let Some(runtime) = std::env::var_os("AHAKEY_RUNTIME_BINARY") {
        return Ok(std::path::PathBuf::from(runtime).with_file_name(name));
    }
    Ok(app
        .path()
        .resource_dir()
        .map_err(|_| ClientError::new("HOOK_UNAVAILABLE", "无法定位 Hook 组件。"))?
        .join("bin")
        .join(name))
}

#[tauri::command]
pub(super) async fn runtime_hook_config(
    tool: String,
    app: tauri::AppHandle,
) -> Result<Value, ClientError> {
    if !["claude", "cursor", "codex", "kimi"].contains(&tool.as_str()) {
        return Err(ClientError::new("INVALID_PARAMS", "未知工具。"));
    }
    let binary = hook_binary(&app)?;
    let path = runtime_client::default_discovery_path()?;
    let mut command = platform::background_command(&binary);
    let output = tokio::time::timeout(
        std::time::Duration::from_secs(5),
        command
            .args(["--config", "--tool", &tool, "--discovery"])
            .arg(path)
            .kill_on_drop(true)
            .output(),
    )
    .await
    .map_err(|_| ClientError::new("HOOK_TIMEOUT", "生成接入配置超时。"))?
    .map_err(|_| ClientError::new("HOOK_UNAVAILABLE", "未找到匹配的 Hook 组件。"))?;
    if !output.status.success() {
        return Err(ClientError::new("HOOK_CONFIG_FAILED", "无法生成接入配置。"));
    }
    serde_json::from_slice(&output.stdout)
        .map_err(|_| ClientError::new("HOOK_CONFIG_FAILED", "Hook 配置格式错误。"))
}

#[tauri::command]
pub(super) async fn tool_integration(
    tool: String,
    action: integrations::Action,
    app: tauri::AppHandle,
) -> Result<integrations::Status, ClientError> {
    let user_home = app
        .path()
        .home_dir()
        .map_err(|_| ClientError::new("TOOL_INTEGRATION_ERROR", "无法定位用户目录。"))?;
    #[cfg(target_os = "macos")]
    if platform::status_hooks::supports(&tool) {
        return platform::status_hooks::configure(tool, action, user_home).await;
    }
    let tool: integrations::Tool = serde_json::from_value(Value::String(tool))
        .map_err(|_| ClientError::new("INVALID_PARAMS", "未知工具。"))?;
    let env = match tool {
        integrations::Tool::Codex => Some("CODEX_HOME"),
        integrations::Tool::Claude => Some("CLAUDE_CONFIG_DIR"),
        _ => None,
    };
    let home = env
        .and_then(std::env::var_os)
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| user_home.join(tool.folder()));
    let integration = integrations::Integration {
        tool,
        home,
        directory: app
            .path()
            .app_data_dir()
            .map_err(|_| ClientError::new("TOOL_INTEGRATION_ERROR", "无法定位应用数据目录。"))?
            .join("integrations")
            .join(tool.id()),
        source: hook_binary(&app)?,
        discovery: runtime_client::default_discovery_path()?,
    };
    tauri::async_runtime::spawn_blocking(move || integration.run(action))
        .await
        .map_err(|_| ClientError::new("TOOL_INTEGRATION_ERROR", "接入操作未完成，请刷新状态。"))?
}

#[tauri::command]
pub(super) async fn runtime_voice(
    generation: u64,
    method: String,
    params: Value,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.voice(generation, &method, params).await
}
