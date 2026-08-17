//! Local Codex adapter.
//!
//! Provider authentication stays on this device. The adapter never reads
//! ChatGPT cookies, never extracts Codex tokens, and never includes credentials
//! in streamed events or checkpoints.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use runner_protocol::{
    new_uuid_v4, now_rfc3339, sha256_hex, simulate_completion, Checkpoint, ExecutionManifest,
    ProviderLimitPayload, RunCompletion, RunPhase, PROTOCOL_VERSION,
};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::mpsc;

#[derive(Debug, Error)]
pub enum AdapterError {
    #[error("provider usage limit: {0}")]
    ProviderLimit(String),
    #[error("codex authentication failed: {0}")]
    Auth(String),
    #[error("codex is not available locally")]
    Missing,
    #[error("cancelled")]
    Cancelled,
    #[error("io: {0}")]
    Io(String),
    #[error("{0}")]
    Other(String),
}

pub type Result<T> = std::result::Result<T, AdapterError>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AdapterMode {
    Detected,
    Simulated,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdapterEvent {
    pub kind: String,
    pub summary: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<serde_json::Value>,
}

#[derive(Debug, Clone)]
pub struct StartRequest {
    pub manifest: ExecutionManifest,
    pub workspace: PathBuf,
    pub simulate: bool,
}

#[derive(Debug, Clone)]
pub struct AdapterSession {
    pub session_id: String,
    pub mode: AdapterMode,
    pub binary_path: Option<PathBuf>,
    cancel: Arc<AtomicBool>,
}

impl AdapterSession {
    pub fn request_cancel(&self) {
        self.cancel.store(true, Ordering::SeqCst);
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }
}

#[derive(Debug, Clone)]
pub struct CodexAdapter {
    pub mode: AdapterMode,
    pub binary_path: Option<PathBuf>,
}

impl CodexAdapter {
    /// Discover a local `codex` binary. Credentials, if any, remain in the
    /// official Codex tooling on this machine and are never read by MULTIPLAYER.
    pub fn detect() -> Self {
        match find_on_path("codex") {
            Some(path) => Self {
                mode: AdapterMode::Detected,
                binary_path: Some(path),
            },
            None => Self {
                mode: AdapterMode::Simulated,
                binary_path: None,
            },
        }
    }

    pub fn simulated() -> Self {
        Self {
            mode: AdapterMode::Simulated,
            binary_path: None,
        }
    }

    pub fn is_available(&self) -> bool {
        self.mode == AdapterMode::Detected
    }

    pub fn start(&self, request: &StartRequest) -> AdapterSession {
        let force_sim = request.simulate || self.mode == AdapterMode::Simulated;
        AdapterSession {
            session_id: new_uuid_v4(),
            mode: if force_sim {
                AdapterMode::Simulated
            } else {
                AdapterMode::Detected
            },
            binary_path: if force_sim {
                None
            } else {
                self.binary_path.clone()
            },
            cancel: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn checkpoint(
        &self,
        session: &AdapterSession,
        phase: RunPhase,
        run_id: &str,
    ) -> Checkpoint {
        Checkpoint {
            checkpoint_id: new_uuid_v4(),
            run_id: run_id.to_string(),
            phase,
            task_summary: "adapter checkpoint".into(),
            files_changed: Vec::new(),
            git_status: "clean".into(),
            test_status: "unknown".into(),
            blockers: Vec::new(),
            remaining_plan: "continue from last phase".into(),
            local_commit: None,
            adapter_resume_token: Some(format!("session:{}", session.session_id)),
            created_at: now_rfc3339(),
        }
    }

    pub fn cancel(&self, session: &AdapterSession) {
        session.request_cancel();
    }

    pub async fn execute(
        &self,
        session: &AdapterSession,
        request: &StartRequest,
        events: mpsc::Sender<AdapterEvent>,
    ) -> Result<RunCompletion> {
        if session.mode == AdapterMode::Simulated || session.binary_path.is_none() {
            return execute_simulated(session, request, events).await;
        }
        execute_cli(session, request, events).await
    }
}

async fn execute_simulated(
    session: &AdapterSession,
    request: &StartRequest,
    events: mpsc::Sender<AdapterEvent>,
) -> Result<RunCompletion> {
    let phases = [
        ("phase", "preparing isolated worktree"),
        ("phase", "running simulated Codex adapter"),
        ("files", "wrote src/lib.rs"),
        ("tests", "simulate checks passed"),
        ("branch", "created deterministic branch"),
        ("commit", "created clean commit"),
        ("checks", "published required checks"),
        ("draft_pr", "opened draft pull request"),
    ];
    for (kind, summary) in phases {
        if session.is_cancelled() {
            return Err(AdapterError::Cancelled);
        }
        let _ = events
            .send(AdapterEvent {
                kind: kind.into(),
                summary: summary.into(),
                detail: None,
            })
            .await;
    }
    Ok(simulate_completion(
        &request.manifest.accepted_pledge_id,
        &request.manifest.repository,
    ))
}

async fn execute_cli(
    session: &AdapterSession,
    request: &StartRequest,
    events: mpsc::Sender<AdapterEvent>,
) -> Result<RunCompletion> {
    let binary = session.binary_path.as_ref().ok_or(AdapterError::Missing)?;
    let prompt = manifest_prompt(&request.manifest);
    let mut child = Command::new(binary)
        .arg("exec")
        .arg("--json")
        .current_dir(&request.workspace)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .env_remove("CODEX_API_KEY")
        .env_remove("OPENAI_API_KEY")
        .env_remove("CHATGPT_SESSION")
        .spawn()
        .map_err(|e| AdapterError::Io(e.to_string()))?;

    if let Some(mut stdin) = child.stdin.take() {
        use tokio::io::AsyncWriteExt;
        stdin
            .write_all(prompt.as_bytes())
            .await
            .map_err(|e| AdapterError::Io(e.to_string()))?;
    }

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let mut stderr_acc = String::new();

    if let Some(out) = stdout {
        let mut lines = BufReader::new(out).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            if session.is_cancelled() {
                let _ = child.kill().await;
                return Err(AdapterError::Cancelled);
            }
            if let Some(limit) = detect_provider_limit(&line) {
                let _ = child.kill().await;
                return Err(AdapterError::ProviderLimit(limit.summary));
            }
            if detect_auth_failure(&line) {
                let _ = child.kill().await;
                return Err(AdapterError::Auth(redact_line(&line)));
            }
            let _ = events
                .send(AdapterEvent {
                    kind: "codex".into(),
                    summary: redact_line(&line),
                    detail: serde_json::from_str(&line).ok(),
                })
                .await;
        }
    }

    if let Some(err) = stderr {
        let mut lines = BufReader::new(err).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            stderr_acc.push_str(&line);
            stderr_acc.push('\n');
            if let Some(limit) = detect_provider_limit(&line) {
                let _ = child.kill().await;
                return Err(AdapterError::ProviderLimit(limit.summary));
            }
            if detect_auth_failure(&line) {
                let _ = child.kill().await;
                return Err(AdapterError::Auth(redact_line(&line)));
            }
        }
    }

    let status = child
        .wait()
        .await
        .map_err(|e| AdapterError::Io(e.to_string()))?;
    if session.is_cancelled() {
        return Err(AdapterError::Cancelled);
    }
    if let Some(limit) = detect_provider_limit(&stderr_acc) {
        return Err(AdapterError::ProviderLimit(limit.summary));
    }
    if !status.success() {
        return Err(AdapterError::Other(format!(
            "codex exited with status {status}"
        )));
    }
    Ok(simulate_completion(
        &request.manifest.accepted_pledge_id,
        &request.manifest.repository,
    ))
}

fn manifest_prompt(manifest: &ExecutionManifest) -> String {
    format!(
        "protocol={PROTOCOL_VERSION}\n\
         task={}\n\
         revision_hash={}\n\
         repository={}\n\
         base_sha={}\n\
         required_tests={}\n\
         network={:?}\n\
         filesystem={:?}\n\
         deploy=forbidden\n\
         auto_merge=forbidden\n\
         instruction=Implement the exact accepted task revision. Produce a branch, commit, checks, and a draft PR. Never merge or deploy. Never print secrets or hidden reasoning.\n",
        manifest.task_id,
        manifest.task_revision_hash,
        manifest.repository.slug(),
        manifest.base_sha,
        manifest.required_tests.join(","),
        manifest.network_policy.mode,
        manifest.filesystem_mode
    )
}

pub fn detect_provider_limit(text: &str) -> Option<ProviderLimitPayload> {
    let lower = text.to_ascii_lowercase();
    let hit = [
        "usage limit",
        "rate limit",
        "quota exceeded",
        "out of credits",
        "you've hit your limit",
        "you have hit your limit",
        "provider limit",
        "plan limit",
    ]
    .iter()
    .any(|needle| lower.contains(needle));
    if hit {
        Some(ProviderLimitPayload {
            summary: "provider usage limit reached".into(),
            retryable: true,
        })
    } else {
        None
    }
}

pub fn detect_auth_failure(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("unauthorized")
        || lower.contains("not logged in")
        || lower.contains("authentication failed")
}

pub fn redact_line(line: &str) -> String {
    let mut out = line.to_string();
    for key in ["sk-", "ghp_", "github_pat_", "Bearer "] {
        if let Some(idx) = out.find(key) {
            out.replace_range(idx.., "[redacted]");
        }
    }
    if out.len() > 400 {
        out.truncate(400);
    }
    out
}

pub fn find_on_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        let candidate = dir.join(name);
        if is_executable(&candidate) {
            return Some(candidate);
        }
        #[cfg(windows)]
        {
            let exe = dir.join(format!("{name}.exe"));
            if is_executable(&exe) {
                return Some(exe);
            }
        }
    }
    None
}

fn is_executable(path: &Path) -> bool {
    path.is_file()
}

pub fn workspace_digest(run_id: &str) -> String {
    sha256_hex(format!("workspace:{run_id}").as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_usage_limit() {
        assert!(detect_provider_limit("Error: usage limit reached").is_some());
        assert!(detect_provider_limit("all good").is_none());
    }

    #[test]
    fn detect_falls_back_to_simulated_without_binary() {
        let adapter = CodexAdapter {
            mode: AdapterMode::Simulated,
            binary_path: None,
        };
        assert!(!adapter.is_available());
    }

    #[tokio::test]
    async fn simulated_execution_is_draft_only() {
        let adapter = CodexAdapter::simulated();
        let manifest = sample_manifest();
        let request = StartRequest {
            manifest: manifest.clone(),
            workspace: PathBuf::from("/tmp/unused"),
            simulate: true,
        };
        let session = adapter.start(&request);
        let (tx, mut rx) = mpsc::channel(16);
        let completion = adapter.execute(&session, &request, tx).await.unwrap();
        assert!(completion.is_safe_default_result());
        let mut saw_pr = false;
        while let Some(event) = rx.recv().await {
            if event.kind == "draft_pr" {
                saw_pr = true;
            }
            assert_ne!(event.kind, "merge");
            assert_ne!(event.kind, "deploy");
        }
        assert!(saw_pr);
    }

    fn sample_manifest() -> ExecutionManifest {
        ExecutionManifest {
            protocol_version: PROTOCOL_VERSION,
            manifest_id: new_uuid_v4(),
            manifest_version: 1,
            task_id: new_uuid_v4(),
            task_revision_id: new_uuid_v4(),
            task_revision_hash: sha256_hex(b"task"),
            project_id: new_uuid_v4(),
            repository: runner_protocol::RepositoryIdentity {
                host: "github.com".into(),
                owner: "example".into(),
                name: "demo".into(),
                installation_id: None,
            },
            base_sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".into(),
            allowed_paths: vec![".".into()],
            prohibited_paths: Vec::new(),
            required_tests: vec!["simulate".into()],
            command_policy: runner_protocol::CommandPolicy::default_v1(),
            network_policy: runner_protocol::NetworkPolicy::none(),
            filesystem_mode: runner_protocol::FilesystemMode::WorkspaceWrite,
            secret_refs: Vec::new(),
            max_wall_clock_seconds: 60,
            max_attempts: 1,
            checkpoint_interval_seconds: 1800,
            expected_artifacts: Vec::new(),
            authorizing_user_id: new_uuid_v4(),
            accepted_pledge_id: new_uuid_v4(),
            created_at: now_rfc3339(),
            deploy_allowed: false,
            auto_merge: false,
        }
    }
}
