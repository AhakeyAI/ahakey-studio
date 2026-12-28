//! The handshake and persistent session share the same Runtime JSON-RPC reply contract.
use serde_json::Value;

pub(crate) enum Reply {
    Result(Value),
    Rejected(String),
    Invalid,
}

impl Reply {
    /// The caller has matched the transport id. A malformed reply cannot establish
    /// whether Runtime executed the operation, so keep it distinct from a rejection.
    pub(crate) fn decode(mut frame: Value) -> Self {
        if frame["jsonrpc"] != "2.0" || frame.get("method").is_some() {
            return Self::Invalid;
        }
        match (frame.get("result"), frame.get("error")) {
            (Some(result), None) if result.is_object() => Self::Result(frame["result"].take()),
            (None, Some(error)) if error["code"].is_i64() && error["message"].is_string() => {
                // Surface only a bounded machine code, never the raw Runtime error text.
                let code = error["data"]["code"]
                    .as_str()
                    .filter(|code| {
                        (1..=64).contains(&code.len())
                            && code
                                .bytes()
                                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
                    })
                    .unwrap_or("RPC_FAILED");
                Self::Rejected(code.to_owned())
            }
            _ => Self::Invalid,
        }
    }
}
