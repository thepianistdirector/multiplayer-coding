use thiserror::Error;

#[derive(Debug, Error)]
pub enum ProtocolError {
    #[error("canonical JSON error: {0}")]
    Canonical(String),
    #[error("invalid hex: {0}")]
    Hex(#[from] hex::FromHexError),
    #[error("invalid key length")]
    InvalidKeyLength,
    #[error("invalid signature length")]
    InvalidSignatureLength,
    #[error("signature verification failed")]
    Signature,
    #[error("digest mismatch")]
    DigestMismatch,
    #[error("lease token must not be stored or logged")]
    RawLeaseTokenForbidden,
    #[error("outbound payload would include a forbidden credential field")]
    ForbiddenCredentialField,
    #[error("serde: {0}")]
    Serde(#[from] serde_json::Error),
}

pub type Result<T> = std::result::Result<T, ProtocolError>;
