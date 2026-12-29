//! The allowed Runtime methods. Callers cannot choose a deadline or override an operation's effect.
use crate::runtime_client::ClientError;
use serde_json::Value;
use std::time::Duration;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Effect {
    Read,
    Mutation,
}

impl Effect {
    pub(super) fn may_have_changed_state(self) -> bool {
        self == Self::Mutation
    }
}

// An editor's admission receipt cannot stand in for a journal lookup or a verification.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum OperationReply {
    Receipt,
    Record,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Method {
    pub(super) name: &'static str,
    pub(super) timeout: Duration,
    pub(super) effect: Effect,
    pub(super) operation: Option<OperationReply>,
}

impl Method {
    const fn read(name: &'static str) -> Self {
        Self {
            name,
            effect: Effect::Read,
            operation: None,
            timeout: Duration::from_secs(15),
        }
    }
    const fn mutation(name: &'static str) -> Self {
        Self {
            effect: Effect::Mutation,
            ..Self::read(name)
        }
    }
    const fn editor(name: &'static str) -> Self {
        Self {
            operation: Some(OperationReply::Receipt),
            ..Self::mutation(name)
        }
    }
    const fn record(self) -> Self {
        Self {
            operation: Some(OperationReply::Record),
            ..self
        }
    }
    const fn seconds(self, seconds: u64) -> Self {
        Self {
            timeout: Duration::from_secs(seconds),
            ..self
        }
    }

    pub(super) const CONFIGURATION: Self = Self::read("configuration.get");
    pub(super) const READ_CONFIGURATION: Self = Self::read("configuration.read");
    pub(super) const READ_COMPONENT: Self = Self::read("configuration.readComponent");
    pub(super) const CANCEL_READ: Self = Self::read("configuration.cancelRead");
    pub(super) const SCAN: Self = Self::read("device.scan");
    pub(super) const CONNECT: Self = Self::mutation("device.connect");
    pub(super) const DISCONNECT: Self = Self::mutation("device.disconnect");
    pub(super) const PATCH: Self = Self::editor("configuration.patch");
    pub(super) const EDIT_BRIGHTNESS: Self = Self::editor("brightness.edit");
    pub(super) const EDIT_KEYMAP: Self = Self::editor("keymap.edit");
    pub(super) const APPLY_KEYMAP: Self = Self::editor("keymap.apply");
    pub(super) const OPERATION: Self = Self::read("operation.get").record();
    pub(super) const PAUSE: Self = Self::mutation("operation.pause").record();
    pub(super) const RESUME: Self = Self::mutation("operation.resume").record();
    pub(super) const LEVER: Self = Self::read("lever.get");
    pub(super) const EDIT_LEVER: Self = Self::editor("lever.edit");
    pub(super) const OLED: Self = Self::read("oled.get");
    pub(super) const EDIT_OLED: Self = Self::editor("oled.edit");
    pub(super) const UPLOAD_OLED: Self = Self::editor("oled.upload");
    pub(super) const PREVIEW: Self = Self::read("resource.preview");
    pub(super) const LIMIT_FRAMES: Self = Self::read("resource.limitFrames");
    #[cfg(target_os = "macos")]
    pub(super) const FOREGROUND: Self = Self::read("hooks.foreground");

    // Keep the dynamic WebView entry points restricted to their respective method families.
    pub(super) fn hooks(name: &str) -> Result<Self, ClientError> {
        Ok(match name {
            "hooks.get" => Self::read("hooks.get"),
            "hooks.configure" => Self::mutation("hooks.configure"),
            "hooks.decide" => Self::mutation("hooks.decide"),
            "hooks.select" => Self::mutation("hooks.select"),
            _ => return Err(ClientError::new("INVALID_PARAMS", "未知 AI 联动操作。")),
        })
    }

    // Long inspections include the entire series of per-mode BLE reads.
    // Only a lost mutation may leave an unknown write outcome.
    pub(super) fn voice(name: &str, params: &Value) -> Result<Self, ClientError> {
        let action = params["action"].as_str().unwrap_or_default();
        Ok(match (name, action) {
            ("voice.get", _) => Self::read("voice.get"),
            ("ahatype.get", _) => Self::read("ahatype.get"),
            ("ahatype.control", _) => Self::mutation("ahatype.control"),
            ("voice.setup", "prepare") => Self::read("voice.setup").seconds(140),
            ("voice.setup", _) => Self::mutation("voice.setup"),
            ("voice.initialize", "prepare") => Self::read("voice.initialize").seconds(35),
            ("voice.initialize", "verify") => Self::read("voice.initialize").seconds(120).record(),
            ("voice.initialize", _) => Self::mutation("voice.initialize").record(),
            ("voice.handoff", "prepare") => Self::read("voice.handoff").seconds(140),
            ("voice.handoff", "verify") => Self::read("voice.handoff").seconds(140).record(),
            ("voice.handoff", _) => Self::mutation("voice.handoff").record(),
            ("voice.configure", _) => Self::mutation("voice.configure"),
            ("voice.control", "refresh") => Self::read("voice.control"),
            ("voice.control", _) => Self::mutation("voice.control"),
            ("voice.transcript", "read") => Self::read("voice.transcript"),
            ("voice.transcript", _) => Self::mutation("voice.transcript"),
            _ => return Err(ClientError::new("INVALID_PARAMS", "未知语音操作。")),
        })
    }

    pub(super) fn control(request: &Value) -> Self {
        match request["control"]["action"].as_str() {
            Some("readStandby" | "readLights" | "readRestore") => Self::read("device.control"),
            Some("verifyRestore") => Self::read("device.control").seconds(80),
            Some("presentation") => Self::mutation("device.control").seconds(60),
            _ => Self::mutation("device.control"),
        }
    }
}

#[test]
fn deadlines_and_uncertain_outcomes_follow_the_action() {
    use serde_json::json;
    for (name, action, seconds, effect) in [
        ("voice.handoff", "prepare", 140, Effect::Read),
        ("voice.handoff", "verify", 140, Effect::Read),
        ("voice.handoff", "apply", 15, Effect::Mutation),
        ("voice.setup", "prepare", 140, Effect::Read),
        ("voice.setup", "activate", 15, Effect::Mutation),
        ("voice.initialize", "verify", 120, Effect::Read),
        ("voice.initialize", "prepare", 35, Effect::Read),
        ("voice.initialize", "initialize", 15, Effect::Mutation),
        ("voice.control", "refresh", 15, Effect::Read),
        ("voice.control", "start", 15, Effect::Mutation),
        ("voice.transcript", "read", 15, Effect::Read),
        ("voice.transcript", "edit", 15, Effect::Mutation),
        ("voice.transcript", "copy", 15, Effect::Mutation),
    ] {
        let method = Method::voice(name, &json!({"action":action})).unwrap();
        assert_eq!(
            (method.name, method.timeout.as_secs(), method.effect),
            (name, seconds, effect),
            "{name} {action}"
        );
    }
    for (action, seconds, effect) in [
        ("readRestore", 15, Effect::Read),
        ("verifyRestore", 80, Effect::Read),
        ("presentation", 60, Effect::Mutation),
    ] {
        let method = Method::control(&json!({"control":{"action":action}}));
        assert_eq!(
            (method.timeout.as_secs(), method.effect),
            (seconds, effect),
            "{action}"
        );
    }
    assert!(Method::hooks("hooks.foreground").is_err());
    assert!(Method::hooks("voice.configure").is_err());
    assert!(Method::voice("hooks.decide", &json!({})).is_err());
}
