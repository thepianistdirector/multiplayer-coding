use std::fs;
use std::path::Path;

use runner_protocol::{EventEnvelope, RunnerStatus};
use serde::{Deserialize, Serialize};

use crate::error::{CoreError, Result};
use crate::policy::RunnerPolicy;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersistedState {
    pub status: RunnerStatus,
    pub paused: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_run_id: Option<String>,
    #[serde(default)]
    pub claimed_lease_ids: Vec<String>,
    #[serde(default)]
    pub claimed_token_hashes: Vec<String>,
    pub policy: RunnerPolicy,
}

impl PersistedState {
    pub fn new(policy: RunnerPolicy) -> Self {
        Self {
            status: RunnerStatus::Pairing,
            paused: false,
            current_run_id: None,
            claimed_lease_ids: Vec::new(),
            claimed_token_hashes: Vec::new(),
            policy,
        }
    }

    pub fn load(home: &Path) -> Result<Self> {
        let path = home.join("state.json");
        let bytes = fs::read(path).map_err(|e| CoreError::Io(e.to_string()))?;
        serde_json::from_slice(&bytes).map_err(|e| CoreError::Io(e.to_string()))
    }

    pub fn save(&self, home: &Path) -> Result<()> {
        fs::create_dir_all(home).map_err(|e| CoreError::Io(e.to_string()))?;
        let json = serde_json::to_string_pretty(self).map_err(|e| CoreError::Io(e.to_string()))?;
        fs::write(home.join("state.json"), json).map_err(|e| CoreError::Io(e.to_string()))
    }
}

pub fn append_event(home: &Path, event: &EventEnvelope) -> Result<()> {
    fs::create_dir_all(home.join("events")).map_err(|e| CoreError::Io(e.to_string()))?;
    let path = home.join("events").join("events.jsonl");
    let mut line = serde_json::to_string(event).map_err(|e| CoreError::Io(e.to_string()))?;
    line.push('\n');
    use std::io::Write;
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|e| CoreError::Io(e.to_string()))?;
    file.write_all(line.as_bytes())
        .map_err(|e| CoreError::Io(e.to_string()))
}
