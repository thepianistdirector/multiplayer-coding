//! Signed runner protocol types.
//!
//! Outbound payloads never carry ChatGPT cookies, Codex tokens, SSH keys, or
//! GitHub credentials. Lease tokens are hashed before any store.

mod canonical;
mod crypto;
mod error;
mod forbidden;
mod time;
mod types;

pub use canonical::{canonicalize, canonicalize_bytes, canonicalize_value};
pub use crypto::{
    digest_payload, generate_signing_key, hash_lease_token, hash_pairing_code, hash_runner_token,
    mock_platform_signing_key, new_uuid_v4, public_key_hex, random_hex, seed_hex, sha256_bytes,
    sha256_hex, sign_bytes, signing_key_from_hex, verify_ed25519, verifying_key_from_hex, Signed,
    MOCK_PLATFORM_PUBLIC_KEY_HEX, MOCK_PLATFORM_SEED_HEX, PROTOCOL_VERSION, RUNNER_VERSION,
};
pub use error::{ProtocolError, Result};
pub use forbidden::assert_outbound_safe;
pub use time::{add_seconds_rfc3339, now_rfc3339, now_unix, unix_secs_to_rfc3339};
pub use types::*;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lease_records_store_hash_only() {
        let token = LeaseToken::generate();
        let hash = token.hash();
        assert_ne!(hash, token.reveal());
        let json = serde_json::to_string(&ExecutionLease {
            lease_id: new_uuid_v4(),
            runner_id: new_uuid_v4(),
            pledge_id: new_uuid_v4(),
            run_id: new_uuid_v4(),
            manifest_id: new_uuid_v4(),
            manifest_digest: sha256_hex(b"manifest"),
            token_hash: hash.clone(),
            issued_at: now_rfc3339(),
            claim_by: now_rfc3339(),
            expires_at: now_rfc3339(),
            revoked: false,
            claimed: false,
            encrypted_secrets: Vec::new(),
        })
        .unwrap();
        assert!(json.contains(&hash));
        assert!(!json.contains(token.reveal()));
        assert!(!json.contains("chatgpt"));
        assert!(!format!("{token:?}").contains(token.reveal()));
    }

    #[test]
    fn pairing_code_is_hashed() {
        let code = "ABCD2345";
        let hashed = hash_pairing_code(code);
        assert_eq!(hashed.len(), 64);
        assert_ne!(hashed, code);
    }
}
