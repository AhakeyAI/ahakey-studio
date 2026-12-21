#![cfg(windows)]
use ahakey_studio_lib::{runtime_client::inspect_path, service::ManagedService};
use std::{path::PathBuf, time::Duration};
#[tokio::test]
#[ignore = "requires AHAKEY_RUNTIME_BINARY pointing to a Windows Runtime executable"]
async fn mock_runtime_lifecycle() {
    let exe = PathBuf::from(std::env::var_os("AHAKEY_RUNTIME_BINARY").unwrap());
    assert!(exe.is_file());
    let dir = tempfile::tempdir().unwrap();
    let discovery = dir.path().join("test-runtime").join("discovery.json");
    let create = || ManagedService::new(discovery.clone(), exe.clone(), true);
    let owned = create();
    for n in 1..=2 {
        let launch = owned.start(false).await.unwrap();
        assert_eq!(launch.phase, "starting");
        let inspection = tokio::time::timeout(Duration::from_secs(20), async {
            loop {
                if let Ok(view) = inspect_path(&discovery).await {
                    let data = serde_json::to_value(&view).unwrap();
                    if data["snapshot"]["devices"][0]["connectionState"] == "ready" {
                        break data;
                    }
                }
                tokio::time::sleep(Duration::from_millis(120)).await;
            }
        })
        .await
        .unwrap_or_else(|_| panic!("No Runtime connection"));
        assert_eq!(inspection["snapshot"]["devices"][0]["deviceId"], "mock-x1");
        assert!(
            inspection["methods"]
                .as_array()
                .unwrap()
                .iter()
                .any(|v| v == "configuration.cancelRead")
        );
        assert_eq!(
            owned.start(false).await.unwrap().child_pid,
            launch.child_pid
        );
        let attached = create();
        assert_eq!(attached.start(false).await.unwrap().phase, "external");
        assert_eq!(attached.stop().await.unwrap_err().code, "NOT_MANAGED");
        assert_eq!(owned.stop().await.unwrap().phase, "stopped");
        assert!(!discovery.exists());
        println!(
            "PASS cycle {n}: startup, authenticated session, mock device ready, reuse, external ownership and graceful shutdown"
        );
    }
}
