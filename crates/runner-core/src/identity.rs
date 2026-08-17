use std::fs;
use std::path::{Path, PathBuf};

use ed25519_dalek::SigningKey;
use runner_protocol::{
    generate_signing_key, now_rfc3339, public_key_hex, seed_hex, signing_key_from_hex,
    DeviceMetadata, RunnerIdentityCredential, RunnerKind, RunnerStatus, RUNNER_VERSION,
};
use serde::{Deserialize, Serialize};

use crate::error::{CoreError, Result};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredIdentity {
    pub runner_id: String,
    pub owner_id: String,
    pub kind: RunnerKind,
    pub public_key_hex: String,
    pub issued_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<String>,
    pub status: RunnerStatus,
}

pub struct Identity {
    pub stored: StoredIdentity,
    signing_key: SigningKey,
}

impl Identity {
    pub fn generate_local(kind: RunnerKind, owner_id: impl Into<String>) -> Self {
        let key = generate_signing_key();
        let runner_id = runner_protocol::new_uuid_v4();
        Self {
            stored: StoredIdentity {
                runner_id,
                owner_id: owner_id.into(),
                kind,
                public_key_hex: public_key_hex(&key),
                issued_at: now_rfc3339(),
                expires_at: None,
                status: RunnerStatus::Pairing,
            },
            signing_key: key,
        }
    }

    pub fn from_credential(
        credential: RunnerIdentityCredential,
        signing_key: SigningKey,
    ) -> Result<Self> {
        if public_key_hex(&signing_key) != credential.public_key_hex {
            return Err(CoreError::InvalidSignature);
        }
        Ok(Self {
            stored: StoredIdentity {
                runner_id: credential.runner_id,
                owner_id: credential.owner_id,
                kind: credential.kind,
                public_key_hex: credential.public_key_hex,
                issued_at: credential.issued_at,
                expires_at: credential.expires_at,
                status: credential.status,
            },
            signing_key,
        })
    }

    pub fn signing_key(&self) -> &SigningKey {
        &self.signing_key
    }

    pub fn public_key_hex(&self) -> &str {
        &self.stored.public_key_hex
    }

    pub fn device_metadata() -> DeviceMetadata {
        DeviceMetadata {
            os: std::env::consts::OS.to_string(),
            arch: std::env::consts::ARCH.to_string(),
            runner_version: RUNNER_VERSION.to_string(),
        }
    }

    pub fn save(&self, home: &Path) -> Result<()> {
        fs::create_dir_all(home).map_err(|e| CoreError::Io(e.to_string()))?;
        let identity_path = home.join("identity.json");
        let key_path = key_file(home);
        let json =
            serde_json::to_string_pretty(&self.stored).map_err(|e| CoreError::Io(e.to_string()))?;
        fs::write(&identity_path, json).map_err(|e| CoreError::Io(e.to_string()))?;
        fs::write(&key_path, seed_hex(&self.signing_key))
            .map_err(|e| CoreError::Io(e.to_string()))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&key_path, fs::Permissions::from_mode(0o600));
            let _ = fs::set_permissions(&identity_path, fs::Permissions::from_mode(0o600));
        }
        Ok(())
    }

    pub fn load(home: &Path) -> Result<Self> {
        let stored: StoredIdentity = serde_json::from_slice(
            &fs::read(home.join("identity.json")).map_err(|e| CoreError::Io(e.to_string()))?,
        )
        .map_err(|e| CoreError::Io(e.to_string()))?;
        let seed = fs::read_to_string(key_file(home)).map_err(|e| CoreError::Io(e.to_string()))?;
        let signing_key = signing_key_from_hex(seed.trim())?;
        if public_key_hex(&signing_key) != stored.public_key_hex {
            return Err(CoreError::InvalidSignature);
        }
        Ok(Self {
            stored,
            signing_key,
        })
    }
}

fn key_file(home: &Path) -> PathBuf {
    home.join("runner.ed25519")
}
