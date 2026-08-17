//! Local isolation policy for MULTIPLAYER runners.
//!
//! Default policy is deny-by-default for network, host home, SSH agent,
//! browser cookies, and production secrets.

use std::path::{Component, Path, PathBuf};

use runner_protocol::{
    CommandCategory, ExecutionManifest, FilesystemMode, NetworkMode, NetworkPolicyMode,
};
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SandboxError {
    #[error("path escapes the workspace jail: {0}")]
    PathEscape(String),
    #[error("path is prohibited: {0}")]
    ProhibitedPath(String),
    #[error("network access denied for {0}")]
    NetworkDenied(String),
    #[error("production secrets are not permitted")]
    ProductionSecrets,
    #[error("command category {0:?} is not permitted")]
    CommandDenied(CommandCategory),
    #[error("deploy is not permitted")]
    DeployDenied,
    #[error("auto-merge is not permitted")]
    AutoMergeDenied,
    #[error("io: {0}")]
    Io(String),
}

pub type Result<T> = std::result::Result<T, SandboxError>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SandboxPolicy {
    pub workspace_root: PathBuf,
    pub allowed_paths: Vec<PathBuf>,
    pub prohibited_paths: Vec<PathBuf>,
    pub network: NetworkMode,
    pub allowlisted_hosts: Vec<String>,
    pub filesystem: FilesystemMode,
    pub production_secrets_allowed: bool,
    pub allow_home_access: bool,
    pub allow_ssh_agent: bool,
    pub allow_browser_cookies: bool,
    pub allowed_commands: Vec<CommandCategory>,
}

impl SandboxPolicy {
    pub fn conservative(workspace_root: PathBuf) -> Self {
        Self {
            workspace_root,
            allowed_paths: Vec::new(),
            prohibited_paths: default_prohibited_paths(),
            network: NetworkMode::None,
            allowlisted_hosts: Vec::new(),
            filesystem: FilesystemMode::WorkspaceWrite,
            production_secrets_allowed: false,
            allow_home_access: false,
            allow_ssh_agent: false,
            allow_browser_cookies: false,
            allowed_commands: vec![
                CommandCategory::SafeRead,
                CommandCategory::BuildTest,
                CommandCategory::DependencyInstall,
                CommandCategory::GitWrite,
            ],
        }
    }

    pub fn from_manifest(workspace_root: PathBuf, manifest: &ExecutionManifest) -> Result<Self> {
        if manifest.deploy_allowed {
            return Err(SandboxError::DeployDenied);
        }
        if manifest.auto_merge {
            return Err(SandboxError::AutoMergeDenied);
        }
        if manifest
            .secret_refs
            .iter()
            .any(|s| s.id.to_ascii_lowercase().contains("production"))
        {
            return Err(SandboxError::ProductionSecrets);
        }
        let mut policy = Self::conservative(workspace_root);
        policy.allowed_paths = manifest.allowed_paths.iter().map(PathBuf::from).collect();
        policy
            .prohibited_paths
            .extend(manifest.prohibited_paths.iter().map(PathBuf::from));
        policy.network = manifest.network_policy.mode.as_sandbox_mode();
        policy.allowlisted_hosts = match manifest.network_policy.mode {
            NetworkPolicyMode::DependencyRegistriesOnly => default_registry_hosts(),
            NetworkPolicyMode::AllowlistedDomains => {
                manifest.network_policy.allowlisted_domains.clone()
            }
            NetworkPolicyMode::NoNetwork
            | NetworkPolicyMode::UnrestrictedWithManualConfirmation => {
                manifest.network_policy.allowlisted_domains.clone()
            }
        };
        policy.filesystem = manifest.filesystem_mode;
        policy.allowed_commands = manifest.command_policy.allowed_categories.clone();
        policy.production_secrets_allowed = false;
        Ok(policy)
    }

    pub fn assert_no_production_secrets(&self) -> Result<()> {
        if self.production_secrets_allowed {
            return Err(SandboxError::ProductionSecrets);
        }
        Ok(())
    }

    pub fn validate_command(&self, category: CommandCategory) -> Result<()> {
        if category.denied_in_v1() || !self.allowed_commands.contains(&category) {
            return Err(SandboxError::CommandDenied(category));
        }
        Ok(())
    }

    pub fn validate_network(&self, host: &str) -> Result<()> {
        let host = host.trim().to_ascii_lowercase();
        match self.network {
            NetworkMode::None => Err(SandboxError::NetworkDenied(host)),
            NetworkMode::Restricted => {
                if self.allowlisted_hosts.iter().any(|allowed| {
                    host == allowed.to_ascii_lowercase() || host.ends_with(&format!(".{allowed}"))
                }) {
                    Ok(())
                } else {
                    Err(SandboxError::NetworkDenied(host))
                }
            }
            NetworkMode::Full => Ok(()),
        }
    }

    pub fn validate_path(&self, candidate: &Path) -> Result<PathBuf> {
        let raw = candidate.to_string_lossy();
        if looks_prohibited(&raw) {
            return Err(SandboxError::ProhibitedPath(raw.into_owned()));
        }
        if !self.allow_home_access && looks_like_home(&raw) {
            return Err(SandboxError::ProhibitedPath(raw.into_owned()));
        }
        if !self.allow_ssh_agent && looks_like_ssh(&raw) {
            return Err(SandboxError::ProhibitedPath(raw.into_owned()));
        }
        if !self.allow_browser_cookies && looks_like_cookie_store(&raw) {
            return Err(SandboxError::ProhibitedPath(raw.into_owned()));
        }

        let workspace = normalize_workspace(&self.workspace_root)?;
        let joined = if candidate.is_absolute() {
            candidate.to_path_buf()
        } else {
            workspace.join(candidate)
        };
        let resolved = normalize_lexical(&joined);
        if !resolved.starts_with(&workspace) {
            return Err(SandboxError::PathEscape(resolved.display().to_string()));
        }
        for prohibited in &self.prohibited_paths {
            let prohibited_abs = if prohibited.is_absolute() {
                normalize_lexical(prohibited)
            } else {
                normalize_lexical(&workspace.join(prohibited))
            };
            if resolved.starts_with(&prohibited_abs) {
                return Err(SandboxError::ProhibitedPath(resolved.display().to_string()));
            }
        }
        if self.filesystem == FilesystemMode::SelectedPathsWrite && !self.allowed_paths.is_empty() {
            let allowed = self.allowed_paths.iter().any(|p| {
                let allowed_abs = if p.is_absolute() {
                    normalize_lexical(p)
                } else {
                    normalize_lexical(&workspace.join(p))
                };
                resolved.starts_with(&allowed_abs)
            });
            if !allowed {
                return Err(SandboxError::ProhibitedPath(resolved.display().to_string()));
            }
        }
        Ok(resolved)
    }
}

fn normalize_workspace(root: &Path) -> Result<PathBuf> {
    if root.exists() {
        root.canonicalize()
            .map_err(|e| SandboxError::Io(e.to_string()))
    } else {
        Ok(normalize_lexical(root))
    }
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Prefix(p) => out.push(p.as_os_str()),
            Component::RootDir => out.push(component.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            Component::Normal(p) => out.push(p),
        }
    }
    out
}

fn default_prohibited_paths() -> Vec<PathBuf> {
    [
        ".ssh",
        ".gnupg",
        ".aws",
        ".config/gh",
        ".codex",
        ".chatgpt",
        "Library/Cookies",
        "Library/Application Support/Google/Chrome",
        ".env.production",
    ]
    .into_iter()
    .map(PathBuf::from)
    .collect()
}

fn default_registry_hosts() -> Vec<String> {
    vec![
        "registry.npmjs.org".into(),
        "crates.io".into(),
        "index.crates.io".into(),
        "static.crates.io".into(),
        "pypi.org".into(),
        "files.pythonhosted.org".into(),
        "github.com".into(),
        "codeload.github.com".into(),
        "proxy.golang.org".into(),
    ]
}

fn looks_prohibited(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    lower.contains("id_rsa")
        || lower.contains("id_ed25519")
        || lower.contains(".env.production")
        || lower.contains("credentials.json")
        || lower.contains("chatgpt") && lower.contains("cookie")
}

fn looks_like_home(raw: &str) -> bool {
    raw.starts_with("~/") || raw.starts_with("/Users/") || raw.starts_with("/home/")
}

fn looks_like_ssh(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    lower.contains("/.ssh") || lower.contains("ssh-agent") || lower.contains("id_rsa")
}

fn looks_like_cookie_store(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    lower.contains("cookies") || lower.contains("cookie") && lower.contains("chrome")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn jail_blocks_parent_escape() {
        let root = std::env::temp_dir().join(format!("sbx-{}", runner_protocol::random_hex(4)));
        fs::create_dir_all(&root).unwrap();
        let policy = SandboxPolicy::conservative(root.clone());
        assert!(policy.validate_path(Path::new("../secret")).is_err());
        assert!(policy.validate_path(Path::new("src/main.rs")).is_ok());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn none_network_denies_hosts() {
        let policy = SandboxPolicy::conservative(PathBuf::from("/tmp/ws"));
        assert!(policy.validate_network("example.com").is_err());
    }

    #[test]
    fn production_secrets_always_denied() {
        let mut policy = SandboxPolicy::conservative(PathBuf::from("/tmp/ws"));
        policy.production_secrets_allowed = true;
        assert!(policy.assert_no_production_secrets().is_err());
    }

    #[test]
    fn destructive_commands_denied() {
        let policy = SandboxPolicy::conservative(PathBuf::from("/tmp/ws"));
        assert!(policy
            .validate_command(CommandCategory::Destructive)
            .is_err());
        assert!(policy.validate_command(CommandCategory::SafeRead).is_ok());
    }
}
