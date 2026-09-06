use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use codex_adapter::{AdapterEvent, CodexAdapter, StartRequest};
use runner_protocol::{
    add_seconds_rfc3339, mock_platform_signing_key, new_uuid_v4, now_rfc3339, now_unix, sha256_hex,
    CapabilityReport, Checkpoint, EventEnvelope, ExecutionLease, ExecutionManifest, LeaseClaim,
    LeaseDelivery, PledgePayload, RunCompletion, RunPhase, RunStatus, RunnerKind, RunnerStatus,
    Signed, PROTOCOL_VERSION, RUNNER_VERSION,
};
use sandbox::SandboxPolicy;
use tokio::sync::mpsc;

use crate::error::{CoreError, Result};
use crate::identity::Identity;
use crate::persist::{append_event, PersistedState};
use crate::policy::RunnerPolicy;
use crate::state::StatusMachine;

#[derive(Debug, Clone)]
pub struct ActiveRun {
    pub run_id: String,
    pub lease_id: String,
    pub project_id: String,
    pub status: RunStatus,
    pub phase: RunPhase,
    pub started_at_unix: u64,
    pub max_wall_clock_seconds: u64,
    pub manifest_digest: String,
    pub cancel_requested: bool,
    pub last_checkpoint: Option<Checkpoint>,
    pub completion: Option<RunCompletion>,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusView {
    pub status: RunnerStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runner_id: Option<String>,
    pub paused: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_run: Option<ActiveRunView>,
    pub paired: bool,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveRunView {
    pub run_id: String,
    pub status: RunStatus,
    pub phase: RunPhase,
}

pub struct RunnerEngine {
    pub home: PathBuf,
    identity: Option<Identity>,
    machine: StatusMachine,
    pub paused: bool,
    pub policy: RunnerPolicy,
    pub current_run: Option<ActiveRun>,
    claimed_lease_ids: HashSet<String>,
    claimed_token_hashes: HashSet<String>,
    pub events: Vec<EventEnvelope>,
    sequence: u64,
    local_delivery: Option<LeaseDelivery>,
}

impl RunnerEngine {
    pub fn init(home: PathBuf, kind: RunnerKind) -> Result<Self> {
        fs::create_dir_all(&home).map_err(|e| CoreError::Io(e.to_string()))?;
        let policy = RunnerPolicy::conservative(kind);
        let state = PersistedState::new(policy.clone());
        state.save(&home)?;
        Ok(Self {
            home,
            identity: None,
            machine: StatusMachine::pairing(),
            paused: false,
            policy,
            current_run: None,
            claimed_lease_ids: HashSet::new(),
            claimed_token_hashes: HashSet::new(),
            events: Vec::new(),
            sequence: 0,
            local_delivery: None,
        })
    }

    pub fn load_or_init(home: PathBuf) -> Result<Self> {
        if home.join("state.json").exists() {
            let persisted = PersistedState::load(&home)?;
            let identity = Identity::load(&home).ok();
            Ok(Self {
                home,
                identity,
                machine: StatusMachine {
                    status: persisted.status,
                },
                paused: persisted.paused,
                policy: persisted.policy,
                current_run: None,
                claimed_lease_ids: persisted.claimed_lease_ids.into_iter().collect(),
                claimed_token_hashes: persisted.claimed_token_hashes.into_iter().collect(),
                events: Vec::new(),
                sequence: 0,
                local_delivery: None,
            })
        } else {
            Self::init(home, RunnerKind::Personal)
        }
    }

    pub fn save(&self) -> Result<()> {
        if let Some(identity) = &self.identity {
            identity.save(&self.home)?;
        }
        PersistedState {
            status: self.machine.status,
            paused: self.paused,
            current_run_id: self.current_run.as_ref().map(|r| r.run_id.clone()),
            claimed_lease_ids: self.claimed_lease_ids.iter().cloned().collect(),
            claimed_token_hashes: self.claimed_token_hashes.iter().cloned().collect(),
            policy: self.policy.clone(),
        }
        .save(&self.home)
    }

    pub fn status(&self) -> RunnerStatus {
        self.machine.status
    }

    pub fn identity(&self) -> Option<&Identity> {
        self.identity.as_ref()
    }

    pub fn view(&self) -> StatusView {
        StatusView {
            status: self.machine.status,
            runner_id: self.identity.as_ref().map(|i| i.stored.runner_id.clone()),
            paused: self.paused,
            current_run: self.current_run.as_ref().map(|r| ActiveRunView {
                run_id: r.run_id.clone(),
                status: r.status,
                phase: r.phase,
            }),
            paired: self.identity.is_some() && self.machine.status != RunnerStatus::Pairing,
        }
    }

    pub fn start_pairing(&mut self) -> Result<Identity> {
        if self.machine.status == RunnerStatus::Revoked {
            return Err(CoreError::Revoked);
        }
        if self.machine.status != RunnerStatus::Pairing {
            self.machine.transition(RunnerStatus::Pairing)?;
        }
        let identity = Identity::generate_local(self.policy.kind, "local-owner");
        self.identity = Some(identity);
        self.save()?;
        Ok(Identity::load(&self.home)?)
    }

    pub fn complete_pairing(&mut self, identity: Identity) -> Result<()> {
        if self.machine.status == RunnerStatus::Revoked {
            return Err(CoreError::Revoked);
        }
        self.identity = Some(identity);
        self.machine.transition(RunnerStatus::Online)?;
        self.save()?;
        Ok(())
    }

    pub fn pair_offline(&mut self) -> Result<String> {
        let mut identity = self.start_pairing()?;
        identity.stored.status = RunnerStatus::Online;
        let runner_id = identity.stored.runner_id.clone();
        self.complete_pairing(identity)?;
        Ok(runner_id)
    }

    pub fn go_online(&mut self) -> Result<()> {
        self.ensure_not_revoked()?;
        self.machine.transition(RunnerStatus::Online)
    }

    pub fn go_offline(&mut self) -> Result<()> {
        if self.machine.status == RunnerStatus::Revoked {
            return Ok(());
        }
        self.machine.transition(RunnerStatus::Offline)
    }

    pub fn revoke(&mut self) -> Result<()> {
        self.machine.transition(RunnerStatus::Revoked)?;
        self.paused = true;
        self.save()?;
        Ok(())
    }

    pub fn pause(&mut self) {
        self.paused = true;
        if let Some(run) = &mut self.current_run {
            if matches!(
                run.status,
                RunStatus::Running | RunStatus::Starting | RunStatus::Leased
            ) {
                run.status = RunStatus::Paused;
            }
        }
        let _ = self.save();
    }

    pub fn resume(&mut self) -> Result<()> {
        self.ensure_not_revoked()?;
        self.paused = false;
        self.save()?;
        Ok(())
    }

    pub fn kill(&mut self) -> Result<()> {
        if let Some(run) = &mut self.current_run {
            run.cancel_requested = true;
            run.status = RunStatus::Cancelled;
            run.phase = RunPhase::Cancelling;
        }
        self.paused = true;
        if self.machine.status == RunnerStatus::Busy {
            self.machine.transition(RunnerStatus::Online)?;
        }
        self.save()?;
        Ok(())
    }

    pub fn require_update(&mut self) -> Result<()> {
        self.machine.transition(RunnerStatus::UpdateRequired)?;
        self.save()?;
        Ok(())
    }

    pub fn sign_pledge(&self, mut payload: PledgePayload) -> Result<Signed<PledgePayload>> {
        let identity = self.identity.as_ref().ok_or(CoreError::NotPaired)?;
        self.ensure_can_accept_work()?;
        payload.runner_id = identity.stored.runner_id.clone();
        payload.protocol_version = PROTOCOL_VERSION;
        payload
            .permissions
            .validate()
            .map_err(|e| CoreError::PolicyDenied(e.to_string()))?;
        Ok(Signed::sign(payload, identity.signing_key())?)
    }

    pub fn claim_lease(&mut self, delivery: &LeaseDelivery) -> Result<Signed<LeaseClaim>> {
        self.ensure_not_revoked()?;
        let lease = &delivery.lease;
        if lease.run_id.is_empty()
            || !lease
                .run_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return Err(CoreError::PolicyDenied("invalid run identifier".into()));
        }
        if lease.claimed
            || self.claimed_lease_ids.contains(&lease.lease_id)
            || self.claimed_token_hashes.contains(&lease.token_hash)
        {
            return Err(CoreError::LeaseReplay);
        }
        self.ensure_can_accept_work()?;
        let identity = self.identity.as_ref().ok_or(CoreError::NotPaired)?;
        let signing_key = identity.signing_key().clone();
        if lease.runner_id != identity.stored.runner_id {
            return Err(CoreError::LeaseRunnerMismatch);
        }
        if lease.revoked {
            return Err(CoreError::LeaseRevoked);
        }
        let token = delivery.token();
        if token.hash() != lease.token_hash {
            return Err(CoreError::ManifestMismatch);
        }
        delivery.signed_manifest.verify()?;
        let digest = delivery.signed_manifest.payload.digest()?;
        if digest != lease.manifest_digest || digest != delivery.signed_manifest.digest_sha256 {
            return Err(CoreError::ManifestMismatch);
        }
        self.policy
            .validate_manifest(&delivery.signed_manifest.payload)?;
        let sandbox = SandboxPolicy::from_manifest(
            self.run_workspace(&lease.run_id),
            &delivery.signed_manifest.payload,
        )?;
        sandbox.assert_no_production_secrets()?;

        // External lease fields are not authenticated by the current protocol.
        // Only the exact locally issued simulation can cross this boundary.
        if self.local_delivery.as_ref() != Some(delivery) {
            return Err(CoreError::InvalidSignature);
        }
        // Locally issued timestamps have one fixed-width UTC representation.
        let now = now_rfc3339();
        if now >= lease.claim_by || now >= lease.expires_at {
            return Err(CoreError::LeaseExpired);
        }
        self.claimed_lease_ids.insert(lease.lease_id.clone());
        self.claimed_token_hashes.insert(lease.token_hash.clone());
        // Never persist the raw token; only hashes are stored.
        debug_assert!(!self.claimed_token_hashes.contains(token.reveal()));

        self.machine.transition(RunnerStatus::Busy)?;
        self.current_run = Some(ActiveRun {
            run_id: lease.run_id.clone(),
            lease_id: lease.lease_id.clone(),
            project_id: delivery.signed_manifest.payload.project_id.clone(),
            status: RunStatus::Leased,
            phase: RunPhase::LeaseReceived,
            started_at_unix: now_unix(),
            max_wall_clock_seconds: delivery.signed_manifest.payload.max_wall_clock_seconds,
            manifest_digest: digest,
            cancel_requested: false,
            last_checkpoint: None,
            completion: None,
        });
        self.emit(
            "lease_claimed",
            &delivery.signed_manifest.payload.project_id,
            serde_json::json!({
                "lease_id": lease.lease_id,
                "run_id": lease.run_id,
                "token_hash": lease.token_hash,
            }),
        )?;
        self.write_manifest(&delivery.signed_manifest.payload)?;
        self.save()?;
        let claim = LeaseClaim::new(lease, &token)?;
        Ok(Signed::sign(claim, &signing_key)?)
    }

    pub fn refuse_if_manifest_mismatch(
        &self,
        lease: &ExecutionLease,
        manifest: &ExecutionManifest,
    ) -> Result<()> {
        let digest = manifest.digest()?;
        if digest != lease.manifest_digest {
            return Err(CoreError::ManifestMismatch);
        }
        Ok(())
    }

    pub async fn execute(
        &mut self,
        delivery: &LeaseDelivery,
        adapter: &CodexAdapter,
        simulate: bool,
    ) -> Result<RunCompletion> {
        self.ensure_busy_run(&delivery.lease.run_id)?;
        if !simulate {
            return Err(CoreError::PolicyDenied(
                "external execution requires an authenticated lease transport and enforced sandbox"
                    .into(),
            ));
        }
        if self.local_delivery.as_ref() != Some(delivery) {
            return Err(CoreError::ManifestMismatch);
        }
        if now_rfc3339() >= delivery.lease.expires_at {
            return Err(CoreError::LeaseExpired);
        }
        if self.timed_out() {
            return self.fail_timeout();
        }
        self.set_phase(RunPhase::Validating, RunStatus::Starting)?;
        self.policy
            .validate_manifest(&delivery.signed_manifest.payload)?;

        self.set_phase(RunPhase::PreparingWorkspace, RunStatus::Starting)?;
        let workspace = self.prepare_workspace(&delivery.signed_manifest.payload)?;
        let sandbox =
            SandboxPolicy::from_manifest(workspace.clone(), &delivery.signed_manifest.payload)?;
        sandbox.validate_path(Path::new("."))?;

        self.set_phase(RunPhase::Running, RunStatus::Running)?;
        let request = StartRequest {
            manifest: delivery.signed_manifest.payload.clone(),
            workspace,
            simulate,
        };
        let session = adapter.start(&request);
        self.checkpoint("started adapter session")?;

        let (tx, mut rx) = mpsc::channel::<AdapterEvent>(32);
        let max = Duration::from_secs(
            delivery
                .signed_manifest
                .payload
                .max_wall_clock_seconds
                .max(1),
        );
        let result = tokio::time::timeout(max, adapter.execute(&session, &request, tx)).await;
        while let Ok(event) = rx.try_recv() {
            self.emit(
                &event.kind,
                &delivery.signed_manifest.payload.project_id,
                serde_json::json!({ "summary": event.summary }),
            )?;
        }

        let completion = match result {
            Err(_) => return self.fail_timeout(),
            Ok(Err(codex_adapter::AdapterError::ProviderLimit(summary))) => {
                return self.fail_provider_limit(&summary);
            }
            Ok(Err(codex_adapter::AdapterError::Cancelled)) => {
                return self.fail_cancelled();
            }
            Ok(Err(err)) => {
                self.fail_run(RunStatus::Failed, RunPhase::Failed)?;
                return Err(CoreError::from_adapter(err));
            }
            Ok(Ok(completion)) => completion,
        };

        if !completion.is_safe_default_result() {
            self.fail_run(RunStatus::Failed, RunPhase::Failed)?;
            return Err(CoreError::PolicyDenied(
                "completion attempted merge or deploy".into(),
            ));
        }

        self.set_phase(RunPhase::PushingResult, RunStatus::Running)?;
        self.emit(
            "branch_created",
            &delivery.signed_manifest.payload.project_id,
            serde_json::json!({ "branch": completion.branch }),
        )?;
        self.emit(
            "commit_created",
            &delivery.signed_manifest.payload.project_id,
            serde_json::json!({ "commit_sha": completion.commit_sha }),
        )?;
        self.emit(
            "checks_published",
            &delivery.signed_manifest.payload.project_id,
            serde_json::json!({ "checks": completion.checks }),
        )?;
        self.emit(
            "draft_pr_created",
            &delivery.signed_manifest.payload.project_id,
            serde_json::json!({
                "url": completion.draft_pr.url,
                "draft": true,
                "merged": false,
                "deployed": false
            }),
        )?;

        self.set_phase(RunPhase::WaitingReview, RunStatus::Completed)?;
        if let Some(run) = &mut self.current_run {
            run.completion = Some(completion.clone());
            run.phase = RunPhase::Completed;
        }
        self.emit(
            "completed",
            &delivery.signed_manifest.payload.project_id,
            serde_json::to_value(&completion).unwrap_or_else(|_| serde_json::json!({})),
        )?;
        self.machine.transition(RunnerStatus::Online)?;
        self.save()?;
        Ok(completion)
    }

    pub async fn run_simulated(&mut self) -> Result<RunCompletion> {
        if self.identity.is_none() {
            self.pair_offline()?;
        }
        let delivery = self.issue_local_simulated_lease()?;
        self.claim_lease(&delivery)?;
        self.execute(&delivery, &CodexAdapter::simulated(), true)
            .await
    }

    pub fn issue_local_simulated_lease(&mut self) -> Result<LeaseDelivery> {
        let identity = self.identity.as_ref().ok_or(CoreError::NotPaired)?;
        let manifest = sample_manifest(&identity.stored.runner_id);
        let signed = Signed::sign(manifest, &mock_platform_signing_key())?;
        let (_, _, delivery) = runner_protocol::issue_lease(
            identity.stored.runner_id.clone(),
            signed.payload.accepted_pledge_id.clone(),
            new_uuid_v4(),
            signed,
            300,
        )?;
        self.local_delivery = Some(delivery.clone());
        Ok(delivery)
    }

    pub fn checkpoint(&mut self, summary: &str) -> Result<Checkpoint> {
        let run = self.current_run.as_ref().ok_or(CoreError::NotPaired)?;
        let checkpoint = Checkpoint {
            checkpoint_id: new_uuid_v4(),
            run_id: run.run_id.clone(),
            phase: run.phase,
            task_summary: summary.to_string(),
            files_changed: Vec::new(),
            git_status: "isolated worktree".into(),
            test_status: "pending".into(),
            blockers: Vec::new(),
            remaining_plan: "continue".into(),
            local_commit: None,
            adapter_resume_token: Some(format!("run:{}", run.run_id)),
            created_at: now_rfc3339(),
        };
        if let Some(run) = &mut self.current_run {
            run.last_checkpoint = Some(checkpoint.clone());
            run.phase = RunPhase::Checkpointing;
        }
        self.emit(
            "checkpoint",
            self.current_run
                .as_ref()
                .map(|r| r.project_id.clone())
                .unwrap_or_default(),
            serde_json::to_value(&checkpoint).unwrap_or_else(|_| serde_json::json!({})),
        )?;
        if let Some(run) = &mut self.current_run {
            if run.status == RunStatus::Running {
                run.phase = RunPhase::Running;
            }
        }
        Ok(checkpoint)
    }

    pub fn capability_report(&self, adapter: &CodexAdapter) -> Result<CapabilityReport> {
        let (memory_class, disk_class) = resource_classes();
        let git = codex_adapter::find_on_path("git");
        let docker = codex_adapter::find_on_path("docker").is_some();
        let gh = github_cli_authenticated();
        let mut adapters = vec!["simulate".to_string()];
        if adapter.is_available() {
            adapters.insert(0, "codex".into());
        }
        let report = CapabilityReport {
            os: std::env::consts::OS.to_string(),
            arch: std::env::consts::ARCH.to_string(),
            runner_version: RUNNER_VERSION.to_string(),
            disk_class,
            memory_class,
            docker_available: docker,
            git_available: git.is_some(),
            git_version: git_version(),
            github_cli_authenticated: gh,
            adapters,
            model_labels: vec!["codex-local".into(), "simulate".into()],
            schedules: Vec::new(),
            max_concurrency: self.policy.max_concurrent_jobs,
            sandbox_modes: vec![
                "NO_NETWORK".into(),
                "DEPENDENCY_REGISTRIES_ONLY".into(),
                "WORKSPACE_WRITE".into(),
            ],
            project_policy_summary: Some(
                "conservative default; no deploy; no production secrets".into(),
            ),
        };
        report.assert_outbound_safe()?;
        Ok(report)
    }

    fn ensure_not_revoked(&self) -> Result<()> {
        if self.machine.status == RunnerStatus::Revoked {
            Err(CoreError::Revoked)
        } else {
            Ok(())
        }
    }

    fn ensure_can_accept_work(&self) -> Result<()> {
        self.ensure_not_revoked()?;
        if self.paused {
            return Err(CoreError::Paused);
        }
        match self.machine.status {
            RunnerStatus::UpdateRequired => Err(CoreError::UpdateRequired),
            RunnerStatus::Offline => Err(CoreError::Offline),
            RunnerStatus::Pairing => Err(CoreError::NotPaired),
            RunnerStatus::Revoked => Err(CoreError::Revoked),
            RunnerStatus::Busy => Err(CoreError::PolicyDenied("runner is busy".into())),
            RunnerStatus::Online | RunnerStatus::Degraded => Ok(()),
        }
    }

    fn ensure_busy_run(&self, run_id: &str) -> Result<()> {
        self.ensure_not_revoked()?;
        if self.paused {
            return Err(CoreError::Paused);
        }
        let run = self.current_run.as_ref().ok_or(CoreError::NotPaired)?;
        if self.machine.status != RunnerStatus::Busy
            || run.cancel_requested
            || run.completion.is_some()
            || run.status != RunStatus::Leased
        {
            return Err(CoreError::PolicyDenied(
                "run is not awaiting execution".into(),
            ));
        }
        if run.run_id != run_id {
            return Err(CoreError::LeaseRunnerMismatch);
        }
        Ok(())
    }

    fn timed_out(&self) -> bool {
        self.current_run
            .as_ref()
            .map(|run| now_unix().saturating_sub(run.started_at_unix) >= run.max_wall_clock_seconds)
            .unwrap_or(false)
    }

    fn fail_timeout(&mut self) -> Result<RunCompletion> {
        self.fail_run(RunStatus::TimedOut, RunPhase::Failed)?;
        Err(CoreError::TimedOut)
    }

    pub fn fail_provider_limit_for_test(&mut self, summary: &str) -> Result<RunCompletion> {
        self.fail_provider_limit(summary)
    }

    fn fail_provider_limit(&mut self, summary: &str) -> Result<RunCompletion> {
        if let Some(run) = &mut self.current_run {
            run.status = RunStatus::BlockedProviderLimit;
            run.phase = RunPhase::Failed;
        }
        let project = self
            .current_run
            .as_ref()
            .map(|r| r.project_id.clone())
            .unwrap_or_default();
        let _ = self.emit(
            "provider_limit",
            project,
            serde_json::json!({ "summary": summary, "retryable": true }),
        );
        let _ = self.checkpoint("blocked on provider usage limit");
        self.machine.transition(RunnerStatus::Degraded)?;
        self.save()?;
        Err(CoreError::ProviderLimit)
    }

    fn fail_cancelled(&mut self) -> Result<RunCompletion> {
        self.fail_run(RunStatus::Cancelled, RunPhase::Cancelling)?;
        Err(CoreError::Cancelled)
    }

    fn fail_run(&mut self, status: RunStatus, phase: RunPhase) -> Result<()> {
        if let Some(run) = &mut self.current_run {
            run.status = status;
            run.phase = phase;
        }
        if self.machine.status == RunnerStatus::Busy {
            self.machine.transition(RunnerStatus::Online)?;
        }
        self.save()?;
        Ok(())
    }

    fn set_phase(&mut self, phase: RunPhase, status: RunStatus) -> Result<()> {
        let project = self
            .current_run
            .as_ref()
            .map(|r| r.project_id.clone())
            .unwrap_or_default();
        if let Some(run) = &mut self.current_run {
            run.phase = phase;
            run.status = status;
        }
        self.emit(
            "phase_changed",
            project,
            serde_json::json!({ "phase": phase, "status": status }),
        )
    }

    fn emit(
        &mut self,
        event_type: &str,
        project_id: impl Into<String>,
        payload: serde_json::Value,
    ) -> Result<()> {
        self.sequence += 1;
        let mut envelope = EventEnvelope::new(event_type, project_id, payload)?;
        if let Some(identity) = &self.identity {
            if let Some(run) = &self.current_run {
                envelope =
                    envelope.with_run(&run.run_id, &identity.stored.runner_id, self.sequence);
            }
        }
        append_event(&self.home, &envelope)?;
        self.events.push(envelope);
        Ok(())
    }

    fn run_workspace(&self, run_id: &str) -> PathBuf {
        self.home.join("runs").join(run_id).join("worktree")
    }

    fn write_manifest(&self, manifest: &ExecutionManifest) -> Result<()> {
        let dir = self.home.join("runs").join(&manifest.accepted_pledge_id);
        // Use run id if available
        let dir = self
            .current_run
            .as_ref()
            .map(|r| self.home.join("runs").join(&r.run_id).join("metadata"))
            .unwrap_or(dir);
        fs::create_dir_all(&dir).map_err(|e| CoreError::Io(e.to_string()))?;
        let path = dir.join("manifest.json");
        let json =
            serde_json::to_string_pretty(manifest).map_err(|e| CoreError::Io(e.to_string()))?;
        fs::write(&path, json).map_err(|e| CoreError::Io(e.to_string()))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o444));
        }
        Ok(())
    }

    fn prepare_workspace(&self, manifest: &ExecutionManifest) -> Result<PathBuf> {
        let run_id = self
            .current_run
            .as_ref()
            .map(|r| r.run_id.clone())
            .unwrap_or_else(new_uuid_v4);
        let workspace = self.run_workspace(&run_id);
        fs::create_dir_all(&workspace).map_err(|e| CoreError::Io(e.to_string()))?;
        let marker = workspace.join(".multiplayer-workspace");
        fs::write(
            marker,
            format!(
                "repository={}\nbase_sha={}\nmanifest={}\n",
                manifest.repository.slug(),
                manifest.base_sha,
                manifest.manifest_id
            ),
        )
        .map_err(|e| CoreError::Io(e.to_string()))?;
        Ok(workspace)
    }
}

pub fn sample_manifest(runner_id: &str) -> ExecutionManifest {
    let now = now_unix();
    ExecutionManifest {
        protocol_version: PROTOCOL_VERSION,
        manifest_id: new_uuid_v4(),
        manifest_version: 1,
        task_id: new_uuid_v4(),
        task_revision_id: new_uuid_v4(),
        task_revision_hash: sha256_hex(b"sample-task-revision"),
        project_id: new_uuid_v4(),
        repository: runner_protocol::RepositoryIdentity {
            host: "github.com".into(),
            owner: "multiplayer".into(),
            name: "demo".into(),
            installation_id: None,
        },
        base_sha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb".into(),
        allowed_paths: vec![".".into()],
        prohibited_paths: vec![".ssh".into(), ".env.production".into()],
        required_tests: vec!["simulate".into()],
        command_policy: runner_protocol::CommandPolicy::default_v1(),
        network_policy: runner_protocol::NetworkPolicy::none(),
        filesystem_mode: runner_protocol::FilesystemMode::WorkspaceWrite,
        secret_refs: Vec::new(),
        max_wall_clock_seconds: 3600,
        max_attempts: 1,
        checkpoint_interval_seconds: 1800,
        expected_artifacts: vec!["draft-pr".into()],
        authorizing_user_id: runner_id.to_string(),
        accepted_pledge_id: new_uuid_v4(),
        created_at: add_seconds_rfc3339(now, 0),
        deploy_allowed: false,
        auto_merge: false,
    }
}

fn resource_classes() -> (String, String) {
    let memory = read_memory_bytes()
        .map(|bytes| {
            if bytes < 8 * 1024 * 1024 * 1024 {
                "small"
            } else if bytes < 32 * 1024 * 1024 * 1024 {
                "medium"
            } else {
                "large"
            }
        })
        .unwrap_or("unspecified");
    (memory.into(), "unspecified".into())
}

fn read_memory_bytes() -> Option<u64> {
    #[cfg(target_os = "linux")]
    {
        let text = fs::read_to_string("/proc/meminfo").ok()?;
        for line in text.lines() {
            if let Some(rest) = line.strip_prefix("MemTotal:") {
                let kb: u64 = rest.split_whitespace().next()?.parse().ok()?;
                return Some(kb * 1024);
            }
        }
    }
    None
}

fn git_version() -> Option<String> {
    let output = std::process::Command::new("git")
        .arg("--version")
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8(output.stdout)
        .ok()
        .map(|s| s.trim().to_string())
}

fn github_cli_authenticated() -> bool {
    std::process::Command::new("gh")
        .args(["auth", "status"])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}
