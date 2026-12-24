//! Fixed Studio destinations; the WebView cannot supply an arbitrary URL or command.
use crate::runtime_client::ClientError;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SettingsPane {
    Releases,
    Community,
    Support,
    Language,
    Bluetooth,
    InputMonitoring,
    Microphone,
    SpeechRecognition,
    Accessibility,
    TerminalAccessibility,
    Dictation,
    Siri,
}
impl SettingsPane {
    fn url(&self) -> Result<&'static str, ClientError> {
        Ok(match self {
            Self::Releases => "https://github.com/AhakeyAI/ahakey-studio/releases",
            Self::Community => "https://github.com/AhakeyAI",
            Self::Support => "https://work.weixin.qq.com/kfid/kfc00ca7ee781639e5d",
            pane => crate::platform::settings_url(pane).ok_or_else(|| {
                ClientError::new("UNSUPPORTED_PLATFORM", "此平台暂不支持该设置。")
            })?,
        })
    }
}

pub async fn open_settings(pane: SettingsPane) -> Result<(), ClientError> {
    crate::platform::open_url(pane.url()?).await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_known_privacy_panes_are_accepted() {
        for invalid in [
            "file:///tmp/example",
            "https://example.com",
            "unknownPane",
            "bluetooth;open",
        ] {
            assert!(serde_json::from_value::<SettingsPane>(serde_json::json!(invalid)).is_err());
        }
        assert_eq!(
            SettingsPane::Community.url().unwrap(),
            "https://github.com/AhakeyAI"
        );
    }
}
