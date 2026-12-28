//! State shared by the single main webview, platform callbacks and the managed service.
use crate::{
    runtime_client::ClientError,
    runtime_session::{ClientView, RuntimeSession},
    service,
};
use std::sync::Mutex;
use tauri::{async_runtime::JoinHandle, ipc::Channel};

pub(crate) struct RuntimeBridge {
    pub(crate) client: RuntimeSession,
    pub(crate) service: service::ManagedService,
    service_error: Mutex<Option<ClientError>>,
    observer: Mutex<Option<Observer>>,
}

struct Observer {
    listener_id: String,
    task: JoinHandle<()>,
}

impl Drop for Observer {
    fn drop(&mut self) {
        self.task.abort();
    }
}

impl RuntimeBridge {
    pub(crate) fn new(client: RuntimeSession, service: service::ManagedService) -> Self {
        Self {
            client,
            service,
            service_error: Mutex::new(None),
            observer: Mutex::new(None),
        }
    }

    pub(crate) async fn start_service(
        &self,
        explicit: bool,
    ) -> Result<service::Status, ClientError> {
        let result = self.service.start(explicit).await;
        *self.service_error.lock().unwrap() = result.as_ref().err().cloned();
        result
    }

    pub(crate) async fn service_status(&self) -> Result<service::Status, ClientError> {
        let status = self.service.status().await?;
        if !matches!(
            status.phase.as_str(),
            "running" | "starting" | "backoff" | "stopping" | "external"
        ) && let Some(error) = self.service_error.lock().unwrap().clone()
        {
            return Err(error);
        }
        Ok(status)
    }

    pub(crate) async fn stop_service(&self) -> Result<service::Status, ClientError> {
        let result = self.service.stop().await;
        *self.service_error.lock().unwrap() = result.as_ref().err().cloned();
        result
    }

    #[cfg(target_os = "macos")]
    pub(crate) async fn activate_input(&self, instance_id: &str) -> Result<(), ClientError> {
        self.service.activate_input(instance_id).await?;
        *self.service_error.lock().unwrap() = None;
        Ok(())
    }

    pub(crate) fn watch(&self, listener_id: String, channel: Channel<ClientView>) {
        let mut observer = self.observer.lock().unwrap();
        observer.take();
        let mut updates = self.client.subscribe();
        let task = tauri::async_runtime::spawn(async move {
            loop {
                let view = updates.borrow_and_update().clone();
                if channel.send(view).is_err() || updates.changed().await.is_err() {
                    break;
                }
            }
        });
        *observer = Some(Observer { listener_id, task });
    }

    pub(crate) fn unwatch(&self, listener_id: &str) {
        // A late cleanup from a previous page must not remove its replacement.
        let mut observer = self.observer.lock().unwrap();
        if observer
            .as_ref()
            .is_some_and(|current| current.listener_id == listener_id)
        {
            observer.take();
        }
    }

    pub(crate) fn clear_observer(&self) {
        self.observer.lock().unwrap().take();
    }
}
