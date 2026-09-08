use serde::{Deserialize, Serialize};

use crate::crypto::{digest_payload, hash_lease_token, new_uuid_v4, random_hex};
use crate::error::{ProtocolError, Result};
use crate::forbidden::assert_outbound_safe;
use crate::time::{add_seconds_rfc3339, now_rfc3339, now_unix};

pub const DEFAULT_CLAIM_WINDOW_SECS: u64 = 300;
pub const DEFAULT_CHECKPOINT_INTERVAL_SECS: u64 = 30 * 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RunnerKind {
    Personal,
    Project,
}

/// Runner availability / connection status reported to the platform.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RunnerStatus {
    Pairing,
    Online,
    Busy,
    Degraded,
    Offline,
    Revoked,
    UpdateRequired,
}

impl RunnerStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pairing => "PAIRING",
            Self::Online => "ONLINE",
            Self::Busy => "BUSY",
            Self::Degraded => "DEGRADED",
            Self::Offline => "OFFLINE",
            Self::Revoked => "REVOKED",
            Self::UpdateRequired => "UPDATE_REQUIRED",
        }
    }

    pub fn can_claim_lease(self) -> bool {
        matches!(self, Self::Online | Self::Degraded)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LocalIdentityState {
    Unpaired,
    Pairing,
    Paired,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PledgeStatus {
    Draft,
    Offered,
    Accepted,
    Rejected,
    Revoked,
    Expired,
    Invalidated,
    Leased,
    Running,
    Completed,
    Failed,
    Blocked,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RunStatus {
    Queued,
    Leased,
    Starting,
    Running,
    Paused,
    BlockedProviderLimit,
    BlockedPolicy,
    BlockedInput,
    Completed,
    Failed,
    Cancelled,
    TimedOut,
    Lost,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum RunPhase {
    LeaseReceived,
    Validating,
    PreparingWorkspace,
    Running,
    Checkpointing,
    PushingResult,
    WaitingReview,
    Cancelling,
    Completed,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum NetworkPolicyMode {
    NoNetwork,
    DependencyRegistriesOnly,
    AllowlistedDomains,
    UnrestrictedWithManualConfirmation,
}

impl NetworkPolicyMode {
    pub fn as_sandbox_mode(self) -> NetworkMode {
        match self {
            Self::NoNetwork => NetworkMode::None,
            Self::DependencyRegistriesOnly | Self::AllowlistedDomains => NetworkMode::Restricted,
            Self::UnrestrictedWithManualConfirmation => NetworkMode::Full,
        }
    }
}

/// Sandbox / pledge network mode used by the local runner.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum NetworkMode {
    None,
    Restricted,
    Full,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FilesystemMode {
    ReadOnly,
    WorkspaceWrite,
    SelectedPathsWrite,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CommandCategory {
    SafeRead,
    BuildTest,
    DependencyInstall,
    GitWrite,
    ExternalNetwork,
    SystemModification,
    Destructive,
}

impl CommandCategory {
    pub fn denied_in_v1(self) -> bool {
        matches!(self, Self::SystemModification | Self::Destructive)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SecretPurpose {
    GitWrite,
    Registry,
    Preview,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretRef {
    pub id: String,
    pub purpose: SecretPurpose,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryIdentity {
    pub host: String,
    pub owner: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub installation_id: Option<String>,
}

impl RepositoryIdentity {
    pub fn slug(&self) -> String {
        format!("{}/{}", self.owner, self.name)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilitySelection {
    pub adapter: String,
    pub model_label: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PledgePermissions {
    pub workspace_write: bool,
    pub network_mode: NetworkMode,
    pub deploy_allowed: bool,
    pub production_secrets_allowed: bool,
    pub auto_merge: bool,
    pub required_approvals: Vec<String>,
}

impl Default for PledgePermissions {
    fn default() -> Self {
        Self {
            workspace_write: true,
            network_mode: NetworkMode::None,
            deploy_allowed: false,
            production_secrets_allowed: false,
            auto_merge: false,
            required_approvals: Vec::new(),
        }
    }
}

impl PledgePermissions {
    pub fn conservative() -> Self {
        Self::default()
    }

    pub fn validate(&self) -> Result<()> {
        if self.deploy_allowed {
            return Err(ProtocolError::Canonical(
                "deployment is not allowed in v1 pledges".into(),
            ));
        }
        if self.production_secrets_allowed {
            return Err(ProtocolError::Canonical(
                "production secrets are not allowed".into(),
            ));
        }
        if self.auto_merge {
            return Err(ProtocolError::Canonical("auto-merge is not allowed".into()));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PledgePayload {
    pub protocol_version: u32,
    pub pledge_id: String,
    pub runner_id: String,
    pub contributor_id: String,
    pub task_revision_id: String,
    pub task_revision_hash: String,
    pub capability: CapabilitySelection,
    pub max_wall_clock_seconds: u64,
    pub max_attempts: u32,
    pub checkpoint_interval_seconds: u64,
    pub auto_start: bool,
    pub permissions: PledgePermissions,
    pub expires_at: String,
    pub nonce: String,
}

impl PledgePayload {
    pub fn digest(&self) -> Result<String> {
        self.permissions.validate()?;
        digest_payload(self)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkPolicy {
    pub mode: NetworkPolicyMode,
    pub allowlisted_domains: Vec<String>,
}

impl NetworkPolicy {
    pub fn none() -> Self {
        Self {
            mode: NetworkPolicyMode::NoNetwork,
            allowlisted_domains: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandPolicy {
    pub allowed_categories: Vec<CommandCategory>,
}

impl CommandPolicy {
    pub fn default_v1() -> Self {
        Self {
            allowed_categories: vec![
                CommandCategory::SafeRead,
                CommandCategory::BuildTest,
                CommandCategory::DependencyInstall,
                CommandCategory::GitWrite,
            ],
        }
    }

    pub fn allows(&self, category: CommandCategory) -> bool {
        if category.denied_in_v1() {
            return false;
        }
        self.allowed_categories.contains(&category)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionManifest {
    pub protocol_version: u32,
    pub manifest_id: String,
    pub manifest_version: u32,
    pub task_id: String,
    pub task_revision_id: String,
    pub task_revision_hash: String,
    pub project_id: String,
    pub repository: RepositoryIdentity,
    pub base_sha: String,
    pub allowed_paths: Vec<String>,
    pub prohibited_paths: Vec<String>,
    pub required_tests: Vec<String>,
    pub command_policy: CommandPolicy,
    pub network_policy: NetworkPolicy,
    pub filesystem_mode: FilesystemMode,
    pub secret_refs: Vec<SecretRef>,
    pub max_wall_clock_seconds: u64,
    pub max_attempts: u32,
    pub checkpoint_interval_seconds: u64,
    pub expected_artifacts: Vec<String>,
    pub authorizing_user_id: String,
    pub accepted_pledge_id: String,
    pub created_at: String,
    pub deploy_allowed: bool,
    pub auto_merge: bool,
}

impl ExecutionManifest {
    pub fn digest(&self) -> Result<String> {
        digest_payload(self)
    }

    pub fn forbids_deploy_and_merge(&self) -> bool {
        !self.deploy_allowed && !self.auto_merge
    }
}

/// Persisted lease record. Contains only the token hash, never the raw token.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionLease {
    pub lease_id: String,
    pub runner_id: String,
    pub pledge_id: String,
    pub run_id: String,
    pub manifest_id: String,
    pub manifest_digest: String,
    pub token_hash: String,
    pub issued_at: String,
    pub claim_by: String,
    pub expires_at: String,
    pub revoked: bool,
    pub claimed: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub encrypted_secrets: Vec<EncryptedSecretBlob>,
}

/// Ciphertext-only secret material. No plaintext provider credentials.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncryptedSecretBlob {
    pub secret_ref_id: String,
    pub ciphertext_hex: String,
    pub nonce_hex: String,
    pub alg: String,
}

/// One-time lease token. Debug redacts the value. Never serialize into stored records.
#[derive(Clone, PartialEq, Eq)]
pub struct LeaseToken(String);

impl LeaseToken {
    pub fn generate() -> Self {
        Self(random_hex(32))
    }

    pub fn from_revealed(token: String) -> Self {
        Self(token)
    }

    pub fn hash(&self) -> String {
        hash_lease_token(&self.0)
    }

    pub fn reveal(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Debug for LeaseToken {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("LeaseToken([redacted])")
    }
}

impl serde::Serialize for LeaseToken {
    fn serialize<S: serde::Serializer>(
        &self,
        serializer: S,
    ) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.0)
    }
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeaseDelivery {
    pub lease: ExecutionLease,
    pub token: String,
    pub signed_manifest: crate::crypto::Signed<ExecutionManifest>,
}

impl std::fmt::Debug for LeaseDelivery {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LeaseDelivery")
            .field("lease", &self.lease)
            .field("token", &"[redacted]")
            .field("signed_manifest", &self.signed_manifest)
            .finish()
    }
}

impl LeaseDelivery {
    pub fn from_parts(
        lease: ExecutionLease,
        token: LeaseToken,
        signed_manifest: crate::crypto::Signed<ExecutionManifest>,
    ) -> Result<Self> {
        if lease.token_hash != token.hash() {
            return Err(ProtocolError::DigestMismatch);
        }
        let delivery = Self {
            lease,
            token: token.reveal().to_string(),
            signed_manifest,
        };
        delivery.assert_outbound_safe()?;
        Ok(delivery)
    }

    pub fn assert_outbound_safe(&self) -> Result<()> {
        assert_outbound_safe(&serde_json::to_value(self)?)
    }

    pub fn token(&self) -> LeaseToken {
        LeaseToken::from_revealed(self.token.clone())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeaseClaim {
    pub lease_id: String,
    pub runner_id: String,
    pub token_hash: String,
    pub manifest_digest: String,
    pub claimed_at: String,
    pub nonce: String,
}

impl LeaseClaim {
    pub fn new(lease: &ExecutionLease, token: &LeaseToken) -> Result<Self> {
        if lease.token_hash != token.hash() {
            return Err(ProtocolError::DigestMismatch);
        }
        Ok(Self {
            lease_id: lease.lease_id.clone(),
            runner_id: lease.runner_id.clone(),
            token_hash: token.hash(),
            manifest_digest: lease.manifest_digest.clone(),
            claimed_at: now_rfc3339(),
            nonce: new_uuid_v4(),
        })
    }
}

pub fn issue_lease(
    runner_id: impl Into<String>,
    pledge_id: impl Into<String>,
    run_id: impl Into<String>,
    signed_manifest: crate::crypto::Signed<ExecutionManifest>,
    claim_window_secs: u64,
) -> Result<(ExecutionLease, LeaseToken, LeaseDelivery)> {
    signed_manifest.verify()?;
    let manifest_digest = signed_manifest.payload.digest()?;
    if manifest_digest != signed_manifest.digest_sha256 {
        return Err(ProtocolError::DigestMismatch);
    }
    let token = LeaseToken::generate();
    let now = now_unix();
    let lease = ExecutionLease {
        lease_id: new_uuid_v4(),
        runner_id: runner_id.into(),
        pledge_id: pledge_id.into(),
        run_id: run_id.into(),
        manifest_id: signed_manifest.payload.manifest_id.clone(),
        manifest_digest,
        token_hash: token.hash(),
        issued_at: unix_now_rfc(),
        claim_by: add_seconds_rfc3339(now, claim_window_secs),
        expires_at: add_seconds_rfc3339(now, claim_window_secs),
        revoked: false,
        claimed: false,
        encrypted_secrets: Vec::new(),
    };
    let delivery = LeaseDelivery::from_parts(lease.clone(), token.clone(), signed_manifest)?;
    Ok((lease, token, delivery))
}

fn unix_now_rfc() -> String {
    now_rfc3339()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunnerIdentityCredential {
    pub runner_id: String,
    pub owner_id: String,
    pub kind: RunnerKind,
    pub public_key_hex: String,
    pub issued_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<String>,
    pub status: RunnerStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingCompleteRequest {
    pub code: String,
    pub public_key_hex: String,
    pub device: DeviceMetadata,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceMetadata {
    pub os: String,
    pub arch: String,
    pub runner_version: String,
}

/// Capability snapshot. Must not include usernames, home paths, env vars, tokens, or repo contents.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityReport {
    pub os: String,
    pub arch: String,
    pub runner_version: String,
    pub disk_class: String,
    pub memory_class: String,
    pub docker_available: bool,
    pub git_available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub git_version: Option<String>,
    pub github_cli_authenticated: bool,
    pub adapters: Vec<String>,
    pub model_labels: Vec<String>,
    pub schedules: Vec<String>,
    pub max_concurrency: u32,
    pub sandbox_modes: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_policy_summary: Option<String>,
}

impl CapabilityReport {
    pub fn assert_outbound_safe(&self) -> Result<()> {
        assert_outbound_safe(&serde_json::to_value(self)?)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventEnvelope<T = serde_json::Value> {
    pub protocol_version: u32,
    pub event_id: String,
    pub r#type: String,
    pub project_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runner_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sequence: Option<u64>,
    pub occurred_at: String,
    pub trace_id: String,
    pub payload: T,
}

impl<T: Serialize> EventEnvelope<T> {
    pub fn new(
        event_type: impl Into<String>,
        project_id: impl Into<String>,
        payload: T,
    ) -> Result<Self> {
        let envelope = Self {
            protocol_version: crate::crypto::PROTOCOL_VERSION,
            event_id: new_uuid_v4(),
            r#type: event_type.into(),
            project_id: project_id.into(),
            run_id: None,
            runner_id: None,
            sequence: None,
            occurred_at: now_rfc3339(),
            trace_id: new_uuid_v4(),
            payload,
        };
        assert_outbound_safe(&serde_json::to_value(&envelope)?)?;
        Ok(envelope)
    }

    pub fn with_run(
        mut self,
        run_id: impl Into<String>,
        runner_id: impl Into<String>,
        sequence: u64,
    ) -> Self {
        self.run_id = Some(run_id.into());
        self.runner_id = Some(runner_id.into());
        self.sequence = Some(sequence);
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchCreatedPayload {
    pub branch: String,
    pub base_sha: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitCreatedPayload {
    pub commit_sha: String,
    pub branch: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckResult {
    pub name: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftPrRef {
    pub number: u32,
    pub url: String,
    pub draft: bool,
    pub merged: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunCompletion {
    pub branch: String,
    pub commit_sha: String,
    pub checks: Vec<CheckResult>,
    pub draft_pr: DraftPrRef,
    pub merged: bool,
    pub deployed: bool,
}

impl RunCompletion {
    pub fn is_safe_default_result(&self) -> bool {
        self.draft_pr.draft && !self.draft_pr.merged && !self.merged && !self.deployed
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Checkpoint {
    pub checkpoint_id: String,
    pub run_id: String,
    pub phase: RunPhase,
    pub task_summary: String,
    pub files_changed: Vec<String>,
    pub git_status: String,
    pub test_status: String,
    pub blockers: Vec<String>,
    pub remaining_plan: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_commit: Option<String>,
    /// Resumable adapter session metadata. Must never contain provider credentials.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub adapter_resume_token: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderLimitPayload {
    pub summary: String,
    pub retryable: bool,
}

pub fn simulate_completion(run_id: &str, repository: &RepositoryIdentity) -> RunCompletion {
    let digest = crate::crypto::sha256_hex(format!("commit:{run_id}").as_bytes());
    let short = &run_id.replace('-', "");
    let short = if short.len() >= 8 { &short[..8] } else { short };
    let branch = format!("multiplayer/run-{short}");
    RunCompletion {
        branch: branch.clone(),
        commit_sha: digest.clone(),
        checks: vec![CheckResult {
            name: "simulate".into(),
            status: "passed".into(),
            summary: Some("deterministic simulated checks".into()),
        }],
        draft_pr: DraftPrRef {
            number: 1,
            url: format!(
                "https://github.com/{}/{}/pull/1",
                repository.owner, repository.name
            ),
            draft: true,
            merged: false,
        },
        merged: false,
        deployed: false,
    }
}
