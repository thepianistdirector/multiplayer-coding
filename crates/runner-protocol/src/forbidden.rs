use serde_json::Value;

use crate::error::{ProtocolError, Result};

/// Field names that must never appear on an outbound runner payload.
/// Lease delivery uses `token` for the opaque execution lease, not a provider credential.
const FORBIDDEN_KEYS: &[&str] = &[
    "chatgpt_cookie",
    "chatgpt_cookies",
    "codex_token",
    "codex_api_key",
    "ssh_key",
    "ssh_private_key",
    "ssh_agent",
    "github_token",
    "github_pat",
    "github_credentials",
    "github_password",
    "authorization_cookie",
    "session_cookie",
    "private_key_pem",
    "provider_token",
    "api_key",
    "password",
];

pub fn assert_outbound_safe(value: &Value) -> Result<()> {
    walk(value)
}

fn walk(value: &Value) -> Result<()> {
    match value {
        Value::Object(map) => {
            for (key, child) in map {
                let normalized = key.to_ascii_lowercase();
                if FORBIDDEN_KEYS.contains(&normalized.as_str()) {
                    return Err(ProtocolError::ForbiddenCredentialField);
                }
                walk(child)?;
            }
            Ok(())
        }
        Value::Array(items) => {
            for item in items {
                walk(item)?;
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rejects_provider_tokens() {
        let value = json!({"codex_token": "sk-secret"});
        assert!(assert_outbound_safe(&value).is_err());
    }

    #[test]
    fn allows_lease_token_field() {
        let value = json!({"token": "opaque-lease", "token_hash": "abc"});
        assert!(assert_outbound_safe(&value).is_ok());
    }
}
