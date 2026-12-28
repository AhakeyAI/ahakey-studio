//! Translate typed Studio commands into Runtime RPCs. The driver owns I/O and reconnects.
use super::{
    ConfigurationPatch, KeymapRequest, OledRequest, ReadTarget, RuntimeSession, method::Method,
};
use crate::runtime_client::ClientError;
use serde_json::{Value, json};

impl RuntimeSession {
    #[cfg(target_os = "macos")]
    pub(crate) async fn foreground(
        &self,
        generation: u64,
        params: Value,
    ) -> Result<Value, ClientError> {
        self.request(generation, Method::FOREGROUND, params).await
    }
    pub async fn hooks(
        &self,
        generation: u64,
        method: &str,
        params: Value,
    ) -> Result<Value, ClientError> {
        self.request(generation, Method::hooks(method)?, params)
            .await
    }
    pub async fn voice(
        &self,
        generation: u64,
        method: &str,
        params: Value,
    ) -> Result<Value, ClientError> {
        self.request(generation, Method::voice(method, &params)?, params)
            .await
    }
    pub async fn configuration(
        &self,
        generation: u64,
        device_id: String,
    ) -> Result<Value, ClientError> {
        self.request(
            generation,
            Method::CONFIGURATION,
            json!({"deviceId":device_id}),
        )
        .await
    }
    pub async fn cancel_read(
        &self,
        generation: u64,
        device_id: String,
        request_id: String,
    ) -> Result<Value, ClientError> {
        self.request(
            generation,
            Method::CANCEL_READ,
            json!({"deviceId":device_id,"requestId":request_id}),
        )
        .await
    }
    pub async fn read_component(
        &self,
        generation: u64,
        device_id: String,
        target: ReadTarget,
    ) -> Result<Value, ClientError> {
        self.request(
            generation,
            Method::READ_COMPONENT,
            json!({"deviceId":device_id,"target":target}),
        )
        .await
    }
    pub async fn read_configuration(
        &self,
        generation: u64,
        device_id: String,
    ) -> Result<Value, ClientError> {
        self.request(
            generation,
            Method::READ_CONFIGURATION,
            json!({"deviceId": device_id}),
        )
        .await
    }
    pub async fn scan_devices(&self, generation: u64) -> Result<Value, ClientError> {
        self.request(generation, Method::SCAN, json!({})).await
    }
    pub async fn edit_brightness(
        &self,
        generation: u64,
        request: ConfigurationPatch,
    ) -> Result<Value, ClientError> {
        self.request(generation, Method::EDIT_BRIGHTNESS, json!(request))
            .await
    }
    pub async fn patch_configuration(
        &self,
        generation: u64,
        request: ConfigurationPatch,
    ) -> Result<Value, ClientError> {
        self.request(generation, Method::PATCH, json!(request))
            .await
    }
    pub async fn keymap(
        &self,
        generation: u64,
        request: KeymapRequest,
    ) -> Result<Value, ClientError> {
        self.request(
            generation,
            if request.keys.iter().any(|key| key.baseline.is_some()) {
                Method::EDIT_KEYMAP
            } else {
                Method::APPLY_KEYMAP
            },
            json!(request),
        )
        .await
    }
    pub async fn operation(
        &self,
        generation: u64,
        operation_id: String,
    ) -> Result<Value, ClientError> {
        self.request(
            generation,
            Method::OPERATION,
            json!({"operationId":operation_id}),
        )
        .await
    }
    pub async fn device_control(
        &self,
        generation: u64,
        request: Value,
    ) -> Result<Value, ClientError> {
        self.request(generation, Method::control(&request), request)
            .await
    }
    pub async fn device_connection(
        &self,
        generation: u64,
        device_id: String,
        connected: bool,
    ) -> Result<Value, ClientError> {
        self.request(
            generation,
            if connected {
                Method::CONNECT
            } else {
                Method::DISCONNECT
            },
            json!({"deviceId":device_id}),
        )
        .await
    }
    pub async fn edit_lever(&self, generation: u64, request: Value) -> Result<Value, ClientError> {
        self.request(generation, Method::EDIT_LEVER, request).await
    }
    pub async fn lever(
        &self,
        generation: u64,
        device_id: String,
        read_id: Option<String>,
    ) -> Result<Value, ClientError> {
        self.observe_device(generation, Method::LEVER, device_id, read_id)
            .await
    }
    pub async fn oled(
        &self,
        generation: u64,
        device_id: String,
        read_id: Option<String>,
    ) -> Result<Value, ClientError> {
        self.observe_device(generation, Method::OLED, device_id, read_id)
            .await
    }
    async fn observe_device(
        &self,
        generation: u64,
        method: Method,
        device_id: String,
        read_id: Option<String>,
    ) -> Result<Value, ClientError> {
        let mut params = json!({"deviceId":device_id});
        if let Some(id) = read_id {
            params["readId"] = json!(id);
        }
        self.request(generation, method, params).await
    }
    pub async fn edit_oled(&self, generation: u64, request: Value) -> Result<Value, ClientError> {
        self.request(generation, Method::EDIT_OLED, request).await
    }
    pub async fn preview_resource(
        &self,
        generation: u64,
        resource_id: String,
    ) -> Result<Value, ClientError> {
        self.request(
            generation,
            Method::PREVIEW,
            json!({"resourceId":resource_id}),
        )
        .await
    }
    pub async fn limit_resource(
        &self,
        generation: u64,
        resource_id: String,
        max_frames: u16,
    ) -> Result<Value, ClientError> {
        self.request(
            generation,
            Method::LIMIT_FRAMES,
            json!({"resourceId": resource_id, "maxFrames": max_frames}),
        )
        .await
    }
    pub async fn upload_oled(
        &self,
        generation: u64,
        request: OledRequest,
    ) -> Result<Value, ClientError> {
        self.request(generation, Method::UPLOAD_OLED, json!(request))
            .await
    }
    pub async fn control_operation(
        &self,
        generation: u64,
        operation_id: String,
        resume: bool,
    ) -> Result<Value, ClientError> {
        self.request(
            generation,
            if resume {
                Method::RESUME
            } else {
                Method::PAUSE
            },
            json!({"operationId":operation_id}),
        )
        .await
    }
}
