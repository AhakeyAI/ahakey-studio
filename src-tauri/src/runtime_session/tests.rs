use super::*;
use futures_util::{SinkExt, StreamExt};
use serde_json::json;
use std::time::Duration;
use tokio::net::{TcpListener, TcpStream};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{WebSocketStream, accept_async};
type ServerSocket = WebSocketStream<TcpStream>;

fn publish(path: &std::path::Path, address: std::net::SocketAddr, token: &str) {
    std::fs::write(
        path,
        json!({"endpoint":format!("ws://{address}/"),"token":token}).to_string(),
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(
            path.parent().unwrap(),
            std::fs::Permissions::from_mode(0o700),
        )
        .unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600)).unwrap();
    }
}
async fn receive(socket: &mut ServerSocket) -> Value {
    loop {
        let message = tokio::time::timeout(Duration::from_secs(3), socket.next())
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        if let Message::Text(text) = message {
            return serde_json::from_str(&text).unwrap();
        }
    }
}
async fn send_json(socket: &mut ServerSocket, value: Value) {
    socket
        .send(Message::Text(value.to_string().into()))
        .await
        .unwrap();
}
fn operation() -> Value {
    json!({"operationId":"task-a","deviceId":"x1-test","status":"completed","progress":1,"effect":"complete","errorCode":null})
}
async fn bootstrap(
    listener: &TcpListener,
    token: &str,
    instance: &str,
    sequence: u64,
    operations: Vec<Value>,
) -> ServerSocket {
    let (stream, _) = listener.accept().await.unwrap();
    let mut socket = accept_async(stream).await.unwrap();
    let hello = receive(&mut socket).await;
    assert_eq!(hello["method"], "runtime.hello");
    assert_eq!(hello["params"]["token"], token);
    send_json(&mut socket,json!({"jsonrpc":"2.0","id":hello["id"],"result":{"protocol":{"major":1,"minor":0},"instanceId":instance,"runtimeVersion":"0.1.0","methods":["runtime.subscribe","configuration.get","operation.get","operation.pause","operation.resume","keymap.apply","keymap.edit","lever.get","lever.edit","brightness.edit","oled.edit","resource.limitFrames","device.scan","voice.get","voice.initialize","voice.setup","voice.configure","voice.control","voice.transcript","ahatype.get","ahatype.control","configuration.readComponent"]}})).await;
    let subscribe = receive(&mut socket).await;
    assert_eq!(subscribe["method"], "runtime.subscribe");
    send_json(&mut socket,json!({"jsonrpc":"2.0","id":subscribe["id"],"result":{"subscriptionId":"subscription-a","snapshot":{"instanceId":instance,"sequence":sequence.to_string(),"devices":[],"operations":operations,"discovery":{"status":"waiting","lastScanAtMs":10,"errorCode":null,"selectedDeviceId":null}}}})).await;
    socket
}
fn event(instance: &str, sequence: u64, kind: &str, data: Value) -> Value {
    json!({"jsonrpc":"2.0","method":"runtime.event","params":{"instanceId":instance,"subscriptionId":"subscription-a","sequence":sequence.to_string(),"type":kind,"data":data}})
}
async fn until(client: &RuntimeSession, predicate: impl Fn(&ClientView) -> bool) -> ClientView {
    let mut receiver = client.subscribe();
    tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let view = receiver.borrow_and_update().clone();
            if predicate(&view) {
                return view;
            }
            receiver.changed().await.unwrap();
        }
    })
    .await
    .expect("expected session state")
}
fn keymap() -> KeymapRequest {
    KeymapRequest {
        voice: None,
        operation_id: "task-a".into(),
        device_id: "x1-test".into(),
        base_token: "baseline-a".into(),
        mode: 0,
        keys: vec![KeyBinding {
            description: None,
            baseline: None,
            index: 0,
            action: json!({"type":"disabled"}),
        }],
    }
}

// Each exchange owns its discovery file and driver, including on failure.
async fn with_session(
    serve: impl AsyncFnOnce(&mut ServerSocket),
    check: impl AsyncFnOnce(RuntimeSession, ClientView),
) {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("discovery.json");
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    publish(&path, listener.local_addr().unwrap(), "token-a");
    let (client, driver) = RuntimeSession::new(path);
    let server = async {
        let mut socket = bootstrap(&listener, "token-a", "instance-a", 0, vec![]).await;
        serve(&mut socket).await;
        let _ = socket.next().await;
    };
    let exercise = async move {
        let ready = until(&client, |v| v.status == "connected").await;
        check(client, ready).await;
    };
    tokio::time::timeout(Duration::from_secs(8), async {
        tokio::join!(driver.run(), server, exercise);
    })
    .await
    .expect("session did not close");
}

#[tokio::test]
async fn response_order_sequence_gaps_and_reconnect_without_replay() {
    with_session(
        async move |socket| {
            let first = receive(socket).await;
            let second = receive(socket).await;
            send_json(
                socket,
                event(
                    "instance-a",
                    1,
                    "configuration.changed",
                    json!({"deviceId":"x1-test"}),
                ),
            )
            .await;
            send_json(
                socket,
                event("instance-a", 2, "operation.changed", operation()),
            )
            .await;
            for request in [second, first] {
                let result = if request["method"] == "configuration.get" {
                    json!({"baseToken":"updated-token","configuration":null,"deviceId":"x1-test"})
                } else {
                    operation()
                };
                send_json(
                    socket,
                    json!({"jsonrpc":"2.0","id":request["id"],"result":result}),
                )
                .await;
            }
        },
        async move |client, ready| {
            let (configuration, operation) = tokio::join!(
                client.configuration(ready.generation, "x1-test".into()),
                client.operation(ready.generation, "task-a".into())
            );
            assert_eq!(configuration.unwrap()["baseToken"], "updated-token");
            assert_eq!(operation.unwrap()["operationId"], "task-a");
            let view = until(&client, |view| {
                view.inspection
                    .as_ref()
                    .is_some_and(|i| i.snapshot.operations.len() == 1)
            })
            .await;
            assert_eq!(view.configuration_epochs["x1-test"], "1");
            let mut view = view;
            let mut mismatched = self::operation();
            mismatched["deviceId"] = json!("other-keyboard");
            let mut invalid = self::operation();
            invalid["operationId"] = json!("");
            for (kind, payload) in [
                ("operation.changed", mismatched),
                ("operation.changed", invalid),
                ("voice.changed", json!({"preferences":null})),
                (
                    "hooks.changed",
                    json!({"preferences":{},"sessions":[],"approvals":[null]}),
                ),
                ("ahatype.changed", json!({})),
                ("discovery.changed", json!({"status":false})),
                ("input.changed", json!({"permission": "denied"})),
                ("voice.changed", Value::Null),
                ("hooks.changed", json!([])),
                ("ahatype.changed", json!(false)),
                ("discovery.changed", json!("waiting")),
            ] {
                let malformed = event("instance-a", 3, kind, payload);
                assert_eq!(
                    view.apply_event("subscription-a", &malformed["params"])
                        .unwrap_err()
                        .code,
                    "INVALID_RESPONSE",
                    "{kind}"
                );
            }
            let stale = event(
                "instance-a",
                1,
                "discovery.changed",
                json!({"status":"error"}),
            );
            assert!(
                !view
                    .apply_event("subscription-a", &stale["params"])
                    .unwrap()
            );
            let snapshot = view.inspection.unwrap().snapshot;
            assert_eq!(snapshot.discovery.unwrap()["status"], "waiting");
            assert_eq!(snapshot.sequence, "2");
        },
    )
    .await;

    // Deterministically cover the case where both the socket and the timer are ready.
    let snapshot = serde_json::from_value(
        json!({"instanceId":"a","sequence":"0","devices":[],"operations":[]}),
    )
    .unwrap();
    for (method, unknown) in [
        (Method::OPERATION, false),
        (Method::CONNECT, true),
        (Method::DISCONNECT, true),
    ] {
        let (reply, result) = oneshot::channel();
        let mut request = Pending::new(method, &json!({}), reply);
        request.deadline = tokio::time::Instant::now();
        request.complete(json!({"jsonrpc":"2.0","result":{}}), &snapshot);
        let timeout = result.await.unwrap().unwrap_err();
        assert_eq!(timeout.code, "REQUEST_TIMEOUT");
        assert_eq!(timeout.outcome_unknown, unknown);
    }

    // A matching transport id must not let another operation's receipt settle a write.
    with_session(
        async move |socket| {
            let rejected = json!({"code":-32000,"message":"BUSY","data":{"code":"BUSY"}});
            for mut frame in [
                json!({"result":{"operationId":"task-b","status":"accepted"}}),
                json!({"result":{"operationId":"task-a","status":"accepted","deviceId":"other"}}),
                json!({"result":null}),
                json!({"error":null}),
                json!({"error":rejected,"result":{"operationId":"task-a","status":"accepted"}}),
                json!({"error":rejected}),
            ] {
                let request = receive(socket).await;
                frame["jsonrpc"] = json!("2.0");
                frame["id"] = request["id"].clone();
                send_json(socket, frame).await;
            }
        },
        async move |client, view| {
            for _ in 0..5 {
                let error = client.keymap(view.generation, keymap()).await.unwrap_err();
                assert_eq!(error.code, "INVALID_RESPONSE");
                assert!(error.outcome_unknown);
            }
            let busy = client.keymap(view.generation, keymap()).await.unwrap_err();
            assert_eq!(busy.code, "BUSY");
            assert!(!busy.outcome_unknown);
        },
    )
    .await;

    // A nested voice request supplies its owner. Lookups without a device id use
    // the latest event, even when that event arrived while the query was in flight.
    with_session(
        async move |socket| {
            let mut foreign = operation();
            foreign["deviceId"] = json!("other-keyboard");
            let mut unrelated = operation();
            unrelated["operationId"] = json!("task-b");
            let partial = json!({"operationId":"task-a","status":"completed"});
            for (method, result) in [
                ("voice.initialize", foreign.clone()),
                ("operation.get", unrelated),
                ("operation.get", partial.clone()),
                ("operation.get", foreign.clone()),
                ("operation.pause", foreign),
                ("operation.resume", partial),
                ("operation.get", operation()),
            ] {
                let request = receive(socket).await;
                assert_eq!(request["method"], method);
                if method == "operation.get" && result["deviceId"] == "other-keyboard" {
                    send_json(socket, event("instance-a", 1, "operation.changed", operation())).await;
                }
                send_json(socket, json!({"jsonrpc":"2.0","id":request["id"],"result":result})).await;
            }
        },
        async move |client, view| {
            let generation = view.generation;
            let params = json!({"action":"initialize","request":{"deviceId":"x1-test","operationId":"task-a"}});
            let voice = client.voice(generation, "voice.initialize", params).await.unwrap_err();
            assert_eq!(voice.code, "INVALID_RESPONSE");
            assert!(voice.outcome_unknown);
            for _ in 0..3 {
                let lookup = client.operation(generation, "task-a".into()).await.unwrap_err();
                assert_eq!(lookup.code, "INVALID_RESPONSE");
                assert!(!lookup.outcome_unknown);
            }
            for resume in [false, true] {
                let control = client.control_operation(generation, "task-a".into(), resume)
                    .await.unwrap_err();
                assert_eq!(control.code, "INVALID_RESPONSE");
                assert!(control.outcome_unknown);
            }
            assert_eq!(client.operation(generation, "task-a".into()).await.unwrap(), operation());
        },
    )
    .await;

    // An event with a request id must not steal that pending reply or silently skip the event.
    with_session(
        async move |socket| {
            let request = receive(socket).await;
            let mut invalid = event("instance-a", 1, "operation.changed", operation());
            invalid["id"] = request["id"].clone();
            send_json(socket, invalid).await;
        },
        async move |client, view| {
            let error = client.keymap(view.generation, keymap()).await.unwrap_err();
            assert_eq!(error.code, "CONNECTION_LOST");
            assert!(error.outcome_unknown);
            let invalid = until(&client, |v| v.status == "reconnecting").await;
            assert_eq!(invalid.error.unwrap().code, "INVALID_RESPONSE");
            assert_eq!(invalid.inspection.unwrap().snapshot.sequence, "0");
        },
    )
    .await;

    {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("discovery.json");
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        publish(&path, listener.local_addr().unwrap(), "token-a");
        let (advance, wait) = oneshot::channel();
        let server = tokio::spawn(async move {
            let start = 9_007_199_254_740_993;
            let mut socket = bootstrap(&listener, "token-a", "instance-a", start, vec![]).await;
            send_json(
                &mut socket,
                event("instance-a", start + 1, "future.event", json!({})),
            )
            .await;
            send_json(&mut socket,event("instance-a",start+2,"device.changed",json!({"deviceId":"x1-test","name":"Test","connectionState":"ready","workMode":0,"batteryPercent":80,"lever":null}))).await;
            wait.await.unwrap();
            send_json(
                &mut socket,
                event("instance-a", start + 4, "operation.changed", operation()),
            )
            .await;
            let _ = socket.next().await;
            let mut socket = bootstrap(
                &listener,
                "token-a",
                "instance-a",
                start + 5,
                vec![operation()],
            )
            .await;
            let _ = socket.next().await;
        });
        let (client, driver) = RuntimeSession::new(path);
        let worker = tokio::spawn(driver.run());
        let updated = until(&client, |view| {
            view.inspection
                .as_ref()
                .is_some_and(|i| i.snapshot.devices.len() == 1)
        })
        .await;
        assert_eq!(
            updated.inspection.unwrap().snapshot.sequence,
            "9007199254740995"
        );
        advance.send(()).unwrap();
        let restored = until(&client, |view| {
            view.status == "connected" && view.generation == 2
        })
        .await;
        assert_eq!(
            restored.inspection.unwrap().snapshot.sequence,
            "9007199254740998"
        );
        drop(client);
        worker.await.unwrap();
        server.await.unwrap();
    }

    {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("discovery.json");
        let first = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let second = TcpListener::bind("127.0.0.1:0").await.unwrap();
        publish(&path, first.local_addr().unwrap(), "token-a");
        let server_path = path.clone();
        let server = tokio::spawn(async move {
            let mut socket = bootstrap(&first, "token-a", "instance-a", 0, vec![]).await;
            let mutation = receive(&mut socket).await;
            assert_eq!(mutation["method"], "keymap.apply");
            assert_eq!(mutation["params"]["operationId"], "task-a");
            publish(&server_path, second.local_addr().unwrap(), "token-b");
            socket.close(None).await.unwrap();
            let mut socket =
                bootstrap(&second, "token-b", "instance-b", 8, vec![operation()]).await;
            // The next request is an explicit lookup, never a replay of keymap.apply.
            let query = receive(&mut socket).await;
            assert_eq!(query["method"], "operation.get");
            send_json(
                &mut socket,
                json!({"jsonrpc":"2.0","id":query["id"],"result":operation()}),
            )
            .await;
            let _ = socket.next().await;
        });
        let (client, driver) = RuntimeSession::new(path);
        let worker = tokio::spawn(driver.run());
        let original = until(&client, |view| view.status == "connected").await;
        let error = client
            .keymap(original.generation, keymap())
            .await
            .unwrap_err();
        assert!(error.outcome_unknown);
        let restored = until(&client, |view| {
            view.status == "connected" && view.generation == 2
        })
        .await;
        assert_eq!(restored.inspection.unwrap().instance_id, "instance-b");
        let stale = client
            .keymap(original.generation, keymap())
            .await
            .unwrap_err();
        assert_eq!(stale.code, "STALE_CONNECTION");
        assert!(!stale.outcome_unknown);
        assert_eq!(
            client.operation(2, "task-a".into()).await.unwrap()["status"],
            "completed"
        );
        drop(client);
        worker.await.unwrap();
        server.await.unwrap();
    }
}

#[tokio::test]
async fn live_permissions_discovery_and_legacy_device_events() {
    {
        use crate::runtime_client::Snapshot;
        let old = json!({"instanceId":"a","sequence":"0","devices":[],"operations":[]});
        let snapshot: Snapshot = serde_json::from_value(old.clone()).unwrap();
        assert!(snapshot.input.is_none());
        let mut current = old;
        current["input"] = json!({"status":"disabled","permission":"unknown","devices":[]});
        let snapshot: Snapshot = serde_json::from_value(current).unwrap();
        assert_eq!(snapshot.input.unwrap().permission, "unknown");
    }

    {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("discovery.json");
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        publish(&path, listener.local_addr().unwrap(), "token-a");
        let (advance, wait) = oneshot::channel();
        let server = tokio::spawn(async move {
            let mut socket = bootstrap(&listener, "token-a", "instance-a", 0, vec![]).await;
            send_json(
                &mut socket,
                event(
                    "instance-a",
                    1,
                    "input.changed",
                    json!({"status":"permissionDenied","permission":"denied","devices":[]}),
                ),
            )
            .await;
            wait.await.unwrap();
            send_json(&mut socket, event("instance-a", 2, "input.changed",
                json!({"status":"listening","permission":"granted","devices":[{"inputDeviceId":"hid-a","name":"AhaKey X1","pressedUsages":[7]}]}))).await;
            let _ = socket.next().await;
        });
        let (client, driver) = RuntimeSession::new(path);
        let worker = tokio::spawn(driver.run());
        let denied = until(&client, |view| {
            view.inspection
                .as_ref()
                .and_then(|i| i.snapshot.input.as_ref())
                .is_some_and(|input| input.permission == "denied")
        })
        .await;
        assert_eq!(
            denied.inspection.unwrap().snapshot.input.unwrap().status,
            "permissionDenied"
        );
        advance.send(()).unwrap();
        let granted = until(&client, |view| {
            view.inspection
                .as_ref()
                .and_then(|i| i.snapshot.input.as_ref())
                .is_some_and(|input| input.permission == "granted")
        })
        .await;
        let input =
            serde_json::to_value(granted.inspection.unwrap().snapshot.input.unwrap()).unwrap();
        assert_eq!(input["devices"][0]["inputDeviceId"], "hid-a");
        assert!(input["devices"][0].get("pressedUsages").is_none());
        drop(client);
        worker.await.unwrap();
        server.await.unwrap();
    }

    {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("discovery.json");
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        publish(&path, listener.local_addr().unwrap(), "token-a");
        let (advance, next) = tokio::sync::oneshot::channel();
        let server = tokio::spawn(async move {
            let mut socket = bootstrap(&listener, "token-a", "instance-a", 0, vec![]).await;
            let mut device = json!({"deviceId":"x1-test","name":"Test","connectionState":"ready","batteryPercent":80,"workMode":0,"lever":null,
              "information":{"connectionId":"connection-a","firmware":{"status":"reported","catalogKey":"x1-c582-hw2-p1-1.0.1-r001","version":"1.0.1-r001","hardwareRevision":"HW2","protocolProfile":"p1"},
              "capabilities":{"configurationReadback":"supported","k1Routes":"unknown","oledResources":"unsupported","futureCapability":"unknown"},"signal":{"dbm":-48,"observedAtMs":1}}});
            send_json(
                &mut socket,
                event("instance-a", 1, "device.changed", device.clone()),
            )
            .await;
            next.await.unwrap();
            device["connectionState"] = json!("disconnected");
            device.as_object_mut().unwrap().remove("information");
            send_json(
                &mut socket,
                event("instance-a", 2, "device.changed", device),
            )
            .await;
            let _ = socket.next().await;
        });
        let (client, driver) = RuntimeSession::new(path);
        let worker = tokio::spawn(driver.run());
        let current = until(&client, |view| {
            view.inspection.as_ref().is_some_and(|i| {
                i.snapshot
                    .devices
                    .first()
                    .is_some_and(|d| d.information.is_some())
            })
        })
        .await;
        let device = &current.inspection.as_ref().unwrap().snapshot.devices[0];
        let info = device.information.as_ref().unwrap();
        assert_eq!(info["firmware"]["hardwareRevision"], "HW2");
        assert_eq!(info["signal"]["dbm"], -48);
        assert_eq!(info["capabilities"]["futureCapability"], "unknown");
        advance.send(()).unwrap();
        let cleared = until(&client, |view| {
            view.inspection.as_ref().is_some_and(|i| {
                i.snapshot
                    .devices
                    .first()
                    .is_some_and(|d| d.connection_state == "disconnected")
            })
        })
        .await;
        assert!(
            cleared.inspection.unwrap().snapshot.devices[0]
                .information
                .is_none()
        );
        drop(client);
        worker.await.unwrap();
        server.await.unwrap();
    }

    with_session(
        async move |socket| {
            let request = receive(socket).await;
            assert_eq!(request["method"], "device.scan");
            assert_eq!(request["params"], json!({}));
            send_json(socket,event("instance-a",1,"discovery.changed",json!({"status":"scanning","lastScanAtMs":10,"errorCode":null,"selectedDeviceId":null}))).await;
            send_json(socket,event("instance-a",2,"device.changed",json!({"deviceId":"a","name":"AhaKey X1","connectionState":"ready","batteryPercent":82,"workMode":0}))).await;
            send_json(socket,event("instance-a",3,"device.changed",json!({"deviceId":"b","name":"AhaKey X1","connectionState":"ready","batteryPercent":41,"workMode":2}))).await;
            send_json(socket,event("instance-a",4,"device.changed",json!({"deviceId":"b","name":"AhaKey X1","connectionState":"disconnected","batteryPercent":null,"workMode":null}))).await;
            send_json(socket,event("instance-a",5,"discovery.changed",json!({"status":"error","lastScanAtMs":20,"errorCode":"BLUETOOTH_SCAN_TIMEOUT","selectedDeviceId":null}))).await;
            send_json(socket,json!({"jsonrpc":"2.0","id":request["id"],"result":{"status":"waiting","lastScanAtMs":10,"errorCode":null,"selectedDeviceId":null}})).await;
        },
        async move |client, ready| {
            assert_eq!(
                ready.inspection.unwrap().snapshot.discovery.unwrap()["status"],
                "waiting"
            );
            assert_eq!(
                client
                    .scan_devices(ready.generation + 1)
                    .await
                    .unwrap_err()
                    .code,
                "STALE_CONNECTION"
            );
            let result = client.scan_devices(ready.generation).await.unwrap();
            assert_eq!(result["status"], "waiting");
            let view = until(&client, |v| {
                v.inspection
                    .as_ref()
                    .is_some_and(|i| i.snapshot.sequence == "5")
            })
            .await;
            let snapshot = view.inspection.unwrap().snapshot;
            let scan = snapshot.discovery.unwrap();
            assert_eq!(scan["status"], "error");
            assert_eq!(scan["errorCode"], "BLUETOOTH_SCAN_TIMEOUT");
            assert_eq!(snapshot.devices.len(), 2);
            assert_eq!(snapshot.devices[0].device_id, "a");
            assert_eq!(snapshot.devices[0].battery_percent, Some(82));
            assert_eq!(snapshot.devices[1].device_id, "b");
            assert_eq!(snapshot.devices[1].connection_state, "disconnected");
            assert!(snapshot.devices[1].battery_percent.is_none());
            assert!(snapshot.operations.is_empty());
        },
    ).await;
}

#[tokio::test]
async fn editor_baselines_conflicts_and_display_verification() {
    with_session(
        async move |socket| {
            let request = receive(socket).await;
            assert_eq!(request["method"], "keymap.edit");
            assert_eq!(request["params"]["keys"][0]["description"], "Speak");
            assert_eq!(
                request["params"]["keys"][0]["baseline"]["description"],
                "Voice"
            );
            send_json(socket,json!({"jsonrpc":"2.0","id":request["id"],"result":{"operationId":"task-a","status":"accepted"}})).await;
            let mut failed = operation();
            failed["status"] = json!("failed");
            failed["effect"] = json!("none");
            failed["errorCode"] = json!("CONFIGURATION_CONFLICT");
            failed["keymapConflict"] = json!({"mode":0,"index":0,"current":{"action":{"type":"disabled"},"description":"External"}});
            send_json(
                socket,
                event("instance-a", 1, "operation.changed", failed),
            )
            .await;
        },
        async move |client, ready| {
            let mut request = keymap();
            request.keys[0].description = Some("Speak".into());
            request.keys[0].baseline =
                Some(json!({"kind":"observed","action":{"type":"disabled"},"description":"Voice"}));
            assert_eq!(
                client.keymap(ready.generation, request).await.unwrap()["status"],
                "accepted"
            );
            let view = until(&client, |view| {
                view.inspection
                    .as_ref()
                    .is_some_and(|i| !i.snapshot.operations.is_empty())
            })
            .await;
            let conflict = view.inspection.unwrap().snapshot.operations[0]
                .keymap_conflict
                .clone()
                .unwrap();
            assert_eq!(conflict["current"]["description"], "External");
        },
    ).await;

    with_session(
        async move |socket| {
            for n in 1..=2 {
                let req = receive(socket).await;
                assert_eq!(req["method"], "brightness.edit");
                assert_eq!(
                    req["params"]["brightnessBaseline"],
                    json!({"kind":"observed","value":if n==1 {75}else{42}})
                );
                assert_eq!(req["params"]["brightnessPercent"], 57);
                let id = req["params"]["operationId"].clone();
                send_json(socket,json!({"jsonrpc":"2.0","id":req["id"],"result":{"operationId":id,"status":"accepted"}})).await;
                let mut op = json!({"operationId":id,"deviceId":"x1-test","status":if n==1 {"failed"}else{"completed"},"progress":1,"effect":if n==1 {"none"}else{"complete"},"errorCode":null});
                if n == 1 {
                    op["brightnessConflict"] = json!({"current":42});
                } else {
                    op["configurationProgress"] = json!({"fieldsTotal":1,"fieldsAcknowledged":1,"fieldsVerified":1,"phase":"complete","saveAcknowledged":true});
                }
                send_json(socket, event("instance-a", n, "operation.changed", op)).await;
            }
        },
        async move |client, ready| {
            for n in 1..=2 {
                let request: ConfigurationPatch=serde_json::from_value(json!({"operationId":format!("brightness-{n}"),"deviceId":"x1-test","baseToken":"base","brightnessPercent":57,"brightnessBaseline":{"kind":"observed","value":if n==1 {75}else{42}}})).unwrap();
                client
                    .edit_brightness(ready.generation, request)
                    .await
                    .unwrap();
                let view = until(&client, |v| {
                    v.inspection
                        .as_ref()
                        .is_some_and(|i| i.snapshot.operations.len() == n)
                })
                .await;
                let op = view
                    .inspection
                    .unwrap()
                    .snapshot
                    .operations
                    .into_iter()
                    .find(|op| op.operation_id == format!("brightness-{n}"))
                    .unwrap();
                if n == 1 {
                    assert_eq!(op.brightness_conflict.unwrap()["current"], 42);
                } else {
                    assert!(op.configuration_progress.unwrap().save_acknowledged);
                }
            }
        },
    ).await;

    {
        let baseline = json!({"profile":"cp2","entry":{"target":{"kind":"modeState","mode":2,"state":"done"},"valid":false,"writeState":"empty","frameCount":0,"byteLength":0,"crc32":0,"maxFrames":12}});
        let expected = baseline.clone();
        with_session(
            async move |socket| {
                let limit = receive(socket).await;
                assert_eq!(limit["method"], "resource.limitFrames");
                assert_eq!(
                    limit["params"],
                    json!({"resourceId":"original","maxFrames":8})
                );
                send_json(socket,json!({"jsonrpc":"2.0","id":limit["id"],"result":{"resourceId":"derived","frameCount":8}})).await;
                for n in 1..=2 {
                    let req = receive(socket).await;
                    assert_eq!(req["method"], "oled.edit");
                    assert_eq!(req["params"]["items"][0]["baseline"], expected);
                    let id = req["params"]["operationId"].clone();
                    send_json(socket,json!({"jsonrpc":"2.0","id":req["id"],"result":{"operationId":id,"status":"accepted"}})).await;
                    let mut op = json!({"operationId":id,"deviceId":"x1-test","status":if n==1 {"failed"}else{"running"},"progress":0.5,"effect":"partial","errorCode":null});
                    if n == 1 {
                        op["oledConflict"] = json!({"current":[expected]});
                    } else {
                        op["oledReceipts"] = json!([{"resourceId":"derived","baseline":expected}]);
                    }
                    send_json(socket, event("instance-a", n, "operation.changed", op)).await;
                }
            },
            async move |client, ready| {
                let derived = client
                    .limit_resource(ready.generation, "original".into(), 8)
                    .await
                    .unwrap();
                assert_eq!(derived["resourceId"], "derived");
                for n in 1..=2 {
                    client.edit_oled(ready.generation,json!({"operationId":format!("screen-{n}"),"deviceId":"x1-test","baseToken":"base","items":[{"target":baseline["entry"]["target"],"resourceId":"derived","baseline":baseline}]})).await.unwrap();
                    let view = until(&client, |v| {
                        v.inspection
                            .as_ref()
                            .is_some_and(|i| i.snapshot.operations.len() == n)
                    })
                    .await;
                    let op = view
                        .inspection
                        .unwrap()
                        .snapshot
                        .operations
                        .into_iter()
                        .find(|o| o.operation_id == format!("screen-{n}"))
                        .unwrap();
                    if n == 1 {
                        assert_eq!(op.oled_conflict.unwrap()["current"][0], baseline);
                    } else {
                        assert_eq!(op.oled_receipts.unwrap()[0]["baseline"], baseline);
                    }
                }
            },
        ).await;
    }
}

#[tokio::test]
async fn selected_reads_lever_positions_and_edit_receipts() {
    with_session(
        async move |socket| {
            let request = receive(socket).await;
            assert_eq!(request["method"], "configuration.readComponent");
            assert_eq!(
                request["params"],
                json!({"deviceId":"a","target":{"type":"key","mode":2,"index":3}})
            );
            send_json(
                socket,
                event(
                    "instance-a",
                    1,
                    "configuration.changed",
                    json!({"deviceId":"a"}),
                ),
            )
            .await;
            send_json(socket,json!({"jsonrpc":"2.0","id":request["id"],"result":{"requestId":"read-a","target":{"type":"key","mode":2,"index":3},"status":"reading","attempt":0,"maxAttempts":1,"errorCode":null}})).await;
            let get = receive(socket).await;
            assert_eq!(get["method"], "configuration.get");
            send_json(socket,json!({"jsonrpc":"2.0","id":get["id"],"result":{"deviceId":"a","baseToken":"current","configuration":null,"readback":{"device":{"brightnessPercent":null,"taskLightMode":null},"modes":[{"mode":2,"keys":[{"role":"submit","action":{"type":"disabled"},"description":"Submit"}],"lights":[]}]},"read":{"requestId":"read-a","target":{"type":"key","mode":2,"index":3},"status":"completed","attempt":1,"maxAttempts":1,"errorCode":null}}})).await;
        },
        async move |client, ready| {
            let read = client
                .read_component(
                    ready.generation,
                    "a".into(),
                    ReadTarget::Key { mode: 2, index: 3 },
                )
                .await
                .unwrap();
            assert_eq!(read["requestId"], "read-a");
            let document = client
                .configuration(ready.generation, "a".into())
                .await
                .unwrap();
            assert_eq!(document["read"]["requestId"], read["requestId"]);
            assert!(document["readback"]["device"]["brightnessPercent"].is_null());
            let view = until(&client, |view| {
                view.configuration_epochs
                    .get("a")
                    .is_some_and(|epoch| epoch == "1")
            })
            .await;
            assert_eq!(view.inspection.unwrap().snapshot.sequence, "1");
        },
    ).await;

    with_session(
        async move |socket| {
            let request = receive(socket).await;
            assert_eq!(request["method"], "lever.get");
            assert_eq!(request["params"], json!({"deviceId":"x1-test"}));
            let device = json!({"deviceId":"x1-test","name":"Test","connectionState":"ready","batteryPercent":80,"workMode":2,"lever":"automatic","leverPosition":1,
                "information":{"connectionId":"connection-a","lever":{"source":"readback","physicalPosition":1,"positions":[{"bindType":2,"action":[]},{"bindType":0,"action":[]}]}}});
            send_json(
                socket,
                event("instance-a", 1, "device.changed", device.clone()),
            )
            .await;
            send_json(
                socket,
                json!({"jsonrpc":"2.0","id":request["id"],"result":device}),
            )
            .await;
        },
        async move |client, ready| {
            let result = client
                .lever(ready.generation, "x1-test".into(), None)
                .await
                .unwrap();
            assert_eq!(result["leverPosition"], 1);
            let view = until(&client, |view| {
                view.inspection
                    .as_ref()
                    .is_some_and(|i| !i.snapshot.devices.is_empty())
            })
            .await;
            let device = &view.inspection.as_ref().unwrap().snapshot.devices[0];
            assert_eq!(device.lever_position, Some(1));
            assert_eq!(device.lever.as_deref(), Some("automatic"));
            assert_eq!(
                device.information.as_ref().unwrap()["lever"]["positions"][0]["bindType"],
                2
            );
        },
    ).await;

    {
        let baseline = json!([{"bindType":0,"action":[]},{"bindType":1,"action":[]}]);
        let target = json!([{"bindType":2,"action":[]},{"bindType":0,"action":[]}]);
        let expected = baseline.clone();
        let desired = target.clone();
        with_session(
            async move |socket| {
                for n in 1..=2 {
                    let req = receive(socket).await;
                    assert_eq!(req["method"], "lever.edit");
                    assert_eq!(req["params"]["baseline"], expected);
                    assert_eq!(req["params"]["positions"], desired);
                    assert_eq!(req["params"]["connectionId"], "connection-a");
                    let id = req["params"]["operationId"].clone();
                    send_json(socket,json!({"jsonrpc":"2.0","id":req["id"],"result":{"operationId":id,"status":"accepted"}})).await;
                    let mut op = json!({"operationId":id,"deviceId":"x1-test","status":if n==1 {"failed"}else{"completed"},"progress":1,"effect":if n==1 {"none"}else{"complete"},"errorCode":null});
                    if n == 1 {
                        op["leverConflict"] = json!({"connectionId":"connection-a","current":desired});
                    } else {
                        op["leverReceipt"] =
                            json!({"connectionId":"connection-a","positions":desired,"wrote":true});
                    }
                    send_json(socket, event("instance-a", n, "operation.changed", op)).await;
                }
            },
            async move |client, ready| {
                for n in 1..=2 {
                    client.edit_lever(ready.generation,json!({"operationId":format!("lever-{n}"),"deviceId":"x1-test","connectionId":"connection-a","baseline":baseline,"positions":target})).await.unwrap();
                    let view = until(&client, |v| {
                        v.inspection
                            .as_ref()
                            .is_some_and(|i| i.snapshot.operations.len() == n)
                    })
                    .await;
                    let op = view
                        .inspection
                        .unwrap()
                        .snapshot
                        .operations
                        .into_iter()
                        .find(|op| op.operation_id == format!("lever-{n}"))
                        .unwrap();
                    if n == 1 {
                        assert_eq!(op.lever_conflict.unwrap()["current"], target);
                    } else {
                        assert_eq!(op.lever_receipt.unwrap()["positions"], target);
                    }
                }
            },
        ).await;
    }
}

#[tokio::test]
async fn voice_gestures_consumer_presets_and_transcript_review() {
    {
        let params = json!({"enabled":true,"inputDeviceId":"hid-a","deviceId":"ble-a","trigger":"combined","longPressThresholdMs":650,"locale":"zh-CN","autoInsert":true,"onDeviceOnly":false});
        let expected = params.clone();
        with_session(
            async move |socket| {
                let request = receive(socket).await;
                assert_eq!(request["method"], "voice.configure");
                assert_eq!(request["params"], expected);
                let mut view = json!({"preferences":expected,"supportedTriggers":["combined","hold","toggle"],"pressPending":false,"routeReady":true,"routeContext":{"deviceId":"ble-a","connectionId":"connection-a","mode":2},"gesture":null});
                send_json(
                    socket,
                    json!({"jsonrpc":"2.0","id":request["id"],"result":view}),
                )
                .await;
                view["pressPending"] = json!(true);
                send_json(socket, event("instance-a", 1, "voice.changed", view)).await;
            },
            async move |client, ready| {
                let result = client
                    .voice(ready.generation, "voice.configure", params.clone())
                    .await
                    .unwrap();
                assert_eq!(result["preferences"], params);
                let updated = until(&client, |v| {
                    v.inspection
                        .as_ref()
                        .and_then(|i| i.snapshot.voice.as_ref())
                        .is_some_and(|voice| voice["pressPending"] == true)
                })
                .await;
                assert_eq!(
                    updated.inspection.unwrap().snapshot.voice.unwrap()["routeContext"]["mode"],
                    2
                );
                assert!(
                    client
                        .voice(ready.generation + 1, "voice.configure", params)
                        .await
                        .is_err()
                );
            },
        ).await;
    }

    with_session(
        async move |socket| {
            let request = receive(socket).await;
            assert_eq!(request["method"], "keymap.edit");
            assert_eq!(
                request["params"]["keys"][0]["baseline"]["action"],
                json!({"type":"consumer","usage":207})
            );
            assert_eq!(
                request["params"]["keys"][0]["action"],
                json!({"type":"shortcut","modifiers":[],"keyCode":109})
            );
            let mut op = operation();
            op["keymapConflict"] = json!({"mode":2,"index":0,"current":{"action":{"type":"consumer","usage":208},"description":"Voice"}});
            send_json(
                socket,
                json!({"jsonrpc":"2.0","id":request["id"],"result":op}),
            )
            .await;
        },
        async move |client, ready| {
            let mut request = keymap();
            request.mode = 2;
            request.keys[0].description = Some("Voice".into());
            request.keys[0].action = json!({"type":"shortcut","modifiers":[],"keyCode":109});
            request.keys[0].baseline = Some(
                json!({"kind":"observed","action":{"type":"consumer","usage":207},"description":"Voice"}),
            );
            let result = client.keymap(ready.generation, request).await.unwrap();
            assert_eq!(result["keymapConflict"]["current"]["action"]["usage"], 208);
        },
    ).await;

    {
        let settings = json!({"preset":"appTranscription","policy":{"shortPressAhaType":false,"longPressAhaType":false,"longPressThresholdMs":750}});
        let expected = settings.clone();
        with_session(
            async move |socket| {
                let request = receive(socket).await;
                assert_eq!(request["method"], "keymap.edit");
                assert_eq!(
                    request["params"]["voice"],
                    json!({"baseline":null,"settings":expected})
                );
                let mut op = operation();
                op["voiceConflict"] = json!({"mode":0,"current":{"settings":expected,"action":{"type":"shortcut","modifiers":[],"keyCode":109}}});
                send_json(
                    socket,
                    json!({"jsonrpc":"2.0","id":request["id"],"result":op}),
                )
                .await;
            },
            async move |client, ready| {
                let mut request = keymap();
                request.voice = Some(json!({"baseline":null,"settings":settings}));
                request.keys[0].baseline =
                    Some(json!({"kind":"observed","action":{"type":"disabled"},"description":"Voice"}));
                request.keys[0].description = Some("Voice".into());
                request.keys[0].action = json!({"type":"shortcut","modifiers":[],"keyCode":109});
                let result = client.keymap(ready.generation, request).await.unwrap();
                assert_eq!(
                    result["voiceConflict"]["current"]["settings"]["policy"]["longPressThresholdMs"],
                    750
                );
            },
        ).await;
    }

    // A malformed reply can hide a completed copy, but never makes a read into a write.
    with_session(
        async move |socket| {
            for action in ["read", "copy"] {
                let request = receive(socket).await;
                assert_eq!(request["method"], "voice.transcript");
                assert_eq!(request["params"]["action"], action);
                send_json(socket, json!({"jsonrpc":"2.0","id":request["id"]})).await;
            }
        },
        async move |client, view| {
            for (action, unknown) in [("read", false), ("copy", true)] {
                let error = client
                    .voice(
                        view.generation,
                        "voice.transcript",
                        json!({"action":action,"id":"session-a"}),
                    )
                    .await
                    .unwrap_err();
                assert_eq!(error.code, "INVALID_RESPONSE");
                assert_eq!(error.outcome_unknown, unknown);
            }
        },
    )
    .await;

    with_session(
        async move |socket| {
            let request = receive(socket).await;
            assert_eq!(request["method"], "voice.transcript");
            assert_eq!(
                request["params"],
                json!({"action":"copy","id":"session-a","revision":4,"confirmedReview":true})
            );
            send_json(
                socket,
                json!({"jsonrpc":"2.0","id":request["id"],"result":{"copied":true}}),
            )
            .await;
        },
        async move |client, view| {
            let result = client
                .voice(
                    view.generation,
                    "voice.transcript",
                    json!({"action":"copy","id":"session-a","revision":4,"confirmedReview":true}),
                )
                .await
                .unwrap();
            assert_eq!(result, json!({"copied":true}));
            assert!(
                client
                    .voice(view.generation, "voice.unrestricted", json!({}))
                    .await
                    .is_err()
            );
        },
    )
    .await;
}

#[tokio::test]
async fn account_and_payment_entitlement_events() {
    {
        let account = json!({"revision":1,"enabled":true,"loggedIn":true,"busy":false,"membership":"valid","profile":null,"error":null});
        let expected = account.clone();
        with_session(
            async move |socket| {
                let request = receive(socket).await;
                assert_eq!(request["method"], "ahatype.control");
                assert_eq!(
                    request["params"],
                    json!({"action":"login","phone":"test-phone","password":"synthetic-password"})
                );
                send_json(
                    socket,
                    event("instance-a", 1, "ahatype.changed", account.clone()),
                )
                .await;
                send_json(
                    socket,
                    json!({"jsonrpc":"2.0","id":request["id"],"result":account}),
                )
                .await;
            },
            async move |client, view| {
                let result = client
                    .voice(
                        view.generation,
                        "ahatype.control",
                        json!({"action":"login","phone":"test-phone","password":"synthetic-password"}),
                    )
                    .await
                    .unwrap();
                assert_eq!(result, expected);
                let state = until(&client, |v| {
                    v.inspection
                        .as_ref()
                        .is_some_and(|i| i.snapshot.ahatype.is_some())
                })
                .await;
                assert_eq!(state.inspection.unwrap().snapshot.ahatype, Some(expected));
                assert!(
                    client
                        .voice(view.generation, "ahatype.unrestricted", json!({}))
                        .await
                        .is_err()
                );
            },
        ).await;
    }

    {
        let account = json!({"revision":1,"enabled":true,"loggedIn":true,"busy":false,"membership":"valid","profile":{"phone":"test-phone","rechargePricesFen":{"monthly":123}},"error":null,"loginPhone":"test-phone","notice":"orderCreated","features":["payments","coupons","switchAccount"],"order":{"plan":"monthly","amountFen":123,"outTradeNo":"order-test","paymentUrl":"weixin://wxpay/bizpayurl?pr=test","qrSvg":"<svg/>","status":"pending","polling":true}});
        let expected = account.clone();
        let (tx, rx) = tokio::sync::oneshot::channel();
        with_session(
            async move |socket| {
                let request = receive(socket).await;
                assert_eq!(request["method"], "ahatype.control");
                assert_eq!(
                    request["params"],
                    json!({"action":"createOrder","plan":"monthly"})
                );
                send_json(
                    socket,
                    event("instance-a", 1, "ahatype.changed", account.clone()),
                )
                .await;
                send_json(
                    socket,
                    json!({"jsonrpc":"2.0","id":request["id"],"result":account}),
                )
                .await;
                rx.await.unwrap();
                let mut paid = account;
                paid["revision"] = json!(2);
                paid["order"] = Value::Null;
                paid["notice"] = json!("paymentPaid");
                paid["profile"]["limitMonthly"] = json!(50000);
                send_json(socket, event("instance-a", 2, "ahatype.changed", paid)).await;
            },
            async move |client, view| {
                let result = client
                    .voice(
                        view.generation,
                        "ahatype.control",
                        json!({"action":"createOrder","plan":"monthly"}),
                    )
                    .await
                    .unwrap();
                assert_eq!(result, expected);
                tx.send(()).unwrap();
                let view = until(&client, |v| {
                    v.inspection
                        .as_ref()
                        .and_then(|i| i.snapshot.ahatype.as_ref())
                        .is_some_and(|a| a["notice"] == "paymentPaid")
                })
                .await;
                let paid = view.inspection.unwrap().snapshot.ahatype.unwrap();
                assert!(paid["order"].is_null());
                assert_eq!(paid["profile"]["limitMonthly"], 50000);
                assert_eq!(paid["features"], expected["features"]);
            },
        )
        .await;
    }
}

#[tokio::test]
async fn first_use_routes_and_initialization_recovery() {
    {
        let route = json!({"settings":{"preset":"custom","policy":{"shortPressAhaType":false,"longPressAhaType":false,"longPressThresholdMs":600}},"action":{"type":"shortcut","modifiers":[],"keyCode":109}});
        let proposal = json!({"deviceId":"x1-test","connectionId":"connection-a","baseToken":"base-a","modes":(0..4).map(|mode| json!({"mode":mode,"route":route,"saved":route,"legacyVoiceState":3})).collect::<Vec<_>>()});
        let expected = proposal.clone();
        with_session(
            async move |socket| {
                let prepare = receive(socket).await;
                assert_eq!(prepare["method"], "voice.setup");
                assert_eq!(
                    prepare["params"],
                    json!({"action":"prepare","deviceId":"x1-test"})
                );
                send_json(
                    socket,
                    json!({"jsonrpc":"2.0","id":prepare["id"],"result":expected}),
                )
                .await;
                let apply = receive(socket).await;
                assert_eq!(apply["method"], "voice.setup");
                assert_eq!(
                    apply["params"],
                    json!({"action":"apply","baseline":expected})
                );
                let voice = json!({"preferences":{"enabled":false},"routes":{"x1-test":{"0":expected["modes"][0]["route"]}}});
                send_json(
                    socket,
                    event("instance-a", 1, "voice.changed", voice.clone()),
                )
                .await;
                send_json(
                    socket,
                    json!({"jsonrpc":"2.0","id":apply["id"],"result":voice}),
                )
                .await;
                let activate = receive(socket).await;
                assert_eq!(activate["method"], "voice.setup");
                assert_eq!(
                    activate["params"],
                    json!({"action":"activate","baseline":expected,"inputDeviceId":"hid-exact","autoInsert":false})
                );
                let mut enabled = voice.clone();
                enabled["preferences"] = json!({"enabled":true,"deviceId":"x1-test","inputDeviceId":"hid-exact","autoInsert":false});
                send_json(
                    socket,
                    event("instance-a", 2, "voice.changed", enabled.clone()),
                )
                .await;
                send_json(
                    socket,
                    json!({"jsonrpc":"2.0","id":activate["id"],"result":enabled}),
                )
                .await;
            },
            async move |client, view| {
                let plan = client
                    .voice(
                        view.generation,
                        "voice.setup",
                        json!({"action":"prepare","deviceId":"x1-test"}),
                    )
                    .await
                    .unwrap();
                assert_eq!(plan, proposal);
                assert!(
                    client
                        .voice(
                            view.generation + 1,
                            "voice.setup",
                            json!({"action":"apply","baseline":plan})
                        )
                        .await
                        .is_err()
                );
                let saved = client
                    .voice(
                        view.generation,
                        "voice.setup",
                        json!({"action":"apply","baseline":plan}),
                    )
                    .await
                    .unwrap();
                assert_eq!(
                    saved["routes"]["x1-test"]["0"]["settings"]["preset"],
                    "custom"
                );
                assert_eq!(saved["preferences"]["enabled"], false);
                let live = until(&client, |v| {
                    v.inspection
                        .as_ref()
                        .is_some_and(|i| i.snapshot.voice.is_some())
                })
                .await;
                assert_eq!(live.inspection.unwrap().snapshot.voice.unwrap(), saved);
                let enabled = client.voice(view.generation, "voice.setup", json!({"action":"activate","baseline":plan,"inputDeviceId":"hid-exact","autoInsert":false})).await.unwrap();
                assert_eq!(enabled["preferences"]["inputDeviceId"], "hid-exact");
                let confirmed = until(&client, |v| {
                    v.inspection.as_ref().is_some_and(|i| {
                        i.snapshot
                            .voice
                            .as_ref()
                            .is_some_and(|voice| voice["preferences"]["enabled"] == true)
                    })
                })
                .await;
                assert_eq!(
                    confirmed.inspection.unwrap().snapshot.voice.unwrap(),
                    enabled
                );
            },
        ).await;
    }

    voice_initialization_bridge_preserves_plan_recovery_and_journal_receipts().await;
}

async fn voice_initialization_bridge_preserves_plan_recovery_and_journal_receipts() {
    let modes = (0..4).map(|mode| json!({"mode":mode,"action":{"type":"consumer","usage":207},"record":vec![0;102]})).collect::<Vec<_>>();
    let proposal = json!({"deviceId":"keyboard-a","connectionId":"connection-a","baseline":{"restore":{"handled":false,"state":"storageUnavailable","attempt":0},"voiceState":2,"modes":modes}});
    let expected = proposal.clone();
    with_session(
        async move |socket| {
            let prepare = receive(socket).await;
            assert_eq!(prepare["method"], "voice.initialize");
            assert_eq!(
                prepare["params"],
                json!({"action":"prepare","deviceId":"keyboard-a"})
            );
            send_json(
                socket,
                json!({"jsonrpc":"2.0","id":prepare["id"],"result":expected}),
            )
            .await;
            let request = receive(socket).await;
            assert_eq!(
                request["params"]["request"]["baseline"],
                expected["baseline"]
            );
            assert_eq!(request["params"]["request"]["confirmed"], true);
            let mut operation = json!({"operationId":"initialize-a","deviceId":"keyboard-a","status":"failed","progress":0.9,"effect":"unknown","errorCode":"VOICE_INITIALIZATION_UNCONFIRMED","voiceInitialization":{"modes":modes,"verifiedConnectionId":null,"recovered":false}});
            send_json(
                socket,
                event("instance-a", 1, "operation.changed", operation.clone()),
            )
            .await;
            send_json(
                socket,
                json!({"jsonrpc":"2.0","id":request["id"],"result":operation}),
            )
            .await;
            let verify = receive(socket).await;
            assert_eq!(
                verify["params"],
                json!({"action":"verify","operationId":"initialize-a","connectionId":"connection-b"})
            );
            operation["status"] = json!("completed");
            operation["progress"] = json!(1);
            operation["effect"] = json!("complete");
            operation["errorCode"] = Value::Null;
            operation["voiceInitialization"]["verifiedConnectionId"] = json!("connection-b");
            operation["voiceInitialization"]["recovered"] = json!(true);
            send_json(
                socket,
                event("instance-a", 2, "operation.changed", operation.clone()),
            )
            .await;
            send_json(
                socket,
                json!({"jsonrpc":"2.0","id":verify["id"],"result":operation}),
            )
            .await;
        },
        async move |client, view| {
            let plan = client
                .voice(
                    view.generation,
                    "voice.initialize",
                    json!({"action":"prepare","deviceId":"keyboard-a"}),
                )
                .await
                .unwrap();
            assert_eq!(plan, proposal);
            let mut request = proposal.clone();
            request["operationId"] = json!("initialize-a");
            request["confirmed"] = json!(true);
            assert!(
                client
                    .voice(
                        view.generation + 1,
                        "voice.initialize",
                        json!({"action":"initialize","request":request})
                    )
                    .await
                    .is_err()
            );
            client
                .voice(
                    view.generation,
                    "voice.initialize",
                    json!({"action":"initialize","request":request}),
                )
                .await
                .unwrap();
            let failed = until(&client, |v| {
                v.inspection
                    .as_ref()
                    .is_some_and(|i| i.snapshot.operations.iter().any(|o| o.status == "failed"))
            })
            .await;
            assert!(
                failed.inspection.unwrap().snapshot.operations[0]
                    .voice_initialization
                    .is_some()
            );
            client
                .voice(
                    view.generation,
                    "voice.initialize",
                    json!({"action":"verify","operationId":"initialize-a","connectionId":"connection-b"}),
                )
                .await
                .unwrap();
            let recovered = until(&client, |v| {
                v.inspection.as_ref().is_some_and(|i| {
                    i.snapshot
                        .operations
                        .iter()
                        .any(|o| o.status == "completed")
                })
            })
            .await;
            assert_eq!(
                recovered.inspection.unwrap().snapshot.operations[0]
                    .voice_initialization
                    .as_ref()
                    .unwrap()["verifiedConnectionId"],
                "connection-b"
            );
        },
    ).await;
}
