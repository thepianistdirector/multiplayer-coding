use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use rand::rngs::OsRng;
use sha2::{Digest, Sha256};

use crate::canonical::canonicalize_bytes;
use crate::error::{ProtocolError, Result};
use crate::time::now_rfc3339;

/// RFC 8032 test-vector seed used as the local/dev mock platform signing key.
/// Never ship this as a production secret.
pub const MOCK_PLATFORM_SEED_HEX: &str =
    "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60";

pub const MOCK_PLATFORM_PUBLIC_KEY_HEX: &str =
    "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a";

pub const PROTOCOL_VERSION: u32 = 1;
pub const RUNNER_VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn sha256_bytes(data: &[u8]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hasher.finalize().into()
}

pub fn sha256_hex(data: &[u8]) -> String {
    hex::encode(sha256_bytes(data))
}

pub fn digest_payload<T: serde::Serialize>(value: &T) -> Result<String> {
    let canonical = canonicalize_bytes(value)?;
    Ok(sha256_hex(&canonical))
}

pub fn generate_signing_key() -> SigningKey {
    SigningKey::generate(&mut OsRng)
}

pub fn signing_key_from_hex(seed_hex: &str) -> Result<SigningKey> {
    let bytes = hex::decode(seed_hex.trim())?;
    let seed: [u8; 32] = bytes
        .try_into()
        .map_err(|_| ProtocolError::InvalidKeyLength)?;
    Ok(SigningKey::from_bytes(&seed))
}

pub fn verifying_key_from_hex(public_hex: &str) -> Result<VerifyingKey> {
    let bytes = hex::decode(public_hex.trim())?;
    let raw: [u8; 32] = bytes
        .try_into()
        .map_err(|_| ProtocolError::InvalidKeyLength)?;
    VerifyingKey::from_bytes(&raw).map_err(|_| ProtocolError::InvalidKeyLength)
}

pub fn public_key_hex(key: &SigningKey) -> String {
    hex::encode(key.verifying_key().to_bytes())
}

pub fn seed_hex(key: &SigningKey) -> String {
    hex::encode(key.to_bytes())
}

pub fn mock_platform_signing_key() -> SigningKey {
    signing_key_from_hex(MOCK_PLATFORM_SEED_HEX).expect("mock platform seed is valid")
}

pub fn sign_bytes(key: &SigningKey, message: &[u8]) -> String {
    hex::encode(key.sign(message).to_bytes())
}

pub fn verify_ed25519(public_key_hex: &str, message: &[u8], signature_hex: &str) -> Result<()> {
    let verifying = verifying_key_from_hex(public_key_hex)?;
    let sig_raw = hex::decode(signature_hex.trim())?;
    let sig_bytes: [u8; 64] = sig_raw
        .try_into()
        .map_err(|_| ProtocolError::InvalidSignatureLength)?;
    let signature = Signature::from_bytes(&sig_bytes);
    verifying
        .verify(message, &signature)
        .map_err(|_| ProtocolError::Signature)
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Signed<T> {
    pub payload: T,
    pub digest_sha256: String,
    pub signature_hex: String,
    pub public_key_hex: String,
    pub signed_at: String,
}

impl<T: serde::Serialize> Signed<T> {
    pub fn sign(payload: T, key: &SigningKey) -> Result<Self> {
        let canonical = canonicalize_bytes(&payload)?;
        let digest_sha256 = sha256_hex(&canonical);
        Ok(Self {
            payload,
            digest_sha256,
            signature_hex: sign_bytes(key, &canonical),
            public_key_hex: public_key_hex(key),
            signed_at: now_rfc3339(),
        })
    }

    pub fn verify(&self) -> Result<()> {
        let canonical = canonicalize_bytes(&self.payload)?;
        let digest = sha256_hex(&canonical);
        if digest != self.digest_sha256 {
            return Err(ProtocolError::DigestMismatch);
        }
        verify_ed25519(&self.public_key_hex, &canonical, &self.signature_hex)
    }

    pub fn verify_with(&self, public_key_hex: &str) -> Result<()> {
        if self.public_key_hex != public_key_hex {
            return Err(ProtocolError::Signature);
        }
        self.verify()
    }
}

/// Hash a pairing code for storage. The raw code is never persisted.
pub fn hash_pairing_code(code: &str) -> String {
    sha256_hex(format!("pairing:{code}").as_bytes())
}

/// Hash a one-time lease token for storage. The raw token is never persisted.
pub fn hash_lease_token(token: &str) -> String {
    sha256_hex(format!("lease:{token}").as_bytes())
}

/// Hash a runner session token for storage.
pub fn hash_runner_token(token: &str) -> String {
    sha256_hex(format!("runner:{token}").as_bytes())
}

pub fn random_hex(bytes: usize) -> String {
    use rand::RngCore;
    let mut buf = vec![0u8; bytes];
    OsRng.fill_bytes(&mut buf);
    hex::encode(buf)
}

pub fn new_uuid_v4() -> String {
    use rand::RngCore;
    let mut b = [0u8; 16];
    OsRng.fill_bytes(&mut b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mock_platform_key_matches_rfc8032_vector() {
        let key = mock_platform_signing_key();
        assert_eq!(public_key_hex(&key), MOCK_PLATFORM_PUBLIC_KEY_HEX);
        let sig = sign_bytes(&key, b"");
        verify_ed25519(MOCK_PLATFORM_PUBLIC_KEY_HEX, b"", &sig).unwrap();
        assert_eq!(
            sig,
            "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"
        );
    }

    #[test]
    fn signed_round_trip() {
        let key = generate_signing_key();
        let signed = Signed::sign("hello".to_string(), &key).unwrap();
        signed.verify().unwrap();
        let mut tampered = signed.clone();
        tampered.payload = "hello!".into();
        assert!(tampered.verify().is_err());
    }
}
