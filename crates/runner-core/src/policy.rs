use runner_protocol::{
    ExecutionManifest, FilesystemMode, NetworkMode, NetworkPolicyMode, RunnerKind, PROTOCOL_VERSION,
};

use crate::error::{CoreError, Result};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct RunnerPolicy {
    pub kind: RunnerKind,
    pub allowed_project_ids: Vec<String>,
    pub allow_public_projects: bool,
    pub max_concurrent_jobs: u32,
    pub max_wall_clock_seconds: u64,
    pub allowed_adapters: Vec<String>,
    pub allowed_repositories: Vec<String>,
    pub allowed_network_modes: Vec<NetworkMode>,
    pub allowed_filesystem_modes: Vec<FilesystemMode>,
    pub allow_auto_start: bool,
    pub require_manual_confirmation: bool,
    pub allow_unrestricted_network: bool,
}

impl RunnerPolicy {
    pub fn conservative(kind: RunnerKind) -> Self {
        Self {
            kind,
            allowed_project_ids: Vec::new(),
            allow_public_projects: true,
            max_concurrent_jobs: 1,
            max_wall_clock_seconds: 12 * 60 * 60,
            allowed_adapters: vec!["codex".into(), "simulate".into()],
            allowed_repositories: Vec::new(),
            allowed_network_modes: vec![NetworkMode::None, NetworkMode::Restricted],
            allowed_filesystem_modes: vec![
                FilesystemMode::ReadOnly,
                FilesystemMode::WorkspaceWrite,
                FilesystemMode::SelectedPathsWrite,
            ],
            allow_auto_start: false,
            require_manual_confirmation: true,
            allow_unrestricted_network: false,
        }
    }

    pub fn validate_manifest(&self, manifest: &ExecutionManifest) -> Result<()> {
        if manifest.protocol_version > PROTOCOL_VERSION {
            return Err(CoreError::UpdateRequired);
        }
        if manifest.deploy_allowed {
            return Err(CoreError::PolicyDenied("deploy is forbidden".into()));
        }
        if manifest.auto_merge {
            return Err(CoreError::PolicyDenied("auto-merge is forbidden".into()));
        }
        if manifest.max_wall_clock_seconds > self.max_wall_clock_seconds {
            return Err(CoreError::PolicyDenied(
                "requested wall-clock exceeds runner policy".into(),
            ));
        }
        if !self.allowed_project_ids.is_empty()
            && !self.allowed_project_ids.contains(&manifest.project_id)
        {
            return Err(CoreError::PolicyDenied("project is not allowed".into()));
        }
        let repo = manifest.repository.slug();
        if !self.allowed_repositories.is_empty() && !self.allowed_repositories.contains(&repo) {
            return Err(CoreError::PolicyDenied("repository is not allowed".into()));
        }
        let network = manifest.network_policy.mode.as_sandbox_mode();
        if !self.allowed_network_modes.contains(&network) {
            return Err(CoreError::PolicyDenied(
                "network mode is not allowed".into(),
            ));
        }
        if manifest.network_policy.mode == NetworkPolicyMode::UnrestrictedWithManualConfirmation
            && !self.allow_unrestricted_network
        {
            return Err(CoreError::PolicyDenied(
                "unrestricted network requires explicit runner policy".into(),
            ));
        }
        if !self
            .allowed_filesystem_modes
            .contains(&manifest.filesystem_mode)
        {
            return Err(CoreError::PolicyDenied(
                "filesystem mode is not allowed".into(),
            ));
        }
        if !manifest
            .command_policy
            .allows(runner_protocol::CommandCategory::SafeRead)
            && manifest
                .command_policy
                .allowed_categories
                .iter()
                .any(|c| c.denied_in_v1())
        {
            return Err(CoreError::PolicyDenied(
                "destructive commands are not allowed".into(),
            ));
        }
        if manifest
            .command_policy
            .allowed_categories
            .iter()
            .any(|c| c.denied_in_v1())
        {
            return Err(CoreError::PolicyDenied(
                "destructive or system-modification commands are denied".into(),
            ));
        }
        Ok(())
    }
}
