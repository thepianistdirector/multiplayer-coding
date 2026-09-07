//! Tauri command layer. The web UI lives outside this crate.
//!
//! All commands delegate to `runner-core`. Provider credentials never leave
//! the device.

use std::path::PathBuf;
use std::sync::Mutex;

use runner_core::{RunnerEngine, RunnerKind, StatusView};
use runner_protocol::RunCompletion;
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct CommandError {
    pub message: String,
}

impl From<runner_core::CoreError> for CommandError {
    fn from(value: runner_core::CoreError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

pub struct DesktopRunner {
    engine: Mutex<RunnerEngine>,
}

impl DesktopRunner {
    pub fn open(home: PathBuf) -> Result<Self, CommandError> {
        let engine = RunnerEngine::load_or_init(home)?;
        Ok(Self {
            engine: Mutex::new(engine),
        })
    }

    pub fn default_home() -> PathBuf {
        std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."))
            .join(".multiplayer-runner")
    }

    pub fn pair_offline(&self) -> Result<StatusView, CommandError> {
        let mut engine = self.engine.lock().map_err(|e| CommandError {
            message: e.to_string(),
        })?;
        if engine.identity().is_none() {
            engine.pair_offline()?;
        }
        Ok(engine.view())
    }

    pub fn status(&self) -> Result<StatusView, CommandError> {
        let engine = self.engine.lock().map_err(|e| CommandError {
            message: e.to_string(),
        })?;
        Ok(engine.view())
    }

    pub fn pause(&self) -> Result<StatusView, CommandError> {
        let mut engine = self.engine.lock().map_err(|e| CommandError {
            message: e.to_string(),
        })?;
        engine.pause();
        Ok(engine.view())
    }

    pub fn resume(&self) -> Result<StatusView, CommandError> {
        let mut engine = self.engine.lock().map_err(|e| CommandError {
            message: e.to_string(),
        })?;
        engine.resume()?;
        Ok(engine.view())
    }

    pub fn kill(&self) -> Result<StatusView, CommandError> {
        let mut engine = self.engine.lock().map_err(|e| CommandError {
            message: e.to_string(),
        })?;
        engine.kill()?;
        Ok(engine.view())
    }

    pub async fn run_simulate(&self) -> Result<RunCompletion, CommandError> {
        let home = {
            let engine = self.engine.lock().map_err(|e| CommandError {
                message: e.to_string(),
            })?;
            engine.home.clone()
        };
        // Execute on a dedicated engine snapshot directory is not required;
        // take the lock for the whole simulated run — it is deterministic and short.
        let mut engine = RunnerEngine::load_or_init(home)?;
        if engine.identity().is_none() {
            let _ = engine.pair_offline()?;
        }
        let completion = engine.run_simulated().await?;
        if let Ok(mut live) = self.engine.lock() {
            *live = engine;
        }
        Ok(completion)
    }

    pub fn kind() -> RunnerKind {
        RunnerKind::Personal
    }
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub fn pair() -> Result<StatusView, String> {
    DesktopRunner::open(DesktopRunner::default_home())
        .and_then(|app| app.pair_offline())
        .map_err(|e| e.message)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub fn status() -> Result<StatusView, String> {
    DesktopRunner::open(DesktopRunner::default_home())
        .and_then(|app| app.status())
        .map_err(|e| e.message)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub fn pause() -> Result<StatusView, String> {
    DesktopRunner::open(DesktopRunner::default_home())
        .and_then(|app| app.pause())
        .map_err(|e| e.message)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub fn resume() -> Result<StatusView, String> {
    DesktopRunner::open(DesktopRunner::default_home())
        .and_then(|app| app.resume())
        .map_err(|e| e.message)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub fn kill() -> Result<StatusView, String> {
    DesktopRunner::open(DesktopRunner::default_home())
        .and_then(|app| app.kill())
        .map_err(|e| e.message)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub async fn run_simulate() -> Result<RunCompletion, String> {
    let app = DesktopRunner::open(DesktopRunner::default_home()).map_err(|e| e.message)?;
    app.run_simulate().await.map_err(|e| e.message)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn desktop_pause_and_kill_can_resume_after_reopening() {
        let home =
            std::env::temp_dir().join(format!("mp-desktop-{}", runner_protocol::random_hex(6)));
        let app = DesktopRunner::open(home.clone()).unwrap();
        let identity = app.pair_offline().unwrap().runner_id;
        for action in ["pause", "kill"] {
            let app = DesktopRunner::open(home.clone()).unwrap();
            if action == "pause" {
                app.pause().unwrap();
            } else {
                app.kill().unwrap();
            }
            let reopened = DesktopRunner::open(home.clone()).unwrap();
            assert!(reopened.status().unwrap().paused);
            assert!(reopened.run_simulate().await.is_err());
            let resumed = reopened.resume().unwrap();
            assert!(!resumed.paused);
            assert_eq!(resumed.runner_id, identity);
            let restarted = DesktopRunner::open(home.clone()).unwrap();
            assert!(!restarted.status().unwrap().paused);
            assert!(restarted.run_simulate().await.unwrap().draft_pr.draft);
        }
        let _ = std::fs::remove_dir_all(home);
    }

    #[tokio::test]
    async fn desktop_simulate_is_draft_only() {
        let home =
            std::env::temp_dir().join(format!("mp-desktop-{}", runner_protocol::random_hex(6)));
        let app = DesktopRunner::open(home.clone()).unwrap();
        app.pair_offline().unwrap();
        let completion = app.run_simulate().await.unwrap();
        assert!(completion.draft_pr.draft);
        assert!(!completion.merged);
        assert!(!completion.deployed);
        let _ = std::fs::remove_dir_all(home);
    }
}
