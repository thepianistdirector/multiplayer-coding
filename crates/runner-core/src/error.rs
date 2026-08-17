use thiserror::Error;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("runner is revoked and cannot accept work")]
    Revoked,
    #[error("runner is paused")]
    Paused,
    #[error("runner must update before accepting work")]
    UpdateRequired,
    #[error("runner is offline")]
    Offline,
    #[error("runner is not paired")]
    NotPaired,
    #[error("invalid runner state transition {from} -> {to}")]
    InvalidState { from: String, to: String },
    #[error("lease already claimed")]
    LeaseReplay,
    #[error("lease expired or claim window closed")]
    LeaseExpired,
    #[error("lease is revoked")]
    LeaseRevoked,
    #[error("lease belongs to a different runner")]
    LeaseRunnerMismatch,
    #[error("manifest digest mismatch")]
    ManifestMismatch,
    #[error("task revision hash mismatch")]
    TaskHashMismatch,
    #[error("platform signature invalid")]
    InvalidSignature,
    #[error("policy denied: {0}")]
    PolicyDenied(String),
    #[error("run timed out")]
    TimedOut,
    #[error("provider usage limit")]
    ProviderLimit,
    #[error("run cancelled")]
    Cancelled,
    #[error("protocol: {0}")]
    Protocol(#[from] runner_protocol::ProtocolError),
    #[error("sandbox: {0}")]
    Sandbox(#[from] sandbox::SandboxError),
    #[error("adapter: {0}")]
    Adapter(String),
    #[error("io: {0}")]
    Io(String),
}

impl CoreError {
    pub fn from_adapter(err: codex_adapter::AdapterError) -> Self {
        match err {
            codex_adapter::AdapterError::ProviderLimit(_) => Self::ProviderLimit,
            codex_adapter::AdapterError::Cancelled => Self::Cancelled,
            other => Self::Adapter(other.to_string()),
        }
    }
}

pub type Result<T> = std::result::Result<T, CoreError>;
